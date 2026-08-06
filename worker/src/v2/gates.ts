// Engine V2 — gates universais (F6).
// Determinísticos, bloqueantes, válidos para QUALQUER skill — nunca medem gosto.
// Sinais editoriais ficam em sinais.ts e só bloqueiam via disposição do revisor.

import {
  contarManeirismos,
  detectarRepeticaoCrossCapitulo,
  entradasLedgerDoCapitulo,
  LIMIAR_NGRAMA_CAP,
  ngramasSobrerepresentados,
} from "../maneirismo.js";
import { detectarRepeticaoLiteral } from "./repeticao.js";
import type { ResultadoGate, SceneSpec, SkillContract } from "./tipos.js";

export function gateArtefatoPresente(texto: string | null | undefined): ResultadoGate {
  const ok = typeof texto === "string" && texto.trim().length > 0;
  return { gate: "artefato_ausente", passou: ok, evidencia: ok ? undefined : "texto vazio ou arquivo ausente" };
}

/** Truncamento: o texto termina sem pontuação terminal (ou em vírgula/conector). */
export function gateTruncamento(texto: string): ResultadoGate {
  const t = texto.trimEnd();
  const ultimaLinha = t.split(/\n/).filter((l) => l.trim()).pop() ?? "";
  const terminaBem = /[.!?…]["'”’»)\]]*$/.test(ultimaLinha.trim()) || /^#{1,3}\s/.test(ultimaLinha.trim());
  const terminaEmConector = /[,;:—–]\s*$/.test(t) || /\b(e|mas|que|de|para|com|em|a|o)\s*$/i.test(t);
  const passou = terminaBem && !terminaEmConector;
  return { gate: "texto_truncado", passou, evidencia: passou ? undefined : `final: "…${t.slice(-80)}"` };
}

/**
 * Repetição quase literal contra capítulos anteriores (verbatim/quase-verbatim).
 *
 * `detectarRepeticaoCrossCapitulo` compara os SLOTS AFORÍSTICOS do capítulo atual
 * contra cada `trecho` anterior — e espera que esses trechos sejam ENTRADAS DE
 * LEDGER (slots curtos), não capítulos inteiros. A V2 sempre lhe entregou o texto
 * completo do capítulo anterior, e com isso o gate ficava INERTE: um slot de ~8
 * shingles contra os ~1500 de um capítulo dá Jaccard ≈0,005, longe do limiar 0,6,
 * e a via verbatim exigiria o capítulo inteiro ser idêntico a uma frase.
 *
 * Aqui o texto anterior é convertido nos seus slots antes da comparação. A
 * conversão é idempotente para quem já passa slots curtos. `maneirismo.ts` não é
 * tocado (alimenta o corpus de calibração hash-bound).
 */
export function gateRepeticaoQuaseLiteral(
  texto: string,
  anteriores: { numero: number; trecho: string }[]
): ResultadoGate {
  const slotsAnteriores = anteriores.flatMap((a) =>
    entradasLedgerDoCapitulo(a.numero, a.trecho).map((e) => ({ numero: e.capitulo, trecho: e.trecho_original }))
  );
  // O detector já aplica limiar interno alto (slots aforísticos + shingles): tudo que
  // ele retorna (verbatim ou quase-verbatim) conta como repetição quase literal.
  const reps = detectarRepeticaoCrossCapitulo(texto, slotsAnteriores);

  // Fatia I, camada 1: além dos slots aforísticos, comparação de FRASE INTEIRA
  // contra TODOS os capítulos anteriores. O detector de slots pega a assinatura
  // reciclada; este pega o parágrafo repetido dez capítulos depois, que passava.
  const literais = detectarRepeticaoLiteral(
    texto,
    anteriores.map((a) => ({ numero: a.numero, texto: a.trecho }))
  );

  const evidencias = [
    ...reps.slice(0, 3).map((r) => `cap ${r.capituloAnterior}: "${r.trecho}"`),
    ...literais.slice(0, 3).map(
      (r) => `cap ${r.capituloAnterior} (${Math.round(r.similaridade * 100)}%): "${r.trechoAtual.slice(0, 90)}" ≈ "${r.trechoAnterior.slice(0, 90)}"`
    ),
  ];
  const passou = evidencias.length === 0;
  return {
    gate: "repeticao_quase_literal",
    passou,
    evidencia: passou ? undefined : evidencias.join(" · "),
  };
}

/**
 * AUTO-REPETIÇÃO acima do TETO HUMANO — UMA régua só: o PICO DESTE CAPÍTULO
 * (classe 1, `Molde.limiarCap`), o máximo que qualquer janela de 2.500 palavras
 * de três romances publicados alcançou (TETO_HUMANO, maneirismo.ts, 2026-08-05).
 *
 * POR QUE A TAXA ACUMULADA SAIU DAQUI (medido, não suposto): somar os moldes de
 * TODOS os capítulos e cobrar do capítulo da vez faz um capítulo SEM NENHUM
 * MOLDE bloquear — os caps 1–2 do canário 2 carregam 13 antíteses e 9 "do jeito
 * que", e diluir isso abaixo do teto exigiria ~90.000 palavras num livro de
 * ~32.000. Nunca limpa, e o escritor não pode consertar: a causa está em texto
 * que ele não recebe nem pode editar. Gate que culpa o capítulo atual por outro
 * capítulo é defeito, não rigor.
 *
 * O hábito continua sendo medido — mas na escala em que ele existe e com a ação
 * que lhe corresponde: `medirTaxaLivroEmCurso` (v2/sinais.ts) mede a taxa por
 * 10k sobre o livro escrito até aqui e a ação é de LIVRO (reescrita de conjunto
 * sobre o capítulo que TEM o excesso), nunca bloqueio do capítulo seguinte.
 *
 * Para n-grama (LIMIAR_NGRAMA_CAP) o teto ainda é do acervo de controle: não foi
 * remedido contra prosa humana. Segue no pico do capítulo, como sempre esteve.
 */
export function gateAutoRepeticao(texto: string): ResultadoGate {
  const hits: string[] = [];
  const atual = contarManeirismos(texto, undefined, { maxExemplos: 3 });
  for (const p of atual.padroes) {
    if (p.n > p.limiarCap) {
      hits.push(`molde ${p.nome}: ${p.n}× no capítulo (limiar do acervo: ${p.limiarCap}); ex.: ${p.exemplos.join(" · ")}`);
    }
  }

  for (const h of ngramasSobrerepresentados(texto)) {
    if (h.n > LIMIAR_NGRAMA_CAP) {
      hits.push(`n-grama "${h.gram}": ${h.n}× no capítulo (limiar do acervo: ${LIMIAR_NGRAMA_CAP})`);
    }
  }
  const passou = hits.length === 0;
  return { gate: "auto_repeticao", passou, evidencia: passou ? undefined : hits.slice(0, 3).join(" · ") };
}

/**
 * POV estruturalmente impossível: narração em pessoa incompatível com o contrato.
 * Heurística determinística conservadora (só o caso estrutural, não estilo):
 * - contrato "primeira" e narração sem NENHUM "eu" → impossível;
 * - contrato "terceira_*" e narração dominada por "eu" fora de diálogo → impossível.
 */
export function gatePovImpossivel(texto: string, contrato: SkillContract): ResultadoGate {
  const paragrafos = texto.split(/\n{2,}/).filter((p) => p.trim() && !/^[\s>]*[—–]/.test(p) && !/^#{1,3}\s/.test(p.trim()));
  const narracao = paragrafos.join("\n");
  const primeiraPessoa = (narracao.match(/\b(eu|meu|minha|comigo)\b/gi) ?? []).length;
  const totalPalavras = (narracao.match(/\S+/g) ?? []).length || 1;
  const densidade1a = primeiraPessoa / totalPalavras;
  let passou = true;
  let evidencia: string | undefined;
  if (contrato.pov.pessoa === "primeira" && totalPalavras > 120 && primeiraPessoa === 0) {
    passou = false;
    evidencia = "contrato exige primeira pessoa; narração sem nenhuma marca de 1ª pessoa";
  } else if (contrato.pov.pessoa !== "primeira" && densidade1a > 0.02 && primeiraPessoa > 8) {
    passou = false;
    evidencia = `contrato exige ${contrato.pov.pessoa}; narração com ${primeiraPessoa} marcas de 1ª pessoa`;
  }
  return { gate: "pov_impossivel", passou, evidencia };
}

/**
 * Menção literal de conhecimento proibido pela ficha (gatilho determinístico; o auditor
 * factual confirma o caso semântico). Regra anti-falso-positivo (achado do canário 1):
 * - anos puros (\d{4}) NUNCA são termo proibido (quase sempre são contexto compartilhado);
 * - termo que também aparece no vocabulário VISÍVEL da própria ficha (fatos, objetivo,
 *   informação nova etc.) é legítimo — o proibido é o *conteúdo* ("o motivo"), não a palavra.
 * Detector com falso positivo não pode bloquear (lição permanente da auditoria de estilo).
 */
export function gateConhecimentoProibido(texto: string, ficha: SceneSpec): ResultadoGate {
  const vocabularioVisivel = [
    ficha.objetivo,
    ficha.obstaculo,
    ficha.acao_fisica,
    ficha.informacao_nova,
    ficha.virada,
    ficha.mudanca_estado,
    ficha.local,
    ficha.tempo,
    ficha.gancho?.descricao ?? "",
    ...(ficha.fatos_obrigatorios ?? []),
    ...Object.values(ficha.campos_skill ?? {}),
  ].join(" ");
  const hits: string[] = [];
  for (const proibido of ficha.conhecimentos_proibidos) {
    // Só nomes próprios distintivos (capitalizados); nunca anos/números puros.
    // Palavra capitalizada por INÍCIO DE FRASE não é nome próprio ("Nome completo
    // ou histórico…" bloqueava a palavra "Nome" — canário dan-brown 2026-07-27);
    // ela só conta se reaparecer capitalizada em posição não-inicial. O caso
    // semântico continua com o auditor factual.
    const naoIniciais = new Set<string>();
    const reTermo = /\b[A-ZÁÉÍÓÚÂÊÔ][\wáéíóúâêôãõç-]{3,}\b/g;
    let m: RegExpExecArray | null;
    while ((m = reTermo.exec(proibido)) !== null) {
      const antes = proibido.slice(0, m.index);
      const inicioDeFrase = /^\s*$/.test(antes) || /[.!?…:;]["'“”‘’«»)\]]*\s*$/.test(antes);
      if (!inicioDeFrase) naoIniciais.add(m[0]);
    }
    const termos = [...naoIniciais]
      .filter((termo) => !/^(Marina|Ela|Ele|Não|Nada|Ninguém|Quem|Quando|Onde|Motivo|Porque)$/.test(termo));
    for (const termo of termos) {
      const re = new RegExp(`\\b${termo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g");
      if (re.test(vocabularioVisivel)) continue; // vocabulário compartilhado da ficha: legítimo
      if (re.test(texto)) hits.push(`"${termo}" (de: ${proibido.slice(0, 60)})`);
    }
  }
  const passou = hits.length === 0;
  return { gate: "violacao_conhecimento", passou, evidencia: passou ? undefined : hits.slice(0, 3).join(" · ") };
}

/** Valida saída JSON de papel contra um validador; fora do schema = gate. */
export function validarSaidaJson<T>(texto: string, validador: (obj: unknown) => T): { ok: true; valor: T } | { ok: false; gate: ResultadoGate } {
  // Aceita JSON puro ou cercado em ```json ... ```
  const m = texto.match(/```(?:json)?\s*([\s\S]*?)```/);
  const cru = (m ? m[1] : texto).trim();
  try {
    const obj = JSON.parse(cru);
    return { ok: true, valor: validador(obj) };
  } catch (e) {
    return {
      ok: false,
      gate: { gate: "fora_do_schema", passou: false, evidencia: e instanceof Error ? e.message.slice(0, 200) : String(e) },
    };
  }
}

/** Roda os gates universais aplicáveis a um capítulo escrito. */
export function rodarGatesCapitulo(entrada: {
  texto: string | null;
  contrato: SkillContract;
  ficha?: SceneSpec;
  anteriores?: { numero: number; trecho: string }[];
}): ResultadoGate[] {
  const resultados: ResultadoGate[] = [];
  const artefato = gateArtefatoPresente(entrada.texto);
  resultados.push(artefato);
  if (!artefato.passou) return resultados;
  const texto = entrada.texto as string;
  resultados.push(gateTruncamento(texto));
  // `anteriores` NÃO entra aqui: auto-repetição é do capítulo. Os demais gates
  // (repetição quase-literal) é que precisam da vizinhança.
  resultados.push(gateAutoRepeticao(texto));
  resultados.push(gatePovImpossivel(texto, entrada.contrato));
  if (entrada.anteriores?.length) resultados.push(gateRepeticaoQuaseLiteral(texto, entrada.anteriores));
  if (entrada.ficha) resultados.push(gateConhecimentoProibido(texto, entrada.ficha));
  return resultados;
}
