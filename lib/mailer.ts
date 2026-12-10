import nodemailer, { type Transporter } from "nodemailer";
import { logMail, mailsSentToday } from "@/lib/db";

const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;

/** Email delivery is active only when SMTP credentials are configured. */
export const SMTP_CONFIGURED = Boolean(SMTP_HOST && SMTP_PORT && SMTP_USER && SMTP_PASS);

const IS_MAILJET = /mailjet/i.test(SMTP_HOST ?? "");

/**
 * Emails the provider will deliver per UTC day. Mailjet's free plan sends 200 a
 * day and silently HOLDS anything above that until the next day — so a
 * verification code requested after the cap arrives many hours late, already
 * expired, and then uses up the next day's allowance too. We therefore stop at
 * the cap ourselves and tell the visitor, instead of queueing dead codes.
 * Override with MAIL_DAILY_LIMIT (0 = no limit) when the plan or provider changes.
 */
const DAILY_LIMIT = (() => {
  const raw = process.env.MAIL_DAILY_LIMIT;
  if (raw !== undefined && raw.trim() !== "") return Math.max(0, Math.floor(Number(raw)) || 0);
  return IS_MAILJET ? 200 : 0;
})();
/** The last few sends of the day are kept for verification codes; notifications wait in /admin. */
const RESERVED_FOR_CODES = 15;

let transporter: Transporter | null = null;
function getTransport(): Transporter | null {
  if (!SMTP_CONFIGURED) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT),
      secure: Number(SMTP_PORT) === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
      // Fail fast with a real error instead of running into the function time limit.
      connectionTimeout: 6000,
      greetingTimeout: 6000,
      socketTimeout: 8000,
    });
  }
  return transporter;
}

/** Logs a delivery problem without the recipient, the subject, or the code. */
function logMailError(kind: string, e: unknown) {
  const err = e as { code?: string; responseCode?: number; command?: string };
  console.error(`[mail] ${kind} send failed`, { code: err?.code, responseCode: err?.responseCode, command: err?.command });
}

/* ---------------- Daily sending budget ---------------- */

let providerCache: { at: number; day: string; n: number } | null = null;

/** What the provider itself has processed today (Mailjet only) — covers mail this site didn't log. */
async function providerSentToday(): Promise<number | null> {
  if (!IS_MAILJET || !SMTP_CONFIGURED) return null;
  const now = new Date();
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const day = new Date(start).toISOString().slice(0, 10);
  if (providerCache && providerCache.day === day && Date.now() - providerCache.at < 60_000) return providerCache.n;
  try {
    const res = await fetch(
      `https://api.mailjet.com/v3/REST/statcounters?CounterSource=APIKey&CounterTiming=Message&CounterResolution=Day&FromTS=${Math.floor(start / 1000)}`,
      {
        headers: { Authorization: "Basic " + Buffer.from(`${SMTP_USER}:${SMTP_PASS}`).toString("base64") },
        signal: AbortSignal.timeout(2500),
        cache: "no-store",
      }
    );
    if (!res.ok) return providerCache?.day === day ? providerCache.n : null;
    const data = (await res.json()) as { Data?: { Total?: number }[] };
    const n = (data.Data ?? []).reduce((sum, d) => sum + (Number(d.Total) || 0), 0);
    providerCache = { at: Date.now(), day, n };
    return n;
  } catch {
    return providerCache?.day === day ? providerCache.n : null;
  }
}

export type MailBudget = { limit: number | null; used: number; remaining: number | null };

/** Today's sending budget. `limit`/`remaining` are null when no daily cap applies. */
export async function mailBudget(): Promise<MailBudget> {
  if (!DAILY_LIMIT) return { limit: null, used: 0, remaining: null };
  const [own, provider] = await Promise.all([mailsSentToday().catch(() => 0), providerSentToday()]);
  const used = Math.max(own, provider ?? 0);
  return { limit: DAILY_LIMIT, used, remaining: Math.max(0, DAILY_LIMIT - used) };
}

async function recordSend(kind: "otp" | "lead") {
  if (providerCache) providerCache.n += 1;
  await logMail(kind).catch(() => {});
}

/* ---------------- Lead notification ---------------- */

