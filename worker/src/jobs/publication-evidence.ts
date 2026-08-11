import path from "node:path";
import { fileURLToPath } from "node:url";
import manifest from "../../skill-patches/manifest.json";
import { QualityBlockedError } from "../job-errors.js";
import { metaResidual } from "../sanitize.js";
import { verifySkillManifest, type SkillManifest } from "../skill-manifest.js";
import type { PublicationEvidence } from "../publication-gate.js";
import type { QualityState } from "../quality-state.js";

export interface PublicationChapterEvidence {
  numero: number;
  text: string;
  quality: QualityState | null;
}

function normalizedNewlines(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

export function expectedChapterCount(value: unknown): number {
  const total = Number(value);
  if (!Number.isInteger(total) || total < 1) {
    throw new QualityBlockedError(
      "PUBLICATION_EVIDENCE",
      ["TOTAL_CAPITULOS_AUSENTE: publicação exige total_capitulos canônico positivo"],
    );
  }
  return total;
}

export function manuscriptMatchesCanonicalChapters(
  manuscriptText: string,
  chapters: Array<Pick<PublicationChapterEvidence, "numero" | "text">>,
): boolean {
  const ordered = [...chapters].sort((a, b) => a.numero - b.numero);
  if (ordered.some((chapter, index) => chapter.numero !== index + 1)) return false;
  const texts = ordered.map((chapter) => normalizedNewlines(chapter.text));
  const manuscript = normalizedNewlines(manuscriptText);
  const runner = texts.map((text) => `${text.trimEnd()}\n`).join("\n\n");
  const hydrated = `${texts.map((text) => text.trim()).join("\n\n---\n\n")}\n`;
  const v2 = `${texts.map((text) => text.trim()).join("\n\n")}\n`;
  return manuscript === runner || manuscript === hydrated || manuscript === v2;
}

export function buildPublicationEvidence(input: {
  chaptersExpected: unknown;
  chapters: PublicationChapterEvidence[];
  manuscriptText: string;
  epubPresent: boolean;
  epubMatchesManifest: boolean;
  skillManifestValid: boolean;
}): PublicationEvidence {
  return {
    chaptersExpected: expectedChapterCount(input.chaptersExpected),
    chapters: input.chapters,
    manuscriptText: input.manuscriptText,
    manuscriptMatchesChapters: manuscriptMatchesCanonicalChapters(input.manuscriptText, input.chapters),
    epubPresent: input.epubPresent,
    epubMatchesManifest: input.epubMatchesManifest,
    metaTextFree: [input.manuscriptText, ...input.chapters.map((chapter) => chapter.text)]
      .every((text) => metaResidual(text) === null),
    continuityValid: input.chapters.every((chapter) =>
      chapter.quality?.status === "approved" || chapter.quality?.status === "approved_with_exception"
    ),
    skillManifestValid: input.skillManifestValid,
  };
}

export function assertEpubValidationSucceeded(result: { code: number; out?: string; err?: string }): void {
  if (result.code === 0) return;
  const detail = (result.err || result.out || "sem detalhe").trim().slice(-400);
  throw new QualityBlockedError(
    "EPUB_VALIDATION",
    [`EPUB_INVALIDO: validate_epub reprovou (rc=${result.code}): ${detail}`],
  );
}

export function assertEpubBuildSucceeded(result: { code: number; out?: string; err?: string }, outputExists: boolean): void {
  if (result.code === 0 && outputExists) return;
  const detail = (result.err || result.out || "sem detalhe").trim().slice(-400);
  throw new QualityBlockedError(
    "EPUB_BUILD",
    [`EPUB_BUILD_FALHOU: builder rc=${result.code}, saída_nova=${outputExists}: ${detail}`],
  );
}

export async function verifyInstalledSkillManifest(runnerPath: string): Promise<boolean> {
  if (!runnerPath) return false;
  const sourceRoot = fileURLToPath(new URL("../../skill-patches/", import.meta.url));
  const installedRoot = path.dirname(path.dirname(path.dirname(runnerPath)));
  const result = await verifySkillManifest(manifest as SkillManifest, sourceRoot, installedRoot);
  return result.ok;
}
