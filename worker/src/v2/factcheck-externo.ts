/**
 * Fact-check externo (tecnica 10).
 *
 * Este modulo nao e o auditor factual interno: ele consulta evidencia publica
 * por meio de um provedor injetado. Nao escolhe modelo, nao acessa a web
 * diretamente e nunca altera a obra.
 */

export const SCHEMA_FACTCHECK_EXTERNO = "factcheck-externo/v1" as const;

export const CLASSIFICACOES_ALEGACAO = [
  "fato_estavel",
  "fato_temporal",
  "opiniao",
  "hipotese",
  "ficcao",
  "fala",
  "narrador_nao_confiavel",
  "nao_verificavel",
] as const;

export type ClassificacaoAlegacao = (typeof CLASSIFICACOES_ALEGACAO)[number];
export type PrioridadeFactCheck = "critica" | "alta" | "media" | "baixa" | "nao_pesquisar";
export type TipoFonteExterna = "primaria" | "secundaria";
export type ComparacaoEvidencia = "sustenta" | "contradiz" | "inconclusiva";

export interface AlegacaoExtraida {
  id: string;
  texto: string;
  inicio: number;
  fim: number;
  contexto?: string;
}

export interface ClassificacaoFornecida {
  classe: ClassificacaoAlegacao;
  justificativa: string;
  /** Risco editorial caso um fato pesquisavel esteja errado. */
  risco?: "alto" | "medio" | "baixo";
}

export interface FonteExterna {
  url: string;
  titulo: string;
  /** Data de publicacao ou atualizacao informada pela fonte, em ISO 8601. */
  data: string;
  trecho: string;
  confianca: number;
  tipo: TipoFonteExterna;
}

export interface ResultadoPesquisaExterna {
  consulta: string;
  fontes: FonteExterna[];
}

export interface ResultadoComparacao {
  resultado: ComparacaoEvidencia;
  explicacao: string;
  confianca: number;
  /** Correcao apenas proposta: jamais aplicada por este modulo. */
  correcao_sugerida?: string;
}

export interface ProvedorFactCheckExterno {
  readonly id: string;
  extrairAlegacoes(texto: string): Promise<AlegacaoExtraida[]>;
  classificar(alegacao: AlegacaoExtraida): Promise<ClassificacaoFornecida>;
  pesquisar(
    alegacao: AlegacaoExtraida,
    opcoes: { preferir_fontes_primarias: true; limite_fontes: number }
  ): Promise<ResultadoPesquisaExterna>;
  comparar(alegacao: AlegacaoExtraida, fontes: FonteExterna[]): Promise<ResultadoComparacao>;
}

export interface ItemRelatorioFactCheck {
  alegacao: AlegacaoExtraida;
  classificacao: ClassificacaoFornecida;
  prioridade: PrioridadeFactCheck;
  pesquisada: boolean;
  consulta?: string;
  fontes: FonteExterna[];
  comparacao?: ResultadoComparacao;
  preservada: boolean;
  acao: "nenhuma" | "solicitar_decisao";
  motivo_acao: string;
}

export interface RelatorioFactCheckExterno {
  schema: typeof SCHEMA_FACTCHECK_EXTERNO;
  provedor_id: string;
  texto_original: string;
  texto_resultante: string;
  reescrita_automatica: false;
  etapas: readonly [
    "extrair_alegacoes",
    "classificar",
    "priorizar",
    "pesquisar",
    "registrar_fontes",
    "comparar_claim_evidencia",
    "emitir_relatorio",
    "solicitar_decisao"
  ];
  itens: ItemRelatorioFactCheck[];
  decisoes_solicitadas: Array<{
    alegacao_id: string;
    motivo: string;
    opcoes: readonly ["preservar_texto", "autorizar_correcao", "buscar_mais_fontes"];
  }>;
}

export interface OpcoesFactCheckExterno {
  provedor?: ProvedorFactCheckExterno;
  limite_fontes?: number;
}

export class ErroFactCheckExterno extends Error {
  constructor(public readonly codigo: string, mensagem: string) {
    super(mensagem);
    this.name = "ErroFactCheckExterno";
  }
}

const ETAPAS = [
  "extrair_alegacoes",
  "classificar",
  "priorizar",
  "pesquisar",
  "registrar_fontes",
  "comparar_claim_evidencia",
  "emitir_relatorio",
  "solicitar_decisao",
] as const;

