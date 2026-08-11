import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  executarSmoke,
  extrairObjetoJsonUnico,
  type OpcoesSmoke,
} from "../../scripts/smoke-provedor.js";
import {
  executarProvaReadOnly,
  fingerprintProva,
  validarOnzeRuns,
  type ClienteSupabaseProva,
  type OpcoesProvaPapeis,
  type RunBancoProva,
} from "../../scripts/v2-provar-papeis-reais.js";
import { ErroProvedor, type ChamadaModelo, type ProvedorModelo, type RespostaModelo } from "./provedor.js";
import { PAPEIS_ENGINE_V2 } from "./tipos.js";

const DIR_WORKER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const HEAD = "a".repeat(40);
const PROJETO = "11111111-1111-4111-8111-111111111111";
const ALVO = `role-proof:${HEAD}`;

class ProvedorRoteirizado implements ProvedorModelo {
  nome = "mock-controlado";
  chamadas: ChamadaModelo[] = [];

  async chamar(chamada: ChamadaModelo): Promise<RespostaModelo> {
    this.chamadas.push(chamada);
    if (this.chamadas.length === 1) {
      return { texto: '```json\n{"ok":true,"eco":"prontidao"}\n```', modeloExecutado: chamada.modelo };
    }
    if (this.chamadas.length === 2) throw new ErroProvedor("PROVEDOR_TIMEOUT", "timeout esperado");
    throw new ErroProvedor("PROVEDOR_FALHOU", "modelo recusado");
  }
}

function opcoesPapeis(saida: string): OpcoesProvaPapeis {
  return {
    confirmar: true,
    projeto: PROJETO,
    alvo: ALVO,
    saida,
    cwd: DIR_WORKER,
    agora: "2026-08-11T12:00:00.000Z",
  };
}

function runsValidos(): RunBancoProva[] {
  const fp = fingerprintProva(PROJETO, ALVO, HEAD);
  const ids = PAPEIS_ENGINE_V2.map((_, indice) => `${String(indice + 1).padStart(8, "0")}-1111-4111-8111-111111111111`);
  return PAPEIS_ENGINE_V2.map((papel, indice) => ({
    id: ids[indice],
    project_id: PROJETO,
    papel,
    alvo: ALVO,
    status: "ok",
    model_provider: "claude-cli",
    model_name: "claude-sonnet-5",
    parent_run_id: papel === "revisor_decisao" ? ids[PAPEIS_ENGINE_V2.indexOf("revisor_literario")] : null,
    input_bundle_hash: "b".repeat(64),
    output_hash: createHashForTest(papel),
    attempt: 1,
    payload: {
      finalidade: "prova_papeis_reais_sem_escrita",
      head_commit: HEAD,
      proof_fingerprint: fp,
      ...(papel === "revisor_literario" ? { veredito_triagem: "reprovado" } : {}),
      ...(papel === "revisor_decisao" ? { gatilho: "fechamento", veredito_consolidado: "aprovado" } : {}),
    },
    started_at: "2026-08-11T11:58:00.000Z",
    finished_at: "2026-08-11T11:59:00.000Z",
  }));
}

function createHashForTest(valor: string): string {
  return Buffer.from(valor).toString("hex").padEnd(64, "0").slice(0, 64);
}

class ClienteLedgerFake implements ClienteSupabaseProva {
  tabelas: string[] = [];
  leituras = 0;

  constructor(private readonly runs: RunBancoProva[], private readonly alterarPayloadNaSegundaLeitura = false) {}

  from(tabela: string) {
    this.tabelas.push(tabela);
    const cadeia = {
      select: () => cadeia,
      eq: () => cadeia,
      gte: () => cadeia,
      order: async () => {
        this.leituras += 1;
        const data = structuredClone(this.runs);
        if (this.alterarPayloadNaSegundaLeitura && this.leituras === 2) data[0].payload.finalidade = "alterada-concorrente";
        return { data, error: null };
      },
    };
    return cadeia;
  }
}

