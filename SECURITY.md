# Security & Threat Model — FindIt Detective

This document describes the trust boundaries, active security controls, explicit non-goals, and secret-rotation procedures for **FindIt Detective**.

---

## 1. Trust Boundaries

```
[Untrusted Browser / Network Client]
        │  HTTPS / HTTP (JSON, multipart/form-data, SSE)
        ▼
┌──────────────────────────────────────────────────────────┐
│ Boundary 1: Express Perimeter & Input Sanitization       │
│  - helmet (CSP, frame-ancestors 'none', no-sniff)        │
│  - cors (same-origin default; explicit allowlist only)   │
│  - express-rate-limit (global + per-endpoint limiters)   │
│  - xssSanitizer (strips <script>/HTML + __proto__ keys)  │
│  - validate (strict Zod schemas on body & params)        │
│  - upload.js (5 MB cap, MIME filter, magic-byte check)   │
└──────────────────────────────────────────────────────────┘
        │
        ▼
┌──────────────────────────────────────────────────────────┐
│ Boundary 2: Identity, Roles & Party-Scoped Access        │
│  - HMAC-SHA256 stateless Bearer tokens (SESSION_SECRET)  │
│  - Server-side ADMIN_EMAILS allowlist                    │
│  - Party-scoped reads (matches, claims, recovery, chat)  │
│  - Anti-enumeration 404s for non-parties                 │
└──────────────────────────────────────────────────────────┘
        │
        ├──▶ [Boundary 3: External AI (Gemini API)]
        │     - Untrusted claimant answers treated as data only
        │     - Structured JSON responseSchema + hard timeouts
        │     - Deterministic fallbacks when API key absent/429
        │
        └──▶ [Boundary 4: Storage & Local Filesystem]
              - hiddenDetails & hiddenAnswers never serialized to clients
              - Path-traversal guard on local raster photo reads
              - Timing-safe 6-digit pickup code verification + lockout
```

---

## 2. What Each Middleware & Control Defends Against

