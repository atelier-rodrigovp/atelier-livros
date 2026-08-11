import { InfrastructureRetryError } from "../job-errors.js";

export const JOB_TYPES = [
  "ping", "entrevistar", "criar_fundacao", "refinar_fundacao", "criar_volumes",
  "escrever_livro", "gerar_epub", "traduzir", "avaliar", "revisar", "gerar_capa",
  "gerar_capas", "gerar_capas_opcoes", "compor_capas", "gerar_pacote",
  "importar_vendas", "gerar_post_social", "aceitar_excecao_qualidade",
  "laboratorio_v2", "canario_voz",
] as const;

export type JobType = (typeof JOB_TYPES)[number];

interface PayloadByType {
  ping: Record<string, unknown>;
  entrevistar: Record<string, unknown>;
  criar_fundacao: { reconciliacao_legada?: ReconciliationPayload };
  refinar_fundacao: { instrucoes?: string };
  criar_volumes: { total?: number | string };
  escrever_livro: {
    max_reescritas?: number | string;
    reconciliacao_legada?: ReconciliationPayload;
    sem_revisao_por_capitulo?: boolean;
    revisor_craft_opus?: boolean;
  };
  gerar_epub: Record<string, unknown>;
  traduzir: { idiomas?: string[] };
  avaliar: Record<string, unknown>;
  revisar: { instrucoes?: string };
  gerar_capa: CoverPayload;
  gerar_capas: CoverPayload;
  gerar_capas_opcoes: { briefing?: string; n?: number | string };
  compor_capas: CoverPayload & { opcao?: string };
  gerar_pacote: Record<string, unknown>;
  importar_vendas: { import_id: string; csv_path: string };
  gerar_post_social: { author_id: string; rede: string } & Record<string, unknown>;
  aceitar_excecao_qualidade: { capitulo?: number | string; motivo?: string; blocker_codes?: string[] };
  laboratorio_v2: Record<string, unknown>;
  canario_voz: { skill_escrita?: string; ajuste_autor?: string };
}

interface CoverPayload {
  idiomas?: string[];
  subtitulo?: string;
  briefing?: string;
  novo_art?: boolean;
}

interface ReconciliationPayload { alvo?: number | string | null }
type CommonPayload = { reconciliacao_legada?: ReconciliationPayload };

export type JobOf<T extends JobType> = {
  id: string;
  tipo: T;
  payload: PayloadByType[T] & CommonPayload;
  project_id: string | null;
  edition_id: string | null;
};

export type Job = { [T in JobType]: JobOf<T> }[JobType];

const TYPES = new Set<string>(JOB_TYPES);

function isJobType(value: string): value is JobType {
  return TYPES.has(value);
}

