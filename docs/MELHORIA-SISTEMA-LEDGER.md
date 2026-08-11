# Ledger de melhoria do sistema

## Objetivo e limites

Aprimorar substancialmente arquitetura, confiabilidade, manutenibilidade e experiência desktop do Atelier de Livros, preservando as garantias da Engine V2. A rodada proibiu geração literária, relaxamento de gates, SQL remoto, alteração de dados reais, push, deploy, PR e trabalho dedicado a mobile.

## Baseline — 2026-08-11

- Git: branch `plano-2026-08-05`, HEAD inicial `4ad5af2875eb77002117e1103ae7b755214bfd68`, upstream `origin/plano-2026-08-05`, quatro commits à frente e árvore limpa.
- Instruções: `CLAUDE.md` e `README.md` lidos integralmente; nenhum `AGENTS.md` aplicável fora de dependências.
- Raiz: 140 arquivos/1.840 testes verdes; worker independente: 119 arquivos/1.607 testes verdes.
- Typechecks raiz/worker, build e paridade TS/Python verdes; lint com zero erros e três warnings de Fast Refresh.
- Bundle JS inicial: 374,73 KB gzip em um arquivo, com warning acima de 500 KB minificados.
- Prontidão sem ciclo: núcleo local verde; evidências externas caducas, prova literária ausente e certificado final ausente.

## Grafo executado

`G0 → {G1, G2, G3}; G3 → {G4, G5}; {G1…G5} → G6 → QA adversarial → commits/ledger.`

- CEO decisor: agente raiz.
- Supervisor técnico: dependências, ownership, aceite e consolidação.
- Especialistas, em ondas de no máximo dois: Engine/confiabilidade; Dados/migrations/segurança; Produto/UI desktop; Frontend/acessibilidade/performance; QA adversarial.
- Revisores diferentes dos implementadores rejeitaram versões iniciais de publicação, manifesto, Projeto/Leitor e contratos; cada finding P0/P1 foi corrigido antes do commit.

## Decisões e mudanças

### G1 — Engine e confiabilidade

- Publicação EPUB passou a falhar fechada: retorno não zero do builder/validador impede upload e promoção; EPUB stale é removido; total canônico ausente, mestre extra/reordenado, metatexto, skill drift e divergência entre evidência e bytes bloqueiam a transação.
- Snapshot byte a byte fecha a janela TOCTOU e a promoção continua idempotente.
- Gate, evidência, transação, snapshot e adaptador Supabase têm fronteiras separadas; a lógica pura é testável sem credenciais.
- Payloads da fila e progresso persistido ganharam decoders/tipos discriminados e leituras de progresso falham fechadas com retry estruturado.
- Todo retorno de `claim_job`, inclusive para jobs exclusivos V2, é decodificado antes do roteamento; o poller captura falhas assíncronas, aguarda o tick em voo e as encaminha como erro de infraestrutura.
- Linhas com `any` em `worker/src/jobs.ts`: **40 → 11** (−72,5%).

### G2 — Dados e setup

- `supabase/migrations.manifest.json` classifica os 11 SQLs exatamente uma vez: dez `APLICAR` e `producao.sql` como único `PULAR` opcional.
- DAG e ordem determinística incluem reliability e todas as evoluções V2; órfão, duplicata, ciclo, dependência/aresta crítica ausente e bootstrap dependente de opcional falham.
- README, `SETUP-CREDENCIAIS.md` e `docs/runbook-migrations.md` concordam. Nenhum SQL foi aplicado.

### G3–G5 — Produto, UI, acessibilidade e performance desktop

- `PRODUCT.md`, `DESIGN.md` e sidecar Impeccable formalizam “A Mesa do Editor”, modos OPERATE/READ e identidade papel/tinta/bronze.
- Dashboard: ação principal, portfólio, operação e empty state têm hierarquia; cards são links reais e menu é descobrível.
- Novo Projeto: decisão autoral separada do diagnóstico técnico, progressão/resumo/confirmação mais claros e aprovação explícita preservada.
- Projeto: overview tipado extraído; hierarquia estado → próxima ação → evidências → controles; prontidão local, produção, autorização e release separados; detalhes técnicos em disclosure; CTA navega honestamente e respeita gate V2.
- Observabilidade prioriza falhas acionáveis; Laboratório declara escopo técnico e não executa avaliação.
- Leitor desktop: coluna/dupla página recalibradas, contraste AA inclusive sépia, rules ≥3:1, labels, foco, sumário desmontado quando fechado, retorno de foco, Escape contextual e movimento reduzido.
- Rotas pesadas são lazy-loaded e vendors separados. Bundle JS inicial gzip: **374,73 → 175,06 KB** (−53,3%, abaixo da meta de 220 KB), sem elevar limite nem ocultar warning. Projeto, Leitor, Laboratório e Vendas permanecem chunks lazy.

