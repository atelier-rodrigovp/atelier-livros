// Engine V2 — sinais editoriais medidos (F6).
// Os detectores são universais; as COTAS vêm exclusivamente do contrato da skill
// (lição CR4: régua global envenena — o que salva o dan-brown mata o hoover).
// Sinal medido NUNCA bloqueia sozinho: alimenta o parecer do revisor, que dispõe
// cada um (violação confirmada / exceção válida / falso positivo / decisão humana).

import {
  classificarGanchoFinal,
  contarGnomico,
  contarManeirismos,
  contarMetaforaElaborada,
  contarMuletas,
  contarPersonificacao,
  contarSanfona,
  diagnosticarCadencia,
  LIMIAR_NGRAMA_CAP,
  MULETAS,
  ngramasSobrerepresentados,
  ORC_CADENCIA,
  percentDeclarativasSimples,
  sinalDialogoInterioridade,
  type OrcamentoCadencia,
} from "../maneirismo.js";
import type { SkillContract } from "./tipos.js";

// Contagem local: lib.ts arrasta supabase/.env; módulos v2 permanecem puros.
function countWords(texto: string): number {
  return texto.split(/\s+/).filter(Boolean).length;
}

export interface SinalMedido {
  sinal: string;
  valor: number | string;
  cota?: { min?: number; max?: number };  // presente só quando o CONTRATO declara
  fora_da_cota: boolean;                  // false quando não há cota (medição informativa)
  exemplos: string[];
  /** Regra do contrato marcada `sem_excecao`: "excecao_valida" não é admissível. */
  sem_excecao?: boolean;
  /** Piso dispensado por isenção do contrato (com a justificativa declarada). */
  isencao_aplicada?: string;
  /** Taxa medida por 10.000 palavras (só nos sinais de escala de livro). */
  taxa_por_10k?: number;
  /** Teto humano da taxa (`Molde.orc10k` / `Muleta.orc10k`), a régua da taxa. */
  teto_por_10k?: number;
}

/**
 * Extrai a cota declarada no contrato para um sinal: regra tipo "cota" cujo id
 * contém o nome do sinal (ids reais: "fecho-concreto-gnomico", "anti-sanfona",
 * "piso-declarativas"…). A convenção antiga exigia id EXATO "cota.gnomico" —
 * nenhum contrato usava, então nenhuma cota de contagem chegava aos sinais e
 * `fora_da_cota` era sempre false (defeito 11 da auditoria de fechamento).
 */
function regraDeCota(c: SkillContract, sinal: string) {
  const chave = sinal.toLowerCase();
  return c.regras.find((x) => x.tipo === "cota" && x.id.toLowerCase().includes(chave));
}

/**
 * Regra por id, INDEPENDENTE do tipo. Necessária porque a semântica de uma regra
 * (ex.: `sem_excecao` do piso-densidade) sobrevive quando o NÚMERO sai dela: o
 * piso passou a ter fonte única em `faixa_palavras`, e a regra virou
 * "alvo_positivo" — buscar só por tipo "cota" perdia a semântica junto com o número.
 */
function regraPorId(c: SkillContract, chave: string) {
  const k = chave.toLowerCase();
  return c.regras.find((x) => x.id.toLowerCase().includes(k));
}

function cotaDeclarada(c: SkillContract, sinal: string): { min?: number; max?: number } | undefined {
  const r = regraDeCota(c, sinal);
  return r?.cota ? { min: r.cota.min, max: r.cota.max } : undefined;
}

function medir(
  sinal: string,
  valor: number,
  exemplos: string[],
  cota?: { min?: number; max?: number },
  extra?: Partial<SinalMedido>
): SinalMedido {
  const fora = cota ? (cota.max != null && valor > cota.max) || (cota.min != null && valor < cota.min) : false;
  return { sinal, valor, cota, fora_da_cota: fora, exemplos, ...extra };
}

/**
 * Fração do capítulo em itálico, em nível de PARÁGRAFO. Deliberadamente separado
 * de `RE_ITALICO` (maneirismo.ts), que limita spans a 80 caracteres porque mede
 * PENSAMENTO em itálico e alimenta o corpus de calibração hash-bound — mexer nele
 * invalidaria os rótulos. Aqui a pergunta é outra: o capítulo INTEIRO é itálico?
 */
