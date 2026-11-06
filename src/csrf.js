const crypto = require('crypto');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function csrfTokenMatches(req) {
  const submitted = req.body && req.body._csrf;
  return Boolean(submitted) && safeEqual(submitted, req.session.csrfToken);
}

function rejectCsrf(res) {
  return res.status(403).render('error', {
    title: 'Forbidden',
    status: 403,
    message: 'Invalid or expired security token. Go back, reload the page, and try again.',
  });
}

function csrfProtection(req, res, next) {
  if (!req.session) {
    return res.status(500).render('error', {
      title: 'Session unavailable',
      status: 500,
      message: 'Your session could not be started. Please try again.',
    });
  }

  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }

  res.locals.csrfToken = req.session.csrfToken;

  if (SAFE_METHODS.has(req.method)) return next();

  // Only the public report form streams multipart data before its CSRF field
  // can be parsed. That route validates the token after multer runs. Every
  // other multipart POST stays protected here.
  const isReportUpload = req.method === 'POST'
    && req.path.replace(/\/+$/, '') === '/reports'
    && req.is('multipart/form-data');
  if (isReportUpload) return next();

  if (!csrfTokenMatches(req)) return rejectCsrf(res);

  return next();
}

module.exports = { csrfProtection, csrfTokenMatches, rejectCsrf };
