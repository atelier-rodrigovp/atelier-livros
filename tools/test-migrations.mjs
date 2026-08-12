import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const supabaseDir = join(root, "supabase");
const manifest = JSON.parse(readFileSync(join(supabaseDir, "migrations.manifest.json"), "utf8"));

if (manifest.schema !== "atelier-migrations/v1" || !Array.isArray(manifest.migrations)) {
  throw new Error("manifesto de migrações inválido");
}

const ids = new Set();
const files = new Set();
for (const migration of manifest.migrations) {
  if (!/^\d{4}-[a-z0-9-]+$/.test(migration.id)) throw new Error(`id inválido: ${migration.id}`);
  if (ids.has(migration.id) || files.has(migration.file)) throw new Error(`migração duplicada: ${migration.id}`);
  ids.add(migration.id);
  files.add(migration.file);
  const sql = readFileSync(join(supabaseDir, migration.file), "utf8");
  if (!sql.trim()) throw new Error(`migração vazia: ${migration.file}`);
}

const increment = readFileSync(join(supabaseDir, "engine_v2_incrementos_literarios.sql"), "utf8");
const forbidden = /\b(drop\s+(table|schema)|truncate|delete\s+from)\b/i;
if (forbidden.test(increment)) throw new Error("migração literária contém operação destrutiva");

for (const table of ["engine_literary_artifacts", "engine_temporal_facts", "engine_inconsistencies"]) {
  if (!new RegExp(`create table if not exists public\\.${table}\\b`, "i").test(increment)) {
    throw new Error(`tabela aditiva ausente: ${table}`);
  }
  if (!new RegExp(`['\"]${table}['\"]`, "i").test(increment)) {
    throw new Error(`tabela fora do bloco RLS: ${table}`);
  }
}

if (!/enable row level security/i.test(increment) || !/create policy owner_all/i.test(increment)) {
  throw new Error("RLS/policy owner_all ausente");
}
if (!/severity\s*<>\s*'blocker'/i.test(increment) || !/prior_evidence\s*\?\s*'trecho'/i.test(increment) || !/later_evidence\s*\?\s*'trecho'/i.test(increment)) {
  throw new Error("invariante de duas evidências para blocker ausente");
}
if (!/prior_evidence\s*<>\s*later_evidence/i.test(increment)) {
  throw new Error("blocker aceita a mesma evidencia nas duas pontas");
}
if (!/create unique index if not exists engine_temporal_facts_logical_uidx/i.test(increment) ||
    !/create unique index if not exists engine_temporal_facts_current_uidx/i.test(increment) ||
    !/create unique index if not exists engine_inconsistencies_occurrence_uidx/i.test(increment)) {
  throw new Error("idempotencia/concurrency forte dos incrementos ausente");
}

console.log(`manifesto válido: ${manifest.migrations.length} migrações; incremento aditivo, indexado e protegido por RLS`);