export function fracaoItalico(texto: string): number {
  const paragrafos = texto
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p && !/^#{1,3}\s/.test(p));
  if (!paragrafos.length) return 0;
  const italicos = paragrafos.filter((p) => /^([*_])[^*_].*[^*_]\1$/s.test(p));
  return italicos.length / paragrafos.length;
}

/**
 * Ocorrências da muleta genérica ("coisa"/"coisas"/"algo") com contexto citável.
 * `contarMuletas` (maneirismo.ts) devolve só contagem por termo, e o revisor
 * precisa CITAR cada ocorrência para confirmar violação (adendo 2) — daí a
 * extração local com janela de contexto.
 */
export function ocorrenciasMuletaGenerica(texto: string): string[] {
  return ocorrenciasComContexto(texto, /\b(coisas?|algo)\b/gi);
}

/** Ocorrências de um padrão com janela de contexto citável (±40 caracteres). */
function ocorrenciasComContexto(texto: string, padrao: RegExp): string[] {
  const out: string[] = [];
  const re = new RegExp(padrao.source, padrao.flags); // cópia: nunca compartilha lastIndex
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto)) !== null) {
    const ini = Math.max(0, m.index - 40);
    const fim = Math.min(texto.length, m.index + m[0].length + 40);
    out.push(texto.slice(ini, fim).replace(/\s+/g, " ").trim());
  }
  return out;
}

/** Isenção de piso declarada pelo contrato e satisfeita pelo texto. */
function isencaoDePiso(contrato: SkillContract, texto: string): string | undefined {
  const isen = contrato.faixa_palavras.isencao_piso;
  if (!isen) return undefined;
  if (isen.condicao === "capitulo_predominantemente_italico" && fracaoItalico(texto) > 0.5) {
    return isen.justificativa;
  }
  return undefined;
}

