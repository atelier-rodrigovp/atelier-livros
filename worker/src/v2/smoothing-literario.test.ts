import { describe, expect, it } from "vitest";
import { hashBaselineLiterario, suavizarSinalLiterario, type CalibracaoLiteraria } from "./smoothing-literario.js";

const calibracao = (patch: Partial<CalibracaoLiteraria> = {}): CalibracaoLiteraria => {
  const valores = [0, 1, 1, 2];
  return {
    schema: "calibracao-literaria/v1", calibracao_id: "ritmo-abab-ptbr-v1", sinal: "ritmo.alternancia_artificial",
    corpus_hash: "a".repeat(64), baseline: { valores, hash: hashBaselineLiterario(valores) },
    amostra_minima: 4, limiar_maximo: 2, smoothing: { pseudo_amostras: 1 }, ...patch,
  };
};

describe("smoothing/calibração literária transversal", () => {
  it("falha fechado sem calibração e nunca cria blocker", () => {
    expect(suavizarSinalLiterario(99, "ritmo.alternancia_artificial")).toMatchObject({ estado: "bloqueado_sem_calibracao", acima: false, bloqueante: false });
  });

  it("vincula id, corpus, baseline e aplica smoothing reproduzível", () => {
    expect(suavizarSinalLiterario(5, "ritmo.alternancia_artificial", calibracao())).toMatchObject({
      estado: "calibrado", calibracao_id: "ritmo-abab-ptbr-v1", corpus_hash: "a".repeat(64), acima: true, bloqueante: false, valor_suavizado: 3,
    });
  });

  it("recusa baseline adulterado ou amostra abaixo do mínimo", () => {
    expect(suavizarSinalLiterario(5, "ritmo.alternancia_artificial", calibracao({ amostra_minima: 5 }))).toMatchObject({ estado: "bloqueado_sem_calibracao", acima: false });
    expect(suavizarSinalLiterario(5, "ritmo.alternancia_artificial", calibracao({ baseline: { valores: [0, 1, 1, 2], hash: "0".repeat(64) } }))).toMatchObject({ estado: "bloqueado_sem_calibracao", acima: false });
  });
});
