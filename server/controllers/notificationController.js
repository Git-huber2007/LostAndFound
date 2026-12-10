import { getStorage } from '../../services/storage/index.js';

/**
 * GET /api/notifications
 * Returns the authenticated user's notifications plus unread count.
 * The userId is taken from the session, never from the query string -- accepting
 * `?userId=` let any caller read any other user's inbox.
 */
export async function listNotifications(req, res, next) {
  try {
    const storage = getStorage();
    const notifications = await storage.listNotifications(req.user.id);
    const unreadCount = notifications.filter((n) => !n.read).length;
    res.json({ notifications, unreadCount });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/notifications/:id/read
 * Marks a single notification as read.
 */
export async function markNotificationRead(req, res, next) {
  try {
    const storage = getStorage();
    const own = await storage.listNotifications(req.user.id);
    if (!own.some((n) => n.id === req.params.id)) {
      return res.status(404).json({ error: 'Notification not found' });
    }
    const updated = await storage.markNotificationRead(req.params.id);
    if (!updated) {
      return res.status(404).json({ error: 'Notification not found' });
    }
    res.json({ notification: updated });
  } catch (err) {
    next(err);
  }
}
