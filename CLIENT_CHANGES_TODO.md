# Client Change Request — Aug 2026 (3 DOCX + email from Ramesh Reddy)

## A. Content replacement from DOCX
- [x] A1. "What We Deliver" → restructured to **4 pillars** (nested groups) with new detailed content
- [x] A2. "Whom We Serve" → 5 sectors with new narrative copy + captions
- [x] A3. Rearranged heads on Home + What We Deliver + Whom We Serve (4-pillar / 5-sector order)

## B. Logos (item 5)
- [x] B1. 7 client logos in trust strip (Sonata, 7EVN, ComTek, Tiger Analytics, Tech Mahindra, Shaft, NAM)

## C. Pending items
- [x] C1. Landing page auto-sliding — hover-pause removed last round; will re-verify
- [x] C2. Core Values, Mission & Vision — present in Who We Are; will re-verify
- [x] C3. OTP email verification — gates downloads (request→verify→download) and job applications (verified 200 / unverified 403). Dev-code fallback until SMTP is set.

## D. Hosting-time (do/prepare anyway)
- [x] D1. Free-tier analytics (Microsoft Clarity) — gated on env; verify
- [x] D2. Self-uploading Blogs, Jobs & Downloads — admin panel; verify
- [x] D3. Careers CV downloading + relevant picture (globe image); verify

## E. Client-provided imagery
- [x] E1. 12 WWD diagrams placed on service pages (hero/side/group images)
- [x] E2. 2 WWS field photos on Electrical Utilities + Telecommunications sectors

## Verification — ALL PASS
- [x] Build clean; all pages 200; 4 service slugs generate
- [x] No mobile overflow at 390/768; contrast clean (0 low-contrast) on restructured pages
- [x] Hero autoplay advances; 7 logos + all client images load (200)
- [x] OTP download gate: no-grant 403, request→devCode, wrong 400, verify 200, download redirects through gate
- [x] OTP careers gate: verified submit 200, unverified submit 403
- [x] Dropdown nav + contact options = 4 pillars; Mission/Vision/Values present

## Round 5 — 5 Sep 2026 (hosting migration + one-screen hero/logos)

- [x] Migrated storage to Neon Postgres (`lib/db.ts`, async `pg` pool) and Vercel Blob private store (`lib/blob.ts`) so admin content, leads, CVs and download files persist on Vercel. SQLite removed.
- [x] OTP emails and lead notifications send through Mailjet SMTP; leads notify `LEADS_NOTIFY_EMAIL`.
- [x] Trust-logo strip: full colour (no grayscale/fade), larger logos, compact band.
- [x] One-screen frame (`components/HeroFrame.tsx`): header + hero slider + logo strip fit exactly one viewport on the home page; header + breadcrumb + banner + logo strip fit one viewport on every interior banner page (Who We Are, Who We Serve, Services, News, Careers, Downloads, Contact). Verified at 390 / 768 / 1440 px, no clipping, no horizontal overflow.
- [x] Home carousel arrows moved to the bottom corners on phones so they no longer cover the slide text.
- [x] Resilience: home page news widget falls back to seed articles if the database is unreachable; DB connects time out at 8s instead of hanging.
- [ ] Client to supply: real Hyderabad office address (Koti map), blog/download content via /admin.
- [x] Round 5b: trust-logo band is now one short row (heading at left, logos scrolling beside it; ~66px tall at 1900×830 instead of ~118px). Hero slider type and spacing scaled down (title 61px instead of 77px at 1900 wide, tighter pill/sub/tag spacing) so the first screen breathes at 100% zoom. Interior banner titles matched. Verified at 1900×830, 1440×900, 390×844.
- [x] Round 5c: visible "HOME / PAGE" breadcrumb line removed from every page (BreadcrumbList JSON-LD kept for SEO); banner frame offset adjusted so header + banner + logos still fill one screen. Slow-navigation fix: database-backed sections (home news widget, news list, careers roles + form, downloads grid) now stream behind Suspense with skeleton placeholders, so clicking Home or any menu item commits in well under a second even when the database is slow (measured 0.7s vs 3.9s before).
- [x] Round 5d (live-site crash): /news, /careers, /downloads showed "Application error" on Vercel because the database is unreachable there (instant failure = DATABASE_URL missing in Vercel env). Fixes shipped: all three pages now fall back to seed content with a logged error instead of crashing (`lib/fallback.ts`); new `/api/health` endpoint reports env-var presence (booleans only) and DB connectivity so the cause is provable after deploy. ACTION FOR RAHIL: add DATABASE_URL (and BLOB_READ_WRITE_TOKEN if missing) in Vercel → Settings → Environment Variables for Production + Preview, then redeploy; confirm at https://www.spatialalphabet.com/api/health.
- [x] Hyderabad office map: replaced the Koti coordinates with the client's Google Maps embed for "Spatial Alphabet .Int.Inc" (17.4585421, 78.3630982); coordinates text, directions link and QR code regenerated to match. Street address text still not supplied by client.
- [x] Hyderabad street address added (contact card, Who We Are dual-shore card, footer, Organization JSON-LD): B Block 609, 6th Floor, Asian Sun City, Kondapur, Forest Dept Colony, Gachibowli, Kothaguda, Hyderabad, Telangana 500084. Vercel env audit: only DATABASE_URL is missing — adding it fixes the live news/careers/downloads pages.

