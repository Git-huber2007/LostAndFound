import { api, esc, formatDate, caseNo, getToken } from '../api.js';
import { icon } from '../icons.js';
import { setFieldError, clearFieldError } from '../a11y.js';
import { showToast } from '../components/toast.js';

let activeMediaStream = null;
let activeScanTimer = 0;
let activeMessageStream = null;

/**
 * Stops any active camera stream, scan loop, and masked-chat SSE stream immediately.
 * Called on route transitions, view unmounts, and after a successful scan.
 */
export function cleanupRecoveryCamera() {
  if (activeScanTimer) {
    clearTimeout(activeScanTimer);
    activeScanTimer = 0;
  }
  if (activeMediaStream) {
    for (const track of activeMediaStream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore already stopped tracks
      }
    }
    activeMediaStream = null;
  }
  if (activeMessageStream) {
    activeMessageStream.close();
    activeMessageStream = null;
  }
}

/**
 * Parses a scanned FindIt Detective recovery QR payload or plain 6-digit pickup code.
 * @param {string} rawValue
 * @returns {{ matchId: string | null, pickupCode: string } | null}
 */
export function parseQrPayload(rawValue) {
  const text = String(rawValue || '').trim();
  if (!text) return null;

  if (/^\d{6}$/.test(text)) {
    return { matchId: null, pickupCode: text };
  }

  try {
    const parsed = JSON.parse(text);
    const code = String(parsed?.pickupCode || '').trim();
    if (!/^\d{6}$/.test(code)) return null;
    const matchId = typeof parsed?.matchId === 'string' ? parsed.matchId.trim() : null;
    return { matchId, pickupCode: code };
  } catch {
    return null;
  }
}

/**
 * Checks whether the browser supports native BarcodeDetector QR scanning + camera access.
 * @returns {boolean}
 */
function isQrScannerSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof window.BarcodeDetector === 'function' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

/**
 * Mounts an interactive QR camera scanner into a slot element with clean manual fallback.
 * @param {{
 *   slotEl: HTMLElement,
 *   expectedMatchId?: string | null,
 *   onDetected: (result: { matchId: string | null, pickupCode: string }) => Promise<void>
 * }} opts
 */
