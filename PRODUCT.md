# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

O usuário principal é um autor-editor operando uma oficina editorial pessoal no desktop. Ele precisa criar e acompanhar projetos, aprovar decisões autorais, compreender bloqueios e evidências da Engine V2 e preparar artefatos editoriais sem ser exposto desnecessariamente à mecânica interna do worker.

## Product Purpose

O Atelier de Livros coordena o ciclo editorial entre uma interface web, Supabase e um worker local. O produto organiza projetos, fila e estados de produção, documentos, edições, leitura, publicação e observabilidade. Nesta base, sucesso significa que o usuário sabe com clareza o estado atual, a próxima decisão e as evidências que sustentam cada avanço.

## Positioning

É uma ferramenta editorial autoral com governança explícita: a web nunca chama modelos diretamente, o worker trata o disco como verdade operacional e a Engine V2 separa autorização, execução, aprovação, publicação e release em estados verificáveis e fail-closed.

## Operating Context

- Uso primário em monitores desktop nas larguras 1280, 1440 e 1920 pixels.
- Dashboard para portfólio e estado operacional; Novo Projeto para decisões autorais e aprovação do briefing; Projeto para evidências, documentos, produção e publicação; Configurações e Observabilidade para decisões operacionais; Laboratório para regressão técnica; Leitor para leitura focada.
- A interface lê e grava dados no Supabase. O worker local reivindica jobs e sincroniza os resultados autorizados.
- Prontidão local, produção, autorização de projeto, release e prova literária são estados distintos e não podem ser inferidos uns dos outros.

## Capabilities and Constraints

- Duas engines coexistem: V1 legada e Engine V2, escolhidas por projeto em um único ponto de desvio.
- A Engine V2 preserva contratos versionados, hash binding, retomada, concorrência, gates universais e parecer persistido.
- Aprovação explícita é obrigatória antes de fundação ou escrita; controles ambíguos ou defaults silenciosos são incompatíveis com o produto.
- O Laboratório é uma ferramenta técnica, não o fluxo normal do autor.
- Mobile não é uma superfície de investimento nesta fase; melhorias são deliberadamente desktop-first.
- Evidências externas ausentes ou caducas permanecem não comprovadas. A interface não pode fabricar prontidão ou certificado.

## Brand Commitments

- Nome: Atelier de Livros.
- Identidade editorial incumbente: papel, tinta e bronze.
- Voz: séria, direta, autoral e honesta; controles usam verbos reconhecíveis pelo usuário e mensagens explicam problema e recuperação.
- A aplicação deve parecer uma mesa editorial de trabalho, não um dashboard SaaS genérico, uma landing page ou um console de engenharia exposto ao escritor.

## Evidence on Hand

- Código e testes locais do frontend, worker, SQL/RLS e Engine V2.
- Documentos arquiteturais em `docs/engine-v2/` e contratos versionados em `worker/skills-v2/`.
- Dados reais são apresentados somente quando retornados pelas fontes existentes; não há autorização para inventar projetos, métricas, testemunhos ou prontidão externa.

## Product Principles

1. Estado antes de detalhe: toda superfície operacional deve revelar situação, próxima ação e consequência antes da implementação subjacente.
2. Verdade verificável: ausência de evidência nunca é aprovação e estados externos nunca são inferidos do verde local.
3. Autoria protegida: decisões autorais são explícitas e separadas de diagnóstico técnico ou automação.
4. Complexidade progressiva: detalhes técnicos ficam disponíveis por disclosure, sem dominar o fluxo principal.
5. Identidade editorial funcional: papel, tinta e bronze orientam hierarquia e foco, sem decoração gratuita.

## Accessibility & Inclusion

As superfícies desktop devem atender WCAG AA, com nomes acessíveis, landmarks e headings corretos, operação por teclado, foco visível, contraste suficiente e feedback preservado quando `prefers-reduced-motion` estiver ativo.
