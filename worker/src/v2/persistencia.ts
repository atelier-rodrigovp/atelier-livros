// Engine V2 — persistência do estado canônico (Supabase com fallback em disco).
// Semântica de versão otimista: o chamador entrega o EstadoCanonico com a versão
// LIDA (0 = nunca persistido); gravarEstado grava versao+1 e, no sucesso, atualiza
// estado.versao em memória. Versão divergente no destino => ErroConcorrencia.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { EstadoCanonico, ReviewRegistro, RunRegistro, SceneSpec, SpecRegistro } from "./tipos.js";

export type EscopoArtefatoLiterario = "author" | "pseudonym" | "series" | "project" | "scene";
export type StatusArtefatoLiterario = "draft" | "pending_approval" | "approved" | "rejected" | "superseded" | "opted_out";

export interface ArtefatoLiterarioRegistro {
  id?: string;
  project_id: string | null;
  artifact_schema: string;
  artifact_kind: string;
  scope_type: EscopoArtefatoLiterario;
  scope_id: string;
  version: number;
  status: StatusArtefatoLiterario;
  content: unknown;
  provenance: unknown[];
  approved_by?: string | null;
  approved_at?: string | null;
  valid_from?: string;
  valid_until?: string | null;
  content_hash: string;
}

export interface FatoTemporalRegistro {
  id?: string;
  /** Identidade estável do nó no grafo, independente da versão materializada. */
  logical_id: string;
  project_id: string;
  entity_key: string;
  attribute: string;
  value: unknown;
  valid_from_chapter: number;
  valid_until_chapter: number | null;
  initial_event: string | null;
  final_event: string | null;
  evidence: unknown;
  confidence: number;
  origin: unknown;
  supersedes_id: string | null;
  contradicts_ids: string[];
  source_hash: string;
  invalidated_at?: string | null;
  state_status: "atual" | "historico" | "contradicao" | "invalidado";
}

export interface InconsistenciaRegistro {
  id?: string;
  project_id: string;
  taxonomy_id: `INC-${string}`;
  family: string;
  subtype: string;
  severity: string;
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
  /** Chave canonica da ocorrencia para retomadas idempotentes. */
  occurrence_hash: string;
}

/** Tabelas da engine V2 ainda não criadas no banco (DDL manual pendente). */
export class TabelasV2AusentesError extends Error {
  constructor(detalhe: string) {
    super(
      `Tabelas da Engine V2 ausentes no banco (${detalhe}). ` +
        `Aplique supabase/engine_v2.sql no SQL Editor do dashboard Supabase.`
    );
    this.name = "TabelasV2AusentesError";
  }
}

/** Gravação otimista falhou: a versão no destino não é a esperada. */
export class ErroConcorrencia extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroConcorrencia";
  }
}

export interface PersistenciaV2 {
  /** Insere um run e retorna o id. */
  inserirRun(run: RunRegistro): Promise<string>;
  atualizarRun(id: string, patch: Partial<RunRegistro>): Promise<void>;
  inserirReview(review: ReviewRegistro): Promise<string>;
  inserirSpec(spec: SpecRegistro): Promise<string>;
  /** Maior versão de spec já persistida para (projeto, capítulo); 0 se nenhuma. */
  maiorVersaoSpec(projectId: string, capitulo: number): Promise<number>;
  /** Ficha (scene-spec) da MAIOR versão persistida para (projeto, capítulo); null se nenhuma. */
  lerFichaMaisRecente(projectId: string, capitulo: number): Promise<SceneSpec | null>;
  /**
   * Ficha da maior versão de CADA capítulo do projeto, em UMA leitura.
   * Existe para não fazer N consultas por capítulo escrito: o pacote do arquiteto
   * e do contextualizador precisam do passado inteiro condensado, e o gate de
   * rotação precisa do fio de cada capítulo.
   */
  lerFichasMaisRecentes(projectId: string): Promise<{ capitulo: number; ficha: SceneSpec }[]>;
  lerEstado(projectId: string): Promise<EstadoCanonico | null>;
  /** Grava com versao+1 (optimistic lock); ErroConcorrencia se a versão esperada divergir. */
  gravarEstado(estado: EstadoCanonico): Promise<void>;
  disponivel(): Promise<boolean>;
  /** Capacidades aditivas da migração literária; opcionais para preservar mocks antigos. */
  inserirArtefatoLiterario?(artefato: ArtefatoLiterarioRegistro): Promise<string>;
  lerArtefatoLiterarioMaisRecente?(projectId: string, kind: string, status?: StatusArtefatoLiterario[]): Promise<ArtefatoLiterarioRegistro | null>;
  inserirFatoTemporal?(fato: FatoTemporalRegistro): Promise<string>;
  lerFatosTemporais?(projectId: string): Promise<FatoTemporalRegistro[]>;
  inserirInconsistencia?(inconsistencia: InconsistenciaRegistro): Promise<string>;
  lerInconsistencias?(projectId: string): Promise<InconsistenciaRegistro[]>;
}

