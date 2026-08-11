// Materializa os documentos V2 de um projeto no Storage — CUSTO ZERO de modelo.
//
// Por que existe: a fundação deste projeto foi gerada por código ANTERIOR ao D7,
// que ainda não subia documento nenhum. Resultado: o caminho
// `documentosDaFundacao → chaveStorage → Storage` nunca tinha rodado contra o
// serviço real, e D7-02 seguia sem prova. Este script fecha essa lacuna sem
// chamar modelo: a fundação já existe em disco, e `documentosDaFundacao` é pura.
//
// O que ele prova, em ordem:
//   1. fail-closed — sem autorizacao ativa, recusa ANTES de ler o disco do autor;
//   2. round-trip do renderizador — o que a função gera é BYTE-IDÊNTICO ao disco;
//   2. fail-closed — sem autorização ativa, recusa antes de tocar o Storage;
//   3. upload pelo caminho canônico de `chaveStorage`;
//   4. download de volta e conferência de hash.
//
//   npx tsx scripts/v2-materializar-documentos.ts --projeto <uuid> [--saida <ent.json>]
//   (sem --confirmar, faz tudo menos o upload)

import "dotenv/config";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  chaveStorage,
  divergenciasManifestoDocumentos,
  docsExigidosDoIndice,
  documentosDaFundacao,
  hashesDosDocumentos,
  indiceDeDocumentos,
  type IndiceDocumentos,
} from "../src/v2/documentos.js";
import { lerAutorizacaoProjeto } from "../src/v2/release.js";
import { capturarHead } from "../src/v2/execucao.js";
import { criarProvenienciaEntrada } from "../src/v2/evidencia-externa.js";
import { invalidarEvidenciaAnterior } from "../src/v2/gerador-evidencia.js";
import type { FundacaoV2 } from "../src/v2/fundacao.js";

const ARQUIVO = fileURLToPath(import.meta.url);
const AQUI = path.dirname(ARQUIVO);
const RAIZ = path.resolve(AQUI, "..", "..");

const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

export interface PassoMaterializacao {
  nome: string;
  comando?: string;
  exit_code: number | null;
  saida: string;
}

export class ErroMaterializacao extends Error {}

export function registrarPassoMaterializacao(
  passos: PassoMaterializacao[],
  nome: string,
  ok: boolean,
  saida: string,
  comando?: string,
  escrever: (linha: string) => void = console.log
): void {
  passos.push({ nome, comando, exit_code: ok ? 0 : 1, saida: saida.slice(0, 400) });
  escrever(`[${ok ? "OK" : "FALHA"}] ${nome} — ${saida.slice(0, 130)}`);
  if (!ok) {
    throw new ErroMaterializacao(`passo reprovado: ${nome} — ${saida.slice(0, 300)}`);
  }
}

export function finalizarFalhaMaterializacao(
  erro: unknown,
  escrever: (linha: string) => void = console.error,
  definirExitCode: (codigo: number) => void = (codigo) => { process.exitCode = codigo; }
): void {
  escrever(`\nabortado: ${erro instanceof Error ? erro.message : String(erro)}. Nenhuma evidência foi gerada.`);
  definirExitCode(1);
}

