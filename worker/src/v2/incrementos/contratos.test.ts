import { describe, expect, it } from "vitest";
import { criarArtefatoIncremento, validarArtefatoIncremento } from "./contratos.js";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hash = "a".repeat(64);

describe("contrato comum dos incrementos", () => {
  it("cria envelope versionado, canonico e hash-bound", () => {
    const artefato = criarArtefatoIncremento({
      schema: "grafo-temporal/v1", id: uuid(1), project_id: uuid(2), run_id: uuid(3), estado: "valido",
      entradas: [{ tipo: "capitulo", referencia: "cap-1", hash }], payload: { b: 2, a: 1 }, evidencias: [],
      criado_em: "2026-08-11T12:00:00Z",
    });
    expect(artefato.conteudo_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(validarArtefatoIncremento(artefato)).toEqual([]);
    expect(validarArtefatoIncremento({ ...artefato, payload: { a: 9 } })).toContain("conteudo_hash divergente");
  });

  it("rejeita schema, UUID, hash de fonte e campo desconhecido", () => {
    expect(() => criarArtefatoIncremento({
      schema: "sem-versao", id: "x", project_id: uuid(2), run_id: uuid(3), estado: "valido",
      entradas: [{ tipo: "config", referencia: "cfg", hash: "fraco" }], payload: {}, evidencias: [],
      criado_em: "ontem", segredo_decisorio: true,
    } as never)).toThrow(/schema versionado|campo desconhecido/);
  });
});
