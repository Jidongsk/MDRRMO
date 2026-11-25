const bcrypt = require('bcryptjs');
const { db, withTransaction } = require('../db');
const { createRouter } = require('../router');
const { removeUpload } = require('../uploads');
const {
  validatePasswordChange,
  validateUnit,
  validateNewUser,
  validateAccountPassword,
} = require('../validation');
const {
  BARANGAYS,
  CATEGORIES,
  URGENCIES,
  STATUSES,
  STATUS_VALUES,
  URGENCY_VALUES,
  UNIT_STATUS_VALUES,
  RESPONDER_AGENCIES,
  ACCOUNT_ROLES,
  categoryLabel,
  urgencyLabel,
  statusLabel,
  unitStatusLabel,
  unitKindLabel,
  dispatchStatusLabel,
} = require('../constants');
const { buildAnalytics, buildDispatchMetrics } = require('../analytics');
const {
  PERIODS,
  parsePeriod,
  buildReportSummary,
  buildReportCsv,
} = require('../reports');
const { buildBoard } = require('../board');
const { buildReportView, parseId, loadReport } = require('../reportData');
const { handleDispatch, handleDispatchStatus } = require('../reportDispatch');

const router = createRouter();

async function unitsWithAssignments() {
  return db.prepare(`
    SELECT u.*, d.id AS dispatch_id, d.status AS dispatch_status,
           d.report_id, r.reference
    FROM response_units u
    LEFT JOIN dispatches d
      ON d.unit_id = u.id AND d.status IN ('assigned', 'en_route', 'on_scene')
    LEFT JOIN reports r ON r.id = d.report_id
    ORDER BY
      CASE u.status WHEN 'deployed' THEN 0 WHEN 'available' THEN 1 ELSE 2 END,
      u.name ASC
  `).all();
}

async function renderUnits(req, res, { status = 200, values = {}, errors = {} } = {}) {
  return res.status(status).render('admin/units', {
    title: 'Response units',
    units: await unitsWithAssignments(),
    agencies: RESPONDER_AGENCIES,
    values,
    errors,
  });
}

async function renderUsers(req, res, { status = 200, values = {}, errors = {} } = {}) {
  const users = await db.prepare(`
    SELECT id, username, role, agency, last_login_at, created_at
    FROM admins
    WHERE role IN ('staff', 'department_head', 'responder')
    ORDER BY
      CASE role WHEN 'staff' THEN 0 WHEN 'department_head' THEN 1 ELSE 2 END,
      agency ASC,
      lower(username)
  `).all();

  return res.status(status).render('admin/users', {
    title: 'User accounts',
    users,
    roles: ACCOUNT_ROLES,
    agencies: RESPONDER_AGENCIES,
    values,
    errors,
  });
}

function flash(req, type, message) {
  req.session.flash = { type, message };
}

router.get('/', async (req, res) => {
  const board = await buildBoard(db, req.query, '/admin');
  const analytics = await buildAnalytics(db);

  return res.render('admin/dashboard', {
    title: 'Assistance requests',
    liveBoard: true,
    liveRefreshSeconds: 15,
    ...board,
    analytics,
    categories: CATEGORIES,
    urgencies: URGENCIES,
    statuses: STATUSES,
    barangays: BARANGAYS,
    categoryLabel,
    urgencyLabel,
    statusLabel,
  });
});

router.get('/reports', async (req, res) => {
  const days = parsePeriod(req.query.days);
  const summary = await buildReportSummary(db, days);

  return res.render('admin/reports', {
    title: 'Reports',
    summary,
    periods: PERIODS,
    periodLabel: PERIODS.find((period) => period.days === days).label,
  });
});