async function main(): Promise<void> {
const projeto = arg("--projeto");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
if (!projeto || !UUID.test(projeto)) {
  throw new ErroMaterializacao("uso: --projeto <uuid> [--saida <arquivo.json>] [--confirmar]");
}
const confirmar = process.argv.includes("--confirmar");
const saidaInformada = arg("--saida");
const passos: PassoMaterializacao[] = [];
const reg = (nome: string, ok: boolean, saida: string, comando?: string) =>
  registrarPassoMaterializacao(passos, nome, ok, saida, comando);

const WORK_DIR = process.env.WORK_DIR;
if (!WORK_DIR) throw new Error("WORK_DIR não definido no .env do worker");
const raizWork = realpathSync(path.resolve(WORK_DIR));
const candidatoProjeto = path.resolve(raizWork, projeto);
const relativoProjeto = path.relative(raizWork, candidatoProjeto);
if (!relativoProjeto || relativoProjeto.startsWith("..") || path.isAbsolute(relativoProjeto)) {
  throw new Error("projeto fora de WORK_DIR — recusado");
}
if (!existsSync(candidatoProjeto)) throw new Error("diretório do projeto ausente em WORK_DIR");
const dirProjeto = realpathSync(candidatoProjeto);
const relativoReal = path.relative(raizWork, dirProjeto);
if (!relativoReal || relativoReal.startsWith("..") || path.isAbsolute(relativoReal)) {
  throw new Error("diretório real do projeto escapa de WORK_DIR — recusado");
}

let saidaAbsoluta: string | undefined;
if (confirmar) {
  if (!saidaInformada) throw new Error("--confirmar exige --saida <arquivo.json>; escrita sem input factual é recusada");
  saidaAbsoluta = path.resolve(saidaInformada);
  if (path.extname(saidaAbsoluta).toLowerCase() !== ".json" || !existsSync(path.dirname(saidaAbsoluta))) {
    throw new Error("--saida deve apontar para arquivo .json em diretório já existente");
  }
  // A tentativa atual invalida tanto o certificado final quanto o input antigo
  // antes de qualquer write remoto. Falhar depois daqui nunca preserva verde.
  invalidarEvidenciaAnterior(RAIZ, "integracao_real");
  if (existsSync(saidaAbsoluta)) {
    renameSync(saidaAbsoluta, `${saidaAbsoluta}.invalidado-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  }
}

// ---------------------------------------------------------------------------
// 3. FAIL-CLOSED: sem autorização ativa, não se toca no Storage.
//    (Não exigimos o certificado de release: ele governa EXECUÇÃO da engine —
//    chamadas de modelo — e aqui não há nenhuma. A autorização por projeto é o
//    gate correto para uma operação de dados.)
// ---------------------------------------------------------------------------
const aut = await lerAutorizacaoProjeto(projeto);
reg(
  "autorizacao de producao ativa e vinculada ao projeto",
  !!aut && aut.project_id === projeto && aut.modo === "producao",
  aut ? `project_id=${aut.project_id}; modo=${aut.modo}` : "nenhuma autorizacao ativa — fail-closed"
);

const { sb, OWNER } = await import("../src/supabase.js");
if (!OWNER) throw new Error("OWNER_USER_ID não definido");
const { data: projetoLinha, error: erroProjeto } = await sb
  .from("projects")
  .select("id")
  .eq("owner", OWNER)
  .eq("id", projeto)
  .maybeSingle();
reg(
  "projeto existe no escopo do owner configurado",
  !erroProjeto && projetoLinha?.id === projeto,
  erroProjeto?.message ?? (projetoLinha ? `owner/project_id conferidos: ${projeto}` : "projeto owner-scoped ausente")
);
const { data: estadoLinha, error: erroEstado } = await sb
  .from("engine_state")
  .select("doc")
  .eq("owner", OWNER)
  .eq("project_id", projeto)
  .maybeSingle();
reg("estado canônico da fundação disponível", !erroEstado && !!estadoLinha, erroEstado?.message ?? (estadoLinha ? "engine_state encontrado" : "engine_state ausente"));
const fundacaoEstado = (estadoLinha as {
  doc?: {
    fundacao?: {
      docs?: Record<string, string>;
      indice?: IndiceDocumentos;
    };
  };
} | null)?.doc?.fundacao;
reg(
  "índice canônico da fundação disponível",
  !!fundacaoEstado?.indice?.documentos?.length,
  fundacaoEstado?.indice?.documentos?.length
    ? `${fundacaoEstado.indice.documentos.length} documentos no índice`
    : "índice ausente ou vazio"
);

// ---------------------------------------------------------------------------
// 1. Reconstrói a FundacaoV2 a partir dos documentos JÁ RENDERIZADOS em disco.
//    É o inverso exato de `documentosDaFundacao`; nenhuma inferência, nenhum
//    modelo. Se a reconstrução estiver errada, o passo 2 acusa na hora.
// ---------------------------------------------------------------------------
function ler(rel: string): string {
  const p = path.join(dirProjeto, rel);
  if (!existsSync(p)) throw new Error(`documento ausente no disco: ${rel}`);
  return readFileSync(p, "utf8");
}

const estruturaBruta = JSON.parse(ler("estrutura.json")) as {
  estrutura: FundacaoV2["estrutura"];
  fios: string[];
  promessa: string;
  arco?: FundacaoV2["arco"];
};
const mapaBruto = JSON.parse(ler("fundacao/mapa-personagens.json")) as { personagens: FundacaoV2["mapa_personagens"] };

const fundacao: FundacaoV2 = {
  perfil_voz: ler("perfil-de-voz.md"),
  biblia: ler("fundacao/biblia-da-obra.md"),
  mapa_personagens: mapaBruto.personagens,
  estrutura: estruturaBruta.estrutura,
  fios: estruturaBruta.fios,
  promessa_editorial: estruturaBruta.promessa,
  ...(estruturaBruta.arco ? { arco: estruturaBruta.arco } : {}),
  docs_exigidos: docsExigidosDoIndice(fundacaoEstado?.indice, ler),
};
reg(
  "fundacao reconstruida do disco (sem chamada de modelo)",
  true,
  `${fundacao.estrutura.length} capitulos, ${fundacao.mapa_personagens.length} personagens, ${Object.keys(fundacao.docs_exigidos ?? {}).length} documento(s) contratual(is)`
);

// ---------------------------------------------------------------------------
// 2. ROUND-TRIP: o renderizador canônico tem de reproduzir o disco byte a byte.
//    Sem isto, subir o resultado seria publicar algo que a engine não escreveu.
// ---------------------------------------------------------------------------
const docs = documentosDaFundacao(fundacao);
const divergentes = docs.filter((d) => {
  const p = path.join(dirProjeto, d.caminho);
  return !existsSync(p) || readFileSync(p, "utf8") !== d.conteudo;
});
reg(
  "round-trip: documentosDaFundacao reproduz o disco byte a byte",
  divergentes.length === 0,
  divergentes.length ? `divergem: ${divergentes.map((d) => d.caminho).join(", ")}` : `${docs.length} documentos identicos`
);

const hashes = hashesDosDocumentos(docs);
const indice = indiceDeDocumentos(docs, new Date().toISOString());
reg("manifesto de hashes e indice gerados", Object.keys(hashes).length === docs.length && indice.documentos.length === docs.length,
  `${Object.keys(hashes).length} hashes, ${indice.documentos.length} entradas no indice`);
const divergenciasManifesto = divergenciasManifestoDocumentos(docs, fundacaoEstado?.docs, fundacaoEstado?.indice);
reg(
  "estado + índice + lista canônica representam o mesmo conjunto completo",
  divergenciasManifesto.length === 0,
  divergenciasManifesto.length ? divergenciasManifesto.join(" | ") : `${docs.length} documentos, hashes semânticos conferidos`
);

if (!confirmar) {
  console.log(`\nnada foi enviado. Chaves que seriam usadas:`);
  for (const d of docs) console.log(`  ${chaveStorage(OWNER, projeto, d.caminho)}`);
  console.log(`\npreflight factual concluído; Storage não foi chamado. Use --confirmar para staging, publicação e conferência técnica.`);
  return;
}

// ---------------------------------------------------------------------------
// 4. Staging completo, snapshot dos destinos, publicação e rollback em falha.
// ---------------------------------------------------------------------------
const { uploadFile } = await import("../src/lib.js");
const artefatos: { nome: string; hash: string; bytes: number }[] = [];
const bucket = sb.storage.from("manuscritos");
const execucaoId = randomUUID();

async function baixarTecnico(chave: string): Promise<{ bytes: Buffer | null; erro: string | null }> {
  const { data: assinatura, error: erroAssinatura } = await sb.storage.from("manuscritos").createSignedUrl(chave, 60);
  if (erroAssinatura || !assinatura?.signedUrl) {
    return { bytes: null, erro: erroAssinatura?.message ?? "URL assinada ausente" };
  }
  try {
    // Verificação TÉCNICA por service_role + URL assinada. Isto NÃO comprova a
    // sessão autenticada da UI nem suas políticas RLS; essa é outra evidência.
    const separador = assinatura.signedUrl.includes("?") ? "&" : "?";
    const resposta = await fetch(`${assinatura.signedUrl}${separador}evidencia=${Date.now()}`);
    if (!resposta.ok) return { bytes: null, erro: `HTTP ${resposta.status}` };
    return { bytes: Buffer.from(await resposta.arrayBuffer()), erro: null };
  } catch (e) {
    return { bytes: null, erro: e instanceof Error ? e.message : String(e) };
  }
}

interface ArquivoPublicacao { nome: string; local: string; chave: string; chaveStage: string; hash: string }
const tmpIndice = path.join(dirProjeto, `.indice-documentos.${execucaoId}.tmp.json`);
writeFileSync(tmpIndice, JSON.stringify(indice, null, 2), "utf8");
const arquivos: ArquivoPublicacao[] = [
  ...docs.map((d) => ({
    nome: d.caminho,
    local: path.join(dirProjeto, d.caminho),
    chave: chaveStorage(OWNER, projeto, d.caminho),
    chaveStage: chaveStorage(OWNER, projeto, `.__staging/${execucaoId}/${d.caminho}`),
    hash: sha(Buffer.from(d.conteudo, "utf8")),
  })),
  {
    nome: "indice-documentos.json",
    local: tmpIndice,
    chave: chaveStorage(OWNER, projeto, "indice-documentos.json"),
    chaveStage: chaveStorage(OWNER, projeto, `.__staging/${execucaoId}/indice-documentos.json`),
    hash: sha(readFileSync(tmpIndice)),
  },
];

type Snapshot = { bytes: Buffer; contentType: string } | null;
async function snapshot(chave: string): Promise<Snapshot> {
  const barra = chave.lastIndexOf("/");
  const pasta = chave.slice(0, barra);
  const nome = chave.slice(barra + 1);
  const { data: lista, error: erroLista } = await bucket.list(pasta, { search: nome, limit: 100 });
  if (erroLista) throw new Error(`snapshot/list ${chave}: ${erroLista.message}`);
  if (!lista?.some((item) => item.name === nome)) return null;
  const { data, error } = await bucket.download(chave);
  if (error || !data) throw new Error(`snapshot/download ${chave}: ${error?.message ?? "sem bytes"}`);
  return { bytes: Buffer.from(await data.arrayBuffer()), contentType: data.type || "application/octet-stream" };
}

async function restaurar(chave: string, anterior: Snapshot): Promise<void> {
  if (!anterior) {
    const { error } = await bucket.remove([chave]);
    if (error) throw new Error(`rollback/remove ${chave}: ${error.message}`);
    return;
  }
  const { error } = await bucket.upload(chave, anterior.bytes, { upsert: true, contentType: anterior.contentType });
  if (error) throw new Error(`rollback/upload ${chave}: ${error.message}`);
}

const anteriores = new Map<string, Snapshot>();
const publicados: ArquivoPublicacao[] = [];
try {
  for (const arquivo of arquivos) anteriores.set(arquivo.chave, await snapshot(arquivo.chave));
  reg("snapshot restaurável dos destinos", true, `${anteriores.size} destinos inventariados antes da escrita`);

  for (const arquivo of arquivos) {
    await uploadFile("manuscritos", arquivo.chaveStage, arquivo.local);
    const volta = await baixarTecnico(arquivo.chaveStage);
    if (volta.erro || !volta.bytes || sha(volta.bytes) !== arquivo.hash) {
      throw new Error(`staging não conferiu ${arquivo.nome}: ${volta.erro ?? "hash divergente"}`);
    }
  }
  reg("staging completo e conferido", true, `${arquivos.length} objetos; nenhum destino público alterado`);

  // O índice é o último item: consumidores nunca recebem manifesto novo antes
  // de todos os documentos. Qualquer falha restaura cada destino já publicado.
  for (const arquivo of arquivos) {
    await uploadFile("manuscritos", arquivo.chave, arquivo.local);
    publicados.push(arquivo);
    const volta = await baixarTecnico(arquivo.chave);
    if (volta.erro || !volta.bytes || sha(volta.bytes) !== arquivo.hash) {
      throw new Error(`publicação técnica não conferiu ${arquivo.nome}: ${volta.erro ?? "hash divergente"}`);
    }
    artefatos.push({ nome: arquivo.nome, hash: arquivo.hash, bytes: volta.bytes.length });
  }
  reg("publicação técnica completa com índice por último", true, `${artefatos.length} objetos conferidos por hash`);
} catch (erroPublicacao) {
  const errosRollback: string[] = [];
  for (const arquivo of [...publicados].reverse()) {
    try { await restaurar(arquivo.chave, anteriores.get(arquivo.chave) ?? null); }
    catch (erro) { errosRollback.push(erro instanceof Error ? erro.message : String(erro)); }
  }
  throw new Error(
    `publicação abortada e rollback acionado: ${erroPublicacao instanceof Error ? erroPublicacao.message : String(erroPublicacao)}` +
    (errosRollback.length ? `; ROLLBACK INCOMPLETO: ${errosRollback.join(" | ")}` : "; destinos restaurados")
  );
} finally {
  rmSync(tmpIndice, { force: true });
  const { error: erroLimpezaStage } = await bucket.remove(arquivos.map((a) => a.chaveStage));
  if (erroLimpezaStage) console.warn(`AVISO: staging técnico não pôde ser limpo: ${erroLimpezaStage.message}`);
}

if (saidaAbsoluta) {
  const payload = {
    tipo: "integracao_real" as const,
    ambiente: "producao" as const,
    supabase_project_ref: process.env.SUPABASE_PROJECT_REF,
    project_id: projeto,
    executor_ref: "owner-atelier-livros",
    caminhosLimpeza: ["worker/src", "worker/scripts/v2-materializar-documentos.ts", "src", "supabase"],
    passos,
    artefatos,
  };
  if (!payload.supabase_project_ref) throw new Error("SUPABASE_PROJECT_REF ausente; entrada factual não será gravada");
  const proveniencia = criarProvenienciaEntrada(payload, {
    produtor: "worker/scripts/v2-materializar-documentos.ts",
    head_commit: capturarHead(RAIZ),
    execucao_id: execucaoId,
  });
  writeFileSync(
    saidaAbsoluta,
    JSON.stringify({ ...payload, proveniencia }, null, 2),
    "utf8"
  );
  console.log(`\nentrada para o harness: ${path.relative(RAIZ, saidaAbsoluta)}`);
}
console.log(`\n${passos.length} passos aprovados · ${artefatos.length} artefatos conferidos`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === ARQUIVO) {
  await main().catch((erro) => {
    // Nunca use process.exit aqui: no Windows ele pode abortar libuv enquanto
    // fetch/Supabase ainda liberam handles. exitCode preserva a reprovação e
    // permite encerramento gracioso do event loop, sem avançar para Storage.
    finalizarFalhaMaterializacao(erro);
  });
}
