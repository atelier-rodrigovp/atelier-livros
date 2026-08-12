import { describe, expect, it } from "vitest";
import { detectarTiquesEmergentes } from "./tiques-emergentes.js";

describe("tiques emergentes — candidatos calibráveis", () => {
  it("localiza tripleto sintático com aberturas diferentes", () => {
    const hits = detectarTiquesEmergentes("O relógio marcou a hora. Uma porta cortou o silêncio. Seu telefone rompeu a quietude.", { tripletoSintatico: 0 });
    const t = hits.find((h) => h.tipo === "tripleto_sintatico")!;
    expect(t.acima).toBe(true);
    expect(t.ocorrencias[0]).toContain("relógio");
  });

  it("enumeração introduzida por dois-pontos e anáfora literal não duplicam o detector existente", () => {
    const enumeracao = detectarTiquesEmergentes("Havia três sinais: O relógio marcou a hora. Uma porta cortou o silêncio. Seu telefone rompeu a quietude.");
    expect(enumeracao.some((h) => h.tipo === "tripleto_sintatico")).toBe(false);
    const anafora = detectarTiquesEmergentes("Ela correu para fora. Ela virou na esquina. Ela parou junto ao carro.");
    expect(anafora.some((h) => h.tipo === "tripleto_sintatico")).toBe(false);
  });

  it("mede conectivo formal na abertura do parágrafo com limiar configurável", () => {
    const texto = "Contudo, ela ficou.\n\nEntretanto, ele partiu.\n\nPortanto, a sala esvaziou.";
    const baixo = detectarTiquesEmergentes(texto, { conectivoFormal: 1 }).find((h) => h.tipo === "conectivo_formal")!;
    const alto = detectarTiquesEmergentes(texto, { conectivoFormal: 5 }).find((h) => h.tipo === "conectivo_formal")!;
    expect(baixo).toMatchObject({ n: 3, acima: true });
    expect(baixo).toMatchObject({ id: "TQ-02", denominador: 3, taxa: 1 });
    expect(alto).toMatchObject({ n: 3, acima: false });
    expect(baixo.ocorrencias).toHaveLength(3);
  });

  it("não chama duas frases curtas semelhantes de paralelismo emergente", () => {
    const hits = detectarTiquesEmergentes("Ela foi. João viu.", { paralelismo: 0 });
    expect(hits.some((h) => h.tipo === "paralelismo")).toBe(false);
  });

  it("detecta paralelismo por forma, palavra-etiqueta e concentração por janela", () => {
    const texto = [
      "O quarto parecia estranho.", "Uma resposta parecia estranha.", "Seu sorriso parecia estranho.",
      "A palavra segredo ocupou a sala.", "O segredo voltou na carta.", "Um segredo fechou a conversa.",
      "Aquele segredo ficou entre todos.", "Ninguém tocou no segredo novamente.",
    ].join(" ");
    const hits = detectarTiquesEmergentes(texto, { paralelismo: 3, palavraEtiqueta: 2, concentracaoJanela: 3 });
    expect(hits.some((h) => h.tipo === "paralelismo" && h.ocorrencias.length >= 3)).toBe(true);
    expect(hits.some((h) => h.tipo === "palavra_etiqueta" && h.chave === "estranho")).toBe(true);
    expect(hits.some((h) => h.tipo === "concentracao_janela" && h.chave === "segredo")).toBe(true);
  });
});