function mountQrScanner({ slotEl, expectedMatchId = null, onDetected }) {
  if (!slotEl) return;
  const supported = isQrScannerSupported();

  slotEl.innerHTML = `
    <div class="qr-scanner-panel" role="region" aria-label="Security desk QR camera scanner">
      <div class="row-between" style="margin-bottom: 10px">
        <span class="case-no">${icon('camera', { size: 13 })} Security desk QR scanner</span>
        ${
          supported
            ? `<button type="button" id="btn-toggle-scanner" class="btn btn-outline btn-sm" aria-expanded="false" aria-controls="qr-viewfinder">
                ${icon('qr', { size: 13 })} Start camera
              </button>`
            : '<span class="meta">Manual code mode</span>'
        }
      </div>
      <div id="qr-status" class="field-hint" role="status" aria-live="polite">
        ${
          supported
            ? 'Point the camera at the owner’s claim stub QR code to auto-verify handover. Press Escape anytime to stop the camera.'
            : 'Camera QR scanning (BarcodeDetector API) is not supported in this browser — enter the 6-digit code manually below.'
        }
      </div>
      <div id="qr-viewfinder" class="qr-viewfinder hidden" tabindex="-1" aria-label="Live QR scanner camera preview">
        <video id="qr-video" playsinline muted autoplay></video>
        <div class="qr-reticle" aria-hidden="true">
          <span class="qr-laser"></span>
        </div>
      </div>
    </div>
  `;

  if (!supported) return;

  const toggleBtn = slotEl.querySelector('#btn-toggle-scanner');
  const statusEl = slotEl.querySelector('#qr-status');
  const viewfinder = slotEl.querySelector('#qr-viewfinder');
  const video = slotEl.querySelector('#qr-video');
  let scanning = false;

  const stopCamera = (msg) => {
    scanning = false;
    cleanupRecoveryCamera();
    if (video) video.srcObject = null;
    viewfinder?.classList.add('hidden');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', 'false');
      toggleBtn.innerHTML = `${icon('qr', { size: 13 })} Start camera`;
    }
    if (msg && statusEl) statusEl.textContent = msg;
  };

  slotEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && scanning) {
      e.preventDefault();
      stopCamera('Camera stopped via keyboard.');
      toggleBtn?.focus();
    }
  });

  toggleBtn?.addEventListener('click', async () => {
    if (scanning) {
      stopCamera('Camera stopped. You can restart scanning or enter the 6-digit code manually.');
      return;
    }

    toggleBtn.disabled = true;
    statusEl.textContent = 'Requesting camera permission…';

    try {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });

      activeMediaStream = stream;
      video.srcObject = stream;
      await video.play();

      scanning = true;
      viewfinder.classList.remove('hidden');
      toggleBtn.disabled = false;
      toggleBtn.setAttribute('aria-expanded', 'true');
      toggleBtn.innerHTML = `${icon('x', { size: 13 })} Stop camera`;
      statusEl.textContent = 'Scanning for FindIt Detective claim stub QR…';

      const poll = async () => {
        if (!scanning || !activeMediaStream) return;
        try {
          const codes = await detector.detect(video);
          for (const item of codes) {
            const parsed = parseQrPayload(item.rawValue);
            if (!parsed) continue;
            if (expectedMatchId && parsed.matchId && parsed.matchId !== expectedMatchId) {
              statusEl.textContent = 'Scanned QR belongs to a different case — check the claim stub.';
              continue;
            }
            stopCamera(`QR code captured (${parsed.pickupCode}). Verifying with security desk…`);
            await onDetected(parsed);
            return;
          }
        } catch {
          // ignore transient frame decode error
        }
        if (scanning) {
          activeScanTimer = setTimeout(poll, 260);
        }
      };

      activeScanTimer = setTimeout(poll, 300);
    } catch (err) {
      cleanupRecoveryCamera();
      toggleBtn.disabled = false;
      statusEl.textContent = `Camera unavailable (${err.message || 'permission denied'}). Enter the 6-digit pickup code manually below.`;
    }
  });
}

/**
 * Handover: pick a slot at the security desk, and settle the item with a pickup code or QR scan.
 *
 * @param {HTMLElement} container
 * @param {{ matchId: string, onRefreshNotifs: () => Promise<void> }} ctx
 */