// ---------------------------------------------------------------------------
// Supabase (produção pós-DDL)
// ---------------------------------------------------------------------------

/** Erro PostgREST de tabela inexistente (DDL não aplicada). */
function tabelaAusente(erro: { code?: string; message?: string } | null): boolean {
  if (!erro) return false;
  return (
    erro.code === "42P01" ||
    erro.code === "PGRST205" ||
    (erro.message ?? "").includes("Could not find the table")
  );
}

/** Falha transitória de rede (supabase-js LANÇA nesses casos; erros de banco voltam em `error`). */
function falhaTransitoriaDeRede(e: unknown): boolean {
  const msg = e instanceof Error ? `${e.message} ${(e.cause as Error | undefined)?.message ?? ""}` : String(e);
  return /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang up/i.test(msg);
}

export class SupabasePersistencia implements PersistenciaV2 {
  // Import tardio: módulos que só usam DiscoPersistencia (testes) não exigem .env.
  private async cliente() {
    const { sb, OWNER } = await import("../supabase.js");
    return { sb, OWNER };
  }

  /**
   * Retenta SÓ falha transitória de rede; erro de banco propaga direto.
   * Backoff 2s/8s/30s/60s/120s — uma oscilação de minutos no Supabase matava um
   * runner de horas (canário hoover 2026-07-21 perdeu a prosa do capítulo em
   * memória por esgotar 3 retries em ~40s).
   */
  private async comRede<T>(fn: () => Promise<T>): Promise<T> {
    const esperas = [2000, 8000, 30000, 60000, 120000];
    for (let tentativa = 0; ; tentativa++) {
      try {
        return await fn();
      } catch (e) {
        if (!falhaTransitoriaDeRede(e) || tentativa >= esperas.length) throw e;
        console.warn(`[engine-v2] rede instável (${(e as Error).message}); retentando em ${esperas[tentativa] / 1000}s…`);
        await new Promise((r) => setTimeout(r, esperas[tentativa]));
      }
    }
  }

  private conferir(erro: { code?: string; message?: string } | null, contexto: string): void {
    if (!erro) return;
    if (tabelaAusente(erro)) throw new TabelasV2AusentesError(contexto);
    throw new Error(`${contexto}: ${erro.message ?? JSON.stringify(erro)}`);
  }

