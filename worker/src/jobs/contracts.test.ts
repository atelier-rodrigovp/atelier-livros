import { describe, expect, it } from "vitest";
import { decodeJob, decodeRunnerState, decodeStoredProgress, optionalRecord, stringArray } from "./contracts.js";

const baseJob = {
  id: "job-1",
  project_id: "project-1",
  edition_id: null,
};

describe("job boundary contracts", () => {
  it("decodes a known job without changing its payload", () => {
    const payload = { idiomas: ["en", "es"], reconciliacao_legada: { alvo: 3 } };
    const job = decodeJob({ ...baseJob, tipo: "traduzir", payload });

    expect(job.tipo).toBe("traduzir");
    expect(job.payload).toEqual(payload);
  });

  it.each([
    [{ ...baseJob, tipo: "tipo_inexistente", payload: {} }, "tipo de job desconhecido"],
    [{ ...baseJob, tipo: "ping", payload: [] }, "payload de ping: esperado objeto"],
    [{ ...baseJob, id: "", tipo: "ping", payload: {} }, "job.id inválido"],
    [{ ...baseJob, project_id: 123, tipo: "ping", payload: {} }, "job.project_id inválido"],
  ])("rejects malformed jobs fail-closed", (input, message) => {
    expect(() => decodeJob(input)).toThrow(message);
  });

  it.each([
    ["criar_fundacao", { reconciliacao_legada: [] }, "reconciliacao_legada"],
    ["escrever_livro", { reconciliacao_legada: { alvo: {} } }, "alvo"],
    ["escrever_livro", { sem_revisao_por_capitulo: "sim" }, "sem_revisao_por_capitulo"],
    ["escrever_livro", { max_reescritas: "muitas" }, "max_reescritas"],
    ["traduzir", { idiomas: ["en", 2] }, "idiomas"],
    ["gerar_capas", { novo_art: 1 }, "novo_art"],
    ["gerar_capas_opcoes", { n: {} }, "n"],
    ["compor_capas", { opcao: 42 }, "opcao"],
    ["refinar_fundacao", { instrucoes: false }, "instrucoes"],
    ["importar_vendas", { import_id: "import-1" }, "import_id e csv_path obrigatórios"],
    ["gerar_post_social", { author_id: "author-1", rede: 7 }, "rede"],
    ["aceitar_excecao_qualidade", { blocker_codes: ["B1", false] }, "blocker_codes"],
    ["canario_voz", { ajuste_autor: [] }, "ajuste_autor"],
  ])("rejects a mutated %s payload", (tipo, payload, message) => {
    expect(() => decodeJob({ ...baseJob, tipo, payload })).toThrow(message);
  });

  it.each([
    ["escrever_livro", { max_reescritas: "6", sem_revisao_por_capitulo: false, reconciliacao_legada: { alvo: 3 } }],
    ["criar_fundacao", { reconciliacao_legada: { alvo: null, estado: "queued" } }],
    ["traduzir", { idiomas: ["en", "es"] }],
    ["gerar_capas", { idiomas: ["pt-BR"], briefing: "brief", novo_art: true }],
    ["importar_vendas", { import_id: "import-1", csv_path: "bucket/file.csv" }],
    ["gerar_post_social", { author_id: "author-1", rede: "instagram" }],
  ])("accepts a valid %s payload", (tipo, payload) => {
    expect(decodeJob({ ...baseJob, tipo, payload }).payload).toEqual(payload);
  });

  it("normalizes only non-empty string list entries", () => {
    expect(stringArray(["pt-BR", 7, "", null, "en"])).toEqual(["pt-BR", "en"]);
    expect(stringArray("pt-BR")).toEqual([]);
  });
});

describe("progress and runner state boundaries", () => {
  it("accepts a runner state record and rejects non-record JSON", () => {
    const state = decodeRunnerState({ fase_atual: "ESCRITA", total_capitulos_previstos: 12 });
    expect(state.fase_atual).toBe("ESCRITA");
    expect(() => decodeRunnerState([])).toThrow("ESTADO_LIVRO.json: esperado objeto");
    expect(() => decodeRunnerState(null)).toThrow("ESTADO_LIVRO.json: esperado objeto");
  });

  it.each([
    [{ total_capitulos_previstos: "doze" }, "total_capitulos_previstos"],
    [{ quality_blockers: ["B1", 2] }, "quality_blockers"],
    [{ aguardando_reset: "true" }, "aguardando_reset"],
    [{ epub_caminho: 123 }, "epub_caminho"],
  ])("rejects invalid consumed runner state fields", (state, field) => {
    expect(() => decodeRunnerState(state)).toThrow(field);
  });

  it("does not merge malformed persisted progress", () => {
    expect(optionalRecord(["progresso-antigo"])).toEqual({});
    expect(optionalRecord({ fase: "REVISAO" })).toEqual({ fase: "REVISAO" });
  });

  it("fails closed on a Supabase progress read error", () => {
    expect(() => decodeStoredProgress({ progresso: { fase: "ANTIGA" } }, { message: "fetch failed" }))
      .toThrowError(expect.objectContaining({ name: "InfrastructureRetryError", dependency: "supabase-progress-read" }));
  });

  it("preserves a valid stored progress snapshot and rejects malformed progress", () => {
    expect(decodeStoredProgress({ progresso: { fase: "ANTIGA", reconciliacao: true } }, null))
      .toEqual({ fase: "ANTIGA", reconciliacao: true });
    expect(() => decodeStoredProgress({ progresso: [] }, null)).toThrow("jobs.progresso: esperado objeto");
  });
});
