// Fatia E — as cotas que estavam inertes. Prova o COMPORTAMENTO novo, não só o valor:
// a isenção do piso do hoover (fio-M) e a disposição fechada do romantasy.
import { describe, expect, it } from "vitest";
import { carregarContrato } from "./contrato.js";
import { conferirParecer } from "./revisor.js";
import { fracaoItalico, medirSinais, ocorrenciasMuletaGenerica, resumoSinais } from "./sinais.js";
import type { Parecer } from "./tipos.js";

const eixo = { nota: 4, evidencia: "e" };
function parecer(over: Partial<Parecer> = {}): Parecer {
  return {
    schema: "parecer/v1",
    dramatic_progression: eixo,
    skill_adherence: eixo,
    clarity: eixo,
    emotional_effect: eixo,
    continuity: eixo,
    hook_effectiveness: eixo,
    verdict: "aprovado_com_excecao",
    // Evidência REALISTA: o piso de localização (fatia J) rejeita trecho de um caractere.
    evidencias: [{ local: "L:1", trecho: "a maré subiu antes da hora prevista", observacao: "gancho concreto e localizado" }],
    sinais: [],
    correcoes: [],
    ...over,
  };
}

describe("cotas preenchidas nos contratos", () => {
  it("dan-brown: a cota de metáfora vem do TETO HUMANO medido, não da frase de ofício", () => {
    const c = carregarContrato("dan-brown").contrato;
    // 2026-08-05: era 6, derivado de "≈1 por página × ~6 páginas". Esse 6 reprovava
    // 12 das 127 janelas humanas de 2.500 palavras — 7 delas do PRÓPRIO Dan Brown.
    // O teto agora é o máximo humano medido (Brown 11, Hoover 12, McFadden 5), com
    // 0 das 127 janelas acima. Mesma regra dos moldes: o teto vem de prosa humana
    // publicada, nunca do acervo da engine (docs/engine-v2/09-teto-humano.md).
    expect(c.politica_metafora.cota_por_capitulo).toBe(12);
    // A procedência vive no JSON do contrato, como `justificativa_sem_cota` do
    // hoover — campo de registro, fora do tipo (convenção já existente aqui).
    expect(JSON.stringify(c.politica_metafora)).toMatch(/0 das 127 janelas humanas/);
    // O contrato registra "3 capítulos com 0% de diálogo aprovados" como defeito.
    expect(c.politica_dialogo.piso_percentual).toBe(5);
  });

  it("hoover: metáfora COM cota medida (N3); diálogo sem piso, agora com a CAUSA medida", () => {
    const c = carregarContrato("hoover-mcfadden").contrato;
    // 2026-08-06 (N3): a cota sai da ausência. Teto humano dos DOIS autores de
    // referência desta skill sob a extração que preserva parágrafo: Hoover 13,
    // McFadden 8 → 13. O próprio contrato já a havia pré-autorizada em 2026-08-05.
    expect(c.politica_metafora.cota_por_capitulo).toBe(13);
    expect(JSON.stringify(c.politica_metafora)).toMatch(/Hoover 13, McFadden 8/);
    // Efeito é SINAL: não existe gate determinístico de metáfora.
    expect(JSON.stringify(c.politica_metafora)).toMatch(/SINAL/);

    // O piso de diálogo continua ausente — mas não mais por medição impossível.
    // A extração nova mede diálogo (mediana humana 28,1%) e o resultado não
    // sustenta piso: o detector é cego ao diálogo em forma de mensagem, que é
    // ~1/6 do diálogo dos dois autores de referência.
    expect(c.politica_dialogo.piso_percentual).toBeUndefined();
    expect(JSON.stringify(c.politica_dialogo)).toContain("CR4");
    expect(JSON.stringify(c.politica_dialogo)).toMatch(/SEM PISO MENSURAVEL/);
    expect(JSON.stringify(c.politica_dialogo)).toMatch(/Hoover 1\.424 \/ 283/);
  });

  it("romantasy: piso de diálogo existe; metáfora sem cota por decisão declarada", () => {
    const c = carregarContrato("romantasy").contrato;
    expect(c.politica_dialogo.piso_percentual).toBe(10);
    expect(c.politica_metafora.cota_por_capitulo).toBeUndefined();
    // A ressalva de proveniência: não há romantasy no corpus humano.
    expect(JSON.stringify(c.politica_metafora)).toMatch(/não há romantasy no corpus/);
    // N3 (2026-08-06): remedido com a extração nova e NÃO adotado — teto de outro
    // gênero não é medição deste gênero. É a diferença para o hoover, que tem os
    // dois autores de referência no corpus e por isso ganhou cota.
    expect(JSON.stringify(c.politica_metafora)).toMatch(/SEM TETO MENSURAVEL PARA ESTA SKILL/);
    expect(JSON.stringify(c.politica_metafora)).toMatch(/Brown 12, Hoover 13, McFadden 8/);
  });

  it("o número do piso de densidade tem UMA fonte: faixa_palavras", () => {
    for (const id of ["hoover-mcfadden", "romantasy"]) {
      const c = carregarContrato(id).contrato;
      const regra = c.regras.find((r) => r.id === "piso-densidade")!;
      // A regra guarda a SEMÂNTICA; o número saiu dela.
      expect(regra.cota).toBeUndefined();
      expect(c.faixa_palavras.min).toBe(2000);
    }
  });
});

