const { pool } = require('./pool');

/** Create a notification for a user and return it */
async function createNotification(userId, type, payload) {
  const result = await pool.query(
    `INSERT INTO notifications (user_id, type, payload)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [userId, type, JSON.stringify(payload)],
  );
  return result.rows[0];
}

/** Get all unread (and recent read) notifications for a user */
async function getNotifications(userId, limit = 30) {
  const result = await pool.query(
    `SELECT * FROM notifications
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [userId, limit],
  );
  return result.rows;
}

/** Mark one or all notifications as read */
async function markRead(userId, notificationId = null) {
  if (notificationId) {
    await pool.query(
      'UPDATE notifications SET read = TRUE WHERE id = $1 AND user_id = $2',
      [notificationId, userId],
    );
  } else {
    await pool.query(
      'UPDATE notifications SET read = TRUE WHERE user_id = $1',
      [userId],
    );
  }
}

/** Count unread notifications */
async function countUnread(userId) {
  const result = await pool.query(
    'SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND read = FALSE',
    [userId],
  );
  return parseInt(result.rows[0].count, 10);
}

/** Delete a notification */
async function deleteNotification(notificationId, userId) {
  await pool.query(
    'DELETE FROM notifications WHERE id = $1 AND user_id = $2',
    [notificationId, userId],
  );
}

module.exports = { createNotification, getNotifications, markRead, countUnread, deleteNotification };