  async inserirRun(run: RunRegistro): Promise<string> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { data, error } = await sb
        .from("engine_runs")
        .insert({ ...run, owner: OWNER })
        .select("id")
        .single();
      this.conferir(error, "engine_runs.insert");
      return (data as { id: string }).id;
    });
  }

  async atualizarRun(id: string, patch: Partial<RunRegistro>): Promise<void> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { error } = await sb.from("engine_runs").update(patch).eq("id", id).eq("owner", OWNER);
      this.conferir(error, "engine_runs.update");
    });
  }

  async inserirReview(review: ReviewRegistro): Promise<string> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { data, error } = await sb
        .from("engine_reviews")
        .insert({ ...review, owner: OWNER })
        .select("id")
        .single();
      this.conferir(error, "engine_reviews.insert");
      return (data as { id: string }).id;
    });
  }

  async inserirSpec(spec: SpecRegistro): Promise<string> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { data, error } = await sb
        .from("engine_scene_specs")
        .insert({ ...spec, owner: OWNER })
        .select("id")
        .single();
      this.conferir(error, "engine_scene_specs.insert");
      return (data as { id: string }).id;
    });
  }

  async inserirArtefatoLiterario(artefato: ArtefatoLiterarioRegistro): Promise<string> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { data, error } = await sb.from("engine_literary_artifacts")
        .insert({ ...artefato, owner: OWNER }).select("id").single();
      if (error?.code === "23505") {
        const existente = await sb.from("engine_literary_artifacts").select("id,content_hash")
          .eq("owner", OWNER).eq("artifact_kind", artefato.artifact_kind)
          .eq("scope_type", artefato.scope_type).eq("scope_id", artefato.scope_id)
          .eq("version", artefato.version).maybeSingle();
        this.conferir(existente.error, "engine_literary_artifacts.select_idempotente");
        if (existente.data && (existente.data as { content_hash: string }).content_hash === artefato.content_hash) {
          return (existente.data as { id: string }).id;
        }
        throw new ErroConcorrencia(`versão ${artefato.version} de ${artefato.artifact_kind} já existe com outro hash`);
      }
      this.conferir(error, "engine_literary_artifacts.insert");
      return (data as { id: string }).id;
    });
  }

  async lerArtefatoLiterarioMaisRecente(projectId: string, kind: string, status: StatusArtefatoLiterario[] = ["approved", "opted_out"]): Promise<ArtefatoLiterarioRegistro | null> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { data, error } = await sb.from("engine_literary_artifacts").select("*")
        .eq("owner", OWNER).eq("project_id", projectId).eq("artifact_kind", kind)
        .in("status", status).order("version", { ascending: false }).limit(1).maybeSingle();
      this.conferir(error, "engine_literary_artifacts.select");
      return data as ArtefatoLiterarioRegistro | null;
    });
  }

  async inserirFatoTemporal(fato: FatoTemporalRegistro): Promise<string> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { data, error } = await sb.from("engine_temporal_facts")
        .upsert({ ...fato, owner: OWNER }, { onConflict: "owner,project_id,logical_id" })
        .select("id").single();
      if (error?.code === "23505") {
        const existente = await sb.from("engine_temporal_facts").select("id")
          .eq("owner", OWNER).eq("project_id", fato.project_id)
          .eq("logical_id", fato.logical_id).maybeSingle();
        this.conferir(existente.error, "engine_temporal_facts.select_idempotente");
        if (existente.data) return (existente.data as { id: string }).id;
      }
      this.conferir(error, "engine_temporal_facts.insert");
      return (data as { id: string }).id;
    });
  }

  async lerFatosTemporais(projectId: string): Promise<FatoTemporalRegistro[]> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { data, error } = await sb.from("engine_temporal_facts").select("*")
        .eq("owner", OWNER).eq("project_id", projectId).is("invalidated_at", null).order("valid_from_chapter");
      this.conferir(error, "engine_temporal_facts.select");
      return (data ?? []) as FatoTemporalRegistro[];
    });
  }

  async inserirInconsistencia(inconsistencia: InconsistenciaRegistro): Promise<string> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { data, error } = await sb.from("engine_inconsistencies").insert({ ...inconsistencia, owner: OWNER }).select("id").single();
      if (error?.code === "23505") {
        const existente = await sb.from("engine_inconsistencies").select("id")
          .eq("owner", OWNER).eq("project_id", inconsistencia.project_id)
          .eq(inconsistencia.id ? "id" : "occurrence_hash", inconsistencia.id ?? inconsistencia.occurrence_hash).maybeSingle();
        this.conferir(existente.error, "engine_inconsistencies.select_idempotente");
        if (existente.data) return (existente.data as { id: string }).id;
      }
      this.conferir(error, "engine_inconsistencies.insert");
      return (data as { id: string }).id;
    });
  }

  async lerInconsistencias(projectId: string): Promise<InconsistenciaRegistro[]> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { data, error } = await sb.from("engine_inconsistencies").select("*")
        .eq("owner", OWNER).eq("project_id", projectId).order("created_at");
      this.conferir(error, "engine_inconsistencies.select");
      return (data ?? []) as InconsistenciaRegistro[];
    });
  }

  async maiorVersaoSpec(projectId: string, capitulo: number): Promise<number> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { data, error } = await sb
        .from("engine_scene_specs")
        .select("versao")
        .eq("project_id", projectId)
        .eq("capitulo", capitulo)
        .eq("owner", OWNER)
        .order("versao", { ascending: false })
        .limit(1)
        .maybeSingle();
      this.conferir(error, "engine_scene_specs.select");
      return (data as { versao: number } | null)?.versao ?? 0;
    });
  }

  async lerFichaMaisRecente(projectId: string, capitulo: number): Promise<SceneSpec | null> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { data, error } = await sb
        .from("engine_scene_specs")
        .select("ficha")
        .eq("project_id", projectId)
        .eq("capitulo", capitulo)
        .eq("owner", OWNER)
        .order("versao", { ascending: false })
        .limit(1)
        .maybeSingle();
      this.conferir(error, "engine_scene_specs.select_ficha");
      return (data as { ficha: SceneSpec } | null)?.ficha ?? null;
    });
  }

  async lerFichasMaisRecentes(projectId: string): Promise<{ capitulo: number; ficha: SceneSpec }[]> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { data, error } = await sb
        .from("engine_scene_specs")
        .select("capitulo, versao, ficha")
        .eq("project_id", projectId)
        .eq("owner", OWNER)
        .order("capitulo", { ascending: true })
        .order("versao", { ascending: true });
      this.conferir(error, "engine_scene_specs.select_fichas");
      // Ordenado por versão crescente: a última gravação de cada capítulo vence.
      const porCapitulo = new Map<number, SceneSpec>();
      for (const l of (data ?? []) as { capitulo: number; ficha: SceneSpec }[]) {
        if (l.ficha) porCapitulo.set(l.capitulo, l.ficha);
      }
      return [...porCapitulo.entries()]
        .map(([capitulo, ficha]) => ({ capitulo, ficha }))
        .sort((a, b) => a.capitulo - b.capitulo);
    });
  }

  async lerEstado(projectId: string): Promise<EstadoCanonico | null> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { data, error } = await sb
        .from("engine_state")
        .select("project_id, engine_version, versao, doc, updated_at")
        .eq("project_id", projectId)
        .eq("owner", OWNER)
        .maybeSingle();
      this.conferir(error, "engine_state.select");
      return (data as EstadoCanonico | null) ?? null;
    });
  }

  async gravarEstado(estado: EstadoCanonico): Promise<void> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const proxima = estado.versao + 1;
      if (estado.versao === 0) {
        // Insert inicial: só quando a linha não existe; conflito de chave = corrida perdida.
        const { error } = await sb.from("engine_state").insert({
          project_id: estado.project_id,
          owner: OWNER,
          engine_version: estado.engine_version,
          versao: proxima,
          doc: estado.doc,
        });
        if (error && error.code === "23505") {
          throw new ErroConcorrencia(`engine_state já existe para ${estado.project_id} (insert inicial perdeu a corrida)`);
        }
        this.conferir(error, "engine_state.insert");
      } else {
        const { data, error } = await sb
          .from("engine_state")
          .update({ engine_version: estado.engine_version, versao: proxima, doc: estado.doc })
          .eq("project_id", estado.project_id)
          .eq("owner", OWNER)
          .eq("versao", estado.versao)
          .select("project_id");
        this.conferir(error, "engine_state.update");
        if (!data || data.length === 0) {
          throw new ErroConcorrencia(
            `engine_state de ${estado.project_id}: versão esperada ${estado.versao} não encontrada (gravação concorrente)`
          );
        }
      }
      estado.versao = proxima;
    });
  }

  async disponivel(): Promise<boolean> {
    return this.comRede(async () => {
      const { sb, OWNER } = await this.cliente();
      const { error } = await sb.from("engine_state").select("project_id").eq("owner", OWNER).limit(1);
      this.conferir(error, "engine_state.probe");
      return true;
    });
  }
}

