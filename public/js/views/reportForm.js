import { api, esc } from '../api.js';
import { icon } from '../icons.js';
import { t, getSpeechLocale } from '../i18n.js';
import { setFieldError, clearFieldError } from '../a11y.js';
import { showToast } from '../components/toast.js';

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Filing a report, in three steps: photo, description, place and time.
 * A finder also writes sealed notes, which become the ownership questions and are
 * never sent to any client.
 *
 * @param {HTMLElement} container
 * @param {{ type: 'LOST' | 'FOUND', user: object | null, meta: object, navigate: (hash: string) => void, onOpenAuth?: () => void }} ctx
 */
export function renderReportFormView(container, ctx) {
  const isFound = ctx.type === 'FOUND';

  if (!ctx.user) {
    container.innerHTML = `
      <div class="empty narrow">
        <p style="font-weight:500">Sign in to file a report</p>
        <p class="field-hint" style="margin-top:4px">
          A case is filed against your campus identity, so the desk knows who to contact
        </p>
        <button type="button" id="btn-sign-in-first" class="btn btn-primary btn-sm" style="margin-top:16px">
          Sign in
        </button>
      </div>
    `;
    container.querySelector('#btn-sign-in-first')?.addEventListener('click', () => ctx.onOpenAuth?.());
    return;
  }

  let step = 1;
  let file = null;
  let previewUrl = '';

  const nowLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);

  const form = {
    title: '',
    category: ctx.meta?.categories?.[0] || 'other',
    description: '',
    hiddenDetails: '',
    location: ctx.meta?.locations?.[0] || 'Central Library',
    dateTime: nowLocal,
  };

  const STEPS = ['Photo', 'Description', 'Place and time'];

  function stepper() {
    return `
      <ol class="steps" aria-label="Report filing progress" style="list-style:none;margin:0 0 24px;padding:0">
        ${STEPS.map((label, i) => {
          const n = i + 1;
          const state = step === n ? 'is-active' : step > n ? 'is-done' : '';
          return `
            <li class="step ${state}" ${step === n ? 'aria-current="step"' : ''}>
              <span class="step-num" aria-hidden="true">${step > n ? '✓' : n}</span>
              ${esc(label)}
            </li>
          `;
        }).join('')}
      </ol>
    `;
  }

  function render() {
    container.innerHTML = `
      <section class="narrow" aria-labelledby="report-heading">
        <div class="page-head">
          <div>
            <span class="eyebrow">
              ${icon(isFound ? 'package' : 'search')}
              ${isFound ? 'Handing in a found item' : 'Filing a lost item'}
            </span>
            <h1 id="report-heading">
              ${isFound ? 'Hand in something you found' : 'Tell the desk what you lost'}
            </h1>
            <p class="lede">
              ${
                isFound
                  ? 'The agents compare it against every open lost report. Your contact details stay sealed until someone proves the item is theirs.'
                  : 'The agents build a fingerprint from what you write, then watch the board for a counterpart and notify you.'
              }
            </p>
          </div>
        </div>

        ${stepper()}

        <form id="report-form" class="card stack-5" novalidate>
          ${step === 1 ? step1() : ''}
          ${step === 2 ? step2() : ''}
          ${step === 3 ? step3() : ''}
        </form>
      </section>
    `;
    bind();
  }

  function step1() {
    return `
      <div class="stack-4">
        <div>
          <h2 style="font-size:var(--t-md)">Add a photo</h2>
          <p class="field-hint" style="margin-top:4px">
            Optional, but a photo lets the vision agent read colour, wear and markings
          </p>
        </div>

        <div id="dropzone" class="dropzone" tabindex="0" role="button">
          ${icon('camera', { size: 24 })}
          <p style="font-weight:500;font-size:var(--t-sm)">Drop a JPG, PNG or WebP here</p>
          <p class="field-hint" style="margin-top:4px">or choose a file · up to 5 MB</p>
          <input id="photo-input" type="file" accept="image/jpeg,image/png,image/webp" class="hidden" />
          ${previewUrl ? `<img src="${esc(previewUrl)}" alt="The photo you chose" class="preview-img" />` : ''}
        </div>

        ${
          file
            ? `<div class="row-between">
                 <span class="meta">${esc(file.name)} · ${Math.round(file.size / 1024)} KB</span>
                 <button type="button" id="btn-clear-photo" class="btn btn-quiet btn-sm">Remove</button>
               </div>`
            : ''
        }

        <div class="row-between" style="padding-top:16px;border-top:1px solid var(--rule)">
          <a href="#browse" class="btn btn-quiet btn-sm">Cancel</a>
          <button type="button" id="btn-next-1" class="btn btn-primary">
            Continue ${icon('arrowRight', { size: 13 })}
          </button>
        </div>
      </div>
    `;
  }

  function step2() {
    return `
      <div class="stack-4">
        <h2 style="font-size:var(--t-md)">Describe it</h2>

        <div class="field">
          <label for="rep-title">${esc(t('form.title'))}</label>
          <input id="rep-title" type="text" required minlength="3" value="${esc(form.title)}"
            placeholder="Black JBL earbuds case with a red sticker" />
        </div>

        <div class="field">
          <label for="rep-category">${esc(t('form.category'))}</label>
          <select id="rep-category" required>
            ${(ctx.meta?.categories || [])
              .map(
                (c) =>
                  `<option value="${esc(c)}" ${form.category === c ? 'selected' : ''}>${esc(
                    c.replace(/_/g, ' ')
                  )}</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="field">
          <div class="row-between">
            <label for="rep-desc">${esc(t('form.description'))}</label>
            ${
              typeof window !== 'undefined' &&
              (window.SpeechRecognition || window.webkitSpeechRecognition)
                ? `<button type="button" id="btn-voice-desc" class="btn btn-outline btn-sm" aria-pressed="false" aria-label="Dictate description using microphone">
                    ${icon('mic', { size: 13 })} ${esc(t('form.voiceInput'))}
                  </button>`
                : ''
            }
          </div>
          <textarea id="rep-desc" required minlength="10" rows="4"
            placeholder="Colour, brand, size, and where you last had it">${esc(form.description)}</textarea>
          <span class="field-hint">Everyone on the board can read this</span>
        </div>

        ${
          isFound
            ? `
          <div class="sealed stack-3">
            <div class="row-between">
              <span class="field-label" style="display:inline-flex;align-items:center;gap:6px;font-weight:500">
                ${icon('lock', { size: 13 })} Sealed notes
              </span>
              <span class="meta">server only</span>
            </div>
            <p class="field-hint">
              Details a stranger could not guess. These never leave the server — the verification
              agent turns them into the three questions a claimant has to answer.
            </p>
            <textarea id="rep-hidden" rows="3"
              placeholder="Contents inside, lock screen photo, sticker shape, where the scratch is, initials">${esc(form.hiddenDetails)}</textarea>
          </div>
        `
            : ''
        }

        <div class="row-between" style="padding-top:16px;border-top:1px solid var(--rule)">
          <button type="button" id="btn-back-2" class="btn btn-quiet btn-sm">
            ${icon('arrowLeft', { size: 13 })} Back
          </button>
          <button type="button" id="btn-next-2" class="btn btn-primary">
            Continue ${icon('arrowRight', { size: 13 })}
          </button>
        </div>
      </div>
    `;
  }

  function step3() {
    return `
      <div class="stack-4">
        <h2 style="font-size:var(--t-md)">Where and when</h2>

        <div class="field">
          <label for="rep-location">Campus zone</label>
          <select id="rep-location" required>
            ${(ctx.meta?.locations || [])
              .map(
                (l) =>
                  `<option value="${esc(l)}" ${form.location === l ? 'selected' : ''}>${esc(l)}</option>`
              )
              .join('')}
          </select>
          <span class="field-hint">Neighbouring zones still score, so pick the closest one</span>
        </div>

        <div class="field">
          <label for="rep-datetime">${isFound ? 'Found at' : 'Last had it'}</label>
          <input id="rep-datetime" type="datetime-local" required value="${esc(form.dateTime)}" />
        </div>

        <div class="row-between" style="padding-top:16px;border-top:1px solid var(--rule)">
          <button type="button" id="btn-back-3" class="btn btn-quiet btn-sm">
            ${icon('arrowLeft', { size: 13 })} Back
          </button>
          <button type="submit" id="btn-submit" class="btn btn-primary">File the report</button>
        </div>
      </div>
    `;
  }

  function handleFile(chosen) {
    if (!chosen) return;
    if (!ACCEPTED.includes(chosen.type)) {
      showToast('Images only — JPG, PNG or WebP');
      return;
    }
    if (chosen.size > MAX_BYTES) {
      showToast('That image is over 5 MB');
      return;
    }
    file = chosen;
    const reader = new FileReader();
    reader.onload = () => {
      previewUrl = String(reader.result || '');
      render();
    };
    reader.readAsDataURL(chosen);
  }

  function saveStep2() {
    form.title = container.querySelector('#rep-title')?.value.trim() || '';
    form.category = container.querySelector('#rep-category')?.value || form.category;
    form.description = container.querySelector('#rep-desc')?.value.trim() || '';
    if (isFound) {
      form.hiddenDetails = container.querySelector('#rep-hidden')?.value.trim() || '';
    }
  }

  function saveStep3() {
    form.location = container.querySelector('#rep-location')?.value || form.location;
    form.dateTime = container.querySelector('#rep-datetime')?.value || nowLocal;
  }

  function bind() {
    if (step === 1) {
      const dz = container.querySelector('#dropzone');
      const input = container.querySelector('#photo-input');

      dz?.addEventListener('click', () => input?.click());
      dz?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          input?.click();
        }
      });
      dz?.addEventListener('dragover', (e) => {
        e.preventDefault();
        dz.classList.add('is-over');
      });
      dz?.addEventListener('dragleave', () => dz.classList.remove('is-over'));
      dz?.addEventListener('drop', (e) => {
        e.preventDefault();
        dz.classList.remove('is-over');
        handleFile(e.dataTransfer?.files?.[0]);
      });
      input?.addEventListener('change', (e) => handleFile(e.target.files?.[0]));

      container.querySelector('#btn-clear-photo')?.addEventListener('click', () => {
        file = null;
        previewUrl = '';
        render();
      });
      container.querySelector('#btn-next-1')?.addEventListener('click', () => {
        step = 2;
        render();
      });
    }

    if (step === 2) {
      let recognition = null;
      let listening = false;
      const voiceBtn = container.querySelector('#btn-voice-desc');
      const descEl = container.querySelector('#rep-desc');
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

      const stopVoice = () => {
        listening = false;
        try {
          recognition?.stop();
        } catch {
          // ignore
        }
        recognition = null;
        if (voiceBtn) {
          voiceBtn.setAttribute('aria-pressed', 'false');
          voiceBtn.innerHTML = `${icon('mic', { size: 13 })} Voice input`;
        }
      };

      if (voiceBtn && SpeechRec) {
        voiceBtn.addEventListener('click', () => {
          if (listening) {
            stopVoice();
            return;
          }
          try {
            recognition = new SpeechRec();
            recognition.lang = getSpeechLocale();
            recognition.interimResults = false;
            recognition.continuous = false;

            recognition.onresult = (event) => {
              const transcript = Array.from(event.results || [])
                .map((r) => r[0]?.transcript || '')
                .join(' ')
                .trim();
              if (transcript && descEl) {
                descEl.value = descEl.value.trim()
                  ? `${descEl.value.trim()} ${transcript}`
                  : transcript;
              }
            };
            recognition.onerror = () => {
              showToast('Voice dictation stopped. You can type your description directly.');
              stopVoice();
            };
            recognition.onend = () => stopVoice();

            recognition.start();
            listening = true;
            voiceBtn.setAttribute('aria-pressed', 'true');
            voiceBtn.innerHTML = `${icon('mic', { size: 13 })} Listening…`;
          } catch {
            stopVoice();
          }
        });
      }

      container.querySelector('#btn-back-2')?.addEventListener('click', () => {
        stopVoice();
        saveStep2();
        step = 1;
        render();
      });
      container.querySelector('#btn-next-2')?.addEventListener('click', () => {
        stopVoice();
        saveStep2();
        const titleInput = container.querySelector('#rep-title');
        const descInput = container.querySelector('#rep-desc');
        clearFieldError(titleInput);
        clearFieldError(descInput);
        if (form.title.length < 3) {
          setFieldError(titleInput, 'The title needs at least 3 characters.');
          titleInput?.focus();
          return;
        }
        if (form.description.length < 10) {
          setFieldError(descInput, 'The description needs at least 10 characters.');
          descInput?.focus();
          return;
        }
        step = 3;
        render();
      });
    }

    if (step === 3) {
      container.querySelector('#btn-back-3')?.addEventListener('click', () => {
        saveStep3();
        step = 2;
        render();
      });

      container.querySelector('#report-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        saveStep3();
        const btn = container.querySelector('#btn-submit');
        btn.disabled = true;
        btn.textContent = 'Filing';

        try {
          const fd = new FormData();
          fd.append('type', ctx.type);
          fd.append('title', form.title);
          fd.append('description', form.description);
          fd.append('category', form.category);
          fd.append('location', form.location);
          fd.append('dateTime', new Date(form.dateTime).toISOString());
          if (isFound && form.hiddenDetails) fd.append('hiddenDetails', form.hiddenDetails);
          if (file) fd.append('image', file);

          const res = await api.createItem(fd);
          ctx.navigate(`#timeline/${res.item.id}`);
        } catch (err) {
          showToast(err.message || 'The report could not be filed');
          btn.disabled = false;
          btn.textContent = 'File the report';
        }
      });
    }
  }

  render();
}
