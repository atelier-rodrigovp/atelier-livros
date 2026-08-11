import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const CLASSIFICATIONS = new Set(["obrigatoria", "evolucao", "opcional"]);
const CRITICAL_DEPENDENCIES = new Map([
  ["006-reliability", ["001-schema", "002-policies"]],
  ["008-engine-v2-fluxo", ["007-engine-v2"]],
  ["009-engine-v2-autorizacoes", ["007-engine-v2"]],
  ["010-engine-v2-historico", ["008-engine-v2-fluxo", "009-engine-v2-autorizacoes"]],
]);

export function validateManifest(manifest, discoveredSqlFiles) {
  const errors = [];
  const migrations = Array.isArray(manifest?.migrations) ? manifest.migrations : [];

  if (manifest?.schemaVersion !== 1) errors.push("schemaVersion deve ser 1");
  if (migrations.length === 0) errors.push("manifesto não contém migrations");

  const ids = new Map();
  const files = new Map();
  for (const [index, migration] of migrations.entries()) {
    const label = `migrations[${index}]`;
    if (!migration || typeof migration !== "object") {
      errors.push(`${label} deve ser um objeto`);
      continue;
    }
    if (typeof migration.id !== "string" || migration.id.length === 0) {
      errors.push(`${label}.id é obrigatório`);
    } else if (ids.has(migration.id)) {
      errors.push(`id duplicado: ${migration.id}`);
    } else {
      ids.set(migration.id, index);
    }
    if (typeof migration.file !== "string" || !migration.file.endsWith(".sql")) {
      errors.push(`${label}.file deve apontar para um .sql`);
    } else if (files.has(migration.file)) {
      errors.push(`arquivo listado mais de uma vez: ${migration.file}`);
    } else {
      files.set(migration.file, index);
    }
    if (!CLASSIFICATIONS.has(migration.classification)) {
      errors.push(`${label}.classification inválida: ${String(migration.classification)}`);
    }
    if (typeof migration.freshInstall !== "boolean") {
      errors.push(`${label}.freshInstall deve ser boolean`);
    }
    if (!Array.isArray(migration.dependsOn)) {
      errors.push(`${label}.dependsOn deve ser uma lista`);
    }
  }

  const discovered = [...new Set(discoveredSqlFiles)].sort();
  for (const file of discovered) {
    if (!files.has(file)) errors.push(`SQL órfão (fora do manifesto): ${file}`);
  }
  for (const file of files.keys()) {
    if (!discovered.includes(file)) errors.push(`arquivo do manifesto não existe: ${file}`);
  }

  for (const migration of migrations) {
    if (!migration || !Array.isArray(migration.dependsOn)) continue;
    for (const dependency of migration.dependsOn) {
      if (!ids.has(dependency)) {
        errors.push(`${migration.id}: dependência ausente: ${dependency}`);
      }
    }
  }

  const byId = new Map(migrations.filter(Boolean).map((migration) => [migration.id, migration]));
  const freshInstall = migrations.filter((migration) => migration?.freshInstall === true);
  const optional = migrations.filter((migration) => migration?.classification === "opcional");
  if (freshInstall.length !== 10) {
    errors.push(`instalação nova deve conter exatamente 10 migrations; encontrou ${freshInstall.length}`);
  }
  if (optional.length !== 1 || optional[0]?.file !== "producao.sql" || optional[0]?.freshInstall !== false) {
    errors.push("a única migration opcional deve ser producao.sql com freshInstall=false");
  }
  for (const migration of migrations) {
    if (!migration) continue;
    if (["obrigatoria", "evolucao"].includes(migration.classification) && migration.freshInstall !== true) {
      errors.push(`${migration.id}: migration ${migration.classification} deve ter freshInstall=true`);
    }
    if (!migration.freshInstall || !Array.isArray(migration.dependsOn)) continue;
    for (const dependency of migration.dependsOn) {
      const dependencyMigration = byId.get(dependency);
      if (dependencyMigration && dependencyMigration.freshInstall !== true) {
        errors.push(`${migration.id}: instalação nova depende de migration não aplicada: ${dependency}`);
      }
    }
  }
  for (const [id, requiredDependencies] of CRITICAL_DEPENDENCIES) {
    const migration = byId.get(id);
    if (!migration) continue;
    for (const dependency of requiredDependencies) {
      if (!Array.isArray(migration.dependsOn) || !migration.dependsOn.includes(dependency)) {
        errors.push(`${id}: aresta crítica ausente: ${dependency}`);
      }
    }
  }

  const visiting = new Set();
  const visited = new Set();
  function visit(id, trail) {
    if (visiting.has(id)) {
      errors.push(`ciclo de dependências: ${[...trail, id].join(" -> ")}`);
      return;
    }
    if (visited.has(id) || !byId.has(id)) return;
    visiting.add(id);
    const migration = byId.get(id);
    for (const dependency of Array.isArray(migration.dependsOn) ? migration.dependsOn : []) {
      visit(dependency, [...trail, id]);
    }
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of byId.keys()) visit(id, []);

  for (const migration of migrations) {
    if (!migration || !Array.isArray(migration.dependsOn)) continue;
    for (const dependency of migration.dependsOn) {
      if (ids.has(dependency) && ids.get(dependency) >= ids.get(migration.id)) {
        errors.push(`${migration.id}: ordem inválida; ${dependency} deve aparecer antes`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    canonicalOrder: migrations.map((migration) => migration?.file).filter(Boolean),
    canonicalPlan: migrations.filter(Boolean).map((migration) => ({
      file: migration.file,
      freshInstall: migration.freshInstall === true,
    })),
  };
}

export async function validateRepository(rootDirectory) {
  const supabaseDirectory = path.join(rootDirectory, "supabase");
  const manifestPath = path.join(supabaseDirectory, "migrations.manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const discoveredSqlFiles = (await readdir(supabaseDirectory))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  return validateManifest(manifest, discoveredSqlFiles);
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const result = await validateRepository(rootDirectory);
  if (!result.ok) {
    console.error(result.errors.map((error) => `- ${error}`).join("\n"));
    process.exitCode = 1;
  } else {
    console.log(`Manifesto válido: ${result.canonicalOrder.length} SQLs em ordem canônica.`);
    for (const [index, migration] of result.canonicalPlan.entries()) {
      console.log(`${String(index + 1).padStart(2, "0")}. ${migration.freshInstall ? "APLICAR" : "PULAR"} ${migration.file}`);
    }
  }
}