// ---------------------------------------------------------------------------
// Disco (fallback pré-DDL + testes) — grava em <dir>/engine-v2/
// ---------------------------------------------------------------------------

type LinhaJsonl =
  | { op: "insert"; registro: Record<string, unknown> }
  | { op: "update"; id: string; patch: Record<string, unknown> };

export class DiscoPersistencia implements PersistenciaV2 {
  private readonly base: string;

  constructor(dirProjeto: string) {
    this.base = path.join(dirProjeto, "engine-v2");
  }

  private caminho(nome: string): string {
    mkdirSync(this.base, { recursive: true });
    return path.join(this.base, nome);
  }

  private anexar(arquivo: string, linha: LinhaJsonl): void {
    appendFileSync(this.caminho(arquivo), JSON.stringify(linha) + "\n", "utf8");
  }

  /** Gravação atômica: escreve em .tmp e renomeia por cima. */
  private gravarAtomico(arquivo: string, conteudo: string): void {
    const destino = this.caminho(arquivo);
    const tmp = `${destino}.tmp`;
    writeFileSync(tmp, conteudo, "utf8");
    renameSync(tmp, destino);
  }

  private lerJsonl(arquivo: string): LinhaJsonl[] {
    const destino = path.join(this.base, arquivo);
    if (!existsSync(destino)) return [];
    return readFileSync(destino, "utf8")
      .split("\n")
      .filter((l) => l.trim().length > 0)
      .map((l) => JSON.parse(l) as LinhaJsonl);
  }

