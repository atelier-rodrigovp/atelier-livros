import { hashText } from "../quality-state.js";
import { hashJsonCanonico } from "./hash.js";

export const SCHEMA_OPERACOES_CIRURGICAS = "operacoes-cirurgicas/v1" as const;

export const TIPOS_OPERACAO = [
  "reforcar_com_dado",
  "acrescentar_fonte",
  "elaborar",
  "inserir_contexto_historico",
  "acrescentar_citacao",
  "comprimir_exposicao",
  "concretizar_abstracao",
  "aprofundar_interioridade",
  "elevar_pressao",
  "reparar_continuidade",
  "diferenciar_dialogo",
  "remover_repeticao",
  "fortalecer_causalidade",
  "preparar_promessa",
  "pagar_promessa",
] as const;

export type TipoOperacaoCirurgica = (typeof TIPOS_OPERACAO)[number];

const ID_POR_TIPO: Record<TipoOperacaoCirurgica, `OP-${string}`> = Object.fromEntries(
  TIPOS_OPERACAO.map((tipo, indice) => [tipo, `OP-${String(indice + 1).padStart(2, "0")}`])
) as Record<TipoOperacaoCirurgica, `OP-${string}`>;

const TIPOS_INTRINSECAMENTE_FACTUAIS = new Set<TipoOperacaoCirurgica>([
  "reforcar_com_dado",
  "acrescentar_fonte",
  "inserir_contexto_historico",
  "acrescentar_citacao",
]);

export interface EvidenciaOperacao {
  id: string;
  local: string;
  trecho: string;
  observacao: string;
}

export interface FonteOperacao {
  id: string;
  url: string;
  titulo: string;
  trecho: string;
  acessado_em: string;
  /** Hash do trecho capturado, e nao apenas da URL mutavel. */
  hash: string;
}

export interface InvariantesOperacao {
  fatos: string[];
  eventos: string[];
  adicionais?: string[];
}

export type PosCondicaoSolicitada =
  | { id: string; descricao: string; regra: "contem"; valor: string }
  | { id: string; descricao: string; regra: "nao_contem"; valor: string };

export interface ProvaMelhoria {
  eixo: string;
  antes: number;
  depois: number;
  evidencia_antes: string;
  evidencia_depois: string;
  metodo: string;
}

export interface ChecagemRevalidacao {
  id: string;
  eixo: string;
  verificar: (antes: string, depois: string) => { ok: boolean; evidencia: string };
}

export interface EntradaOperacaoCirurgica {
  documento: { caminho: string; conteudo: string };
  tipo: TipoOperacaoCirurgica;
  alvo: { inicio: number; fim: number; trecho: string };
  evidencia: EvidenciaOperacao[];
  parametros: {
    substituicao: string;
    factual?: boolean;
    fontes?: FonteOperacao[];
    [chave: string]: unknown;
  };
  invariantes: InvariantesOperacao;
  pos_condicoes: PosCondicaoSolicitada[];
  prova_melhoria: ProvaMelhoria;
  revalidacoes: ChecagemRevalidacao[];
  contexto_diff?: number;
}

export interface OperacaoCirurgica {
  schema: typeof SCHEMA_OPERACOES_CIRURGICAS;
  operacao_id: `OP-${string}`;
  tipo: TipoOperacaoCirurgica;
  alvo: {
    caminho: string;
    inicio: number;
    fim: number;
    trecho: string;
  };
  evidencia: EvidenciaOperacao[];
  parametros: Omit<EntradaOperacaoCirurgica["parametros"], "fontes"> & { fontes: FonteOperacao[] };
  invariantes: InvariantesOperacao;
  escopo: {
    inicio: number;
    fim_antes: number;
    fim_depois: number;
    prefixo_preservado: true;
    sufixo_preservado: true;
  };
  pos_condicoes: Array<PosCondicaoSolicitada & { atendida: true; evidencia: string }>;
  hashes: {
    documento_antes: string;
    documento_depois: string;
    alvo_antes: string;
    alvo_depois: string;
    operacao: string;
  };
  diff: {
    inicio: number;
    fim_antes: number;
    fim_depois: number;
    removido: string;
    adicionado: string;
    contexto_antes: string;
    contexto_depois: string;
  };
  prova_melhoria: ProvaMelhoria & { delta: number };
  revalidacao: {
    executada: true;
    checagens: Array<{ id: string; eixo: string; ok: true; evidencia: string }>;
  };
  resultado: string;
}

