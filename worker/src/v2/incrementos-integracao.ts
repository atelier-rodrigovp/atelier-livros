/**
 * Fronteira impura dos incrementos literarios. Os modulos de dominio continuam
 * puros; somente este arquivo traduz resultados validados para persistencia e
 * para o contexto compilado da Engine V2.
 */
import type { Instrucao, SecaoContexto } from "./compilador.js";
import { hashText } from "../quality-state.js";
import { executarFactCheckExterno, type OpcoesFactCheckExterno, type RelatorioFactCheckExterno } from "./factcheck-externo.js";
import type { EstadoTemporal, GrafoTemporal } from "./grafo-temporal.js";
import { hashJsonCanonico } from "./hash.js";
import { blockerComprovado, normalizarOcorrencia, type OcorrenciaInconsistencia } from "./inconsistencias.js";
import { insumoDiferenciacaoParaFundacao, type InsumoDiferenciacaoFundacao, type MapaDiferenciacao } from "./mapa-diferenciacao.js";
import { executarOperacaoCirurgica, type EntradaOperacaoCirurgica, type OperacaoCirurgica } from "./operacoes-cirurgicas.js";
import { executarPairwise, type EntradaPairwise, type ResultadoPairwise } from "./pairwise.js";
import { instrucoesDaPersona, type PersonaResolvida } from "./persona-persistente.js";
import type {
  ArtefatoLiterarioRegistro,
  FatoTemporalRegistro,
  InconsistenciaRegistro,
  PersistenciaV2,
  StatusArtefatoLiterario,
} from "./persistencia.js";

export class ErroIntegracaoIncrementos extends Error {
  constructor(public readonly codigo: string, mensagem: string) {
    super(mensagem);
    this.name = "ErroIntegracaoIncrementos";
  }
}

function exigirCapacidade<T extends keyof PersistenciaV2>(persistencia: PersistenciaV2, metodo: T): NonNullable<PersistenciaV2[T]> {
  const fn = persistencia[metodo];
  if (typeof fn !== "function") {
    throw new ErroIntegracaoIncrementos(
      "MIGRACAO_INCREMENTOS_AUSENTE",
      `persistencia nao oferece ${String(metodo)}; aplique engine_v2_incrementos_literarios.sql`
    );
  }
  return fn.bind(persistencia) as NonNullable<PersistenciaV2[T]>;
}

export async function persistirArtefatoLiterario(
  persistencia: PersistenciaV2,
  artefato: ArtefatoLiterarioRegistro
): Promise<string> {
  if (artefato.content_hash !== hashJsonCanonico(artefato.content)) {
    throw new ErroIntegracaoIncrementos("HASH_ARTEFATO_DIVERGENTE", `${artefato.artifact_kind} diverge do content_hash`);
  }
  return exigirCapacidade(persistencia, "inserirArtefatoLiterario")(artefato);
}

async function artefatoMaisRecente(
  persistencia: PersistenciaV2,
  projectId: string,
  kind: string,
  status: StatusArtefatoLiterario[] = ["approved", "opted_out"]
): Promise<ArtefatoLiterarioRegistro | null> {
  const artefato = await exigirCapacidade(persistencia, "lerArtefatoLiterarioMaisRecente")(projectId, kind, status);
  if (!artefato) return null;
  if (artefato.content_hash !== hashJsonCanonico(artefato.content)) {
    throw new ErroIntegracaoIncrementos("HASH_ARTEFATO_DIVERGENTE", `${kind} aprovado diverge do content_hash`);
  }
  if (artefato.status === "approved" && !artefato.approved_at) {
    throw new ErroIntegracaoIncrementos("APROVACAO_ARTEFATO_INVALIDA", `${kind} marcado approved sem approved_at`);
  }
  return artefato;
}

function textoInstrucao(chave: string, valor: string | string[]): string {
  return Array.isArray(valor) ? `${chave}: ${valor.join("; ")}` : `${chave}: ${valor}`;
}

