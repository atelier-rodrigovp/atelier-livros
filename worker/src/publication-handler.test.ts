import { describe, expect, it } from "vitest";
import { hashText, type QualityState } from "./quality-state.js";
import {
  assertEpubBuildSucceeded,
  assertEpubValidationSucceeded,
  buildPublicationEvidence,
  manuscriptMatchesCanonicalChapters,
} from "./jobs/publication-evidence.js";
import { publishVerified, snapshotPublication } from "./jobs/publication.js";

const approved = (text: string): QualityState => ({
  version: "quality-state-v1",
  status: "approved",
  textHash: hashText(text),
  blockers: [],
  warnings: [],
  evidence: [],
  updatedAt: "2026-01-01T00:00:00.000Z",
});

const chapters = [
  { numero: 1, text: "# Capítulo 1\n\nTexto um.", quality: null as QualityState | null },
  { numero: 2, text: "# Capítulo 2\n\nTexto dois.", quality: null as QualityState | null },
];
chapters.forEach((chapter) => { chapter.quality = approved(chapter.text); });
const manuscript = chapters.map((chapter) => chapter.text).join("\n\n---\n\n") + "\n";
const sourceBytes = new Map<string, Buffer>([
  ["cap1", Buffer.from(chapters[0].text)], ["cap2", Buffer.from(chapters[1].text)],
  ["master", Buffer.from(manuscript)], ["book", Buffer.from("epub")],
]);
const publicationSnapshot = await snapshotPublication({
  chapters: [{ numero: 1, file: "cap1" }, { numero: 2, file: "cap2" }],
  manuscriptPath: "master", epubPath: "book",
  read: async (file) => sourceBytes.get(file)!,
  countWords: (text) => text.split(/\s+/).filter(Boolean).length,
});

function ioSpy() {
  let uploads = 0;
  let promotes = 0;
  const io = {
    writeManifest: async () => {},
    uploadBytes: async () => { uploads++; },
    promote: async () => { promotes++; },
  };
  return { io, get uploads() { return uploads; }, get promotes() { return promotes; } };
}

function evidence(overrides: Partial<Parameters<typeof buildPublicationEvidence>[0]> = {}) {
  return buildPublicationEvidence({
    chaptersExpected: 2,
    chapters,
    manuscriptText: manuscript,
    epubPresent: true,
    epubMatchesManifest: true,
    skillManifestValid: true,
    ...overrides,
  });
}

describe("handler de publicação fail-closed", () => {
  it("validate_epub rc != 0 bloqueia antes de qualquer publicação", async () => {
    const spy = ioSpy();
    await expect((async () => {
      assertEpubValidationSucceeded({ code: 2, err: "epubcheck falhou" });
      await publishVerified({ owner: "o", projectId: "p", editionId: "e", snapshot: publicationSnapshot, evidence: evidence(), stage: "EPUB_PUBLICATION_GATE" }, spy.io);
    })()).rejects.toMatchObject({ blockers: expect.arrayContaining([expect.stringContaining("EPUB_INVALIDO")]) });
    expect(spy.uploads).toBe(0);
    expect(spy.promotes).toBe(0);
  });

  it.each([
    ["meta-texto", { manuscriptText: `${manuscript}\n<!-- pipeline -->` }],
    ["skill drift", { skillManifestValid: false }],
    ["mestre reordenado", { manuscriptText: [...chapters].reverse().map((c) => c.text).join("\n\n---\n\n") }],
    ["mestre com conteúdo extra", { manuscriptText: `${manuscript}\nconteúdo extra` }],
  ])("%s nunca faz upload nem promote", async (_name, overrides) => {
    const spy = ioSpy();
    await expect(publishVerified({ owner: "o", projectId: "p", editionId: "e", snapshot: publicationSnapshot, evidence: evidence(overrides), stage: "EPUB_PUBLICATION_GATE" }, spy.io)).rejects.toThrow();
    expect(spy.uploads).toBe(0);
    expect(spy.promotes).toBe(0);
  });

  it("total canônico ausente bloqueia antes do gate", async () => {
    const spy = ioSpy();
    await expect((async () => {
      const invalidEvidence = evidence({ chaptersExpected: null });
      await publishVerified({ owner: "o", projectId: "p", editionId: "e", snapshot: publicationSnapshot, evidence: invalidEvidence, stage: "EPUB_PUBLICATION_GATE" }, spy.io);
    })()).rejects.toMatchObject({ blockers: expect.arrayContaining([expect.stringContaining("TOTAL_CAPITULOS_AUSENTE")]) });
    expect(spy.uploads).toBe(0);
    expect(spy.promotes).toBe(0);
  });

  it("evidência íntegra publica uma única vez", async () => {
    const spy = ioSpy();
    await publishVerified({ owner: "o", projectId: "p", editionId: "e", snapshot: publicationSnapshot, evidence: evidence(), stage: "EPUB_PUBLICATION_GATE" }, spy.io);
    expect(spy.uploads).toBe(4);
    expect(spy.promotes).toBe(1);
  });

  it("caracteriza consolidação real do runner com três quebras entre capítulos", () => {
    const runnerOutput = chapters.map((chapter) => `${chapter.text.trimEnd()}\n`).join("\n\n");
    expect(runnerOutput).toContain("Texto um.\n\n\n# Capítulo 2");
    expect(manuscriptMatchesCanonicalChapters(runnerOutput, chapters)).toBe(true);
    expect(manuscriptMatchesCanonicalChapters(manuscript, chapters)).toBe(true);
    expect(manuscriptMatchesCanonicalChapters(`${manuscript}\nextra`, chapters)).toBe(false);
    expect(manuscriptMatchesCanonicalChapters([...chapters].reverse().map((c) => `${c.text.trimEnd()}\n`).join("\n\n"), chapters)).toBe(false);
  });

  it("bloqueia arquivo de capítulo omitido e bytes divergentes da evidência", async () => {
    for (const snapshot of [
      { ...publicationSnapshot, files: publicationSnapshot.files.filter((file) => file.numero !== 2) },
      { ...publicationSnapshot, chapters: publicationSnapshot.chapters.map((chapter) => chapter.numero === 1 ? { ...chapter, text: `${chapter.text} alterado` } : chapter) },
    ]) {
      const spy = ioSpy();
      await expect(publishVerified({ owner: "o", projectId: "p", editionId: "e", snapshot, evidence: evidence(), stage: "PUBLICATION_GATE" }, spy.io))
        .rejects.toMatchObject({ blockers: expect.arrayContaining([expect.stringContaining("PUBLICATION_EVIDENCE_MISMATCH")]) });
      expect(spy.uploads).toBe(0);
      expect(spy.promotes).toBe(0);
    }
  });

  it("arquivo EPUB stale não mascara builder nonzero", () => {
    expect(() => assertEpubBuildSucceeded({ code: 1, err: "builder falhou" }, true))
      .toThrow("Qualidade bloqueada");
  });
});