router.get('/reports/export.csv', async (req, res) => {
  const days = parsePeriod(req.query.days);
  const csv = await buildReportCsv(db, days);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="mdrrmo-requests-${days > 0 ? `${days}-days` : 'all-time'}.csv"`
  );
  return res.send(csv);
});

router.get('/reports/:id', async (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return next();

  const view = await buildReportView(db, id);
  if (!view) return next();

  return res.render('admin/report', {
    title: `Request ${view.report.reference}`,
    ...view,
    basePath: '/admin',
    urgencies: URGENCIES,
    statuses: STATUSES,
    categoryLabel,
    urgencyLabel,
    statusLabel,
    unitKindLabel,
    unitStatusLabel,
    dispatchStatusLabel,
  });
});

router.post('/reports/:id/update', async (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return next();

  const report = await loadReport(db, id);
  if (!report) return next();

  const submittedStatus = String(req.body.status || '');
  if (submittedStatus !== report.status && submittedStatus !== 'in_progress') {
    const activeDispatch = await db.prepare(`
      SELECT id FROM dispatches
      WHERE report_id = ? AND status IN ('assigned', 'en_route', 'on_scene')
      LIMIT 1
    `).get(id);
    if (activeDispatch) {
      flash(req, 'error', 'A response unit is active. Complete or cancel the dispatch before changing the request status.');
      return res.redirect(`/admin/reports/${id}`);
    }
  }

  const status = submittedStatus;

  const urgency = String(req.body.urgency || '');
  const adminResponse = String(req.body.admin_response || '').trim();
  const adminNote = String(req.body.admin_note || '').trim();

  if (!STATUS_VALUES.includes(status)) {
    flash(req, 'error', 'Choose a valid status.');
    return res.redirect(`/admin/reports/${id}`);
  }
  if (!URGENCY_VALUES.includes(urgency)) {
    flash(req, 'error', 'Choose a valid urgency level.');
    return res.redirect(`/admin/reports/${id}`);
  }
  if (adminResponse.length > 5000) {
    flash(req, 'error', 'Public update must be 5,000 characters or fewer.');
    return res.redirect(`/admin/reports/${id}`);
  }
  if (adminNote.length > 5000) {
    flash(req, 'error', 'Internal note must be 5,000 characters or fewer.');
    return res.redirect(`/admin/reports/${id}`);
  }

  const changes = [];
  if (status !== report.status) {
    changes.push(`Status changed from ${statusLabel(report.status)} to ${statusLabel(status)}`);
  }
  if (urgency !== report.urgency) {
    changes.push(`Urgency changed from ${urgencyLabel(report.urgency)} to ${urgencyLabel(urgency)}`);
  }
  if (adminResponse !== (report.admin_response || '')) {
    changes.push('Public update posted');
  }
  if (adminNote !== (report.admin_note || '')) {
    changes.push('Internal note updated');
  }

  const now = new Date().toISOString();

  try {
    await withTransaction(async (tx) => {
      await tx.prepare(`
        UPDATE reports
        SET status = ?, urgency = ?, admin_response = ?, admin_note = ?, updated_at = ?
        WHERE id = ?
      `).run(status, urgency, adminResponse || null, adminNote || null, now, id);

      if (changes.length > 0) {
        await tx.prepare(`
          INSERT INTO report_events (report_id, action, detail, actor, created_at)
          VALUES (?, 'updated', ?, ?, ?)
        `).run(id, changes.join('. '), req.session.adminUsername, now);
      }
    });
  } catch (error) {
    return next(error);
  }

  flash(req, 'success', changes.length > 0 ? 'Request updated.' : 'No changes were made.');
  return res.redirect(`/admin/reports/${id}`);
});

router.post('/reports/:id/dispatch', handleDispatch);

router.post('/reports/:id/dispatch/:dispatchId/status', handleDispatchStatus);

router.post('/reports/:id/delete', async (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return next();

  const report = await loadReport(db, id);
  if (!report) return next();

  const activeDispatch = await db.prepare(
    `SELECT id FROM dispatches WHERE report_id = ? AND status IN ('assigned', 'en_route', 'on_scene')`
  ).get(id);
  if (activeDispatch) {
    flash(req, 'error', 'Complete or cancel the active dispatch before deleting this request.');
    return res.redirect(`/admin/reports/${id}`);
  }

  await db.prepare('DELETE FROM reports WHERE id = ?').run(id);
  await removeUpload(report.photo_path);
  flash(req, 'success', `Request ${report.reference} was deleted.`);
  return res.redirect('/admin');
});

router.get('/units', (req, res) => renderUnits(req, res));

router.post('/units', async (req, res) => {
  const { errors, values, isValid } = validateUnit(req.body);

  if (values.status === 'deployed') {
    errors.status = 'A new unit cannot start as deployed.';
  }

  if (isValid && await db.prepare('SELECT id FROM response_units WHERE name = ?').get(values.name)) {
    errors.name = 'A unit with that name already exists.';
  }

  if (Object.keys(errors).length > 0) {
    return renderUnits(req, res, { status: 422, values, errors });
  }

  const now = new Date().toISOString();
  await db.prepare(`
    INSERT INTO response_units (name, kind, agency, contact, notes, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    values.name,
    values.kind,
    values.agency || null,
    values.contact || null,
    values.notes || null,
    values.status,
    now,
    now
  );

  flash(req, 'success', `Response unit "${values.name}" added.`);
  return res.redirect('/admin/units');
});

