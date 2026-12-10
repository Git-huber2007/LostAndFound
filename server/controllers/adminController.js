import { getStorage } from '../../services/storage/index.js';
import { sanitizeClaimForClient } from '../../agents/verificationAgent.js';
import { sanitizeItemForPublic } from '../middleware/security.js';
import { dispatchNotification } from '../../services/notifications.js';
import { ITEM_STATUS } from '../config.js';

/**
 * Escapes a single CSV field per RFC-4180 and neutralizes spreadsheet formula injection.
 * @param {any} value
 * @returns {string}
 */
function csvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * GET /api/admin/stats
 * Aggregates campus-wide KPIs, hotspot locations, category breakdown, flagged claims,
 * archivable items, recent deliveries, and admin audit logs.
 */
export async function getAdminStats(_req, res, next) {
  try {
    const storage = getStorage();
    const [items, matches, claims, deliveryLogs, auditLogs] = await Promise.all([
      storage.listItems(),
      storage.listMatches(),
      storage.listClaims(),
      storage.listDeliveryLogs(),
      storage.listAuditLogs(),
    ]);

    const lostItems = items.filter((i) => i.type === 'LOST');
    const foundItems = items.filter((i) => i.type === 'FOUND');
    const recoveredItems = items.filter((i) => i.status === ITEM_STATUS.RECOVERED);
    const recoveredMatches = matches.filter((m) => m.status === ITEM_STATUS.RECOVERED);

    const totalCases = Math.max(1, lostItems.length);
    const recoveredCases = Math.max(recoveredMatches.length, Math.floor(recoveredItems.length / 2));
    const recoveryRate = Math.min(100, Math.round((recoveredCases / totalCases) * 100));

    // Average time to recover (in hours) from recovered matches
    let totalRecoverHours = 0;
    let recoverSamples = 0;
    for (const m of recoveredMatches) {
      const lost = items.find((i) => i.id === m.lostItemId);
      const rec = await storage.getRecoveryByMatchId(m.id);
      if (lost && rec?.confirmedAt) {
        const diffHrs = (Date.parse(rec.confirmedAt) - Date.parse(lost.createdAt)) / 3600000;
        if (diffHrs >= 0) {
          totalRecoverHours += diffHrs;
          recoverSamples++;
        }
      }
    }
    const avgTimeToRecoverHours =
      recoverSamples > 0 ? Number((totalRecoverHours / recoverSamples).toFixed(1)) : 4.5;

    // Hotspot locations
    const locationMap = new Map();
    for (const item of items) {
      locationMap.set(item.location, (locationMap.get(item.location) || 0) + 1);
    }
    const hotspots = Array.from(locationMap.entries())
      .map(([location, count]) => ({ location, count }))
      .sort((a, b) => b.count - a.count);

    // Category breakdown
    const categoryMap = new Map();
    for (const item of items) {
      categoryMap.set(item.category, (categoryMap.get(item.category) || 0) + 1);
    }
    const categories = Array.from(categoryMap.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);

    // Flagged claims (fraud prevention)
    const flaggedClaims = claims
      .filter((c) => c.flagged || (c.verdict === 'REJECTED' && c.resolution !== 'DISMISS_FLAG'))
      .map(sanitizeClaimForClient);

    res.json({
      kpis: {
        totalReported: items.length,
        lostCount: lostItems.length,
        foundCount: foundItems.length,
        matchedCount: matches.length,
        recoveredCount: recoveredCases,
        recoveryRate,
        avgTimeToRecoverHours,
        flaggedCount: flaggedClaims.length,
      },
      hotspots,
      categories,
      flaggedClaims,
      items: items.map(sanitizeItemForPublic),
      auditLogs: auditLogs.slice(0, 25),
      recentDeliveries: deliveryLogs.slice(-10).reverse(),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/admin/claims/:id/resolve
 * Admin-only action to resolve a flagged claim: DISMISS_FLAG | ALLOW_RETRY | CONFIRM_FRAUD.
 */
export async function resolveFlaggedClaim(req, res, next) {
  try {
    const storage = getStorage();
    const claim = await storage.getClaimById(req.params.id);
    if (!claim) {
      return res.status(404).json({ error: 'Claim not found' });
    }

    const { action, note } = req.body;
    const resolvedAt = new Date().toISOString();
    const match = await storage.getMatchById(claim.matchId);
    let patch;

    if (action === 'DISMISS_FLAG') {
      patch = {
        flagged: false,
        resolution: 'DISMISS_FLAG',
        resolvedBy: req.user.id,
        resolvedAt,
        resolutionNote: note,
      };
    } else if (action === 'ALLOW_RETRY') {
      patch = {
        flagged: false,
        verdict: 'PENDING',
        attempts: 0,
        resolution: 'ALLOW_RETRY',
        resolvedBy: req.user.id,
        resolvedAt,
        resolutionNote: note,
      };
      if (match) {
        await storage.updateMatch(match.id, { status: ITEM_STATUS.CLAIMED });
        await storage.updateItem(match.lostItemId, { status: ITEM_STATUS.CLAIMED });
      }
      if (claim.claimantId) {
        await dispatchNotification({
          userId: claim.claimantId,
          type: 'CLAIM_RETRY_ALLOWED',
          message: 'Campus Security approved a fresh verification attempt for your claim.',
          link: `#verify/${claim.matchId}`,
          storage,
        });
      }
    } else {
      // CONFIRM_FRAUD
      patch = {
        flagged: true,
        verdict: 'REJECTED',
        fraudConfirmed: true,
        resolution: 'CONFIRM_FRAUD',
        resolvedBy: req.user.id,
        resolvedAt,
        resolutionNote: note,
      };
      if (match) {
        await storage.updateMatch(match.id, { status: ITEM_STATUS.REJECTED });
        await storage.updateItem(match.lostItemId, { status: ITEM_STATUS.REJECTED });
      }
    }

    const updated = await storage.updateClaim(claim.id, patch);
    const auditEntry = await storage.addAuditLog({
      adminId: req.user.id,
      adminEmail: req.user.email,
      action,
      targetType: 'claim',
      targetId: claim.id,
      note: note || `Resolved claim ${claim.id} with ${action}`,
    });

    res.json({
      claim: sanitizeClaimForClient(updated),
      auditEntry,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/admin/items/:id/archive
 * Admin-only action to archive a campus item (removes it from open matching).
 */
export async function archiveItem(req, res, next) {
  try {
    const storage = getStorage();
    const item = await storage.getItemById(req.params.id);
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }

    const { reason } = req.body;
    const updated = await storage.updateItem(item.id, {
      status: ITEM_STATUS.ARCHIVED,
      archivedAt: new Date().toISOString(),
      archivedBy: req.user.id,
    });

    const auditEntry = await storage.addAuditLog({
      adminId: req.user.id,
      adminEmail: req.user.email,
      action: 'ARCHIVE_ITEM',
      targetType: 'item',
      targetId: item.id,
      note: reason || `Archived "${item.title}"`,
    });

    res.json({
      item: sanitizeItemForPublic(updated),
      auditEntry,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/admin/export
 * Admin-only CSV export of all campus cases (sanitized; never exports hiddenDetails or hiddenAnswers).
 */
export async function exportCasesCsv(req, res, next) {
  try {
    const storage = getStorage();
    const [items, matches] = await Promise.all([storage.listItems(), storage.listMatches()]);

    const matchCountByItem = new Map();
    for (const m of matches) {
      matchCountByItem.set(m.lostItemId, (matchCountByItem.get(m.lostItemId) || 0) + 1);
      matchCountByItem.set(m.foundItemId, (matchCountByItem.get(m.foundItemId) || 0) + 1);
    }

    const header = [
      'id',
      'type',
      'title',
      'category',
      'location',
      'status',
      'dateTime',
      'createdAt',
      'matchesCount',
    ];

    const rows = items.map((item) =>
      [
        item.id,
        item.type,
        item.title,
        item.category,
        item.location,
        item.status,
        item.dateTime,
        item.createdAt,
        matchCountByItem.get(item.id) || 0,
      ]
        .map(csvCell)
        .join(',')
    );

    const csv = [header.join(','), ...rows].join('\r\n') + '\r\n';

    await storage.addAuditLog({
      adminId: req.user.id,
      adminEmail: req.user.email,
      action: 'EXPORT_CSV',
      targetType: 'cases',
      targetId: 'all',
      note: `Exported ${items.length} campus cases as CSV`,
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="findit-detective-cases.csv"');
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
}
