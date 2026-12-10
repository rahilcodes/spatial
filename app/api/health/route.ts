import { NextResponse } from "next/server";
import { pingDb } from "@/lib/db";
import { mailBudget } from "@/lib/mailer";

export const dynamic = "force-dynamic";

/**
 * Deployment health check: which env vars are present (booleans only, never
 * values), whether the database answers, and how much of today's email
 * allowance is used (counts only). Hostnames are masked in errors.
 */
const has = (key: string) => Boolean(process.env[key]);

function sanitize(message: string | undefined): string {
  return (message ?? "unknown error")
    .replace(/\b[\w.-]+\.(neon\.tech|amazonaws\.com|vercel-storage\.com)\b/gi, "<db-host>")
    .replace(/postgres(ql)?:\/\/\S+/gi, "<connection-string>")
    .slice(0, 240);
}

export async function GET() {
  const env = {
    DATABASE_URL: has("DATABASE_URL"),
    BLOB_READ_WRITE_TOKEN: has("BLOB_READ_WRITE_TOKEN"),
    SMTP: has("SMTP_HOST") && has("SMTP_USER") && has("SMTP_PASS"),
    LEADS_NOTIFY_EMAIL: has("LEADS_NOTIFY_EMAIL"),
    ADMIN_PASSWORD: has("ADMIN_PASSWORD"),
    AUTH_SECRET: has("AUTH_SECRET"),
    NEXT_PUBLIC_OTP_ENABLED: process.env.NEXT_PUBLIC_OTP_ENABLED ?? "(unset)",
    NEXT_PUBLIC_CLARITY_ID: has("NEXT_PUBLIC_CLARITY_ID"),
  };

  const started = Date.now();
  let db = "ok";
  try {
    await pingDb();
  } catch (e) {
    const err = e as { code?: string; message?: string };
    db = `${err.code ?? "ERROR"}: ${sanitize(err.message)}`;
  }

  const dbMs = Date.now() - started;

  // Verification codes stop when the provider's daily allowance is used up
  // (limit: null = no daily cap applies).
  let mail: { dailyLimit: number | null; usedToday: number; remainingToday: number | null } | string;
  try {
    const b = await mailBudget();
    mail = { dailyLimit: b.limit, usedToday: b.used, remainingToday: b.remaining };
  } catch {
    mail = "unavailable";
  }

  return NextResponse.json(
    {
      ok: db === "ok",
      db,
      dbMs,
      mail,
      env,
      region: process.env.VERCEL_REGION ?? null,
      checkedAt: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
