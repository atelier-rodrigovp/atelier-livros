-- Engine V2 — incrementos literários (aditivo, idempotente e owner-scoped).
-- Aplicar em uma transação após supabase/engine_v2_historico.sql.

begin;

create table if not exists public.engine_literary_artifacts (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid(),
  project_id uuid references public.projects(id) on delete cascade,
  artifact_schema text not null,
  artifact_kind text not null,
  scope_type text not null check (scope_type in ('author', 'pseudonym', 'series', 'project', 'scene')),
  scope_id text not null,
  version integer not null check (version > 0),
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'rejected', 'superseded', 'opted_out')),
  content jsonb not null,
  provenance jsonb not null default '[]'::jsonb,
  approved_by uuid,
  approved_at timestamptz,
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  content_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner, artifact_kind, scope_type, scope_id, version),
  check ((status = 'approved') = (approved_at is not null))
);

create index if not exists engine_literary_artifacts_project_idx
  on public.engine_literary_artifacts (owner, project_id, artifact_kind, created_at desc);
create index if not exists engine_literary_artifacts_scope_idx
  on public.engine_literary_artifacts (owner, scope_type, scope_id, artifact_kind, version desc);

create table if not exists public.engine_temporal_facts (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  entity_key text not null,
  attribute text not null,
  value jsonb not null,
  valid_from_chapter integer not null check (valid_from_chapter > 0),
  valid_until_chapter integer check (valid_until_chapter is null or valid_until_chapter >= valid_from_chapter),
  initial_event text,
  final_event text,
  evidence jsonb not null,
  confidence numeric(4,3) not null check (confidence between 0 and 1),
  origin jsonb not null,
  -- IDs logicos do grafo (estaveis entre disco e banco), nao PKs da linha.
  supersedes_id text,
  contradicts_ids text[] not null default '{}',
  source_hash text not null,
  invalidated_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists engine_temporal_facts_lookup_idx
  on public.engine_temporal_facts (owner, project_id, entity_key, attribute, valid_from_chapter, valid_until_chapter);
create index if not exists engine_temporal_facts_source_hash_idx
  on public.engine_temporal_facts (owner, project_id, source_hash);
create index if not exists engine_temporal_facts_idempotency_idx
  on public.engine_temporal_facts (owner, project_id, source_hash);

create table if not exists public.engine_inconsistencies (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  family text not null,
  subtype text not null,
  severity text not null check (severity in ('sinal', 'menor', 'maior', 'blocker')),
  prior_fact jsonb not null,
  prior_evidence jsonb not null,
  contradiction jsonb not null,
  later_evidence jsonb not null,
  chapters integer[] not null,
  offsets jsonb not null,
  explanation text not null,
  confidence numeric(4,3) not null check (confidence between 0 and 1),
  detector text not null,
  detector_version text not null,
  disposition text not null,
  source_hashes text[] not null,
  occurrence_hash text not null,
  created_at timestamptz not null default now(),
  check (
    severity <> 'blocker' or (
      jsonb_typeof(prior_evidence) = 'object' and prior_evidence ? 'trecho' and
      jsonb_typeof(later_evidence) = 'object' and later_evidence ? 'trecho'
    )
  )
);

-- Compatibilidade com instalacoes que criaram a tabela antes desta chave.
alter table public.engine_inconsistencies
  add column if not exists occurrence_hash text;

create index if not exists engine_inconsistencies_project_idx
  on public.engine_inconsistencies (owner, project_id, severity, created_at desc);
create index if not exists engine_inconsistencies_idempotency_idx
  on public.engine_inconsistencies (owner, project_id, occurrence_hash);

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'engine_literary_artifacts',
    'engine_temporal_facts',
    'engine_inconsistencies'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = table_name
        and policyname = 'owner_all'
    ) then
      execute format(
        'create policy owner_all on public.%I for all using (owner = auth.uid()) with check (owner = auth.uid())',
        table_name
      );
    end if;
  end loop;
end $$;

commit;
