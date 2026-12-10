import { api, esc, caseNo } from '../api.js';
import { icon } from '../icons.js';
import { setFieldError, clearFormErrors } from '../a11y.js';
import { showToast } from '../components/toast.js';

/**
 * Ownership verification: three questions written from the finder's sealed notes,
 * two attempts, then the desk reviews it.
 *
 * @param {HTMLElement} container
 * @param {{ matchId: string, navigate: (hash: string) => void, onRefreshNotifs: () => Promise<void> }} ctx
 */
export async function renderVerifyClaimView(container, ctx) {
  container.innerHTML = `
    <div class="card narrow">
      <p class="field-hint">Writing three ownership questions from the finder's sealed notes</p>
      <div class="skeleton" style="height:120px;margin-top:16px"></div>
    </div>
  `;

  let claim;
  try {
    ({ claim } = await api.claimMatch(ctx.matchId));
  } catch (err) {
    container.innerHTML = `
      <div class="empty narrow">
        <p style="font-weight:500">Verification is not open to you</p>
        <p class="field-hint" style="margin-top:4px">${esc(err.message)}</p>
        <a href="#browse" class="btn btn-outline btn-sm" style="margin-top:16px">Back to the board</a>
      </div>
    `;
    return;
  }

  const VERDICTS = {
    VERIFIED: { cls: 'notice-verified', icon: 'checkCircle', title: 'Verified — this item is yours' },
    REJECTED: { cls: 'notice-rejected', icon: 'ban', title: 'Rejected — sent to the security desk' },
    NEEDS_REVIEW: { cls: 'notice-review', icon: 'alert', title: 'Needs a desk review' },
  };

  function render() {
    const settled = claim.verdict === 'VERIFIED' || claim.attemptsRemaining <= 0;
    const verdict = VERDICTS[claim.verdict];

    container.innerHTML = `
      <section class="narrow" aria-labelledby="verify-heading">
        <div class="page-head">
          <div>
            <span class="eyebrow">${icon('shield')} Ownership check</span>
            <h1 id="verify-heading">Answer three questions only the owner would know</h1>
            <p class="lede">
              The finder wrote down details that are never shown publicly. Describe the item in your
              own words — close wording counts, guessing does not.
            </p>
          </div>
        </div>

        <div class="row-between" style="margin-bottom: 24px">
          ${caseNo(claim.id, 'claim')}
          <span class="meta">Attempt ${claim.attempts || 0} of 2 · ${claim.attemptsRemaining} left</span>
        </div>

        ${
          verdict
            ? `
          <div class="notice ${verdict.cls}" style="margin-bottom: 24px" role="status" aria-live="polite">
            <div class="row-between" style="align-items: flex-start">
              <h2 style="display:inline-flex;align-items:center;gap:8px">
                ${icon(verdict.icon)} ${esc(verdict.title)}
              </h2>
              ${claim.score !== null && claim.score !== undefined ? `<span class="meta">${claim.score}% match</span>` : ''}
            </div>
            <p class="text-muted" style="font-size:var(--t-sm);margin-top:8px;line-height:1.55">
              ${esc(claim.reasoning || '')}
            </p>
            ${
              claim.verdict === 'VERIFIED'
                ? `<a href="#recovery/${esc(ctx.matchId)}" class="btn btn-primary btn-sm" style="margin-top:16px">
                    ${icon('handshake', { size: 13 })} Pick a handover slot
                  </a>`
                : ''
            }
          </div>
        `
            : ''
        }

        ${
          settled
            ? `
          <div class="btn-row">
            <a href="#match/${esc(ctx.matchId)}" class="btn btn-outline btn-sm">
              ${icon('arrowLeft', { size: 13 })} Match detail
            </a>
            <a href="#browse" class="btn btn-quiet btn-sm">Board</a>
          </div>
        `
            : `
          <form id="verify-form" class="card stack-5" novalidate>
            ${(claim.questions || [])
              .map(
                (q, i) => `
              <div class="field">
                <label for="ans-${i}">
                  <span class="case-no" style="display:block;margin-bottom:4px">Question ${i + 1}</span>
                  ${esc(q)}
                </label>
                <textarea id="ans-${i}" name="ans-${i}" required rows="2"
                  placeholder="Describe it the way you remember it"></textarea>
              </div>
            `
              )
              .join('')}
            <div class="row-between" style="padding-top: 16px; border-top: 1px solid var(--rule)">
              <a href="#match/${esc(ctx.matchId)}" class="btn btn-quiet btn-sm">
                ${icon('arrowLeft', { size: 13 })} Match detail
              </a>
              <button type="submit" id="btn-submit-answers" class="btn btn-primary">
                Submit answers
              </button>
            </div>
          </form>
        `
        }
      </section>
    `;

    container.querySelector('#verify-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const formEl = e.currentTarget;
      clearFormErrors(formEl);
      const inputs = (claim.questions || []).map((_, i) => container.querySelector(`#ans-${i}`));
      const answers = inputs.map((el) => el?.value.trim() || '');
      const firstEmpty = answers.findIndex((a) => !a);
      if (firstEmpty !== -1) {
        inputs.forEach((el, idx) => {
          if (!answers[idx]) setFieldError(el, `Please answer question ${idx + 1}.`);
        });
        inputs[firstEmpty]?.focus();
        return;
      }

      const btn = container.querySelector('#btn-submit-answers');
      btn.disabled = true;
      btn.textContent = 'Checking';

      try {
        const res = await api.submitClaimAnswers(claim.id, answers);
        claim = res.claim;
        await ctx.onRefreshNotifs();
        render();
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
        btn.textContent = 'Submit answers';
      }
    });
  }

  render();
}
