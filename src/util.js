const crypto = require('crypto');

function generateReference(db) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const reference = `MDR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const existing = db.prepare('SELECT 1 AS found FROM reports WHERE reference = ?').get(reference);
    if (!existing) return reference;
  }
  return `MDR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

function formatDate(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function truncate(value, length) {
  if (!value) return '';
  if (value.length <= length) return value;
  return `${value.slice(0, length - 1).trimEnd()}…`;
}

function clientIp(req) {
  return (req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '') || null;
}

module.exports = { generateReference, formatDate, truncate, clientIp };
