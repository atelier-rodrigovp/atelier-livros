// Engine V2 — camada de dados do frontend.
// Lê o estado canônico (engine_state), execuções (engine_runs), pareceres
// (engine_reviews) e fichas (engine_scene_specs). Enquanto a migração de banco
// (supabase/engine_v2.sql) não foi aplicada, as consultas retornam
// { migracaoPendente: true } — a UI mostra o estado honesto, nunca inventa dados.

import { supabase } from "./supabase";

export interface CapituloEstadoV2 {
  status: string;
  text_hash?: string;
  palavras?: number;
  spec_versao?: number;
  review_id?: string;
  aprovacao?: { review_id: string; text_hash: string; em: string };
  bloqueio?: { codigo: string; detalhe: string; desde: string };
}

export interface EstadoCanonicoV2 {
  project_id: string;
  engine_version: string;
  versao: number;
  updated_at?: string;
  doc: {
    schema: string;
    // Ordem lógica: escrita → revisao_final → consolidacao → avaliacao → concluido.
    fase:
      | "fundacao"
      | "estrutura"
      | "escrita"
      | "revisao_final"
      | "consolidacao"
      | "avaliacao"
      | "concluido"
      | "bloqueado";
    skill?: { id: string; versao: string; hash: string };
    fundacao?: { versao: string; hash: string; docs: Record<string, string> };
    total_capitulos?: number;
    // Edição estrutural (editor_estrutural PROPÕE; o pipeline aplica os cortes/reordenações).
    edicao_estrutural?: {
      run_id?: string;
      propostas: number;
      aplicadas: number;
      detalhe: string[];
      em: string;
    };
    // Meta-nota (avaliação de livro): última nota alcançada e o alvo comercial.
    avaliacao?: {
      nota?: number;
      meta: number;
      floor?: { dimensao: string; nota: number };
      iteracoes: number;
      relatorio_path?: string;
      em: string;
    };
    reversoes_meta?: {
      capitulo: number;
      status_tentativa: string;
      text_hash_tentativa?: string;
      review_id_tentativa?: string;
      text_hash_restaurado: string;
      motivo: string;
      em: string;
    }[];
    capitulos: Record<string, CapituloEstadoV2>;
    bloqueios: { codigo: string; alvo: string; detalhe: string; desde: string }[];
    migracao?: {
      origem: string;
      em: string;
      divergencias?: number;
      total_original?: number;
      total_reconciliado?: number;
    };
  };
}

export interface RunV2 {
  id: string;
  papel: string;
  capacidade?: string;
  model_provider?: string;
  model_name?: string;
  alvo?: string;
  status: string;
  attempt: number;
  parent_run_id?: string;
  engine_version: string;
  skill_id?: string;
  skill_version?: string;
  input_bundle_hash?: string;
  output_hash?: string;
  started_at: string;
  finished_at?: string;
  tokens_in?: number;
  tokens_out?: number;
  erro?: { codigo: string; classe: string; mensagem: string } | null;
  evidencias?: unknown[];
  payload?: Record<string, unknown> | null;
}

export interface ReviewV2 {
  id: string;
  capitulo: number | null;
  text_hash: string;
  verdict: string;
  created_at: string;
  run_id?: string;
  parecer: {
    dramatic_progression?: { nota: number; evidencia: string };
    skill_adherence?: { nota: number; evidencia: string };
    clarity?: { nota: number; evidencia: string };
    emotional_effect?: { nota: number; evidencia: string };
    continuity?: { nota: number; evidencia: string };
    hook_effectiveness?: { nota: number; evidencia: string };
    evidencias?: { local: string; trecho: string; observacao: string }[];
    sinais?: { sinal: string; valor: number | string; disposicao: string; evidencia: string }[];
    correcoes?: { local: string; problema: string; instrucao: string }[];
  };
}