### G6 — documentação e prontidão

- [`ESTADO-LOCAL.md`](ESTADO-LOCAL.md) é a fonte curta do checkout; o manifesto é a fonte de verdade do banco.
- README descreve deploy sem executá-lo e separa verde local de evidência externa.
- CI inclui o validador local de migrations.

## Evidências finais

- `npm test`: **144 arquivos, 1.890 testes**, zero falhas e zero pulos.
- `worker/ && npx vitest run`: **122 arquivos, 1.654 testes**, zero falhas e zero pulos.
- Typecheck raiz e worker: verdes.
- ESLint: zero erros; três warnings Fast Refresh preexistentes e visíveis.
- Build: verde, 2.543 módulos; sem warning de chunk; JS inicial 175,06 KB gzip.
- `npm run test:migrations`: 17/17 testes; manifesto válido com 11 SQLs e aplicação transacional exigida por arquivo.
- `python tools/test_quality_parity.py`: verde em todos os casos listados.
- Detector Impeccable consolidado: zero findings críticos; um warning de fonte incumbente/documentada e advisories de escala/cor.
- `npm run prontidao`, sem ciclo: 1.890 testes raiz e 1.654 worker; implementação/regressão/integração mock/corpus aprovados. Migrações remotas, integração real, UI autenticada, provedor real e papéis reais não comprovados; worker ativo ainda em `4ad5af2`; pre-canary e produção bloqueados; prova literária não executada; certificado ausente.
- Screenshots do shell público registrados em 1280×720, 1440×900 e 1920×1080. Superfícies autenticadas não foram capturadas por falta de sessão, sem contornar o login.

## Commits locais

1. `479ec03` — `perf(web): divide rotas e reduz bundle inicial`
2. `f315d5c` — `docs(product): formaliza verdade e sistema editorial`
3. `adb97ae` — `feat(db): manifesta ordem canonica das migrations`
4. `6b5623f` — `fix(worker): fecha gate de publicacao EPUB`
5. `af86e5d` — `feat(ui): reforca operacao desktop e acessibilidade`
6. `e51ba25` — `feat(ui): reorganiza mesa editorial e novo projeto`
7. `6151ee7` — `refactor(worker): tipa contratos da fila e progresso`
8. `b397609` — `feat(ui): clarifica projeto e leitura desktop`
9. `a4b518b` — `refactor(worker): isola adaptador de storage da publicacao`
10. `0feda91` — `fix(worker): fecha falhas nas fronteiras do poller`
11. `f07d343` — `docs(db): exige migrations transacionais por arquivo`
12. Commit final de documentação — o commit que contém esta linha; consultar `git log -1`.

## Riscos residuais e ações autorizadas separadamente

- Atualizar/reiniciar o worker real para o SHA atual e refazer evidências externas.
- Aplicar migrations, validar integração real/UI autenticada/provedor/papéis, emitir certificado, executar canários/prova literária, fazer push/deploy/PR: tudo permanece pendente e exige autorização explícita.
- Restam 11 ocorrências de `any` em `jobs.ts`; removê-las envolve fronteiras legadas de maior risco e deve ser um pacote próprio.
- O mega-componente Projeto diminuiu acoplamento com o overview, mas ainda merece decomposição incremental orientada por consumidores reais.
- Screenshots autenticados de Dashboard, Projeto e Leitor nos três viewports continuam pendentes.

## Confirmação de verdade

Zero canários, capítulos, cenas, livros ou prosa literária foram gerados. Zero push, deploy, PR, SQL remoto ou alteração de dados reais foi realizado. Nenhum gate, cota, piso, contrato editorial ou pin de modelo foi afrouxado.
