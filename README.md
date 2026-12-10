# FindIt Detective

[![CI](https://github.com/Git-huber2007/LostAndFound/actions/workflows/ci.yml/badge.svg)](https://github.com/Git-huber2007/LostAndFound/actions/workflows/ci.yml)

🔗 Live Demo: https://findit-detective-opal.vercel.app  
📦 Repository: https://github.com/Git-huber2007/LostAndFound

**Lost something? Our AI detectives are on it.**

### Try it in 60 seconds
1. Open the live link: https://findit-detective-opal.vercel.app
2. Click **"Walk through a case"** to watch all 6 AI agents run live through matching, hidden-detail ownership verification, and Security Desk QR handover.
3. Click **"Watch a theft attempt"** to see fraud detection block a false claim copied from public details (including a prompt-injection attempt) and alert Campus Security.

## Screenshots

| Landing Desk & Live Stats | Interactive NIAT SVYASA Campus Map & Board |
| :---: | :---: |
| ![FindIt Detective Landing Desk](docs/screenshots/landing.jpg) | ![Interactive Campus Map & Open Cases](docs/screenshots/browse-map.jpg) |

| Side-by-Side Match Breakdown | Campus Security Admin Dashboard |
| :---: | :---: |
| ![Match Confidence & Factor Breakdown](docs/screenshots/match-detail.jpg) | ![Admin KPIs, Hotspots & Flagged Claims](docs/screenshots/admin-dashboard.jpg) |

## The Problem & Campus

On the **NIAT SVYASA campus**, lost items are reported across scattered WhatsApp groups, hostel chats, and physical notice boards. Finders and owners rarely connect, public posts leak identifying details that invite false claims, and most recovered items sit unclaimed at the Security Desk.

**FindIt Detective** replaces ad-hoc campus posts with an autonomous **6-agent workflow** — **Report → Vision & Description Fingerprinting → Campus-Aware Matching → Secret-Detail Ownership Verification → Real-Time Notification → Security Desk QR Handover** — streamed live via Server-Sent Events (SSE) with deterministic fallbacks so the desk never breaks even if Gemini is rate-limited or offline.

---

## 60-Second Judge Path

Run the full app locally with zero external credentials required (20 seeded NIAT SVYASA campus cases, real photos, and deterministic AI fallbacks out of the box):

```bash
# 1. Install dependencies
npm install

# 2. Create local environment file (optional: add GEMINI_API_KEY for live Gemini calls)
cp .env.example .env

# 3. Start the server
npm start
```

Open **http://localhost:3000** and follow these four clicks (~60 seconds):

1. **0:00–0:20 — Walk through a case (Happy Path):** On the landing page, click **Walk through a case**. Watch the live SSE **Detective Agent Timeline** run Vision → Description → Matching (strong match on a seeded JBL earbuds case near Central Library) → Verification (3 hidden-detail questions) → Recovery (3 Security Desk slots + 6-digit pickup code + QR) → `RECOVERED`.
2. **0:20–0:35 — Watch a theft attempt (Adversarial Path):** Return to **Home** and click **Watch a theft attempt**. A false report copied from the public listing still scores high on matching, then fails ownership verification twice (including a prompt-injection attempt), gets locked at `REJECTED`, and triggers a `FRAUD_ALERT` for Campus Security.
3. **0:35–0:50 — Interactive Campus Map & Smart Search:** Open **Open cases** (`#browse`), click a zone on the **NIAT SVYASA SVG Campus Map** (or run a natural-language query like `"black JBL earbuds near library yesterday"`), and inspect removable filter chips.
4. **0:50–1:00 — Security Desk & Verification Suite:** Switch persona to **Priya Kulkarni (security desk)** in **Sign in**, open **Admin** (`#admin`) to inspect flagged claims, audit logs, and CSV export, or open **QR Kiosk** (`#kiosk`) to test Security Desk pickup-code verification.

### One-Command Verification (CI Gates)

```bash
npm run lint       # ESLint across server, agents, services, frontend, and tests
npm test           # 87 tests: scoring, agents, adversarial security, perf budgets, axe WCAG 2.2 AA + c8 coverage gates
npm run test:perf  # Lighthouse performance & Core Web Vitals budget check across all 9 routes
node scripts/evalMatching.mjs  # Run the 31-pair matching evaluation harness
```

---

## Six-Agent Architecture & Data Flow

```mermaid
flowchart TB
    Client["Responsive SPA Frontend (HTML5 / CSS / Lazy ES Modules)"]
    API["Express API Perimeter\nHelmet · CORS · Compression · Rate Limits · XSS/Proto Sanitizer · Zod · Multer/Sharp"]
    Orch["Orchestrator (agents/orchestrator.js)"]
    Bus["Event Bus & SSE Broadcaster\n/api/stream/:itemId · /api/matches/:id/messages/stream"]

    subgraph Agents["Six Specialized Agents"]
        V["1. Vision Agent\nImage attributes + alt text"]
        D["2. Description Agent\nText parsing + fingerprint merge"]
        M["3. Matching Agent\nWeighted score + campus adjacency + time decay"]
        N["4. Notification Agent\nIn-app inbox + simulated email/SMS log"]
        Ver["5. Verification Agent\n3 hidden-detail Q&A + fraud flagging"]
        Rec["6. Recovery Agent\n3 Security Desk slots + 6-digit code + QR"]
    end

    Gem["Gemini Service (@google/genai)\nStructured JSON + LRU Cache (500) + Deterministic Fallbacks"]
    Score["Scoring Engine (services/scoring.js)\n50% Attr · 20% Img · 15% Loc · 15% Time"]
    Store["Storage Interface\nFirestore + GCS (if configured) | In-Memory + Local uploads/"]

    Client -->|REST + Multipart| API
    Client <-->|SSE Live Timeline & Chat| Bus
    API --> Orch
    Orch --> V --> D --> M --> N
    API -->|Owner claims match| Ver
    Ver -->|VERIFIED| Rec
    Ver -->|REJECTED / 2 attempts| N
    Rec -->|SCHEDULED / RECOVERED| N

    V & D & M & Ver & Rec --> Gem
    M --> Score
    V & D & M & N & Ver & Rec --> Bus
    V & D & M & N & Ver & Rec --> Store
```

---

## Agent Contracts

Every agent runs asynchronously through the internal `eventBus`, logs structured `AgentLog` records with latency (`durationMs`), and degrades cleanly when Gemini is unavailable or rate-limited. All Gemini prompts and prompt-injection defences are documented in [PROMPTS.md](PROMPTS.md).

| Agent | Input | Output | Failure Mode | When Gemini Is Unavailable |
| :--- | :--- | :--- | :--- | :--- |
| **1. Vision Agent** (`agents/visionAgent.js`) | `{ item, imageBuffer, mimeType, storage }` | Structured JSON `{ category, subcategory, primaryColor, secondaryColors[], brand, material, distinctiveMarks[], condition, visibleText, confidence, altText, source }` | Catches any error, emits `status: 'failed'` to SSE timeline, returns `null` so the pipeline continues to Description Agent. | Extracts color/brand/category cues deterministically from `hintText` + `categoryHint` (`source: 'fallback'`). |
| **2. Description Agent** (`agents/descriptionAgent.js`) | `{ item, visionOutput, storage }` | Unified merged `fingerprint` persisted to the item (`category`, `primaryColor`, `brand`, `material`, `distinctiveMarks[]`, `keywords[]`, `confidence`, `imageAlt`). | Catches storage/parse errors, emits `status: 'failed'`, and returns existing `item.fingerprint \|\| {}`. | Runs rule-based keyword/color/brand extraction and merges it with `visionOutput` via `mergeFingerprints()`. |
| **3. Matching Agent** (`agents/matchingAgent.js`) | `{ item, storage }` | Top 3 opposite-type `Match` records scoring `>= 80` (`MIN_CANDIDATE_SCORE`), with `score`, `tier` (`Strong Match` >= 90, `Possible Match` 80–89), `breakdown { attributes, image, location, time }`, and `reasoning`. Updates item status to `POTENTIAL_MATCH` or `NO_MATCH_YET`. | Pre-filters impossible pairs (different category capped at 20; found-before-lost rejected); invalid/traversal `imageUrl` safely yields `breakdown.image = null` with 20% image weight redistributed. | Uses `computeFallbackAttributeScore()` (category, primary/secondary color, brand, asymmetric token overlap) and deterministic match explanation. |
| **4. Notification Agent** (`agents/notificationAgent.js`) | `{ item, matches, storage }` / `{ claim, match, storage, locale }` / `{ match, recovery, stage, storage }` | In-app `Notification` records (bell unread count + inbox) for owner, finder, and Campus Admins (`FRAUD_ALERT`), plus simulated email/SMS entries in `deliveryLogs`. | Missing counterpart item is skipped safely without throwing; unknown locales fall back to English (`en`). | Fully deterministic — uses localized templates (`en`, `kn`, `hi`, `te`) in `services/i18n.js` with no Gemini dependency. |
| **5. Verification Agent** (`agents/verificationAgent.js`) | **Initiate:** `{ match, claimantId, storage, locale }` <br> **Evaluate:** `{ claim, answers[], storage, locale }` | **Initiate:** `Claim` with 3 questions (`hiddenAnswers` locked server-side, stripped by `sanitizeClaimForClient`). <br> **Evaluate:** `{ claim, evaluation: { verdict: VERIFIED \| NEEDS_REVIEW \| REJECTED, score, reasoning, flagged } }`. | Missing items throw; >2 attempts throws `409 Conflict`; already-verified claim short-circuits; 2nd failed attempt marks match/item `REJECTED` and flags for Campus Admin. Defence-in-depth blocks LLM approval if deterministic factual overlap < 25%. | Generates 3 localized template questions (`en`/`kn`/`hi`/`te`) from `hiddenDetails` and evaluates answers via deterministic token/fact overlap (`fallbackEvaluateAnswers`). |
| **6. Recovery Agent** (`agents/recoveryAgent.js`) | **Prepare:** `{ match, storage }` <br> **Schedule:** `{ matchId, selectedSlot, storage }` <br> **Confirm:** `{ matchId, pickupCode, storage }` | Handover plan (`location`, 3 `proposedSlots`, 6-digit `pickupCode`, QR data URL, `contacts` revealed post-verification). Transitions match & both items to `HANDOVER_SCHEDULED` → `RECOVERED`. | Unknown match/plan throws `404`; unverified schedule throws `400`; wrong pickup code (`crypto.timingSafeEqual`) throws `400` and increments `codeAttempts`; 5 wrong codes lock handover with `423 Locked`. | Proposes 3 standard NIAT SVYASA Main Gate Security Desk handover slots deterministically while still generating the 6-digit code and QR. |

---

## Matching Evaluation Harness

The matcher's operating point is measured, not guessed. [`scripts/evalMatching.mjs`](scripts/evalMatching.mjs) runs the deterministic scorer over **31 hand-labelled lost/found pairs** in [`tests/fixtures/matchPairs.js`](tests/fixtures/matchPairs.js), including hard negatives (same-day identical-color umbrellas, different textbooks for the same course, generic descriptions, wrong-category items, and reversed timestamps).

It measures **precision**, **recall**, **F1**, **accuracy**, and confusion counts at `MIN_CANDIDATE_SCORE = 80` (with `STRONG_MATCH_SCORE = 90` reserved for high-confidence matches) and is regression-checked on every `npm test` run via [`tests/matching.eval.test.js`](tests/matching.eval.test.js).

### Latest Run (`node scripts/evalMatching.mjs`)

| Metric | Value | Meaning |
| :--- | :---: | :--- |
| **Precision** | **84.2%** | 16 of 19 matched pairs were true matches |
| **Recall** | **100.0%** | 16 of 16 real matches found (0 missed) |
| **F1 Score** | **91.4%** | Harmonic mean of precision and recall |
| **Accuracy** | **90.3%** | 28 of 31 labelled pairs classified correctly |
| **Confusion Matrix** | **TP 16 · FP 3 · TN 12 · FN 0** | 3 false positives (80%, 82%, 87%) — all below the 90% strong-match band and gated by secret-detail Verification |

---

## Quality, Security, Accessibility & Performance Gates

Every push and pull request runs [.github/workflows/ci.yml](.github/workflows/ci.yml):
- **Test & Coverage (`npm test`)**: 87 automated tests enforced by `c8` (`>= 83%` lines, `>= 75%` branches, `>= 88%` functions; overall **83.97% lines / 75.73% branches**; `agents/` at **98.9% lines / 87.2% branches**, `services/scoring.js` at **100% lines / 96.9% branches**).
- **Security ([SECURITY.md](SECURITY.md))**: Adversarial proofs for oversized uploads (`413`), renamed PE/ELF executables (`400`), rate limiting (`429` under 200 reqs), non-owner claim blocking (`403`/`404`), XSS & prototype-pollution stripping, and forged JWTs (`401`).
- **Accessibility (WCAG 2.2 AA)**: Live-parsed CSS contrast tests for dark & light themes plus `@axe-core/playwright` across all 9 routes (**0 violations** in both themes) and focus-trap verification on all 3 `aria-modal` dialogs.
- **Performance (`npm run test:perf`)**: Lighthouse budgets across all 9 routes (**99–100** Performance score, CLS `<= 0.072`, gzip-compressed CSS `15.7 KB`, display-sized campus photos `324 KB` total).

---

## Tech Stack & Google Services

- **Google Gemini API (`@google/genai`)**: Structured JSON (`responseSchema`) for vision analysis, description parsing, semantic & image comparison, multilingual ownership Q&A (`en`, `kn`, `hi`, `te`), handover planning, and natural-language Smart Search — with per-call LRU caching (500 entries), timeouts, retries, and deterministic fallbacks.
- **Firebase (Firestore, Storage, Auth)**: Automatically activated via `services/storage/firestoreStorage.js` when `FIREBASE_*` env vars are configured; otherwise defaults to `memoryStorage` + local `uploads/`.
- **Backend & Frontend**: Node.js 20+ (ESM), Express, `compression`, `helmet`, `cors`, `express-rate-limit`, `zod`, `multer`, `sharp`, `qrcode`, Vanilla ES Modules with route-level dynamic `import()`, WCAG 2.2 AA CSS design system.

## Vercel (Frontend + API) + Neon (PostgreSQL) Deployment

1. **Create a Neon database** at https://console.neon.tech and copy the pooled `DATABASE_URL` (`postgres://user:pass@ep-...neon.tech/neondb?sslmode=require`).
2. **Import the GitHub repo in Vercel** (https://vercel.com/new → `Git-huber2007/LostAndFound`). `vercel.json` automatically serves `public/` on Vercel's CDN and routes `/api/*` and `/data/*` to `api/index.js`.
3. **Set Environment Variables in Vercel Project Settings:**
   - `NODE_ENV=production`
   - `DATABASE_URL=<your-neon-postgres-connection-string>`
   - `SESSION_SECRET=<32-byte-random-hex>`
   - `CORS_ORIGIN=https://<your-vercel-app>.vercel.app`
   - `ADMIN_EMAILS=security@niat-svyasa.edu.in`
   - `GEMINI_API_KEY=<your-gemini-api-key>` *(optional — deterministic fallbacks work if omitted)*
4. **Deploy**: On first cold start, `services/storage/postgresStorage.js` automatically creates `findit_records` in Neon and seeds the 20 NIAT SVYASA campus cases.

## Cloud Run Deployment

```bash
gcloud builds submit --tag gcr.io/<PROJECT_ID>/findit-detective
gcloud run deploy findit-detective \
  --image gcr.io/<PROJECT_ID>/findit-detective \
  --platform managed \
  --region asia-south1 \
  --allow-unauthenticated \
  --set-env-vars "NODE_ENV=production,CORS_ORIGIN=https://<YOUR_DOMAIN>,ADMIN_EMAILS=security@niat-svyasa.edu.in" \
  --set-secrets "SESSION_SECRET=session-secret:latest,GEMINI_API_KEY=gemini-api-key:latest"
```

## Evidence

Every number above is regenerated from a real run by `npm run evidence` and committed, so nothing here has to be taken on trust. Last generated **2026-12-10**.

| Artifact | What it records |
|---|---|
| [`docs/evidence/summary.json`](docs/evidence/summary.json) | One-page roll-up of every figure below |
| [`docs/evidence/coverage-summary.json`](docs/evidence/coverage-summary.json) | c8 coverage, overall and per file |
| [`docs/evidence/axe-report.json`](docs/evidence/axe-report.json) | axe-core WCAG 2.2 AA violation nodes, 9 routes x 2 themes |
| [`docs/evidence/lighthouse.json`](docs/evidence/lighthouse.json) | Lighthouse score, Core Web Vitals and transfer size per route |
| [`docs/evidence/eval-results.json`](docs/evidence/eval-results.json) | Matching precision/recall/F1 and the confusion matrix |

- **87 tests**, all passing; **83.97% lines / 75.73% branches / 88.67% functions** covered
- **0 axe violation nodes** across all 9 routes in both themes
- **Lighthouse 99+** on every route, worst CLS **0.072**
- **Matching F1 91.4%** (precision 84.2%, recall 100%) over 31 labelled pairs
- `npm audit --omit=dev`: **0 vulnerabilities**

`tests/evidence.claims.test.js` fails the build if the README quotes a number this folder does not support.

## Known limitations & future work

- **Dependency advisories**: Resolved. `npm audit --omit=dev` reports **0 vulnerabilities** after upgrading `sharp` 0.33 → 0.35.6 (libvips/libheif/librsvg CVEs in the code that parses uploaded images), `zod` 3 → 4.6.7 (GHSA-mrhx-c7xc-m3w5, in the request-validation path), `multer` 1.x (EOL) → 2.5.0 and `firebase-admin` 13 → 14.6.0.
- **Real SMS/email delivery**: Notifications are currently persisted in-app plus a pluggable simulated email/SMS delivery log; wiring real SMTP/Twilio providers is next.
- **Campus SSO**: Demo sign-in uses email + role selection (with server-side `ADMIN_EMAILS` enforcement); production campus rollout will integrate NIAT SVYASA SAML/OIDC SSO or Firebase Auth.