export interface ArtefatoLiterarioV2 {
  id: string;
  project_id: string | null;
  artifact_schema: string;
  artifact_kind: string;
  scope_type: "author" | "pseudonym" | "series" | "project" | "scene";
  scope_id: string;
  version: number;
  status: "draft" | "pending_approval" | "approved" | "rejected" | "superseded" | "opted_out";
  content: Record<string, unknown>;
  provenance: unknown;
  approved_by?: string | null;
  approved_at?: string | null;
  valid_from: string;
  valid_until?: string | null;
  content_hash: string;
  created_at: string;
  updated_at: string;
}

export interface FatoTemporalV2 {
  id: string;
  project_id: string;
  entity_key: string;
  attribute: string;
  value: unknown;
  valid_from_chapter: number;
  valid_until_chapter?: number | null;
  initial_event?: string | null;
  final_event?: string | null;
  evidence: unknown;
  confidence: number;
  origin: unknown;
  supersedes_id?: string | null;
  contradicts_ids: string[];
  source_hash: string;
  invalidated_at?: string | null;
  created_at: string;
}

export interface InconsistenciaV2 {
  id: string;
  project_id: string;
  family: string;
  subtype: string;
  severity: "sinal" | "menor" | "maior" | "blocker";
  prior_fact: unknown;
  prior_evidence: unknown;
  contradiction: unknown;
  later_evidence: unknown;
  chapters: number[];
  offsets: unknown;
  explanation: string;
  confidence: number;
  detector: string;
  detector_version: string;
  disposition: string;
  source_hashes: string[];
  occurrence_hash?: string | null;
  created_at: string;
}

export type ConsultaV2<T> =
  | { migracaoPendente: false; dados: T }
  | { migracaoPendente: true; dados: null };

export function tabelaAusente(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /could not find the table/i.test(error.message ?? "")
  );
}

export function avaliacaoMetaComprovada(
  avaliacao?: EstadoCanonicoV2["doc"]["avaliacao"]
): boolean {
  return (
    avaliacao?.nota != null &&
    avaliacao.nota >= avaliacao.meta &&
    avaliacao.floor != null &&
    avaliacao.floor.nota >= 7
  );
}

export async function lerEstadoV2(projectId: string): Promise<ConsultaV2<EstadoCanonicoV2 | null>> {
  const { data, error } = await supabase
    .from("engine_state")
    .select("*")
    .eq("project_id", projectId)
    .maybeSingle();
  if (error) {
    if (tabelaAusente(error)) return { migracaoPendente: true, dados: null };
    throw error;
  }
  return { migracaoPendente: false, dados: (data as EstadoCanonicoV2 | null) ?? null };
}

export async function listarRunsV2(projectId: string, limite = 50): Promise<ConsultaV2<RunV2[]>> {
  const { data, error } = await supabase
    .from("engine_runs")
    .select(
      "id,papel,capacidade,model_provider,model_name,alvo,status,attempt,parent_run_id,engine_version,skill_id,skill_version,input_bundle_hash,output_hash,started_at,finished_at,tokens_in,tokens_out,erro,payload"
    )
    .eq("project_id", projectId)
    .order("started_at", { ascending: false })
    .limit(limite);
  if (error) {
    if (tabelaAusente(error)) return { migracaoPendente: true, dados: null };
    throw error;
  }
  return { migracaoPendente: false, dados: (data as RunV2[]) ?? [] };
}

export async function listarReviewsV2(projectId: string, capitulo?: number): Promise<ConsultaV2<ReviewV2[]>> {
  let q = supabase
    .from("engine_reviews")
    .select("id,capitulo,text_hash,verdict,created_at,run_id,parecer")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (capitulo != null) q = q.eq("capitulo", capitulo);
  const { data, error } = await q;
  if (error) {
    if (tabelaAusente(error)) return { migracaoPendente: true, dados: null };
    throw error;
  }
  return { migracaoPendente: false, dados: (data as ReviewV2[]) ?? [] };
}

