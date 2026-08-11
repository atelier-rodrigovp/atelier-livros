# Estado local canônico

Atualizado em 2026-08-11 para o checkout da branch `plano-2026-08-05`.

## Veredito

- `IMPLEMENTACAO_LOCAL_APROVADA`
- `REGRESSAO_LOCAL_APROVADA`
- `INTEGRACAO_MOCK_APROVADA`
- `CORPUS_AUTOMATICO_PRONTO_PARA_LAB`
- migrations remotas, integração real, UI autenticada, provedor real e papéis reais: **não comprovados**
- pre-canary e release de produção: **bloqueados**
- prova literária: **não executada**
- certificado final: **ausente**

Este documento é a fonte curta para o estado do checkout. Evidências, decisões, métricas e commits da rodada ficam em [`MELHORIA-SISTEMA-LEDGER.md`](MELHORIA-SISTEMA-LEDGER.md). A ordem de banco fica exclusivamente em [`../supabase/migrations.manifest.json`](../supabase/migrations.manifest.json) e no [`runbook-migrations.md`](runbook-migrations.md).

## Verificação local reproduzível

```powershell
npm test
Push-Location worker
npx vitest run
npm run typecheck
Pop-Location
npx tsc -b --pretty false
npm run lint
npm run build
npm run test:migrations
python tools/test_quality_parity.py
npm run prontidao
```

`npm run prontidao` deve ser executado sem `--ciclo` nesta rodada. Vermelho em evidência externa não invalida o verde local; significa que o ambiente real ainda precisa de validação autorizada e atual.

## Limites desta rodada

Nenhum canário, capítulo, cena, livro ou prosa literária foi gerado. Nenhum push, deploy, PR, SQL remoto, alteração de dados reais ou uso de provedor com custo foi realizado. O worker observado remotamente ainda executava o commit `4ad5af2`, anterior às melhorias locais; atualizar esse processo exige ação operacional fora deste checkout.
