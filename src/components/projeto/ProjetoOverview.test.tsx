import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ProjetoOverview } from "./ProjetoOverview";
import type { OperationalState } from "@/lib/resolveOperationalState";

function estado(overrides: Partial<OperationalState> = {}): OperationalState {
  return {
    situacao: "sem_escrita",
    classe_bloqueio: null,
    badge: "Sem escrita",
    tone: "neutral",
    mensagem_humana: "Escrita ainda não iniciada.",
    diagnostico_tecnico: null,
    contadores: { produzidos: 0, aprovados: 0, sincronizados: 0, em_correcao: 0 },
    capitulo_bloqueado: null,
    blocker_humano: null,
    proxima_acao: "Iniciar escrita",
    engine_info: null,
    botoes: [{ id: "iniciar_escrita", label: "Iniciar escrita", habilitado: true, motivo_indisponivel: null }],
    aviso_fundacao: null,
    correcao_info: null,
    ...overrides,
  };
}

function render(overrides: Partial<OperationalState> = {}) {
  return renderToStaticMarkup(
    <ProjetoOverview
      estado={estado(overrides)}
      status={{ label: "Rascunho", variant: "outline", pulse: false }}
      prontidao={{ local: "LOCAL_OK", preCanary: "PRE", producao: "RELEASE_BLOQUEADO", bloqueios: ["CERTIFICADO"], indisponivel: null }}
      producao="Disponível"
      autorizacao="Projeto autorizado"
      releaseCertificado={false}
      podeLer={false}
      acoes={{ iniciar_escrita: vi.fn(), tentar_agora: vi.fn(), corrigir: vi.fn(), continuar: vi.fn() }}
      onLer={vi.fn()}
      onEditar={vi.fn()}
      onExcluir={vi.fn()}
    />
  );
}

describe("ProjetoOverview", () => {
  it("separa evidências e rotula navegação para escrita honestamente", () => {
    const html = render();
    expect(html).toContain("Prontidão local");
    expect(html).toContain("Autorização");
    expect(html).toContain("Não certificado");
    expect(html).toContain("Ir para Escrita");
    expect(html).not.toContain(">Iniciar escrita</button>");
  });

  it("não oferece CTA durante estado automático sem próxima ação", () => {
    const html = render({
      situacao: "aguardando_correcao",
      proxima_acao: null,
      botoes: [{ id: "tentar_agora", label: "Tentar agora", habilitado: true, motivo_indisponivel: null }],
    });
    expect(html).toContain("Nenhuma ação necessária agora");
    expect(html).not.toContain("Ir para Escrita");
  });

  it("não oferece CTA quando o gate desabilita a ação", () => {
    const html = render({
      proxima_acao: "Iniciar escrita",
      botoes: [{ id: "iniciar_escrita", label: "Iniciar escrita", habilitado: false, motivo_indisponivel: "release ausente" }],
    });
    expect(html).not.toContain("Ir para Escrita");
  });
});
