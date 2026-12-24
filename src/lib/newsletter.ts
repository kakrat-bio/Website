import { NEWSLETTER_ENDPOINT, SIGNUP_SHEET_URL } from "@/lib/seo/constants";

export type SubscribeResult = { ok: true } | { ok: false; error: string; suggestion?: string };

/**
 * Signs someone up from the browser. The server stores the address as
 * "pending" and emails a link; nobody gets a newsletter until they press it.
 * Once the server has accepted the address, a copy (first name, email, page)
 * goes to the "Kakrat subscribers" Google Sheet. That copy is only a log: it
 * holds everyone who asked, not everyone who confirmed.
 */
export async function subscribe(input: { email: string; firstName: string; page: string; website?: string }): Promise<SubscribeResult> {
  try {
    const res = await fetch(NEWSLETTER_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: input.email, first_name: input.firstName, page: input.page, website: input.website ?? "" }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; suggestion?: string };
    if (!res.ok || !data.ok)
      return { ok: false, error: data.error || "That didn't go through. Please try again.", suggestion: data.suggestion };
  } catch {
    return { ok: false, error: "That didn't go through. Please check your connection and try again." };
  }
  try {
    if (SIGNUP_SHEET_URL && !input.website)
      navigator.sendBeacon(SIGNUP_SHEET_URL, new URLSearchParams({ email: input.email, name: input.firstName, page: input.page }));
  } catch {
    // The sheet is a convenience copy; never let it spoil a sign-up.
  }
  return { ok: true };
}