## Round 6 — 10 Dec 2026 (client doc "Website Modifications25112026.docx")

- [x] **Priority 1 — email verification code.** Root cause: Mailjet's free plan delivers 200 emails per UTC day and holds the rest until the next day. From 5 Dec the site asked for more than that (one job post drew heavy traffic), so codes arrived 6–24+ hours late, already expired, and the held backlog used up each new day's allowance by ~04:00 UTC. Measured: 200/200 used every day 5–10 Dec; verification rate fell from >50% to ~8%. Fixes in code:
  - the site tracks the day's allowance (`mail_log` table + Mailjet's own counter) and refuses a code request with a clear message once it is used up, instead of queueing a code that would arrive dead (`MAIL_DAILY_LIMIT` overrides the cap; `/api/health` shows `mail.usedToday/remainingToday`);
  - a failed send now returns an error (it used to say "code sent"); SMTP timeouts fail fast;
  - a resend no longer cancels the earlier code (any unexpired code works); wrong / expired / too-many-attempts each get their own message with attempts left;
  - resend button with a 30s countdown in both forms, "check spam" hint, Enter in the code box verifies; 5 codes/hour per address, 30/hour per network;
  - verification lasts 60 min (was 20) and an expired verification sends the applicant back to "verify" with their form intact;
  - the code is never returned by the API or logged; the dev echo cannot run on Vercel.
  - Still needed from the client for headroom: a mail plan/provider without the 200/day cap (see hand-off notes).
- [x] **Priority 2 — "Client to supply"** removed from the downloads page, the admin list and the seed data (`pending` flag deleted). Items without a file show "Request a copy →" (contact page).
- [x] Who We Are: PARCEL FABRIC image replaced by the client's "Domains led across multiple countries" infographic (shown whole); SURVEYED ROUTE image deleted, timeline now runs across the page on desktop.
- [x] Who We Serve: client work-product images, shown uncropped with their captions — Electrical Utilities: LiDAR view, PLS-CADD profile sheet, IKE PoleForeman; Telecommunications: HLD in QGIS; Oil & Gas: gas, water & sewer lines (EMF cropped to the plan view and rotated upright); Transportation: traffic control plan. Home-page industries strip keeps its existing imagery. No image was supplied for Government & Public Sector — still the previous one.
- [x] Careers: all six positions closed in the database (not deleted — reopen or delete in /admin/jobs); seed positions removed so they cannot come back; page shows "No open roles right now" + general application. Positions are posted from /admin/jobs → "+ New role".
- [x] Downloads: all eight card images changed (client work samples where the topic matches); editor offers the wider image list.
- [x] Application Development: "Product Development" is now the first block (I — Integrated Utility Engineering Software / PoleX Pro, II — Proprietary SaaS-Based Talent Acquisition Application), then "Automation with AI/ML", then the rest.
- [x] Talent Acquisition: "Proprietary SaaS-Based Talent Acquisition Application" block added with its three points; "500+" removed (both places it appeared).
- [x] News: articles are self-published from /admin/articles; the editor now also uploads a lead image from the computer (JPG/PNG/WEBP/GIF ≤ 4 MB, served from `/api/media/news/…`).
- [ ] Client to confirm: image for Government & Public Sector; "Practo standards" wording (used verbatim — possibly meant "proctored"); the infographic's baked-in text reads "gas, gas, pipeline".
