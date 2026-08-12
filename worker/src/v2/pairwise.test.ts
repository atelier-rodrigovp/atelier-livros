import { describe, expect, it } from "vitest";
import { hashText } from "../quality-state.js";
import { executarPairwise, type AlternativaPairwise, type SaidaJulgadorPairwise } from "./pairwise.js";

function alternativa(id: "A" | "B"): AlternativaPairwise {
  const texto = id === "A" ? "A porta abriu." : "A porta cedeu sob o ombro de Lia.";
  return {
    id,
    texto,
    equivalencia: { tipo: "versoes_mesma_passagem", referencia: "cap-2:L8" },
    hashes: { texto: hashText(texto), ficha_ou_passagem: "f".repeat(64) },
  };
}

function saida(
  primeira: [number, number],
  segunda: [number, number],
  justificativa = "a versao mais concreta sustenta acao e clareza"
): SaidaJulgadorPairwise {
  return {
    notas: {
      primeira: {
        clareza: { nota: primeira[0], evidencia: "verbo e agente localizados" },
        efeito: { nota: primeira[1], evidencia: "consequencia fisica localizada" },
      },
      segunda: {
        clareza: { nota: segunda[0], evidencia: "verbo e agente localizados" },
        efeito: { nota: segunda[1], evidencia: "consequencia fisica localizada" },
      },
    },
    justificativa,
    custo: { unidades: 120, duracao_ms: 25 },
  };
}

function base(julgar: Parameters<typeof executarPairwise>[0]["julgar"]) {
  return {
    alternativa_a: alternativa("A"),
    alternativa_b: alternativa("B"),
    eixos: ["clareza", "efeito"],
    pisos: { clareza: 7, efeito: 7 },
    limite_bias_posicao: 1,
    julgar,
  };
}

describe("pairwise A/B + B/A", () => {
  it("executa as duas ordens, normaliza os rotulos e escolhe apenas quem cumpre pisos", async () => {
    const ordens: string[] = [];
    const resultado = await executarPairwise(base(({ ordem }) => {
      ordens.push(ordem);
      return ordem === "A/B" ? saida([6, 5], [8, 9]) : saida([8, 9], [6, 5]);
    }));
    expect(ordens).toEqual(["A/B", "B/A"]);
    expect(resultado.schema).toBe("pairwise/v1");
    expect(resultado.execucoes).toHaveLength(2);
    expect(resultado.resultado).toMatchObject({ estado: "vencedor", vencedor: "B" });
    expect(resultado.resultado.evidencias).toHaveLength(4);
    expect(resultado.custo).toEqual({ unidades: 240, duracao_ms: 50, execucoes: 2 });
    expect(resultado.estabilidade).toMatchObject({ media: 0, preferencia_invertida: false });
  });

  it("torna inconclusiva a inversao causada pela ordem", async () => {
    const resultado = await executarPairwise(base(() => saida([9, 9], [7, 7])));
    expect(resultado.execucoes[0].vencedor).toBe("A");
    expect(resultado.execucoes[1].vencedor).toBe("B");
    expect(resultado.resultado).toMatchObject({ estado: "inconclusivo" });
    expect(resultado.estabilidade.preferencia_invertida).toBe(true);
  });

  it("nao proclama vencedor relativo abaixo do piso absoluto", async () => {
    const resultado = await executarPairwise(base(({ ordem }) =>
      ordem === "A/B" ? saida([4, 4], [6, 6]) : saida([6, 6], [4, 4])
    ));
    expect(resultado.resultado).toMatchObject({ estado: "inconclusivo" });
    if (resultado.resultado.estado === "inconclusivo") expect(resultado.resultado.motivo).toMatch(/pisos absolutos/);
  });

  it("mede bias de posicao e falha fechado quando ele excede o limite", async () => {
    const resultado = await executarPairwise({
      ...base(({ ordem }) => ordem === "A/B" ? saida([7, 7], [9, 9]) : saida([10, 10], [5, 5])),
      limite_bias_posicao: 0.5,
    });
    expect(resultado.resultado).toMatchObject({ estado: "inconclusivo" });
    expect(resultado.bias_posicao.excedido).toBe(true);
    expect(resultado.bias_posicao.maximo).toBeGreaterThan(0.5);
  });

  it("rejeita alternativas nao equivalentes antes de chamar o julgador", async () => {
    let chamadas = 0;
    const entrada = base(() => { chamadas++; return saida([8, 8], [7, 7]); });
    entrada.alternativa_b.equivalencia.referencia = "cap-9:L1";
    await expect(executarPairwise(entrada)).rejects.toThrow(/mesma ficha, passagem ou operacao/i);
    expect(chamadas).toBe(0);
  });

  it("rejeita alternativa adulterada depois do hash", async () => {
    const entrada = base(() => saida([8, 8], [7, 7]));
    entrada.alternativa_a.texto += " Mudanca posterior.";
    await expect(executarPairwise(entrada)).rejects.toThrow(/diverge do hash/i);
  });

  it("exige evidencia em cada eixo e justificativa em cada ordem", async () => {
    await expect(executarPairwise(base(() => {
      const r = saida([8, 8], [7, 7]);
      r.notas.primeira.clareza.evidencia = "";
      return r;
    }))).rejects.toThrow(/evidencia/i);

    await expect(executarPairwise(base(() => saida([8, 8], [7, 7], "")))).rejects.toThrow(/justificativa/i);
  });
});
