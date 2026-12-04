import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAllCertificates, getCertificateById } from "@/lib/content/certificates";
import { buildMetadata } from "@/lib/seo/metadata";
import { formatDate } from "@/lib/utils/format";

export const dynamicParams = false;

export function generateStaticParams() {
  return getAllCertificates().map((c) => ({ id: c.id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const cert = getCertificateById(id);
  if (!cert) return {};
  return {
    ...buildMetadata({
      title: `Certificate ${cert.id}`,
      description: `Kakrat certificate of publication issued to ${cert.writer.name}.`,
      path: `/verify/${cert.id}`,
    }),
    robots: { index: false, follow: true },
  };
}

export default async function CertificatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const cert = getCertificateById(id);
  if (!cert) notFound();
  const valid = !cert.revoked;

  return (
    <div className="mx-auto max-w-2xl px-6 py-14" data-pagefind-ignore="all">
      <p className="text-sm uppercase tracking-wide text-ink-muted">
        Certificate verification
      </p>
      <h1 className="mt-2 font-display text-4xl text-ink">
        {valid ? "This certificate is genuine" : "This certificate has been withdrawn"}
      </h1>

      <div
        className={`mt-6 rounded-sm border px-6 py-5 ${
          valid ? "border-line bg-surface" : "border-accent bg-surface"
        }`}
      >
        <p className={`font-medium ${valid ? "text-ink" : "text-accent"}`}>
          {valid ? "✓ Valid, issued by Kakrat" : `✗ Withdrawn: ${cert.revoked}`}
        </p>
        <dl className="mt-4 grid grid-cols-[9rem_1fr] gap-x-4 gap-y-3 text-ink">
          <dt className="text-ink-muted">Certificate ID</dt>
          <dd className="font-mono">{cert.id}</dd>
          <dt className="text-ink-muted">Awarded to</dt>
          <dd>
            <Link href={`/authors/${cert.writer.id}`} className="text-accent hover:underline">
              {cert.writer.name}
            </Link>
          </dd>
          <dt className="text-ink-muted">For the article</dt>
          <dd>
            <Link href={`/articles/${cert.piece.slug}`} className="text-accent hover:underline">
              {cert.piece.title}
            </Link>
          </dd>
          <dt className="text-ink-muted">Published</dt>
          <dd>{formatDate(new Date(cert.piece.publishedAt))}</dd>
          <dt className="text-ink-muted">Issued</dt>
          <dd>{formatDate(new Date(cert.issuedAt))}</dd>
          {cert.sha256 && (
            <>
              <dt className="text-ink-muted">PDF fingerprint</dt>
              <dd className="break-all font-mono text-xs leading-relaxed">
                SHA-256 {cert.sha256}
              </dd>
            </>
          )}
        </dl>
      </div>

      <p className="mt-6 text-sm text-ink-muted">
        Kakrat keeps the record of every certificate it issues on this page. If
        the name, article or ID on a certificate differ from what you see here,
        the certificate has been altered.
        {cert.sha256 &&
          " To check a PDF copy is exactly the one we issued, compare its SHA-256 fingerprint with the one above."}{" "}
        Questions? Write to{" "}
        <a href="mailto:mail@kakrat.com" className="text-accent hover:underline">
          mail@kakrat.com
        </a>
        .
      </p>
      <p className="mt-4 text-sm">
        <Link href="/verify" className="text-accent hover:underline">
          Check another certificate
        </Link>
      </p>
    </div>
  );
}
