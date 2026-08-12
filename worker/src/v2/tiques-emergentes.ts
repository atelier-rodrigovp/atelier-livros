// Padrões emergentes que NÃO repetem os detectores legados (antítese, anáfora,
// sanfona, n-grama literal etc.). Todos são candidatos citáveis e calibráveis.

export type TipoTiqueEmergente = "tripleto_sintatico" | "conectivo_formal" | "paralelismo" | "palavra_etiqueta" | "concentracao_janela";
export type IdTiqueEmergente = "TQ-01" | "TQ-02" | "TQ-03" | "TQ-04" | "TQ-05";
export interface TiqueEmergente { id: IdTiqueEmergente; tipo: TipoTiqueEmergente; chave: string; n: number; denominador: number; taxa: number; limiar: number; acima: boolean; ocorrencias: string[] }
export interface LimiaresTiquesEmergentes { tripletoSintatico: number; conectivoFormal: number; paralelismo: number; palavraEtiqueta: number; concentracaoJanela: number }
export const LIMIARES_TIQUES_EMERGENTES: LimiaresTiquesEmergentes = { tripletoSintatico: 1, conectivoFormal: 2, paralelismo: 3, palavraEtiqueta: 3, concentracaoJanela: 4 };

const FUNCIONAIS = new Set("o a os as um uma uns umas eu ele ela nós voces vocês eles elas meu minha seu sua este esta isso aquilo de em por com para mas e".split(" "));
const STOP = new Set(`${[...FUNCIONAIS].join(" ")} que se não na no nas nos da do das dos ao aos à às era foi é são como quando já mais muito`.split(" "));
const DETERMINANTES = new Set("o a os as um uma uns umas meu minha meus minhas seu sua seus suas este esta estes estas aquele aquela aqueles aquelas".split(" "));
const PRONOMES = new Set("eu tu ele ela nós voces vocês eles elas me te lhe nos lhes isso isto aquilo alguém ninguém".split(" "));
const CONECTIVOS = new Set("mas e porém contudo entretanto portanto porque embora enquanto quando então logo".split(" "));
const PREPOSICOES = new Set("de da do das dos em na no nas nos por para com sem sob sobre entre até".split(" "));

