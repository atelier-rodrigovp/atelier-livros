# Gauntlet Engine V2 — grafo, contratos e ownership

## Escopo e baseline

Este documento é o mapa público de execução do Gauntlet de incrementos da
Engine V2. Ele não é um veredito. O baseline inspecionado é
`origin/master@9d0d272e898aa737a7a36fd8876eb015c06805ca`; no início da inspeção,
`HEAD`, `master` e `origin/master` apontavam para o mesmo objeto e o worktree
estava limpo.

Restrições do supervisor documental:

- não editar código funcional;
- não avaliar o próprio trabalho;
- não marcar um nó como aprovado sem duas críticas frescas, independentes e
  imutáveis entre si;
- registrar evidência reproduzível, sem raciocínio privado;
- manter contratos aditivos e compatíveis com o caminho V2 existente.

## Barra imutável por nó

Um nó somente pode passar de `em_critica` para `aprovado` quando, sobre o mesmo
SHA e sem alteração de arquivos entre pareceres:

1. dois críticos independentes, que não sejam o builder nem o supervisor,
   emitirem `IMPRESSED`;
2. cada nota for maior ou igual a 95/100;
3. não houver blocker aberto;
4. todos os testes declarados para o nó estiverem verdes;
5. comandos, saídas, evidências e timestamps estiverem no ledger;
6. a lacuna residual estiver explícita, inclusive quando for `nenhuma`.

Placar obrigatório de cada crítica:

| Dimensão | Pontos |
|---|---:|
| completude | 20 |
| arquitetura | 15 |
| compatibilidade | 10 |
| evidência | 10 |
| testes e falsos positivos | 15 |
| persistência e segurança | 10 |
| UX e observabilidade | 10 |
| operação e rollback | 10 |
| **total** | **100** |

Blockers absolutos: autoavaliação; incremento desconectado do pipeline; UI que
afirma estado não comprovado; migração destrutiva ou sem RLS; regressão; gate
sem calibração; contradição bloqueante com menos de duas evidências; rewrite
silencioso; pairwise sem executar as duas ordens; modelo ou skill hardcoded;
teste tautológico; SQL requerido ainda não aplicado; CI, deploy, worker, smoke
ou worktree exigidos e ainda pendentes.

## Grafo de dependências

```mermaid
flowchart TD
  N0["N0 · baseline"] --> N1["N1 · schemas e contratos"]
  N1 --> N2["N2 · grafo temporal"]
  N2 --> N3["N3 · 19 inconsistências"]
  N1 --> N4["N4 · variância de ritmo + 5 tiques"]
  N4 --> N5["N5 · contribuição/deleção · 12 classes"]
  N1 --> N6["N6 · 15 operações cirúrgicas"]
  N6 --> N7["N7 · pairwise A/B + B/A"]
  N1 --> N8["N8 · persona em 5 camadas"]
  N8 --> N9["N9 · mapa-diferenciacao/v1 pré-outline"]
  N1 --> N10["N10 · fact-check externo · 10 etapas"]
  N3 --> N11["N11 · integração no pipeline"]
  N5 --> N11
  N7 --> N11
  N9 --> N11
  N10 --> N11
  N11 --> N12["N12 · persistência"]
  N11 --> N13["N13 · UI e observabilidade"]
  N12 --> N14["N14 · smoothing/calibração transversal"]
  N13 --> N14
  N14 --> N15["N15 · Supabase"]
  N14 --> N16["N16 · CI e Git"]
  N15 --> N17["N17 · front + worker no mesmo SHA"]
  N16 --> N17
  N17 --> N18["N18 · smoke final"]
```

N11 só abre quando N2, N3, N4, N5, N6, N7, N8, N9 e N10 estiverem aprovados;
as arestas compactadas no desenho não dispensam esses nove predecessores. N14
só abre com N12 e N13 aprovados. N17 só abre com N15 e N16 aprovados.

## Inventário de pontos de extensão do baseline

| Seam existente | Evidência no baseline | Uso recomendado |
|---|---|---|
| tipos V2 | `worker/src/v2/tipos.ts` exporta papéis, contratos, specs, pareceres, runs, estado e gates | importar contratos comuns; não duplicar shapes |
| tarefas de papel | `worker/src/v2/tarefas.ts` centraliza prompts por papel | N11 acrescenta instruções já estruturadas; builders não editam este arquivo |
| execução de papel | `worker/src/v2/papeis.ts` + `provedor.ts` | injeção de modelo/skill/config; proibir hardcode nos incrementos |
| orquestração | `worker/src/v2/pipeline.ts::escreverCapitulo` | único ponto de ligação em N11, após aprovação dos módulos puros |
| gates | `worker/src/v2/gates.ts::rodarGatesCapitulo` | adaptar resultados calibrados; não rebaixar gates universais |
| estado canônico | `worker/src/v2/gravador.ts` e `persistencia.ts` | N12 grava envelopes versionados e hash-bound |
| histórico | `engine_runs`, `engine_reviews`, `engine_eventos_v2` | fatos append-only; correções geram novos eventos |
| fila | `worker/src/jobs.ts::executarJob` e loops de `worker/src/index.ts` | N11/N17 ligam jobs sem criar segundo scheduler |
| leitura web | `src/lib/engineV2.ts` | N13 projeta dados reais; ausência/erro não vira sucesso |
| painel | `src/components/EngineV2Panel.tsx` | N13 exibe origem, versão, status e lacuna |
| migrations | `supabase/engine_v2*.sql` | N15 somente aditivo, idempotente, RLS e rollback documentado |
| prontidão | `worker/scripts/prontidao.ts` e testes de release/evidência | N16 agrega provas, fingerprints e falhas fechadas |

