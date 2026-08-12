import { beforeEach, describe, expect, it, vi } from "vitest";

const chamadas = vi.hoisted(() => ({ update: [] as unknown[], filtros: [] as unknown[][], resposta: null as unknown }));
vi.mock("./supabase", () => ({
  supabase: {
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: "autor-1" } }, error: null })) },
    from: vi.fn(() => {
      const q = {
        update: vi.fn((valor: unknown) => { chamadas.update.push(valor); return q; }),
        eq: vi.fn((...args: unknown[]) => { chamadas.filtros.push(args); return q; }),
        select: vi.fn(() => q),
        maybeSingle: vi.fn(async () => chamadas.resposta),
      };
      return q;
    }),
  },
}));

import { aprovarArtefatoLiterarioV2, decidirArtefatoLiterarioV2 } from "./engineV2";

const artefato = {
  id: "a1", artifact_kind: "mapa-diferenciacao", content_hash: "hash-imutavel",
  status: "pending_approval" as const, provenance: [],
};

describe("mutacoes hash-bound de artefatos", () => {
  beforeEach(() => { chamadas.update.length = 0; chamadas.filtros.length = 0; chamadas.resposta = { data: { ...artefato }, error: null }; });

  it("envia update real com filtros de projeto, id, tipo, hash e estado anterior", async () => {
    await aprovarArtefatoLiterarioV2("p1", artefato);
    expect(chamadas.update[0]).toMatchObject({ status: "approved", approved_by: "autor-1" });
    expect(chamadas.filtros).toEqual(expect.arrayContaining([
      ["project_id", "p1"], ["id", "a1"], ["artifact_kind", "mapa-diferenciacao"],
      ["content_hash", "hash-imutavel"], ["status", "pending_approval"],
    ]));
  });

  it("rejeicao preserva concorrencia otimista e exige justificativa", async () => {
    await expect(decidirArtefatoLiterarioV2("p1", artefato, "rejeitar", "curta")).rejects.toThrow(/20 caracteres/i);
    await decidirArtefatoLiterarioV2("p1", artefato, "rejeitar", "A proposta conflita com a direcao autoral atual.");
    expect(chamadas.update[0]).toMatchObject({ status: "rejected" });
    expect(chamadas.filtros).toContainEqual(["content_hash", "hash-imutavel"]);
  });
});
