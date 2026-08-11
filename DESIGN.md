---
name: Atelier de Livros
description: Uma mesa editorial digital de papel, tinta e bronze.
colors:
  paper: "hsl(40 33% 98%)"
  paper-raised: "hsl(40 33% 99%)"
  ink: "hsl(30 10% 12%)"
  bronze: "hsl(22 64% 42%)"
  linen: "hsl(36 20% 92%)"
  muted-ink: "hsl(30 8% 38%)"
  hairline: "hsl(34 18% 85%)"
  danger: "hsl(0 72% 42%)"
typography:
  display:
    fontFamily: "Fraunces Variable, Fraunces, Georgia, serif"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1.2
  body:
    fontFamily: "Inter Variable, Inter, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Inter Variable, Inter, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.25
rounded:
  sm: "calc(0.65rem - 4px)"
  md: "calc(0.65rem - 2px)"
  lg: "0.65rem"
spacing:
  compact: "0.5rem"
  control: "0.75rem"
  section: "2rem"
components:
  button-primary:
    backgroundColor: "{colors.bronze}"
    textColor: "{colors.paper}"
    rounded: "{rounded.md}"
    height: "2.5rem"
    padding: "0.5rem 1rem"
  card:
    backgroundColor: "{colors.paper-raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "1.5rem"
---

# Design System: Atelier de Livros

## Overview

**Creative North Star: "A Mesa do Editor"**

O sistema visual transforma a identidade incumbente de papel, tinta e bronze em uma superfície de trabalho calma e rigorosa. A expressividade vem da tipografia editorial e da raridade do bronze; a estrutura permanece previsível para que estado, próxima ação e evidência sejam lidos sem esforço.

Este é um produto de operação nas superfícies de gestão e um produto de leitura no Leitor. A interface evita tanto a estética genérica de dashboard quanto o excesso ornamental: hierarquia, proximidade, regras finas e mudanças discretas de superfície fazem o trabalho que uma coleção de cards ou efeitos decorativos faria pior.

**Key Characteristics:** editorial sem nostalgia cenográfica; bronze reservado a ação e seleção; densidade estável; detalhes técnicos progressivos; dados tabulares alinhados; foco sempre visível.

## Colors

A paleta combina papel quente, tinta quase preta, linho para camadas secundárias e bronze como único acento de ação.

### Primary

- **Bronze de oficina:** conduz ações primárias, seleção atual, foco e estados que pedem atenção.

### Neutral

- **Papel:** fundo contínuo de leitura e trabalho.
- **Papel elevado:** superfícies que precisam se separar do plano principal.
- **Tinta:** texto principal e ícones de alta prioridade.
- **Tinta suave:** metadados e explicações secundárias que ainda precisam atender contraste AA.
- **Linho:** controles secundários, navegação e agrupamentos discretos.
- **Filete:** divisores e contornos estruturais.

**The Bronze Is a Decision Rule.** Bronze indica ação, seleção ou foco; nunca é preenchimento decorativo.

## Typography

**Display Font:** Fraunces Variable, com Georgia como fallback.

**Body Font:** Inter Variable, com system-ui como fallback.

**Character:** Fraunces dá autoridade editorial a títulos e nomes de obras; Inter mantém controles, estados e dados inequívocos. A serifada não entra em labels, botões ou métricas.

### Hierarchy

- **Display** (600, 1.875rem, 1.2): título principal de cada superfície.
- **Headline** (600, 1.5rem, 1.25): seções de primeiro nível e títulos de cards somente quando o conteúdo realmente funciona como unidade.
- **Title** (600, 1rem, 1.35): projetos, painéis e disclosures.
- **Body** (400, 0.875–1rem, 1.5): instrução e conteúdo operacional; prosa longa fica entre 65 e 75 caracteres por linha.
- **Label** (500, 0.75rem, 1.25): estados, metadados e controles compactos; caixa alta é reservada a códigos ou sinais realmente técnicos.

**The Two Voices Rule.** Fraunces nomeia o trabalho; Inter permite realizá-lo.

## Layout

A aplicação usa navegação lateral estável de 16rem, cabeçalho utilitário e conteúdo central com largura máxima por superfície. Em desktop, o percurso é estado → próxima ação → evidências → controles. Seções relacionadas usam proximidade antes de contornos; intervalos internos são compactos e separações entre decisões são generosas.

Dashboard privilegia a ação principal e o portfólio, deixando métricas de contexto em segundo plano. Novo Projeto organiza decisão autoral, diagnóstico técnico, resumo e confirmação como etapas distintas. Projeto mantém o estado e a próxima ação acima das tabs. O Leitor usa coluna de 65–75 caracteres e, quando houver largura, duas páginas equilibradas com vinco discreto.

Não há diretriz nova para viewports abaixo de 1024px nesta rodada.

## Elevation & Depth

O sistema é plano por padrão. Contorno e mudança tonal criam separação; sombra suave aparece apenas em menus, overlays ou resposta de hover que precisa comunicar elevação.

**The Flat Desk Rule.** Conteúdo em repouso não flutua; profundidade responde a estado ou sobreposição.

## Shapes

Cantos moderadamente arredondados preservam o aspecto tátil sem transformar cada bloco em cápsula. Contornos são finos; badges podem ser compactos, mas ações usam retângulos reconhecíveis. O vinco do leitor e os filetes editoriais são linhas de um pixel.

## Components

### Buttons

- **Shape:** cantos moderados, altura mínima de 2.5rem e texto Inter de peso médio.
- **Primary:** bronze sobre papel claro; apenas uma ação dominante por região.
- **Hover / Focus:** mudança tonal breve e anel de foco de dois pixels com offset; foco não depende apenas de cor.
- **Secondary / Ghost:** linho ou transparência para ações reversíveis e utilitárias.

### Cards / Containers

- **Corner Style:** raio editorial moderado.
- **Background:** papel elevado somente quando a unidade tem ação ou navegação própria.
- **Shadow Strategy:** sem sombra em repouso; elevação curta no hover de elementos navegáveis.
- **Border:** filete de um pixel.
- **Internal Padding:** 1rem em itens densos; 1.5rem em painéis de decisão.

### Inputs / Fields

- **Style:** fundo de papel, filete e altura consistente com botões.
- **Focus:** anel bronze visível com offset.
- **Error / Disabled:** erro nomeia o problema e a recuperação; disabled reduz ênfase sem destruir legibilidade.

### Navigation

A navegação lateral usa ícones Lucide de traço consistente e labels Inter. O item atual combina camada bronze muito clara e texto bronze; hover usa linho. Tabs precisam indicar seleção além de sombra e manter rolagem/overflow controlados em desktop estreito.

### Operational State

Estado operacional apresenta rótulo humano, consequência e próxima ação. Prontidão local, produção, autorização e release nunca compartilham um rótulo agregado que sugira equivalência.

## Do's and Don'ts

### Do:

- **Do** mostrar a decisão principal antes de métricas e detalhes de implementação.
- **Do** usar disclosure para logs, hashes e explicações técnicas secundárias.
- **Do** manter estados, números e progresso com algarismos tabulares e linguagem consistente.
- **Do** fornecer hover, foco, active, disabled, loading, error e empty state aos controles relevantes.

### Don't:

- **Don't** redesenhar a aplicação como landing page ou dashboard SaaS intercambiável.
- **Don't** usar gradientes decorativos, glassmorphism, halos, métricas sem consequência ou coleções de cards equivalentes.
- **Don't** esconder menus essenciais até o hover nem usar um `div` clicável sem semântica de link ou botão.
- **Don't** expor nomes internos do worker quando uma consequência compreensível puder orientar a decisão.
