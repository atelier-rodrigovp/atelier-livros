import { describe, expect, it } from "vitest";
import {
  CLASSIFICACOES_ALEGACAO,
  ErroFactCheckExterno,
  executarFactCheckExterno,
  prioridadeDaAlegacao,
  type AlegacaoExtraida,
  type ClassificacaoAlegacao,
  type ClassificacaoFornecida,
  type FonteExterna,
  type ProvedorFactCheckExterno,
  type ResultadoComparacao,
} from "./factcheck-externo.js";

class ProvedorMock implements ProvedorFactCheckExterno {
  readonly id = "busca-mock:v1";
  pesquisas: Array<{ id: string; preferir: boolean; limite: number }> = [];
  comparacoes: Array<{ id: string; fontes: FonteExterna[] }> = [];

  constructor(
    private readonly texto: string,
    private readonly classes: Record<string, ClassificacaoFornecida>,
    private readonly resultados: Record<string, ResultadoComparacao> = {}
  ) {}

  async extrairAlegacoes(): Promise<AlegacaoExtraida[]> {
    return Object.keys(this.classes).map((fragmento, i) => ({
      id: `A-${i + 1}`,
      texto: fragmento,
      inicio: this.texto.indexOf(fragmento),
      fim: this.texto.indexOf(fragmento) + fragmento.length,
    }));
  }

  async classificar(alegacao: AlegacaoExtraida): Promise<ClassificacaoFornecida> {
    return this.classes[alegacao.texto];
  }

  async pesquisar(alegacao: AlegacaoExtraida, opcoes: { preferir_fontes_primarias: true; limite_fontes: number }) {
    this.pesquisas.push({ id: alegacao.id, preferir: opcoes.preferir_fontes_primarias, limite: opcoes.limite_fontes });
    const secundaria: FonteExterna = {
      url: "https://jornal.example/analise",
      titulo: "Analise historica",
      data: "2026-08-10",
      trecho: "Uma analise secundaria do dado.",
      confianca: 0.72,
      tipo: "secundaria",
    };
    const primaria: FonteExterna = {
      url: "https://dados.gov.example/serie/42",
      titulo: "Serie oficial 42",
      data: "2026-08-11T09:00:00-03:00",
      trecho: "A serie oficial registra o valor publicado.",
      confianca: 0.96,
      tipo: "primaria",
    };
    return { consulta: alegacao.texto, fontes: [secundaria, primaria] };
  }

  async comparar(alegacao: AlegacaoExtraida, fontes: FonteExterna[]) {
    this.comparacoes.push({ id: alegacao.id, fontes });
    return this.resultados[alegacao.texto] ?? { resultado: "sustenta" as const, explicacao: "a fonte oficial confirma", confianca: 0.94 };
  }
}

