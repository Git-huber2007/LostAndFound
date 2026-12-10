import { esc, statusStamp, typeStamp, formatDate, caseNo } from '../api.js';
import { icon } from '../icons.js';

/**
 * One record on the campus board.
 * @param {object} item
 */
export function renderItemCard(item) {
  const desc =
    item.description.length > 104 ? `${item.description.slice(0, 104).trimEnd()}…` : item.description;

  return `
    <article class="item-card">
      <div class="item-card-top">
        ${typeStamp(item.type)}
        ${caseNo(item.id)}
      </div>
      <img
        class="item-card-img"
        src="${esc(item.imageUrl || `/data/images/${item.category}.svg`)}"
        alt="${esc(item.imageAlt || item.title)}"
        width="480"
        height="320"
        loading="lazy"
        decoding="async"
      />
      <div class="item-card-body">
        <h3 class="item-card-title">${esc(item.title)}</h3>
        <p class="item-card-desc">${esc(desc)}</p>
        <div class="item-card-meta">
          <span>${icon('pin', { size: 13 })}${esc(item.location)}</span>
          <span>${icon('clock', { size: 13 })}${esc(formatDate(item.dateTime))}</span>
        </div>
        <div class="item-card-foot">
          ${statusStamp(item.status)}
          <a class="btn btn-quiet btn-sm" href="#timeline/${esc(item.id)}">
            Open case ${icon('arrowRight', { size: 13 })}
          </a>
        </div>
      </div>
    </article>
  `;
}