## Contrato N1 recomendado aos builders

Os módulos novos devem compartilhar um único contrato em
`worker/src/v2/incrementos/contratos.ts`, acompanhado por
`contratos.test.ts`. O arquivo é propriedade exclusiva de N1 até o merge do
contrato. Mudanças posteriores exigem nova rodada crítica de todos os nós que o
consomem.

### Envelope comum

```ts
type EstadoArtefato = "rascunho" | "valido" | "bloqueado" | "falha";

interface FonteHash {
  tipo: "capitulo" | "ficha" | "fundacao" | "briefing" | "fonte_externa" | "config";
  referencia: string;
  hash: string; // sha256, 64 hex
}

interface EvidenciaIncremento {
  id: string;
  classe: string;
  referencia: string;
  trecho?: string;
  fonte_hash: string;
  coletada_em: string;
}

interface ArtefatoIncremento<TSchema extends string, TPayload> {
  schema: TSchema;
  id: string;
  project_id: string;
  edition_id?: string | null;
  capitulo?: number | null;
  run_id: string;
  estado: EstadoArtefato;
  entradas: FonteHash[];
  payload: TPayload;
  evidencias: EvidenciaIncremento[];
  criado_em: string;
}
```

Regras invariantes: schema discriminado e versionado; UUIDs válidos; hashes
obrigatórios para toda entrada decisória; timestamp ISO; artefato bloqueado
expõe causas; payload não contém segredo nem manuscrito integral; parser rejeita
campo decisório desconhecido; serialização canônica precede o hash.

### Famílias fechadas

| Capacidade | Schema | Cardinalidade/contrato mínimo |
|---|---|---|
| grafo temporal | `grafo-temporal/v1` | nós, arestas tipadas, intervalo/ordem, origem e confiança; ciclo impossível vira achado |
| inconsistências | `inconsistencias/v1` | IDs estáveis `INC-01` a `INC-19`; N3 liga cada ID ao rótulo normativo sem renumerar |
| ritmo | `ritmo-variancia/v1` | janelas, métricas, amostra mínima, baseline, desvio e calibração |
| tiques | `tiques-novos/v1` | exatamente cinco IDs normativos, ocorrências localizadas e denominador |
| contribuição/deleção | `contribuicao-delecao/v1` | IDs `DEL-01` a `DEL-12`, trecho, efeito, risco de remoção e operação sugerida |
| operações | `operacoes-cirurgicas/v1` | IDs `OP-01` a `OP-15`, pré/pós-condição, span, patch proposto e hashes before/after |
| pairwise | `pairwise/v1` | duas execuções obrigatórias: A/B e B/A; vencedor por ordem, bias, piso e agregado inconclusivo possível |
| persona | `persona-resolvida/v1` | camadas `autor > pseudonimo > serie > projeto > cena`, proveniência e conflitos explícitos |
| diferenciação | `mapa-diferenciacao/v1` | produzido antes do outline; eixos, vizinhos, sobreposições, lacunas, decisões e hash das fontes |
| fact-check | `factcheck-externo/v1` | etapas estáveis `FC-01` a `FC-10`, claim, fonte, captura, data, suporte/contradição e incerteza |

### Resultados bloqueantes e mutações

```ts
interface AchadoIncremento {
  id: string;
  classe: string;
  severidade: "info" | "aviso" | "bloqueante";
  mensagem: string;
  evidencias: EvidenciaIncremento[];
  calibracao_id?: string;
  falso_positivo?: { disposicao: string; evidencia: EvidenciaIncremento[] };
}

interface PropostaMutacao {
  operacao_id: `OP-${string}`;
  alvo: { caminho: string; inicio: number; fim: number; hash_antes: string };
  substituicao: string;
  hash_depois: string;
  autorizacao: "proposta" | "aprovada";
  reversivel: true;
}
```

Contradição bloqueante exige no mínimo duas evidências independentes. Nenhuma
`PropostaMutacao` pode ser aplicada implicitamente: o padrão é `proposta`, e a
gravação precisa preservar before/after e rollback. Gate sem `calibracao_id`
falha fechado. Pairwise sem as duas ordens é inválido, não “inconclusivo”.

### Configuração injetada

