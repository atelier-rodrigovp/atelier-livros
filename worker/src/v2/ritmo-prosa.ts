// Diagnóstico quantitativo de ritmo. É sinal editorial: não decide qualidade.

export interface FraseRitmo {
  texto: string;
  palavras: number;
  paragrafo: number;
  dialogo: boolean;
}

export interface EstatisticasRitmo {
  n: number;
  media: number;
  mediana: number;
  desvioPadrao: number;
  coeficienteVariacao: number;
  iqr: number;
}

export interface DiagnosticoRitmo {
  frases: FraseRitmo[];
  geral: EstatisticasRitmo;
  narracao: EstatisticasRitmo;
  dialogo: EstatisticasRitmo;
  paragrafos: { paragrafo: number; frases: number; media: number; amplitude: number; dialogo: boolean }[];
  janelas: { inicio: number; fim: number; media: number; desvioPadrao: number }[];
  sequenciasUniformes: { inicio: number; fim: number; extensao: number; comprimentos: number[]; trecho: string }[];
  alternanciasArtificiais: { inicio: number; fim: number; comprimentos: number[]; trecho: string }[];
}

const ABREVIATURAS = ["Sr.", "Sra.", "Dr.", "Dra.", "Prof.", "Profa.", "etc.", "p.ex.", "ex.", "n.º"];
const MARCADOR_PONTO = "\uE000";

function arredondar(n: number): number {
  return Math.round(n * 100) / 100;
}

function quantilOrdenado(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const pos = (xs.length - 1) * p;
  const base = Math.floor(pos);
  const resto = pos - base;
  return xs[base] + (xs[base + 1] == null ? 0 : resto * (xs[base + 1] - xs[base]));
}

export function estatisticasRitmo(valores: number[]): EstatisticasRitmo {
  if (!valores.length) return { n: 0, media: 0, mediana: 0, desvioPadrao: 0, coeficienteVariacao: 0, iqr: 0 };
  const ordenados = [...valores].sort((a, b) => a - b);
  const media = valores.reduce((a, b) => a + b, 0) / valores.length;
  const variancia = valores.reduce((s, x) => s + (x - media) ** 2, 0) / valores.length;
  const dp = Math.sqrt(variancia);
  return {
    n: valores.length,
    media: arredondar(media),
    mediana: arredondar(quantilOrdenado(ordenados, 0.5)),
    desvioPadrao: arredondar(dp),
    coeficienteVariacao: media ? arredondar(dp / media) : 0,
    iqr: arredondar(quantilOrdenado(ordenados, 0.75) - quantilOrdenado(ordenados, 0.25)),
  };
}

function protegerAbreviaturas(texto: string): string {
  let saida = texto;
  for (const abrev of ABREVIATURAS) {
    const re = new RegExp(abrev.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    saida = saida.replace(re, (x) => x.replaceAll(".", MARCADOR_PONTO));
  }
  // Iniciais (“A. Silva”) e decimais não encerram frase.
  return saida
    .replace(/\b([A-ZÁÀÂÃÉÊÍÓÔÕÚÇ])\.(?=\s+[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][a-záàâãéêíóôõúç])/g, `$1${MARCADOR_PONTO}`)
    .replace(/(?<=\d)\.(?=\d)/g, MARCADOR_PONTO);
}

function contarPalavras(texto: string): number {
  return (texto.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu) ?? []).length;
}

