const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { db } = require('../db');
const { createRouter } = require('../router');
const { isSafeRedirect, homeForRole } = require('../middleware/auth');

const router = createRouter();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (req, res) => {
    res.status(429).render('login', {
      title: 'Responder login',
      username: '',
      error: 'Too many failed attempts. Please wait 15 minutes and try again.',
    });
  },
});

const DUMMY_HASH = '$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW';

router.get('/login', (req, res) => {
  if (req.session && req.session.adminId && req.session.adminRole) {
    return res.redirect(homeForRole(req.session.adminRole));
  }
  return res.render('login', {
    title: 'Responder login',
    username: '',
    error: null,
  });
});

router.post('/login', loginLimiter, async (req, res, next) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  const admin = await db.prepare('SELECT * FROM admins WHERE lower(username) = lower(?)').get(username);
  const passwordMatches = bcrypt.compareSync(password, admin ? admin.password_hash : DUMMY_HASH);

  if (!admin || !passwordMatches) {
    return res.status(401).render('login', {
      title: 'Responder login',
      username,
      error: 'Incorrect username or password.',
    });
  }

  const homePath = homeForRole(admin.role);
  const returnTo = isSafeRedirect(req.session.returnTo) && req.session.returnTo.startsWith(homePath)
    ? req.session.returnTo
    : homePath;

  await db.prepare('UPDATE admins SET last_login_at = ? WHERE id = ?')
    .run(new Date().toISOString(), admin.id);

  return req.session.regenerate((regenerateError) => {
    if (regenerateError) return next(regenerateError);

    req.session.adminId = admin.id;
    req.session.adminUsername = admin.username;
    req.session.adminRole = admin.role;
    req.session.flash = { type: 'success', message: `Welcome back, ${admin.username}.` };

    return req.session.save((saveError) => {
      if (saveError) return next(saveError);
      return res.redirect(returnTo);
    });
  });
});

router.post('/logout', (req, res, next) => {
  if (!req.session) return res.redirect('/');

  return req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('rd.sid');
    return res.redirect('/');
  });
});

module.exports = router;