describe("smoke-provedor endurecido", () => {
  it("aceita objeto JSON puro ou um unico fence json", () => {
    expect(extrairObjetoJsonUnico(' {"ok":true,"eco":"prontidao"} ')).toEqual({ ok: true, eco: "prontidao" });
    expect(extrairObjetoJsonUnico('```json\n{"ok":true,"eco":"prontidao"}\n```')).toEqual({ ok: true, eco: "prontidao" });
  });

  it("recusa texto extra, objetos multiplos e fences ambiguos sem ecoar conteudo", () => {
    const segredo = "segredo-nao-deve-aparecer";
    const casos = [
      `antes {"ok":true} ${segredo}`,
      '{"ok":true}\n{"eco":"prontidao"}',
      '```json\n{"ok":true}\n```\n```json\n{"eco":"prontidao"}\n```',
      '```\n{"ok":true}\n```',
      '```json\n{"ok":true}\n``` depois',
    ];
    for (const caso of casos) {
      try {
        extrairObjetoJsonUnico(caso);
        throw new Error("caso ambiguo aceito");
      } catch (erro) {
        expect(String(erro)).not.toContain(segredo);
        expect(String(erro)).toMatch(/formato=.*bytes=.*sha256_prefix=/);
      }
    }
  });

  it("sem confirmar nao cria provedor, nao chama e nao escreve", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "atelier-smoke-"));
    const saida = path.join(dir, "entrada.json");
    const opcoes: OpcoesSmoke = {
      confirmar: false,
      saida,
      cwd: DIR_WORKER,
      claudeBin: "nao-deve-ser-usado",
      modelo: "claude-sonnet-5",
      projectRef: "projeto",
    };
    let criado = false;
    const resultado = await executarSmoke(opcoes, () => {
      criado = true;
      return new ProvedorRoteirizado();
    }, () => {});
    expect(resultado.passos).toEqual([]);
    expect(criado).toBe(false);
    await expect(readFile(saida, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("exige classes negativas exatas, limita chamadas e emite proveniencia", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "atelier-smoke-"));
    const saida = path.join(dir, "entrada.json");
    await writeFile(saida, "entrada-antiga", "utf8");
    const provedor = new ProvedorRoteirizado();
    let evidenciasInvalidadas = 0;
    const resultado = await executarSmoke(
      { confirmar: true, saida, cwd: DIR_WORKER, claudeBin: "mock", modelo: "claude-sonnet-5", projectRef: "projeto" },
      () => provedor,
      () => { evidenciasInvalidadas += 1; }
    );
    expect(provedor.chamadas).toHaveLength(3);
    expect(evidenciasInvalidadas).toBe(1);
    expect(resultado.quarentena).toBeTruthy();
    expect(await readFile(resultado.quarentena!, "utf8")).toBe("entrada-antiga");
    const documento = JSON.parse(await readFile(saida, "utf8"));
    expect(documento.proveniencia.schema).toBe("evidencia-externa-input/v1");
    expect(documento.proveniencia.produtor).toBe("worker/scripts/smoke-provedor.ts");
    expect(documento.passos.every((passo: { exit_code: number }) => passo.exit_code === 0)).toBe(true);
  });

  it("uma classe negativa errada reprova e nao deixa input novo", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "atelier-smoke-"));
    const saida = path.join(dir, "entrada.json");
    const provedor = new ProvedorRoteirizado();
    provedor.chamar = async (chamada) => {
      provedor.chamadas.push(chamada);
      if (provedor.chamadas.length === 1) return { texto: '{"ok":true,"eco":"prontidao"}', modeloExecutado: chamada.modelo };
      throw new ErroProvedor("PROVEDOR_FALHOU", "classe errada para timeout");
    };
    await expect(executarSmoke(
      { confirmar: true, saida, cwd: DIR_WORKER, claudeBin: "mock", modelo: "claude-sonnet-5", projectRef: "projeto" },
      () => provedor,
      () => {}
    )).rejects.toThrow(/timeout classificado/);
    await expect(readFile(saida, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("relata codigo de falha sanitizado sem expor a mensagem do provedor", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "atelier-smoke-"));
    const saida = path.join(dir, "entrada.json");
    const provedor = new ProvedorRoteirizado();
    provedor.chamar = async (chamada) => {
      provedor.chamadas.push(chamada);
      if (provedor.chamadas.length === 1) {
        throw new ErroProvedor("PROVEDOR_FALHOU", "segredo-nao-deve-aparecer");
      }
      if (provedor.chamadas.length === 2) throw new ErroProvedor("PROVEDOR_TIMEOUT", "timeout esperado");
      throw new ErroProvedor("PROVEDOR_FALHOU", "modelo recusado");
    };
    let mensagem = "";
    try {
      await executarSmoke(
        { confirmar: true, saida, cwd: DIR_WORKER, claudeBin: "mock", modelo: "claude-sonnet-5", projectRef: "projeto" },
        () => provedor,
        () => {}
      );
    } catch (erro) {
      mensagem = String(erro);
    }
    expect(mensagem).toContain("Error:PROVEDOR_FALHOU");
    expect(mensagem).toContain("schema minimo valido");
    expect(mensagem).not.toContain("segredo-nao-deve-aparecer");
    expect(provedor.chamadas).toHaveLength(3);
    await expect(readFile(saida, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });
});