export async function renderRecoveryView(container, ctx) {
  cleanupRecoveryCamera();
  container.innerHTML = '<div class="card narrow"><div class="skeleton" style="height:200px"></div></div>';

  let recovery;
  let viewerRole;
  try {
    ({ recovery, viewerRole } = await api.getRecovery(ctx.matchId));
  } catch (err) {
    container.innerHTML = `
      <div class="empty narrow">
        <p style="font-weight:500">No handover record available</p>
        <p class="field-hint" style="margin-top:4px">${esc(err.message)}</p>
        <a href="#browse" class="btn btn-outline btn-sm" style="margin-top:16px">Back to the board</a>
      </div>
    `;
    return;
  }

  function render() {
    cleanupRecoveryCamera();
    const done = recovery.status === 'RECOVERED';
    const scheduled = recovery.status === 'HANDOVER_SCHEDULED' || done;
    const holdsCode = Boolean(recovery.pickupCode);

    container.innerHTML = `
      <section class="narrow" aria-labelledby="handover-heading">
        <div class="page-head">
          <div>
            <span class="eyebrow">${icon('handshake')} ${esc(recovery.location)}</span>
            <h1 id="handover-heading">
              ${done ? 'Item returned to its owner' : 'Arrange the handover'}
            </h1>
            <p class="lede">${esc(recovery.instructions)}</p>
          </div>
          <div class="btn-row">
            ${caseNo(ctx.matchId, 'handover')}
            <a href="#match/${esc(ctx.matchId)}" class="btn btn-outline btn-sm">
              ${icon('arrowLeft', { size: 13 })} Match
            </a>
          </div>
        </div>

        ${
          done
            ? `
          <div class="notice notice-verified" style="margin-bottom: 24px">
            <h2 style="display:inline-flex;align-items:center;gap:8px">
              ${icon('checkCircle')} Case closed
            </h2>
            <p class="text-muted" style="font-size:var(--t-sm);margin-top:8px">
              Handed over at ${esc(recovery.location)} on ${esc(formatDate(recovery.confirmedAt))}
            </p>
          </div>
        `
            : ''
        }

        <div class="grid-2" style="align-items: start">
          <div class="card">
            <div class="card-head">
              <h2>Handover slot</h2>
              ${scheduled ? `<span class="stamp stamp-found">${icon('check')}Set</span>` : ''}
            </div>
            <form id="slot-form" class="stack-3">
              ${(recovery.proposedSlots || [])
                .map(
                  (slot, i) => `
                <label class="slot">
                  <input type="radio" name="slot" value="${esc(slot)}"
                    ${recovery.selectedSlot === slot || (!recovery.selectedSlot && i === 0) ? 'checked' : ''}
                    ${done ? 'disabled' : ''} />
                  ${icon('clock', { size: 13 })}
                  <span>${esc(slot)}</span>
                </label>
              `
                )
                .join('')}
              ${
                !done
                  ? `<button type="submit" id="btn-schedule" class="btn btn-primary btn-sm" style="margin-top:8px">
                      ${scheduled ? 'Change the slot' : 'Confirm the slot'}
                    </button>`
                  : ''
              }
            </form>

            <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--rule)">
              <div class="row-between" style="margin-bottom: 10px">
                <h3 style="font-family:var(--font-ui);font-size:var(--t-sm);margin:0">
                  ${icon('lock', { size: 13 })} Direct contact info
                </h3>
                <button type="button" id="btn-toggle-contacts" class="btn btn-outline btn-sm" aria-expanded="false">
                  Reveal contacts
                </button>
              </div>
              <p id="contacts-masked-hint" class="field-hint">
                Personal names &amp; emails stay masked by default. Use the live masked chat below, or reveal contacts if needed.
              </p>
              <dl id="contacts-revealed" class="folder-fields hidden" style="gap: 8px 16px;margin-top:10px">
                <dt>owner</dt>
                <dd>${esc(recovery.contacts?.owner?.name || '—')}
                  <span class="meta" style="display:block">${esc(recovery.contacts?.owner?.email || '')}</span>
                </dd>
                <dt>finder</dt>
                <dd>${esc(recovery.contacts?.finder?.name || '—')}
                  <span class="meta" style="display:block">${esc(recovery.contacts?.finder?.email || '')}</span>
                </dd>
              </dl>
            </div>
          </div>

          <div class="stack-5">
            ${
              holdsCode
                ? `
              <div class="stub">
                <div class="stub-top">
                  <span class="case-no">Claim stub</span>
                  <span class="meta">${esc(recovery.location)}</span>
                </div>
                <div class="stub-body">
                  <p class="field-hint">Show this at the desk</p>
                  <div class="stub-code" aria-label="Pickup code ${esc(recovery.pickupCode.split('').join(' '))}">
                    ${esc(recovery.pickupCode)}
                  </div>
                  ${
                    recovery.qrDataUrl
                      ? `<img class="stub-qr" src="${esc(recovery.qrDataUrl)}"
                          alt="QR code carrying the same pickup code" width="150" height="150" />`
                      : ''
                  }
                </div>
              </div>
            `
                : `
              <div class="card">
                <div class="card-head"><h2>Claim stub</h2>${icon('lock')}</div>
                <p class="field-hint">
                  The pickup code belongs to the owner. Scan their QR code or enter the 6 digits
                  below to settle the case.
                </p>
              </div>
            `
            }

            ${
              !done
                ? `
              <form id="confirm-form" class="card stack-4" novalidate>
                <div class="card-head">
                  <h2>Settle the case</h2>
                  ${icon('qr')}
                </div>

                <div id="recovery-qr-slot"></div>

                <div class="field">
                  <label for="pickup-code">Pickup code from the owner</label>
                  <input id="pickup-code" type="text" inputmode="numeric" pattern="\\d{6}"
                    maxlength="6" required autocomplete="off" placeholder="000000"
                    style="font-family:var(--font-mono);letter-spacing:0.2em" />
                  <span class="field-hint">
                    Six digits. Five wrong attempts lock the handover to an in-person check.
                  </span>
                </div>
                <button type="submit" id="btn-confirm" class="btn btn-accent w-full">
                  ${icon('check', { size: 13 })} Confirm the handover
                </button>
              </form>
            `
                : ''
            }
          </div>
        </div>

        <div class="card stack-4" style="margin-top: 24px">
          <div class="card-head">
            <h2>Masked handover chat</h2>
            <span class="meta">Real-time · Identities masked</span>
          </div>
          <div id="masked-chat-list" class="chat-thread" aria-live="polite" aria-atomic="false">
            <p class="field-hint">Loading messages…</p>
          </div>
          <form id="masked-chat-form" class="row-between" style="gap:10px">
            <label for="masked-chat-input" class="sr-only">Write a masked handover message</label>
            <input
              id="masked-chat-input"
              type="text"
              required
              maxlength="600"
              autocomplete="off"
              placeholder="Coordinate meetup time at Security Desk (identities stay masked)…"
              style="flex:1"
            />
            <button type="submit" id="btn-chat-send" class="btn btn-primary btn-sm">Send</button>
          </form>
        </div>
      </section>
    `;

    // Explicit contact reveal toggle (contacts stay masked unless user clicks)
    const toggleContactsBtn = container.querySelector('#btn-toggle-contacts');
    const contactsDl = container.querySelector('#contacts-revealed');
    const contactsHint = container.querySelector('#contacts-masked-hint');
    toggleContactsBtn?.addEventListener('click', () => {
      const expanded = toggleContactsBtn.getAttribute('aria-expanded') === 'true';
      toggleContactsBtn.setAttribute('aria-expanded', String(!expanded));
      toggleContactsBtn.textContent = expanded ? 'Reveal contacts' : 'Hide contacts';
      contactsDl?.classList.toggle('hidden', expanded);
      contactsHint?.classList.toggle('hidden', !expanded);
    });

    // Live masked message thread via SSE
    const chatList = container.querySelector('#masked-chat-list');
    const chatForm = container.querySelector('#masked-chat-form');
    const chatInput = container.querySelector('#masked-chat-input');
    const chatSendBtn = container.querySelector('#btn-chat-send');
    const seenMsgIds = new Set();

    const appendMessage = (m) => {
      if (!chatList || (m.id && seenMsgIds.has(m.id))) return;
      if (m.id) seenMsgIds.add(m.id);
      const placeholder = chatList.querySelector('.chat-empty');
      if (placeholder) placeholder.remove();

      const mine = Boolean(m.isMine || (viewerRole && m.senderRole === viewerRole));
      const bubble = document.createElement('div');
      bubble.className = `chat-bubble ${mine ? 'is-mine' : ''} ${m.senderRole === 'admin' ? 'is-admin' : ''}`;
      bubble.innerHTML = `
        <div class="chat-meta">
          <strong>${esc(m.senderAlias)}</strong>
          <span>${esc(formatDate(m.createdAt))}</span>
        </div>
        <div class="chat-body">${esc(m.body)}</div>
      `;
      chatList.appendChild(bubble);
      chatList.scrollTop = chatList.scrollHeight;
    };

    api
      .listMatchMessages(ctx.matchId)
      .then(({ messages }) => {
        if (!chatList) return;
        chatList.innerHTML = '';
        if (!messages.length) {
          chatList.innerHTML =
            '<p class="field-hint chat-empty">No messages yet. Coordinate your Security Desk handover here without sharing personal contact info.</p>';
        } else {
          messages.forEach(appendMessage);
        }
      })
      .catch(() => {
        if (chatList) chatList.innerHTML = '<p class="field-hint">Unable to load messages.</p>';
      });

    const token = getToken();
    if (token) {
      const es = new EventSource(
        `/api/matches/${encodeURIComponent(ctx.matchId)}/messages/stream?token=${encodeURIComponent(token)}`
      );
      activeMessageStream = es;
      es.addEventListener('match_message', (ev) => {
        try {
          appendMessage(JSON.parse(ev.data));
        } catch {
          // ignore malformed SSE payload
        }
      });
    }

    chatForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = chatInput?.value.trim();
      if (!text) return;
      chatSendBtn.disabled = true;
      try {
        const { message } = await api.sendMatchMessage(ctx.matchId, text);
        appendMessage(message);
        chatInput.value = '';
      } catch (err) {
        showToast(err.message);
      } finally {
        chatSendBtn.disabled = false;
      }
    });

    container.querySelector('#slot-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const picked = container.querySelector('input[name="slot"]:checked');
      if (!picked) return;
      const btn = container.querySelector('#btn-schedule');
      btn.disabled = true;
      try {
        const res = await api.scheduleRecovery(ctx.matchId, picked.value);
        recovery = res.recovery;
        await ctx.onRefreshNotifs();
        showToast(`Handover set for ${picked.value}`);
        render();
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
      }
    });

    const submitCode = async (code) => {
      const codeInput = container.querySelector('#pickup-code');
      clearFieldError(codeInput);
      if (!/^\d{6}$/.test(String(code || ''))) {
        setFieldError(codeInput, 'Enter a valid 6-digit pickup code.');
        codeInput?.focus();
        return;
      }
      const btn = container.querySelector('#btn-confirm');
      if (btn) btn.disabled = true;
      try {
        const res = await api.confirmRecovery(ctx.matchId, code);
        recovery = res.recovery;
        await ctx.onRefreshNotifs();
        showToast('Pickup code accepted — case closed');
        render();
      } catch (err) {
        setFieldError(codeInput, err.message);
        showToast(err.message);
        if (btn) btn.disabled = false;
      }
    };

    container.querySelector('#confirm-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = container.querySelector('#pickup-code')?.value.trim();
      await submitCode(code);
    });

    const qrSlot = container.querySelector('#recovery-qr-slot');
    if (qrSlot && !done) {
      mountQrScanner({
        slotEl: qrSlot,
        expectedMatchId: ctx.matchId,
        onDetected: async ({ pickupCode }) => {
          const input = container.querySelector('#pickup-code');
          if (input) input.value = pickupCode;
          await submitCode(pickupCode);
        },
      });
    }
  }

  void viewerRole;
  render();
}