function falhar(codigo: string, mensagem: string): never {
  throw new ErroFactCheckExterno(codigo, mensagem);
}

function validarAlegacao(alegacao: AlegacaoExtraida, texto: string, ids: Set<string>): void {
  if (!alegacao.id.trim() || ids.has(alegacao.id)) falhar("ALEGACAO_INVALIDA", `id de alegacao ausente ou duplicado: ${alegacao.id}`);
  ids.add(alegacao.id);
  if (!Number.isInteger(alegacao.inicio) || !Number.isInteger(alegacao.fim) || alegacao.inicio < 0 || alegacao.fim <= alegacao.inicio) {
    falhar("ALEGACAO_NAO_LOCALIZAVEL", `alegacao ${alegacao.id} tem offsets invalidos`);
  }
  if (texto.slice(alegacao.inicio, alegacao.fim) !== alegacao.texto) {
    falhar("ALEGACAO_NAO_LOCALIZAVEL", `alegacao ${alegacao.id} nao corresponde ao trecho nos offsets informados`);
  }
}

function validarClassificacao(valor: ClassificacaoFornecida, id: string): void {
  if (!(CLASSIFICACOES_ALEGACAO as readonly string[]).includes(valor.classe) || !valor.justificativa.trim()) {
    falhar("CLASSIFICACAO_INVALIDA", `classificacao incompleta para alegacao ${id}`);
  }
}

function validarFonte(fonte: FonteExterna, alegacaoId: string): void {
  let url: URL;
  try { url = new URL(fonte.url); } catch { falhar("FONTE_NAO_LOCALIZAVEL", `URL invalida para alegacao ${alegacaoId}`); }
  if (!/^https?:$/.test(url.protocol) || !fonte.titulo.trim() || !fonte.trecho.trim()) {
    falhar("FONTE_INCOMPLETA", `fonte sem URL HTTP(S), titulo ou trecho para alegacao ${alegacaoId}`);
  }
  if (!fonte.data.trim() || Number.isNaN(Date.parse(fonte.data))) {
    falhar("FONTE_SEM_DATA", `fonte sem data ISO localizavel para alegacao ${alegacaoId}`);
  }
  if (!Number.isFinite(fonte.confianca) || fonte.confianca < 0 || fonte.confianca > 1) {
    falhar("CONFIANCA_INVALIDA", `confianca da fonte fora de 0..1 para alegacao ${alegacaoId}`);
  }
  if (fonte.tipo !== "primaria" && fonte.tipo !== "secundaria") {
    falhar("TIPO_FONTE_INVALIDO", `tipo de fonte invalido para alegacao ${alegacaoId}`);
  }
}

function validarComparacao(comparacao: ResultadoComparacao, id: string): void {
  if (!["sustenta", "contradiz", "inconclusiva"].includes(comparacao.resultado) || !comparacao.explicacao.trim()) {
    falhar("COMPARACAO_INVALIDA", `comparacao incompleta para alegacao ${id}`);
  }
  if (!Number.isFinite(comparacao.confianca) || comparacao.confianca < 0 || comparacao.confianca > 1) {
    falhar("CONFIANCA_INVALIDA", `confianca da comparacao fora de 0..1 para alegacao ${id}`);
  }
}

export function prioridadeDaAlegacao(classificacao: ClassificacaoFornecida): PrioridadeFactCheck {
  if (classificacao.classe !== "fato_estavel" && classificacao.classe !== "fato_temporal") return "nao_pesquisar";
  if (classificacao.classe === "fato_temporal" && classificacao.risco === "alto") return "critica";
  if (classificacao.classe === "fato_temporal" || classificacao.risco === "alto") return "alta";
  if (classificacao.risco === "baixo") return "baixa";
  return "media";
}

const PESO_PRIORIDADE: Record<PrioridadeFactCheck, number> = {
  critica: 0,
  alta: 1,
  media: 2,
  baixa: 3,
  nao_pesquisar: 4,
};

function motivoSemPesquisa(classe: ClassificacaoAlegacao): string {
  if (classe === "ficcao") return "ficcao deliberada preservada; nao deve ser corrigida por evidencia externa";
  if (classe === "fala") return "fala atribuida preservada como fala, sem promove-la a fato do narrador";
  if (classe === "narrador_nao_confiavel") return "enunciado preservado como recurso de narrador nao confiavel";
  return `${classe} nao e uma alegacao factual externa pesquisavel`;
}

