import { describe, expect, it } from "vitest";
import { claimJobAtomic } from "./claim.js";

describe("distributed claim contract", () => {
  it("retorna o job entregue pela função transacional", async () => {
    const client = { rpc: async () => ({ data: [{ id: "j1", tipo: "ping", payload: {}, project_id: "p", edition_id: null }], error: null }) };
    expect((await claimJobAtomic(client, "j1", "owner", "w1"))?.id).toBe("j1");
  });
  it("decodifica jobs exclusivos V2 antes do roteamento", async () => {
    const client = { rpc: async () => ({ data: [{ id: "j2", tipo: "laboratorio_v2", payload: [], project_id: null, edition_id: null }], error: null }) };
    await expect(claimJobAtomic(client, "j2", "owner", "w1")).rejects.toThrow("payload de laboratorio_v2");
  });
  it("perdedor da corrida recebe null", async () => {
    const client = { rpc: async () => ({ data: [], error: null }) };
    expect(await claimJobAtomic(client, "j1", "owner", "w2")).toBeNull();
  });
  it("não degrada para claim local se a migração estiver ausente", async () => {
    const client = { rpc: async () => ({ data: null, error: { message: "function not found" } }) };
    await expect(claimJobAtomic(client, "j1", "owner", "w1")).rejects.toThrow("fallback local é proibido");
  });
});