  async inserirRun(run: RunRegistro): Promise<string> {
    const id = run.id ?? randomUUID();
    this.anexar("runs.jsonl", { op: "insert", registro: { ...run, id } });
    return id;
  }

  async atualizarRun(id: string, patch: Partial<RunRegistro>): Promise<void> {
    this.anexar("runs.jsonl", { op: "update", id, patch: patch as Record<string, unknown> });
  }

  /** Reconstrói os runs a partir do jsonl (insert + updates aplicados em ordem). */
  async lerRuns(): Promise<RunRegistro[]> {
    const porId = new Map<string, RunRegistro>();
    for (const linha of this.lerJsonl("runs.jsonl")) {
      if (linha.op === "insert") {
        const registro = linha.registro as unknown as RunRegistro;
        porId.set(registro.id!, registro);
      } else {
        const atual = porId.get(linha.id);
        if (atual) porId.set(linha.id, { ...atual, ...(linha.patch as Partial<RunRegistro>) });
      }
    }
    return [...porId.values()];
  }

  async inserirReview(review: ReviewRegistro): Promise<string> {
    const id = review.id ?? randomUUID();
    this.anexar("reviews.jsonl", { op: "insert", registro: { ...review, id } });
    return id;
  }

  async inserirSpec(spec: SpecRegistro): Promise<string> {
    const id = spec.id ?? randomUUID();
    this.anexar("specs.jsonl", { op: "insert", registro: { ...spec, id } });
    return id;
  }

