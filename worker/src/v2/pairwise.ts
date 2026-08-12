import { hashText } from "../quality-state.js";

export const SCHEMA_PAIRWISE = "pairwise/v1" as const;

export const TIPOS_EQUIVALENCIA_PAIRWISE = [
  "original_revisao",
  "duas_respostas_mesma_ficha",
  "antes_depois_mesma_operacao",
  "versoes_mesma_passagem",
] as const;

export type TipoEquivalenciaPairwise = (typeof TIPOS_EQUIVALENCIA_PAIRWISE)[number];
export type RotuloAlternativa = "A" | "B";

export interface AlternativaPairwise {
  id: string;
  texto: string;
  equivalencia: { tipo: TipoEquivalenciaPairwise; referencia: string };
  hashes: { texto: string; ficha_ou_passagem: string };
}

export interface NotaEixoPairwise {
  nota: number;
  evidencia: string;
}

export interface SaidaJulgadorPairwise {
  notas: {
    primeira: Record<string, NotaEixoPairwise>;
    segunda: Record<string, NotaEixoPairwise>;
  };
  justificativa: string;
  custo: { unidades: number; duracao_ms: number };
}

export interface EntradaPairwise {
  alternativa_a: AlternativaPairwise;
  alternativa_b: AlternativaPairwise;
  eixos: string[];
  pisos: Record<string, number>;
  limite_bias_posicao: number;
  julgar: (entrada: {
    ordem: "A/B" | "B/A";
    primeira: AlternativaPairwise;
    segunda: AlternativaPairwise;
    eixos: string[];
  }) => Promise<SaidaJulgadorPairwise> | SaidaJulgadorPairwise;
}

export interface ExecucaoPairwise {
  ordem: "A/B" | "B/A";
  primeira: RotuloAlternativa;
  segunda: RotuloAlternativa;
  notas: Record<RotuloAlternativa, Record<string, NotaEixoPairwise>>;
  vencedor: RotuloAlternativa | "empate";
  margem: number;
  justificativa: string;
  custo: { unidades: number; duracao_ms: number };
}

export interface ResultadoPairwise {
  schema: typeof SCHEMA_PAIRWISE;
  equivalencia: AlternativaPairwise["equivalencia"];
  alternativas: { A: AlternativaPairwise; B: AlternativaPairwise };
  eixos: string[];
  pisos: Record<string, number>;
  execucoes: [ExecucaoPairwise, ExecucaoPairwise];
  bias_posicao: { por_eixo: Record<string, number>; maximo: number; limite: number; excedido: boolean };
  estabilidade: { por_eixo: Record<string, number>; media: number; preferencia_invertida: boolean };
  custo: { unidades: number; duracao_ms: number; execucoes: 2 };
  resultado:
    | { estado: "vencedor"; vencedor: RotuloAlternativa; justificativa: string; evidencias: string[] }
    | { estado: "inconclusivo"; motivo: string; evidencias: string[] };
}

export class ErroPairwise extends Error {
  constructor(public readonly codigo: string, mensagem: string) {
    super(mensagem);
    this.name = "ErroPairwise";
  }
}

function falhar(codigo: string, mensagem: string): never {
  throw new ErroPairwise(codigo, mensagem);
}

function media(notas: Record<string, NotaEixoPairwise>, eixos: string[]): number {
  return eixos.reduce((soma, eixo) => soma + notas[eixo].nota, 0) / eixos.length;
}

