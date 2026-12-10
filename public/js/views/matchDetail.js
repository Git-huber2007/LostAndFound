import {
  api,
  esc,
  formatDate,
  statusStamp,
  typeStamp,
  caseNo,
  scoreReadout,
  factorBar,
} from '../api.js';
import { icon } from '../icons.js';
import { showToast } from '../components/toast.js';

/**
 * A match: the two records side by side, how the score was reached, and the next action.
 * Only a party to the match can open this page.
 *
 * @param {HTMLElement} container
 * @param {{ matchId: string, user: object | null, navigate: (hash: string) => void }} ctx
 */
export async function renderMatchDetailView(container, ctx) {
  container.innerHTML = '<div class="card"><div class="skeleton" style="height:220px"></div></div>';

  try {
    const { match, lostItem, foundItem, claim, viewerRole } = await api.getMatch(ctx.matchId);
    const isVerified = ['VERIFIED', 'HANDOVER_SCHEDULED', 'RECOVERED'].includes(match.status);
    // A refused claim has no attempts left, so offering the action again would only
    // produce a 409 from the server.
    const isRefused = claim?.verdict === 'REJECTED' || claim?.attemptsRemaining === 0;
    const b = match.breakdown || {};
    const isOwner = viewerRole === 'owner' || viewerRole === 'admin';

    // Without a comparable photo the 20% image weight is shared out across the rest,
    // so the panel shows the weights that were actually applied, not the nominal ones.
    const photoUsed = typeof b.image === 'number';
    const w = (nominal) => (photoUsed ? nominal : Math.round((nominal / 80) * 100));

    // The leading factor carries the accent, so the reader sees what drove the score.
    const factors = [
      { label: 'Attributes', value: b.attributes, weight: w(50) },
      { label: 'Photo', value: photoUsed ? b.image : null, weight: 20 },
      { label: 'Campus zone', value: b.location, weight: w(15) },
      { label: 'Time between reports', value: b.time, weight: w(15) },
    ];
    const lead = factors.reduce((a, c) => ((c.value || 0) > (a.value || 0) ? c : a), factors[0]);

    const side = (item, heading) => `
      <article class="card">
        <div class="card-head">
          <div class="btn-row">${typeStamp(item.type)}<h3 style="font-family:var(--font-ui);font-size:var(--t-sm)">${esc(heading)}</h3></div>
          ${statusStamp(item.status)}
        </div>
        <img
          src="${esc(item.imageUrl || `/data/images/${item.category}.svg`)}"
          alt="${esc(item.imageAlt || item.title)}"
          width="480"
          height="320"
          class="item-card-img"
          style="border-radius: var(--r-card); border: 1px solid var(--rule)"
          loading="lazy"
          decoding="async"
        />
        <h2 style="font-size:var(--t-md);margin-top:16px">${esc(item.title)}</h2>
        <p class="text-muted" style="font-size:var(--t-sm);margin-top:8px;line-height:1.55">
          ${esc(item.description)}
        </p>
        <div class="item-card-meta" style="margin-top:16px">
          <span>${icon('pin', { size: 13 })}${esc(item.location)}</span>
          <span>${icon('clock', { size: 13 })}${esc(formatDate(item.dateTime))}</span>
          <span>${icon('tag', { size: 13 })}${esc(item.category.replace(/_/g, ' '))}</span>
        </div>
        ${
          item.fingerprint?.keywords?.length
            ? `<div class="chip-list" style="margin-top:16px">${item.fingerprint.keywords
                .slice(0, 6)
                .map((k) => `<span class="chip">${esc(k)}</span>`)
                .join('')}</div>`
            : ''
        }
      </article>
    `;

    container.innerHTML = `
      <section aria-labelledby="match-heading">
        <div class="page-head">
          <div>
            <span class="eyebrow">${icon('target')} ${esc(match.tier || 'Match')}</span>
            <h1 id="match-heading">Match analysis</h1>
          </div>
          <div class="btn-row">
            ${caseNo(match.id)}
            <a href="#browse" class="btn btn-outline btn-sm">${icon('arrowLeft', { size: 13 })} Board</a>
          </div>
        </div>

        <div class="card tagged" style="margin-bottom: 24px">
          <div class="grid-2" style="gap: 32px; align-items: start">
            <div>
              ${scoreReadout(match.score, match.tier)}
              <p class="text-muted" style="font-size:var(--t-sm);margin-top:16px;line-height:1.55">
                ${esc(match.reasoning)}
              </p>
            </div>
            <div>
              ${factors
                .map((f) =>
                  factorBar({
                    label:
                      f.value === null
                        ? `${f.label} · weight shared out`
                        : `${f.label} · ${f.weight}%`,
                    value: f.value,
                    lead: f === lead,
                    unusedNote: 'no photo',
                  })
                )
                .join('')}
            </div>
          </div>

          <div class="row-between" style="margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--rule)">
            <span class="field-hint" style="display:inline-flex;align-items:center;gap:6px">
              ${icon(isVerified ? 'unlock' : 'lock', { size: 13 })}
              ${
                isVerified
                  ? 'Ownership proven — handover details released'
                  : isRefused
                    ? 'Ownership was not proven — the item stays with the finder'
                    : 'Contact details and the finder’s sealed notes stay locked until ownership is proven'
              }
            </span>
            ${
              isVerified
                ? `<a href="#recovery/${esc(match.id)}" class="btn btn-primary btn-sm">
                    ${icon('handshake', { size: 13 })} Handover record
                  </a>`
                : isRefused
                  ? `<span class="meta">Both verification attempts used · flagged for Campus Security</span>`
                  : isOwner
                    ? `<button type="button" id="btn-start-claim" class="btn btn-primary btn-sm">
                        ${icon('shield', { size: 13 })} ${claim ? 'Continue verification' : 'Claim this item'}
                      </button>`
                    : `<span class="meta">Only the person who filed the lost report can claim it</span>`
            }
          </div>
        </div>

        <div class="grid-2">
          ${side(lostItem, 'Lost report')}
          ${side(foundItem, 'Handed in')}
        </div>
      </section>
    `;

    container.querySelector('#btn-start-claim')?.addEventListener('click', () => {
      ctx.navigate(`#verify/${match.id}`);
    });
  } catch (err) {
    container.innerHTML = `
      <div class="empty narrow">
        <p style="font-weight:500">This match is not available to you</p>
        <p class="field-hint" style="margin-top:4px">${esc(err.message)}</p>
        <a href="#browse" class="btn btn-outline btn-sm" style="margin-top:16px">Back to the board</a>
      </div>
    `;
    showToast(err.message);
  }
}
