// Engine V2 — validação do parecer do revisor (F6).
// O revisor JULGA; estas regras determinísticas garantem que o julgamento é
// consistente (aprovação com evidência positiva; violação confirmada nunca passa;
// todo sinal fora de cota precisa de disposição).

import type { Parecer, SinalDisposto, Verdict } from "./tipos.js";
import type { SinalMedido } from "./sinais.js";

const DISPOSICOES = new Set(["violacao_confirmada", "excecao_valida", "falso_positivo", "necessita_decisao_humana"]);
const VERDICTS = new Set<Verdict>(["aprovado", "aprovado_com_excecao", "reprovado", "necessita_decisao_humana"]);
const EIXOS = [
  "dramatic_progression",
  "skill_adherence",
  "clarity",
  "emotional_effect",
  "continuity",
  "hook_effectiveness",
] as const;

/**
 * Rótulos com que o modelo diz "este sinal está dentro da cota". O protocolo
 * manda NÃO listar sinal dentro da cota; quando ele lista assim mesmo, a
 * entrada é ruído — desde que o detector concorde que o sinal está na cota.
 */
const ROTULOS_DENTRO_DA_COTA = new Set(["dentro_da_cota", "conforme", "ok", "dentro da cota", "na_cota"]);

/**
 * NORMALIZAÇÃO DETERMINÍSTICA — roda ANTES de `validarParecer` e não decide nada.
 *
 * A maior classe de falha do revisor era de FORMATO, não de julgamento: o modelo
 * escrevia `"6 (cota máx 1)"` no lugar de `6`, ou listava um sinal dentro da cota
 * com um rótulo fora do enum. Cada uma dessas custava um retry inteiro — 22 mil
 * tokens para reescrever um parecer cujo CONTEÚDO já estava certo.
 *
 * O que esta função faz é estritamente sintático:
 *   · extrai o inteiro de um valor escrito como texto ("6 (cota máx 1)" → 6);
 *   · aceita `ocorrencias_citadas` dada como lista de strings;
 *   · descarta entrada rotulada "dentro da cota" QUANDO o detector também diz
 *     que está na cota — nesse caso a entrada não devia existir.
 *
 * O que ela NÃO faz, de propósito: não muda medição, não converte disposição em
 * outra disposição, e não descarta entrada de sinal FORA DA COTA. Um valor que
 * normaliza para 7 contra medição 6 continua reprovando; um "dentro_da_cota"
 * sobre sinal fora da cota continua inválido, porque ali o modelo está
 * contradizendo o detector — e isso é julgamento, não formato.
 */
export function normalizarParecerBruto(obj: unknown, medidos: SinalMedido[]): unknown {
  if (typeof obj !== "object" || obj === null) return obj;
  const p = { ...(obj as Record<string, unknown>) };
  if (!Array.isArray(p.sinais)) return p;

  const foraDaCota = new Map(medidos.map((m) => [m.sinal, m.fora_da_cota]));
  const saida: unknown[] = [];
  for (const bruto of p.sinais as unknown[]) {
    if (typeof bruto !== "object" || bruto === null) { saida.push(bruto); continue; }
    const s = { ...(bruto as Record<string, unknown>) };

    // "6 (cota máx 1)" → 6. Só reinterpreta a ESCRITA do número; a comparação
    // com a medição continua acontecendo depois, intacta.
    if (typeof s.valor === "string") {
      const m = /^\s*(-?\d+)/.exec(s.valor);
      if (m) s.valor = Number(m[1]);
    }

    if (typeof s.disposicao === "string") {
      const rotulo = s.disposicao.trim().toLowerCase();
      if (ROTULOS_DENTRO_DA_COTA.has(rotulo)) {
        // Detector concorda que está na cota → entrada supérflua, descartada.
        // Detector diz que está FORA → mantida como está e reprovada adiante.
        if (foraDaCota.get(String(s.sinal)) !== true) continue;
      } else {
        s.disposicao = rotulo;
      }
    }

    // Ocorrências citadas como texto puro viram o objeto que o schema espera.
    if (Array.isArray(s.ocorrencias_citadas)) {
      s.ocorrencias_citadas = (s.ocorrencias_citadas as unknown[]).map((o) =>
        typeof o === "string" ? { trecho: o } : o
      );
    }
    saida.push(s);
  }
  p.sinais = saida;
  return p;
}