/** Executa o pipeline puro e devolve relatorio; nunca persiste nem reescreve. */
export async function executarFactCheckExterno(
  texto: string,
  opcoes: OpcoesFactCheckExterno
): Promise<RelatorioFactCheckExterno> {
  const provedor = opcoes?.provedor;
  if (!provedor) falhar("PROVEDOR_FACTCHECK_AUSENTE", "fact-check externo exige um provedor configurado e injetado");
  if (!provedor.id?.trim()) falhar("PROVEDOR_FACTCHECK_INVALIDO", "provedor de fact-check precisa de id rastreavel");
  const limiteFontes = opcoes.limite_fontes ?? 5;
  if (!Number.isInteger(limiteFontes) || limiteFontes < 1) falhar("CONFIGURACAO_INVALIDA", "limite_fontes precisa ser inteiro positivo");

  const extraidas = await provedor.extrairAlegacoes(texto);
  const ids = new Set<string>();
  extraidas.forEach((alegacao) => validarAlegacao(alegacao, texto, ids));

  const classificadas = await Promise.all(extraidas.map(async (alegacao, ordem) => {
    const classificacao = await provedor.classificar(alegacao);
    validarClassificacao(classificacao, alegacao.id);
    return { alegacao, classificacao, prioridade: prioridadeDaAlegacao(classificacao), ordem };
  }));
  classificadas.sort((a, b) => PESO_PRIORIDADE[a.prioridade] - PESO_PRIORIDADE[b.prioridade] || a.ordem - b.ordem);

  const itens: ItemRelatorioFactCheck[] = [];
  for (const item of classificadas) {
    if (item.prioridade === "nao_pesquisar") {
      itens.push({
        alegacao: structuredClone(item.alegacao),
        classificacao: structuredClone(item.classificacao),
        prioridade: item.prioridade,
        pesquisada: false,
        fontes: [],
        preservada: true,
        acao: "nenhuma",
        motivo_acao: motivoSemPesquisa(item.classificacao.classe),
      });
      continue;
    }

    const pesquisa = await provedor.pesquisar(item.alegacao, {
      preferir_fontes_primarias: true,
      limite_fontes: limiteFontes,
    });
    if (!pesquisa.consulta?.trim()) falhar("PESQUISA_INVALIDA", `consulta ausente para alegacao ${item.alegacao.id}`);
    pesquisa.fontes.forEach((fonte) => validarFonte(fonte, item.alegacao.id));
    // A preferencia e verificavel no artefato: primarias aparecem antes, sem
    // descartar secundarias que possam ser necessarias para triangulacao.
    const fontes = pesquisa.fontes
      .map((fonte, ordem) => ({ fonte, ordem }))
      .sort((a, b) => Number(b.fonte.tipo === "primaria") - Number(a.fonte.tipo === "primaria") || a.ordem - b.ordem)
      .slice(0, limiteFontes)
      .map(({ fonte }) => structuredClone(fonte));
    const comparacao = await provedor.comparar(item.alegacao, fontes);
    validarComparacao(comparacao, item.alegacao.id);
    const precisaDecisao = comparacao.resultado !== "sustenta";
    itens.push({
      alegacao: structuredClone(item.alegacao),
      classificacao: structuredClone(item.classificacao),
      prioridade: item.prioridade,
      pesquisada: true,
      consulta: pesquisa.consulta,
      fontes,
      comparacao: structuredClone(comparacao),
      preservada: true,
      acao: precisaDecisao ? "solicitar_decisao" : "nenhuma",
      motivo_acao: precisaDecisao
        ? `evidencia ${comparacao.resultado}; o texto original foi preservado ate decisao humana`
        : "evidencia sustenta a alegacao; nenhuma alteracao proposta",
    });
  }

  const decisoes_solicitadas = itens
    .filter((item) => item.acao === "solicitar_decisao")
    .map((item) => ({
      alegacao_id: item.alegacao.id,
      motivo: item.motivo_acao,
      opcoes: ["preservar_texto", "autorizar_correcao", "buscar_mais_fontes"] as const,
    }));
  return {
    schema: SCHEMA_FACTCHECK_EXTERNO,
    provedor_id: provedor.id,
    texto_original: texto,
    texto_resultante: texto,
    reescrita_automatica: false,
    etapas: ETAPAS,
    itens,
    decisoes_solicitadas,
  };
}
