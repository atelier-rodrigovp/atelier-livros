// Engine V2 — taxonomia de inconsistências, sem nota nem veredito editorial.

export const TAXONOMIA_INCONSISTENCIAS = {
  cronologia_causalidade: [
    "tempo_absoluto", "duracao", "simultaneidade", "efeito_sem_causa", "violacao_causal", "elemento_abandonado",
  ],
  memoria_capacidade: ["memoria", "conhecimento", "habilidade_flutuante", "habilidade_esquecida"],
  mundo: ["regra_central", "norma_social", "geografia"],
  identidade_quantidade: ["aparencia", "nomenclatura", "quantidade"],
  narrativa_estilo: ["perspectiva", "tom", "mudanca_de_estilo"],
} as const;

export type FamiliaInconsistencia = keyof typeof TAXONOMIA_INCONSISTENCIAS;
export type SubtipoInconsistencia = (typeof TAXONOMIA_INCONSISTENCIAS)[FamiliaInconsistencia][number];
export type SeveridadeInconsistencia = "sinal" | "menor" | "maior" | "blocker";

export const SUBTIPO_POR_ID_INCONSISTENCIA = {
  "INC-01": "tempo_absoluto", "INC-02": "duracao", "INC-03": "simultaneidade",
  "INC-04": "efeito_sem_causa", "INC-05": "violacao_causal", "INC-06": "elemento_abandonado",
  "INC-07": "memoria", "INC-08": "conhecimento", "INC-09": "habilidade_flutuante",
  "INC-10": "habilidade_esquecida", "INC-11": "regra_central", "INC-12": "norma_social",
  "INC-13": "geografia", "INC-14": "aparencia", "INC-15": "nomenclatura",
  "INC-16": "quantidade", "INC-17": "perspectiva", "INC-18": "tom", "INC-19": "mudanca_de_estilo",
} as const satisfies Record<`INC-${string}`, SubtipoInconsistencia>;
export const ID_POR_SUBTIPO_INCONSISTENCIA = Object.fromEntries(
  Object.entries(SUBTIPO_POR_ID_INCONSISTENCIA).map(([id, subtipo]) => [subtipo, id])
) as Record<SubtipoInconsistencia, `INC-${string}`>;
export type DisposicaoInconsistencia =
  | "contradicao_confirmada"
  | "evolucao_legitima"
  | "falso_positivo"
  | "evidencia_insuficiente"
  | "pendente";

export interface EvidenciaInconsistencia {
  capitulo: number;
  trecho: string;
  offsetInicio: number;
  offsetFim: number;
  artefato?: string;
}

export interface OcorrenciaInconsistencia {
  id: string;
  taxonomiaId?: `INC-${string}`;
  familia: FamiliaInconsistencia;
  subtipo: SubtipoInconsistencia;
  severidade: SeveridadeInconsistencia;
  fatoAnterior: string;
  evidenciaAnterior?: EvidenciaInconsistencia | null;
  contradicao: string;
  evidenciaPosterior?: EvidenciaInconsistencia | null;
  capitulos: [number, number];
  offsets: [[number, number], [number, number]];
  explicacao: string;
  confianca: number;
  detector: string;
  versaoDetector: string;
  disposicao: DisposicaoInconsistencia;
}

export interface RelatorioInconsistencias {
  escopo: "incremental" | "livro_inteiro";
  ocorrencias: OcorrenciaInconsistencia[];
  blockers: OcorrenciaInconsistencia[];
  densidadePorMilPalavras: number;
  palavrasAvaliadas: number;
}

const familiaPorSubtipo = new Map<SubtipoInconsistencia, FamiliaInconsistencia>(
  Object.entries(TAXONOMIA_INCONSISTENCIAS).flatMap(([familia, subtipos]) =>
    subtipos.map((subtipo) => [subtipo, familia as FamiliaInconsistencia] as const)
  )
);

export function familiaDoSubtipo(subtipo: SubtipoInconsistencia): FamiliaInconsistencia {
  const familia = familiaPorSubtipo.get(subtipo);
  if (!familia) throw new Error(`subtipo de inconsistência inválido: ${subtipo}`);
  return familia;
}

export function evidenciaLocalizavel(e: EvidenciaInconsistencia | null | undefined): e is EvidenciaInconsistencia {
  return !!e && Number.isInteger(e.capitulo) && e.capitulo >= 1 && e.trecho.trim().length >= 8 &&
    Number.isInteger(e.offsetInicio) && Number.isInteger(e.offsetFim) && e.offsetInicio >= 0 && e.offsetFim > e.offsetInicio;
}

function identidadeEvidencia(e: EvidenciaInconsistencia): string {
  return [e.artefato?.trim() ?? "", e.capitulo, e.offsetInicio, e.offsetFim, e.trecho.normalize("NFC").trim()].join("|");
}