/** Validação estrutural do JSON do parecer (usada como `parse` do executor de papel). */
export function validarParecer(obj: unknown): Parecer {
  if (typeof obj !== "object" || obj === null) throw new Error("parecer não é objeto");
  const p = obj as Record<string, unknown>;
  if (p.schema !== "parecer/v1") throw new Error(`parecer.schema inválido: ${String(p.schema)}`);
  for (const eixo of EIXOS) {
    const v = p[eixo] as { nota?: unknown; evidencia?: unknown } | undefined;
    if (!v || typeof v.nota !== "number" || v.nota < 0 || v.nota > 5 || typeof v.evidencia !== "string") {
      throw new Error(`parecer.${eixo} inválido (esperado {nota: 0-5, evidencia: string})`);
    }
  }
  if (!VERDICTS.has(p.verdict as Verdict)) throw new Error(`verdict inválido: ${String(p.verdict)}`);
  if (!Array.isArray(p.evidencias)) throw new Error("evidencias deve ser lista");
  for (const e of p.evidencias as unknown[]) {
    const x = e as Record<string, unknown>;
    if (typeof x?.local !== "string" || typeof x?.trecho !== "string" || typeof x?.observacao !== "string") {
      throw new Error("evidencia inválida (local/trecho/observacao)");
    }
  }
  if (!Array.isArray(p.sinais)) throw new Error("sinais deve ser lista");
  for (const s of p.sinais as unknown[]) {
    const x = s as Record<string, unknown>;
    if (typeof x?.sinal !== "string" || !DISPOSICOES.has(String(x?.disposicao)) || typeof x?.evidencia !== "string") {
      throw new Error(`sinal indisposto ou inválido: ${JSON.stringify(s).slice(0, 120)}`);
    }
    // Auditabilidade (adendo 2): violacao_confirmada em sinal de CONTAGEM DE
    // OCORRÊNCIAS (valor numérico > 0) exige as ocorrências citadas uma a uma;
    // disposição parcial exige a conta fechada (citadas + falsos_positivos = valor).
    // Sinais ESCALARES/agregados (palavras totais, percentuais, comprimento de run)
    // NÃO têm "ocorrências" para citar — exigir citação deles é armadilha de parse
    // (o canário romantasy queimou tentativas com o revisor dispondo "palavras" 2263
    // como violação). A auditabilidade segue integral para TODO detector de ocorrência.
    if (
      x.disposicao === "violacao_confirmada" &&
      typeof x.valor === "number" &&
      x.valor > 0 &&
      !ehSinalEscalar(String(x.sinal))
    ) {
      const citadas = x.ocorrencias_citadas;
      if (!Array.isArray(citadas) || citadas.length === 0) {
        throw new Error(
          `sinal "${x.sinal}": violacao_confirmada exige "ocorrencias_citadas" (lista {trecho, posicao?}) com cada ocorrência julgada defeito real`
        );
      }
      for (const [i, o] of (citadas as unknown[]).entries()) {
        const oc = o as Record<string, unknown>;
        // Forma nova: índice na lista numerada do detector. Forma antiga: trecho
        // literal (histórico). Uma das duas — nunca nenhuma.
        const temIndice = typeof oc?.indice === "number";
        const temTrecho = typeof oc?.trecho === "string" && oc.trecho.trim().length > 0;
        if (!temIndice && !temTrecho) {
          throw new Error(
            `sinal "${x.sinal}": ocorrencias_citadas[${i}] exige "indice" (número da ocorrência medida) ou "trecho" (citação literal)`
          );
        }
        if (temIndice && (!Number.isInteger(oc.indice) || (oc.indice as number) < 1)) {
          throw new Error(
            `sinal "${x.sinal}": ocorrencias_citadas[${i}].indice deve ser inteiro ≥ 1 (recebido ${JSON.stringify(oc.indice)})`
          );
        }
      }
      const falsos = x.falsos_positivos ?? 0;
      if (typeof falsos !== "number" || !Number.isInteger(falsos) || falsos < 0 || citadas.length + falsos !== x.valor) {
        throw new Error(
          `sinal "${x.sinal}": ${citadas.length} citada(s) de ${x.valor} medidas — exige "falsos_positivos" = ${x.valor - citadas.length} (citadas + falsos_positivos = valor)`
        );
      }
    }
  }
  if (!Array.isArray(p.correcoes)) throw new Error("correcoes deve ser lista");
  for (const c of p.correcoes as unknown[]) {
    const x = c as Record<string, unknown>;
    if (typeof x?.local !== "string" || typeof x?.problema !== "string" || typeof x?.instrucao !== "string") {
      throw new Error("correcao inválida (local/problema/instrucao)");
    }
  }
  return p as unknown as Parecer;
}

