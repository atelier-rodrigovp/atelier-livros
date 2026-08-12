import { hashJsonCanonico } from "../hash.js";

export type EstadoArtefatoIncremento = "rascunho" | "valido" | "bloqueado" | "falha";
export interface FonteHashIncremento {
  tipo: "capitulo" | "ficha" | "fundacao" | "briefing" | "fonte_externa" | "config";
  referencia: string;
  hash: string;
}
export interface EvidenciaIncremento {
  id: string;
  classe: string;
  referencia: string;
  trecho?: string;
  fonte_hash: string;
  coletada_em: string;
}
export interface ArtefatoIncremento<TSchema extends `${string}/v${number}`, TPayload> {
  schema: TSchema;
  id: string;
  project_id: string;
  edition_id?: string | null;
  capitulo?: number | null;
  run_id: string;
  estado: EstadoArtefatoIncremento;
  entradas: FonteHashIncremento[];
  payload: TPayload;
  evidencias: EvidenciaIncremento[];
  criado_em: string;
  /** SHA-256 da serializacao canonica de todos os demais campos. */
  conteudo_hash: string;
}
export interface AchadoIncremento {
  id: string;
  classe: string;
  severidade: "info" | "aviso" | "bloqueante";
  mensagem: string;
  evidencias: EvidenciaIncremento[];
  calibracao_id?: string;
  falso_positivo?: { disposicao: string; evidencias: EvidenciaIncremento[] };
}

const SHA256 = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CAMPOS = new Set(["schema", "id", "project_id", "edition_id", "capitulo", "run_id", "estado", "entradas", "payload", "evidencias", "criado_em", "conteudo_hash"]);

export function hashArtefatoIncremento(
  artefato: Omit<ArtefatoIncremento<`${string}/v${number}`, unknown>, "conteudo_hash"> | ArtefatoIncremento<`${string}/v${number}`, unknown>
): string {
  if ("conteudo_hash" in artefato) {
    const { conteudo_hash: _ignorado, ...conteudo } = artefato;
    return hashJsonCanonico(conteudo);
  }
  return hashJsonCanonico(artefato);
}

/** Parser estrito: campos desconhecidos e quebras de proveniencia falham fechados. */
export function validarArtefatoIncremento(valor: unknown): string[] {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return ["artefato deve ser objeto"];
  const a = valor as Record<string, unknown>;
  const erros: string[] = [];
  for (const campo of Object.keys(a)) if (!CAMPOS.has(campo)) erros.push(`campo desconhecido: ${campo}`);
  if (typeof a.schema !== "string" || !/^[a-z0-9-]+\/v[1-9]\d*$/.test(a.schema)) erros.push("schema versionado invalido");
  for (const campo of ["id", "project_id", "run_id"] as const) {
    if (typeof a[campo] !== "string" || !UUID.test(a[campo] as string)) erros.push(`${campo} deve ser UUID`);
  }
  if (a.edition_id != null && (typeof a.edition_id !== "string" || !UUID.test(a.edition_id))) erros.push("edition_id deve ser UUID ou null");
  if (a.capitulo != null && (!Number.isInteger(a.capitulo) || Number(a.capitulo) < 1)) erros.push("capitulo invalido");
  if (!["rascunho", "valido", "bloqueado", "falha"].includes(String(a.estado))) erros.push("estado invalido");
  if (!Number.isFinite(Date.parse(String(a.criado_em)))) erros.push("criado_em invalido");
  if (!Array.isArray(a.entradas) || a.entradas.length === 0) erros.push("entradas hash-bound obrigatorias");
  else for (const [i, fonte] of a.entradas.entries()) {
    const f = fonte as Partial<FonteHashIncremento>;
    if (!f || typeof f !== "object" || !f.referencia?.trim() || !SHA256.test(f.hash ?? "")) erros.push(`entrada ${i} invalida`);
  }
  if (!Array.isArray(a.evidencias)) erros.push("evidencias invalidas");
  else for (const [i, evidencia] of a.evidencias.entries()) {
    const e = evidencia as Partial<EvidenciaIncremento>;
    if (!e || typeof e !== "object" || !e.id?.trim() || !e.referencia?.trim() || !SHA256.test(e.fonte_hash ?? "") || !Number.isFinite(Date.parse(e.coletada_em ?? ""))) erros.push(`evidencia ${i} invalida`);
  }
  if (!SHA256.test(String(a.conteudo_hash ?? ""))) erros.push("conteudo_hash invalido");
  else if (hashArtefatoIncremento(a as unknown as ArtefatoIncremento<`${string}/v${number}`, unknown>) !== a.conteudo_hash) erros.push("conteudo_hash divergente");
  return erros;
}

export function criarArtefatoIncremento<TSchema extends `${string}/v${number}`, TPayload>(
  conteudo: Omit<ArtefatoIncremento<TSchema, TPayload>, "conteudo_hash">
): ArtefatoIncremento<TSchema, TPayload> {
  const artefato = { ...conteudo, conteudo_hash: hashJsonCanonico(conteudo) };
  const erros = validarArtefatoIncremento(artefato);
  if (erros.length) throw new Error(`artefato de incremento invalido: ${erros.join("; ")}`);
  return artefato;
}
