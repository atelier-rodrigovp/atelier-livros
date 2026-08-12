import { describe, expect, it } from "vitest";
import { analisarContribuicaoParagrafos, resumoContribuicaoParaEditor } from "./contribuicao-prosa.js";

describe("contribuição/deleção — evidência, não corte", () => {
  it("classifica as doze contribuições e mantém evidência localizável", () => {
    const texto = [
      "Às 14 horas, ela soube que havia 3 nomes na lista.",
      "Abriu a porta e correu.",
      "Porque o prazo terminava agora, sentiu medo.",
      "Ela costumava guardar pistas sem saber que mais tarde compreenderia a verdade.",
      "O corredor estava frio, com cheiro de fumaça.",
      "— Eu volto.",
      "Depois, na manhã seguinte, entrou no quarto.",
    ].join("\n\n");
    const d = analisarContribuicaoParagrafos(texto);
    const presentes = new Set(d.paragrafos.flatMap((p) => p.contribuicoes));
    expect([...presentes].sort()).toEqual([
      "acao", "atmosfera", "caracterizacao", "causalidade", "emocao", "fato", "payoff", "preparacao", "pressao", "ritmo", "transicao", "voz",
    ]);
    expect(d.paragrafos[0].trecho).toContain("14 horas");
    expect(d.schema).toBe("contribuicao-delecao/v1");
    expect(new Set(d.paragrafos.flatMap((p) => p.classes.map((c) => c.id))).size).toBe(12);
  });

  it("ausência de fato não equivale a vazio; atmosfera legítima não vira candidata", () => {
    const [atmosfera, emocao] = analisarContribuicaoParagrafos(
      "O corredor cheirava a fumaça e a luz recortava a poeira no ar parado.\n\nA culpa crescia no peito, embora ela não dissesse nada a ninguém."
    ).paragrafos;
    expect(atmosfera.contribuicoes).toContain("atmosfera");
    expect(emocao.contribuicoes).toContain("emocao");
    expect(atmosfera.candidatoADelecao).toBe(false);
    expect(emocao.candidatoADelecao).toBe(false);
  });

  it("candidato sem contribuição é consultivo e não usa teto universal de um terço", () => {
    const generico = "A situação apresentava aspectos diversos e elementos variados, todos igualmente presentes naquele contexto amplo e indeterminado.";
    const d = analisarContribuicaoParagrafos([generico, generico, generico, generico].join("\n\n"));
    expect(d.candidatos).toHaveLength(4);
    expect(d.candidatos[0]).toMatchObject({ efeito_remocao: "baixo_aparente", risco_remocao: "medio", operacao_sugerida: { operacao_id: "OP-06" } });
    expect(resumoContribuicaoParaEditor(d)).toMatch(/inspeção humana; candidato não é autorização de corte/);
  });

  it("protege prosa concreta sem palavras do dicionário contra falso positivo", () => {
    const [p] = analisarContribuicaoParagrafos("Lia contou sete azulejos rachados até a plataforma, apertando o bilhete molhado dentro do bolso.").paragrafos;
    expect(p.candidatoADelecao).toBe(false);
    expect(p.risco_remocao).toBe("alto");
  });

  it("batida breve e diálogo rápido têm contribuição própria", () => {
    const d = analisarContribuicaoParagrafos("Tarde demais.\n\n— Não.\n\n— Agora!");
    expect(d.paragrafos.every((p) => !p.candidatoADelecao)).toBe(true);
    expect(d.paragrafos[0].contribuicoes).toContain("ritmo");
    expect(d.paragrafos[1].contribuicoes).toContain("voz");
  });
});
