import { describe, expect, it } from "vitest";
import {
  ID_POR_SUBTIPO_INCONSISTENCIA,
  SUBTIPO_POR_ID_INCONSISTENCIA,
  TAXONOMIA_INCONSISTENCIAS,
  blockerComprovado,
  familiaDoSubtipo,
  mesclarOcorrencias,
  normalizarOcorrencia,
  relatarInconsistencias,
  type OcorrenciaInconsistencia,
} from "./inconsistencias.js";

const evidencia = (capitulo: number, offsetInicio: number) => ({
  capitulo,
  trecho: `Trecho localizável do capítulo ${capitulo}`,
  offsetInicio,
  offsetFim: offsetInicio + 32,
  artefato: `capitulo-${capitulo}.md`,
});
function ocorrencia(over: Partial<OcorrenciaInconsistencia> = {}): OcorrenciaInconsistencia {
  return {
    id: "I-1",
    familia: "identidade_quantidade",
    subtipo: "quantidade",
    severidade: "blocker",
    fatoAnterior: "Havia duas chaves.",
    evidenciaAnterior: evidencia(2, 40),
    contradicao: "Havia três chaves, sem aquisição.",
    evidenciaPosterior: evidencia(5, 80),
    capitulos: [2, 5],
    offsets: [[40, 72], [80, 112]],
    explicacao: "A quantidade mudou sem evento causal.",
    confianca: 0.97,
    detector: "continuidade-deterministica",
    versaoDetector: "1.0.0",
    disposicao: "contradicao_confirmada",
    ...over,
  };
}

describe("taxonomia fechada de inconsistências", () => {
  it("contém exatamente os 19 subtipos nas cinco famílias", () => {
    expect(Object.values(TAXONOMIA_INCONSISTENCIAS).flat()).toHaveLength(19);
    expect(familiaDoSubtipo("tempo_absoluto")).toBe("cronologia_causalidade");
    expect(familiaDoSubtipo("habilidade_esquecida")).toBe("memoria_capacidade");
    expect(familiaDoSubtipo("mudanca_de_estilo")).toBe("narrativa_estilo");
    expect(Object.keys(SUBTIPO_POR_ID_INCONSISTENCIA)).toEqual(Array.from({ length: 19 }, (_, i) => `INC-${String(i + 1).padStart(2, "0")}`));
    expect(ID_POR_SUBTIPO_INCONSISTENCIA.quantidade).toMatch(/^INC-\d{2}$/);
  });

  it("blocker requer duas evidências localizáveis", () => {
    expect(blockerComprovado(ocorrencia())).toBe(true);
    expect(blockerComprovado(ocorrencia({ evidenciaAnterior: null }))).toBe(false);
    expect(blockerComprovado(ocorrencia({ evidenciaPosterior: { ...evidencia(5, 80), trecho: "curto" } }))).toBe(false);
    const mesma = evidencia(2, 40);
    expect(blockerComprovado(ocorrencia({ evidenciaAnterior: mesma, evidenciaPosterior: { ...mesma } }))).toBe(false);
  });

  it("severidade blocker sem as duas provas é rebaixada e marcada insuficiente", () => {
    const n = normalizarOcorrencia(ocorrencia({ evidenciaPosterior: null }));
    expect(n.severidade).toBe("maior");
    expect(n.disposicao).toBe("evidencia_insuficiente");
  });

  it("evolução legítima nunca é tratada como contradição/blocker", () => {
    const n = normalizarOcorrencia(ocorrencia({ disposicao: "evolucao_legitima" }));
    expect(n.severidade).toBe("sinal");
    expect(blockerComprovado(n)).toBe(false);
  });

  it("modo incremental seleciona achados que tocam o capítulo e deduplica reruns", () => {
    const repetida = { ...ocorrencia(), id: "I-rerun" };
    const fora = ocorrencia({
      id: "I-2", subtipo: "aparencia", capitulos: [8, 9],
      evidenciaAnterior: evidencia(8, 10), evidenciaPosterior: evidencia(9, 20), offsets: [[10, 42], [20, 52]],
    });
    const unidas = mesclarOcorrencias([ocorrencia()], [repetida, fora]);
    expect(unidas).toHaveLength(2);
    const relatorio = relatarInconsistencias({
      ocorrencias: unidas, palavrasAvaliadas: 500, escopo: "incremental", capituloIncremental: 5,
    });
    expect(relatorio.ocorrencias.map((o) => o.subtipo)).toEqual(["quantidade"]);
    expect(relatorio.blockers).toHaveLength(1);
  });

  it("modo book-wide inclui todo o livro e densidade é normalizada por mil palavras", () => {
    const evolucao = ocorrencia({
      id: "I-2", subtipo: "aparencia", disposicao: "evolucao_legitima", severidade: "maior",
      capitulos: [6, 7], evidenciaAnterior: evidencia(6, 10), evidenciaPosterior: evidencia(7, 20), offsets: [[10, 42], [20, 52]],
    });
    const relatorio = relatarInconsistencias({
      ocorrencias: [ocorrencia(), evolucao], palavrasAvaliadas: 2_000, escopo: "livro_inteiro",
    });
    expect(relatorio.ocorrencias).toHaveLength(2);
    expect(relatorio.densidadePorMilPalavras).toBe(0.5);
    expect(relatorio.blockers).toHaveLength(1);
  });

  it("família incompatível com subtipo falha explicitamente", () => {
    expect(() => normalizarOcorrencia(ocorrencia({ familia: "mundo" }))).toThrow(/não pertence/);
  });
});
