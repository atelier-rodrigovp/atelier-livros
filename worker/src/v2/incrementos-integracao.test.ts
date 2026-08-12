import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hashText } from "../quality-state.js";
import { criarGrafoTemporal, registrarEstadoTemporal } from "./grafo-temporal.js";
import { hashJsonCanonico } from "./hash.js";
import {
  carregarInstrucoesPersonaAprovada,
  carregarInsumoDiferenciacaoObrigatorio,
  aplicarOperacaoAprovada,
  executarFactCheckExternoOptIn,
  executarOperacaoPersistivel,
  executarPairwisePersistivel,
  persistirArtefatoLiterario,
  persistirGrafoTemporal,
  persistirInconsistencias,
  rollbackOperacaoAprovada,
  secaoAuditoriaLongitudinal,
} from "./incrementos-integracao.js";
import { aprovarMapaDiferenciacao, type MapaDiferenciacao } from "./mapa-diferenciacao.js";
import { DiscoPersistencia, type ArtefatoLiterarioRegistro } from "./persistencia.js";
import type { PersonaResolvida } from "./persona-persistente.js";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
function persistencia() {
  const dir = mkdtempSync(path.join(tmpdir(), "incrementos-v2-"));
  dirs.push(dir);
  return new DiscoPersistencia(dir);
}
function artefato(kind: string, content: unknown, status: ArtefatoLiterarioRegistro["status"] = "approved"): ArtefatoLiterarioRegistro {
  return {
    project_id: "p1", artifact_schema: (content as { schema?: string }).schema ?? "teste/v1",
    artifact_kind: kind, scope_type: "project", scope_id: "p1", version: 1,
    status, content, provenance: [], approved_at: new Date().toISOString(), content_hash: hashJsonCanonico(content),
  };
}

