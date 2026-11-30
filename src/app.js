const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');

const config = require('./config');
const { db, initDb } = require('./db');
const PostgresStore = require('./store');
const { csrfProtection } = require('./csrf');
const {
  requireAdmin,
  requireStaff,
  requireDepartmentHead,
  requireResponder,
} = require('./middleware/auth');
const {
  formatDate,
  truncate,
  hasCoordinates,
  formatCoordinates,
  mapUrl,
  directionsUrl,
} = require('./util');
const {
  CATEGORIES,
  URGENCIES,
  STATUSES,
  UNIT_KINDS,
  UNIT_STATUSES,
  DISPATCH_STATUSES,
  DISPATCH_OUTCOMES,
  RESPONDER_AGENCIES,
  ACCOUNT_ROLES,
  categoryLabel,
  urgencyLabel,
  statusLabel,
  unitKindLabel,
  unitStatusLabel,
  dispatchStatusLabel,
  outcomeLabel,
  accountRoleLabel,
  agencyResponseLabel,
  agencyForCategory,
  responderAgencyLabel,
  responderAgencyShortLabel,
} = require('./constants');

const publicRoutes = require('./routes/public');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const staffRoutes = require('./routes/staff');
const departmentRoutes = require('./routes/department');
const responderRoutes = require('./routes/responder');

const app = express();

app.disable('x-powered-by');
if (config.isProduction) app.set('trust proxy', 1);

app.set('view engine', 'ejs');
app.set('views', path.join(config.root, 'views'));

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      // Report photos live in Supabase Storage.
      imgSrc: ["'self'", 'data:', config.supabaseUrl],
      fontSrc: ["'self'"],
      connectSrc: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: null,
    },
  },
}));

app.use(express.static(path.join(config.root, 'public'), { maxAge: '1d', etag: true }));

app.use(express.urlencoded({ extended: false, limit: '200kb' }));

const sessionStore = new PostgresStore(db, { ttlMs: config.sessionMaxAgeMs });

app.use(session({
  name: 'rd.sid',
  store: sessionStore,
  secret: config.sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction,
    maxAge: config.sessionMaxAgeMs,
  },
}));

app.use((req, res, next) => {
  res.locals.adminUser = req.session.adminId
    ? {
      id: req.session.adminId,
      username: req.session.adminUsername,
      role: req.session.adminRole,
    }
    : null;
  res.locals.path = req.path;
  res.locals.flash = req.session.flash || null;
  if (req.session.flash) delete req.session.flash;
  res.locals.currentYear = new Date().getFullYear();
  res.locals.origin = `${req.protocol}://${req.get('host')}`;
  next();
});

app.use(csrfProtection);

app.use((req, res, next) => {
  if (
    req.path.startsWith('/admin')
    || req.path.startsWith('/staff')
    || req.path.startsWith('/department')
    || req.path.startsWith('/responder')
  ) {
    res.set('Cache-Control', 'no-store');
  }
  next();
});

app.locals.CATEGORIES = CATEGORIES;
app.locals.URGENCIES = URGENCIES;
app.locals.STATUSES = STATUSES;
app.locals.UNIT_KINDS = UNIT_KINDS;
app.locals.UNIT_STATUSES = UNIT_STATUSES;
app.locals.DISPATCH_STATUSES = DISPATCH_STATUSES;
app.locals.DISPATCH_OUTCOMES = DISPATCH_OUTCOMES;
app.locals.RESPONDER_AGENCIES = RESPONDER_AGENCIES;
app.locals.ACCOUNT_ROLES = ACCOUNT_ROLES;
app.locals.categoryLabel = categoryLabel;
app.locals.urgencyLabel = urgencyLabel;
app.locals.statusLabel = statusLabel;
app.locals.unitKindLabel = unitKindLabel;
app.locals.unitStatusLabel = unitStatusLabel;
app.locals.dispatchStatusLabel = dispatchStatusLabel;
app.locals.outcomeLabel = outcomeLabel;
app.locals.accountRoleLabel = accountRoleLabel;
app.locals.agencyResponseLabel = agencyResponseLabel;
app.locals.agencyForCategory = agencyForCategory;
app.locals.responderAgencyLabel = responderAgencyLabel;
app.locals.responderAgencyShortLabel = responderAgencyShortLabel;
// Stable per deployment on Vercel, fresh per local restart, so CSS/JS cache-busts on every deploy.
const assetVersion = process.env.VERCEL_GIT_COMMIT_SHA || Date.now().toString(36);
app.locals.assetVersion = assetVersion.slice(0, 8);
app.locals.formatDate = formatDate;
app.locals.truncate = truncate;
app.locals.hasCoordinates = hasCoordinates;
app.locals.formatCoordinates = formatCoordinates;
app.locals.mapUrl = mapUrl;
app.locals.directionsUrl = directionsUrl;

// On Vercel there is no boot phase, so the schema is prepared on the first
// request instead. initDb() caches its result, so this runs once per instance.
app.use((req, res, next) => {
  initDb().then(() => next(), next);
});

app.use('/', publicRoutes);
app.use('/admin', authRoutes);
app.use('/admin', requireAdmin, adminRoutes);
app.use('/staff', requireStaff, staffRoutes);
app.use('/department', requireDepartmentHead, departmentRoutes);
app.use('/responder', requireResponder, responderRoutes);

app.use((req, res) => {
  res.status(404).render('error', {
    title: 'Page not found',
    status: 404,
    message: 'The page you are looking for does not exist or has moved.',
  });
});

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);

  return res.status(500).render('error', {
    title: 'Something went wrong',
    status: 500,
    message: config.isProduction
      ? 'An unexpected error occurred. Please try again later.'
      : error.message,
  });
});

module.exports = app;