/** As duas pontas precisam ser localizáveis e não podem ser a mesma ocorrência reutilizada. */
export function evidenciasIndependentes(
  anterior: EvidenciaInconsistencia | null | undefined,
  posterior: EvidenciaInconsistencia | null | undefined
): boolean {
  return evidenciaLocalizavel(anterior) && evidenciaLocalizavel(posterior) &&
    identidadeEvidencia(anterior) !== identidadeEvidencia(posterior);
}

/** Blocker exige contradição confirmada e as DUAS pontas localizáveis. */
export function blockerComprovado(o: OcorrenciaInconsistencia): boolean {
  return o.severidade === "blocker" && o.disposicao === "contradicao_confirmada" &&
    evidenciasIndependentes(o.evidenciaAnterior, o.evidenciaPosterior);
}

/**
 * Normaliza um achado sem promover severidade. Evolução legítima jamais é
 * contradição; blocker sem duas evidências é rebaixado para evidência insuficiente.
 */
export function normalizarOcorrencia(o: OcorrenciaInconsistencia): OcorrenciaInconsistencia {
  if (familiaDoSubtipo(o.subtipo) !== o.familia) throw new Error(`${o.subtipo} não pertence à família ${o.familia}`);
  if (!Number.isFinite(o.confianca) || o.confianca < 0 || o.confianca > 1) throw new Error("confiança deve estar entre 0 e 1");
  const anteriorOk = evidenciaLocalizavel(o.evidenciaAnterior);
  const posteriorOk = evidenciaLocalizavel(o.evidenciaPosterior);
  const evidenciaAnterior = o.evidenciaAnterior;
  const evidenciaPosterior = o.evidenciaPosterior;
  const normalizada: OcorrenciaInconsistencia = {
    ...o,
    taxonomiaId: ID_POR_SUBTIPO_INCONSISTENCIA[o.subtipo],
    capitulos: [o.evidenciaAnterior?.capitulo ?? o.capitulos[0], o.evidenciaPosterior?.capitulo ?? o.capitulos[1]],
    offsets: [
      anteriorOk && evidenciaAnterior ? [evidenciaAnterior.offsetInicio, evidenciaAnterior.offsetFim] : o.offsets[0],
      posteriorOk && evidenciaPosterior ? [evidenciaPosterior.offsetInicio, evidenciaPosterior.offsetFim] : o.offsets[1],
    ],
  };
  if (normalizada.disposicao === "evolucao_legitima") {
    return { ...normalizada, severidade: "sinal" };
  }
  if (normalizada.severidade === "blocker" && (!anteriorOk || !posteriorOk || !evidenciasIndependentes(evidenciaAnterior, evidenciaPosterior))) {
    return { ...normalizada, severidade: "maior", disposicao: "evidencia_insuficiente" };
  }
  return normalizada;
}

function chaveOcorrencia(o: OcorrenciaInconsistencia): string {
  return [o.detector, o.versaoDetector, o.subtipo, ...o.capitulos, ...o.offsets.flat()].join("|");
}

/** Une resultados incrementais sem duplicar o mesmo achado do detector. */
export function mesclarOcorrencias(
  existentes: OcorrenciaInconsistencia[],
  novas: OcorrenciaInconsistencia[]
): OcorrenciaInconsistencia[] {
  const mapa = new Map<string, OcorrenciaInconsistencia>();
  for (const o of [...existentes, ...novas]) mapa.set(chaveOcorrencia(o), normalizarOcorrencia(o));
  return [...mapa.values()].sort((a, b) => a.capitulos[0] - b.capitulos[0] || a.offsets[0][0] - b.offsets[0][0] || a.id.localeCompare(b.id));
}

export function relatarInconsistencias(entrada: {
  ocorrencias: OcorrenciaInconsistencia[];
  palavrasAvaliadas: number;
  escopo: "incremental" | "livro_inteiro";
  capituloIncremental?: number;
}): RelatorioInconsistencias {
  if (!Number.isFinite(entrada.palavrasAvaliadas) || entrada.palavrasAvaliadas < 0) throw new Error("palavrasAvaliadas inválido");
  if (entrada.escopo === "incremental" && (!Number.isInteger(entrada.capituloIncremental) || entrada.capituloIncremental! < 1)) {
    throw new Error("escopo incremental exige capituloIncremental");
  }
  const normalizadas = mesclarOcorrencias([], entrada.ocorrencias).filter((o) =>
    entrada.escopo === "livro_inteiro" || o.capitulos.includes(entrada.capituloIncremental!)
  );
  // Só contradições confirmadas entram na densidade; evolução/falso positivo e
  // pendência não inflam artificialmente o livro.
  const confirmadas = normalizadas.filter((o) => o.disposicao === "contradicao_confirmada");
  return {
    escopo: entrada.escopo,
    ocorrencias: normalizadas,
    blockers: normalizadas.filter(blockerComprovado),
    densidadePorMilPalavras: entrada.palavrasAvaliadas === 0 ? 0 : confirmadas.length * 1000 / entrada.palavrasAvaliadas,
    palavrasAvaliadas: entrada.palavrasAvaliadas,
  };
}
