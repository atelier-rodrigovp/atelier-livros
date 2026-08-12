import { describe, expect, it } from "vitest";
import { executarIncrementosProdutivos } from "./incrementos-produtivos.js";

describe("caller produtivo dos incrementos", () => {
  it("nao produz efeitos sem opt-in e nao exige capacidades opcionais", async () => {
    const resultado = await executarIncrementosProdutivos({ persistencia: {} as never, projectId: "p1", lote: {} });
    expect(resultado).toEqual({});
  });

  it("fact-check desligado e um opt-in real, sem consultar provedor", async () => {
    const resultado = await executarIncrementosProdutivos({
      persistencia: {} as never,
      projectId: "p1",
      lote: { factcheck: { habilitado: false, scopeId: "cap-1", version: 1, texto: "manuscrito integral" } },
    });
    expect(resultado).toEqual({ factcheck: null });
  });
});