/** Persona aprovada vira regras estruturadas de camada 3, nunca amostra de prosa. */
export async function carregarInstrucoesPersonaAprovada(
  persistencia: PersistenciaV2,
  projectId: string
): Promise<Instrucao[]> {
  const artefato = await artefatoMaisRecente(persistencia, projectId, "persona-resolvida", ["approved"]);
  if (!artefato) return [];
  const persona = artefato.content as PersonaResolvida;
  if (persona?.schema !== "persona-persistente/v1") {
    throw new ErroIntegracaoIncrementos("PERSONA_APROVADA_INVALIDA", "artefato persona-resolvida nao tem schema persona-persistente/v1");
  }
  return Object.entries(instrucoesDaPersona(persona)).map(([chave, valor]) => ({
    texto: textoInstrucao(chave, valor),
    camada: "decisao_autor",
    fonte: `persona:${artefato.id ?? artefato.content_hash}`,
    chave: `persona.${chave}`,
    papeis: ["arquiteto_enredo", "arquiteto_cena", "escritor", "revisor_literario"],
  }));
}

/** Pre-condicao dura da fundacao: mapa aprovado ou opt-out aprovado/justificado. */
export async function carregarInsumoDiferenciacaoObrigatorio(
  persistencia: PersistenciaV2,
  projectId: string
): Promise<InsumoDiferenciacaoFundacao> {
  const artefato = await artefatoMaisRecente(persistencia, projectId, "mapa-diferenciacao");
  if (!artefato) {
    throw new ErroIntegracaoIncrementos("MAPA_DIFERENCIACAO_AUSENTE", "fundacao exige mapa de diferenciacao aprovado ou opt-out justificado");
  }
  try {
    const conteudo = artefato.content as MapaDiferenciacao;
    if (artefato.status === "opted_out") {
      const p = artefato.provenance as { decisao?: { justificativa?: string } } | null;
      const justificativa = p?.decisao?.justificativa?.trim() ?? conteudo.opt_out?.justificativa?.trim() ?? "";
      if (justificativa.length < 20) throw new Error("opt-out exige justificativa substantiva");
      return {
        schema: "insumo-diferenciacao-fundacao/v1",
        publico: conteudo.publico ?? "",
        promessa: conteudo.promessa ?? "",
        promessa_autoral: conteudo.promessa_autoral ?? "",
        semelhancas_de_posicionamento: [], diferencas_a_preservar: [],
        territorio_a_evitar: [...(conteudo.territorio_saturado ?? [])],
        elementos_proibidos: [...(conteudo.elementos_proibidos ?? [])],
        politica: "comparaveis_nao_sao_fonte_de_conteudo",
        opt_out_justificado: justificativa,
        mapa_hash: artefato.content_hash,
      };
    }
    // A UI aprova a versao imutavel na linha para nao alterar o content_hash.
    // O dominio exige a aprovacao junto do mapa; materializamos essa visao
    // somente em memoria, vinculada ao mesmo hash ja conferido acima.
    const mapa = conteudo.aprovacao || artefato.status !== "approved"
      ? conteudo
      : {
          ...conteudo,
          aprovacao: {
            schema: "mapa-diferenciacao-aprovado/v1" as const,
            hash: artefato.content_hash,
            aprovado_por: artefato.approved_by ?? "",
            aprovado_em: artefato.approved_at ?? "",
          },
        };
    if (artefato.status === "approved" && !mapa.aprovacao?.aprovado_por) {
      throw new Error("mapa aprovado sem identidade do autor na linha");
    }
    return insumoDiferenciacaoParaFundacao(mapa);
  } catch (e) {
    throw new ErroIntegracaoIncrementos("MAPA_DIFERENCIACAO_INVALIDO", (e as Error).message);
  }
}

export function secaoDiferenciacaoFundacao(insumo: InsumoDiferenciacaoFundacao): SecaoContexto {
  return {
    titulo: "DIFERENCIACAO APROVADA (INSUMO SANITIZADO)",
    texto: JSON.stringify(insumo),
    fonte: `mapa-diferenciacao:${insumo.mapa_hash}`,
    hash: insumo.mapa_hash,
  };
}

function confiancaNumerica(c: EstadoTemporal["confianca"]): number {
  return c === "alta" ? 0.9 : c === "media" ? 0.65 : 0.35;
}

