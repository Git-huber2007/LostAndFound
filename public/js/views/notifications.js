import { api, esc, formatDate } from '../api.js';

const TYPE_LABELS = {
  ITEM_REPORTED: 'Report filed',
  MATCH_FOUND: 'Match found',
  CLAIM_VERIFIED: 'Ownership verified',
  HANDOVER_SCHEDULED: 'Handover set',
  ITEM_RECOVERED: 'Item returned',
  FRAUD_ALERT: 'Flagged claim',
};

/**
 * The signed-in user's notifications. The server scopes this to the session, so this
 * view can never show another person's inbox.
 *
 * @param {HTMLElement} container
 * @param {{ onRefreshNotifs: () => Promise<void> }} ctx
 */
export async function renderNotificationsView(container, ctx) {
  container.innerHTML = '<div class="card narrow"><div class="skeleton" style="height:160px"></div></div>';

  try {
    const { notifications } = await api.listNotifications();

    container.innerHTML = `
      <section class="narrow" aria-labelledby="notifs-heading">
        <div class="page-head">
          <div>
            <h1 id="notifs-heading">Notifications</h1>
            <p class="lede">Everything the desk has sent you about your cases</p>
          </div>
          <span class="meta">${notifications.length} message${notifications.length === 1 ? '' : 's'}</span>
        </div>

        ${
          notifications.length === 0
            ? `<div class="empty">
                 <p style="font-weight:500">Nothing yet</p>
                 <p class="field-hint" style="margin-top:4px">
                   File a report and the desk will write here as the agents work
                 </p>
               </div>`
            : `<div class="card stack-2">
                ${notifications
                  .map(
                    (n) => `
                  <a href="${esc(n.link || '#home')}" class="notif-item ${n.read ? '' : 'is-unread'}"
                     data-notif="${esc(n.id)}">
                    <div class="row-between" style="margin-bottom: 6px">
                      <span class="case-no">${esc(TYPE_LABELS[n.type] || n.type.replace(/_/g, ' '))}</span>
                      <span class="meta">${esc(formatDate(n.createdAt))}</span>
                    </div>
                    <span class="notif-text">${esc(n.message)}</span>
                  </a>
                `
                  )
                  .join('')}
              </div>`
        }
      </section>
    `;

    container.querySelectorAll('[data-notif]').forEach((el) => {
      el.addEventListener('click', async () => {
        try {
          await api.markNotificationRead(el.getAttribute('data-notif'));
          await ctx.onRefreshNotifs();
        } catch {
          // a read receipt failing is not worth interrupting navigation
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="empty narrow">${esc(err.message)}</div>`;
  }
}
