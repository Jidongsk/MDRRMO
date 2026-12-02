const crypto = require('crypto');

async function generateReference(db) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const reference = `MDR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const existing = await db.prepare('SELECT 1 AS found FROM reports WHERE reference = ?').get(reference);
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
    timeZone: 'Asia/Manila',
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

function hasCoordinates(latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  return Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function formatCoordinates(latitude, longitude) {
  if (!hasCoordinates(latitude, longitude)) return '';
  return `${Number(latitude).toFixed(5)}, ${Number(longitude).toFixed(5)}`;
}

function mapUrl(latitude, longitude) {
  if (!hasCoordinates(latitude, longitude)) return null;
  const lat = Number(latitude).toFixed(6);
  const lng = Number(longitude).toFixed(6);
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
}

function directionsUrl(latitude, longitude) {
  if (!hasCoordinates(latitude, longitude)) return null;
  const lat = Number(latitude).toFixed(6);
  const lng = Number(longitude).toFixed(6);
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

module.exports = {
  generateReference,
  formatDate,
  truncate,
  clientIp,
  hasCoordinates,
  formatCoordinates,
  mapUrl,
  directionsUrl,
};
