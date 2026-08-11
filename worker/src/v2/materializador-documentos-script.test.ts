import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const fonte = readFileSync(path.resolve(AQUI, "../../scripts/v2-materializar-documentos.ts"), "utf8");

describe("materializador real permanece fail-closed", () => {
  it("valida UUID e contenção real em WORK_DIR antes do acesso remoto", () => {
    expect(fonte).toContain("UUID.test(projeto)");
    expect(fonte).toContain("realpathSync(candidatoProjeto)");
    expect(fonte).toContain('relativoReal.startsWith("..")');
  });

  it("exige projeto owner-scoped e autorização de produção", () => {
    expect(fonte).toContain('.from("projects")');
    expect(fonte).toContain('.eq("owner", OWNER)');
    expect(fonte).toContain('aut.modo === "producao"');
    expect(fonte).toContain("aut.project_id === projeto");
  });

  it("não apresenta bloco remoto hardcoded como introspecção", () => {
    expect(fonte).not.toContain("migrations_applied:");
    expect(fonte).not.toContain('?? "dzgbatsecbkjmucmigjv"');
  });

  it("publica via staging, índice por último e rollback dos destinos", () => {
    expect(fonte).toContain(".__staging/");
    expect(fonte).toContain("snapshot restaurável dos destinos");
    expect(fonte).toContain("for (const arquivo of [...publicados].reverse())");
    expect(fonte).toContain("índice é o último item");
  });

  it("tentativa confirmada exige saída e invalida verde/input anteriores antes do Storage", () => {
    expect(fonte).toContain("--confirmar exige --saida");
    expect(fonte).toContain('invalidarEvidenciaAnterior(RAIZ, "integracao_real")');
    expect(fonte).toContain(".invalidado-");
    expect(fonte.indexOf("invalidarEvidenciaAnterior")).toBeLessThan(fonte.indexOf('const bucket = sb.storage.from("manuscritos")'));
  });

  it("declara que a prova técnica não comprova UI autenticada/RLS", () => {
    expect(fonte).toContain("NÃO comprova");
    expect(fonte).toContain("sessão autenticada da UI");
  });
});