  async inserirArtefatoLiterario(artefato: ArtefatoLiterarioRegistro): Promise<string> {
    const existente = this.lerJsonl("literary-artifacts.jsonl")
      .filter((l): l is Extract<LinhaJsonl, { op: "insert" }> => l.op === "insert")
      .map((l) => l.registro as unknown as ArtefatoLiterarioRegistro)
      .find((a) => a.artifact_kind === artefato.artifact_kind && a.scope_type === artefato.scope_type && a.scope_id === artefato.scope_id && a.version === artefato.version);
    if (existente) {
      if (existente.content_hash !== artefato.content_hash) throw new ErroConcorrencia(`versão ${artefato.version} de ${artefato.artifact_kind} já existe com outro hash`);
      return existente.id!;
    }
    const id = artefato.id ?? randomUUID();
    this.anexar("literary-artifacts.jsonl", { op: "insert", registro: { ...artefato, id } });
    return id;
  }

  async lerArtefatoLiterarioMaisRecente(projectId: string, kind: string, status: StatusArtefatoLiterario[] = ["approved", "opted_out"]): Promise<ArtefatoLiterarioRegistro | null> {
    return this.lerJsonl("literary-artifacts.jsonl")
      .filter((l): l is Extract<LinhaJsonl, { op: "insert" }> => l.op === "insert")
      .map((l) => l.registro as unknown as ArtefatoLiterarioRegistro)
      .filter((a) => a.project_id === projectId && a.artifact_kind === kind && status.includes(a.status))
      .sort((a, b) => b.version - a.version)[0] ?? null;
  }

  async inserirFatoTemporal(fato: FatoTemporalRegistro): Promise<string> {
    const existentes = await this.lerFatosTemporais(fato.project_id, true);
    const existente = existentes.find((f) => f.logical_id === fato.logical_id);
    if (existente?.id) {
      if (existente.source_hash !== fato.source_hash || existente.state_status !== fato.state_status || existente.valid_until_chapter !== fato.valid_until_chapter) {
        this.anexar("temporal-facts.jsonl", { op: "update", id: existente.id, patch: { ...fato, id: existente.id } as unknown as Record<string, unknown> });
      }
      return existente.id;
    }
    const id = fato.id ?? randomUUID();
    this.anexar("temporal-facts.jsonl", { op: "insert", registro: { ...fato, id } });
    return id;
  }

  async lerFatosTemporais(projectId: string, incluirInvalidados = false): Promise<FatoTemporalRegistro[]> {
    const porId = new Map<string, FatoTemporalRegistro>();
    for (const linha of this.lerJsonl("temporal-facts.jsonl")) {
      if (linha.op === "insert") {
        const fato = linha.registro as unknown as FatoTemporalRegistro;
        porId.set(fato.id!, fato);
      } else {
        const atual = porId.get(linha.id);
        if (atual) porId.set(linha.id, { ...atual, ...(linha.patch as Partial<FatoTemporalRegistro>) });
      }
    }
    return [...porId.values()].filter((f) => f.project_id === projectId && (incluirInvalidados || !f.invalidated_at));
  }

  async inserirInconsistencia(inconsistencia: InconsistenciaRegistro): Promise<string> {
    const existente = this.lerJsonl("inconsistencies.jsonl")
      .filter((l): l is Extract<LinhaJsonl, { op: "insert" }> => l.op === "insert")
      .map((l) => l.registro as unknown as InconsistenciaRegistro)
      .find((i) => i.project_id === inconsistencia.project_id && i.occurrence_hash === inconsistencia.occurrence_hash);
    if (existente?.id) return existente.id;
    const id = inconsistencia.id ?? randomUUID();
    this.anexar("inconsistencies.jsonl", { op: "insert", registro: { ...inconsistencia, id } });
    return id;
  }

  async lerInconsistencias(projectId: string): Promise<InconsistenciaRegistro[]> {
    return this.lerJsonl("inconsistencies.jsonl").filter((l) => l.op === "insert")
      .map((l) => l.registro as unknown as InconsistenciaRegistro)
      .filter((i) => i.project_id === projectId);
  }

