// Engine V2 — canário LONGO: um livro inteiro pelo caminho real, sem passar
// pela fila de jobs.
//
// POR QUE ESTE SCRIPT EXISTE, e o que ele NÃO é:
// A escrita de livro pelo worker (`executarEscritaV2`) exige certificado de
// release válido para o HEAD (`exigirReleaseAtual(..., "escrita")`), e o
// certificado cai a cada mudança de código ou de contrato — que é exatamente o
// que uma rodada de aprimoramento faz. A trava é fail-closed de propósito e não
// se contorna: quem produz a evidência que certifica o release é o canário.
// Este runner é esse canário, para um livro de N capítulos.
//
// A diferença para `v2-canario.ts` (canário curto, F10) é a FUNDAÇÃO: lá ela é
// um parse simplificado (só perfil/estrutura/fios), aqui é `gerarFundacaoV2` com
// o portão de qualidade, arco, bíblia, mapa de personagens e docs exigidos pelo
// contrato — a mesma que o job de fundação usa. Sem isso o canário não exercita
// nem o portão nem o briefing completo.
//
// O que continua diferente da produção, e está registrado no relatório:
//   - sem fila de jobs: sem escada de correção do worker (`correcao-fluxo.ts`),
//     sem `progresso` no banco, sem Storage;
//   - persistência isolada em disco (`DiscoPersistencia`), sem linha em
//     `projects` (o canário não é obra: é evidência).
//
// Uso (de worker/):
//   npx tsx scripts/v2-canario-livro.ts <skill> --caps 12 [--dir <dir>] [--completo]

import "dotenv/config";
import path from "node:path";
import { promises as fs } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { carregarContrato, lerOficioSkill } from "../src/v2/contrato.js";
import { DiscoPersistencia } from "../src/v2/persistencia.js";
import { Gravador } from "../src/v2/gravador.js";
import { mapaModelosDoAmbiente } from "../src/v2/config.js";
import { ProvedorClaudeCli } from "../src/v2/provedor.js";
import { hashJsonCanonico } from "../src/v2/hash.js";
import { gerarFundacaoV2, materializarFundacao, type DepsFundacao } from "../src/v2/fundacao.js";
import { escreverCapitulo, type DepsPipeline } from "../src/v2/pipeline.js";
import { sinalDeLivroEmCurso, resumoTaxaLivro } from "../src/v2/integracao.js";
import {
  briefingParaFundacao,
  decisoesAvulsas,
  instrucoesDoBriefing,
  preferenciasDoBriefing,
  type BriefingAutor,
} from "../src/v2/briefing.js";
import { parsearArco } from "../src/v2/arco.js";
import { executarMeta9 } from "../src/v2/meta9.js";
import type { ArcoFundacao, RunRegistro } from "../src/v2/tipos.js";

// ---------------------------------------------------------------------------
// O BRIEFING DO CANÁRIO 3 — completo, como o wizard grava. É este objeto que
// exercita N2: `meta_nota` e `personagens` têm de chegar ao arquiteto, e o
// portão tem de conferir a contagem do elenco contra o declarado.
// ---------------------------------------------------------------------------
const PROJETO_CANARIO: Record<string, { titulo: string; meta_nota: number; briefing: BriefingAutor }> = {
  "hoover-mcfadden": {
    titulo: "Canário 3 — A Casa da Rua Aurora",
    meta_nota: 9,
    briefing: {
      ideia_central:
        "Uma corretora de imóveis herda a casa onde a irmã desapareceu aos dezessete anos e aceita vendê-la para pagar o tratamento da mãe; o comprador é o rapaz que namorava a irmã na época — e ele quer a casa por um motivo que não tem nada a ver com morar nela.",
      genero: "thriller doméstico com romance",
      tom: "íntimo, primeira pessoa presente, tensão crescente sob a superfície do cotidiano",
      pdv: "primeira pessoa, narradora não-confiável",
      tempo_verbal: "presente",
      linha_tempo: "onze dias entre a assinatura da proposta e a escritura",
      final:
        "a irmã está viva e escolheu sumir; quem mentiu a vida inteira foi a mãe, e a narradora decide não desfazer a mentira em público — desfaz só para si.",
      canone:
        "A casa fica em Petrópolis. A irmã chama-se Bárbara e sumiu em 2009. A mãe tem esclerose múltipla em fase secundária. A narradora chama-se Nara e tem 34 anos.",
      proibido:
        "nada sobrenatural; nenhuma cena de violência gráfica; a mãe nunca é vilã de caricatura; o desaparecimento nunca é resolvido por acaso ou por confissão espontânea.",
      personagens: { protagonistas: 2, antagonistas: 1, apoio: 4 },
      preferencias: [{ texto: "capítulos curtos, sempre terminando em movimento" }],
    } as BriefingAutor,
  },
};

