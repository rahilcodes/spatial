import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { bumpOtpAttempts, consumeOtps, insertOtp, pendingOtps } from "@/lib/db";

export const CODE_TTL_MINUTES = 10;
const CODE_TTL_MS = CODE_TTL_MINUTES * 60 * 1000;
// Long enough to fill in the application form and attach a CV after verifying.
const GRANT_TTL_MS = 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;

/** OTP gating is on by default; set NEXT_PUBLIC_OTP_ENABLED=false to disable everywhere. */
export const OTP_ENABLED = (process.env.NEXT_PUBLIC_OTP_ENABLED ?? "true").toLowerCase() !== "false";
export const GRANT_TTL_SECONDS = GRANT_TTL_MS / 1000;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET not set — add it to .env.local");
  return s;
}
function hmac(data: string): string {
  return createHmac("sha256", secret()).update(data).digest("base64url");
}
export function normalizeEmail(e: string): string {
  return e.trim().toLowerCase();
}
/** One-way tag for a visitor's IP, used only for request limits (the raw address is never stored). */
export function ipTag(ip: string | null | undefined): string {
  const v = (ip ?? "").split(",")[0].trim();
  return v ? hmac(`ip:${v}`).slice(0, 22) : "";
}

/** Generates a 6-digit code, stores its hash, and returns the plaintext for delivery. */
export async function createOtp(email: string, purpose: string, ref: string, ip = ""): Promise<{ code: string; id: number }> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const id = await insertOtp({
    email: normalizeEmail(email),
    purpose,
    ref,
    code_hash: hmac(`${purpose}:${ref}:${code}`),
    expires_at: Date.now() + CODE_TTL_MS,
    ip,
  });
  return { code, id };
}

/**
 * Checks a submitted code against every unused code for this email/purpose.
 * Any unexpired one is accepted (so a "resend" never invalidates an email that
 * is still on its way); wrong guesses are counted on the newest code.
 */
export async function verifyOtp(email: string, purpose: string, ref: string, code: string): Promise<{ ok: boolean; reason?: string }> {
  const digits = code.replace(/\D/g, "");
  if (digits.length !== 6) return { ok: false, reason: "Enter the 6-digit code from the email." };

  const rows = await pendingOtps(normalizeEmail(email), purpose, ref);
  if (rows.length === 0) {
    return { ok: false, reason: "There is no code waiting for this email address — request a new one." };
  }
  const now = Date.now();
  const live = rows.filter((r) => Number(r.expires_at) >= now);
  if (live.length === 0) {
    return { ok: false, reason: `That code has expired (codes last ${CODE_TTL_MINUTES} minutes) — request a new one.` };
  }
  const newest = live[0];
  if (newest.attempts >= MAX_ATTEMPTS) {
    return { ok: false, reason: "Too many incorrect attempts — request a new code." };
  }

  const got = Buffer.from(hmac(`${purpose}:${ref}:${digits}`));
  const matches = (hash: string) => {
    const expected = Buffer.from(hash);
    return expected.length === got.length && timingSafeEqual(expected, got);
  };

  if (live.some((r) => matches(r.code_hash))) {
    await consumeOtps(normalizeEmail(email), purpose, ref);
    return { ok: true };
  }

  await bumpOtpAttempts(newest.id);
  if (rows.some((r) => Number(r.expires_at) < now && matches(r.code_hash))) {
    return { ok: false, reason: "That code has expired — use the code from the most recent email, or request a new one." };
  }
  const left = MAX_ATTEMPTS - (newest.attempts + 1);
  return {
    ok: false,
    reason:
      left > 0
        ? `Incorrect code — check the most recent email and try again (${left} attempt${left === 1 ? "" : "s"} left).`
        : "Too many incorrect attempts — request a new code.",
  };
}

/** Signed, short-lived grant binding purpose+ref (ref = download id, or email for careers). */
export function issueGrant(purpose: string, ref: string): string {
  const exp = String(Date.now() + GRANT_TTL_MS);
  return `${exp}.${hmac(`grant:${purpose}:${ref}:${exp}`)}`;
}
export function verifyGrant(token: string | undefined, purpose: string, ref: string): boolean {
  if (!token) return false;
  const dot = token.indexOf(".");
  if (dot === -1) return false;
  const exp = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  const a = Buffer.from(sig);
  const b = Buffer.from(hmac(`grant:${purpose}:${ref}:${exp}`));
  return a.length === b.length && timingSafeEqual(a, b);
}