describe("integracao dos incrementos literarios", () => {
  it("exige mapa aprovado/opt-out e entrega somente insumo sanitizado a fundacao", async () => {
    const p = persistencia();
    await expect(carregarInsumoDiferenciacaoObrigatorio(p, "p1")).rejects.toMatchObject({ codigo: "MAPA_DIFERENCIACAO_AUSENTE" });
    const base: MapaDiferenciacao = {
      schema: "mapa-diferenciacao/v1", data: "2026-08-11", publico: "adultos", promessa: "tensao moral",
      comparaveis: [{ id: "c1", titulo: "Titulo que nao pode vazar", autoria: "Autor X", fonte_ids: ["f1"], posicionamento: "thriller" }],
      fontes: [{ id: "f1", titulo: "catalogo", consultada_em: "2026-08-11", proveniencia: "editora" }],
      semelhancas: ["pressao crescente"], diferencas_verificaveis: [{ afirmacao: "estrutura em espiral", fonte_ids: ["f1"], criterio_verificacao: "outline" }],
      territorio_saturado: ["amnésia conveniente"], elementos_proibidos: ["copiar cenas"], promessa_autoral: "consequencias irreversiveis",
    };
    const mapa = aprovarMapaDiferenciacao(base, "autor", "2026-08-11T12:00:00Z");
    await persistirArtefatoLiterario(p, artefato("mapa-diferenciacao", mapa));
    const insumo = await carregarInsumoDiferenciacaoObrigatorio(p, "p1");
    expect(insumo.diferencas_a_preservar).toEqual(["estrutura em espiral"]);
    expect(JSON.stringify(insumo)).not.toContain("Titulo que nao pode vazar");
    expect(JSON.stringify(insumo)).not.toContain("Autor X");
  });

  it("materializa aprovacao hash-bound da linha sem alterar o conteudo", async () => {
    const p = persistencia();
    const mapa: MapaDiferenciacao = {
      schema: "mapa-diferenciacao/v1", data: "2026-08-11", publico: "adultos", promessa: "tensao moral",
      comparaveis: [{ id: "c1", titulo: "Referencia", autoria: "Autor", fonte_ids: ["f1"], posicionamento: "thriller" }],
      fontes: [{ id: "f1", titulo: "catalogo", consultada_em: "2026-08-11", proveniencia: "editora" }],
      semelhancas: ["pressao"], diferencas_verificaveis: [{ afirmacao: "estrutura em espiral", fonte_ids: ["f1"], criterio_verificacao: "outline" }],
      territorio_saturado: ["amnesia"], elementos_proibidos: ["copiar"], promessa_autoral: "consequencias",
    };
    const linha = artefato("mapa-diferenciacao", mapa);
    linha.approved_by = "autor-1";
    linha.approved_at = "2026-08-11T12:00:00Z";
    await persistirArtefatoLiterario(p, linha);
    await expect(carregarInsumoDiferenciacaoObrigatorio(p, "p1")).resolves.toMatchObject({ mapa_hash: linha.content_hash });
    expect((await p.lerArtefatoLiterarioMaisRecente("p1", "mapa-diferenciacao"))?.content).toEqual(mapa);
  });

  it("aceita opt-out real e justificado sem invalidar o hash da proposta", async () => {
    const p = persistencia();
    const mapa = {
      schema: "mapa-diferenciacao/v1", data: "2026-08-11", publico: "adultos", promessa: "tensao",
      comparaveis: [], fontes: [], semelhancas: [], diferencas_verificaveis: [], territorio_saturado: ["amnesia"],
      elementos_proibidos: ["copiar"], promessa_autoral: "consequencias",
    } as MapaDiferenciacao;
    const linha = artefato("mapa-diferenciacao", mapa, "opted_out");
    linha.approved_at = null;
    linha.provenance = { decisao: { justificativa: "O autor optou conscientemente por nao usar comparaveis nesta obra." } } as never;
    await persistirArtefatoLiterario(p, linha);
    await expect(carregarInsumoDiferenciacaoObrigatorio(p, "p1")).resolves.toMatchObject({
      mapa_hash: linha.content_hash, opt_out_justificado: expect.stringContaining("conscientemente"),
    });
  });

  it("converte persona aprovada em instrucoes, sem amostras de prosa", async () => {
    const p = persistencia();
    const persona: PersonaResolvida = {
      schema: "persona-persistente/v1", distancia_narrativa: "proxima", ritmo: "variado", sintaxe: "concreta",
      dialogo: "eliptico", interioridade: "encarnada", explicitude: "baixa", humor: "seco",
      lexico: ["preciso"], preferencias: ["detalhe material"], proibicoes: ["aforismo"],
      camadas: [{ id: "autor-1", escopo: "autor", versao: 1, hash: "h" }],
    };
    await persistirArtefatoLiterario(p, artefato("persona-resolvida", persona));
    const instrucoes = await carregarInstrucoesPersonaAprovada(p, "p1");
    expect(instrucoes).toHaveLength(10);
    expect(instrucoes.every((i) => i.camada === "decisao_autor" && i.chave?.startsWith("persona."))).toBe(true);
    expect(instrucoes.map((i) => i.texto).join(" ")).not.toContain("Era uma vez");
  });

  it("alimenta auditoria longitudinal e so preserva blocker com duas evidencias", async () => {
    const p = persistencia();
    const grafo = criarGrafoTemporal();
    const inicial = registrarEstadoTemporal(grafo, {
      entidade: "Lia", atributo: "localizacao", valor: "Recife", validoDesde: 1, eventoInicial: "chega",
      evidencia: { capitulo: 1, trecho: "Lia chegou ao Recife.", offsetInicio: 0, offsetFim: 21 },
      confianca: "alta", origem: { tipo: "prosa", capitulo: 1 },
    });
    registrarEstadoTemporal(grafo, {
      entidade: "Lia", atributo: "localizacao", valor: "Olinda", validoDesde: 2, eventoInicial: "viaja",
      evidencia: { capitulo: 2, trecho: "Lia cruzou para Olinda.", offsetInicio: 0, offsetFim: 23 },
      confianca: "alta", origem: { tipo: "prosa", capitulo: 2 },
    }, { evolucaoLegitima: true });
    registrarEstadoTemporal(grafo, {
      entidade: "Lia", atributo: "localizacao", valor: "Natal", validoDesde: 3, eventoInicial: "sem transicao",
      evidencia: { capitulo: 3, trecho: "Lia ainda estava em Natal.", offsetInicio: 0, offsetFim: 25 },
      confianca: "media", origem: { tipo: "prosa", capitulo: 3 },
    });
    await persistirGrafoTemporal(p, "p1", grafo);
    const idsRepetidos = await persistirGrafoTemporal(p, "p1", grafo);
    expect((await secaoAuditoriaLongitudinal(p, "p1"))?.texto).toContain("Lia.localizacao");
    const fatosPersistidos = await p.lerFatosTemporais("p1");
    expect(fatosPersistidos).toHaveLength(3);
    expect(idsRepetidos).toEqual(fatosPersistidos.map((f) => f.id));
    expect(fatosPersistidos.find((f) => f.valid_from_chapter === 2)?.supersedes_id).toBe(inicial.estado.id);
    expect(fatosPersistidos.find((f) => f.valid_from_chapter === 3)?.contradicts_ids).toEqual([grafo.estados[1].id]);
    const base = {
      familia: "cronologia_causalidade" as const, subtipo: "tempo_absoluto" as const,
      severidade: "blocker" as const, fatoAnterior: "era 1999", contradicao: "era 2001", capitulos: [1, 2] as [number, number],
      offsets: [[0, 12], [0, 12]] as [[number, number], [number, number]], explicacao: "datas incompatíveis", confianca: .9,
      detector: "auditor-longitudinal", versaoDetector: "1", disposicao: "contradicao_confirmada" as const,
    };
    const evidenciaAnterior = { capitulo: 1, trecho: "O ano era 1999.", offsetInicio: 0, offsetFim: 16 };
    const evidenciaPosterior = { capitulo: 2, trecho: "O ano era 2001.", offsetInicio: 0, offsetFim: 16 };
    const r = await persistirInconsistencias(p, "p1", [
      { ...base, id: "i1", evidenciaAnterior, evidenciaPosterior: null },
      { ...base, id: "i2", evidenciaAnterior, evidenciaPosterior },
    ]);
    const repeticao = await persistirInconsistencias(p, "p1", [
      { ...base, id: "i1", evidenciaAnterior, evidenciaPosterior: null },
      { ...base, id: "i2", evidenciaAnterior, evidenciaPosterior },
    ]);
    expect(r.blockers.map((b) => b.id)).toEqual(["i2"]);
    expect(repeticao.ids).toEqual(r.ids);
    expect((await p.lerInconsistencias("p1")).map((i) => i.severity)).toEqual(["maior", "blocker"]);
    expect((await p.lerInconsistencias("p1")).map((i) => i.taxonomy_id)).toEqual(["INC-01", "INC-01"]);
    expect((await secaoAuditoriaLongitudinal(p, "p1"))?.texto).toContain("INCONSISTENCIA cronologia_causalidade/tempo_absoluto");
  });

  it("atualiza o mesmo no logico e deixa somente a nova versao vigente", async () => {
    const p = persistencia();
    const grafo = criarGrafoTemporal();
    registrarEstadoTemporal(grafo, {
      id: "lia-local", entidade: "Lia", atributo: "localizacao", valor: "Recife", validoDesde: 1, eventoInicial: "chega",
      evidencia: { capitulo: 1, trecho: "Lia chegou ao Recife.", offsetInicio: 0, offsetFim: 21 },
      confianca: "alta", origem: { tipo: "prosa", capitulo: 1 },
    });
    const [idInicial] = await persistirGrafoTemporal(p, "p1", grafo);
    registrarEstadoTemporal(grafo, {
      id: "lia-local-2", entidade: "Lia", atributo: "localizacao", valor: "Olinda", validoDesde: 2, eventoInicial: "viaja",
      evidencia: { capitulo: 2, trecho: "Lia chegou a Olinda.", offsetInicio: 0, offsetFim: 20 },
      confianca: "alta", origem: { tipo: "prosa", capitulo: 2 },
    }, { evolucaoLegitima: true });
    const ids = await persistirGrafoTemporal(p, "p1", grafo);
    const fatos = await p.lerFatosTemporais("p1");
    expect(ids[0]).toBe(idInicial);
    expect(fatos).toHaveLength(2);
    expect(fatos.filter((f) => f.state_status === "atual")).toHaveLength(1);
    expect(fatos.find((f) => f.logical_id === "lia-local")).toMatchObject({ state_status: "historico", valid_until_chapter: 1 });
  });

  it("torna operacao e pairwise auditaveis e persistiveis", async () => {
    const p = persistencia();
    const conteudo = "Lia guarda a chave. A sala parece vazia.";
    const op = await executarOperacaoPersistivel({ persistencia: p, projectId: "p1", scopeId: "cap-1", version: 1, entrada: {
      documento: { caminho: "cap-01.md", conteudo }, tipo: "concretizar_abstracao",
      alvo: { inicio: 20, fim: conteudo.length, trecho: "A sala parece vazia." },
      evidencia: [{ id: "e1", local: "cap-01:20", trecho: "A sala parece vazia.", observacao: "abstrato" }],
      parametros: { substituicao: "A poeira cobre as cadeiras." }, invariantes: { fatos: ["Lia guarda a chave."], eventos: [] },
      pos_condicoes: [{ id: "p1", descricao: "concreto", regra: "contem", valor: "poeira" }],
      prova_melhoria: { eixo: "concretude", antes: 4, depois: 8, evidencia_antes: "parece", evidencia_depois: "poeira", metodo: "rubrica" },
      revalidacoes: [{ id: "r1", eixo: "invariantes", verificar: () => ({ ok: true, evidencia: "chave preservada" }) }],
    }});
    expect(op.operacao.hashes.documento_antes).toBe(hashText(conteudo));
    const alt = (id: string, texto: string) => ({ id, texto, equivalencia: { tipo: "versoes_mesma_passagem" as const, referencia: "cap1:p1" }, hashes: { texto: hashText(texto), ficha_ou_passagem: "ficha-hash" } });
    const pair = await executarPairwisePersistivel({ persistencia: p, projectId: "p1", scopeId: "cap-1-p1", version: 1, entrada: {
      alternativa_a: alt("a", "texto A"), alternativa_b: alt("b", "texto B"), eixos: ["clareza"], pisos: { clareza: 6 }, limite_bias_posicao: 1,
      julgar: ({ ordem }) => ({ notas: ordem === "A/B" ? { primeira: { clareza: { nota: 8, evidencia: "A claro" } }, segunda: { clareza: { nota: 6, evidencia: "B claro" } } } : { primeira: { clareza: { nota: 6, evidencia: "B claro" } }, segunda: { clareza: { nota: 8, evidencia: "A claro" } } }, justificativa: "comparacao", custo: { unidades: 1, duracao_ms: 2 } }),
    }});
    expect(pair.resultado.execucoes.map((e) => e.ordem)).toEqual(["A/B", "B/A"]);
    expect(await p.lerArtefatoLiterarioMaisRecente("p1", "operacao-cirurgica", ["pending_approval"])).not.toBeNull();
    expect(await p.lerArtefatoLiterarioMaisRecente("p1", "pairwise", ["pending_approval"])).not.toBeNull();

    const proposta = await p.lerArtefatoLiterarioMaisRecente("p1", "operacao-cirurgica", ["pending_approval"]);
    expect(proposta).not.toBeNull();
    const aprovada = { ...proposta!, status: "approved" as const, approved_by: "autor-1", approved_at: "2026-08-11T12:00:00Z" };
    let documento = conteudo;
    const mutador = {
      ler: async () => documento,
      gravarAtomico: async (_caminho: string, novo: string) => { documento = novo; },
    };
    await aplicarOperacaoAprovada({ persistencia: p, projectId: "p1", artefato: aprovada, mutador });
    expect(documento).toBe(op.operacao.resultado);
    await rollbackOperacaoAprovada({ persistencia: p, projectId: "p1", artefato: aprovada, mutador });
    expect(documento).toBe(conteudo);
    documento += " edicao concorrente";
    await expect(aplicarOperacaoAprovada({ persistencia: p, projectId: "p1", artefato: aprovada, mutador }))
      .rejects.toMatchObject({ codigo: "OPERACAO_CONCORRENTE" });
  });

  it("mantem fact-check externo opt-in separado e falha claro sem provedor", async () => {
    const p = persistencia();
    await expect(executarFactCheckExternoOptIn({ habilitado: false, persistencia: p, projectId: "p1", scopeId: "cap-1", version: 1, texto: "fato" })).resolves.toBeNull();
    await expect(executarFactCheckExternoOptIn({ habilitado: true, persistencia: p, projectId: "p1", scopeId: "cap-1", version: 1, texto: "fato" }))
      .rejects.toMatchObject({ codigo: "PROVEDOR_FACTCHECK_AUSENTE" });
  });
});
