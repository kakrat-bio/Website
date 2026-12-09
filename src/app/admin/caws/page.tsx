import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo/metadata";
import { CawsAdmin } from "@/components/rookery/CawsAdmin";

export const metadata: Metadata = {
  ...buildMetadata({
    title: "Caws",
    description: "Internal moderation tool for The Rookery.",
    path: "/admin/caws",
  }),
  robots: { index: false, follow: false },
};

export default function CawsAdminPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-14">
      <h1 className="font-display text-4xl text-ink">Caws</h1>
      <p className="mt-2 text-sm text-ink-muted">
        Caws sent to The Rookery (/rookery). Same password as comments. Nothing appears on the site until you approve
        it; you can edit a caw first. Approving or rejecting doesn&apos;t email anyone.
      </p>
      <div className="mt-8">
        <CawsAdmin />
      </div>
    </div>
  );
}
