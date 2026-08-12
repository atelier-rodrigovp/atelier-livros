import { describe, expect, it } from "vitest";
import { diagnosticarVarianciaRitmo, estatisticasRitmo, extrairFrasesRitmo } from "./ritmo-prosa.js";

describe("variância de ritmo — sinal consultivo", () => {
  it("calcula média, mediana, desvio, CV e IQR deterministicamente", () => {
    expect(estatisticasRitmo([2, 4, 6, 8])).toEqual({ n: 4, media: 5, mediana: 5, desvioPadrao: 2.24, coeficienteVariacao: 0.45, iqr: 3 });
  });

  it("preserva abreviação e decimal, ignora heading e separa diálogo de narração", () => {
    const fs = extrairFrasesRitmo("## Capítulo 2\n\nO Dr. Lima chegou às 3.5 horas. Parou.\n\n— Chegou? Sim.");
    expect(fs.map((f) => f.texto)).toEqual(["O Dr. Lima chegou às 3.5 horas.", "Parou.", "— Chegou?", "Sim."]);
    expect(fs.map((f) => f.dialogo)).toEqual([false, false, true, true]);
  });

  it("não classifica narração posterior ao inciso de fala como diálogo", () => {
    const fs = extrairFrasesRitmo("— Vá agora — disse Lia. A porta fechou atrás dela.");
    expect(fs.map((f) => f.dialogo)).toEqual([true, false]);
  });

  it("localiza sequência uniforme sem transformar minimalismo ou diálogo em gate", () => {
    const d = diagnosticarVarianciaRitmo("Ela veio. Ele saiu. A luz caiu. O sino tocou.\n\n— Vai?\n\n— Vou.");
    expect(d.sequenciasUniformes[0]).toMatchObject({ inicio: 1, extensao: 4, comprimentos: [2, 2, 3, 3] });
    expect(d.dialogo.n).toBe(2);
    expect(d).not.toHaveProperty("reprovado");
    expect(d).not.toHaveProperty("fora_da_cota");
  });

  it("não recompensa CV fabricado por alternância curto/longo", () => {
    const curto = "Fugiu.";
    const longo = "Ela atravessou o corredor escuro sem olhar para a porta atrás de si.";
    const d = diagnosticarVarianciaRitmo([curto, longo, curto, longo, curto, longo].join(" "));
    expect(d.geral.coeficienteVariacao).toBeGreaterThan(0.5);
    expect(d.alternanciasArtificiais).toHaveLength(1);
  });

  it("texto curto e pontuação não convencional permanecem mensuráveis", () => {
    const curto = diagnosticarVarianciaRitmo("Silêncio—depois passos");
    expect(curto.geral.n).toBe(1);
    expect(curto.janelas).toEqual([]);
    expect(curto.sequenciasUniformes).toEqual([]);
  });
});
