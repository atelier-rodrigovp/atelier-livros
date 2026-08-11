# Ledger de melhoria do sistema

## Objetivo

Aprimorar a arquitetura, a confiabilidade, a manutenibilidade e a experiência desktop do Atelier de Livros, preservando integralmente as garantias da Engine V2.

## Restrições desta rodada

- Não executar canários, capítulos, cenas, amostras de voz, livros ou qualquer geração de prosa literária.
- Não alterar cotas, gates, pisos, contratos editoriais ou pins para obter resultado verde.
- Não aplicar SQL remoto, alterar dados reais, fazer push, deploy ou abrir pull request.
- Não investir em navegação, breakpoints, auditoria ou screenshots mobile; a validação visual cobre somente desktop em 1280×720, 1440×900 e 1920×1080.
- Não fabricar evidência externa, prontidão de produção ou certificado de release.
- Preservar alterações preexistentes e usar commits locais atômicos.

## Baseline — 2026-08-11

- Git: branch `plano-2026-08-05`, HEAD `4ad5af2875eb77002117e1103ae7b755214bfd68`, upstream `origin/plano-2026-08-05`, quatro commits à frente e working tree inicialmente limpo.
- Instruções: `CLAUDE.md` e `README.md` lidos integralmente; não existe `AGENTS.md` aplicável fora de dependências.
- `npm test`: aprovado — 140 arquivos, 1.840 testes, zero falhas e zero pulos.
- `cd worker && npx vitest run`: aprovado — 119 arquivos, 1.607 testes, zero falhas e zero pulos.
- Typecheck raiz (`npx tsc -b --pretty false`): aprovado.
- Typecheck worker (`npm run typecheck`): aprovado.
- `npm run lint`: zero erros e três warnings de Fast Refresh.
- `npm run build`: aprovado; bundle inicial único com 1.324,59 KB minificado e 374,73 KB gzip, acima da meta de 220 KB gzip e com warning do Vite.
- `python tools/test_quality_parity.py`: aprovado; paridade TS/Python verde.
- `npm run prontidao` sem `--ciclo`: implementação local, regressão local, integração mock e corpus automático aprovados. A execução terminou com código 1 exclusivamente por quatro evidências externas caducas; integração real, UI autenticada, provedor real e papéis reais continuam não comprovados. Prova literária não executada e certificado final ausente.

## Grafo e dependências

`G0 → {G1, G2, G3}; G3 → {G4, G5}; {G1…G5} → G6 → revisão adversarial final → commits/ledger.`

- CEO decisor: agente raiz.
- Supervisor técnico: coordena ondas, ownership, critérios de aceite e consolidação.
- Onda 1: Engine/confiabilidade e Dados/migrations em paralelo.
- Ondas seguintes: Produto/UI desktop e Frontend/acessibilidade/performance em pacotes sem sobreposição.
- Revisão: agente diferente do implementador examina diff e evidências antes de cada commit.

## Decisões

### Lote 1 — aprovado

1. Fechar a fronteira de publicação EPUB hoje fail-open, remover evidências críticas presumidas como verdadeiras e caracterizar o comportamento antes da extração segura de `worker/src/jobs.ts`.
2. Criar manifesto/DAG canônico para todos os SQLs, verificador automatizado e documentação única de bootstrap, upgrade, validação e rollback, sem aplicar migrations.

Motivação: a publicação inválida e o bootstrap incompleto são riscos P0 independentes, comprovados em código e documentação.

## Commits

Ainda não realizados nesta rodada.

## Evidências por lote

As evidências, arquivos e resultados exatos serão acrescentados após validação e antes de cada commit.

## Pendências reais

- Reduzir `worker/src/jobs.ts` e os `any` das fronteiras priorizadas sem alterar contratos editoriais.
- Tornar migrations reproduzíveis e alinhar README/runbook.
- Criar `PRODUCT.md` e `DESIGN.md` a partir da verdade incumbente papel/tinta/bronze.
- Melhorar materialmente Dashboard, Novo Projeto, Projeto e Leitor no desktop.
- Corrigir acessibilidade, contraste sépia, foco e movimento reduzido.
- Lazy-load das rotas e bundle inicial gzip ≤ 220 KB, ou justificar tecnicamente se inalcançável.
- Consolidar documentação/CI, executar detector Impeccable e revisão adversarial final.
- Evidências externas permanecem fora do escopo autorizado e não comprovadas.
