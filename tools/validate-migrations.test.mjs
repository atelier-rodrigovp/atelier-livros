import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { validateManifest } from "./validate-migrations.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const supabaseDirectory = path.join(root, "supabase");
const manifest = JSON.parse(await readFile(path.join(supabaseDirectory, "migrations.manifest.json"), "utf8"));
const sqlFiles = (await readdir(supabaseDirectory)).filter((file) => file.endsWith(".sql")).sort();
const copy = () => structuredClone(manifest);

test("manifesto real cobre todos os SQLs exatamente uma vez e em ordem válida", () => {
  const result = validateManifest(manifest, sqlFiles);
  assert.equal(result.ok, true, result.errors.join("\n"));
  assert.equal(result.canonicalOrder.length, 11);
  assert.equal(manifest.migrations.filter((migration) => migration.freshInstall).length, 10);
  assert.deepEqual(
    manifest.migrations.filter((migration) => migration.classification === "opcional").map((migration) => [migration.file, migration.freshInstall]),
    [["producao.sql", false]],
  );
  assert.deepEqual(new Set(manifest.migrations.map((migration) => migration.classification)), new Set(["obrigatoria", "evolucao", "opcional"]));
});

test("falha para SQL órfão", () => {
  const result = validateManifest(manifest, [...sqlFiles, "nao_manifestada.sql"]);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /SQL órfão.*nao_manifestada\.sql/);
});

test("falha para dependência ausente", () => {
  const changed = copy();
  changed.migrations[1].dependsOn = ["migration-inexistente"];
  const result = validateManifest(changed, sqlFiles);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /dependência ausente.*migration-inexistente/);
});

test("falha para ciclo", () => {
  const changed = copy();
  changed.migrations[0].dependsOn = [changed.migrations[1].id];
  const result = validateManifest(changed, sqlFiles);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /ciclo de dependências/);
});

test("falha para ordem inválida", () => {
  const changed = copy();
  [changed.migrations[0], changed.migrations[1]] = [changed.migrations[1], changed.migrations[0]];
  const result = validateManifest(changed, sqlFiles);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /ordem inválida/);
});

test("falha quando um arquivo aparece duas vezes", () => {
  const changed = copy();
  changed.migrations[1].file = changed.migrations[0].file;
  const result = validateManifest(changed, sqlFiles);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /arquivo listado mais de uma vez/);
});

for (const [id, dependency] of [
  ["006-reliability", "001-schema"],
  ["006-reliability", "002-policies"],
  ["008-engine-v2-fluxo", "007-engine-v2"],
  ["009-engine-v2-autorizacoes", "007-engine-v2"],
  ["010-engine-v2-historico", "008-engine-v2-fluxo"],
  ["010-engine-v2-historico", "009-engine-v2-autorizacoes"],
]) {
  test(`falha ao remover aresta crítica ${id} -> ${dependency}`, () => {
    const changed = copy();
    const migration = changed.migrations.find((item) => item.id === id);
    migration.dependsOn = migration.dependsOn.filter((item) => item !== dependency);
    const result = validateManifest(changed, sqlFiles);
    assert.equal(result.ok, false);
    assert.match(result.errors.join("\n"), new RegExp(`aresta crítica ausente: ${dependency}`));
  });
}

test("falha se migration obrigatória vira não aplicável no bootstrap", () => {
  const changed = copy();
  changed.migrations.find((migration) => migration.id === "006-reliability").freshInstall = false;
  const result = validateManifest(changed, sqlFiles);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /obrigatoria deve ter freshInstall=true/);
});

test("falha se migration de evolução vira não aplicável no bootstrap", () => {
  const changed = copy();
  changed.migrations.find((migration) => migration.id === "008-engine-v2-fluxo").freshInstall = false;
  const result = validateManifest(changed, sqlFiles);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /evolucao deve ter freshInstall=true/);
});

test("falha se migration obrigatória vira opcional", () => {
  const changed = copy();
  const reliability = changed.migrations.find((migration) => migration.id === "006-reliability");
  reliability.classification = "opcional";
  reliability.freshInstall = false;
  const result = validateManifest(changed, sqlFiles);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /a única migration opcional deve ser producao.sql/);
});

test("falha se instalação nova depende de migration opcional", () => {
  const changed = copy();
  changed.migrations.find((migration) => migration.id === "003-storage").dependsOn.push("011-producao");
  const result = validateManifest(changed, sqlFiles);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /instalação nova depende de migration não aplicada/);
});

test("runbook exige transação explícita e rollback por arquivo", async () => {
  const runbook = await readFile(path.join(root, "docs", "runbook-migrations.md"), "utf8");
  assert.match(runbook, /Cada arquivo deve rodar em sua própria transação explícita/);
  assert.match(runbook, /begin;/);
  assert.match(runbook, /commit;/);
  assert.match(runbook, /execute `rollback;`/);
});