describe("fact-check externo", () => {
  it("executa o pipeline, prioriza fato temporal e prefere fonte primaria", async () => {
    const temporal = "A cidade tem 900 mil habitantes em 2026.";
    const estavel = "O museu abriu em 1912.";
    const texto = `${estavel} ${temporal}`;
    const provedor = new ProvedorMock(texto, {
      [estavel]: { classe: "fato_estavel", justificativa: "evento historico", risco: "medio" },
      [temporal]: { classe: "fato_temporal", justificativa: "populacao muda", risco: "alto" },
    });
    const relatorio = await executarFactCheckExterno(texto, { provedor, limite_fontes: 2 });

    expect(relatorio.etapas).toEqual([
      "FC-01_extrair_alegacoes", "FC-02_classificar", "FC-03_priorizar", "FC-04_pesquisar",
      "FC-05_registrar_fontes", "FC-06_validar_fontes", "FC-07_comparar_claim_evidencia",
      "FC-08_preservar_original", "FC-09_emitir_relatorio", "FC-10_solicitar_decisao",
    ]);
    expect(relatorio.etapas).toHaveLength(10);
    expect(relatorio.itens.map((item) => item.alegacao.texto)).toEqual([temporal, estavel]);
    expect(relatorio.itens.map((item) => item.prioridade)).toEqual(["critica", "media"]);
    expect(provedor.pesquisas.every((p) => p.preferir && p.limite === 2)).toBe(true);
    expect(provedor.comparacoes[0].fontes.map((f) => f.tipo)).toEqual(["primaria", "secundaria"]);
    expect(relatorio.itens[0].fontes[0]).toMatchObject({
      url: "https://dados.gov.example/serie/42",
      titulo: "Serie oficial 42",
      data: "2026-08-11T09:00:00-03:00",
      trecho: "A serie oficial registra o valor publicado.",
      confianca: 0.96,
    });
  });

  it("classifica todas as oito classes e pesquisa somente fatos", async () => {
    const fragmentos = CLASSIFICACOES_ALEGACAO.map((classe) => `${classe} declarado.`);
    const texto = fragmentos.join(" ");
    const classes = Object.fromEntries(fragmentos.map((fragmento, i) => [fragmento, {
      classe: CLASSIFICACOES_ALEGACAO[i], justificativa: `classe ${CLASSIFICACOES_ALEGACAO[i]}`,
    }])) as Record<string, ClassificacaoFornecida>;
    const provedor = new ProvedorMock(texto, classes);
    const relatorio = await executarFactCheckExterno(texto, { provedor });

    expect(provedor.pesquisas).toHaveLength(2);
    expect(relatorio.itens.filter((item) => !item.pesquisada).map((item) => item.classificacao.classe).sort()).toEqual(
      ["opiniao", "hipotese", "ficcao", "fala", "narrador_nao_confiavel", "nao_verificavel"].sort()
    );
    expect(relatorio.itens.find((item) => item.classificacao.classe === "ficcao")).toMatchObject({
      preservada: true,
      acao: "nenhuma",
    });
  });

  it("nunca reescreve silenciosamente e pede decisao para contradicao ou insuficiencia", async () => {
    const contradita = "A ponte abriu em 1999.";
    const incerta = "O arquivo possui exatamente 80 caixas.";
    const texto = `${contradita} ${incerta}`;
    const provedor = new ProvedorMock(texto, {
      [contradita]: { classe: "fato_estavel", justificativa: "data historica", risco: "alto" },
      [incerta]: { classe: "fato_estavel", justificativa: "quantidade verificavel", risco: "baixo" },
    }, {
      [contradita]: { resultado: "contradiz", explicacao: "registro oficial informa 2001", confianca: 0.98, correcao_sugerida: "A ponte abriu em 2001." },
      [incerta]: { resultado: "inconclusiva", explicacao: "inventario publico incompleto", confianca: 0.45 },
    });
    const relatorio = await executarFactCheckExterno(texto, { provedor });

    expect(relatorio.texto_original).toBe(texto);
    expect(relatorio.texto_resultante).toBe(texto);
    expect(relatorio.reescrita_automatica).toBe(false);
    expect(relatorio.itens.every((item) => item.preservada)).toBe(true);
    expect(relatorio.decisoes_solicitadas).toHaveLength(2);
    expect(relatorio.decisoes_solicitadas[0].opcoes).toEqual(["preservar_texto", "autorizar_correcao", "buscar_mais_fontes"]);
    expect(relatorio.itens.find((item) => item.alegacao.texto === contradita)?.comparacao?.correcao_sugerida).toBe("A ponte abriu em 2001.");
  });

  it("falha claramente sem provedor e rejeita alegacao ou fonte nao localizavel", async () => {
    await expect(executarFactCheckExterno("texto", {})).rejects.toMatchObject({
      name: "ErroFactCheckExterno",
      codigo: "PROVEDOR_FACTCHECK_AUSENTE",
    });

    const texto = "O museu abriu em 1912.";
    const provedor = new ProvedorMock(texto, {
      [texto]: { classe: "fato_estavel", justificativa: "data historica" },
    });
    provedor.extrairAlegacoes = async () => [{ id: "A-1", texto, inicio: 1, fim: texto.length + 1 }];
    await expect(executarFactCheckExterno(texto, { provedor })).rejects.toMatchObject({ codigo: "ALEGACAO_NAO_LOCALIZAVEL" });

    const fonteRuim = new ProvedorMock(texto, {
      [texto]: { classe: "fato_estavel", justificativa: "data historica" },
    });
    fonteRuim.pesquisar = async () => ({
      consulta: texto,
      fontes: [{ url: "resultado-1", titulo: "Fonte", data: "2026-08-11", trecho: "Registro", confianca: 0.8, tipo: "primaria" }],
    });
    await expect(executarFactCheckExterno(texto, { provedor: fonteRuim })).rejects.toBeInstanceOf(ErroFactCheckExterno);
  });

  it("priorizacao e deterministica e nao depende de modelo hardcoded", () => {
    const c = (classe: ClassificacaoAlegacao, risco?: "alto" | "medio" | "baixo") => prioridadeDaAlegacao({ classe, risco, justificativa: "teste" });
    expect(c("fato_temporal", "alto")).toBe("critica");
    expect(c("fato_temporal", "baixo")).toBe("alta");
    expect(c("fato_estavel", "alto")).toBe("alta");
    expect(c("fato_estavel", "baixo")).toBe("baixa");
    expect(c("opiniao")).toBe("nao_pesquisar");
  });
});
