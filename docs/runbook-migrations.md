# Runbook de migrações

O arquivo canônico de ordem é `supabase/migrations.manifest.json`. O frontend não aplica DDL.

## Preflight

1. Execute `npm run test:migrations`.
2. Confirme o projeto remoto e faça introspecção somente leitura de tabelas, índices, constraints, RLS e policies.
3. Exporte um backup recuperável antes de aplicar qualquer arquivo novo.
4. Verifique no histórico remoto quais IDs do manifesto já foram aplicados.

## Aplicação

Aplique somente migrações ainda ausentes, uma por vez e na ordem do manifesto. Cada arquivo deve ser enviado como uma transação única:

```sql
begin;
-- conteúdo integral de uma migração
commit;
```

Pare no primeiro erro. Não use reset, `DROP`, `TRUNCATE`, exclusão em massa nem force uma migração parcialmente aplicada. Corrija adiante com uma nova migração aditiva.

## Pós-migração

Confirme por introspecção independente:

- objetos, índices e constraints esperados;
- RLS habilitado e policy `owner_all` em cada tabela nova;
- isolamento entre owners;
- leitura de dados legados;
- idempotência da migração;
- ausência de perda ou alteração de dados editoriais.

Registre hashes, horários e resultados sanitizados no ledger do Gauntlet. Nunca versione credenciais, dumps ou conteúdo editorial real.
