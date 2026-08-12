import { describe, expect, it } from "vitest";
import {
  aprovarMapaDiferenciacao, autorizarFaseComDiferenciacao, hashMapaDiferenciacao,
  insumoDiferenciacaoParaFundacao, validarMapaDiferenciacao, type MapaDiferenciacao,
} from "./mapa-diferenciacao.js";

const EM = "2026-08-11T12:00:00.000Z";
function mapaBase(): MapaDiferenciacao {
  return {
    schema: "mapa-diferenciacao/v1", data: "2026-08-11", publico: "leitores de suspense histórico",
    promessa: "mistério documental com consequência familiar", promessa_autoral: "intimidade antes do espetáculo",
    fontes: [{ id: "f1", titulo: "catálogo da editora", url: "https://example.test/catalogo", consultada_em: EM, proveniencia: "página oficial" }],
    comparaveis: [{ id: "c1", titulo: "Obra comparável", autoria: "Outra Pessoa", fonte_ids: ["f1"], posicionamento: "mistério histórico de arquivo" }],
    semelhancas: ["investigação por documentos"],
    diferencas_verificaveis: [{ afirmacao: "conflito centrado na família da investigadora", fonte_ids: ["f1"], criterio_verificacao: "sinopse e outline mantêm o núcleo familiar" }],
    territorio_saturado: ["sociedade secreta onipotente"], elementos_proibidos: ["copiar cenas, frases ou personagens comparáveis"],
  };
}
const aprovado = () => aprovarMapaDiferenciacao(mapaBase(), "autor", EM);

describe("mapa de diferenciação pré-outline", () => {
  it("valida schema completo, fontes datadas e proveniência", () => {
    expect(validarMapaDiferenciacao(aprovado())).toEqual([]);
  });

  it("exige aprovação do autor e invalida edição posterior", () => {
    expect(validarMapaDiferenciacao(mapaBase())).toContain("mapa sem aprovação do autor");
    const mapa = aprovado();
    mapa.promessa_autoral = "outra promessa";
    expect(validarMapaDiferenciacao(mapa)).toContain("mapa alterado após aprovação");
  });

  it("não autoriza fundação nem outline sem o artefato aprovado", () => {
    expect(autorizarFaseComDiferenciacao("fundacao", null).permitido).toBe(false);
    expect(autorizarFaseComDiferenciacao("outline", mapaBase()).permitido).toBe(false);
    expect(autorizarFaseComDiferenciacao("outline", aprovado()).permitido).toBe(true);
  });

  it("referência inexistente impede alegação verificável", () => {
    const mapa = mapaBase();
    mapa.diferencas_verificaveis[0].fonte_ids = ["inexistente"];
    const erros = validarMapaDiferenciacao(aprovarMapaDiferenciacao(mapa, "autor", EM));
    expect(erros.join(" ")).toContain("sem fonte válida");
  });

  it("adaptador da fundação omite identidade e texto analítico dos concorrentes", () => {
    const mapa = aprovado();
    const insumo = insumoDiferenciacaoParaFundacao(mapa);
    const bruto = JSON.stringify(insumo);
    expect(insumo.mapa_hash).toBe(hashMapaDiferenciacao(mapa));
    expect(insumo.politica).toBe("comparaveis_nao_sao_fonte_de_conteudo");
    expect(bruto).not.toContain("Obra comparável");
    expect(bruto).not.toContain("Outra Pessoa");
    expect(bruto).not.toContain("mistério histórico de arquivo");
  });

  it("ficção recebe promessa autoral sem campo ou obrigação de polêmica", () => {
    const insumo = insumoDiferenciacaoParaFundacao(aprovado());
    expect(insumo.promessa_autoral).toBe("intimidade antes do espetáculo");
    expect(Object.keys(insumo).some((k) => k.includes("polem"))).toBe(false);
  });

  it("aceita opt-out substantivo, aprovado e rastreável", () => {
    const mapa = mapaBase();
    mapa.comparaveis = [];
    mapa.fontes = [];
    mapa.semelhancas = [];
    mapa.diferencas_verificaveis = [];
    mapa.opt_out = { ativo: true, justificativa: "obra experimental privada, sem posicionamento de mercado nesta fase" };
    const comOptOut = aprovarMapaDiferenciacao(mapa, "autor", EM);
    expect(validarMapaDiferenciacao(comOptOut)).toEqual([]);
    expect(insumoDiferenciacaoParaFundacao(comOptOut).opt_out_justificado).toContain("experimental");
  });

  it("recusa opt-out vazio usado para pular a etapa", () => {
    const mapa = mapaBase();
    mapa.opt_out = { ativo: true, justificativa: "não quero" };
    expect(validarMapaDiferenciacao(aprovarMapaDiferenciacao(mapa, "autor", EM))).toContain("opt-out exige justificativa substantiva");
  });
});