export class ErroOperacaoCirurgica extends Error {
  constructor(public readonly codigo: string, mensagem: string) {
    super(mensagem);
    this.name = "ErroOperacaoCirurgica";
  }
}

function falhar(codigo: string, mensagem: string): never {
  throw new ErroOperacaoCirurgica(codigo, mensagem);
}

function ocorrencias(texto: string, agulha: string): number {
  if (!agulha) return 0;
  let total = 0;
  let pos = 0;
  while ((pos = texto.indexOf(agulha, pos)) >= 0) {
    total++;
    pos += Math.max(1, agulha.length);
  }
  return total;
}

function validarFonte(fonte: FonteOperacao): void {
  let url: URL;
  try {
    url = new URL(fonte.url);
  } catch {
    falhar("FONTE_INVALIDA", `fonte ${fonte.id} tem URL invalida`);
  }
  if (!/^https?:$/.test(url.protocol) || !fonte.titulo.trim() || !fonte.trecho.trim()) {
    falhar("FONTE_INVALIDA", `fonte ${fonte.id} esta incompleta`);
  }
  if (Number.isNaN(Date.parse(fonte.acessado_em))) {
    falhar("FONTE_INVALIDA", `fonte ${fonte.id} nao tem timestamp ISO valido`);
  }
  if (fonte.hash !== hashText(fonte.trecho)) {
    falhar("HASH_FONTE_DIVERGENTE", `captura da fonte ${fonte.id} diverge do hash`);
  }
}

/**
 * Produz uma proposta auditavel e o texto candidato. Nao escreve em disco.
 * O chamador continua responsavel por autorizar e persistir a mutacao.
 */
