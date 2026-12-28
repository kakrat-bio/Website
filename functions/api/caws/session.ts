// The 30-day sign-in for /admin/caws, like the newsletter page's: a correct
// password sets a signed, HttpOnly cookie that only /api/caws/admin receives.
// It signs this page in and no other. Changing the password signs every
// browser out. `Authorization: Bearer <password>` still works too.

import { adminSecret, hmac, safeEqual } from "../newsletter/shared";

type SecretEnv = { COMMENTS_ADMIN_SECRET?: string; PUBLISH_SECRET?: string };

const COOKIE = "kakrat_caws_admin";
const SESSION_DAYS = 30;
const ATTRS = "Path=/api/caws/admin; HttpOnly; Secure; SameSite=Strict";

const sign = (secret: string, expires: number | string) => hmac(secret, `caws-admin:${expires}`);

export const cawsPassword = (env: SecretEnv) => adminSecret(env);

export async function sessionCookie(env: SecretEnv, now = Date.now()): Promise<string> {
  const expires = now + SESSION_DAYS * 86_400_000;
  return `${COOKIE}=${expires}.${await sign(cawsPassword(env), expires)}; Max-Age=${SESSION_DAYS * 86_400}; ${ATTRS}`;
}
export const clearCookie = `${COOKIE}=; Max-Age=0; ${ATTRS}`;

export async function isCawsAdmin(request: Request, env: SecretEnv, now = Date.now()): Promise<boolean> {
  const secret = cawsPassword(env);
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  if (header.startsWith("Bearer ") && safeEqual(header.slice(7), secret)) return true;
  const cookie = (request.headers.get("cookie") ?? "")
    .split(/;\s*/)
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  const m = /^(\d+)\.([0-9a-f]{64})$/.exec(cookie ?? "");
  if (!m || Number(m[1]) < now) return false;
  return safeEqual(m[2], await sign(secret, m[1]));
}
