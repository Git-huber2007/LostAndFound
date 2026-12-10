import QRCode from 'qrcode';
import { getStorage } from '../../services/storage/index.js';
import { runReportOrchestrator } from '../../agents/orchestrator.js';
import { sanitizeClaimForClient } from '../../agents/verificationAgent.js';
import { parseSmartSearchQuery } from '../../services/gemini.js';
import { sanitizeItemForPublic } from '../middleware/security.js';
import { validateAndOptimizeImage } from '../middleware/upload.js';
import { ITEM_STATUS, OPEN_MATCHABLE_STATUSES } from '../config.js';

/**
 * POST /api/items
 * Creates a new LOST or FOUND item report and triggers the multi-agent orchestrator.
 */
export async function createItem(req, res, next) {
  try {
    const storage = getStorage();
    const { type, title, description, category, location, dateTime, hiddenDetails } = req.body;

    const optimizedImage = await validateAndOptimizeImage(req.file);
    const defaultPhoto =
      category === 'earbuds'
        ? '/data/photos/earbuds-white.jpg'
        : category === 'other'
          ? `/data/images/${category}.svg`
          : `/data/photos/${category}.jpg`;
    let imageUrl = defaultPhoto;
    if (optimizedImage) {
      const savedUrl = await storage.saveImage(optimizedImage.buffer, optimizedImage.extension);
      if (savedUrl) imageUrl = savedUrl;
    }

    const item = await storage.createItem({
      type,
      title,
      description,
      category,
      location,
      dateTime,
      imageUrl,
      imageAlt: `${title} (${category.replace('_', ' ')})`,
      hiddenDetails: type === 'FOUND' ? hiddenDetails || '' : '',
      status: ITEM_STATUS.REPORTED,
      reporterId: req.user.id,
    });

    const runSync = req.query.wait === 'true' || req.query.sync === 'true';

    if (runSync) {
      const result = await runReportOrchestrator({
        item,
        imageBuffer: optimizedImage?.buffer || null,
        mimeType: optimizedImage?.mimeType || null,
        storage,
      });
      return res.status(201).json({
        item: sanitizeItemForPublic(result.item),
        matches: result.matches,
        streamUrl: `/api/stream/${item.id}`,
      });
    }

    // Brief delay so frontend EventSource connects before first agent event emits
    setTimeout(() => {
      runReportOrchestrator({
        item,
        imageBuffer: optimizedImage?.buffer || null,
        mimeType: optimizedImage?.mimeType || null,
        storage,
      }).catch((err) => console.error('[orchestrator async error]', err.message));
    }, 150);

    res.status(201).json({
      item: sanitizeItemForPublic(item),
      streamUrl: `/api/stream/${item.id}`,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/items
 * Lists items with optional type, category, location, status, and search query filters.
 */
export async function listItems(req, res, next) {
  try {
    const storage = getStorage();
    const items = await storage.listItems({
      type: req.query.type,
      category: req.query.category,
      location: req.query.location,
      status: req.query.status,
      q: req.query.q,
    });
    res.json({ items: items.map(sanitizeItemForPublic) });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/items/:id
 * Returns a single sanitized item along with its agent logs and match count.
 */
export async function getItemById(req, res, next) {
  try {
    const storage = getStorage();
    const item = await storage.getItemById(req.params.id);
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }
    const [agentLogs, matches] = await Promise.all([
      storage.listAgentLogs(item.id),
      storage.listMatchesForItem(item.id),
    ]);
    res.json({
      item: sanitizeItemForPublic(item),
      agentLogs,
      matchesCount: matches.length,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/items/:id/matches
 * Returns ranked match candidates for an item with sanitized counterpart details.
 */
export async function getItemMatches(req, res, next) {
  try {
    const storage = getStorage();
    const item = await storage.getItemById(req.params.id);
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }
    const matches = await storage.listMatchesForItem(item.id);
    const enriched = await Promise.all(
      matches.map(async (m) => {
        const [lostItem, foundItem] = await Promise.all([
          storage.getItemById(m.lostItemId),
          storage.getItemById(m.foundItemId),
        ]);
        return {
          ...m,
          lostItem: sanitizeItemForPublic(lostItem),
          foundItem: sanitizeItemForPublic(foundItem),
        };
      })
    );
    res.json({ matches: enriched });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/items/mine
 * Returns the signed-in user's lost reports, found hand-ins, active claims, and
 * verified/scheduled handover pickup codes (pickup codes revealed to the owner only).
 */
export async function listMyCases(req, res, next) {
  try {
    const storage = getStorage();
    const userId = req.user.id;
    const [allItems, allMatches, allClaims] = await Promise.all([
      storage.listItems(),
      storage.listMatches(),
      storage.listClaims(),
    ]);

    const itemById = new Map(allItems.map((i) => [i.id, i]));
    const myItems = allItems.filter((i) => i.reporterId === userId).map(sanitizeItemForPublic);
    const lostItems = myItems.filter((i) => i.type === 'LOST');
    const foundItems = myItems.filter((i) => i.type === 'FOUND');

    const myClaims = allClaims
      .filter((c) => c.claimantId === userId)
      .map((c) => {
        const match = allMatches.find((m) => m.id === c.matchId);
        const lost = match ? itemById.get(match.lostItemId) : null;
        return {
          ...sanitizeClaimForClient(c),
          matchScore: match?.score ?? null,
          matchStatus: match?.status ?? null,
          itemTitle: lost?.title || 'Campus item',
        };
      });

    const recoveries = [];
    for (const m of allMatches) {
      if (
        ![ITEM_STATUS.VERIFIED, ITEM_STATUS.HANDOVER_SCHEDULED, ITEM_STATUS.RECOVERED].includes(
          m.status
        )
      ) {
        continue;
      }
      const lost = itemById.get(m.lostItemId);
      const found = itemById.get(m.foundItemId);
      const isOwner = lost?.reporterId === userId;
      const isFinder = found?.reporterId === userId;
      if (!isOwner && !isFinder) continue;

      const rec = await storage.getRecoveryByMatchId(m.id);
      if (!rec) continue;

      const { pickupCode, qrDataUrl, ...safeRec } = rec;
      recoveries.push({
        ...safeRec,
        itemTitle: lost?.title || found?.title || 'Campus item',
        role: isOwner ? 'owner' : 'finder',
        ...(isOwner ? { pickupCode, qrDataUrl } : {}),
      });
    }

    res.json({
      lostItems,
      foundItems,
      claims: myClaims,
      recoveries,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/items/:id
 * Owner-only edit or withdrawal for open items.
 */
export async function updateMyItem(req, res, next) {
  try {
    const storage = getStorage();
    const item = await storage.getItemById(req.params.id);
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }
    if (item.reporterId !== req.user.id) {
      return res.status(403).json({ error: 'Only the original reporter can edit or withdraw this item.' });
    }
    if (!OPEN_MATCHABLE_STATUSES.has(item.status)) {
      return res.status(409).json({ error: 'Only open items can be edited or withdrawn.' });
    }

    const patch = {};
    if (req.body.withdraw === true) {
      patch.status = ITEM_STATUS.WITHDRAWN;
    } else {
      if (req.body.title !== undefined) patch.title = req.body.title;
      if (req.body.description !== undefined) patch.description = req.body.description;
      if (req.body.location !== undefined) patch.location = req.body.location;
    }

    const updated = await storage.updateItem(item.id, patch);
    res.json({ item: sanitizeItemForPublic(updated) });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/items/:id/poster-qr
 * Generates a scannable QR code data URL linking directly to the item's public detail page.
 */
export async function getItemPosterQr(req, res, next) {
  try {
    const storage = getStorage();
    const item = await storage.getItemById(req.params.id);
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }
    const origin = `${req.protocol}://${req.get('host')}`;
    const url = `${origin}/#timeline/${encodeURIComponent(item.id)}`;
    const qrDataUrl = await QRCode.toDataURL(url, {
      width: 240,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
    res.json({ url, qrDataUrl });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/items/smart-search?q=...
 * Parses a natural-language query into structured filters (category, location,
 * color/brand keywords, time window) via Gemini with deterministic fallback.
 */
export async function smartSearchItems(req, res, next) {
  try {
    const storage = getStorage();
    const q = String(req.query.q || '').trim();
    const parsed = await parseSmartSearchQuery(q);

    let items = await storage.listItems({
      type: parsed.type || undefined,
      category: parsed.category || undefined,
      location: parsed.location || undefined,
    });

    if (parsed.daysAgo) {
      const cutoff = Date.now() - parsed.daysAgo * 24 * 60 * 60 * 1000;
      items = items.filter((i) => {
        const ms = Date.parse(i.dateTime || i.createdAt);
        return Number.isNaN(ms) || ms >= cutoff;
      });
    }

    if (parsed.keywords?.length) {
      items = items.filter((i) => {
        const haystack = [
          i.title,
          i.description,
          i.category,
          i.fingerprint?.primaryColor,
          i.fingerprint?.brand,
          ...(i.fingerprint?.secondaryColors || []),
          ...(i.fingerprint?.distinctiveMarks || []),
          ...(i.fingerprint?.keywords || []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return parsed.keywords.some((kw) => haystack.includes(kw));
      });
    }

    res.json({
      query: q,
      parsed,
      items: items.map(sanitizeItemForPublic),
    });
  } catch (err) {
    next(err);
  }
}