describe("hoover: o fio-M é isento do piso", () => {
  const contrato = carregarContrato("hoover-mcfadden").contrato;
  const curto = (italico: boolean) => {
    const p = Array.from({ length: 6 }, (_, i) => `Parágrafo ${i} com um punhado de palavras apenas aqui.`);
    return `## Capítulo 4\n\n${p.map((x) => (italico ? `*${x}*` : x)).join("\n\n")}`;
  };

  it("capítulo curto da NARRADORA fica fora do piso", () => {
    const s = medirSinais(curto(false), contrato).find((x) => x.sinal === "palavras")!;
    expect(s.cota?.min).toBe(2000);
    expect(s.fora_da_cota).toBe(true);
    expect(s.isencao_aplicada).toBeUndefined();
  });

  it("capítulo curto em ITÁLICO (fio-M de memória) NÃO fica fora do piso", () => {
    const s = medirSinais(curto(true), contrato).find((x) => x.sinal === "palavras")!;
    expect(s.cota?.min).toBeUndefined();
    expect(s.fora_da_cota).toBe(false);
    expect(s.isencao_aplicada).toContain("fio-M");
  });

  it("a isenção é comunicada ao revisor no resumo dos sinais", () => {
    const resumo = resumoSinais(medirSinais(curto(true), contrato));
    expect(resumo).toContain("ISENÇÃO DO PISO APLICADA");
  });

  it("a isenção NÃO vaza para as outras skills", () => {
    for (const id of ["dan-brown", "romantasy"]) {
      const c = carregarContrato(id).contrato;
      expect(c.faixa_palavras.isencao_piso).toBeUndefined();
      const s = medirSinais(curto(true), c).find((x) => x.sinal === "palavras")!;
      expect(s.isencao_aplicada).toBeUndefined();
    }
  });

  it("fracaoItalico mede o capítulo, não o pensamento em itálico solto", () => {
    expect(fracaoItalico(curto(true))).toBeGreaterThan(0.5);
    expect(fracaoItalico("Ele parou. *Não podia ser.* Seguiu em frente.")).toBe(0);
  });
});

describe("romantasy: abaixo do piso é reprovação, não 'ou justificado'", () => {
  const contrato = carregarContrato("romantasy").contrato;
  // Prosa curta e mansa: o único sinal fora da cota tem de ser `palavras`, senão
  // o veredito cairia por outro motivo e o teste provaria a coisa errada.
  const curto = [
    "## Capítulo 2",
    "",
    "Ela abriu a porta do salão e contou as cadeiras vazias antes de sentar na primeira delas.",
    "O chá esfriava na xícara enquanto o relógio da parede marcava as horas com um estalo seco.",
    "Ele chegou tarde, tirou o casaco molhado e pendurou no encosto sem dizer nada para ela.",
  ].join("\n\n");

  /** Dispõe todo sinal fora da cota, para isolar o efeito da disposição fechada. */
  const disporTudo = (disposicaoPalavras: "excecao_valida" | "falso_positivo") => {
    const sinais = medirSinais(curto, contrato);
    return {
      sinais,
      p: parecer({
        sinais: sinais
          .filter((s) => s.fora_da_cota)
          .map((s) => ({
            sinal: s.sinal,
            valor: s.valor,
            disposicao: s.sinal === "palavras" ? disposicaoPalavras : ("falso_positivo" as const),
            evidencia: "cena curta proposital",
          })),
      }),
    };
  };

  it("o sinal `palavras` carrega disposição fechada", () => {
    const s = medirSinais(curto, contrato).find((x) => x.sinal === "palavras")!;
    expect(s.fora_da_cota).toBe(true);
    expect(s.sem_excecao).toBe(true);
  });

  it('"excecao_valida" é REBAIXADA a violação e o capítulo reprova', () => {
    const { sinais, p } = disporTudo("excecao_valida");
    const c = conferirParecer(p, sinais);
    expect(c.verdictEfetivo).toBe("reprovado");
    expect(c.rebaixados).toContain("palavras");
    expect(c.problemas.join(" ")).toContain("não admite exceção");
  });

  it("no hoover, a MESMA exceção continua válida (a régua não é global — lição CR4)", () => {
    const hoover = carregarContrato("hoover-mcfadden").contrato;
    const sinais = medirSinais(curto, hoover);
    const p = parecer({
      sinais: sinais
        .filter((s) => s.fora_da_cota)
        .map((s) => ({
          sinal: s.sinal,
          valor: s.valor,
          disposicao: s.sinal === "palavras" ? ("excecao_valida" as const) : ("falso_positivo" as const),
          evidencia: "cena curta proposital",
        })),
    });
    const c = conferirParecer(p, sinais);
    expect(c.rebaixados).toEqual([]);
    expect(c.verdictEfetivo).toBe("aprovado_com_excecao");
  });

  it("a disposição fechada é comunicada ao revisor", () => {
    expect(resumoSinais(medirSinais(curto, contrato))).toContain("DISPOSIÇÃO FECHADA");
  });
});

