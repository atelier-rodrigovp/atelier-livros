// Engine V2 — grafo temporal de fatos narrativos.
//
// O grafo é append-only: uma evolução encerra o estado anterior; uma
// contradição é registrada ao lado dele e nunca ganha o lugar de verdade atual.

export const ATRIBUTOS_TEMPORAIS = [
  "localizacao",
  "condicao_fisica",
  "posse",
  "idade",
  "relacao",
  "conhecimento",
  "habilidade",
  "aparencia",
  "quantidade",
  "nomenclatura",
] as const;

export type AtributoTemporal = (typeof ATRIBUTOS_TEMPORAIS)[number];
export type ConfiancaTemporal = "baixa" | "media" | "alta";
export type TipoOrigemTemporal = "prosa" | "ficha" | "fundacao" | "legado" | "inferencia";

export interface EvidenciaTemporal {
  capitulo: number;
  trecho: string;
  offsetInicio: number;
  offsetFim: number;
  artefato?: string;
  textHash?: string;
}
export interface OrigemTemporal {
  tipo: TipoOrigemTemporal;
  capitulo: number;
  referencia?: string;
  textHash?: string;
}

export interface EstadoTemporal {
  id: string;
  entidade: string;
  atributo: AtributoTemporal;
  valor: string | number | boolean;
  validoDesde: number;
  validoAte: number | null;
  eventoInicial: string;
  eventoFinal: string | null;
  evidencia: EvidenciaTemporal;
  confianca: ConfiancaTemporal;
  origem: OrigemTemporal;
  substitui: string | null;
  contradiz: string[];
  derivadoDe: string[];
  estado: "atual" | "historico" | "contradicao" | "invalidado";
  invalidadoPor?: { capituloReescrito: number; motivo: string };
}

/** Forma legada: os campos novos podem não existir, mas o fato continua válido. */
export interface EstadoTemporalLegado {
  id?: string;
  entidade: string;
  atributo: AtributoTemporal;
  valor: string | number | boolean;
  capitulo?: number;
  validoDesde?: number;
  validoAte?: number | null;
  eventoInicial?: string;
  eventoFinal?: string | null;
  evidencia?: Partial<EvidenciaTemporal>;
  confianca?: ConfiancaTemporal;
  origem?: Partial<OrigemTemporal>;
  substitui?: string | null;
  contradiz?: string[];
  derivadoDe?: string[];
  estado?: EstadoTemporal["estado"];
}

export interface GrafoTemporal {
  schema: "grafo-temporal/v1";
  estados: EstadoTemporal[];
}

export interface NovoEstadoTemporal {
  id?: string;
  entidade: string;
  atributo: AtributoTemporal;
  valor: EstadoTemporal["valor"];
  validoDesde: number;
  eventoInicial: string;
  evidencia: EvidenciaTemporal;
  confianca: ConfiancaTemporal;
  origem: OrigemTemporal;
  derivadoDe?: string[];
}

export type RegistroTemporal =
  | { tipo: "inicial" | "evolucao"; estado: EstadoTemporal; anterior?: EstadoTemporal }
  | { tipo: "reiteracao"; estado: EstadoTemporal; anterior: EstadoTemporal }
  | { tipo: "contradicao"; estado: EstadoTemporal; anterior: EstadoTemporal };

function chave(t: string): string {
  return t.normalize("NFC").trim().toLocaleLowerCase("pt-BR");
}

function mesmoValor(a: EstadoTemporal["valor"], b: EstadoTemporal["valor"]): boolean {
  return typeof a === "string" && typeof b === "string" ? chave(a) === chave(b) : a === b;
}

function validarCapitulo(capitulo: number, campo: string): void {
  if (!Number.isInteger(capitulo) || capitulo < 1) throw new Error(`${campo} deve ser capítulo inteiro >= 1`);
}

function validarEvidencia(e: EvidenciaTemporal): void {
  validarCapitulo(e.capitulo, "evidencia.capitulo");
  if (!e.trecho.trim()) throw new Error("evidência temporal precisa de trecho localizável");
  if (!Number.isInteger(e.offsetInicio) || !Number.isInteger(e.offsetFim) || e.offsetInicio < 0 || e.offsetFim <= e.offsetInicio) {
    throw new Error("evidência temporal precisa de offsets válidos");
  }
}

function idDeterministico(n: Pick<NovoEstadoTemporal, "entidade" | "atributo" | "validoDesde">, ordinal: number): string {
  const entidade = chave(n.entidade).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "entidade";
  return `T${String(n.validoDesde).padStart(3, "0")}-${entidade}-${n.atributo}-${ordinal}`;
}

/** Migra em memória fatos antigos sem invalidá-los por ausência dos metadados v1. */
export function criarGrafoTemporal(estados: EstadoTemporalLegado[] = []): GrafoTemporal {
  const normalizados = estados.map((e, i): EstadoTemporal => {
    if (!ATRIBUTOS_TEMPORAIS.includes(e.atributo)) throw new Error(`atributo temporal inválido: ${e.atributo}`);
    const desde = e.validoDesde ?? e.capitulo ?? e.origem?.capitulo;
    if (desde === undefined) throw new Error(`estado legado ${i + 1} sem capítulo`);
    validarCapitulo(desde, "validoDesde");
    const offsetInicio = e.evidencia?.offsetInicio ?? 0;
    const trecho = e.evidencia?.trecho?.trim() || `[legado] ${e.entidade}: ${String(e.valor)}`;
    return {
      id: e.id ?? idDeterministico({ ...e, validoDesde: desde }, i + 1),
      entidade: e.entidade.trim(),
      atributo: e.atributo,
      valor: e.valor,
      validoDesde: desde,
      validoAte: e.validoAte ?? null,
      eventoInicial: e.eventoInicial?.trim() || "estado importado do legado",
      eventoFinal: e.eventoFinal ?? null,
      evidencia: {
        capitulo: e.evidencia?.capitulo ?? desde,
        trecho,
        offsetInicio,
        offsetFim: e.evidencia?.offsetFim ?? offsetInicio + trecho.length,
        artefato: e.evidencia?.artefato,
        textHash: e.evidencia?.textHash,
      },
      confianca: e.confianca ?? "media",
      origem: {
        tipo: e.origem?.tipo ?? "legado",
        capitulo: e.origem?.capitulo ?? desde,
        referencia: e.origem?.referencia,
        textHash: e.origem?.textHash,
      },
      substitui: e.substitui ?? null,
      contradiz: [...(e.contradiz ?? [])],
      derivadoDe: [...(e.derivadoDe ?? [])],
      estado: e.estado ?? (e.validoAte == null ? "atual" : "historico"),
    };
  });
  return { schema: "grafo-temporal/v1", estados: normalizados };
}

