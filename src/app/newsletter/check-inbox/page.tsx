import type { Metadata } from "next";
import Link from "next/link";
import { buildMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = {
  ...buildMetadata({
    title: "Check your inbox",
    description: "One more step to subscribe to the Kakrat newsletter.",
    path: "/newsletter/check-inbox",
  }),
  robots: { index: false, follow: false },
};

/** Where a sign-up lands when the reader's browser runs no JavaScript. */
export default function CheckInboxPage() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-20">
      <h1 className="font-display text-4xl text-ink">Check your inbox</h1>
      <p className="mt-4 text-ink">
        If the address was typed correctly, a link from Kakrat is on its way to it. Press the link to confirm. If it
        isn&apos;t there in a few minutes, look in spam, or{" "}
        <Link href="/about#subscribe" className="text-accent underline underline-offset-2">
          try again
        </Link>
        .
      </p>
    </div>
  );
}