/** UUID estavel derivado de sha256: concorrencia converge na PK sem apagar legado. */
function uuidDeterministico(hash: string): string {
  const h = hash.toLowerCase().replace(/[^0-9a-f]/g, "").padEnd(32, "0").slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export async function persistirGrafoTemporal(
  persistencia: PersistenciaV2,
  projectId: string,
  grafo: GrafoTemporal
): Promise<string[]> {
  const inserir = exigirCapacidade(persistencia, "inserirFatoTemporal");
  const ids: string[] = [];
  for (const estado of grafo.estados) {
    const origem = { ...estado.origem, logical_id: estado.id, derivado_de: estado.derivadoDe, estado: estado.estado };
    const sourceHash = hashJsonCanonico({ estado, projectId });
    const stableId = uuidDeterministico(hashJsonCanonico({ projectId, logicalId: estado.id }));
    const registro: FatoTemporalRegistro = {
      id: stableId,
      logical_id: estado.id,
      project_id: projectId,
      entity_key: estado.entidade,
      attribute: estado.atributo,
      value: estado.valor,
      valid_from_chapter: estado.validoDesde,
      valid_until_chapter: estado.validoAte,
      initial_event: estado.eventoInicial || null,
      final_event: estado.eventoFinal,
      evidence: estado.evidencia,
      confidence: confiancaNumerica(estado.confianca),
      origin: origem,
      supersedes_id: estado.substitui,
      contradicts_ids: [...estado.contradiz],
      source_hash: sourceHash,
      invalidated_at: estado.estado === "invalidado" ? new Date().toISOString() : null,
      state_status: estado.estado,
    };
    ids.push(await inserir(registro));
  }
  return ids;
}

/** Fatos persistidos entram no auditor como memoria longitudinal, nao como veredito. */
export async function secaoAuditoriaLongitudinal(
  persistencia: PersistenciaV2,
  projectId: string
): Promise<SecaoContexto | null> {
  if (!persistencia.lerFatosTemporais) return null;
  const fatos = await persistencia.lerFatosTemporais(projectId);
  const inconsistencias = persistencia.lerInconsistencias ? await persistencia.lerInconsistencias(projectId) : [];
  if (!fatos.length && !inconsistencias.length) return null;
  return {
    titulo: "AUDITORIA LONGITUDINAL",
    texto: [
      ...fatos.map((f) => `FATO ${f.entity_key}.${f.attribute}=${JSON.stringify(f.value)} [cap ${f.valid_from_chapter}-${f.valid_until_chapter ?? "atual"}] evidencia=${JSON.stringify(f.evidence)}`),
      ...inconsistencias.map((i) => `INCONSISTENCIA ${i.family}/${i.subtype} severidade=${i.severity} disposicao=${i.disposition} caps=${i.chapters.join(",")} anterior=${JSON.stringify(i.prior_evidence)} posterior=${JSON.stringify(i.later_evidence)}`),
    ].join("\n"),
    fonte: "engine_temporal_facts+engine_inconsistencies",
    hash: hashJsonCanonico({ fatos, inconsistencias }),
  };
}

export async function persistirInconsistencias(
  persistencia: PersistenciaV2,
  projectId: string,
  ocorrencias: OcorrenciaInconsistencia[]
): Promise<{ ids: string[]; blockers: OcorrenciaInconsistencia[] }> {
  const inserir = exigirCapacidade(persistencia, "inserirInconsistencia");
  const normalizadas = ocorrencias.map(normalizarOcorrencia);
  const ids: string[] = [];
  for (const o of normalizadas) {
    const registro: InconsistenciaRegistro = {
      project_id: projectId,
      taxonomy_id: o.taxonomiaId!,
      family: o.familia,
      subtype: o.subtipo,
      severity: o.severidade,
      prior_fact: { texto: o.fatoAnterior },
      prior_evidence: o.evidenciaAnterior ?? {},
      contradiction: { texto: o.contradicao },
      later_evidence: o.evidenciaPosterior ?? {},
      chapters: [...o.capitulos],
      offsets: o.offsets,
      explanation: o.explicacao,
      confidence: o.confianca,
      detector: o.detector,
      detector_version: o.versaoDetector,
      disposition: o.disposicao,
      source_hashes: [o.evidenciaAnterior?.artefato, o.evidenciaPosterior?.artefato].filter((x): x is string => Boolean(x)),
      occurrence_hash: "",
    };
    registro.occurrence_hash = hashJsonCanonico({ ...registro, occurrence_hash: undefined });
    registro.id = uuidDeterministico(registro.occurrence_hash);
    ids.push(await inserir(registro));
  }
  return { ids, blockers: normalizadas.filter(blockerComprovado) };
}

function artefatoDeResultado(projectId: string, kind: string, schema: string, scopeId: string, version: number, content: unknown): ArtefatoLiterarioRegistro {
  return {
    project_id: projectId,
    artifact_schema: schema,
    artifact_kind: kind,
    scope_type: "project",
    scope_id: scopeId,
    version,
    status: "pending_approval",
    content,
    provenance: [],
    approved_at: null,
    content_hash: hashJsonCanonico(content),
  };
}

export async function executarOperacaoPersistivel(opts: { persistencia: PersistenciaV2; projectId: string; scopeId: string; version: number; entrada: EntradaOperacaoCirurgica }): Promise<{ id: string; operacao: OperacaoCirurgica }> {
  const operacao = executarOperacaoCirurgica(opts.entrada);
  const id = await persistirArtefatoLiterario(opts.persistencia, artefatoDeResultado(opts.projectId, "operacao-cirurgica", operacao.schema, opts.scopeId, opts.version, operacao));
  return { id, operacao };
}

export interface MutadorDocumentoOperacao {
  ler(caminho: string): Promise<string>;
  gravarAtomico(caminho: string, conteudo: string): Promise<void>;
}

function exigirOperacaoAprovada(artefato: ArtefatoLiterarioRegistro): OperacaoCirurgica {
  if (artefato.artifact_kind !== "operacao-cirurgica" || artefato.status !== "approved") {
    throw new ErroIntegracaoIncrementos("OPERACAO_NAO_APROVADA", "aplicacao exige proposta de operacao aprovada pelo autor");
  }
  if (!artefato.approved_by || !artefato.approved_at) {
    throw new ErroIntegracaoIncrementos("APROVACAO_OPERACAO_INVALIDA", "operacao aprovada exige identidade e data");
  }
  if (artefato.content_hash !== hashJsonCanonico(artefato.content)) {
    throw new ErroIntegracaoIncrementos("HASH_ARTEFATO_DIVERGENTE", "operacao aprovada diverge do hash vinculado");
  }
  return artefato.content as OperacaoCirurgica;
}

/** Aplica somente a proposta aprovada e somente sobre o hash que ela avaliou. */
export async function aplicarOperacaoAprovada(opts: {
  persistencia: PersistenciaV2;
  projectId: string;
  artefato: ArtefatoLiterarioRegistro;
  mutador: MutadorDocumentoOperacao;
}): Promise<string> {
  const operacao = exigirOperacaoAprovada(opts.artefato);
  const atual = await opts.mutador.ler(operacao.alvo.caminho);
  if (hashTextSeguro(atual) !== operacao.hashes.documento_antes) {
    throw new ErroIntegracaoIncrementos("OPERACAO_CONCORRENTE", "documento mudou depois da proposta; gere uma nova operacao");
  }
  if (hashTextSeguro(operacao.resultado) !== operacao.hashes.documento_depois) {
    throw new ErroIntegracaoIncrementos("RESULTADO_OPERACAO_ADULTERADO", "resultado proposto diverge do hash aprovado");
  }
  await opts.mutador.gravarAtomico(operacao.alvo.caminho, operacao.resultado);
  const auditoria = {
    schema: "operacao-aplicada/v1",
    proposta_id: opts.artefato.id,
    proposta_hash: opts.artefato.content_hash,
    documento_antes: operacao.hashes.documento_antes,
    documento_depois: operacao.hashes.documento_depois,
    caminho: operacao.alvo.caminho,
    aplicado_em: new Date().toISOString(),
  };
  const registro = artefatoDeResultado(opts.projectId, "operacao-aplicada", auditoria.schema, opts.artefato.scope_id, opts.artefato.version, auditoria);
  registro.status = "draft";
  try {
    return await persistirArtefatoLiterario(opts.persistencia, registro);
  } catch (erro) {
    await opts.mutador.gravarAtomico(operacao.alvo.caminho, atual);
    throw erro;
  }
}

/** Rollback exige o mesmo after-hash; nunca sobrescreve edicao concorrente. */
export async function rollbackOperacaoAprovada(opts: {
  persistencia: PersistenciaV2;
  projectId: string;
  artefato: ArtefatoLiterarioRegistro;
  mutador: MutadorDocumentoOperacao;
}): Promise<string> {
  const operacao = exigirOperacaoAprovada(opts.artefato);
  const atual = await opts.mutador.ler(operacao.alvo.caminho);
  if (hashTextSeguro(atual) !== operacao.hashes.documento_depois) {
    throw new ErroIntegracaoIncrementos("ROLLBACK_CONCORRENTE", "rollback recusado porque o documento mudou apos a aplicacao");
  }
  const antes = atual.slice(0, operacao.diff.inicio) + operacao.diff.removido + atual.slice(operacao.diff.fim_depois);
  if (hashTextSeguro(antes) !== operacao.hashes.documento_antes) {
    throw new ErroIntegracaoIncrementos("ROLLBACK_INVALIDO", "texto restaurado diverge do hash anterior aprovado");
  }
  await opts.mutador.gravarAtomico(operacao.alvo.caminho, antes);
  const auditoria = {
    schema: "operacao-rollback/v1",
    proposta_id: opts.artefato.id,
    proposta_hash: opts.artefato.content_hash,
    documento_restaurado: operacao.hashes.documento_antes,
    caminho: operacao.alvo.caminho,
    revertido_em: new Date().toISOString(),
  };
  const registro = artefatoDeResultado(opts.projectId, "operacao-rollback", auditoria.schema, opts.artefato.scope_id, opts.artefato.version + 1, auditoria);
  registro.status = "draft";
  try {
    return await persistirArtefatoLiterario(opts.persistencia, registro);
  } catch (erro) {
    await opts.mutador.gravarAtomico(operacao.alvo.caminho, atual);
    throw erro;
  }
}

// Mantem a dependencia de hash na fronteira V2, sem expor texto em metadados.
function hashTextSeguro(texto: string): string {
  return hashText(texto);
}

export async function executarPairwisePersistivel(opts: { persistencia: PersistenciaV2; projectId: string; scopeId: string; version: number; entrada: EntradaPairwise }): Promise<{ id: string; resultado: ResultadoPairwise }> {
  const resultado = await executarPairwise(opts.entrada);
  const id = await persistirArtefatoLiterario(opts.persistencia, artefatoDeResultado(opts.projectId, "pairwise", resultado.schema, opts.scopeId, opts.version, resultado));
  return { id, resultado };
}

/** Opt-in separado do auditor interno. Desligado nao toca provedor nem persiste. */
export async function executarFactCheckExternoOptIn(opts: { habilitado: boolean; persistencia: PersistenciaV2; projectId: string; scopeId: string; version: number; texto: string; opcoes?: OpcoesFactCheckExterno }): Promise<{ id: string; relatorio: RelatorioFactCheckExterno } | null> {
  if (!opts.habilitado) return null;
  const relatorio = await executarFactCheckExterno(opts.texto, opts.opcoes ?? {});
  // O relatorio entregue ao caller preserva o texto; o artefato duravel guarda
  // hashes, claims localizados e fontes, nunca uma segunda copia do manuscrito.
  const persistivel = {
    ...relatorio,
    texto_original: undefined,
    texto_resultante: undefined,
    texto_hash: hashTextSeguro(opts.texto),
  };
  const id = await persistirArtefatoLiterario(opts.persistencia, artefatoDeResultado(opts.projectId, "factcheck-externo", relatorio.schema, opts.scopeId, opts.version, persistivel));
  return { id, relatorio };
}
