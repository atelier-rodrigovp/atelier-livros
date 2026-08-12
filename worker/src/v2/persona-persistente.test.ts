import { describe, expect, it } from "vitest";
import {
  aprovarCamadaPersona, detectarAutocopia, instrucoesDaPersona, resolverPersona,
  selecionarCamadasPersona, validarCamadaPersona, type CamadaPersona,
} from "./persona-persistente.js";

const EM = "2026-08-11T12:00:00.000Z";
function camada(over: Partial<CamadaPersona>): CamadaPersona {
  const c: CamadaPersona = {
    id: "autor-1", escopo: "autor", chave: "a1", versao: 1,
    proveniencia: { origem: "entrevista_autor", referencia: "entrevista:1", registrado_em: EM },
    validade: { inicio: "2026-01-01T00:00:00.000Z" },
    overrides: {
      distancia_narrativa: "terceira próxima", ritmo: "variável por tensão", sintaxe: "predomínio de ordem direta",
      dialogo: "subtexto e interrupções", interioridade: "sensorial", explicitude: "moderada", humor: "seco",
      lexico: ["concreto"], preferencias: ["detalhe material"], proibicoes: ["explicar a emoção duas vezes"],
    },
    ...over,
  };
  return aprovarCamadaPersona(c, "autor", EM);
}

describe("persona persistente", () => {
  it("resolve autor → pseudônimo → série → projeto → cena com override explícito", () => {
    const autor = camada({});
    const pseudo = camada({ id: "p-1", escopo: "pseudonimo", chave: "p1", pai: autor.id, overrides: { humor: "ausente" } });
    const serie = camada({ id: "s-1", escopo: "serie", chave: "s1", pai: pseudo.id, overrides: { ritmo: "progressivamente urgente" } });
    const projeto = camada({ id: "o-1", escopo: "projeto", chave: "o1", pai: serie.id, overrides: { lexico: ["náutico"] } });
    const cena = camada({ id: "c-1", escopo: "cena", chave: "c1", pai: projeto.id, overrides: { distancia_narrativa: "mais íntima" } });
    const resolvida = resolverPersona([cena, autor, projeto, pseudo, serie], { autor: "a1", pseudonimo: "p1", serie: "s1", projeto: "o1", cena: "c1", em: EM });
    expect(resolvida.camadas.map((c) => c.escopo)).toEqual(["autor", "pseudonimo", "serie", "projeto", "cena"]);
    expect(resolvida.humor).toBe("ausente");
    expect(resolvida.ritmo).toBe("progressivamente urgente");
    expect(resolvida.lexico).toEqual(["náutico"]); // substitui: não concatena implicitamente
    expect(resolvida.sintaxe).toBe("predomínio de ordem direta");
  });

  it("recusa camada alterada depois da aprovação", () => {
    const c = camada({});
    c.overrides.humor = "novo";
    expect(validarCamadaPersona(c)).toContain("camada alterada após aprovação");
  });

  it("seleciona a maior versão vigente e aprovada", () => {
    const v1 = camada({ id: "a-v1", versao: 1 });
    const v2 = camada({ id: "a-v2", versao: 2, overrides: { ...v1.overrides, humor: "irônico" } });
    expect(selecionarCamadasPersona([v1, v2], { autor: "a1", em: EM })[0].id).toBe("a-v2");
  });

  it("não herda por uma cadeia parental errada", () => {
    const autor = camada({});
    const pseudo = camada({ id: "p", escopo: "pseudonimo", chave: "p1", pai: "outro-autor", overrides: { humor: "leve" } });
    expect(() => selecionarCamadasPersona([autor, pseudo], { autor: "a1", pseudonimo: "p1", em: EM })).toThrow("pseudonimo:p1");
  });

  it("validade expirada não participa da seleção", () => {
    const expirada = camada({ validade: { inicio: "2025-01-01T00:00:00Z", fim: "2025-12-31T00:00:00Z" } });
    expect(() => selecionarCamadasPersona([expirada], { autor: "a1", em: EM })).toThrow("autor:a1");
  });

  it("API entrega apenas parâmetros, sem banco de parágrafos ou exemplos recicláveis", () => {
    const p = resolverPersona([camada({})], { autor: "a1", em: EM });
    expect(Object.keys(instrucoesDaPersona(p)).sort()).toEqual([
      "dialogo", "distancia_narrativa", "explicitude", "humor", "interioridade",
      "lexico", "preferencias", "proibicoes", "ritmo", "sintaxe",
    ]);
    expect(JSON.stringify(instrucoesDaPersona(p))).not.toContain("trechos");
  });

  it("previne autocópia por fingerprints sem armazenar prosa publicada", () => {
    const repetidos = detectarAutocopia(["h-novo", "h-publicado", "h-publicado"], {
      schema: "registro-autocopia/v1", fingerprints: [{ hash: "h-publicado", projeto: "anterior", publicado_em: EM }],
    });
    expect(repetidos).toEqual(["h-publicado"]);
  });
});