/**
 * Dedicated Security Desk QR Kiosk (#kiosk) for admins and finders.
 * Scans any owner's recovery QR code (extracting matchId + 6-digit pickupCode) or accepts manual entry,
 * auto-submitting POST /api/recovery/:matchId/confirm while preserving all server-side rate limits & lockouts.
 *
 * @param {HTMLElement} container
 * @param {{ user: object | null, onOpenAuth?: () => void, onRefreshNotifs: () => Promise<void> }} ctx
 */
export function renderKioskView(container, ctx) {
  cleanupRecoveryCamera();

  if (!ctx.user || !['admin', 'finder'].includes(ctx.user.role)) {
    container.innerHTML = `
      <div class="empty narrow">
        <p style="font-weight:500">Security Desk QR Kiosk is for finders and campus security</p>
        <p class="field-hint" style="margin-top:4px">
          Sign in as a Finder or Campus Security Admin to scan owner claim stubs at handover.
        </p>
        <button type="button" id="btn-kiosk-signin" class="btn btn-primary btn-sm" style="margin-top:16px">
          Sign in
        </button>
      </div>
    `;
    container.querySelector('#btn-kiosk-signin')?.addEventListener('click', () => ctx.onOpenAuth?.());
    return;
  }

  container.innerHTML = `
    <section class="narrow" aria-labelledby="kiosk-heading">
      <div class="page-head">
        <div>
          <span class="eyebrow">${icon('qr')} NIAT SVYASA Security Desk Kiosk</span>
          <h1 id="kiosk-heading">Scan claim stub QR</h1>
          <p class="lede">
            Scan the owner’s recovery QR code to verify pickup and close the case immediately,
            or enter the match ID and 6-digit pickup code manually.
          </p>
        </div>
        <div class="btn-row">
          <a href="#browse" class="btn btn-outline btn-sm">${icon('arrowLeft', { size: 13 })} Board</a>
        </div>
      </div>

      <div id="kiosk-result" aria-live="assertive" style="margin-bottom: 20px"></div>

      <div class="card stack-5">
        <div id="kiosk-qr-slot"></div>

        <form id="kiosk-manual-form" class="stack-4" style="padding-top:16px;border-top:1px solid var(--rule)" novalidate>
          <h2 style="font-size:var(--t-md)">Manual handover verification</h2>
          <div class="grid-2">
            <div class="field">
              <label for="kiosk-match-id">Match ID</label>
              <input id="kiosk-match-id" type="text" required placeholder="e.g. mtc_seed_01"
                style="font-family:var(--font-mono)" />
            </div>
            <div class="field">
              <label for="kiosk-pickup-code">6-digit pickup code</label>
              <input id="kiosk-pickup-code" type="text" inputmode="numeric" pattern="\\d{6}"
                maxlength="6" required autocomplete="off" placeholder="000000"
                style="font-family:var(--font-mono);letter-spacing:0.2em" />
            </div>
          </div>
          <span class="field-hint">
            All pickup-code rate limits and 5-attempt lockout protections remain enforced server-side.
          </span>
          <button type="submit" id="btn-kiosk-confirm" class="btn btn-primary">
            ${icon('check', { size: 14 })} Confirm handover &amp; close case
          </button>
        </form>
      </div>
    </section>
  `;

  const resultEl = container.querySelector('#kiosk-result');
  const matchInput = container.querySelector('#kiosk-match-id');
  const codeInput = container.querySelector('#kiosk-pickup-code');
  const submitBtn = container.querySelector('#btn-kiosk-confirm');

  async function confirmKiosk(matchId, pickupCode) {
    clearFieldError(matchInput);
    clearFieldError(codeInput);
    if (!matchId) {
      setFieldError(matchInput, 'Enter the Match ID from the claim stub.');
      matchInput.focus();
      return;
    }
    if (!/^\d{6}$/.test(pickupCode)) {
      setFieldError(codeInput, 'Enter a valid 6-digit pickup code.');
      codeInput.focus();
      return;
    }
    submitBtn.disabled = true;
    try {
      const { recovery } = await api.confirmRecovery(matchId, pickupCode);
      await ctx.onRefreshNotifs();
      resultEl.innerHTML = `
        <div class="notice notice-verified">
          <h2 style="display:inline-flex;align-items:center;gap:8px;margin:0">
            ${icon('checkCircle')} Handover confirmed — Item RECOVERED
          </h2>
          <p class="text-muted" style="margin-top:6px;font-size:var(--t-sm)">
            Match <code>${esc(matchId)}</code> settled at ${esc(recovery.location)} (${esc(formatDate(recovery.confirmedAt))}).
          </p>
        </div>
      `;
      showToast('Pickup code verified — case closed');
      matchInput.value = '';
      codeInput.value = '';
    } catch (err) {
      resultEl.innerHTML = `
        <div class="card" style="border-color:var(--accent)">
          <strong style="color:var(--accent-ink)">Verification blocked</strong>
          <p class="text-muted" style="margin-top:4px;font-size:var(--t-sm)">${esc(err.message)}</p>
        </div>
      `;
      showToast(err.message);
    } finally {
      submitBtn.disabled = false;
    }
  }

  container.querySelector('#kiosk-manual-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await confirmKiosk(matchInput.value.trim(), codeInput.value.trim());
  });

  mountQrScanner({
    slotEl: container.querySelector('#kiosk-qr-slot'),
    onDetected: async ({ matchId, pickupCode }) => {
      if (matchId) matchInput.value = matchId;
      codeInput.value = pickupCode;
      if (!matchInput.value.trim()) {
        showToast('QR code had pickup code only — enter the Match ID to confirm.');
        matchInput.focus();
        return;
      }
      await confirmKiosk(matchInput.value.trim(), pickupCode);
    },
  });
}