describe("detector da muleta genérica (pronto; emissão retida)", () => {
  it("encontra 'coisa'/'coisas'/'algo' com contexto citável", () => {
    const oc = ocorrenciasMuletaGenerica("Ela viu uma coisa estranha. Depois, algo pior. Duas coisas, na verdade.");
    expect(oc).toHaveLength(3);
    expect(oc[0]).toContain("coisa");
    expect(oc[1]).toContain("algo");
  });

  it("NÃO casa dentro de palavra maior", () => {
    expect(ocorrenciasMuletaGenerica("coisada algoritmo")).toEqual([]);
  });

  it("nenhum contrato emite o sinal enquanto o corpus não tiver rótulos", () => {
    for (const id of ["dan-brown", "hoover-mcfadden", "romantasy"]) {
      const s = medirSinais("Uma coisa. Algo mais.", carregarContrato(id).contrato);
      expect(s.find((x) => x.sinal === "muleta_coisa")).toBeUndefined();
    }
  });
});

// ---------------------------------------------------------------------------
// N3 — ACEITE: `medirSinais` emite metafora_elaborada e dialogo_pct, e a cota
// vem do contrato quando ele a declara. Antes, hoover e romantasy tinham
// `cota_por_capitulo: null` — o sinal saía sem cota e nada media.
// ---------------------------------------------------------------------------
describe("N3 — metáfora e diálogo medidos por skill", () => {
  // 14 gatilhos de metáfora elaborada, acima da cota humana de 13.
  const cheioDeMetafora = Array.from({ length: 14 }, (_, i) =>
    `Ela olhou para a porta ${i} como se o corredor pudesse responder alguma coisa naquela hora da tarde.`
  ).join("\n\n");

  it("hoover: metafora_elaborada sai COM cota e marca fora da cota acima de 13", () => {
    const c = carregarContrato("hoover-mcfadden").contrato;
    const s = medirSinais(cheioDeMetafora, c).find((x) => x.sinal === "metafora_elaborada")!;
    expect(s.cota).toEqual({ max: 13 });
    expect(Number(s.valor)).toBe(14);
    expect(s.fora_da_cota).toBe(true);
  });

  it("hoover: 13 metáforas (NO teto humano) passam — a cota não reprova prosa dentro do humano", () => {
    const c = carregarContrato("hoover-mcfadden").contrato;
    const noTeto = cheioDeMetafora.split("\n\n").slice(0, 13).join("\n\n");
    const s = medirSinais(noTeto, c).find((x) => x.sinal === "metafora_elaborada")!;
    expect(Number(s.valor)).toBe(13);
    expect(s.fora_da_cota).toBe(false);
  });

  it("hoover: dialogo_pct é emitido SEM cota (sem piso mensurável) — nunca fora da cota", () => {
    const c = carregarContrato("hoover-mcfadden").contrato;
    const semDialogo = "Ela ficou parada no corredor e contou os passos até a porta.";
    const s = medirSinais(semDialogo, c).find((x) => x.sinal === "dialogo_pct")!;
    expect(s.cota).toBeUndefined();
    expect(s.fora_da_cota).toBe(false);
  });

  it("romantasy: metáfora segue SEM cota (não há romantasy no corpus) e o piso de diálogo vale", () => {
    const c = carregarContrato("romantasy").contrato;
    const sinais = medirSinais(cheioDeMetafora, c);
    expect(sinais.find((x) => x.sinal === "metafora_elaborada")!.cota).toBeUndefined();
    expect(sinais.find((x) => x.sinal === "dialogo_pct")!.cota).toEqual({ min: 10 });
  });

  it("CR4 intacta: a cota de metáfora do hoover é DELE, não a do dan-brown", () => {
    expect(carregarContrato("hoover-mcfadden").contrato.politica_metafora.cota_por_capitulo).toBe(13);
    expect(carregarContrato("dan-brown").contrato.politica_metafora.cota_por_capitulo).toBe(12);
  });
});
