import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IncrementosLiterarios } from "./IncrementosLiterarios";
import type { ArtefatoLiterarioV2, FatoTemporalV2, InconsistenciaV2 } from "@/lib/engineV2";

const artefato = (over: Partial<ArtefatoLiterarioV2> = {}): ArtefatoLiterarioV2 => ({
  id: "a1", project_id: "p1", artifact_schema: "persona/v1", artifact_kind: "persona_persistente",
  scope_type: "project", scope_id: "p1", version: 2, status: "pending_approval",
  content: { voz: "contida", ritmo: "variável" }, provenance: [{ run_id: "r1" }],
  content_hash: "abcdef1234567890", valid_from: "2026-08-11T10:00:00Z",
  created_at: "2026-08-11T10:00:00Z", updated_at: "2026-08-11T10:00:00Z", ...over,
});

const fato: FatoTemporalV2 = {
  id: "f1", project_id: "p1", entity_key: "lia", attribute: "local",
  value: "Recife", valid_from_chapter: 2, valid_until_chapter: null,
  evidence: { trecho: "na ponte" }, confidence: 0.92, origin: { run_id: "r2" },
  contradicts_ids: [], source_hash: "hash-fato", created_at: "2026-08-11T10:00:00Z",
};

const inconsistencia: InconsistenciaV2 = {
  id: "i1", project_id: "p1", family: "continuidade", subtype: "localização", severity: "maior",
  prior_fact: {}, prior_evidence: { trecho: "Recife" }, contradiction: {}, later_evidence: { trecho: "Olinda" },
  chapters: [2, 4], offsets: {}, explanation: "A personagem aparece em cidades distintas sem transição registrada.",
  confidence: 0.88, detector: "grafo", detector_version: "1.0", disposition: "revisar",
  source_hashes: ["h1", "h2"], created_at: "2026-08-11T10:00:00Z",
};

describe("IncrementosLiterarios", () => {
  it("mostra conteúdo, status, proveniência, grafo e inconsistências sem emitir veredito", () => {
    const html = renderToStaticMarkup(
      <IncrementosLiterarios artefatos={[artefato()]} fatos={[fato]} inconsistencias={[inconsistencia]} />
    );
    expect(html).toContain("Persona narrativa");
    expect(html).toContain("aguarda aprovação");
    expect(html).toContain("Proveniência registrada");
    expect(html).toContain("Grafo temporal");
    expect(html).toContain("Recife");
    expect(html).toContain("Inconsistências");
    expect(html).toContain("sem transição registrada");
    expect(html).toMatch(/consultiv/);
  });

  it("expõe aprovação somente para persona/mapa em estado suportado", () => {
    const aprovar = async () => {};
    const html = renderToStaticMarkup(
      <IncrementosLiterarios
        artefatos={[
          artefato(),
          artefato({ id: "a2", artifact_kind: "pairwise", status: "pending_approval" }),
          artefato({ id: "a3", artifact_kind: "mapa_diferenciacao", status: "approved" }),
        ]}
        fatos={[]}
        inconsistencias={[]}
        onAprovar={aprovar}
      />
    );
    expect((html.match(/>Aprovar esta versão</g) ?? []).length).toBe(1);
    expect(html).toContain("vinculada ao hash atual");
  });

  it("tem estados vazios e falha parcial honesta", () => {
    const vazio = renderToStaticMarkup(<IncrementosLiterarios artefatos={[]} fatos={[]} inconsistencias={[]} />);
    expect(vazio).toContain("Nenhuma versão de persona");
    expect(vazio).toContain("Nenhum fato temporal");
    expect(vazio).toContain("Nenhuma inconsistência");

    const erro = renderToStaticMarkup(
      <IncrementosLiterarios artefatos={[]} fatos={[]} inconsistencias={[]} erro="permission denied" onTentarNovamente={() => {}} />
    );
    expect(erro).toContain("permission denied");
    expect(erro).toContain("Tentar novamente");
  });
});