function palavras(t: string): string[] { return t.toLocaleLowerCase("pt-BR").match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu) ?? []; }
function frases(t: string): string[] {
  return t.replace(/^#{1,6}.*$/gm, "").split(/(?<=[.!?…])\s+/u).map((x) => x.trim()).filter(Boolean);
}
function assinatura(frase: string): string {
  const ps = palavras(frase);
  const classe = (p: string): string => {
    if (DETERMINANTES.has(p)) return "D";
    if (PRONOMES.has(p)) return "P";
    if (CONECTIVOS.has(p)) return "C";
    if (PREPOSICOES.has(p)) return "R";
    if (/^(?:não|nunca|jamais|nem)$/.test(p)) return "N";
    if (/(?:ou|eu|iu|ava|iam|aram|eram|ando|endo|indo|aria|eria|iria)$/.test(p)) return "V";
    return "X";
  };
  // Forma morfossintática aproximada; não inclui palavras literais, portanto não
  // duplica n-gramas. Limite de oito posições evita assinatura infinita.
  const forma = ps.slice(0, 8).map(classe).join("");
  const tamanho = ps.length <= 5 ? "C" : ps.length <= 12 ? "M" : "G";
  const virgulas = Math.min(2, (frase.match(/,/g) ?? []).length);
  const final = frase.endsWith("?") ? "?" : frase.endsWith("!") ? "!" : ".";
  return `${forma}-${tamanho}-v${virgulas}-${final}`;
}
const ID_TIQUE: Record<TipoTiqueEmergente, IdTiqueEmergente> = {
  tripleto_sintatico: "TQ-01", conectivo_formal: "TQ-02", paralelismo: "TQ-03", palavra_etiqueta: "TQ-04", concentracao_janela: "TQ-05",
};
function hit(tipo: TipoTiqueEmergente, chave: string, n: number, denominador: number, limiar: number, ocorrencias: string[]): TiqueEmergente {
  return { id: ID_TIQUE[tipo], tipo, chave, n, denominador, taxa: denominador ? n / denominador : 0, limiar, acima: n > limiar, ocorrencias };
}

export function detectarTiquesEmergentes(texto: string, limiares: Partial<LimiaresTiquesEmergentes> = {}): TiqueEmergente[] {
  const l = { ...LIMIARES_TIQUES_EMERGENTES, ...limiares };
  const fs = frases(texto);
  const saida: TiqueEmergente[] = [];

  // Três frases contíguas com a mesma forma, mas aberturas lexicais diferentes.
  // Mesma abertura é anáfora e fica deliberadamente para o detector existente.
  const tripletos: string[] = [];
  for (let i = 0; i + 2 < fs.length; i++) {
    const b = fs.slice(i, i + 3);
    const sigs = b.map(assinatura);
    const inicios = b.map((f) => palavras(f)[0] ?? "");
    const enumeracao = i > 0 && /:\s*$/.test(fs[i - 1]);
    if (!enumeracao && new Set(sigs).size === 1 && new Set(inicios).size === 3) tripletos.push(b.join(" ").slice(0, 300));
  }
  if (tripletos.length) saida.push(hit("tripleto_sintatico", "mesma forma em três frases", tripletos.length, Math.max(0, fs.length - 2), l.tripletoSintatico, tripletos));

  const pars = texto.replace(/\r\n/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter((p) => p && !/^#{1,6}\s/.test(p));
  const reConectivo = /^(ademais|outrossim|todavia|contudo|entretanto|portanto|consequentemente|não obstante|desse modo|dessa forma)\b[,:]?/iu;
  const conectivos = pars.flatMap((p) => { const m = p.match(reConectivo); return m ? [p.replace(/\s+/g, " ").slice(0, 180)] : []; });
  if (conectivos.length) saida.push(hit("conectivo_formal", "conectivo formal abrindo parágrafo", conectivos.length, pars.length, l.conectivoFormal, conectivos));

  const porAssinatura = new Map<string, string[]>();
  for (const f of fs) {
    const a = assinatura(f);
    const lista = porAssinatura.get(a) ?? [];
    lista.push(f.slice(0, 180)); porAssinatura.set(a, lista);
  }
  for (const [a, os] of porAssinatura) {
    const aberturas = new Set(os.map((f) => palavras(f)[0]));
    if (os.length >= 3 && aberturas.size >= 3 && os.every((f) => palavras(f).length >= 4)) saida.push(hit("paralelismo", a, os.length, fs.length, l.paralelismo, os));
  }

  // Palavra-etiqueta: predicativo curto repetido (“era inevitável”, “parecia errado”).
  const etiquetas = new Map<string, string[]>();
  const reEtiqueta = /\b(?:era|parecia|continuava|tornou-se)\s+([\p{L}]{4,})\b/giu;
  for (const f of fs) for (const m of f.matchAll(reEtiqueta)) {
    const k = m[1].toLocaleLowerCase("pt-BR"); const os = etiquetas.get(k) ?? []; os.push(f.slice(0, 180)); etiquetas.set(k, os);
  }
  for (const [k, os] of etiquetas) if (os.length >= 2) saida.push(hit("palavra_etiqueta", k, os.length, fs.length, l.palavraEtiqueta, os));

  // Concentração local de uma palavra de conteúdo numa janela, não repetição literal de n-grama.
  const tam = 5;
  const concentracoes = new Map<string, { max: number; ocorrencias: string[] }>();
  for (let i = 0; i + tam <= fs.length; i++) {
    const bloco = fs.slice(i, i + tam); const freq = new Map<string, number>();
    for (const p of palavras(bloco.join(" "))) if (!STOP.has(p) && p.length >= 5) freq.set(p, (freq.get(p) ?? 0) + 1);
    for (const [p, n] of freq) if (n >= 2) {
      const atual = concentracoes.get(p) ?? { max: 0, ocorrencias: [] };
      if (n > atual.max) atual.ocorrencias = [bloco.join(" ").slice(0, 300)];
      atual.max = Math.max(atual.max, n);
      concentracoes.set(p, atual);
    }
  }
  for (const [k, v] of concentracoes) saida.push(hit("concentracao_janela", k, v.max, Math.max(0, fs.length - tam + 1), l.concentracaoJanela, v.ocorrencias));
  return saida;
}
