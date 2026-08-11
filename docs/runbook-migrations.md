# Migrations do Supabase

Este é o runbook canônico para instalar, atualizar e validar o banco do Atelier de
Livros. A fonte legível por máquina é `supabase/migrations.manifest.json`; README e
SETUP-CREDENCIAIS apontam para este documento. O repositório não executa SQL nem aplica
migrations remotamente.

## Verificação local

Execute na raiz:

```powershell
npm run test:migrations
```

O comando usa apenas Node e arquivos locais. Ele falha quando existe SQL órfão, arquivo
duplicado ou ausente, classificação inválida, dependência ausente, ciclo ou ordem que
aparece antes de uma dependência. Não conecta ao Supabase.

## Classificações

- `obrigatoria`: parte do produto atual e necessária em toda instalação nova.
- `evolucao`: mudança aditiva introduzida depois do schema base, também necessária em
  instalações novas do produto atual.
- `opcional`: capacidade futura que o runtime atual não exige.

`freshInstall` resolve qualquer ambiguidade: `true` deve ser aplicado em banco novo;
`false` não faz parte do bootstrap. Hoje, apenas `producao.sql` é opcional.

## Ordem canônica

| Ordem | Arquivo | Classe | Instalação nova | Dependências |
|---:|---|---|:---:|---|
| 1 | `schema.sql` | obrigatória | sim | — |
| 2 | `policies.sql` | obrigatória | sim | schema |
| 3 | `storage.sql` | obrigatória | sim | policies |
| 4 | `authors.sql` | obrigatória | sim | schema, policies |
| 5 | `social_posts.sql` | obrigatória | sim | authors |
| 6 | `reliability.sql` | obrigatória | sim | schema, policies |
| 7 | `engine_v2.sql` | evolução | sim | schema, policies |
| 8 | `engine_v2_fluxo.sql` | evolução | sim | engine_v2 |
| 9 | `engine_v2_autorizacoes.sql` | evolução | sim | engine_v2 |
| 10 | `engine_v2_historico.sql` | evolução | sim | fluxo, autorizações |
| 11 | `producao.sql` | opcional | não | schema |

A ordem da tabela é derivada do manifesto. Não a altere apenas neste documento: edite o
manifesto, rode o teste e então mantenha a documentação sincronizada.

## Bootstrap de banco novo

1. Rode `npm run test:migrations` no checkout que será instalado.
2. Crie o usuário de uso próprio no Auth e desative signups.
3. Crie os buckets privados `manuscritos`, `epubs`, `capas`, `pacotes` e `autores`.
4. No SQL Editor, aplique manualmente somente os dez itens `APLICAR`, um por vez e na
   ordem canônica. **Cada arquivo deve rodar em sua própria transação explícita**:
   selecione `begin;`, o conteúdo integral do arquivo e `commit;` na mesma execução.
   O item `PULAR producao.sql` não faz parte do bootstrap. Pare no primeiro erro; não
   pule adiante.
5. Não execute o seed comentado de `engine_v2_autorizacoes.sql`. Autorizações são dados
   deliberados e exigem decisão separada do autor.
6. Faça os pós-checks abaixo antes de iniciar o worker.

`reliability.sql` não é opcional: o worker exige a RPC `claim_job` e falha de modo
fechado quando ela não existe. As três evoluções posteriores a `engine_v2.sql` também
são parte do fluxo V2 atual; `engine_v2_historico.sql` depende da função de ownership
criada por `engine_v2_autorizacoes.sql`.

## Upgrade de banco existente

Antes de aplicar um arquivo ainda ausente, faça backup pelo mecanismo administrado do
Supabase e execute os probes read-only abaixo. Eles não corrigem nem removem dados.

### Preflight de duplicatas para `reliability.sql`

```sql
select edition_id, tipo, storage_path, count(*) as quantidade
from public.artifacts
group by edition_id, tipo, storage_path
having count(*) > 1;

select owner, project_id, tipo, count(*) as quantidade
from public.jobs
where status = 'queued' and project_id is not null
group by owner, project_id, tipo
having count(*) > 1;
```

Resultado esperado: zero linhas nas duas consultas. Se houver linhas, pare e resolva a
duplicidade por uma decisão de dados revisada; a migration foi desenhada para falhar em
vez de apagar dados automaticamente.

### Preflight para `engine_v2_fluxo.sql`

Execute somente se `briefing_aprovado` já existir:

```sql
select id
from public.projects
where briefing_aprovado is not null
  and not (
    briefing_aprovado->>'schema' = 'briefing-aprovado/v1'
    and coalesce(length(briefing_aprovado->>'hash'), 0) = 64
    and coalesce(length(btrim(briefing_aprovado->>'aprovado_por')), 0) > 0
    and briefing_aprovado ? 'aprovado_em'
    and jsonb_typeof(briefing_aprovado->'briefing') = 'object'
  );
```

Resultado esperado: zero linhas. Qualquer linha impede recriar a constraint com
segurança; pare e audite os snapshots, sem afrouxar a validação.

### Descoberta read-only do estado instalado

```sql
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in (
    'projects', 'jobs', 'authors', 'social_posts', 'engine_runs', 'engine_reviews',
    'engine_scene_specs', 'engine_state', 'engine_autorizacoes_v2',
    'engine_eventos_v2', 'engine_preferencias_v2'
  )
order by table_name;

select routine_name
from information_schema.routines
where routine_schema = 'public'
  and routine_name in ('claim_job', 'promote_publication', 'engine_v2_dono_do_projeto')
order by routine_name;
```

Compare o resultado com os objetos criados pelos arquivos que você pretende declarar
como aplicados. Presença do objeto não substitui histórico de aplicação, mas evita
avançar às cegas.

## Pós-checks

Depois da aplicação manual, confirme no painel:

- as tabelas base e V2 esperadas existem;
- RLS está habilitada nas tabelas owner-scoped;
- `claim_job`, `promote_publication` e `engine_v2_dono_do_projeto` existem;
- os cinco buckets são privados;
- nenhum seed de autorização foi aplicado implicitamente.

O verde local comprova somente consistência dos arquivos. Estado remoto, políticas
efetivamente aplicadas e dados reais continuam não comprovados até inspeção explícita.

## Falha e rollback

- Pare no primeiro erro. Não aplique dependentes de uma migration que falhou.
- Todo arquivo deve usar o envelope abaixo na mesma execução do SQL Editor. Se qualquer
  statement falhar, a transação fica abortada: execute `rollback;`, corrija a causa e
  repita o arquivo inteiro. Nunca execute `commit;` depois de um erro e não presuma
  transação entre execuções separadas do editor.

  ```sql
  begin;
  -- conteúdo integral de exatamente um arquivo APLICAR
  commit;
  ```
- Prefira corrigir a causa e reaplicar a migration aditiva. Não use os `DROP TABLE`
  comentados em `engine_v2.sql` como rollback operacional: eles apagam estado e histórico.
- `engine_v2_fluxo.sql` recria uma constraint; se o preflight encontrar dados inválidos,
  corrija os dados por processo revisado antes da aplicação, nunca reduzindo o contrato.
- A retirada funcional da Engine V2 deve usar o rollback lógico descrito em
  `docs/engine-v2/runbook-publicacao-e-rollback.md`; remover tabelas exige autorização e
  um plano específico de retenção/restauração.
- Registre externamente qual arquivo terminou com sucesso. O manifesto ordena fontes,
  mas não fabrica evidência de aplicação remota.
