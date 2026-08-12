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
  logical_id text not null,
  state_status text not null check (state_status in ('atual', 'historico', 'contradicao', 'invalidado')),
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

-- Compatibilidade aditiva com instalações que criaram a tabela antes da
-- identidade lógica. O backfill preserva cada linha e permite upsert forte.
alter table public.engine_temporal_facts add column if not exists logical_id text;
alter table public.engine_temporal_facts add column if not exists state_status text;
update public.engine_temporal_facts
set logical_id = coalesce(logical_id, origin ->> 'logical_id', source_hash),
    state_status = coalesce(state_status, origin ->> 'estado', case
      when invalidated_at is not null then 'invalidado'
      when valid_until_chapter is not null then 'historico'
      else 'atual'
    end)
where logical_id is null or state_status is null;
alter table public.engine_temporal_facts alter column logical_id set not null;
alter table public.engine_temporal_facts alter column state_status set not null;
create unique index if not exists engine_temporal_facts_logical_uidx
  on public.engine_temporal_facts (owner, project_id, logical_id);
create unique index if not exists engine_temporal_facts_current_uidx
  on public.engine_temporal_facts (owner, project_id, entity_key, attribute)
  where state_status = 'atual' and invalidated_at is null;

create table if not exists public.engine_inconsistencies (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  taxonomy_id text not null check (taxonomy_id ~ '^INC-(0[1-9]|1[0-9])$'),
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
      jsonb_typeof(later_evidence) = 'object' and later_evidence ? 'trecho' and
      prior_evidence <> later_evidence
    )
  )
);

-- Compatibilidade com instalacoes que criaram a tabela antes desta chave.
alter table public.engine_inconsistencies
  add column if not exists occurrence_hash text;
alter table public.engine_inconsistencies
  add column if not exists taxonomy_id text;
update public.engine_inconsistencies set taxonomy_id = case subtype
  when 'tempo_absoluto' then 'INC-01' when 'duracao' then 'INC-02' when 'simultaneidade' then 'INC-03'
  when 'efeito_sem_causa' then 'INC-04' when 'violacao_causal' then 'INC-05' when 'elemento_abandonado' then 'INC-06'
  when 'memoria' then 'INC-07' when 'conhecimento' then 'INC-08' when 'habilidade_flutuante' then 'INC-09'
  when 'habilidade_esquecida' then 'INC-10' when 'regra_central' then 'INC-11' when 'norma_social' then 'INC-12'
  when 'geografia' then 'INC-13' when 'aparencia' then 'INC-14' when 'nomenclatura' then 'INC-15'
  when 'quantidade' then 'INC-16' when 'perspectiva' then 'INC-17' when 'tom' then 'INC-18'
  when 'mudanca_de_estilo' then 'INC-19' else taxonomy_id end
where taxonomy_id is null;

create index if not exists engine_inconsistencies_project_idx
  on public.engine_inconsistencies (owner, project_id, severity, created_at desc);
create index if not exists engine_inconsistencies_idempotency_idx
  on public.engine_inconsistencies (owner, project_id, occurrence_hash);
create unique index if not exists engine_inconsistencies_occurrence_uidx
  on public.engine_inconsistencies (owner, project_id, occurrence_hash);

-- Constraints NOT VALID preservam linhas legadas; novas gravações já ficam
-- fail-closed. A validação retroativa pode ocorrer após auditoria operacional.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'engine_literary_artifacts_project_required') then
    alter table public.engine_literary_artifacts
      add constraint engine_literary_artifacts_project_required check (project_id is not null) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'engine_literary_artifacts_hash_shape') then
    alter table public.engine_literary_artifacts
      add constraint engine_literary_artifacts_hash_shape check (content_hash ~ '^[0-9a-f]{64}$') not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'engine_temporal_facts_hash_shape') then
    alter table public.engine_temporal_facts
      add constraint engine_temporal_facts_hash_shape check (source_hash ~ '^[0-9a-f]{64}$') not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'engine_temporal_facts_state_status_valid') then
    alter table public.engine_temporal_facts
      add constraint engine_temporal_facts_state_status_valid
      check (state_status in ('atual', 'historico', 'contradicao', 'invalidado')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'engine_inconsistencies_independent_evidence') then
    alter table public.engine_inconsistencies
      add constraint engine_inconsistencies_independent_evidence
      check (severity <> 'blocker' or prior_evidence <> later_evidence) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'engine_inconsistencies_occurrence_required') then
    alter table public.engine_inconsistencies
      add constraint engine_inconsistencies_occurrence_required check (occurrence_hash is not null) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'engine_inconsistencies_taxonomy_valid') then
    alter table public.engine_inconsistencies add constraint engine_inconsistencies_taxonomy_valid
      check (taxonomy_id ~ '^INC-(0[1-9]|1[0-9])$') not valid;
  end if;
end $$;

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