export async function listarSpecsV2(projectId: string): Promise<ConsultaV2<{ id: string; capitulo: number; versao: number; status: string; hash: string; ficha: Record<string, unknown>; created_at: string }[]>> {
  const { data, error } = await supabase
    .from("engine_scene_specs")
    .select("id,capitulo,versao,status,hash,ficha,created_at")
    .eq("project_id", projectId)
    .order("capitulo", { ascending: true })
    .order("versao", { ascending: false });
  if (error) {
    if (tabelaAusente(error)) return { migracaoPendente: true, dados: null };
    throw error;
  }
  return { migracaoPendente: false, dados: (data ?? []) as never };
}

export async function listarArtefatosLiterariosV2(
  projectId: string
): Promise<ConsultaV2<ArtefatoLiterarioV2[]>> {
  const { data, error } = await supabase
    .from("engine_literary_artifacts")
    .select("id,project_id,artifact_schema,artifact_kind,scope_type,scope_id,version,status,content,provenance,approved_by,approved_at,valid_from,valid_until,content_hash,created_at,updated_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(250);
  if (error) {
    if (tabelaAusente(error)) return { migracaoPendente: true, dados: null };
    throw error;
  }
  return { migracaoPendente: false, dados: (data as ArtefatoLiterarioV2[]) ?? [] };
}

export async function listarFatosTemporaisV2(projectId: string): Promise<ConsultaV2<FatoTemporalV2[]>> {
  const { data, error } = await supabase
    .from("engine_temporal_facts")
    .select("id,project_id,entity_key,attribute,value,valid_from_chapter,valid_until_chapter,initial_event,final_event,evidence,confidence,origin,supersedes_id,contradicts_ids,source_hash,invalidated_at,created_at")
    .eq("project_id", projectId)
    .order("valid_from_chapter", { ascending: true })
    .limit(500);
  if (error) {
    if (tabelaAusente(error)) return { migracaoPendente: true, dados: null };
    throw error;
  }
  return { migracaoPendente: false, dados: (data as FatoTemporalV2[]) ?? [] };
}

export async function listarInconsistenciasV2(
  projectId: string
): Promise<ConsultaV2<InconsistenciaV2[]>> {
  const { data, error } = await supabase
    .from("engine_inconsistencies")
    .select("id,project_id,family,subtype,severity,prior_fact,prior_evidence,contradiction,later_evidence,chapters,offsets,explanation,confidence,detector,detector_version,disposition,source_hashes,occurrence_hash,created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(250);
  if (error) {
    if (tabelaAusente(error)) return { migracaoPendente: true, dados: null };
    throw error;
  }
  return { migracaoPendente: false, dados: (data as InconsistenciaV2[]) ?? [] };
}

/**
 * Aprovação autoral explícita. RLS limita a mutação ao owner autenticado e os
 * filtros de status + hash impedem aprovar uma versão alterada ou concorrente.
 */
export async function aprovarArtefatoLiterarioV2(
  projectId: string,
  artefato: Pick<ArtefatoLiterarioV2, "id" | "artifact_kind" | "content_hash" | "status">
): Promise<ArtefatoLiterarioV2> {
  if (!/persona|diferencia(?:cao|ção)|operacao|cirurg/i.test(artefato.artifact_kind)) {
    throw new Error("Este tipo de artefato não oferece aprovação autoral neste painel.");
  }
  if (artefato.status !== "draft" && artefato.status !== "pending_approval") {
    throw new Error("Somente versões em rascunho ou aguardando aprovação podem ser aprovadas.");
  }
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!authData.user) throw new Error("Sessão expirada. Entre novamente antes de aprovar.");

  const aprovadoEm = new Date().toISOString();
  const { data, error } = await supabase
    .from("engine_literary_artifacts")
    .update({ status: "approved", approved_by: authData.user.id, approved_at: aprovadoEm, updated_at: aprovadoEm })
    .eq("project_id", projectId)
    .eq("id", artefato.id)
    .eq("artifact_kind", artefato.artifact_kind)
    .eq("content_hash", artefato.content_hash)
    .eq("status", artefato.status)
    .select("id,project_id,artifact_schema,artifact_kind,scope_type,scope_id,version,status,content,provenance,approved_by,approved_at,valid_from,valid_until,content_hash,created_at,updated_at")
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    throw new Error("A versão mudou ou já foi decidida. Atualize o painel antes de tentar novamente.");
  }
  return data as ArtefatoLiterarioV2;
}