/** Segmentação conservadora PT-BR, mantendo parágrafo e diálogo localizáveis. */
export function extrairFrasesRitmo(texto: string): FraseRitmo[] {
  const paragrafos = texto.replace(/\r\n/g, "\n").split(/\n{2,}/);
  const saida: FraseRitmo[] = [];
  let numero = 0;
  for (const bruto of paragrafos) {
    const limpo = bruto.trim();
    if (!limpo || /^#{1,6}\s/.test(limpo)) continue;
    numero++;
    const paragrafoDialogo = /^[>\s]*(?:—|–|-|["“‘'])/.test(limpo);
    const protegido = protegerAbreviaturas(limpo.replace(/\n+/g, " "));
    const partes = protegido.split(/(?<=[.!?…])(?:["”’')\]]*)\s+(?=(?:[—–-]\s*)?[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ0-9"“‘])/u);
    let dialogoContinua = paragrafoDialogo;
    for (const [indiceParte, parte] of partes.entries()) {
      const frase = parte.replaceAll(MARCADOR_PONTO, ".").trim();
      const palavras = contarPalavras(frase);
      const marcadorProprio = /^[>\s]*(?:—|–|-|["“‘'])/.test(frase);
      const dialogo = marcadorProprio || (indiceParte > 0 && dialogoContinua);
      if (palavras) saida.push({ texto: frase, palavras, paragrafo: numero, dialogo });
      if (dialogo && /(?:—|–)\s*(?:disse|perguntou|respondeu|murmurou|gritou|sussurrou|pensou)\b/iu.test(frase)) dialogoContinua = false;
    }
  }
  return saida;
}

function trecho(frases: FraseRitmo[], inicio: number, fim: number): string {
  return frases.slice(inicio, fim + 1).map((f) => f.texto).join(" ").slice(0, 280);
}

export function diagnosticarVarianciaRitmo(
  texto: string,
  opts: { janela?: number; sequenciaMinima?: number } = {}
): DiagnosticoRitmo {
  const frases = extrairFrasesRitmo(texto);
  const lens = frases.map((f) => f.palavras);
  const janela = Math.max(3, opts.janela ?? 5);
  const sequenciaMinima = Math.max(4, opts.sequenciaMinima ?? 4);
  const janelas: DiagnosticoRitmo["janelas"] = [];
  for (let i = 0; i + janela <= lens.length; i++) {
    const e = estatisticasRitmo(lens.slice(i, i + janela));
    janelas.push({ inicio: i + 1, fim: i + janela, media: e.media, desvioPadrao: e.desvioPadrao });
  }

  const uniformes: DiagnosticoRitmo["sequenciasUniformes"] = [];
  for (let i = 0; i < lens.length;) {
    let fim = i;
    while (fim + 1 < lens.length) {
      // Não funde fala breve com narração breve: são regimes rítmicos distintos.
      if (frases[fim + 1].dialogo !== frases[i].dialogo) break;
      const bloco = lens.slice(i, fim + 2);
      if (Math.max(...bloco) - Math.min(...bloco) > 2) break;
      fim++;
    }
    if (fim - i + 1 >= sequenciaMinima) {
      uniformes.push({ inicio: i + 1, fim: fim + 1, extensao: fim - i + 1, comprimentos: lens.slice(i, fim + 1), trecho: trecho(frases, i, fim) });
      i = fim + 1;
    } else i++;
  }

  // Alternância ABABAB é medida à parte: CV alto por fabricação não equivale a variedade orgânica.
  const artificiais: DiagnosticoRitmo["alternanciasArtificiais"] = [];
  for (let i = 0; i + 5 < lens.length; i++) {
    const b = lens.slice(i, i + 6);
    const alterna = Math.abs(b[0] - b[2]) <= 1 && Math.abs(b[2] - b[4]) <= 1 &&
      Math.abs(b[1] - b[3]) <= 1 && Math.abs(b[3] - b[5]) <= 1 && Math.abs(b[0] - b[1]) >= 5;
    if (alterna) {
      artificiais.push({ inicio: i + 1, fim: i + 6, comprimentos: b, trecho: trecho(frases, i, i + 5) });
      i += 5;
    }
  }

  const paragrafos = [...new Set(frases.map((f) => f.paragrafo))].map((p) => {
    const fs = frases.filter((f) => f.paragrafo === p);
    const xs = fs.map((f) => f.palavras);
    return { paragrafo: p, frases: fs.length, media: estatisticasRitmo(xs).media, amplitude: Math.max(...xs) - Math.min(...xs), dialogo: fs.every((f) => f.dialogo) };
  });
  return {
    frases,
    geral: estatisticasRitmo(lens),
    narracao: estatisticasRitmo(frases.filter((f) => !f.dialogo).map((f) => f.palavras)),
    dialogo: estatisticasRitmo(frases.filter((f) => f.dialogo).map((f) => f.palavras)),
    paragrafos,
    janelas,
    sequenciasUniformes: uniformes,
    alternanciasArtificiais: artificiais,
  };
}
