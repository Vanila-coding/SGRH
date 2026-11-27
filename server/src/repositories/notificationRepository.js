const pool = require('../config/db');

async function create({ senderId, recipientId, title, message, type, lien }, db = pool) {
  const result = await db.query(
    `INSERT INTO notifications (sender_id, recipient_id, title, message, type, lien)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [senderId, recipientId, title, message, type || 'info', lien || null]
  );
  return result.rows[0];
}

async function findByRecipient(recipientId) {
  const result = await pool.query(
    `SELECT * FROM notifications WHERE recipient_id = $1 ORDER BY created_at DESC`,
    [recipientId]
  );
  return result.rows;
}

async function markAsRead(id, recipientId) {
  const result = await pool.query(
    `UPDATE notifications SET is_read = true WHERE id = $1 AND recipient_id = $2 RETURNING *`,
    [id, recipientId]
  );
  return result.rows[0];
}

async function markAllAsRead(recipientId) {
  const result = await pool.query(
    `UPDATE notifications SET is_read = true WHERE recipient_id = $1 AND is_read = false RETURNING id`,
    [recipientId]
  );
  return result.rows.length;
}

async function deleteAllForRecipient(recipientId) {
  const result = await pool.query(`DELETE FROM notifications WHERE recipient_id = $1 RETURNING id`, [recipientId]);
  return result.rows.length;
}

module.exports = { create, findByRecipient, markAsRead, markAllAsRead, deleteAllForRecipient };