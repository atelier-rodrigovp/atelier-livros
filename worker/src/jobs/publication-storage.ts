import { InfrastructureRetryError } from "../job-errors.js";
import type { PublicationFile } from "../publication-transaction.js";
import { comRetrySb } from "../retry.js";
import { sb } from "../supabase.js";
import { cacheControlUpload } from "../storage-cache.js";

/** Adaptador de infraestrutura; mantém o gate e a transação de publicação testáveis sem credenciais. */
export async function uploadPublicationBytes(
  bucket: string,
  key: string,
  bytes: Buffer,
  file: PublicationFile,
): Promise<void> {
  const contentType = file.kind === "epub" ? "application/epub+zip" : "text/markdown; charset=utf-8";
  const { error } = await comRetrySb(
    () => sb.storage.from(bucket).upload(key, bytes, {
      contentType,
      cacheControl: cacheControlUpload(bucket),
      upsert: true,
    }),
    { tentativas: 5, rotulo: `upload ${bucket}/${key}` },
  );
  if (error) {
    throw new InfrastructureRetryError("supabase-storage", `upload ${bucket}/${key}: ${error.message}`);
  }
}