| Control | File | Threat Mitigated | Failure Behavior |
| :--- | :--- | :--- | :--- |
| **Helmet + CSP** | `server/middleware/security.js` | Clickjacking (`frame-ancestors 'none'`), MIME sniffing, inline script execution (`script-src 'self'`), plugin execution (`object-src 'none'`). | Browser blocks unauthorized script/frame loads. |
| **CORS** | `server/middleware/security.js` | Cross-origin credential theft. Cross-origin access is disabled by default; `credentials: true` is only enabled when `CORS_ORIGIN` lists explicit non-wildcard origins. Production startup refuses `CORS_ORIGIN=*`. | Browser blocks cross-origin reads; server refuses invalid prod boot. |
| **Rate Limiters** | `server/middleware/security.js` | API flooding (`apiRateLimiter`: 120 req/15m), credential stuffing (`loginRateLimiter`: 20/15m), claim-answer brute force (`claimAnswerRateLimiter`: 15/15m), pickup-code guessing (`pickupCodeRateLimiter`: 10/15m), Gemini quota exhaustion (`demoRateLimiter`: 20/15m), chat spam (`messageRateLimiter`: 40/15m). | `429 Too Many Requests` with `RateLimit-*` headers. |
| **XSS & Prototype Pollution Sanitizer** | `server/middleware/security.js` | Stored/reflected XSS (`<script>` blocks and HTML tags stripped from `req.body` and `req.query`) and JS prototype pollution (`__proto__`, `constructor`, `prototype` keys dropped recursively). | Sanitized strings persisted; empty-after-strip fields rejected by Zod with `400`. |
| **Schema Validation (Zod)** | `server/middleware/validate.js` | Mass assignment, type confusion, oversized text fields, invalid enum/date values. | `400 Bad Request` with structured field errors. |
| **Image Upload & Magic-Byte Sniffing** | `server/middleware/upload.js`, `server/middleware/errorHandler.js` | Memory exhaustion (>5 MB rejected), renamed executables (`.exe`/`.elf` spoofed as `image/jpeg` rejected via JPEG/PNG/WebP magic-byte verification), EXIF/oversized payloads (re-encoded and capped at 1024px via `sharp`). | `413 Payload Too Large` (>5 MB); `400 Bad Request` (invalid MIME or magic bytes). |
| **Stateless Session Auth & RBAC** | `server/middleware/auth.js` | Forged/tampered/expired tokens (HMAC-SHA256 with `crypto.timingSafeEqual`), privilege escalation (`role: 'admin'` only granted to `ADMIN_EMAILS`, never self-declared), account takeover (re-signing in cannot overwrite an existing user's stored name/role). | `401 Unauthorized` (invalid/missing token); `403 Forbidden` (insufficient role). |
| **Secret Ownership Verification** | `agents/verificationAgent.js`, `server/controllers/claimController.js` | Fraudulent claims and answer leakage. Finder `hiddenDetails` and server `hiddenAnswers` are stripped before every API response and CSV export. Non-claimants receive `404`. Max 2 attempts (`409` thereafter); rejected claims are flagged for Campus Admin review. | `403` (finder claiming own found item), `404` (non-party), `409` (attempts exhausted). |
| **Safe Handover & Pickup Lockout** | `agents/recoveryAgent.js`, `server/controllers/recoveryController.js` | Pickup-code brute-forcing and premature contact disclosure. Pickup code/QR is returned only to the verified owner (`null` for finder, `404` for strangers), checked with `crypto.timingSafeEqual`, and locked (`423 Locked`) after 5 wrong attempts. | `400` (wrong code), `423` (locked), `404` (non-party). |
| **Path Traversal Guard** | `agents/matchingAgent.js` | Arbitrary file reads via crafted `imageUrl` (e.g., `/uploads/../../.env`). Restricts reads to `/uploads/` and `/data/photos/` and verifies `path.resolve` stays inside `ROOT_DIR`. | Silently ignored (`null`); file is never read. |
| **Centralized Error Handler** | `server/middleware/errorHandler.js` | Information disclosure via stack traces or internal errors. | Generic JSON message on `5xx`; clean status/message on `4xx`. |

---

## 3. What We Deliberately Do NOT Defend Against

These are conscious scope boundaries for a campus hackathon/MVP deployment — each has a clear upgrade path for production rollout:

1. **Password / SSO / MFA Authentication**: Login uses campus email + role selection (or Firebase Auth when configured) without password verification. Any user who knows a campus email can sign in as that user in mock-auth mode. *Upgrade:* enforce Firebase Auth / Campus SAML-OIDC SSO before public deployment.
2. **Distributed Rate Limiting Across Replicas**: `express-rate-limit` uses an in-memory store per Node process. Under horizontal scaling on Cloud Run (`max-instances > 1`), limits are enforced per instance rather than globally. *Upgrade:* attach `rate-limit-redis` backed by Memorystore.
3. **L3/L4 DDoS & Bot Mitigation**: Volumetric floods and headless-browser scraping are delegated to Cloud Run / Google Cloud Armor / CDN edge rather than handled inside Express.
4. **In-Memory Data Durability**: Without Firebase credentials, data lives in `memoryStorage` and resets on restart. *Upgrade:* configure Firestore + Cloud Storage via `.env`.
5. **End-to-End Encryption of Masked Messages**: Masked match messages hide personal email addresses from the counterparty until contacts are explicitly revealed, but messages are stored in plaintext on the server so Campus Admins can audit disputes.
6. **Deep Malware / Polyglot File Scanning**: Magic-byte validation + `sharp` re-encoding neutralizes renamed executables and strips trailing payloads, but does not run ClamAV or full Content Disarm & Reconstruction (CDR).
7. **Physical-World Identity Verification**: The app enforces digital ownership Q&A and a 6-digit pickup code, but physical handover verification relies on Campus Security Desk staff checking student ID cards in person.

---

## 4. Secret Management & Key Rotation

- **Never commit `.env`**: `.gitignore` excludes `.env`, `uploads/`, and `coverage/`. Only `.env.example` is tracked.
- **If `GEMINI_API_KEY` is exposed** (e.g., printed to a terminal, pasted in chat, or logged):
  1. Immediately revoke the compromised key in [Google AI Studio](https://aistudio.google.com/apikey).
  2. Generate a new restricted API key and update `GEMINI_API_KEY` in `.env` (or Cloud Run Secret Manager).
  3. Restart the server; if `GEMINI_API_KEY` is left empty, FindIt Detective automatically falls back to deterministic rule-based matching and template verification questions.
- **If `SESSION_SECRET` is exposed**:
  1. Generate a new 32-byte random hex secret: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
  2. Update `SESSION_SECRET` and restart — all previously issued session tokens are immediately invalidated.
