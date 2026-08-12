import { describe, expect, it } from "vitest";
import { carregarContrato } from "./contrato.js";
import { medirSinais, resumoSinais } from "./sinais.js";
import type { SkillContract } from "./tipos.js";

function contrato(): SkillContract {
  return structuredClone(carregarContrato("dan-brown").contrato);
}

describe("integração consultiva dos diagnósticos de estilo", () => {
  it("publica ritmo e contribuição sem cota nem gate automático", () => {
    const texto = [
      "Fugiu.",
      "Ela atravessou o corredor escuro sem olhar para a porta atrás de si.",
      "Fugiu.",
      "Ela atravessou o corredor escuro sem olhar para a porta atrás de si.",
      "Fugiu.",
      "Ela atravessou o corredor escuro sem olhar para a porta atrás de si.",
      "A situação apresentava aspectos diversos e elementos variados, todos igualmente presentes naquele contexto amplo e indeterminado.",
    ].join(" ");
    const sinais = medirSinais(texto, contrato());
    const cv = sinais.find((s) => s.sinal === "ritmo.variacao_cv")!;
    const alternancia = sinais.find((s) => s.sinal === "ritmo.alternancia_artificial")!;
    const delecao = sinais.find((s) => s.sinal === "contribuicao.candidatos_delecao")!;
    expect(cv.valor).toBeGreaterThan(0.5);
    expect(alternancia).toMatchObject({ valor: 1, cota: undefined, fora_da_cota: false });
    expect(delecao.fora_da_cota).toBe(false);
    expect(resumoSinais([alternancia])).toContain("Fugiu");
  });

  it("tique só fica fora com calibração hash-bound, não apenas com cota da skill", () => {
    const texto = "Contudo, ela ficou.\n\nEntretanto, ele partiu.\n\nPortanto, a sala esvaziou.";
    const sem = medirSinais(texto, contrato()).find((s) => s.sinal.includes(".conectivo_formal."))!;
    expect(sem).toMatchObject({ valor: 3, cota: undefined, fora_da_cota: false, calibracao: { estado: "bloqueado_sem_calibracao", bloqueante: false } });

    const com = contrato();
    com.regras.push({
      id: "tique-emergente-conectivo-formal",
      descricao: "limiar calibrado para esta skill",
      tipo: "cota",
      cota: { max: 1 },
    });
    const medido = medirSinais(texto, com).find((s) => s.sinal.includes(".conectivo_formal."))!;
    expect(medido).toMatchObject({ valor: 3, fora_da_cota: false });
    expect(medido.exemplos).toHaveLength(3);
  });

  it("compatibilidade do corpus v1 não exige rótulos retroativos", () => {
    const sinais = medirSinais("Contudo, ela ficou.", contrato(), { compatibilidadeCorpusV1: true });
    expect(sinais.some((s) => s.sinal.startsWith("ritmo.") || s.sinal.startsWith("tique_emergente.") || s.sinal.startsWith("contribuicao."))).toBe(false);
  });
});