function validarSaida(saida: SaidaJulgadorPairwise, eixos: string[], ordem: string): void {
  if (!saida.justificativa.trim()) falhar("JUSTIFICATIVA_AUSENTE", `${ordem} nao forneceu justificativa`);
  if (!Number.isFinite(saida.custo.unidades) || saida.custo.unidades < 0 ||
      !Number.isFinite(saida.custo.duracao_ms) || saida.custo.duracao_ms < 0) {
    falhar("CUSTO_INVALIDO", `${ordem} nao registrou custo valido`);
  }
  for (const posicao of ["primeira", "segunda"] as const) {
    const chaves = Object.keys(saida.notas[posicao]).sort();
    if (chaves.join("\0") !== [...eixos].sort().join("\0")) {
      falhar("EIXOS_INCOMPLETOS", `${ordem}/${posicao} nao avaliou exatamente os eixos solicitados`);
    }
    for (const eixo of eixos) {
      const nota = saida.notas[posicao][eixo];
      if (!Number.isFinite(nota.nota) || nota.nota < 0 || nota.nota > 10 || !nota.evidencia.trim()) {
        falhar("NOTA_INVALIDA", `${ordem}/${posicao}/${eixo} exige nota 0..10 e evidencia`);
      }
    }
  }
}

function normalizarExecucao(
  ordem: "A/B" | "B/A",
  saida: SaidaJulgadorPairwise,
  eixos: string[]
): ExecucaoPairwise {
  validarSaida(saida, eixos, ordem);
  const primeira: RotuloAlternativa = ordem === "A/B" ? "A" : "B";
  const segunda: RotuloAlternativa = primeira === "A" ? "B" : "A";
  const notas = {
    A: primeira === "A" ? saida.notas.primeira : saida.notas.segunda,
    B: primeira === "B" ? saida.notas.primeira : saida.notas.segunda,
  };
  const mediaA = media(notas.A, eixos);
  const mediaB = media(notas.B, eixos);
  return {
    ordem,
    primeira,
    segunda,
    notas,
    vencedor: mediaA === mediaB ? "empate" : mediaA > mediaB ? "A" : "B",
    margem: Math.abs(mediaA - mediaB),
    justificativa: saida.justificativa,
    custo: { ...saida.custo },
  };
}