/** Mede todos os sinais editoriais do texto, com cotas vindas SÓ do contrato. */
export function medirSinais(
  texto: string,
  contrato: SkillContract,
  opts?: { compatibilidadeCorpusV1?: boolean }
): SinalMedido[] {
  const out: SinalMedido[] = [];

  const gn = contarGnomico(texto);
  out.push(medir("gnomico", gn.n, gn.todos, cotaDeclarada(contrato, "gnomico")));

  const pe = contarPersonificacao(texto);
  out.push(medir("personificacao", pe.n, pe.todos, cotaDeclarada(contrato, "personificacao")));

  const sa = contarSanfona(texto);
  out.push(medir("sanfona", sa.n, sa.todos, cotaDeclarada(contrato, "sanfona")));

  const de = percentDeclarativasSimples(texto);
  out.push(medir("declarativas_pct", de.pct, [], cotaDeclarada(contrato, "declarativas")));

  const me = contarMetaforaElaborada(texto);
  const cotaMet = contrato.politica_metafora.cota_por_capitulo != null
    ? { max: contrato.politica_metafora.cota_por_capitulo }
    : cotaDeclarada(contrato, "metafora");
  out.push(medir("metafora_elaborada", me.n, me.todos, cotaMet));

  const di = sinalDialogoInterioridade(texto);
  const pisoDialogo = contrato.politica_dialogo.piso_percentual;
  out.push(medir("dialogo_pct", di.dialogoPct, [], pisoDialogo != null ? { min: pisoDialogo } : undefined));
  out.push(medir("interioridade_run", di.maxInterioridadeSeguida, [], cotaDeclarada(contrato, "interioridade")));

  // Cadência: orçamento default sobrescrito campo-a-campo pelo contrato (ritmo.cadencia).
  const orc: OrcamentoCadencia = { ...ORC_CADENCIA, ...(contrato.ritmo.cadencia ?? {}) } as OrcamentoCadencia;
  const cad = diagnosticarCadencia(texto, orc);
  for (const t of cad.tiques) {
    // Só vira "fora da cota" se o contrato declarou a CHAVE deste tique (t.chave,
    // ex.: "fragEnfase"); senão é medição informativa. Comparar pelo rótulo humano
    // (t.nome) nunca casava — cadência declarada jamais saía da cota (defeito da
    // auditoria de fechamento).
    const declarou = t.chave != null && contrato.ritmo.cadencia != null && t.chave in (contrato.ritmo.cadencia ?? {});
    // O corpus histórico v1 foi congelado antes de fragColados publicar os pares.
    // A compatibilidade afeta SOMENTE a lista explicativa desse loader legado;
    // contagem, cota e produção usam o detector atual. No pipeline real todo
    // sinal de ocorrência precisa ser numerável para o parecer ser auditável.
    const exemplos = opts?.compatibilidadeCorpusV1 && t.chave === "fragColados"
      ? []
      : t.todosExemplos ?? t.exemplos;
    out.push({ sinal: `cadencia.${t.nome}`, valor: t.n, cota: declarou ? { max: t.alvo } : undefined, fora_da_cota: declarou && t.acima, exemplos });
  }

  // ------------------------------------------------------------------------
  // RÉGUA UNIVERSAL DE MOLDE — duas CLASSES, cada uma na sua escala (A1 do
  // plano escala-retenção, 2026-08-05).
  //
  //   CLASSE 1 — AUTO-REPETIÇÃO: o mesmo molde/n-grama repetido N vezes DENTRO
  //   do capítulo. Não precisa de baseline externo; limiar derivado do acervo
  //   (Molde.limiarCap / LIMIAR_NGRAMA_CAP). Avaliada AQUI, por capítulo.
  //
  //   CLASSE 2 — TAXA ABSOLUTA: orçamento orc10k, feito para a escala do LIVRO.
  //   Na escala de capítulo o piso max(1,…) dominava tudo (um capítulo inteiro
  //   tinha direito a UM "como se" — 10/11 canários e 8/8 controles estouravam
  //   pela régua, não pela prosa). Aqui vira medição INFORMATIVA
  //   (fora_da_cota=false) e a avaliação contra orçamento acontece na escala
  //   certa, em `medirSinaisLivro`.
  //
  // Exceção que preserva a precedência: cota declarada pelo CONTRATO (regra
  // "molde") continua valendo por capítulo — cota de contrato é declaração da
  // skill, não orçamento de livro. CR4 intacta: cadência/interioridade/pisos
  // continuam POR SKILL, acima.
  // O corpus de calibração foi congelado ANTES desta régua: sob
  // compatibilidadeCorpusV1 os sinais universais não são emitidos (mesmo
  // precedente do fragColados acima) — a calibração certifica cotas de
  // CONTRATO; a régua universal é provada contra o acervo, não contra rótulos.
  // ------------------------------------------------------------------------
  if (!opts?.compatibilidadeCorpusV1) {
    const cotaContratoMolde = cotaDeclarada(contrato, "molde");
    const man = contarManeirismos(texto, undefined, { maxExemplos: 20 });
    for (const p of man.padroes) {
      // Classe 1 (auto-repetição, por capítulo) — salvo cota explícita do contrato.
      const cota = cotaContratoMolde ?? { max: p.limiarCap };
      out.push({
        sinal: `molde.${p.nome}`,
        valor: p.n,
        cota,
        fora_da_cota: (cota.max != null && p.n > cota.max) || (cota.min != null && p.n < cota.min),
        exemplos: p.exemplos,
      });
    }

    // N-grama sobre-representado (classe 1 — auto-repetição, por capítulo).
    // Hits acima do limiar interno continuam LISTADOS para o revisor; fora da
    // cota só quando algum n-grama repete além do máximo do acervo de controle
    // (relógios de prazo e epítetos legítimos chegam a 13 — LIMIAR_NGRAMA_CAP).
    const ngramas = ngramasSobrerepresentados(texto);
    if (ngramas.length) {
      const cotaNg = cotaDeclarada(contrato, "ngrama") ?? { max: LIMIAR_NGRAMA_CAP };
      const pior = Math.max(...ngramas.map((h) => h.n));
      out.push({
        sinal: "ngrama_sobrerrepresentado",
        valor: ngramas.length,
        cota: cotaNg,
        fora_da_cota: cotaNg.max != null && pior > cotaNg.max,
        exemplos: ngramas.map((h) => `"${h.gram}" — ${h.n}× (${h.por10k}/10k)`),
      });
    }

    // Léxico de muleta ("coisa", "algo", "de repente"…): classe 2 (taxa
    // absoluta) — informativa no capítulo; avaliada em `medirSinaisLivro`.
    // Exceção: itens de tolerância zero (alvo 0 — typo de geração, PT-PT) são
    // defeito em QUALQUER escala e continuam fora da cota aqui.
    // NÃO substitui nem descomenta `muleta_coisa` (cota de CONTRATO do
    // romantasy, emissão retida por decisão do autor 2026-07-28 —
    // docs/engine-v2/03-cotas-regra-sinal.md): aquela segue o caminho de
    // calibração com rótulo humano; esta é régua universal com contexto citável.
    for (const m of contarMuletas(texto)) {
      const toleranciaZero = m.alvo === 0;
      out.push({
        sinal: `muleta.${m.termo}`,
        valor: m.n,
        cota: toleranciaZero ? { max: 0 } : undefined,
        fora_da_cota: toleranciaZero && m.n > 0,
        exemplos: ocorrenciasComContexto(texto, MULETAS.find((x) => x.termo === m.termo)!.re),
      });
    }
  }

  // Muleta genérica: a regra `muleta-coisa` do romantasy declarava cota e NÃO
  // casava com sinal nenhum — cota silenciosamente morta (o léxico existia em
  // maneirismo.ts e `sinais.ts` nunca o importava). Mede EXATAMENTE os termos que
  // a regra nomeia ("coisa"/"algo"), não o léxico inteiro de muletas.
  // ⚠ EMISSÃO RETIDA — `muleta_coisa` (cota declarada, detector pronto).
  // Decisão do autor em 2026-07-28, registrada em docs/engine-v2/03-cotas-regra-sinal.md.
  //
  // Ligar a emissão faz calibracao.ts:190 exigir um bloco de rótulos `muleta_coisa`
  // nas 4 amostras romantasy (13 ocorrências, julgamento humano legítima × tique).
  // Não vale forçar: os 14 arquivos de worker/calibration/v1/labels/ são todos
  // PRÉ-RÓTULO AUTOMÁTICO, nenhum revisado por humano — o corpus já não certifica
  // nada, e um 15º bloco fabricado só aprofundaria a dívida que trava o release.
  //
  // Para sair da retenção: rotular as 4 amostras e descomentar o bloco abaixo.
  // O detector (`ocorrenciasMuletaGenerica`) permanece exportado e testado.
  //
  // const regraMuleta = regraDeCota(contrato, "muleta") ?? regraDeCota(contrato, "coisa");
  // if (regraMuleta?.cota) {
  //   const mu = ocorrenciasMuletaGenerica(texto);
  //   out.push(medir("muleta_coisa", mu.length, mu, { min: regraMuleta.cota.min, max: regraMuleta.cota.max },
  //     { sem_excecao: regraMuleta.sem_excecao }));
  // }

  // Tamanho do capítulo (sinal, não gate — decisão da F6).
  // O NÚMERO do piso vem de `faixa_palavras` (fonte única — a regra `piso-densidade`
  // do contrato declara a SEMÂNTICA, não o número). A isenção e a disposição
  // fechada vêm da regra, e são o que a semântica do contrato exige.
  const palavras = countWords(texto);
  const faixa = contrato.faixa_palavras;
  const isencao = isencaoDePiso(contrato, texto);
  const regraPiso = regraPorId(contrato, "densidade");
  out.push(
    medir(
      "palavras",
      palavras,
      [],
      // Piso isento: o capítulo continua sendo medido, mas não fica FORA por ser curto.
      { min: isencao ? undefined : faixa.min, max: faixa.max },
      { sem_excecao: regraPiso?.sem_excecao, ...(isencao ? { isencao_aplicada: isencao } : {}) }
    )
  );

  // Tipo de gancho final (informativo; o revisor confere contra a ficha).
  out.push({ sinal: "gancho_final", valor: classificarGanchoFinal(texto), fora_da_cota: false, exemplos: [] });

  return out;
}

