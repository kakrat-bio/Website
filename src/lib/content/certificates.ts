import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { getAuthorById } from "@/lib/content/authors";
import { getArticleBySlug } from "@/lib/content/articles";
import type { Article, Author } from "@/types/content";

/**
 * Certificates of publication. The register is content/certificates/certificates.json;
 * each entry gets a public page at /verify/<id>, which is what the QR code on the
 * PDF opens. See content/certificates/README.md for how to issue one.
 */
const FILE = path.join(process.cwd(), "content", "certificates", "certificates.json");

export const CERT_ID_PATTERN = /^KKR-C-\d{4}-\d{4}$/;

const certificateSchema = z.object({
  id: z.string().regex(CERT_ID_PATTERN),
  author: z.string(),
  article: z.string(),
  issuedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** SHA-256 of the issued PDF, so anyone can check their copy is unaltered. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  /** Set if a certificate is ever withdrawn; the page then says so. */
  revoked: z.string().optional(),
});

export type Certificate = z.infer<typeof certificateSchema> & {
  writer: Author;
  piece: Article;
};

export function getAllCertificates(): Certificate[] {
  const raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
  const list = z.array(certificateSchema).parse(raw);
  const seen = new Set<string>();
  return list.map((c) => {
    if (seen.has(c.id)) throw new Error(`Duplicate certificate id ${c.id}`);
    seen.add(c.id);
    const writer = getAuthorById(c.author);
    const piece = getArticleBySlug(c.article);
    if (!writer) throw new Error(`Certificate ${c.id}: unknown author "${c.author}"`);
    if (!piece) throw new Error(`Certificate ${c.id}: unknown article "${c.article}"`);
    if (!piece.authors.includes(c.author)) {
      throw new Error(`Certificate ${c.id}: ${c.author} is not an author of ${c.article}`);
    }
    return { ...c, writer, piece };
  });
}

export function getCertificateById(id: string): Certificate | undefined {
  return getAllCertificates().find((c) => c.id === id.toUpperCase());
}
