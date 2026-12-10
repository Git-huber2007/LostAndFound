/**
 * Dispatches an in-app notification and logs a simulated email/SMS delivery.
 * Designed with a pluggable delivery log so real SMTP/Twilio providers can be wired later.
 *
 * @param {{
 *   userId: string,
 *   type: string,
 *   message: string,
 *   link?: string,
 *   storage: import('./types.js').StorageAdapter
 * }} params
 */
export async function dispatchNotification({ userId, type, message, link = '/', storage }) {
  const notification = await storage.createNotification({
    userId,
    type,
    message,
    link,
    read: false,
  });

  const user = userId && userId !== 'ALL' ? await storage.getUserById(userId) : null;
  await storage.addDeliveryLog({
    channel: 'email+sms (simulated)',
    to: user?.email || userId,
    recipientName: user?.name || 'Campus User',
    type,
    message,
    link,
  });

  return notification;
}

/**
 * Sends a notification to all Campus Admin accounts.
 * @param {{ type: string, message: string, link?: string, storage: import('./types.js').StorageAdapter }} params
 */
export async function notifyCampusAdmins({ type, message, link = '#admin', storage }) {
  const admins = await storage.listUsers({ role: 'admin' });
  const results = [];
  for (const admin of admins) {
    results.push(
      await dispatchNotification({
        userId: admin.id,
        type,
        message,
        link,
        storage,
      })
    );
  }
  return results;
}