Cada serviço recebe `{ contrato, modelo, skill, thresholds, clock }` por
dependência. IDs de modelo e caminhos de skill não aparecem nos módulos de
domínio. O pipeline resolve a configuração pelos mecanismos V2 existentes e a
inclui em `FonteHash(tipo="config")`.

## Ownership sem colisão

| Nó | Dono exclusivo enquanto ativo | Arquivos permitidos/propostos | Arquivos compartilhados proibidos até N11 |
|---|---|---|---|
| N0 | supervisor | somente os três ledgers | todos os funcionais |
| N1 | contratos | `worker/src/v2/incrementos/contratos.ts`, teste e fixtures de contrato | `tipos.ts`, `pipeline.ts`, `tarefas.ts` |
| N2 | temporal | `incrementos/grafo-temporal.ts`, teste/fixtures | pipeline/persistência/UI |
| N3 | inconsistências | `incrementos/inconsistencias.ts`, teste/fixtures | idem |
| N4 | ritmo | `incrementos/ritmo-tiques.ts`, teste/fixtures | idem |
| N5 | contribuição | `incrementos/contribuicao.ts`, teste/fixtures | idem |
| N6 | operações | `incrementos/operacoes.ts`, teste/fixtures | idem |
| N7 | pairwise | `incrementos/pairwise.ts`, teste/fixtures | idem |
| N8 | persona | `incrementos/persona.ts`, teste/fixtures | idem |
| N9 | diferenciação | `incrementos/diferenciacao.ts`, teste/fixtures | idem |
| N10 | fact-check | `incrementos/factcheck.ts`, teste/fixtures | idem |
| N11 | integrador worker | `pipeline.ts`, `tarefas.ts`, adaptador `incrementos/integracao.ts`, testes de integração | builders N2–N10 congelados |
| N12 | persistência | `persistencia.ts`, `gravador.ts`, adaptador/testes; migration apenas preparada | UI e pipeline |
| N13 | frontend | `src/lib/engineV2.ts`, `EngineV2Panel.tsx` e testes | worker e SQL |
| N14 | smoothing | `incrementos/smoothing.ts`, calibração/fixtures/testes e ajustes explicitamente atribuídos | nenhum arquivo sem handoff |
| N15 | banco | nova migration SQL aditiva e testes RLS/rollback | TypeScript funcional |
| N16 | release | prontidão, CI, fingerprints e testes | módulos de domínio |
| N17 | operador | nenhuma mudança funcional; alinhar front/worker/DB no mesmo SHA | código congelado |
| N18 | operador de smoke | evidências de smoke somente | todo código congelado |

Toda exceção de ownership entra no ledger antes do primeiro edit e requer
handoff explícito. O integrador nunca recebe mudanças silenciosas durante as
duas críticas do mesmo nó.

## Barra específica N0/N1

- N0 entrega SHA, igualdade das refs, limpeza inicial, inventário de seams e
  comandos públicos.
- N1 entrega schemas discriminados, cardinalidades fechadas, invariantes de
  hash/proveniência, política de bloqueio/mutação, injeção de configuração,
  ownership e testes de contrato propostos.
- Ambos estão apenas `pronto_para_critica`; aprovação depende integralmente da
  barra imutável e de críticos externos.

## Checkpoint público dos builders — 2026-08-11

Os commits abaixo são ancestrais do HEAD `8e8c1ae`. Resultado de builder e
teste verde tornam o nó elegível para crítica; não constituem aprovação.

| Nós | Commit | Mudança pública | Testes reportados | Estado do Gauntlet |
|---|---|---|---|---|
| N2/N3 | `d5f6c04` | grafo temporal e taxonomia de inconsistências; 4 arquivos, 597 inserções | 13 | `pronto_para_critica` |
| N4/N5 | `8ed520e` | ritmo, cinco tiques, contribuição e ligação a sinais/editor; 11 arquivos | 16 focais | `pronto_para_critica` |
| N6/N7 | `3c30596` | operações cirúrgicas e pairwise; 4 arquivos, 767 inserções | 13 focais; 1.029 V2 | `pronto_para_critica` |
| N8/N9 | `aeb07bb` | persona persistente e mapa de diferenciação; 4 arquivos, 491 inserções | 15 focais | `pronto_para_critica` |
| N10 | `8e8c1ae` | fact-check externo configurável; 2 arquivos, 459 inserções | 5 focais | `pronto_para_critica` |
| N15 (preparação) | `51fe65c` + `c15e813` | migration aditiva, manifesto, runbook e teste; correção do contrato de evidência | `npm run test:migrations` | `preparacao_pronta_para_critica` |

N15 continua com a dependência formal de N14 e não autoriza aplicação remota.
N4/N5 já tocaram `integracao.ts`, `revisor.ts`, `sinais.ts` e `tarefas.ts`; N11
deve tratar esses edits como entrada explícita de integração, conferir o
pipeline fim a fim e impedir uma segunda ligação concorrente. N11 permanece
bloqueado até as críticas exigidas dos predecessores e o congelamento do mesmo
SHA/conjunto de arquivos.
