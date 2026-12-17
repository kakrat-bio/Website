import type { Metadata } from "next";
import { SingleCaw } from "@/components/rookery/SingleCaw";
import { buildMetadata } from "@/lib/seo/metadata";

// The share page of one caw: /rookery/caw?id=12. The caw loads in the browser;
// functions/rookery/caw.ts rewrites these tags per caw so link previews show
// the writer's own card. Not indexed: the caws themselves live on /rookery.
export const metadata: Metadata = {
  ...buildMetadata({
    title: "A caw from The Rookery",
    description: "A short take from a Kakrat reader, on The Rookery.",
    path: "/rookery/caw",
  }),
  robots: { index: false, follow: true },
};

export default function CawPage() {
  return (
    <div className="mx-auto max-w-xl px-6 py-14">
      <p className="font-display text-xl text-ink-muted">From The Rookery</p>
      <div className="mt-6">
        <SingleCaw />
      </div>
    </div>
  );
}