describe("prova read-only dos papeis", () => {
  it("recusa papel historico sem vinculo forte ao HEAD/fingerprint", () => {
    const runs = runsValidos();
    runs[0].payload.head_commit = "c".repeat(40);
    expect(() => validarOnzeRuns(runs, opcoesPapeis("ignorado.json"), HEAD)).toThrow(/HEAD/);
  });

  it("recusa retries e exige exatamente os 11 papeis", () => {
    const runs = runsValidos();
    runs[0].attempt = 2;
    runs.pop();
    expect(() => validarOnzeRuns(runs, opcoesPapeis("ignorado.json"), HEAD)).toThrow(/tentativa 2|observadas 0/);
  });

  it("faz somente duas leituras de engine_runs e grava envelope factual", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "atelier-papeis-"));
    const saida = path.join(dir, "entrada.json");
    await writeFile(saida, "entrada-antiga", "utf8");
    const cliente = new ClienteLedgerFake(runsValidos());
    let evidenciasInvalidadas = 0;
    const urlAnterior = process.env.SUPABASE_URL;
    process.env.SUPABASE_URL = "https://projeto.supabase.co";
    try {
      const resultado = await executarProvaReadOnly(opcoesPapeis(saida), {
        cliente,
        owner: "22222222-2222-4222-8222-222222222222",
        head: HEAD,
        invalidarEvidenciaFinal: () => { evidenciasInvalidadas += 1; },
      });
      expect(resultado.quantidade).toBe(11);
      expect(cliente.leituras).toBe(2);
      expect(cliente.tabelas).toEqual(["engine_runs", "engine_runs"]);
      expect(evidenciasInvalidadas).toBe(1);
      const documento = JSON.parse(await readFile(saida, "utf8"));
      expect(documento.chamadas_modelo).toBe(0);
      expect(documento.runs_criados).toBe(0);
      expect(documento.tabelas_escritas).toEqual([]);
      expect(documento.proveniencia.fontes.execucoes_reais).toBe("ledger-owner-scoped-observado");
      expect(documento.execucoes_reais.papeis).toHaveLength(11);
    } finally {
      if (urlAnterior === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = urlAnterior;
    }
  });

  it("recusa qualquer mudanca concorrente nos campos selecionados do ledger", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "atelier-papeis-"));
    const saida = path.join(dir, "entrada.json");
    const cliente = new ClienteLedgerFake(runsValidos(), true);
    const urlAnterior = process.env.SUPABASE_URL;
    process.env.SUPABASE_URL = "https://projeto.supabase.co";
    try {
      await expect(executarProvaReadOnly(opcoesPapeis(saida), {
        cliente,
        owner: "22222222-2222-4222-8222-222222222222",
        head: HEAD,
        invalidarEvidenciaFinal: () => {},
      })).rejects.toThrow(/ledger mudou/);
      await expect(readFile(saida, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      if (urlAnterior === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = urlAnterior;
    }
  });
});
