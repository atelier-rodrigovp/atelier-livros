// Prova factual dos 11 papeis a partir de runs JA EXISTENTES no ledger.
// Este script nunca executa papel (inclusive escritor), nunca chama provedor e
// nunca grava banco. Sem --confirmar, faz somente o preflight local.
//
// Um produtor separado deve ter criado exatamente uma tentativa bem-sucedida
// por papel com o contrato de payload descrito por fingerprintProva().

import "dotenv/config";
import { createHash } from "node:crypto";
import { access, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { criarProvenienciaEntrada } from "../src/v2/evidencia-externa.js";
import { capturarHead, worktreeLimpa } from "../src/v2/execucao.js";
import { invalidarEvidenciaAnterior } from "../src/v2/gerador-evidencia.js";
import { PAPEIS_ENGINE_V2, type Papel } from "../src/v2/tipos.js";

const ARQUIVO = fileURLToPath(import.meta.url);
const DIR_WORKER = path.resolve(path.dirname(ARQUIVO), "..");
const RAIZ = path.resolve(DIR_WORKER, "..");
const IDADE_MAXIMA_MS = 6 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface OpcoesProvaPapeis {
  confirmar: boolean;
  projeto: string;
  alvo: string;
  saida: string;
  cwd: string;
  agora: string;
}

interface PayloadRunProva {
  finalidade?: unknown;
  head_commit?: unknown;
  proof_fingerprint?: unknown;
  gatilho?: unknown;
  veredito_triagem?: unknown;
  veredito_consolidado?: unknown;
}

export interface RunBancoProva {
  id: string;
  project_id: string;
  papel: Papel;
  alvo: string;
  status: string;
  model_provider: string;
  model_name: string;
  parent_run_id: string | null;
  input_bundle_hash: string;
  output_hash: string;
  attempt: number;
  payload: PayloadRunProva;
  started_at: string;
  finished_at: string | null;
}

interface ClienteTabela {
  select(colunas: string): ClienteTabela;
  eq(coluna: string, valor: unknown): ClienteTabela;
  gte(coluna: string, valor: string): ClienteTabela;
  order(coluna: string, opcoes: { ascending: boolean }): Promise<{ data: unknown; error: { message: string } | null }>;
}

export interface ClienteSupabaseProva {
  from(tabela: string): ClienteTabela;
}

function argumento(argv: string[], nome: string): string | undefined {
  const indice = argv.indexOf(nome);
  return indice >= 0 ? argv[indice + 1] : undefined;
}

export function lerOpcoesProvaPapeis(argv: string[], cwd = process.cwd(), agora = new Date().toISOString()): OpcoesProvaPapeis {
  return {
    confirmar: argv.includes("--confirmar"),
    projeto: argumento(argv, "--projeto")?.trim() ?? "",
    alvo: argumento(argv, "--alvo")?.trim() ?? "",
    saida: argumento(argv, "--saida")?.trim() ?? "",
    cwd: path.resolve(cwd),
    agora,
  };
}

export function fingerprintProva(projeto: string, alvo: string, head: string): string {
  return createHash("sha256").update(JSON.stringify({ alvo, head, projeto }), "utf8").digest("hex");
}

export function validarPreflightLocal(opcoes: OpcoesProvaPapeis, head: string): string[] {
  const erros: string[] = [];
  if (opcoes.cwd !== DIR_WORKER) erros.push(`cwd deve ser ${DIR_WORKER}`);
  if (!UUID.test(opcoes.projeto)) erros.push("--projeto UUID e obrigatorio");
  if (!/^[0-9a-f]{40}$/.test(head)) erros.push("HEAD completo e obrigatorio");
  if (opcoes.alvo !== `role-proof:${head}`) erros.push("--alvo deve ser exatamente role-proof:<HEAD atual>");
  if (!opcoes.saida) erros.push("--saida e obrigatorio");
  if (!Number.isFinite(Date.parse(opcoes.agora))) erros.push("relogio local invalido");
  return erros;
}

function conferirRun(
  run: RunBancoProva,
  opcoes: OpcoesProvaPapeis,
  head: string,
  fingerprint: string
): string[] {
  const erros: string[] = [];
  if (!UUID.test(run.id)) erros.push(`${run.papel}: run id invalido`);
  if (run.project_id !== opcoes.projeto) erros.push(`${run.papel}: projeto divergente`);
  if (run.alvo !== opcoes.alvo) erros.push(`${run.papel}: alvo divergente`);
  if (run.status !== "ok" || !run.finished_at) erros.push(`${run.papel}: run nao concluido em ok`);
  if (run.attempt !== 1) erros.push(`${run.papel}: tentativa ${run.attempt}; exigida exatamente 1`);
  if (run.payload?.finalidade !== "prova_papeis_reais_sem_escrita") erros.push(`${run.papel}: finalidade nao vinculada a prova`);
  if (run.payload?.head_commit !== head) erros.push(`${run.papel}: payload nao vinculado ao HEAD`);
  if (run.payload?.proof_fingerprint !== fingerprint) erros.push(`${run.papel}: fingerprint divergente`);
  if (!/^[0-9a-f]{64}$/i.test(run.input_bundle_hash ?? "")) erros.push(`${run.papel}: input_bundle_hash invalido`);
  if (!/^[0-9a-f]{64}$/i.test(run.output_hash ?? "")) erros.push(`${run.papel}: output_hash invalido`);
  const provedor = run.model_provider?.toLowerCase() ?? "";
  if (!provedor.includes("claude") || /mock|fixture/.test(provedor)) erros.push(`${run.papel}: provedor nao real`);
  if (!/^claude-/i.test(run.model_name ?? "") || /mock|fixture/i.test(run.model_name ?? "")) erros.push(`${run.papel}: modelo nao real/pinado`);
  const inicio = Date.parse(run.started_at);
  const fim = Date.parse(run.finished_at ?? "");
  const agora = Date.parse(opcoes.agora);
  if (!Number.isFinite(inicio) || !Number.isFinite(fim) || fim < inicio) erros.push(`${run.papel}: timestamps invalidos`);
  if (agora - fim > IDADE_MAXIMA_MS || fim > agora + 60_000) erros.push(`${run.papel}: run fora da janela de 6h`);
  return erros;
}

export function validarOnzeRuns(
  runs: RunBancoProva[],
  opcoes: OpcoesProvaPapeis,
  head: string
): { runs: RunBancoProva[]; triagem: RunBancoProva; decisao: RunBancoProva } {
  const fingerprint = fingerprintProva(opcoes.projeto, opcoes.alvo, head);
  const erros: string[] = [];
  const agrupados = new Map<Papel, RunBancoProva[]>();
  for (const run of runs) {
    if (!PAPEIS_ENGINE_V2.includes(run.papel)) {
      erros.push(`papel inesperado: ${String(run.papel)}`);
      continue;
    }
    agrupados.set(run.papel, [...(agrupados.get(run.papel) ?? []), run]);
    erros.push(...conferirRun(run, opcoes, head, fingerprint));
  }
  for (const papel of PAPEIS_ENGINE_V2) {
    const quantidade = agrupados.get(papel)?.length ?? 0;
    if (quantidade !== 1) erros.push(`${papel}: esperada 1 execucao, observadas ${quantidade}`);
  }
  if (runs.length !== PAPEIS_ENGINE_V2.length) erros.push(`esperados 11 runs, observados ${runs.length}`);
  const triagem = agrupados.get("revisor_literario")?.[0];
  const decisao = agrupados.get("revisor_decisao")?.[0];
  if (triagem && decisao && decisao.parent_run_id !== triagem.id) erros.push("cascata sem parent_run_id triagem->decisao");
  if (triagem && (typeof triagem.payload.veredito_triagem !== "string" || !triagem.payload.veredito_triagem.trim())) {
    erros.push("cascata sem veredito_triagem observado no payload");
  }
  if (decisao && (typeof decisao.payload.gatilho !== "string" || !decisao.payload.gatilho.trim())) {
    erros.push("cascata sem gatilho observado no payload");
  }
  if (decisao && (typeof decisao.payload.veredito_consolidado !== "string" || !decisao.payload.veredito_consolidado.trim())) {
    erros.push("cascata sem veredito_consolidado observado no payload");
  }
  if (erros.length || !triagem || !decisao) throw new Error(`ledger nao prova 11 papeis: ${erros.join("; ")}`);
  return { runs, triagem, decisao };
}

function jsonCanonico(valor: unknown): string {
  if (valor === null || typeof valor !== "object") return JSON.stringify(valor);
  if (Array.isArray(valor)) return `[${valor.map(jsonCanonico).join(",")}]`;
  const objeto = valor as Record<string, unknown>;
  return `{${Object.keys(objeto).sort().map((chave) => `${JSON.stringify(chave)}:${jsonCanonico(objeto[chave])}`).join(",")}}`;
}

function assinaturaLedger(runs: RunBancoProva[]): string {
  const todosOsCamposSelecionados = [...runs].sort((a, b) => a.id.localeCompare(b.id));
  return createHash("sha256").update(jsonCanonico(todosOsCamposSelecionados), "utf8").digest("hex");
}

async function consultarLedger(
  cliente: ClienteSupabaseProva,
  owner: string,
  opcoes: OpcoesProvaPapeis
): Promise<RunBancoProva[]> {
  const corte = new Date(Date.parse(opcoes.agora) - IDADE_MAXIMA_MS).toISOString();
  const { data, error } = await cliente
    .from("engine_runs")
    .select("id,project_id,papel,alvo,status,model_provider,model_name,parent_run_id,input_bundle_hash,output_hash,attempt,payload,started_at,finished_at")
    .eq("owner", owner)
    .eq("project_id", opcoes.projeto)
    .eq("alvo", opcoes.alvo)
    .eq("status", "ok")
    .gte("finished_at", corte)
    .order("finished_at", { ascending: true });
  if (error) throw new Error(`engine_runs read-only: ${error.message}`);
  if (!Array.isArray(data)) throw new Error("engine_runs read-only: resposta nao e lista");
  return data as RunBancoProva[];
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

export async function executarProvaReadOnly(
  opcoes: OpcoesProvaPapeis,
  dependencias: { cliente: ClienteSupabaseProva; owner: string; head: string; invalidarEvidenciaFinal: () => void }
): Promise<{ quantidade: number; assinatura: string }> {
  const erros = validarPreflightLocal(opcoes, dependencias.head);
  if (!UUID.test(dependencias.owner)) erros.push("owner UUID e obrigatorio");
  if (erros.length) throw new Error(`preflight recusado: ${erros.join("; ")}`);
  if (!opcoes.confirmar) return { quantidade: 0, assinatura: "nenhuma-consulta" };

  await access(path.dirname(path.resolve(opcoes.saida)));
  if (!process.env.SUPABASE_URL?.trim()) throw new Error("preflight recusado: SUPABASE_URL e obrigatorio");
  const projectRef = new URL(process.env.SUPABASE_URL).hostname.split(".")[0];
  dependencias.invalidarEvidenciaFinal();
  await invalidarSaidaAnterior(opcoes.saida);
  const antes = await consultarLedger(dependencias.cliente, dependencias.owner, opcoes);
  const prova = validarOnzeRuns(antes, opcoes, dependencias.head);
  const assinaturaAntes = assinaturaLedger(antes);
  const depois = await consultarLedger(dependencias.cliente, dependencias.owner, opcoes);
  const assinaturaDepois = assinaturaLedger(depois);
  if (assinaturaDepois !== assinaturaAntes) throw new Error("ledger mudou entre as leituras pre/pos; prova recusada");

  const papeis = prova.runs.map((run) => ({
    papel: run.papel,
    run_id: run.id,
    project_id: run.project_id,
    alvo: run.alvo,
    status: "ok" as const,
    model_provider: run.model_provider,
    model_name: run.model_name,
    parent_run_id: run.parent_run_id,
    output_hash: run.output_hash,
    started_at: run.started_at,
    finished_at: run.finished_at!,
  }));
  const payload = {
    tipo: "papeis_reais" as const,
    ambiente: "producao" as const,
    supabase_project_ref: projectRef,
    project_id: opcoes.projeto,
    executor_ref: "existing-ledger-role-proof/v2",
    caminhosLimpeza: ["worker/src", "worker/scripts/v2-provar-papeis-reais.ts"],
    chamadas_modelo: 0,
    runs_criados: 0,
    tabelas_lidas: ["engine_runs"],
    tabelas_escritas: [],
    ledger_pre_sha256: assinaturaAntes,
    ledger_pos_sha256: assinaturaDepois,
    passos: [
      { nome: "ledger owner-scoped antes", exit_code: 0, saida: `sha256=${assinaturaAntes}; runs=${antes.length}` },
      { nome: "11 papeis vinculados ao HEAD", exit_code: 0, saida: `papeis=${papeis.length}; tentativas=1 por papel; chamadas=0` },
      { nome: "ledger owner-scoped depois", exit_code: 0, saida: `sha256=${assinaturaDepois}; inalterado=true` },
    ],
    execucoes_reais: {
      papeis,
      cascata: {
        project_id: opcoes.projeto,
        alvo: opcoes.alvo,
        triagem_run_id: prova.triagem.id,
        decisao_run_id: prova.decisao.id,
        gatilho: String(prova.decisao.payload.gatilho),
        veredito_triagem: String(prova.triagem.payload.veredito_triagem),
        veredito_consolidado: String(prova.decisao.payload.veredito_consolidado),
      },
    },
  };
  const documento = {
    ...payload,
    proveniencia: criarProvenienciaEntrada(payload, {
      produtor: "worker/scripts/v2-provar-papeis-reais.ts",
      head_commit: dependencias.head,
    }),
  };
  const destino = path.resolve(opcoes.saida);
  const temporario = `${destino}.tmp-${process.pid}`;
  await writeFile(temporario, JSON.stringify(documento, null, 2), "utf8");
  await rename(temporario, destino);
  return { quantidade: papeis.length, assinatura: assinaturaAntes };
}

async function main(): Promise<void> {
  const opcoes = lerOpcoesProvaPapeis(process.argv.slice(2));
  const head = capturarHead(RAIZ);
  const erros = validarPreflightLocal(opcoes, head);
  const arvore = worktreeLimpa(RAIZ, ["worker/src", "worker/scripts/v2-provar-papeis-reais.ts"]);
  if (!arvore.limpa) erros.push(`worktree suja: ${arvore.sujos.join(", ")}`);
  if (!process.env.SUPABASE_URL?.trim()) erros.push("SUPABASE_URL e obrigatorio");
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) erros.push("SUPABASE_SERVICE_ROLE_KEY e obrigatorio");
  if (!process.env.OWNER_USER_ID?.trim()) erros.push("OWNER_USER_ID e obrigatorio");
  if (erros.length) throw new Error(`preflight recusado: ${erros.join("; ")}`);
  if (!opcoes.confirmar) {
    console.log("PREFLIGHT_PAPEIS_OK; CONSULTAS_DB=0; CHAMADAS_MODELO=0; ARQUIVOS_ESCRITOS=0");
    console.log("use --confirmar para autorizar duas leituras owner-scoped de engine_runs");
    return;
  }
  // Import tardio: o dry-run nao cria sequer cliente remoto.
  const { OWNER, sb } = await import("../src/supabase.js");
  const resultado = await executarProvaReadOnly(opcoes, {
    cliente: sb as unknown as ClienteSupabaseProva,
    owner: OWNER,
    head,
    invalidarEvidenciaFinal: () => invalidarEvidenciaAnterior(RAIZ, "papeis_reais"),
  });
  console.log(`PROVA_PAPEIS_OK; PAPEIS=${resultado.quantidade}; CHAMADAS_MODELO=0; WRITES_DB=0`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === ARQUIVO) {
  await main().catch((erro) => {
    console.error(erro instanceof Error ? erro.message : String(erro));
    process.exitCode = 1;
  });
}