export async function decidirArtefatoLiterarioV2(
  projectId: string,
  artefato: Pick<ArtefatoLiterarioV2, "id" | "artifact_kind" | "content_hash" | "status" | "provenance">,
  decisao: "rejeitar" | "opt_out",
  justificativa: string
): Promise<ArtefatoLiterarioV2> {
  if (!['draft', 'pending_approval'].includes(artefato.status)) throw new Error("Somente uma versao ainda nao decidida pode receber esta decisao.");
  const motivo = justificativa.trim();
  if (motivo.length < 20) throw new Error("A decisao exige justificativa com ao menos 20 caracteres.");
  if (decisao === "opt_out" && !/persona|diferencia(?:cao|ção)/i.test(artefato.artifact_kind)) {
    throw new Error("Opt-out existe somente para persona e mapa de diferenciacao.");
  }
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!authData.user) throw new Error("Sessao expirada. Entre novamente antes de decidir.");
  const em = new Date().toISOString();
  const { data, error } = await supabase.from("engine_literary_artifacts").update({
    status: decisao === "opt_out" ? "opted_out" : "rejected", updated_at: em,
    provenance: { anterior: artefato.provenance, decisao: { tipo: decisao, por: authData.user.id, em, justificativa: motivo } },
  }).eq("project_id", projectId).eq("id", artefato.id).eq("artifact_kind", artefato.artifact_kind)
    .eq("content_hash", artefato.content_hash).eq("status", artefato.status)
    .select("id,project_id,artifact_schema,artifact_kind,scope_type,scope_id,version,status,content,provenance,approved_by,approved_at,valid_from,valid_until,content_hash,created_at,updated_at").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("A versao mudou ou ja foi decidida. Atualize o painel antes de tentar novamente.");
  return data as ArtefatoLiterarioV2;
}

function canonicalizarJson(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(canonicalizarJson);
  if (valor && typeof valor === "object") return Object.fromEntries(Object.entries(valor as Record<string, unknown>)
    .filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonicalizarJson(v)]));
  return valor;
}

async function hashConteudo(valor: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(canonicalizarJson(valor))));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function criarArtefatoLiterarioV2(opts: {
  projectId: string;
  artifactKind: "mapa-diferenciacao" | "persona-resolvida";
  artifactSchema: string;
  content: Record<string, unknown>;
}): Promise<ArtefatoLiterarioV2> {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!authData.user) throw new Error("Sessao expirada. Entre novamente antes de criar a proposta.");
  const { data: anterior, error: versionError } = await supabase.from("engine_literary_artifacts").select("version")
    .eq("project_id", opts.projectId).eq("artifact_kind", opts.artifactKind).eq("scope_type", "project")
    .eq("scope_id", opts.projectId).order("version", { ascending: false }).limit(1).maybeSingle();
  if (versionError) throw versionError;
  const { data, error } = await supabase.from("engine_literary_artifacts").insert({
    project_id: opts.projectId, artifact_schema: opts.artifactSchema, artifact_kind: opts.artifactKind,
    scope_type: "project", scope_id: opts.projectId, version: ((anterior as { version?: number } | null)?.version ?? 0) + 1,
    status: "pending_approval", content: opts.content, provenance: [{ tipo: "autoria_ui", por: authData.user.id }],
    content_hash: await hashConteudo(opts.content),
  }).select("id,project_id,artifact_schema,artifact_kind,scope_type,scope_id,version,status,content,provenance,approved_by,approved_at,valid_from,valid_until,content_hash,created_at,updated_at").single();
  if (error) throw error;
  return data as ArtefatoLiterarioV2;
}
