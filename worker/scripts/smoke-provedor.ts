// Smoke tecnico do provedor. Sem --confirmar, faz somente o preflight local:
// nao instancia o provedor, nao chama modelo e nao escreve arquivo.
//
// Uso (a partir de worker/):
//   npx tsx scripts/smoke-provedor.ts --saida ../.evidencias/provedor-input.json
//   npx tsx scripts/smoke-provedor.ts --saida ../.evidencias/provedor-input.json --confirmar

import "dotenv/config";
import { createHash } from "node:crypto";
import { access, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ErroProvedor,
  ProvedorClaudeCli,
  type ProvedorModelo,
} from "../src/v2/provedor.js";
import { criarProvenienciaEntrada } from "../src/v2/evidencia-externa.js";
import { capturarHead } from "../src/v2/execucao.js";
import { invalidarEvidenciaAnterior } from "../src/v2/gerador-evidencia.js";

const ARQUIVO = fileURLToPath(import.meta.url);
const DIR_WORKER = path.resolve(path.dirname(ARQUIVO), "..");
const RAIZ = path.resolve(DIR_WORKER, "..");
const LIMITE_TIMEOUT_OBSERVADO_MS = 10_000;

export interface PassoSmoke {
  nome: string;
  exit_code: 0 | 1;
  saida: string;
}

export interface OpcoesSmoke {
  confirmar: boolean;
  saida: string;
  cwd: string;
  claudeBin: string;
  modelo: string;
  projectRef: string;
}

function argumento(argv: string[], nome: string): string | undefined {
  const indice = argv.indexOf(nome);
  return indice >= 0 ? argv[indice + 1] : undefined;
}

export function lerOpcoesSmoke(argv: string[], env = process.env, cwd = process.cwd()): OpcoesSmoke {
  return {
    confirmar: argv.includes("--confirmar"),
    saida: argumento(argv, "--saida")?.trim() ?? "",
    cwd: path.resolve(cwd),
    claudeBin: env.CLAUDE_BIN?.trim() ?? "",
    modelo: env.SMOKE_MODELO?.trim() || "claude-sonnet-5",
    projectRef: env.SUPABASE_PROJECT_REF?.trim() ?? "",
  };
}

export function validarPreflightSmoke(opcoes: OpcoesSmoke): string[] {
  const erros: string[] = [];
  if (opcoes.cwd !== DIR_WORKER) erros.push(`cwd deve ser ${DIR_WORKER}`);
  if (!opcoes.saida) erros.push("--saida e obrigatorio");
  if (!opcoes.claudeBin) erros.push("CLAUDE_BIN e obrigatorio");
  if (!opcoes.modelo) erros.push("SMOKE_MODELO nao pode ser vazio");
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(opcoes.projectRef)) erros.push("SUPABASE_PROJECT_REF valido e obrigatorio");
  return erros;
}

function descricaoErro(erro: unknown): string {
  if (erro instanceof ErroProvedor) return `${erro.name}:${erro.codigo}`;
  return erro instanceof Error ? erro.name : typeof erro;
}

function diagnosticoResposta(texto: string, formato: string): string {
  const bytes = Buffer.byteLength(texto, "utf8");
  const hash = createHash("sha256").update(texto, "utf8").digest("hex").slice(0, 12);
  return `formato=${formato}; bytes=${bytes}; sha256_prefix=${hash}`;
}

/**
 * Aceita somente um objeto JSON como resposta inteira, puro ou dentro de um
 * unico fence `json`. Nao procura primeiro `{...}` dentro de texto: isso faria
 * uma resposta ambigua parecer estruturada e esconderia objetos adicionais.
 */
export function extrairObjetoJsonUnico(texto: string): Record<string, unknown> {
  const limpo = texto.trim();
  let json = limpo;
  if (limpo.startsWith("```")) {
    const fence = /^```json[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(limpo);
    if (!fence) throw new Error(`resposta estruturada recusada: ${diagnosticoResposta(texto, "fence-invalido-ou-multiplo")}`);
    json = fence[1].trim();
  } else if (limpo.includes("```")) {
    throw new Error(`resposta estruturada recusada: ${diagnosticoResposta(texto, "texto-com-fence")}`);
  }
  let valor: unknown;
  try {
    valor = JSON.parse(json);
  } catch {
    throw new Error(`resposta estruturada recusada: ${diagnosticoResposta(texto, "json-invalido-ou-texto-extra")}`);
  }
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) {
    throw new Error(`resposta estruturada recusada: ${diagnosticoResposta(texto, "json-nao-objeto")}`);
  }
  return valor as Record<string, unknown>;
}

function registrar(passos: PassoSmoke[], nome: string, ok: boolean, saida: string): void {
  passos.push({ nome, exit_code: ok ? 0 : 1, saida: saida.slice(0, 400) });
}

async function exigirErro(
  acao: () => Promise<unknown>,
  codigo: ErroProvedor["codigo"],
  limiteMs?: number
): Promise<{ ok: boolean; saida: string }> {
  const inicio = Date.now();
  try {
    await acao();
    return { ok: false, saida: `retornou sucesso; esperado ErroProvedor:${codigo}` };
  } catch (erro) {
    const duracaoMs = Date.now() - inicio;
    const classeCorreta = erro instanceof ErroProvedor && erro.codigo === codigo;
    const duracaoCorreta = limiteMs === undefined || duracaoMs <= limiteMs;
    return {
      ok: classeCorreta && duracaoCorreta,
      saida: `erro=${descricaoErro(erro)}; duracao_ms=${duracaoMs}; limite_ms=${limiteMs ?? "na"}`,
    };
  }
}