/** Executa obrigatoriamente A/B e B/A; nao aceita resultados precomputados parciais. */
export async function executarPairwise(entrada: EntradaPairwise): Promise<ResultadoPairwise> {
  const { alternativa_a: a, alternativa_b: b } = entrada;
  if (a.id === b.id || !a.texto.trim() || !b.texto.trim()) falhar("ALTERNATIVAS_INVALIDAS", "pairwise exige duas alternativas distintas e nao vazias");
  if (a.hashes.texto !== hashText(a.texto) || b.hashes.texto !== hashText(b.texto)) {
    falhar("HASH_ALTERNATIVA_DIVERGENTE", "o texto de uma alternativa diverge do hash declarado");
  }
  if (!(TIPOS_EQUIVALENCIA_PAIRWISE as readonly string[]).includes(a.equivalencia.tipo) ||
      a.equivalencia.tipo !== b.equivalencia.tipo ||
      !a.equivalencia.referencia || a.equivalencia.referencia !== b.equivalencia.referencia ||
      !a.hashes.ficha_ou_passagem || a.hashes.ficha_ou_passagem !== b.hashes.ficha_ou_passagem) {
    falhar("ALTERNATIVAS_NAO_EQUIVALENTES", "comparacao so admite alternativas da mesma ficha, passagem ou operacao");
  }
  const eixos = [...new Set(entrada.eixos.map((e) => e.trim()).filter(Boolean))];
  if (!eixos.length) falhar("EIXOS_AUSENTES", "pairwise exige eixos explicitos");
  if (!Number.isFinite(entrada.limite_bias_posicao) || entrada.limite_bias_posicao < 0) {
    falhar("BIAS_INVALIDO", "limite de bias deve ser nao negativo");
  }
  for (const eixo of eixos) {
    const piso = entrada.pisos[eixo];
    if (!Number.isFinite(piso) || piso < 0 || piso > 10) falhar("PISO_INVALIDO", `piso ausente ou invalido para ${eixo}`);
  }

  const brutoAB = await entrada.julgar({ ordem: "A/B", primeira: a, segunda: b, eixos });
  const brutoBA = await entrada.julgar({ ordem: "B/A", primeira: b, segunda: a, eixos });
  const ab = normalizarExecucao("A/B", brutoAB, eixos);
  const ba = normalizarExecucao("B/A", brutoBA, eixos);

  const biasPorEixo: Record<string, number> = {};
  const estabilidadePorEixo: Record<string, number> = {};
  for (const eixo of eixos) {
    const efeitoPosicaoA = Math.abs(ab.notas.A[eixo].nota - ba.notas.A[eixo].nota);
    const efeitoPosicaoB = Math.abs(ab.notas.B[eixo].nota - ba.notas.B[eixo].nota);
    biasPorEixo[eixo] = (efeitoPosicaoA + efeitoPosicaoB) / 2;
    const margemAB = ab.notas.A[eixo].nota - ab.notas.B[eixo].nota;
    const margemBA = ba.notas.A[eixo].nota - ba.notas.B[eixo].nota;
    estabilidadePorEixo[eixo] = Math.abs(margemAB - margemBA);
  }
  const maxBias = Math.max(...Object.values(biasPorEixo));
  const mediaEstabilidade = Object.values(estabilidadePorEixo).reduce((s, n) => s + n, 0) / eixos.length;
  const preferenciaInvertida = ab.vencedor !== ba.vencedor;

  const base = {
    schema: SCHEMA_PAIRWISE,
    equivalencia: structuredClone(a.equivalencia),
    alternativas: { A: structuredClone(a), B: structuredClone(b) },
    eixos,
    pisos: structuredClone(entrada.pisos),
    execucoes: [ab, ba] as [ExecucaoPairwise, ExecucaoPairwise],
    bias_posicao: {
      por_eixo: biasPorEixo,
      maximo: maxBias,
      limite: entrada.limite_bias_posicao,
      excedido: maxBias > entrada.limite_bias_posicao,
    },
    estabilidade: { por_eixo: estabilidadePorEixo, media: mediaEstabilidade, preferencia_invertida: preferenciaInvertida },
    custo: {
      unidades: ab.custo.unidades + ba.custo.unidades,
      duracao_ms: ab.custo.duracao_ms + ba.custo.duracao_ms,
      execucoes: 2 as const,
    },
  };

  const evidencias = eixos.flatMap((eixo) => [
    `A/B ${eixo}: A=${ab.notas.A[eixo].nota} (${ab.notas.A[eixo].evidencia}); B=${ab.notas.B[eixo].nota} (${ab.notas.B[eixo].evidencia})`,
    `B/A ${eixo}: A=${ba.notas.A[eixo].nota} (${ba.notas.A[eixo].evidencia}); B=${ba.notas.B[eixo].nota} (${ba.notas.B[eixo].evidencia})`,
  ]);
  if (preferenciaInvertida) {
    return { ...base, resultado: { estado: "inconclusivo", motivo: "a preferencia inverteu entre A/B e B/A", evidencias } };
  }
  if (ab.vencedor === "empate") {
    return { ...base, resultado: { estado: "inconclusivo", motivo: "as duas ordens terminaram empatadas", evidencias } };
  }
  if (maxBias > entrada.limite_bias_posicao) {
    return { ...base, resultado: { estado: "inconclusivo", motivo: `bias de posicao ${maxBias} excede o limite ${entrada.limite_bias_posicao}`, evidencias } };
  }
  const vencedor = ab.vencedor;
  const pisosFalhos = eixos.filter((eixo) =>
    ab.notas[vencedor][eixo].nota < entrada.pisos[eixo] || ba.notas[vencedor][eixo].nota < entrada.pisos[eixo]
  );
  if (pisosFalhos.length) {
    return { ...base, resultado: { estado: "inconclusivo", motivo: `vencedor relativo nao cumpre pisos absolutos: ${pisosFalhos.join(", ")}`, evidencias } };
  }
  return {
    ...base,
    resultado: {
      estado: "vencedor",
      vencedor,
      justificativa: `A/B: ${ab.justificativa} | B/A: ${ba.justificativa}`,
      evidencias,
    },
  };
}