function arg(nome: string): string | undefined {
  const i = process.argv.indexOf(nome);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const nomeCap = (n: number) => `capitulo-${String(n).padStart(2, "0")}.md`;

async function lerPrimeiro(...caminhos: string[]): Promise<string> {
  for (const c of caminhos) {
    try {
      const t = await fs.readFile(c, "utf8");
      if (t.trim()) return t;
    } catch { /* tenta o próximo layout */ }
  }
  return "";
}

/** Tokens de saída por papel, a partir dos runs registrados no ledger. */
function custoPorPapel(runs: RunRegistro[], ids: Set<string>): { out: number; in: number; porPapel: Record<string, number> } {
  let out = 0;
  let entrada = 0;
  const porPapel: Record<string, number> = {};
  for (const r of runs) {
    if (r.id && !ids.has(r.id)) continue;
    out += r.tokens_out ?? 0;
    entrada += r.tokens_in ?? 0;
    porPapel[r.papel] = (porPapel[r.papel] ?? 0) + (r.tokens_out ?? 0);
  }
  return { out, in: entrada, porPapel };
}

async function main(): Promise<void> {
  const skillId = process.argv[2];
  const cfg = PROJETO_CANARIO[skillId];
  if (!cfg) throw new Error(`sem briefing de canário para "${skillId}" (tenho: ${Object.keys(PROJETO_CANARIO).join(", ")})`);
  const totalCaps = Number(arg("--caps") ?? 12);
  const dirExistente = arg("--dir");

  const contrato = carregarContrato(skillId);
  const oficio = lerOficioSkill(contrato.contrato.id);
  const WORK_DIR = process.env.WORK_DIR!;

  let projectId: string = randomUUID();
  const dirProjeto = dirExistente ?? path.join(WORK_DIR, `canario-3-${skillId}-${projectId.slice(0, 8)}`);
  if (dirExistente) {
    const bruto = await fs.readFile(path.join(dirExistente, "engine-v2", "estado.json"), "utf8");
    projectId = (JSON.parse(bruto) as { project_id: string }).project_id;
    console.log(`retomando ${projectId} em ${dirExistente}`);
  }
  await fs.mkdir(dirProjeto, { recursive: true });

  const persistencia = new DiscoPersistencia(dirProjeto);
  const gravador = new Gravador({ persistencia, projectId });
  const provedor = new ProvedorClaudeCli(process.env.CLAUDE_BIN!, dirProjeto);
  const mapa = mapaModelosDoAmbiente();

  // Modelos do release: um canário retomado com outro mapa não é o mesmo canário.
  const caminhoModelos = path.join(dirProjeto, "engine-v2", "modelos-release.json");
  await fs.mkdir(path.dirname(caminhoModelos), { recursive: true });
  if (dirExistente) {
    const anteriores = JSON.parse(await fs.readFile(caminhoModelos, "utf8"));
    if (hashJsonCanonico(anteriores) !== hashJsonCanonico(mapa)) {
      throw new Error("CANARIO_MODELO_DIVERGENTE: o canário começou com outro mapa de modelos");
    }
  } else {
    await fs.writeFile(caminhoModelos, JSON.stringify(mapa, null, 2), "utf8");
  }

  // -------------------------------------------------------------------------
  // FUNDAÇÃO — caminho real (portão + duas passadas). N2 entra aqui.
  // -------------------------------------------------------------------------
  const briefingFundacao = briefingParaFundacao({
    titulo: cfg.titulo,
    total_capitulos: totalCaps,
    idioma_origem: "pt-BR",
    meta_nota: cfg.meta_nota,
    briefing: cfg.briefing,
  });
  console.log(`\n=== CANÁRIO 3 · ${skillId} ${contrato.contrato.versao} · ${totalCaps} capítulos`);
  console.log(`dir: ${dirProjeto}`);
  console.log(`meta declarada ao arquiteto: ${briefingFundacao.metaNota} · elenco: ${JSON.stringify(briefingFundacao.elenco)}`);

  const depsFundacao: DepsFundacao = { gravador, persistencia, provedor, mapa, contrato, dirProjeto };
  const perfilJaExiste = await lerPrimeiro(
    path.join(dirProjeto, "fundacao", "perfil-de-voz.md"),
    path.join(dirProjeto, "perfil-de-voz.md")
  );
  let portaoInfo: Record<string, unknown> = { reaproveitada: true };
  if (!perfilJaExiste.trim()) {
    const t0 = Date.now();
    const { fundacao, runId, portao } = await gerarFundacaoV2(depsFundacao, briefingFundacao);
    await materializarFundacao(depsFundacao, fundacao, totalCaps, portao);
    portaoInfo = {
      run_id: runId,
      retries: portao.retries,
      reprovacoes: portao.reprovacoes,
      avisos: portao.avisos,
      fios: fundacao.fios,
      schema: fundacao.arco ? "v3" : "v2",
      elenco_entregue: {
        protagonistas: fundacao.mapa_personagens.filter((p) => /protagonista/i.test(p.papel)).length,
        antagonistas: fundacao.mapa_personagens.filter((p) => /antagonista/i.test(p.papel)).length,
        apoio: fundacao.mapa_personagens.filter((p) => !/protagonista|antagonista/i.test(p.papel)).length,
      },
      segundos: Math.round((Date.now() - t0) / 1000),
    };
    console.log(`fundação ok · portão retries=${portao.retries} · fios: ${fundacao.fios.join(", ")}`);
    if (portao.reprovacoes.length) console.log(`  reprovações do portão: ${portao.reprovacoes.join(" | ")}`);
    await gravador.mudarFase("estrutura");
    await gravador.mudarFase("escrita");
  } else {
    console.log("fundação reaproveitada do disco");
  }

  // -------------------------------------------------------------------------
  // DEPS DO PIPELINE — montadas como `prepararProjetoV2` monta (camada 6 inteira).
  // -------------------------------------------------------------------------
  const perfilTexto = await lerPrimeiro(
    path.join(dirProjeto, "fundacao", "perfil-de-voz.md"),
    path.join(dirProjeto, "perfil-de-voz.md")
  );
  if (!perfilTexto.trim()) throw new Error("perfil-de-voz.md ausente depois da fundação");
  const docsFactuais: { titulo: string; texto: string; fonte: string }[] = [];
  for (const doc of contrato.contrato.estruturas_exigidas?.docs ?? []) {
    const t = await lerPrimeiro(path.join(dirProjeto, "fundacao", doc), path.join(dirProjeto, doc));
    if (t.trim()) docsFactuais.push({ titulo: `DOC FACTUAL: ${doc}`, texto: t, fonte: doc });
  }
  const biblia = await lerPrimeiro(path.join(dirProjeto, "fundacao", "biblia-da-obra.md"), path.join(dirProjeto, "biblia-da-obra.md"));
  const mapaPersonagens = await lerPrimeiro(path.join(dirProjeto, "fundacao", "mapa-personagens.json"), path.join(dirProjeto, "mapa-personagens.json"));
  let estruturaFundacao: { capitulo: number; fio: string; resumo_estrutural: string }[] | undefined;
  let arcoFundacao: ArcoFundacao | undefined;
  try {
    const cru = JSON.parse((await lerPrimeiro(path.join(dirProjeto, "estrutura.json"), path.join(dirProjeto, "fundacao", "estrutura.json"))) || "null");
    if (Array.isArray(cru?.estrutura)) estruturaFundacao = cru.estrutura;
    arcoFundacao = parsearArco(cru) ?? undefined;
  } catch { /* fundação sem estrutura legível: seções ficam vazias */ }

  const deps: DepsPipeline = {
    gravador,
    persistencia,
    provedor,
    mapa,
    contrato,
    perfil: { texto: perfilTexto, skillId: contrato.contrato.id, hash: hashJsonCanonico(perfilTexto), validado: true },
    oficio: { skillId: oficio.skillId, texto: oficio.texto, hash: oficio.hash },
    dirManuscrito: path.join(dirProjeto, "manuscrito"),
    projectId,
    maxCorrecoes: 4,
    docsFactuais,
    instrucoesAutor: [...instrucoesDoBriefing(cfg.briefing), ...decisoesAvulsas(cfg.briefing)],
    preferencias: preferenciasDoBriefing(cfg.briefing),
    idioma: "pt-BR",
    fundacao: { biblia, mapaPersonagens, estrutura: estruturaFundacao, arco: arcoFundacao },
  };

  // -------------------------------------------------------------------------
  // ESCRITA — capítulo a capítulo, com TODOS os anteriores (como a produção) e
  // com o sinal de livro em curso de N1 depois de cada aprovação.
  // -------------------------------------------------------------------------
  const registro: Record<string, unknown>[] = [];
  const taxaJaTentada = new Set<string>();
  const relPath = path.join(dirProjeto, "engine-v2", "canario-3-relatorio.json");
  const gravarRelatorio = async (extra: Record<string, unknown> = {}) => {
    await fs.mkdir(path.dirname(relPath), { recursive: true });
    await fs.writeFile(
      relPath,
      JSON.stringify(
        {
          schema: "canario-3/v1",
          projectId,
          dirProjeto,
          skill: { id: contrato.contrato.id, versao: contrato.contrato.versao, hash: contrato.hash },
          modelos: { ...mapa },
          titulo: cfg.titulo,
          meta_nota: cfg.meta_nota,
          briefing_elenco: briefingFundacao.elenco,
          total_capitulos: totalCaps,
          fundacao: portaoInfo,
          capitulos: registro,
          atualizado_em: new Date().toISOString(),
          ...extra,
        },
        null,
        2
      ),
      "utf8"
    );
  };

  const estadoInicial = await gravador.carregarEstado();
  for (let n = 1; n <= totalCaps; n++) {
    const jaAprovado = estadoInicial.doc.capitulos[String(n)];
    if (jaAprovado && (jaAprovado.status === "aprovado" || jaAprovado.status === "aprovado_com_excecao")) {
      console.log(`— capítulo ${n}/${totalCaps}: já aprovado (retomada)`);
      registro.push({ capitulo: n, status: jaAprovado.status, retomado: true });
      continue;
    }

    // Vizinhança COMPLETA: os gates de repetição recebem todos os anteriores.
    const anteriores: { numero: number; trecho: string }[] = [];
    const trechos: { titulo: string; texto: string; fonte: string }[] = [];
    for (let a = 1; a < n; a++) {
      try {
        const t = await fs.readFile(path.join(deps.dirManuscrito, nomeCap(a)), "utf8");
        anteriores.push({ numero: a, trecho: t });
        if (a === n - 1) {
          trechos.push({
            titulo: `FINAL DO CAPÍTULO ${a} (continuidade imediata)`,
            texto: t.split(/\n{2,}/).slice(-3).join("\n\n"),
            fonte: `capitulo-${a}`,
          });
        }
      } catch { /* ausente: os gates seguem fail-closed */ }
    }

    console.log(`— capítulo ${n}/${totalCaps}…`);
    const t0 = Date.now();
    const r = await escreverCapitulo(deps, n, { anteriores, trechosAnteriores: trechos });
    const segundos = Math.round((Date.now() - t0) / 1000);
    const runs = await persistencia.lerRuns();
    const custo = custoPorPapel(runs, new Set(r.runs));
    const linha: Record<string, unknown> = {
      capitulo: n,
      status: r.status,
      text_hash: r.textHash,
      review_id: r.reviewId ?? null,
      segundos,
      runs: r.runs.length,
      tokens_out: custo.out,
      tokens_in: custo.in,
      tokens_out_por_papel: custo.porPapel,
      gates_falhos: r.gatesFalhos.map((g) => `${g.gate}: ${(g.evidencia ?? "").slice(0, 200)}`),
      problemas: r.problemas.slice(0, 8),
    };
    console.log(
      `   → ${r.status} · ${segundos}s · ${custo.out} tokens_out · runs ${r.runs.length}` +
      (r.gatesFalhos.length ? ` · gates: ${r.gatesFalhos.map((g) => g.gate).join(",")}` : "")
    );

    if (r.status === "aprovado" || r.status === "aprovado_com_excecao") {
      const sinal = await sinalDeLivroEmCurso({
        deps,
        gravador,
        persistencia,
        projectId,
        ateCapitulo: n,
        jaTentados: taxaJaTentada,
        reportar: async (p) => { if (p.etapa) console.log(`   [taxa de livro] ${p.etapa}`); },
      });
      linha.taxa_livro = resumoTaxaLivro(sinal.taxas);
      if (sinal.reescritos.length) linha.taxa_livro_reescritos = sinal.reescritos;
      if (sinal.falhas.length) linha.taxa_livro_falhas = sinal.falhas;
      const fora = sinal.taxas.filter((t) => t.acima);
      console.log(
        `   [taxa de livro até o cap ${n}] ` +
        (fora.length
          ? fora.map((t) => `${t.molde} ${t.taxa_por_10k}/10k (teto ${t.teto_por_10k})`).join(" · ")
          : "tudo dentro do teto humano")
      );
    }
    registro.push(linha);
    await gravarRelatorio();
    if (r.status !== "aprovado" && r.status !== "aprovado_com_excecao") {
      console.log(`\nPAROU no capítulo ${n} (${r.status}). Retome com --dir "${dirProjeto}".`);
      break;
    }
  }

  // -------------------------------------------------------------------------
  // FECHAMENTO — estado final hash-bound + (opcional) meta-nota.
  // -------------------------------------------------------------------------
  const estadoFinal = await gravador.carregarEstado();
  const capitulosFinais: Record<string, unknown>[] = [];
  for (const [num, cap] of Object.entries(estadoFinal.doc.capitulos).sort((a, b) => Number(a[0]) - Number(b[0]))) {
    let hashDisco: string | null = null;
    try {
      const t = await fs.readFile(path.join(deps.dirManuscrito, nomeCap(Number(num))), "utf8");
      hashDisco = createHash("sha256").update(t.replace(/\r\n/g, "\n"), "utf8").digest("hex");
    } catch { /* ausente = hash_confere false */ }
    capitulosFinais.push({
      capitulo: Number(num),
      status: cap.status,
      text_hash: cap.text_hash,
      review_id: cap.review_id ?? cap.aprovacao?.review_id ?? null,
      hash_confere: hashDisco !== null && hashDisco === cap.text_hash,
    });
  }
  const todosAprovados =
    capitulosFinais.length === totalCaps &&
    capitulosFinais.every((c) => c.status === "aprovado" || c.status === "aprovado_com_excecao");

  let fasesFinais: Record<string, unknown> | undefined;
  if (todosAprovados && process.argv.includes("--completo")) {
    console.log("\n— meta-nota (avaliação do livro)…");
    try {
      const r = await executarMeta9({
        gravador, persistencia, provedor, mapa, contrato,
        perfil: deps.perfil,
        dirProjeto,
        dirManuscrito: deps.dirManuscrito,
        projectId,
        meta: cfg.meta_nota,
        maxIteracoes: 2,
        docsFactuais,
        instrucoesAutor: deps.instrucoesAutor,
        preferencias: deps.preferencias,
        idioma: "pt-BR",
        fundacao: deps.fundacao,
      });
      fasesFinais = { nota: r.nota, atingiu: r.atingiu, iteracoes: r.iteracoes, relatorio: r.relatorioPath };
      console.log(`   → nota ${r.nota} (meta ${cfg.meta_nota}) — atingiu: ${r.atingiu}`);
    } catch (e) {
      const av = (await gravador.carregarEstado()).doc.avaliacao;
      fasesFinais = { nota: av?.nota, atingiu: false, iteracoes: av?.iteracoes, escalacao: e instanceof Error ? e.message : String(e) };
      console.log(`   → meta não atingida: ${e instanceof Error ? e.message : e}`);
    }
  }

  const runsTodos = await persistencia.lerRuns();
  await gravarRelatorio({
    capitulos_estado_final: capitulosFinais,
    aprovados_plenos: capitulosFinais.filter((c) => c.status === "aprovado" && c.hash_confere === true).length,
    todos_aprovados: todosAprovados,
    custo_total: custoPorPapel(runsTodos, new Set(runsTodos.map((r) => r.id!).filter(Boolean))),
    ...(fasesFinais ? { fases_finais: fasesFinais } : {}),
    diferencas_para_producao: [
      "sem fila de jobs: a escada de correção do worker (correcao-fluxo.ts) não roda",
      "persistência isolada em disco (DiscoPersistencia); sem linha em projects, chapters ou Storage",
      "sem certificado de release: canário é a operação que a trava libera sem certificado",
    ],
  });
  console.log(`\nrelatório: ${relPath}`);
}

main().catch((e) => {
  console.error("CANÁRIO 3 FALHOU:", e instanceof Error ? e.stack ?? e.message : e);
  process.exit(1);
});