async function invalidarSaidaAnterior(destino: string): Promise<string | null> {
  const absoluto = path.resolve(destino);
  const quarentena = `${absoluto}.invalidado-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  try {
    await rename(absoluto, quarentena);
    return quarentena;
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw erro;
  }
}

export async function executarSmoke(
  opcoes: OpcoesSmoke,
  criarProvedor: () => ProvedorModelo,
  invalidarEvidenciaFinal: () => void
): Promise<{ passos: PassoSmoke[]; quarentena: string | null }> {
  const erros = validarPreflightSmoke(opcoes);
  if (erros.length) throw new Error(`preflight recusado: ${erros.join("; ")}`);
  if (!opcoes.confirmar) return { passos: [], quarentena: null };

  await access(path.dirname(path.resolve(opcoes.saida)));
  const head = capturarHead(RAIZ);
  invalidarEvidenciaFinal();
  // O input anterior deixa de parecer vigente antes da primeira chamada.
  const quarentena = await invalidarSaidaAnterior(opcoes.saida);
  const provedor = criarProvedor();
  const passos: PassoSmoke[] = [];
  const papel = "contextualizador" as const;
  let bruto = "";

  const inicio = Date.now();
  try {
    const resposta = await provedor.chamar({
      papel,
      capacidade: "raciocinio",
      modelo: opcoes.modelo,
      prompt: 'Responda APENAS com este JSON: {"ok":true,"eco":"prontidao"}',
      timeoutMs: 120_000,
    });
    bruto = resposta.texto ?? "";
    registrar(passos, "provedor respondeu", true, `duracao_ms=${Date.now() - inicio}`);
    registrar(
      passos,
      "modelo executado confere",
      resposta.modeloExecutado === opcoes.modelo,
      `solicitado=${opcoes.modelo}; executado=${resposta.modeloExecutado ?? "ausente"}`
    );
  } catch (erro) {
    registrar(passos, "provedor respondeu", false, `erro=${descricaoErro(erro)}; duracao_ms=${Date.now() - inicio}`);
  }

  try {
    const objeto = extrairObjetoJsonUnico(bruto);
    registrar(
      passos,
      "schema minimo valido",
      objeto.ok === true && objeto.eco === "prontidao",
      `ok=${String(objeto.ok)}; eco=${String(objeto.eco)}`
    );
  } catch (erro) {
    const detalhe = erro instanceof Error && erro.message.startsWith("resposta estruturada recusada:")
      ? erro.message
      : `erro=${descricaoErro(erro)}`;
    registrar(passos, "schema minimo valido", false, detalhe);
  }

  const timeout = await exigirErro(
    () => provedor.chamar({ papel, capacidade: "raciocinio", modelo: opcoes.modelo, prompt: "{}", timeoutMs: 1 }),
    "PROVEDOR_TIMEOUT",
    LIMITE_TIMEOUT_OBSERVADO_MS
  );
  registrar(passos, "timeout classificado e limitado", timeout.ok, timeout.saida);

  const configuracao = await exigirErro(
    () => provedor.chamar({
      papel,
      capacidade: "raciocinio",
      modelo: "modelo-inexistente-smoke",
      prompt: "{}",
      timeoutMs: 60_000,
    }),
    "PROVEDOR_FALHOU"
  );
  registrar(passos, "modelo invalido classificado", configuracao.ok, configuracao.saida);

  if (passos.some((passo) => passo.exit_code !== 0)) {
    // Nenhum input novo e gravado quando a rodada falha.
    const falhas = passos.filter((passo) => passo.exit_code !== 0);
    const diagnosticos = falhas.map((passo) => `${passo.nome}=[${passo.saida}]`).join("; ");
    throw new Error(`smoke reprovado: ${falhas.map((passo) => passo.nome).join(", ")}; diagnosticos sanitizados: ${diagnosticos}`);
  }

  const payload = {
    tipo: "provedor_real" as const,
    ambiente: "producao",
    supabase_project_ref: opcoes.projectRef,
    project_id: "nenhum-smoke-tecnico",
    executor_ref: "provider-smoke/v2",
    caminhosLimpeza: ["worker/src/v2", "worker/scripts/smoke-provedor.ts"],
    chamadas_modelo: 3,
    prosa_gerada: false,
    passos,
  };
  const documento = {
    ...payload,
    proveniencia: criarProvenienciaEntrada(payload, {
      produtor: "worker/scripts/smoke-provedor.ts",
      head_commit: head,
    }),
  };
  const destino = path.resolve(opcoes.saida);
  const temporario = `${destino}.tmp-${process.pid}`;
  await writeFile(temporario, JSON.stringify(documento, null, 2), "utf8");
  await rename(temporario, destino);
  return { passos, quarentena };
}

async function main(): Promise<void> {
  const opcoes = lerOpcoesSmoke(process.argv.slice(2));
  const erros = validarPreflightSmoke(opcoes);
  if (erros.length) throw new Error(`preflight recusado: ${erros.join("; ")}`);
  if (!opcoes.confirmar) {
    console.log("PREFLIGHT_SMOKE_OK; CHAMADAS_MODELO=0; ARQUIVOS_ESCRITOS=0");
    console.log("use --confirmar para autorizar exatamente 3 chamadas tecnicas sem prosa");
    return;
  }
  const resultado = await executarSmoke(
    opcoes,
    () => new ProvedorClaudeCli(opcoes.claudeBin),
    () => invalidarEvidenciaAnterior(RAIZ, "provedor_real")
  );
  console.log(`SMOKE_PROVEDOR_OK; PASSOS=${resultado.passos.length}; CHAMADAS_MODELO=3; PROSA_GERADA=0`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === ARQUIVO) {
  await main().catch((erro) => {
    console.error(erro instanceof Error ? erro.message : String(erro));
    process.exitCode = 1;
  });
}
