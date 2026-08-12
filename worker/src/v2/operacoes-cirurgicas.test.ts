import { describe, expect, it } from "vitest";
import { hashText } from "../quality-state.js";
import {
  SCHEMA_OPERACOES_CIRURGICAS,
  TIPOS_OPERACAO,
  executarOperacaoCirurgica,
  type EntradaOperacaoCirurgica,
  type TipoOperacaoCirurgica,
} from "./operacoes-cirurgicas.js";

const ANTES = "Marina guardou a carta. Chovia. Ela entrou no arquivo.";
const ALVO = "Chovia.";

function entrada(tipo: TipoOperacaoCirurgica = "elevar_pressao"): EntradaOperacaoCirurgica {
  const inicio = ANTES.indexOf(ALVO);
  const factual = ["reforcar_com_dado", "acrescentar_fonte", "inserir_contexto_historico", "acrescentar_citacao"].includes(tipo);
  const trechoFonte = "O arquivo abriu em 1912.";
  return {
    documento: { caminho: "capitulo-03.md", conteudo: ANTES },
    tipo,
    alvo: { inicio, fim: inicio + ALVO.length, trecho: ALVO },
    evidencia: [{ id: "EV-1", local: "capitulo-03.md:L1", trecho: ALVO, observacao: "pressao abstrata" }],
    parametros: {
      substituicao: factual ? "O arquivo, aberto em 1912, tremia sob a chuva." : "A chuva apagou as luzes do arquivo.",
      ...(factual ? {
        fontes: [{
          id: "F-1",
          url: "https://example.org/arquivo",
          titulo: "Historia do arquivo",
          trecho: trechoFonte,
          acessado_em: "2026-08-11T20:00:00-03:00",
          hash: hashText(trechoFonte),
        }],
      } : {}),
    },
    invariantes: { fatos: ["Marina guardou a carta."], eventos: ["Ela entrou no arquivo."] },
    pos_condicoes: [{ id: "PC-1", descricao: "pressao concreta", regra: "contem", valor: "arquivo" }],
    prova_melhoria: {
      eixo: "pressao",
      antes: 3,
      depois: 7,
      evidencia_antes: "chuva sem consequencia",
      evidencia_depois: "a chuva apaga as luzes",
      metodo: "rubrica calibrada R-4",
    },
    revalidacoes: [{
      id: "RV-1",
      eixo: "continuidade",
      verificar: (_antes, depois) => ({ ok: depois.includes("carta") && depois.includes("entrou"), evidencia: "fato e evento continuam localizados" }),
    }],
  };
}

describe("operacoes cirurgicas", () => {
  it("cobre os 15 tipos com IDs estaveis OP-01..OP-15 e contrato completo", () => {
    const ids = TIPOS_OPERACAO.map((tipo) => executarOperacaoCirurgica(entrada(tipo)).operacao_id);
    expect(ids).toEqual(Array.from({ length: 15 }, (_, i) => `OP-${String(i + 1).padStart(2, "0")}`));
    const op = executarOperacaoCirurgica(entrada());
    expect(op.schema).toBe(SCHEMA_OPERACOES_CIRURGICAS);
    expect(op).toMatchObject({
      tipo: "elevar_pressao",
      escopo: { prefixo_preservado: true, sufixo_preservado: true },
      revalidacao: { executada: true },
      prova_melhoria: { delta: 4 },
    });
    expect(op.hashes.documento_antes).toBe(hashText(ANTES));
    expect(op.hashes.documento_depois).toBe(hashText(op.resultado));
    expect(op.hashes.operacao).toMatch(/^[0-9a-f]{64}$/);
  });

  it("altera somente o span e registra diff before/after auditavel", () => {
    const op = executarOperacaoCirurgica(entrada());
    const inicio = ANTES.indexOf(ALVO);
    expect(op.resultado.slice(0, inicio)).toBe(ANTES.slice(0, inicio));
    expect(op.resultado.slice(op.escopo.fim_depois)).toBe(ANTES.slice(inicio + ALVO.length));
    expect(op.diff).toMatchObject({ removido: ALVO, adicionado: "A chuva apagou as luzes do arquivo." });
    expect(op.hashes.alvo_antes).toBe(hashText(op.diff.removido));
    expect(op.hashes.alvo_depois).toBe(hashText(op.diff.adicionado));
  });

  it("falha se o alvo nao existe no offset declarado", () => {
    const e = entrada();
    e.alvo.inicio++;
    e.alvo.fim++;
    expect(() => executarOperacaoCirurgica(e)).toThrow(/alvo nao encontrado/i);
  });

  it("exige fonte capturada para operacao factual e valida seu hash", () => {
    const semFonte = entrada("reforcar_com_dado");
    semFonte.parametros.fontes = [];
    expect(() => executarOperacaoCirurgica(semFonte)).toThrow(/exige fonte/i);

    const adulterada = entrada("acrescentar_citacao");
    adulterada.parametros.fontes![0].hash = "0".repeat(64);
    expect(() => executarOperacaoCirurgica(adulterada)).toThrow(/diverge do hash/i);
  });

  it("bloqueia perda de fato ou evento declarado", () => {
    const e = entrada();
    e.alvo = { inicio: 0, fim: "Marina guardou a carta.".length, trecho: "Marina guardou a carta." };
    e.parametros.substituicao = "Marina hesitou.";
    expect(() => executarOperacaoCirurgica(e)).toThrow(/fato foi alterado/i);
  });

  it("nao aceita alegacao de melhoria, pos-condicao ou revalidacao sem prova positiva", () => {
    const semGanho = entrada();
    semGanho.prova_melhoria.depois = semGanho.prova_melhoria.antes;
    expect(() => executarOperacaoCirurgica(semGanho)).toThrow(/ganho positivo/i);

    const posFalha = entrada();
    posFalha.pos_condicoes[0] = { id: "PC-X", descricao: "impossivel", regra: "contem", valor: "helicoptero" };
    expect(() => executarOperacaoCirurgica(posFalha)).toThrow(/pos-condicao PC-X/i);

    const revalidacaoFalha = entrada();
    revalidacaoFalha.revalidacoes[0].verificar = () => ({ ok: false, evidencia: "continuidade quebrou" });
    expect(() => executarOperacaoCirurgica(revalidacaoFalha)).toThrow(/revalidacao RV-1 falhou/i);
  });
});
