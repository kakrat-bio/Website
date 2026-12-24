import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo/metadata";
import { ConfirmSubscription } from "@/components/newsletter/ConfirmSubscription";

export const metadata: Metadata = {
  ...buildMetadata({
    title: "Confirm your subscription",
    description: "Confirm your subscription to the Kakrat newsletter.",
    path: "/newsletter/confirm",
  }),
  robots: { index: false, follow: false },
};

export default function ConfirmPage() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-20">
      <ConfirmSubscription />
    </div>
  );
}
