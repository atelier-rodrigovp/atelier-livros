# Relatório público do supervisor — Gauntlet Engine V2

## Estado atual

N0 e N1 documentais estão `pronto_para_critica`. Não estão aprovados. Nenhuma
nota ou declaração `IMPRESSED` foi emitida pelo supervisor, e nenhuma crítica
independente foi registrada até este relatório.

Baseline: `origin/master@9d0d272e898aa737a7a36fd8876eb015c06805ca`.

Também estão `pronto_para_critica`, sem aprovação: N2, N3, N4, N5, N6, N7,
N8, N9 e N10. N15 tem apenas a preparação `pronto_para_critica`, ainda
condicionada a N14 e sem aplicação remota. N11–N14 e N16–N18 permanecem
bloqueados pelas dependências do grafo.

## Evidências reproduzíveis coletadas

| Comando | Resultado relevante |
|---|---|
| `git rev-parse HEAD master origin/master` | as três refs retornaram o SHA completo do baseline |
| `git status --short --branch` | branch `codex/engine-v2-gauntlet-literario`, sem arquivos listados no início da inspeção |
| `git ls-tree -r --name-only origin/master` | confirmou módulos V2, migrations, UI, testes e scripts de prontidão existentes |
| `git show origin/master:package.json` | `test` usa Vitest; `build` usa TypeScript + Vite; `prontidao` chama o script do worker |
| inspeção de exports/imports V2 | confirmou tipos centrais, pipeline único, persistência, gravador, gates, tarefas e ledger |

Fatos arquiteturais observados:

- `worker/src/v2/pipeline.ts::escreverCapitulo` já coordena ficha, contexto,
  escrita, revisão, cascata, auditoria, conformidade, idioma, memória e gravação;
- `worker/src/v2/tipos.ts` é o vocabulário compartilhado atual;
- `worker/src/v2/persistencia.ts` e `gravador.ts` separam acesso persistente da
  transição do estado canônico;
- `supabase/engine_v2.sql` usa tabelas de runs, reviews, specs e snapshot com
  RLS; `engine_v2_historico.sql` acrescenta fatos append-only e congela runs
  concluídos/reviews;
- `src/lib/engineV2.ts` e `EngineV2Panel.tsx` são os consumidores naturais de
  projeções reais da engine;
- a fila existente passa por `worker/src/jobs.ts` e `worker/src/index.ts`, então
  um scheduler paralelo seria uma duplicação perigosa.

## Decisões documentais N1

1. Um envelope versionado e hash-bound é comum às dez capacidades.
2. Cardinalidades normativas são conjuntos fechados e IDs estáveis: 19
   inconsistências, 15 operações, 12 classes de contribuição/deleção, cinco
   tiques e dez etapas de fact-check.
3. Persona resolve precedência em cinco camadas:
   `autor > pseudônimo > série > projeto > cena`.
4. `mapa-diferenciacao/v1` é pré-condição do outline, não relatório posterior.
5. Pairwise inválido sem A/B e B/A; divergência pode resultar em inconclusivo,
   mas uma ordem ausente não pode.
6. Contradição bloqueante requer duas evidências independentes.
7. Operação cirúrgica gera proposta reversível; rewrite silencioso é proibido.
8. Gates carregam calibração e falham fechados na ausência dela.
9. Modelo, skill, thresholds e clock entram por dependência; nenhum módulo de
   domínio escolhe modelo/skill por literal.
10. Persistência é aditiva, com RLS, trilha append-only, hashes e rollback; a UI
    nunca transforma ausência, erro ou dado não aplicado em sucesso.

## Interfaces recomendadas aos builders

- importar de um único `incrementos/contratos.ts`; não criar versões locais dos
  mesmos shapes;
- expor módulos puros que retornam `ArtefatoIncremento` e `AchadoIncremento`;
- receber configuração injetada e clock testável;
- usar fixtures adversariais e testes de mutação, além do happy path;
- não tocar `pipeline.ts`, `tarefas.ts`, persistência, UI ou SQL durante N2–N10;
- entregar ao integrador N11 adaptadores pequenos, schemas e casos de erro;
- congelar arquivos e SHA durante as duas críticas de cada nó.

## Próxima ação permitida pelo grafo

Submeter N0–N10 e a preparação N15 a críticos independentes nos respectivos
commits, preservando o mesmo conjunto de arquivos entre as duas críticas. A
integração N11 só pode começar quando todos os predecessores satisfizerem a
barra. A preparação N15 não antecipa N14 e não autoriza SQL remoto.

O ledger JSON é a fonte estruturada de rodadas; o grafo Markdown contém o
contrato completo e as fronteiras de arquivos. Este relatório resume evidências
públicas e não substitui parecer crítico.

## Entregas de builders registradas

| Nós | Commit(s) | Evidência de teste recebida | Lacuna antes de avançar |
|---|---|---|---|
| N2/N3 | `d5f6c04` | 13 testes | duas críticas; integração N11 |
| N4/N5 | `8ed520e` | 16 focais | duas críticas; reconciliar sinais/editor em N11 |
| N6/N7 | `3c30596` | 13 focais e 1.029 V2 | duas críticas; integração N11 |
| N8/N9 | `aeb07bb` | 15 focais | duas críticas; ligação pre-outline em N11 |
| N10 | `8e8c1ae` | 5 focais | duas críticas; integração N11 |
| N15 preparação | `51fe65c`, `c15e813` | `npm run test:migrations`: 12 migrations; aditiva, indexada e com RLS | N14, duas críticas, freeze e aplicação remota |

Todos os commits constavam como ancestrais do HEAD `8e8c1ae` na reconciliação.
Os números acima são evidência recebida dos builders, não repetição independente
nem parecer do supervisor.

O teste de migrations foi repetido localmente e passou. Na mesma verificação,
o worktree já continha edits concorrentes de integração, persistência e UI;
portanto nenhuma rodada crítica deve iniciar antes de commit e freeze explícito.
