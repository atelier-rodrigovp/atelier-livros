import { hashJsonCanonico } from "./hash.js";

export const SCHEMA_CALIBRACAO_LITERARIA = "calibracao-literaria/v1" as const;

export interface CalibracaoLiteraria {
  schema: typeof SCHEMA_CALIBRACAO_LITERARIA;
  calibracao_id: string;
  sinal: string;
  corpus_hash: string;
  baseline: { valores: number[]; hash: string };
  amostra_minima: number;
  limiar_maximo: number;
  smoothing: { pseudo_amostras: number };
}

export interface ResultadoSmoothingLiterario {
  estado: "calibrado" | "bloqueado_sem_calibracao";
  calibracao_id?: string;
  corpus_hash?: string;
  baseline_hash?: string;
  valor_bruto: number;
  valor_suavizado: number;
  acima: boolean;
  bloqueante: false;
  motivo?: string;
}

const HASH = /^[a-f0-9]{64}$/;

export function hashBaselineLiterario(valores: number[]): string {
  return hashJsonCanonico(valores);
}

export function validarCalibracaoLiteraria(c: CalibracaoLiteraria): string[] {
  const erros: string[] = [];
  if (c.schema !== SCHEMA_CALIBRACAO_LITERARIA) erros.push("schema inválido");
  if (!c.calibracao_id?.trim()) erros.push("calibracao_id ausente");
  if (!c.sinal?.trim()) erros.push("sinal ausente");
  if (!HASH.test(c.corpus_hash)) erros.push("corpus_hash inválido");
  if (!Array.isArray(c.baseline?.valores) || c.baseline.valores.some((v) => !Number.isFinite(v) || v < 0)) erros.push("baseline inválido");
  if (c.baseline?.hash !== hashBaselineLiterario(c.baseline?.valores ?? [])) erros.push("baseline_hash divergente");
  if (!Number.isInteger(c.amostra_minima) || c.amostra_minima < 2) erros.push("amostra_minima inválida");
  if ((c.baseline?.valores.length ?? 0) < c.amostra_minima) erros.push("amostra abaixo do mínimo");
  if (!Number.isFinite(c.limiar_maximo) || c.limiar_maximo < 0) erros.push("limiar inválido");
  if (!Number.isFinite(c.smoothing?.pseudo_amostras) || c.smoothing.pseudo_amostras < 0) erros.push("smoothing inválido");
  return erros;
}

/** Sem calibração válida, o sinal não acusa desvio e jamais promove blocker. */
export function suavizarSinalLiterario(valor: number, sinal: string, calibracao?: CalibracaoLiteraria): ResultadoSmoothingLiterario {
  if (!calibracao) return { estado: "bloqueado_sem_calibracao", valor_bruto: valor, valor_suavizado: valor, acima: false, bloqueante: false, motivo: "calibração ausente" };
  const erros = validarCalibracaoLiteraria(calibracao);
  if (calibracao.sinal !== sinal) erros.push("calibração pertence a outro sinal");
  if (erros.length) return { estado: "bloqueado_sem_calibracao", valor_bruto: valor, valor_suavizado: valor, acima: false, bloqueante: false, motivo: erros.join("; ") };
  const media = calibracao.baseline.valores.reduce((s, v) => s + v, 0) / calibracao.baseline.valores.length;
  const peso = calibracao.smoothing.pseudo_amostras;
  const suavizado = (valor + peso * media) / (1 + peso);
  return {
    estado: "calibrado", calibracao_id: calibracao.calibracao_id, corpus_hash: calibracao.corpus_hash,
    baseline_hash: calibracao.baseline.hash, valor_bruto: valor, valor_suavizado: suavizado,
    acima: suavizado > calibracao.limiar_maximo, bloqueante: false,
  };
}