/** Consulta determinística: maior validoDesde; empate resolvido pelo id. */
export function consultarEstadoNoCapitulo(
  grafo: GrafoTemporal,
  entidade: string,
  atributo: AtributoTemporal,
  capitulo: number
): EstadoTemporal | null {
  validarCapitulo(capitulo, "capitulo");
  return grafo.estados
    .filter((e) =>
      e.estado !== "contradicao" && e.estado !== "invalidado" &&
      chave(e.entidade) === chave(entidade) && e.atributo === atributo &&
      e.validoDesde <= capitulo && (e.validoAte === null || e.validoAte >= capitulo)
    )
    .sort((a, b) => b.validoDesde - a.validoDesde || a.id.localeCompare(b.id))[0] ?? null;
}

/**
 * Registra um fato. `evolucaoLegitima` precisa ser explícito: diferença sem
 * evento de mudança é contradição e não encerra nem sobrescreve o estado atual.
 */
export function registrarEstadoTemporal(
  grafo: GrafoTemporal,
  novo: NovoEstadoTemporal,
  opts: { evolucaoLegitima?: boolean; eventoFinalAnterior?: string } = {}
): RegistroTemporal {
  validarCapitulo(novo.validoDesde, "validoDesde");
  validarEvidencia(novo.evidencia);
  if (novo.evidencia.capitulo !== novo.validoDesde || novo.origem.capitulo !== novo.validoDesde) {
    throw new Error("capítulo da evidência/origem deve coincidir com validoDesde");
  }
  const posteriores = grafo.estados.filter((e) =>
    e.estado !== "contradicao" && e.estado !== "invalidado" &&
    chave(e.entidade) === chave(novo.entidade) && e.atributo === novo.atributo &&
    e.validoDesde >= novo.validoDesde
  );
  if (posteriores.length) {
    throw new Error("estado temporal deve ser registrado em ordem estritamente crescente por entidade/atributo");
  }
  const anterior = consultarEstadoNoCapitulo(grafo, novo.entidade, novo.atributo, novo.validoDesde);
  const id = novo.id ?? idDeterministico(novo, grafo.estados.length + 1);
  if (grafo.estados.some((e) => e.id === id)) throw new Error(`id temporal duplicado: ${id}`);

  const base: EstadoTemporal = {
    ...novo,
    id,
    entidade: novo.entidade.trim(),
    eventoInicial: novo.eventoInicial.trim(),
    validoAte: null,
    eventoFinal: null,
    substitui: null,
    contradiz: [],
    derivadoDe: [...(novo.derivadoDe ?? [])],
    estado: "atual",
  };

  if (!anterior) {
    grafo.estados.push(base);
    return { tipo: "inicial", estado: base };
  }
  if (mesmoValor(anterior.valor, novo.valor)) {
    const reiteracao = { ...base, estado: "historico" as const, validoAte: novo.validoDesde, substitui: anterior.id };
    grafo.estados.push(reiteracao);
    return { tipo: "reiteracao", estado: reiteracao, anterior };
  }
  if (!opts.evolucaoLegitima) {
    const contradicao = { ...base, estado: "contradicao" as const, contradiz: [anterior.id] };
    grafo.estados.push(contradicao);
    return { tipo: "contradicao", estado: contradicao, anterior };
  }

  anterior.validoAte = novo.validoDesde - 1;
  anterior.eventoFinal = opts.eventoFinalAnterior?.trim() || novo.eventoInicial;
  anterior.estado = "historico";
  const evolucao = { ...base, substitui: anterior.id };
  grafo.estados.push(evolucao);
  return { tipo: "evolucao", estado: evolucao, anterior };
}

/** Invalida o material reescrito e, transitivamente, tudo que dele foi derivado. */
export function invalidarDerivadosDaReescrita(
  grafo: GrafoTemporal,
  capituloReescrito: number,
  opts: { textHashAnterior?: string } = {}
): string[] {
  validarCapitulo(capituloReescrito, "capituloReescrito");
  const invalidados = new Set<string>();
  for (const e of grafo.estados) {
    const daVersao = e.origem.capitulo === capituloReescrito &&
      (!opts.textHashAnterior || e.origem.textHash === opts.textHashAnterior || e.evidencia.textHash === opts.textHashAnterior);
    if (daVersao) invalidados.add(e.id);
  }
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const e of grafo.estados) {
      if (!invalidados.has(e.id) && e.derivadoDe.some((id) => invalidados.has(id))) {
        invalidados.add(e.id);
        mudou = true;
      }
    }
  }
  for (const e of grafo.estados) {
    if (!invalidados.has(e.id)) continue;
    e.estado = "invalidado";
    e.invalidadoPor = { capituloReescrito, motivo: "origem ou dependência reescrita" };
  }
  return [...invalidados].sort();
}