/** Notifies the company inbox of a new lead. Best-effort — never blocks the submission. */
export async function sendLeadNotification(lead: {
  kind: "contact" | "careers";
  name: string;
  email: string;
  topic: string;
  message: string;
  cvUrl?: string | null;
}): Promise<void> {
  const t = getTransport();
  const to = process.env.LEADS_NOTIFY_EMAIL;
  if (!t || !to) return;
  try {
    // The lead is already saved and visible in /admin/leads; when the day's
    // allowance is nearly gone, keep what is left for visitors' verification codes.
    const budget = await mailBudget();
    if (budget.remaining !== null && budget.remaining <= RESERVED_FOR_CODES) {
      console.warn("[mail] lead notification skipped — daily email allowance nearly used", { used: budget.used, limit: budget.limit });
      return;
    }
  } catch {
    // budget check is best-effort
  }
  const from = SMTP_FROM || `Spatial Alphabet <${SMTP_USER}>`;
  const kindLabel = lead.kind === "careers" ? "Job application" : "Contact enquiry";
  const rows: [string, string][] = [
    ["Type", kindLabel],
    ["Name", lead.name],
    ["Email", lead.email],
    [lead.kind === "careers" ? "Role" : "Service", lead.topic || "—"],
    ["Message", lead.message || "—"],
  ];
  if (lead.cvUrl) rows.push(["CV", lead.cvUrl]);
  try {
    await t.sendMail({
      from,
      to,
      replyTo: lead.email,
      subject: `New ${kindLabel.toLowerCase()} — ${lead.name}`,
      text: rows.map(([k, v]) => `${k}: ${v}`).join("\n"),
      html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px">
        <h2 style="color:#0C1B33;font-size:18px;margin:0 0 12px">New ${kindLabel.toLowerCase()}</h2>
        <table style="border-collapse:collapse;font-size:14px;color:#0C1B33">
          ${rows
            .map(
              ([k, v]) =>
                `<tr><td style="padding:6px 12px 6px 0;font-weight:700;vertical-align:top;color:#00719F">${k}</td><td style="padding:6px 0">${
                  k === "CV" ? `<a href="${v}">Download CV</a>` : String(v).replace(/</g, "&lt;")
                }</td></tr>`
            )
            .join("")}
        </table>
      </div>`,
    });
    await recordSend("lead");
  } catch (e) {
    // never fail the user's submission because notification email failed
    logMailError("lead notification", e);
  }
}

/* ---------------- Verification code ---------------- */

export type OtpSendResult = { ok: true } | { ok: false; reason: "not_configured" | "quota" | "send_failed" };

/**
 * Sends a verification code. Never throws: the caller gets a reason it can turn
 * into a clear message. "quota" means the provider would only deliver the email
 * tomorrow, so it is not sent at all.
 */
export async function sendOtpEmail(to: string, code: string, purposeLabel: string): Promise<OtpSendResult> {
  const t = getTransport();
  if (!t) return { ok: false, reason: "not_configured" };

  const budget = await mailBudget();
  if (budget.remaining !== null && budget.remaining <= 0) {
    console.warn("[mail] verification code not sent — daily email allowance used up", { used: budget.used, limit: budget.limit });
    return { ok: false, reason: "quota" };
  }

  const from = SMTP_FROM || `Spatial Alphabet <${SMTP_USER}>`;
  const requested = new Date().toISOString().slice(11, 16);
  try {
    await t.sendMail({
      from,
      to,
      subject: `Your Spatial Alphabet verification code: ${code}`,
      text: `Your verification code for ${purposeLabel} is ${code}. It expires 10 minutes after it was requested (${requested} UTC). If you didn't request it, ignore this email.`,
      html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:auto;padding:8px 4px">
      <p style="font-size:14px;color:#0C1B33;margin:0 0 6px">Your verification code for <strong>${purposeLabel}</strong> is:</p>
      <p style="font-size:34px;letter-spacing:8px;font-weight:700;color:#00719F;margin:6px 0">${code}</p>
      <p style="font-size:12px;color:#667;margin:6px 0">This code expires 10 minutes after it was requested (${requested} UTC). If you didn't request it, you can ignore this email.</p>
      <p style="font-size:12px;color:#99A;margin:14px 0 0">— Spatial Alphabet</p>
    </div>`,
    });
  } catch (e) {
    logMailError("verification code", e);
    return { ok: false, reason: "send_failed" };
  }
  await recordSend("otp");
  return { ok: true };
}
