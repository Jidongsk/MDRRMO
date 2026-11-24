const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');

const config = require('./config');
const { db, adminSeeded, staffSeeded, departmentHeadSeeded, respondersSeeded } = require('./db');
const SQLiteStore = require('./store');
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
      imgSrc: ["'self'", 'data:'],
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

// Uploaded photos can live outside public/ on hosts with a persistent disk.
app.use('/uploads', express.static(path.dirname(config.uploadsDir), { maxAge: '1d', etag: true }));

app.use(express.urlencoded({ extended: false, limit: '200kb' }));

const sessionStore = new SQLiteStore(db, { ttlMs: config.sessionMaxAgeMs });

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
app.locals.formatDate = formatDate;
app.locals.truncate = truncate;
app.locals.hasCoordinates = hasCoordinates;
app.locals.formatCoordinates = formatCoordinates;
app.locals.mapUrl = mapUrl;
app.locals.directionsUrl = directionsUrl;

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

const server = app.listen(config.port, () => {
  console.log('');
  console.log('  MDRRMO Assistance is running');
  console.log(`  Local: http://localhost:${config.port}`);
  console.log(`  Database: ${config.databasePath}`);
  if (adminSeeded) {
    console.log('');
    console.log('  First run: a super admin account was created.');
    console.log(`  Username: ${config.adminUsername}`);
    console.log(`  Password: ${config.adminPassword}`);
    console.log('  Change this password in Super Admin > Settings after logging in.');
  }
  if (staffSeeded) {
    console.log('');
    console.log('  First run: an MDRRMO personnel account was created.');
    console.log(`  Username: ${config.staffUsername}`);
    console.log(`  Password: ${config.staffPassword}`);
    console.log('  MDRRMO personnel sign in at /admin/login and land on the personnel board.');
  }
  if (departmentHeadSeeded) {
    console.log('');
    console.log('  First run: a department-head account was created.');
    console.log(`  Username: ${config.departmentHeadUsername}`);
    console.log(`  Password: ${config.departmentHeadPassword}`);
    console.log('  Department heads sign in at /admin/login and land on read-only analytics.');
  }
  if (respondersSeeded.length > 0) {
    console.log('');
    console.log('  First run: agency responder accounts were created.');
    for (const account of respondersSeeded) {
      console.log(`  ${account.agency.toUpperCase()} username: ${account.username}`);
      console.log(`  ${account.agency.toUpperCase()} password: ${account.password}`);
    }
    console.log('  Agency responders sign in at /admin/login and land on their incident inbox.');
  }
  if (!config.isProduction && config.sessionSecret === 'dev-only-insecure-secret-change-me') {
    console.log('');
    console.log('  Note: using the development session secret. Set SESSION_SECRET in .env.');
  }
  console.log('');
});

function shutdown() {
  server.close(() => {
    sessionStore.close();
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      db.close();
    } catch (error) {
      console.error('Failed to close database cleanly:', error.message);
    }
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