/**
 * CLASSE 2 na escala certa: taxa absoluta de molde e muleta avaliada contra o
 * orçamento orc10k sobre o LIVRO INTEIRO (A1 do plano escala-retenção). É para
 * esta escala que os orçamentos de maneirismo.ts foram feitos — a mesma régua
 * que jobs.ts (V1) já aplica ao manuscrito consolidado. Sinal de livro, nunca
 * gate: classe 2 não bloqueia (não há baseline que autorize; A3 só liga
 * bloqueio para classe 1).
 */
export function medirSinaisLivro(capitulos: { numero: number; texto: string }[]): SinalMedido[] {
  const manuscrito = capitulos.map((c) => c.texto).join("\n\n");
  const palavras = countWords(manuscrito);
  const taxa = (n: number) => (palavras ? Math.round((n / palavras) * 10_000 * 10) / 10 : 0);
  const out: SinalMedido[] = [];
  const man = contarManeirismos(manuscrito, undefined, { maxExemplos: 20 });
  for (const p of man.padroes) {
    out.push({
      sinal: `molde.${p.nome}`,
      valor: p.n,
      cota: { max: p.alvo }, // orc10k × palavras do LIVRO — a escala para a qual foi feito
      fora_da_cota: p.acima,
      exemplos: p.exemplos,
      taxa_por_10k: taxa(p.n),
      teto_por_10k: p.orc10k,
    });
  }
  for (const m of contarMuletas(manuscrito)) {
    out.push({
      sinal: `muleta.${m.termo}`,
      valor: m.n,
      cota: { max: m.alvo },
      fora_da_cota: m.acima,
      exemplos: [],
      taxa_por_10k: taxa(m.n),
      teto_por_10k: MULETAS.find((x) => x.termo === m.termo)?.orc10k,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// SINAL DE LIVRO EM CURSO — o hábito, medido na escala em que ele existe.
//
// O gate universal `auto_repeticao` julga o PICO de UM capítulo e nada mais
// (v2/gates.ts). O que separa a engine da prosa humana, porém, não é o pico —
// é o hábito: a mediana do acervo é 7 antíteses por capítulo contra 1 do
// humano, e o humano ENCOSTA no pico uma vez em 128 janelas. Hábito é grandeza
// de LIVRO, então a medição é de livro e a ação também: reescrever o capítulo
// que TEM o excesso, nunca bloquear o capítulo seguinte por texto que o
// escritor não recebe.
// ---------------------------------------------------------------------------

export interface TaxaMoldeLivro {
  /** Nome do molde como em maneirismo.ts (ex.: "antítese por negação"). */
  molde: string;
  /** Ocorrências somadas nos capítulos medidos. */
  n: number;
  palavras: number;
  taxa_por_10k: number;
  /** Teto humano da taxa (`Molde.orc10k`). */
  teto_por_10k: number;
  /** Contagem-alvo do livro nesta extensão (a mesma régua de `medirSinaisLivro`). */
  alvo: number;
  acima: boolean;
  /** Capítulos com ao menos uma ocorrência, do que mais contribui para o menos. */
  contribuintes: { capitulo: number; n: number; palavras: number; exemplos: string[] }[];
}

/**
 * Taxa de molde por 10 mil palavras sobre os capítulos entregues (os aprovados
 * até aqui, quando chamada durante a escrita), com a contribuição de cada
 * capítulo. Reaproveita `medirSinaisLivro` — mesma régua, mesma cota, mesmos
 * exemplos; o que se acrescenta é a taxa legível e de quem é o excesso.
 */
export function medirTaxaLivroEmCurso(capitulos: { numero: number; texto: string }[]): TaxaMoldeLivro[] {
  if (!capitulos.length) return [];
  const palavras = countWords(capitulos.map((c) => c.texto).join("\n\n"));
  const porCapitulo = capitulos.map((c) => ({
    numero: c.numero,
    palavras: countWords(c.texto),
    padroes: contarManeirismos(c.texto, undefined, { maxExemplos: 5 }).padroes,
  }));
  return medirSinaisLivro(capitulos)
    .filter((s) => s.sinal.startsWith("molde."))
    .map((s) => {
      const molde = s.sinal.slice("molde.".length);
      const contribuintes = porCapitulo
        .map((c) => {
          const p = c.padroes.find((x) => x.nome === molde);
          return { capitulo: c.numero, n: p?.n ?? 0, palavras: c.palavras, exemplos: p?.exemplos ?? [] };
        })
        .filter((c) => c.n > 0)
        .sort((a, b) => b.n - a.n || a.capitulo - b.capitulo);
      return {
        molde,
        n: Number(s.valor),
        palavras,
        taxa_por_10k: s.taxa_por_10k ?? 0,
        teto_por_10k: s.teto_por_10k ?? 0,
        alvo: s.cota?.max ?? 0,
        acima: s.fora_da_cota,
        contribuintes,
      };
    });
}

export interface AlvoReescritaTaxa {
  capitulo: number;
  /** Moldes que puxaram este capítulo para a reescrita (chave da trava anti-laço). */
  moldes: string[];
  correcoes: { local: string; problema: string; instrucao: string }[];
}

/** Cota proporcional de um capítulo sob o teto humano do livro (mesma fórmula do alvo). */
function cotaDoCapitulo(teto10k: number, palavras: number): number {
  return Math.max(1, Math.round((teto10k * palavras) / 10_000));
}

/**
 * Quem reescrever quando a taxa do livro estoura. A ação é de LIVRO e o alvo é
 * o capítulo que TEM o excesso: os maiores contribuintes, em ordem, até que o
 * livro projetado (cada alvo reduzido à sua cota proporcional) caiba no teto.
 *
 * Nenhum número novo entra aqui: o teto é `Molde.orc10k` e a cota por capítulo é
 * a mesma fórmula (orc10k × palavras / 10.000) já usada pelo alvo do livro.
 * `jaTentados` é a trava anti-laço: um par (capítulo, molde) é tentado uma vez
 * por execução — a taxa não bloqueia nada, então insistir só queimaria tokens.
 */
export function planejarReescritaDeTaxa(
  taxas: TaxaMoldeLivro[],
  opts?: { jaTentados?: ReadonlySet<string>; capituloEmCurso?: number }
): AlvoReescritaTaxa[] {
  const jaTentados = opts?.jaTentados ?? new Set<string>();
  const porCapitulo = new Map<number, AlvoReescritaTaxa>();
  for (const t of taxas) {
    if (!t.acima) continue;
    let projetado = t.n;
    for (const c of t.contribuintes) {
      if (projetado <= t.alvo) break;
      const cota = cotaDoCapitulo(t.teto_por_10k, c.palavras);
      if (c.n <= cota) continue; // este capítulo já está dentro da própria cota
      projetado -= c.n - cota;
      if (jaTentados.has(`${c.capitulo}|${t.molde}`)) continue;
      const alvoCap = porCapitulo.get(c.capitulo) ?? { capitulo: c.capitulo, moldes: [], correcoes: [] };
      alvoCap.moldes.push(t.molde);
      alvoCap.correcoes.push({
        local: `capítulo ${c.capitulo}`,
        problema:
          `o livro acumulou ${t.n}× o molde "${t.molde}" em ${t.palavras} palavras ` +
          `(${t.taxa_por_10k}/10k contra o teto de prosa humana publicada, ${t.teto_por_10k}/10k). ` +
          `Deste capítulo vêm ${c.n} das ocorrências` +
          (c.exemplos.length ? `; exemplos deste capítulo: ${c.exemplos.map((e) => JSON.stringify(e)).join(" · ")}` : ""),
        instrucao:
          `reduza o molde "${t.molde}" a no máximo ${cota} ocorrência(s) NESTE capítulo, ` +
          `reescrevendo cada trecho marcado numa forma afirmativa direta. ` +
          `Não corte evento, fato, virada nem gancho: só a forma da frase muda.`,
      });
      porCapitulo.set(c.capitulo, alvoCap);
    }
  }
  return [...porCapitulo.values()].sort((a, b) => a.capitulo - b.capitulo);
}

/**
 * Resumo textual dos sinais para o prompt do revisor (medições reais, não opinião).
 * TODAS as ocorrências medidas são listadas, numeradas (adendo 2: o revisor só pode
 * confirmar violação citando cada ocorrência — para isso precisa vê-las todas).
 */
export function resumoSinais(sinais: SinalMedido[]): string {
  const linhas: string[] = [];
  for (const s of sinais) {
    const cota = s.cota
      ? ` (cota${s.cota.min != null ? ` mín ${s.cota.min}` : ""}${s.cota.max != null ? ` máx ${s.cota.max}` : ""}${s.fora_da_cota ? " — FORA" : ""})`
      : "";
    linhas.push(`- ${s.sinal}: ${s.valor}${cota}`);
    if (s.isencao_aplicada) {
      linhas.push(`    ISENÇÃO DO PISO APLICADA pelo contrato: ${s.isencao_aplicada}`);
    }
    if (s.sem_excecao && s.fora_da_cota) {
      linhas.push(
        `    DISPOSIÇÃO FECHADA: o contrato NÃO admite "excecao_valida" para este sinal — fora da cota é violação. ` +
          `Disponha "violacao_confirmada" ou, se o detector errou, "falso_positivo".`
      );
    }
    s.exemplos.forEach((e, i) => linhas.push(`    ${i + 1}. ${JSON.stringify(e)}`));
  }
  return linhas.join("\n");
}