  async maiorVersaoSpec(projectId: string, capitulo: number): Promise<number> {
    let maior = 0;
    for (const linha of this.lerJsonl("specs.jsonl")) {
      if (linha.op !== "insert") continue;
      const r = linha.registro as { project_id?: string; capitulo?: number; versao?: number };
      if (r.project_id === projectId && r.capitulo === capitulo && typeof r.versao === "number" && r.versao > maior) {
        maior = r.versao;
      }
    }
    return maior;
  }

  async lerFichaMaisRecente(projectId: string, capitulo: number): Promise<SceneSpec | null> {
    let maior = 0;
    let ficha: SceneSpec | null = null;
    for (const linha of this.lerJsonl("specs.jsonl")) {
      if (linha.op !== "insert") continue;
      const r = linha.registro as { project_id?: string; capitulo?: number; versao?: number; ficha?: SceneSpec };
      if (r.project_id === projectId && r.capitulo === capitulo && typeof r.versao === "number" && r.versao >= maior && r.ficha) {
        maior = r.versao;
        ficha = r.ficha;
      }
    }
    return ficha;
  }

  async lerFichasMaisRecentes(projectId: string): Promise<{ capitulo: number; ficha: SceneSpec }[]> {
    const maiorVersao = new Map<number, number>();
    const fichas = new Map<number, SceneSpec>();
    for (const linha of this.lerJsonl("specs.jsonl")) {
      if (linha.op !== "insert") continue;
      const r = linha.registro as { project_id?: string; capitulo?: number; versao?: number; ficha?: SceneSpec };
      if (r.project_id !== projectId || typeof r.capitulo !== "number" || typeof r.versao !== "number" || !r.ficha) continue;
      if (r.versao >= (maiorVersao.get(r.capitulo) ?? 0)) {
        maiorVersao.set(r.capitulo, r.versao);
        fichas.set(r.capitulo, r.ficha);
      }
    }
    return [...fichas.entries()]
      .map(([capitulo, ficha]) => ({ capitulo, ficha }))
      .sort((a, b) => a.capitulo - b.capitulo);
  }

  async lerEstado(projectId: string): Promise<EstadoCanonico | null> {
    const destino = path.join(this.base, "estado.json");
    if (!existsSync(destino)) return null;
    const estado = JSON.parse(readFileSync(destino, "utf8")) as EstadoCanonico;
    return estado.project_id === projectId ? estado : null;
  }

  async gravarEstado(estado: EstadoCanonico): Promise<void> {
    const atual = await this.lerEstado(estado.project_id);
    const versaoNoDisco = atual?.versao ?? 0;
    if (versaoNoDisco !== estado.versao) {
      throw new ErroConcorrencia(
        `estado.json de ${estado.project_id}: versão esperada ${estado.versao}, no disco ${versaoNoDisco}`
      );
    }
    const proxima = estado.versao + 1;
    this.gravarAtomico(
      "estado.json",
      JSON.stringify({ ...estado, versao: proxima, updated_at: new Date().toISOString() }, null, 2)
    );
    estado.versao = proxima;
  }

  async disponivel(): Promise<boolean> {
    mkdirSync(this.base, { recursive: true });
    return true;
  }
}

// ---------------------------------------------------------------------------
// Fábrica: Supabase quando as tabelas existem; disco enquanto a DDL não roda
// ---------------------------------------------------------------------------

export interface PersistenciaCriada {
  persistencia: PersistenciaV2;
  /** true = tabelas V2 ausentes; operando em disco até a migração (UI mostra aviso). */
  migracaoPendente: boolean;
}

export async function criarPersistencia(opts: { dirProjeto: string }): Promise<PersistenciaCriada> {
  const supa = new SupabasePersistencia();
  try {
    await supa.disponivel();
    return { persistencia: supa, migracaoPendente: false };
  } catch (e) {
    if (!(e instanceof TabelasV2AusentesError)) throw e;
    console.warn(
      `[engine-v2] ${e.message} Operando em fallback de disco (${path.join(opts.dirProjeto, "engine-v2")}) até a migração.`
    );
    return { persistencia: new DiscoPersistencia(opts.dirProjeto), migracaoPendente: true };
  }
}