router.post('/units/:id/status', async (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return next();

  const unit = await db.prepare('SELECT id, name FROM response_units WHERE id = ?').get(id);
  if (!unit) return next();

  const status = String(req.body.status || '');
  if (!UNIT_STATUS_VALUES.includes(status) || status === 'deployed') {
    flash(req, 'error', 'Choose Available or Off duty.');
    return res.redirect('/admin/units');
  }

  const active = await db.prepare(
    `SELECT id FROM dispatches WHERE unit_id = ? AND status IN ('assigned', 'en_route', 'on_scene')`
  ).get(id);

  if (active) {
    flash(req, 'error', `${unit.name} has an active dispatch. Complete or cancel it first.`);
    return res.redirect('/admin/units');
  }

  await db.prepare('UPDATE response_units SET status = ?, updated_at = ? WHERE id = ?')
    .run(status, new Date().toISOString(), id);

  flash(req, 'success', `${unit.name} is now ${unitStatusLabel(status).toLowerCase()}.`);
  return res.redirect('/admin/units');
});

router.get('/users', (req, res) => renderUsers(req, res));

router.post('/users', async (req, res) => {
  const { errors, values, isValid } = validateNewUser(req.body);

  if (isValid && await db.prepare('SELECT id FROM admins WHERE lower(username) = lower(?)').get(values.username)) {
    errors.username = 'That username is already in use.';
  }

  if (Object.keys(errors).length > 0) {
    return renderUsers(req, res, { status: 422, values, errors });
  }

  const hash = bcrypt.hashSync(values.password, 12);
  await db.prepare(`
    INSERT INTO admins (username, password_hash, role, agency, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    values.username,
    hash,
    values.role,
    values.agency || null,
    new Date().toISOString()
  );

  flash(req, 'success', `Account "${values.username}" created.`);
  return res.redirect('/admin/users');
});

router.post('/users/:id/password', async (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return next();

  const user = await db.prepare(
    "SELECT id, username FROM admins WHERE id = ? AND role IN ('staff', 'department_head', 'responder')"
  ).get(id);
  if (!user) return next();

  const { errors, password, isValid } = validateAccountPassword(req.body);
  if (!isValid) {
    flash(req, 'error', errors.password);
    return res.redirect('/admin/users');
  }

  await db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?')
    .run(bcrypt.hashSync(password, 12), id);

  flash(req, 'success', `Password reset for ${user.username}.`);
  return res.redirect('/admin/users');
});

router.post('/users/:id/delete', async (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return next();

  const user = await db.prepare(
    "SELECT id, username FROM admins WHERE id = ? AND role IN ('staff', 'department_head', 'responder')"
  ).get(id);
  if (!user) return next();

  await db.prepare('DELETE FROM admins WHERE id = ?').run(id);
  flash(req, 'success', `Account "${user.username}" removed.`);
  return res.redirect('/admin/users');
});

router.get('/settings', async (req, res, next) => {
  const admin = await db.prepare(
    'SELECT id, username, last_login_at, created_at FROM admins WHERE id = ?'
  ).get(req.session.adminId);

  if (!admin) {
    return req.session.destroy(() => res.redirect('/admin/login'));
  }

  return res.render('admin/settings', {
    title: 'Account settings',
    admin,
    errors: {},
  });
});

router.post('/settings/password', async (req, res, next) => {
  const admin = await db.prepare('SELECT * FROM admins WHERE id = ?').get(req.session.adminId);
  if (!admin) return res.redirect('/admin/login');

  const { errors, currentPassword, newPassword, isValid } = validatePasswordChange(req.body);
  const errorsCopy = { ...errors };

  if (!errorsCopy.currentPassword && !bcrypt.compareSync(currentPassword, admin.password_hash)) {
    errorsCopy.currentPassword = 'Current password is incorrect.';
  }

  if (Object.keys(errorsCopy).length > 0) {
    return res.status(422).render('admin/settings', {
      title: 'Account settings',
      admin,
      errors: errorsCopy,
    });
  }

  const hash = bcrypt.hashSync(newPassword, 12);
  await db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(hash, admin.id);

  req.session.regenerate((error) => {
    if (error) return next(error);
    req.session.adminId = admin.id;
    req.session.adminUsername = admin.username;
    req.session.flash = { type: 'success', message: 'Password updated. You are still signed in.' };
    return req.session.save((saveError) => {
      if (saveError) return next(saveError);
      return res.redirect('/admin/settings');
    });
  });
});

module.exports = router;