/**
 * Casamento TOLERANTE de nome de sinal. Os rótulos medidos carregam acento,
 * ponto e parêntese explicativo ("cadencia.anáfora (frases coladas, mesmo
 * início)"); exigir a string exata do revisor reprovava pareceres completos por
 * grafia — o canário romantasy queimou as 2 tentativas do papel assim. Compara
 * o nome sem acento/pontuação/parêntese; o parêntese é só glosa humana.
 */
export function normalizarNomeSinal(s: string): string {
  return String(s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Sinal ESCALAR/agregado: mede uma grandeza do capítulo inteiro (contagem total
 * de palavras, percentual, comprimento de sequência), não um padrão com
 * ocorrências citáveis no texto. Distingue-os dos detectores de OCORRÊNCIA
 * (gnômico, sanfona, personificação, metáfora, tiques de cadência), para os
 * quais a exigência de citação do adendo continua valendo. Conservador: na
 * dúvida devolve false (mantém a auditabilidade — fail-closed).
 */
export function ehSinalEscalar(nome: string): boolean {
  const n = normalizarNomeSinal(nome);
  return (
    n === "palavras" ||
    n.includes("pct") ||
    n.includes("percent") ||
    n.includes("declarativas") ||
    n.includes("dialogo") ||
    n.includes("interioridade") ||
    n === "ritmo variacao cv"
  );
}

/**
 * Acha a disposição do sinal medido: igualdade normalizada e, se falhar, um
 * ÚNICO candidato cujo nome normalizado contenha o outro (cobre o revisor que
 * responde "anafora" em vez de "cadencia anafora"). Ambiguidade não casa.
 */
function acharDisposto(sinalMedido: string, sinais: SinalDisposto[]): SinalDisposto | undefined {
  const alvo = normalizarNomeSinal(sinalMedido);
  const exato = sinais.find((s) => normalizarNomeSinal(s.sinal) === alvo);
  if (exato) return exato;
  const parciais = sinais.filter((s) => {
    const n = normalizarNomeSinal(s.sinal);
    return n.length > 2 && (alvo.includes(n) || n.includes(alvo));
  });
  return parciais.length === 1 ? parciais[0] : undefined;
}

/** Mesmo casamento tolerante, no sentido parecer → medição real. */
export function acharSinalMedido(sinalParecer: string, sinais: SinalMedido[]): SinalMedido | undefined {
  const alvo = normalizarNomeSinal(sinalParecer);
  const exato = sinais.find((s) => normalizarNomeSinal(s.sinal) === alvo);
  if (exato) return exato;
  const parciais = sinais.filter((s) => {
    const n = normalizarNomeSinal(s.sinal);
    return n.length > 2 && (alvo.includes(n) || n.includes(alvo));
  });
  return parciais.length === 1 ? parciais[0] : undefined;
}

function normalizarTrechoLiteral(s: string): string {
  // Glifos de aspas são dobrados: o prompt lista as ocorrências via JSON.stringify
  // (aspas duplas internas) e o modelo, ao re-serializar o próprio JSON, troca o
  // glifo (" → ' ou ” → "). A citação continua tendo que corresponder a uma
  // ocorrência MEDIDA — só não reprovamos por tipografia de aspas.
  return s
    .replace(/["'“”‘’«»`´]/g, "")
    .replace(/[/|]/g, " ") // separador de par ("A / B") vira espaço: citar sem a barra é a mesma ocorrência
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Vincula o julgamento do modelo à saída real do detector. Sem isto, o revisor
 * podia declarar outro valor ou fabricar uma citação e ainda reprovar o texto.
 */
function problemasDeCitacao(parecer: Parecer, sinaisMedidos: SinalMedido[]): string[] {
  const problemas: string[] = [];
  for (const disposto of parecer.sinais) {
    if (disposto.disposicao !== "violacao_confirmada") continue;
    const medido = acharSinalMedido(disposto.sinal, sinaisMedidos);
    if (!medido) {
      problemas.push(`sinal "${disposto.sinal}": não corresponde a nenhum sinal produzido pelo detector`);
      continue;
    }

    if (disposto.valor !== medido.valor) {
      problemas.push(
        `sinal "${disposto.sinal}": valor do parecer (${String(disposto.valor)}) difere da medição (${String(medido.valor)})`
      );
    }
    if (ehSinalEscalar(medido.sinal) || typeof medido.valor !== "number") continue;

    // Sinal de ocorrência sem exemplos não pode aceitar um índice órfão: depois
    // da gravação não existiria array capaz de resolvê-lo. Escalares já saíram
    // acima. Este ramo é só uma defesa para detectores legados/incompletos.
    if (medido.exemplos.length === 0) {
      if ((disposto.ocorrencias_citadas ?? []).some((o) => typeof o.indice === "number" && !o.trecho?.trim())) {
        problemas.push(
          `sinal "${disposto.sinal}": detector não publicou ocorrências numeradas; cite o trecho literal em vez de índice`
        );
      }
      continue;
    }
    // MULTISET com prefixo: o mesmo trecho pode ocorrer N vezes ("Raspagem." ×3)
    // e o revisor cita cada uma; o exemplo do detector é truncado (110 chars),
    // então citação e exemplo casam também por prefixo longo (≥60 chars) — ainda
    // vinculado à medição, impossível de fabricar por acidente. Acima da
    // multiplicidade medida (ou trecho nunca medido) continua reprovado.
    const disponiveis = medido.exemplos.map(normalizarTrechoLiteral);
    const usadas = disponiveis.map(() => false);
    const casa = (cit: string, exm: string) =>
      cit === exm ||
      (exm.length >= 60 && cit.startsWith(exm)) ||
      (cit.length >= 60 && exm.startsWith(cit));
    for (const ocorrencia of disposto.ocorrencias_citadas ?? []) {
      // CITAÇÃO POR ÍNDICE — verificação exata. O casamento por texto abaixo é
      // aproximado por necessidade (aspas, separador, prefixo de 60 chars);
      // o índice é igualdade de inteiro contra o intervalo medido, sem tolerância.
      if (typeof ocorrencia.indice === "number") {
        const i = ocorrencia.indice - 1;
        if (i < 0 || i >= disponiveis.length) {
          problemas.push(
            `sinal "${disposto.sinal}": índice ${ocorrencia.indice} fora do medido (há ${disponiveis.length} ocorrência(s))`
          );
          continue;
        }
        if (usadas[i]) {
          problemas.push(`sinal "${disposto.sinal}": índice ${ocorrencia.indice} citado em duplicidade`);
          continue;
        }
        // Item MISTO: se veio índice e trecho, os dois têm de apontar o mesmo
        // lugar — citar #3 e transcrever a ocorrência 5 é contradição, não erro
        // de digitação.
        if (typeof ocorrencia.trecho === "string" && ocorrencia.trecho.trim()) {
          if (!casa(normalizarTrechoLiteral(ocorrencia.trecho), disponiveis[i])) {
            problemas.push(
              `sinal "${disposto.sinal}": índice ${ocorrencia.indice} e trecho citado apontam ocorrências diferentes`
            );
            continue;
          }
        }
        usadas[i] = true;
        continue;
      }

      const cit = normalizarTrechoLiteral(ocorrencia.trecho ?? "");
      const idx = disponiveis.findIndex((exm, i) => !usadas[i] && casa(cit, exm));
      if (idx >= 0) {
        usadas[idx] = true;
        continue;
      }
      const jaConsumida = disponiveis.some((exm) => casa(cit, exm));
      problemas.push(
        jaConsumida
          ? `sinal "${disposto.sinal}": ocorrência citada em duplicidade além do medido: ${JSON.stringify(ocorrencia.trecho)}`
          : `sinal "${disposto.sinal}": citação não corresponde a nenhuma ocorrência medida: ${JSON.stringify(ocorrencia.trecho)}`
      );
    }
  }
  return problemas;
}

/**
 * Parecer INCOMPLETO (sinal medido fora da cota sem disposição) é falha de
 * protocolo do revisor, não julgamento do texto: usada no `parse` do executor
 * de papel, lança para acionar o retry técnico com instrução corretiva.
 * `conferirParecer` mantém a mesma checagem como segunda rede (fail-closed)
 * caso o parecer incompleto escape por outro caminho.
 */
/**
 * HIDRATAÇÃO — resolve `{indice}` para `{indice, trecho}` antes de gravar.
 *
 * `engine_reviews` guarda o parecer e o hash do texto, e NÃO guarda a medição.
 * Um parecer arquivado só com `{"indice":3}` aponta para um array que não existe
 * em lugar nenhum: reconstruí-lo exigiria remedir o texto com a versão de
 * `sinais.ts` daquele dia, e detector muda. O "#3" de hoje pode ser outro trecho
 * amanhã — a conferência ficaria mais rígida em voo e ilegível no arquivo.
 *
 * Roda no MESMO ciclo e com o MESMO array de medição usado na validação. Nunca
 * depois, nunca remedindo. Índice que não resolve é reprovado antes de chegar
 * aqui (`problemasDeCitacao`); se escapar, esta função lança em vez de gravar
 * trecho vazio — arquivo com citação vazia é pior que arquivo sem citação.
 */
export function hidratarOcorrenciasCitadas(parecer: Parecer, sinaisMedidos: SinalMedido[]): Parecer {
  const sinais = parecer.sinais.map((disposto) => {
    if (!disposto.ocorrencias_citadas?.length) return disposto;
    const medido = acharSinalMedido(disposto.sinal, sinaisMedidos);
    const exemplos = medido?.exemplos ?? [];
    const ocorrencias_citadas = disposto.ocorrencias_citadas.map((o) => {
      if (typeof o.indice !== "number") return o;
      const trecho = exemplos[o.indice - 1];
      if (typeof trecho !== "string") {
        throw new Error(
          `sinal "${disposto.sinal}": índice ${o.indice} não resolve em nenhuma ocorrência medida — parecer não pode ser gravado`
        );
      }
      // Mantém o índice: quem audita vê a que ocorrência da medição o revisor
      // se referiu, e o trecho continua legível sem depender do detector.
      return { ...o, trecho };
    });
    return { ...disposto, ocorrencias_citadas };
  });
  return { ...parecer, sinais };
}

export function exigirDisposicaoCompleta(parecer: Parecer, sinaisMedidos: SinalMedido[]): Parecer {
  const omitidos = sinaisMedidos.filter((m) => m.fora_da_cota && !acharDisposto(m.sinal, parecer.sinais));
  if (omitidos.length > 0) {
    throw new Error(
      `parecer incompleto — todo sinal FORA DA COTA exige disposição no array "sinais". Faltou dispor: ${omitidos
        .map((m) => `"${m.sinal}" (valor ${m.valor})`)
        .join(", ")}. Julgue cada um (violacao_confirmada com ocorrencias_citadas, excecao_valida, falso_positivo ou necessita_decisao_humana) e reenvie o parecer completo.`
    );
  }
  const citacoesInvalidas = problemasDeCitacao(parecer, sinaisMedidos);
  if (citacoesInvalidas.length > 0) {
    throw new Error(
      `parecer não auditável — use exatamente o valor e os trechos numerados produzidos pelo detector: ${citacoesInvalidas.join(" · ")}`
    );
  }
  return parecer;
}

export interface ConsistenciaParecer {
  ok: boolean;
  problemas: string[];
  /** veredito EFETIVO após as regras (pode rebaixar o do revisor, nunca promover) */
  verdictEfetivo: Verdict;
  /**
   * Sinais cuja "excecao_valida" foi rebaixada a violação por disposição fechada
   * do contrato. O pipeline os trata como violação ao montar as correções — senão
   * o capítulo reprovaria sem instrução e só queimaria tentativa.
   */
  rebaixados: string[];
}

/**
 * Regras determinísticas sobre o parecer validado:
 * 1. aprovado/aprovado_com_excecao exige ≥1 evidência positiva.
 * 2. todo sinal medido FORA DA COTA precisa de disposição no parecer.
 * 3. violacao_confirmada ⇒ verdict reprovado + correção correspondente.
 * 4. qualquer necessita_decisao_humana ⇒ verdict necessita_decisao_humana.
 * 5. o veredito nunca é promovido por código — só rebaixado (quem aprova é o revisor).
 */
/**
 * PISOS por eixo (fatia J). O parecer trazia notas de 0 a 5 e o veredito era do
 * revisor: nada impedia "continuidade 1, progressão dramática 1, verdict:
 * aprovado". Agora a regra numérica vence a declaração — código só REBAIXA.
 *
 * Continuidade e progressão dramática têm piso mais alto de propósito: são as
 * duas coisas que um capítulo bonito e inútil costuma falhar.
 */
export const PISOS_POR_EIXO: Record<string, number> = {
  dramatic_progression: 3,
  continuity: 3,
  skill_adherence: 2,
  clarity: 2,
  emotional_effect: 2,
  hook_effectiveness: 2,
};

/** Eixos abaixo do piso, com a nota e o piso citados. */
export function eixosAbaixoDoPiso(
  parecer: Parecer,
  pisos: Record<string, number> = PISOS_POR_EIXO
): { eixo: string; nota: number; piso: number }[] {
  const out: { eixo: string; nota: number; piso: number }[] = [];
  for (const [eixo, piso] of Object.entries(pisos)) {
    const valor = (parecer as unknown as Record<string, { nota?: number } | undefined>)[eixo];
    const nota = Number(valor?.nota ?? NaN);
    if (Number.isFinite(nota) && nota < piso) out.push({ eixo, nota, piso });
  }
  return out;
}

/** Evidência que não localiza nada não sustenta aprovação. */
export function evidenciasNaoLocalizaveis(parecer: Parecer): string[] {
  const problemas: string[] = [];
  for (const [i, e] of parecer.evidencias.entries()) {
    if (!e.trecho?.trim()) {
      problemas.push(`evidencias[${i}]: trecho vazio`);
      continue;
    }
    if (e.trecho.trim().length < 12) {
      problemas.push(`evidencias[${i}]: trecho curto demais para localizar ("${e.trecho}")`);
    }
    if (!e.local?.trim()) {
      problemas.push(`evidencias[${i}]: sem "local" — a evidência precisa dizer ONDE está`);
    }
    if (!e.observacao?.trim()) {
      problemas.push(`evidencias[${i}]: sem observação — citar sem dizer o que prova não é evidência`);
    }
  }
  return problemas;
}

export function conferirParecer(
  parecer: Parecer,
  sinaisMedidos: SinalMedido[],
  pisos: Record<string, number> = PISOS_POR_EIXO
): ConsistenciaParecer {
  const problemas: string[] = [];
  let verdict: Verdict = parecer.verdict;

  const aprovando = verdict === "aprovado" || verdict === "aprovado_com_excecao";
  if (aprovando && parecer.evidencias.length === 0) {
    problemas.push("aprovação sem evidência positiva");
    verdict = "reprovado";
  }

  // Piso por eixo: o parecer NÃO pode declarar aprovação contra a regra numérica.
  const abaixo = eixosAbaixoDoPiso(parecer, pisos);
  if (abaixo.length && aprovando) {
    for (const a of abaixo) {
      problemas.push(`eixo "${a.eixo}" com nota ${a.nota}, abaixo do piso ${a.piso} — aprovação impossível`);
    }
    verdict = "reprovado";
  }

  // Evidência precisa LOCALIZAR: trecho citável, onde está e o que prova.
  if (aprovando) {
    const naoLocalizaveis = evidenciasNaoLocalizaveis(parecer);
    if (naoLocalizaveis.length) {
      problemas.push(...naoLocalizaveis);
      verdict = "reprovado";
    }
  }

  const citacoesInvalidas = problemasDeCitacao(parecer, sinaisMedidos);
  if (citacoesInvalidas.length > 0) {
    problemas.push(...citacoesInvalidas);
    if (verdict !== "necessita_decisao_humana") verdict = "reprovado";
  }

  for (const m of sinaisMedidos) {
    if (!m.fora_da_cota) continue;
    if (!acharDisposto(m.sinal, parecer.sinais)) {
      problemas.push(`sinal fora da cota sem disposição: ${m.sinal} (${m.valor})`);
      verdict = verdict === "necessita_decisao_humana" ? verdict : "reprovado";
    }
  }

  // Disposição FECHADA (contrato com `sem_excecao`): "excecao_valida" não é
  // resposta admissível — o piso de densidade do romantasy diz, literalmente,
  // "abaixo do piso é reprovação, não 'ou justificado'". Código só REBAIXA
  // (regra 5): a exceção vira violação, nunca o contrário.
  const rebaixados: string[] = [];
  for (const s of parecer.sinais) {
    if (s.disposicao !== "excecao_valida") continue;
    const medido = acharSinalMedido(s.sinal, sinaisMedidos);
    if (!medido?.sem_excecao || !medido.fora_da_cota) continue;
    rebaixados.push(s.sinal);
    problemas.push(
      `sinal "${s.sinal}" (${String(medido.valor)}): o contrato não admite exceção para esta cota — ` +
        `"excecao_valida" rebaixada a violação`
    );
    if (verdict !== "necessita_decisao_humana") verdict = "reprovado";
  }

  const violacoes = parecer.sinais.filter((s) => s.disposicao === "violacao_confirmada");
  if (violacoes.length > 0) {
    if (parecer.correcoes.length === 0) {
      problemas.push(`violação confirmada sem correção solicitada: ${violacoes.map((v) => v.sinal).join(", ")}`);
    }
    if (verdict !== "necessita_decisao_humana") verdict = "reprovado";
  }

  // Escalação a decisão humana só por sinal FORA DA COTA (ou pelo próprio verdict
  // do revisor). Sinal dentro da cota do contrato disposto como "decisão humana"
  // vira anotação — cota é do contrato; dentro dela, produção não para.
  const foraDaCota = sinaisMedidos.filter((m) => m.fora_da_cota);
  for (const s of parecer.sinais) {
    if (s.disposicao !== "necessita_decisao_humana") continue;
    if (acharSinalMedido(s.sinal, foraDaCota)) {
      verdict = "necessita_decisao_humana";
    } else {
      problemas.push(`anotação (sem pausa): ${s.sinal} dentro da cota disposto como decisão humana — ${s.evidencia.slice(0, 80)}`);
    }
  }

  return { ok: problemas.length === 0, problemas, verdictEfetivo: verdict, rebaixados };
}
