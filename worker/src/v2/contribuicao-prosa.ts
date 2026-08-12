// Teste de contribuição/deleção por parágrafo. Produz evidência para o editor;
// nunca autoriza corte automaticamente.

export type TipoContribuicao =
  | "fato" | "acao" | "causalidade" | "pressao" | "emocao" | "caracterizacao"
  | "atmosfera" | "ritmo" | "voz" | "preparacao" | "payoff" | "transicao";

export interface ParagrafoContribuicao {
  paragrafo: number;
  trecho: string;
  palavras: number;
  contribuicoes: TipoContribuicao[];
  evidencias: Partial<Record<TipoContribuicao, string[]>>;
  candidatoADelecao: boolean;
}

export interface DiagnosticoContribuicao {
  paragrafos: ParagrafoContribuicao[];
  candidatos: ParagrafoContribuicao[];
  cobertura: Record<TipoContribuicao, number>;
}

const PADROES: Record<Exclude<TipoContribuicao, "ritmo" | "voz">, RegExp> = {
  fato: /\b(?:sabia|soube|descobri\w*|constat\w*|era\s+\d|havia\s+\d|às?\s+\d{1,2}(?::\d{2})?|\d{4})\b/iu,
  acao: /\b(?:abriu|fechou|entrou|saiu|correu|andou|pegou|largou|puxou|empurrou|virou|olhou|disse|perguntou|respondeu|tocou|cortou|caiu|levantou|sentou|parou)\b/iu,
  causalidade: /\b(?:porque|por isso|portanto|logo|assim que|devido a|levou a|fez com que|consequência)\b/iu,
  pressao: /\b(?:prazo|antes que|agora|urgente|perigo|ameaça|risco|tarde demais|restavam?\s+\d|última chance)\b/iu,
  emocao: /\b(?:medo|raiva|culpa|vergonha|alívio|alegria|tristeza|ansiedade|ódio|amor|desejo|pânico|temia|sentiu)\b/iu,
  caracterizacao: /\b(?:costumava|preferia|odiava|adorava|sempre fazia|nunca conseguia|mania|hábito|jeito de|decidiu não)\b/iu,
  atmosfera: /\b(?:luz|sombra|escuro|claridade|cheiro|odor|perfume|silêncio|som|ruído|frio|calor|vento|chuva|poeira|fumaça|úmido|áspero|gosto|corredor|quarto|céu)\b/iu,
  preparacao: /\b(?:pista|indício|presságio|promessa|guardou|escondeu|ainda não|mais tarde|viria a|sem saber)\b/iu,
  payoff: /\b(?:finalmente|enfim|revelou|descobriu|compreendeu|entendeu|cumpriu|era ele|era ela|a verdade)\b/iu,
  transicao: /\b(?:depois|então|na manhã seguinte|horas mais tarde|enquanto isso|quando chegou|ao sair|naquela noite|no dia seguinte)\b/iu,
};

function palavras(texto: string): number {
  return (texto.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu) ?? []).length;
}

function ocorrencias(texto: string, re: RegExp): string[] {
  const fonte = new RegExp(re.source, `${re.flags.replace("g", "")}g`);
  return [...texto.matchAll(fonte)].map((m) => m[0]).slice(0, 4);
}

export function analisarContribuicaoParagrafos(texto: string): DiagnosticoContribuicao {
  const blocos = texto.replace(/\r\n/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter((p) => p && !/^#{1,6}\s/.test(p));
  const paragrafos = blocos.map((p, i): ParagrafoContribuicao => {
    const evidencias: Partial<Record<TipoContribuicao, string[]>> = {};
    for (const [tipo, re] of Object.entries(PADROES) as [keyof typeof PADROES, RegExp][]) {
      const hits = ocorrencias(p, re);
      if (hits.length) evidencias[tipo] = hits;
    }
    const n = palavras(p);
    const dialogo = /^[>\s]*(?:—|–|-|["“‘'])/.test(p);
    if (dialogo || /\b(?:eu|meu|minha|comigo)\b/iu.test(p)) evidencias.voz = [dialogo ? "diálogo" : "marca de primeira pessoa"];
    if (n <= 6 && /[.!?…]$/.test(p)) evidencias.ritmo = ["batida breve isolada"];
    const contribuicoes = Object.keys(evidencias) as TipoContribuicao[];
    // A ausência de uma classe específica nunca basta. Só texto não breve, sem
    // diálogo e sem qualquer evidência vira candidato para julgamento humano.
    const candidatoADelecao = n >= 12 && !dialogo && contribuicoes.length === 0;
    return { paragrafo: i + 1, trecho: p.replace(/\s+/g, " ").slice(0, 280), palavras: n, contribuicoes, evidencias, candidatoADelecao };
  });
  const tipos: TipoContribuicao[] = ["fato", "acao", "causalidade", "pressao", "emocao", "caracterizacao", "atmosfera", "ritmo", "voz", "preparacao", "payoff", "transicao"];
  const cobertura = Object.fromEntries(tipos.map((t) => [t, paragrafos.filter((p) => p.contribuicoes.includes(t)).length])) as Record<TipoContribuicao, number>;
  return { paragrafos, candidatos: paragrafos.filter((p) => p.candidatoADelecao), cobertura };
}

export function resumoContribuicaoParaEditor(d: DiagnosticoContribuicao): string {
  if (!d.candidatos.length) return "Teste de deleção: nenhum parágrafo sem contribuição detectável; isto não prova que todos sejam indispensáveis.";
  return [
    `Teste de deleção: ${d.candidatos.length} candidato(s) para inspeção humana; candidato não é autorização de corte.`,
    ...d.candidatos.map((p) => `- parágrafo ${p.paragrafo} (${p.palavras} palavras): ${JSON.stringify(p.trecho)}`),
  ].join("\n");
}
