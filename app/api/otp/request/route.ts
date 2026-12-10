import { NextRequest, NextResponse } from "next/server";
import { deleteOtp, recentOtpCount, recentOtpCountByIp } from "@/lib/db";
import { CODE_TTL_MINUTES, createOtp, EMAIL_RE, ipTag, normalizeEmail, OTP_ENABLED } from "@/lib/otp";
import { mailBudget, sendOtpEmail, SMTP_CONFIGURED } from "@/lib/mailer";
import { SITE } from "@/lib/data";

const PURPOSES = ["download", "careers"];

/** Seconds a visitor waits before asking for another code (the form shows a countdown). */
const RESEND_AFTER_SECONDS = 30;
const MAX_PER_EMAIL_PER_HOUR = 5;
const MAX_PER_IP_PER_HOUR = 30;

/**
 * Local-development convenience only: with no SMTP configured the code is
 * returned to the form so the flow can be exercised. Never on the live site —
 * there a code only ever travels by email.
 */
const DEV_ECHO = !SMTP_CONFIGURED && !process.env.VERCEL;

const fail = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, ...extra }, { status });

export async function POST(req: NextRequest) {
  if (!OTP_ENABLED) return NextResponse.json({ ok: true, otpDisabled: true });

  const body = await req.json().catch(() => null);
  const email = normalizeEmail(String(body?.email || ""));
  const purpose = String(body?.purpose || "");

  if (!EMAIL_RE.test(email) || email.length > 200) return fail(400, "Enter a valid email address.");
  if (!PURPOSES.includes(purpose)) return fail(400, "Invalid request.");
  // A careers code is always bound to the address it was sent to; a download code to the file.
  const ref = purpose === "careers" ? email : String(body?.ref || "");
  if (purpose === "download" && !/^\d{1,9}$/.test(ref)) return fail(400, "Invalid request.");

  try {
    const ip = ipTag(req.headers.get("x-forwarded-for"));

    if ((await recentOtpCount(email, RESEND_AFTER_SECONDS)) >= 1) {
      return fail(429, `A code was just sent to this address. Please wait ${RESEND_AFTER_SECONDS} seconds before asking for another.`, {
        resendAfterSeconds: RESEND_AFTER_SECONDS,
      });
    }
    if ((await recentOtpCount(email, 3600)) >= MAX_PER_EMAIL_PER_HOUR) {
      return fail(429, "Too many codes have been requested for this address. Please try again in an hour.");
    }
    if ((await recentOtpCountByIp(ip, 3600)) >= MAX_PER_IP_PER_HOUR) {
      return fail(429, "Too many requests from this network. Please try again in an hour.");
    }

    if (!SMTP_CONFIGURED) {
      if (!DEV_ECHO) {
        console.error("[otp] SMTP is not configured — verification emails cannot be sent");
        return fail(503, `Email verification is unavailable right now. Please email us at ${SITE.email}.`);
      }
      const { code } = await createOtp(email, purpose, ref, ip);
      return NextResponse.json({ ok: true, delivered: false, devCode: code, expiresInMinutes: CODE_TTL_MINUTES, resendAfterSeconds: RESEND_AFTER_SECONDS });
    }

    // Don't create a code the provider would only deliver tomorrow.
    const budget = await mailBudget();
    if (budget.remaining !== null && budget.remaining <= 0) {
      console.warn("[otp] request refused — daily email allowance used up", { used: budget.used, limit: budget.limit });
      return fail(
        503,
        `We've reached today's limit for verification emails, so a code can't be sent right now. Please try again tomorrow, or email us at ${SITE.email}.`,
        { reason: "mail_quota" }
      );
    }

    const { code, id } = await createOtp(email, purpose, ref, ip);
    const label = purpose === "careers" ? "your job application" : "your download";
    const sent = await sendOtpEmail(email, code, label);
    if (!sent.ok) {
      await deleteOtp(id).catch(() => {});
      if (sent.reason === "quota") {
        return fail(
          503,
          `We've reached today's limit for verification emails, so a code can't be sent right now. Please try again tomorrow, or email us at ${SITE.email}.`,
          { reason: "mail_quota" }
        );
      }
      return fail(502, `We couldn't send the verification email just now. Please try again in a minute, or email us at ${SITE.email}.`);
    }

    // The code itself is only ever in the email — never in this response or the logs.
    return NextResponse.json({
      ok: true,
      delivered: true,
      expiresInMinutes: CODE_TTL_MINUTES,
      resendAfterSeconds: RESEND_AFTER_SECONDS,
    });
  } catch (e) {
    console.error("[otp] request failed", { message: (e as Error)?.message?.slice(0, 160) });
    return fail(500, "Something went wrong on our side. Please try again in a moment.");
  }
}