export function executarOperacaoCirurgica(entrada: EntradaOperacaoCirurgica): OperacaoCirurgica {
  if (!(TIPOS_OPERACAO as readonly string[]).includes(entrada.tipo)) {
    falhar("TIPO_DESCONHECIDO", `tipo de operacao desconhecido: ${String(entrada.tipo)}`);
  }
  const { conteudo, caminho } = entrada.documento;
  const { inicio, fim, trecho } = entrada.alvo;
  if (!Number.isInteger(inicio) || !Number.isInteger(fim) || inicio < 0 || fim < inicio || fim > conteudo.length) {
    falhar("ESCOPO_INVALIDO", `span ${inicio}:${fim} esta fora do documento`);
  }
  if (!trecho || conteudo.slice(inicio, fim) !== trecho) {
    falhar("ALVO_AUSENTE", `alvo nao encontrado exatamente em ${caminho}:${inicio}-${fim}`);
  }
  if (!entrada.evidencia.length || entrada.evidencia.some((e) => !e.id || !e.local || !e.trecho || !e.observacao)) {
    falhar("EVIDENCIA_AUSENTE", "operacao exige evidencia localizada e explicada");
  }
  if (entrada.evidencia.some((e) => !conteudo.includes(e.trecho))) {
    falhar("EVIDENCIA_NAO_LOCALIZADA", "o trecho de evidencia precisa existir no documento anterior");
  }
  if (typeof entrada.parametros.substituicao !== "string" || entrada.parametros.substituicao === trecho) {
    falhar("MUTACAO_VAZIA", "a substituicao precisa alterar o alvo");
  }

  const fontes = entrada.parametros.fontes ?? [];
  fontes.forEach(validarFonte);
  const factual = entrada.parametros.factual === true || TIPOS_INTRINSECAMENTE_FACTUAIS.has(entrada.tipo);
  if (factual && !fontes.length) {
    falhar("FATO_SEM_FONTE", `${entrada.tipo} introduz conteudo factual e exige fonte capturada`);
  }

  const prefixo = conteudo.slice(0, inicio);
  const sufixo = conteudo.slice(fim);
  const resultado = prefixo + entrada.parametros.substituicao + sufixo;
  const fimDepois = inicio + entrada.parametros.substituicao.length;
  if (!resultado.startsWith(prefixo) || !resultado.endsWith(sufixo)) {
    falhar("ESCOPO_EXCEDIDO", "a mutacao alterou conteudo fora do span autorizado");
  }

  const invariantes = [
    ...entrada.invariantes.fatos.map((valor) => ({ classe: "fato", valor })),
    ...entrada.invariantes.eventos.map((valor) => ({ classe: "evento", valor })),
    ...(entrada.invariantes.adicionais ?? []).map((valor) => ({ classe: "invariante", valor })),
  ];
  for (const item of invariantes) {
    const antes = ocorrencias(conteudo, item.valor);
    if (!item.valor || antes === 0) {
      falhar("INVARIANTE_NAO_ANCORADA", `${item.classe} declarado nao existe no texto anterior: ${item.valor}`);
    }
    if (ocorrencias(resultado, item.valor) !== antes) {
      falhar("INVARIANTE_VIOLADA", `${item.classe} foi alterado pela operacao: ${item.valor}`);
    }
  }

  if (!entrada.pos_condicoes.length) falhar("POS_CONDICAO_AUSENTE", "operacao exige pos-condicao verificavel");
  const posCondicoes = entrada.pos_condicoes.map((condicao) => {
    const satisfeita = condicao.regra === "contem"
      ? entrada.parametros.substituicao.includes(condicao.valor)
      : !resultado.includes(condicao.valor);
    if (!satisfeita) falhar("POS_CONDICAO_FALHOU", `pos-condicao ${condicao.id} nao foi satisfeita`);
    return {
      ...condicao,
      atendida: true as const,
      evidencia: condicao.regra === "contem"
        ? `valor presente no texto resultante: ${condicao.valor}`
        : `valor ausente do texto resultante: ${condicao.valor}`,
    };
  });

  const prova = entrada.prova_melhoria;
  if (![prova.antes, prova.depois].every(Number.isFinite) || prova.depois <= prova.antes ||
      !prova.eixo.trim() || !prova.evidencia_antes.trim() || !prova.evidencia_depois.trim() || !prova.metodo.trim()) {
    falhar("MELHORIA_NAO_PROVADA", "a operacao exige ganho positivo, metodo e evidencias antes/depois");
  }
  if (!entrada.revalidacoes.length) falhar("REVALIDACAO_AUSENTE", "operacao exige ao menos uma revalidacao");
  const checagens = entrada.revalidacoes.map((checagem) => {
    const resposta = checagem.verificar(conteudo, resultado);
    if (!resposta.ok || !resposta.evidencia.trim()) {
      falhar("REVALIDACAO_FALHOU", `revalidacao ${checagem.id} falhou sem autorizar a mutacao`);
    }
    return { id: checagem.id, eixo: checagem.eixo, ok: true as const, evidencia: resposta.evidencia };
  });

  const contexto = Math.max(0, entrada.contexto_diff ?? 40);
  const baseHash = {
    schema: SCHEMA_OPERACOES_CIRURGICAS,
    operacao_id: ID_POR_TIPO[entrada.tipo],
    tipo: entrada.tipo,
    caminho,
    inicio,
    fim,
    documento_antes: hashText(conteudo),
    documento_depois: hashText(resultado),
  };
  return {
    schema: SCHEMA_OPERACOES_CIRURGICAS,
    operacao_id: ID_POR_TIPO[entrada.tipo],
    tipo: entrada.tipo,
    alvo: { caminho, inicio, fim, trecho },
    evidencia: structuredClone(entrada.evidencia),
    parametros: { ...structuredClone(entrada.parametros), fontes: structuredClone(fontes) },
    invariantes: structuredClone(entrada.invariantes),
    escopo: { inicio, fim_antes: fim, fim_depois: fimDepois, prefixo_preservado: true, sufixo_preservado: true },
    pos_condicoes: posCondicoes,
    hashes: {
      documento_antes: baseHash.documento_antes,
      documento_depois: baseHash.documento_depois,
      alvo_antes: hashText(trecho),
      alvo_depois: hashText(entrada.parametros.substituicao),
      operacao: hashJsonCanonico(baseHash),
    },
    diff: {
      inicio,
      fim_antes: fim,
      fim_depois: fimDepois,
      removido: trecho,
      adicionado: entrada.parametros.substituicao,
      contexto_antes: conteudo.slice(Math.max(0, inicio - contexto), Math.min(conteudo.length, fim + contexto)),
      contexto_depois: resultado.slice(Math.max(0, inicio - contexto), Math.min(resultado.length, fimDepois + contexto)),
    },
    prova_melhoria: { ...structuredClone(prova), delta: prova.depois - prova.antes },
    revalidacao: { executada: true, checagens },
    resultado,
  };
}
