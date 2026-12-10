import { NextRequest, NextResponse } from "next/server";
import { EMAIL_RE, GRANT_TTL_SECONDS, issueGrant, normalizeEmail, OTP_ENABLED, verifyOtp } from "@/lib/otp";

const PURPOSES = ["download", "careers"];

export async function POST(req: NextRequest) {
  if (!OTP_ENABLED) return NextResponse.json({ ok: true, otpDisabled: true });

  const body = await req.json().catch(() => null);
  const email = normalizeEmail(String(body?.email || ""));
  const purpose = String(body?.purpose || "");
  const code = String(body?.code || "");
  if (!PURPOSES.includes(purpose)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: "Enter the email address the code was sent to." }, { status: 400 });
  // Same binding as when the code was issued: the email for careers, the file id for downloads.
  const ref = purpose === "careers" ? email : String(body?.ref || "");
  if (purpose === "download" && !/^\d{1,9}$/.test(ref)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  let result: { ok: boolean; reason?: string };
  try {
    result = await verifyOtp(email, purpose, ref, code);
  } catch (e) {
    console.error("[otp] verify failed", { message: (e as Error)?.message?.slice(0, 160) });
    return NextResponse.json({ error: "Something went wrong on our side. Please try again in a moment." }, { status: 500 });
  }
  if (!result.ok) return NextResponse.json({ error: result.reason }, { status: 400 });

  // Grant binds to the download id (download) or the verified email (careers).
  const grant = issueGrant(purpose, ref);
  const cookieName = purpose === "careers" ? "sa_careers_grant" : `sa_dl_grant_${ref}`;

  const res = NextResponse.json({ ok: true, verified: true, validForMinutes: GRANT_TTL_SECONDS / 60 });
  res.cookies.set(cookieName, grant, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: GRANT_TTL_SECONDS,
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
