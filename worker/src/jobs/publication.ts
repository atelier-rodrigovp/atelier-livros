import { QualityBlockedError } from "../job-errors.js";
import { InfrastructureRetryError } from "../job-errors.js";
import { decidePublication, type PublicationEvidence } from "../publication-gate.js";
import { comRetrySb } from "../retry.js";
import { sb } from "../supabase.js";
import { cacheControlUpload } from "../storage-cache.js";
import {
  executePublicationTransaction,
  type PublicationFile,
  type PublicationManifest,
  type PublicationTransactionIO,
} from "../publication-transaction.js";

export async function uploadPublicationBytes(bucket: string, key: string, bytes: Buffer, file: PublicationFile): Promise<void> {
  const contentType = file.kind === "epub" ? "application/epub+zip" : "text/markdown; charset=utf-8";
  const { error } = await comRetrySb(
    () => sb.storage.from(bucket).upload(key, bytes, { contentType, cacheControl: cacheControlUpload(bucket), upsert: true }),
    { tentativas: 5, rotulo: `upload ${bucket}/${key}` },
  );
  if (error) throw new InfrastructureRetryError("supabase-storage", `upload ${bucket}/${key}: ${error.message}`);
}

export async function publicationFilesFromChapters(input: {
  chapters: Array<{ numero: number; file: string }>;
  manuscriptPath: string;
  epubPath: string;
  readText: (path: string) => Promise<string>;
  countWords: (text: string) => number;
}): Promise<PublicationFile[]> {
  const files: PublicationFile[] = await Promise.all(input.chapters.map(async (chapter) => {
    const text = await input.readText(chapter.file);
    return {
      kind: "chapter" as const,
      bucket: "manuscritos" as const,
      localPath: chapter.file,
      filename: `capitulo-${String(chapter.numero).padStart(2, "0")}.md`,
      numero: chapter.numero,
      titulo: text.split("\n").find((line) => line.startsWith("#"))?.replace(/^#+\s*/, "").trim() ?? null,
      palavras: input.countWords(text),
    };
  }));
  files.push({ kind: "manuscript", bucket: "manuscritos", localPath: input.manuscriptPath, filename: "MANUSCRITO-MESTRE.md" });
  files.push({ kind: "epub", bucket: "epubs", localPath: input.epubPath, filename: input.epubPath.split(/[\\/]/).at(-1) ?? "book.epub" });
  return files;
}

export interface PublicationSnapshot {
  files: PublicationFile[];
  bytesByPath: Map<string, Buffer>;
  chapters: Array<{ numero: number; text: string }>;
  manuscriptText: string;
}

export async function snapshotPublication(input: {
  chapters: Array<{ numero: number; file: string }>;
  manuscriptPath: string;
  epubPath: string;
  read: (path: string) => Promise<Buffer>;
  countWords: (text: string) => number;
}): Promise<PublicationSnapshot> {
  const paths = [...input.chapters.map((chapter) => chapter.file), input.manuscriptPath, input.epubPath];
  const buffers = await Promise.all(paths.map((file) => input.read(file)));
  const bytesByPath = new Map(paths.map((file, index) => [file, buffers[index]]));
  const chapters = input.chapters.map((chapter) => ({
    numero: chapter.numero,
    text: bytesByPath.get(chapter.file)!.toString("utf8"),
  }));
  const files = await publicationFilesFromChapters({
    chapters: input.chapters,
    manuscriptPath: input.manuscriptPath,
    epubPath: input.epubPath,
    readText: async (file) => bytesByPath.get(file)!.toString("utf8"),
    countWords: input.countWords,
  });
  return { files, bytesByPath, chapters, manuscriptText: bytesByPath.get(input.manuscriptPath)!.toString("utf8") };
}

function assertEvidenceBijection(evidence: PublicationEvidence, snapshot: PublicationSnapshot): void {
  const evidenceByNumber = new Map(evidence.chapters.map((chapter) => [chapter.numero, chapter.text]));
  const chapterFiles = snapshot.files.filter((file) => file.kind === "chapter");
  const fileNumbers = new Set(chapterFiles.map((file) => file.numero));
  const uniquePaths = new Set(snapshot.files.map((file) => file.localPath));
  const completeKinds = snapshot.files.filter((file) => file.kind === "manuscript").length === 1
    && snapshot.files.filter((file) => file.kind === "epub").length === 1;
  const chaptersMatch = evidenceByNumber.size === evidence.chapters.length
    && chapterFiles.length === evidence.chapters.length
    && fileNumbers.size === evidence.chapters.length
    && snapshot.chapters.every((chapter) => evidenceByNumber.get(chapter.numero) === chapter.text);
  const everyFileSnapshotted = uniquePaths.size === snapshot.files.length
    && snapshot.files.every((file) => snapshot.bytesByPath.has(file.localPath));
  if (!completeKinds || !chaptersMatch || !everyFileSnapshotted || evidence.manuscriptText !== snapshot.manuscriptText) {
    throw new QualityBlockedError("PUBLICATION_BINDING", ["PUBLICATION_EVIDENCE_MISMATCH: evidência e arquivos promovidos não formam bijeção byte a byte"]);
  }
}

export async function publishVerified(input: {
  owner: string;
  projectId: string;
  editionId: string;
  snapshot: PublicationSnapshot;
  evidence: PublicationEvidence;
  stage: string;
}, io: Omit<PublicationTransactionIO, "read" | "upload"> & {
  uploadBytes(bucket: string, storagePath: string, bytes: Buffer, file: PublicationFile): Promise<void>;
}): Promise<PublicationManifest> {
  assertEvidenceBijection(input.evidence, input.snapshot);
  const decision = decidePublication(input.evidence);
  if (decision.decision !== "approved") {
    throw new QualityBlockedError(
      input.stage,
      decision.blockers.map((blocker) => `${blocker.code}: ${blocker.message}`),
      "Gate final de publicação reprovado.",
    );
  }
  return executePublicationTransaction({
    owner: input.owner,
    projectId: input.projectId,
    editionId: input.editionId,
    files: input.snapshot.files,
  }, {
    read: async (localPath) => input.snapshot.bytesByPath.get(localPath)!,
    upload: async (bucket, storagePath, localPath) => {
      const file = input.snapshot.files.find((candidate) => candidate.localPath === localPath)!;
      await io.uploadBytes(bucket, storagePath, input.snapshot.bytesByPath.get(localPath)!, file);
    },
    writeManifest: io.writeManifest,
    promote: io.promote,
  });
}
