import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo/metadata";
import { VerifyLookup } from "@/components/verify/VerifyLookup";

export const metadata: Metadata = {
  ...buildMetadata({
    title: "Verify a certificate",
    description: "Check that a Kakrat certificate of publication is genuine.",
    path: "/verify",
  }),
  robots: { index: false, follow: true },
};

export default function VerifyPage() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-14" data-pagefind-ignore="all">
      <h1 className="font-display text-4xl text-ink">Verify a certificate</h1>
      <p className="mt-3 text-ink-muted">
        Every certificate of publication from Kakrat has an ID like
        KKR-C-2026-0001 and a QR code. Scan the code, or type the ID below, to
        see our record of it.
      </p>
      <div className="mt-8">
        <VerifyLookup />
      </div>
    </div>
  );
}
