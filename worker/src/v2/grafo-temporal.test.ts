import { describe, expect, it } from "vitest";
import {
  ATRIBUTOS_TEMPORAIS,
  consultarEstadoNoCapitulo,
  criarGrafoTemporal,
  invalidarDerivadosDaReescrita,
  registrarEstadoTemporal,
  type NovoEstadoTemporal,
} from "./grafo-temporal.js";

function estado(capitulo: number, valor: string, over: Partial<NovoEstadoTemporal> = {}): NovoEstadoTemporal {
  const trecho = `No capítulo ${capitulo}, Lia estava em ${valor}.`;
  return {
    entidade: "Lia",
    atributo: "localizacao",
    valor,
    validoDesde: capitulo,
    eventoInicial: `Lia chega a ${valor}`,
    evidencia: { capitulo, trecho, offsetInicio: 12, offsetFim: 12 + trecho.length, textHash: `h${capitulo}` },
    confianca: "alta",
    origem: { tipo: "prosa", capitulo, textHash: `h${capitulo}` },
    ...over,
  };
}

describe("grafo temporal narrativo", () => {
  it("cobre os dez atributos exigidos", () => {
    expect(ATRIBUTOS_TEMPORAIS).toEqual([
      "localizacao", "condicao_fisica", "posse", "idade", "relacao", "conhecimento",
      "habilidade", "aparencia", "quantidade", "nomenclatura",
    ]);
  });

  it("mudança legítima encerra o estado anterior e preserva o histórico", () => {
    const grafo = criarGrafoTemporal();
    const primeiro = registrarEstadoTemporal(grafo, estado(1, "Recife"));
    const segundo = registrarEstadoTemporal(grafo, estado(4, "Lisboa"), {
      evolucaoLegitima: true,
      eventoFinalAnterior: "Lia embarca para Lisboa",
    });

    expect(segundo.tipo).toBe("evolucao");
    expect(primeiro.estado).toMatchObject({ estado: "historico", validoAte: 3, eventoFinal: "Lia embarca para Lisboa" });
    expect(consultarEstadoNoCapitulo(grafo, "lia", "localizacao", 2)?.valor).toBe("Recife");
    expect(consultarEstadoNoCapitulo(grafo, "LIA", "localizacao", 4)?.valor).toBe("Lisboa");
  });

  it("recusa evolucao no mesmo capitulo ou insercao retroativa", () => {
    const grafo = criarGrafoTemporal();
    registrarEstadoTemporal(grafo, estado(2, "Recife"));
    expect(() => registrarEstadoTemporal(grafo, estado(2, "Lisboa"), { evolucaoLegitima: true })).toThrow(/ordem estritamente crescente/);
    expect(() => registrarEstadoTemporal(grafo, estado(1, "Olinda"))).toThrow(/ordem estritamente crescente/);
    expect(grafo.estados).toHaveLength(1);
    expect(grafo.estados[0].validoAte).toBeNull();
  });

  it("contradição não sobrescreve o estado atual", () => {
    const grafo = criarGrafoTemporal();
    const vigente = registrarEstadoTemporal(grafo, estado(1, "Recife")).estado;
    const conflito = registrarEstadoTemporal(grafo, estado(3, "Lisboa"));

    expect(conflito.tipo).toBe("contradicao");
    expect(conflito.estado.contradiz).toEqual([vigente.id]);
    expect(consultarEstadoNoCapitulo(grafo, "Lia", "localizacao", 3)?.valor).toBe("Recife");
    expect(vigente.estado).toBe("atual");
  });

  it("consulta no capítulo é determinística mesmo com inserção fora de ordem", () => {
    const grafo = criarGrafoTemporal([
      { id: "b", entidade: "Lia", atributo: "posse", valor: "chave", validoDesde: 2 },
      { id: "a", entidade: "Lia", atributo: "posse", valor: "mapa", validoDesde: 2 },
    ]);
    expect(consultarEstadoNoCapitulo(grafo, "Lia", "posse", 2)?.id).toBe("a");
  });

  it("reescrita invalida a origem e derivados transitivos, sem atingir fatos independentes", () => {
    const grafo = criarGrafoTemporal();
    const base = registrarEstadoTemporal(grafo, estado(2, "Recife", { id: "base" })).estado;
    const derivado = registrarEstadoTemporal(grafo, estado(5, "Recife", {
      id: "derivado", atributo: "conhecimento", valor: "onde Lia mora", derivadoDe: [base.id],
    })).estado;
    registrarEstadoTemporal(grafo, estado(6, "anel", { id: "independente", atributo: "posse" }));

    expect(invalidarDerivadosDaReescrita(grafo, 2, { textHashAnterior: "h2" })).toEqual(["base", "derivado"]);
    expect(base.estado).toBe("invalidado");
    expect(derivado.invalidadoPor?.capituloReescrito).toBe(2);
    expect(grafo.estados.find((e) => e.id === "independente")?.estado).toBe("atual");
  });

  it("legado mínimo continua consultável com defaults explícitos", () => {
    const grafo = criarGrafoTemporal([{ entidade: "Lia", atributo: "idade", valor: 31, capitulo: 1 }]);
    const atual = consultarEstadoNoCapitulo(grafo, "Lia", "idade", 10)!;
    expect(atual.valor).toBe(31);
    expect(atual.origem.tipo).toBe("legado");
    expect(atual.evidencia.trecho).toContain("[legado]");
  });
});