export function requireRecord(value: unknown, context: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${context}: esperado objeto`);
  }
  return value as Record<string, unknown>;
}

export function optionalRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function optionalString(row: Record<string, unknown>, key: string, context: string): void {
  if (row[key] !== undefined && typeof row[key] !== "string") throw new Error(`${context}.${key}: esperado string`);
}

function optionalBoolean(row: Record<string, unknown>, key: string, context: string): void {
  if (row[key] !== undefined && typeof row[key] !== "boolean") throw new Error(`${context}.${key}: esperado boolean`);
}

function optionalNumeric(row: Record<string, unknown>, key: string, context: string): void {
  const value = row[key];
  if (value === undefined) return;
  if ((typeof value !== "number" && typeof value !== "string") || !Number.isFinite(Number(value))) {
    throw new Error(`${context}.${key}: esperado número`);
  }
}

function optionalStringArray(row: Record<string, unknown>, key: string, context: string): void {
  const value = row[key];
  if (value !== undefined && (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item))) {
    throw new Error(`${context}.${key}: esperado string[]`);
  }
}

function validateCommonPayload(payload: Record<string, unknown>, context: string): void {
  if (payload.reconciliacao_legada === undefined) return;
  const reconciliation = requireRecord(payload.reconciliacao_legada, `${context}.reconciliacao_legada`);
  if (reconciliation.alvo !== null) optionalNumeric(reconciliation, "alvo", `${context}.reconciliacao_legada`);
}

function validatePayload(tipo: JobType, payload: Record<string, unknown>): void {
  const context = `payload de ${tipo}`;
  validateCommonPayload(payload, context);
  switch (tipo) {
    case "refinar_fundacao":
    case "revisar": optionalString(payload, "instrucoes", context); return;
    case "criar_volumes": optionalNumeric(payload, "total", context); return;
    case "escrever_livro":
      optionalNumeric(payload, "max_reescritas", context);
      optionalBoolean(payload, "sem_revisao_por_capitulo", context);
      optionalBoolean(payload, "revisor_craft_opus", context);
      return;
    case "traduzir": optionalStringArray(payload, "idiomas", context); return;
    case "gerar_capa":
    case "gerar_capas":
      optionalStringArray(payload, "idiomas", context);
      optionalString(payload, "subtitulo", context);
      optionalString(payload, "briefing", context);
      optionalBoolean(payload, "novo_art", context);
      return;
    case "gerar_capas_opcoes":
      optionalString(payload, "briefing", context);
      optionalNumeric(payload, "n", context);
      return;
    case "compor_capas":
      optionalStringArray(payload, "idiomas", context);
      optionalString(payload, "subtitulo", context);
      optionalString(payload, "briefing", context);
      optionalBoolean(payload, "novo_art", context);
      optionalString(payload, "opcao", context);
      return;
    case "importar_vendas":
      optionalString(payload, "import_id", context);
      optionalString(payload, "csv_path", context);
      if (!payload.import_id || !payload.csv_path) throw new Error(`${context}: import_id e csv_path obrigatórios`);
      return;
    case "gerar_post_social":
      optionalString(payload, "author_id", context);
      optionalString(payload, "rede", context);
      if (!payload.author_id || !payload.rede) throw new Error(`${context}: author_id e rede obrigatórios`);
      return;
    case "aceitar_excecao_qualidade":
      optionalNumeric(payload, "capitulo", context);
      optionalString(payload, "motivo", context);
      optionalStringArray(payload, "blocker_codes", context);
      return;
    case "canario_voz":
      optionalString(payload, "skill_escrita", context);
      optionalString(payload, "ajuste_autor", context);
      return;
    case "ping":
    case "entrevistar":
    case "criar_fundacao":
    case "gerar_epub":
    case "avaliar":
    case "gerar_pacote":
    case "laboratorio_v2": return;
  }
}

export function decodeJob(value: unknown): Job {
  const row = requireRecord(value, "job");
  if (typeof row.id !== "string" || !row.id) throw new Error("job.id inválido");
  if (typeof row.tipo !== "string" || !isJobType(row.tipo)) throw new Error(`tipo de job desconhecido: ${String(row.tipo)}`);
  if (row.project_id !== null && typeof row.project_id !== "string") throw new Error("job.project_id inválido");
  if (row.edition_id !== null && typeof row.edition_id !== "string") throw new Error("job.edition_id inválido");
  const payload = requireRecord(row.payload ?? {}, `payload de ${row.tipo}`);
  validatePayload(row.tipo, payload);
  return { ...row, payload } as Job;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

export interface RunnerState extends Record<string, unknown> {
  total_capitulos_previstos?: number | string;
  titulo?: string;
  paginas_alvo?: number | string;
  quality_status?: string;
  quality_stage?: string;
  quality_blockers?: string[];
  quality_reason?: string;
  fase_atual?: string;
  ultima_nota?: number | string;
  palavras_totais?: number | string;
  aguardando_reset?: boolean;
  reset_at?: string;
  epub_caminho?: string;
  epub_gerado?: boolean;
}

export function decodeRunnerState(value: unknown): RunnerState {
  const state = requireRecord(value, "ESTADO_LIVRO.json");
  for (const key of ["total_capitulos_previstos", "paginas_alvo", "ultima_nota", "palavras_totais"]) {
    optionalNumeric(state, key, "ESTADO_LIVRO.json");
  }
  for (const key of ["titulo", "quality_status", "quality_stage", "quality_reason", "fase_atual", "reset_at", "epub_caminho"]) {
    optionalString(state, key, "ESTADO_LIVRO.json");
  }
  optionalStringArray(state, "quality_blockers", "ESTADO_LIVRO.json");
  optionalBoolean(state, "aguardando_reset", "ESTADO_LIVRO.json");
  optionalBoolean(state, "epub_gerado", "ESTADO_LIVRO.json");
  return state as RunnerState;
}

export function decodeStoredProgress(data: unknown, error: unknown): Record<string, unknown> {
  if (error) throw new InfrastructureRetryError("supabase-progress-read", `Leitura do progresso falhou: ${errorMessage(error)}`);
  if (data === null) return {};
  const row = requireRecord(data, "linha do job para progresso");
  if (row.progresso === null || row.progresso === undefined) return {};
  return requireRecord(row.progresso, "jobs.progresso");
}
