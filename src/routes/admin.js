const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { removeUpload } = require('../uploads');
const {
  validatePasswordChange,
  validateUnit,
  validateNewUser,
  validateAccountPassword,
} = require('../validation');
const {
  BARANGAYS,
  BARANGAY_VALUES,
  CATEGORIES,
  CATEGORY_VALUES,
  URGENCIES,
  URGENCY_VALUES,
  STATUSES,
  STATUS_VALUES,
  UNIT_KINDS,
  UNIT_STATUSES,
  UNIT_STATUS_VALUES,
  ACTIVE_DISPATCH_VALUES,
  RESPONDER_AGENCIES,
  ACCOUNT_ROLES,
  categoryLabel,
  urgencyLabel,
  statusLabel,
  unitKindLabel,
  unitStatusLabel,
  dispatchStatusLabel,
} = require('../constants');
const { buildAnalytics, buildDispatchMetrics } = require('../analytics');
const {
  PERIODS,
  parsePeriod,
  buildReportSummary,
  buildReportCsv,
} = require('../reports');
const {
  activeDispatchFor,
  listActiveDispatches,
  availableUnits,
} = require('../dispatch');
const { buildReportView } = require('../reportData');
const { handleDispatch, handleDispatchStatus } = require('../reportDispatch');

const ACTIVE_DISPATCH_SQL = ACTIVE_DISPATCH_VALUES.map((value) => `'${value}'`).join(', ');

const router = express.Router();
const PER_PAGE = 15;

function parseId(value) {
  const id = Number.parseInt(value, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function loadReport(id) {
  return db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
}

function unitsWithAssignments() {
  return db.prepare(`
    SELECT u.*, d.id AS dispatch_id, d.status AS dispatch_status,
           d.report_id, r.reference
    FROM response_units u
    LEFT JOIN dispatches d
      ON d.unit_id = u.id AND d.status IN (${ACTIVE_DISPATCH_SQL})
    LEFT JOIN reports r ON r.id = d.report_id
    ORDER BY
      CASE u.status WHEN 'deployed' THEN 0 WHEN 'available' THEN 1 ELSE 2 END,
      u.name ASC
  `).all();
}

function renderUnits(req, res, { status = 200, values = {}, errors = {} } = {}) {
  return res.status(status).render('admin/units', {
    title: 'Response units',
    units: unitsWithAssignments(),
    agencies: RESPONDER_AGENCIES,
    values,
    errors,
  });
}

function renderUsers(req, res, { status = 200, values = {}, errors = {} } = {}) {
  const users = db.prepare(`
    SELECT id, username, role, agency, last_login_at, created_at
    FROM admins
    WHERE role IN ('staff', 'department_head', 'responder')
    ORDER BY
      CASE role WHEN 'staff' THEN 0 WHEN 'department_head' THEN 1 ELSE 2 END,
      agency ASC,
      username COLLATE NOCASE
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

router.get('/', (req, res) => {
  const status = STATUS_VALUES.includes(req.query.status) ? req.query.status : '';
  const category = CATEGORY_VALUES.includes(req.query.category) ? req.query.category : '';
  const urgencyQuery = String(req.query.urgency || '');
  const urgency = URGENCY_VALUES.includes(urgencyQuery)
    ? urgencyQuery
    : urgencyQuery === 'urgent'
      ? 'urgent'
      : '';
  const q = String(req.query.q || '').trim().slice(0, 100);
  const barangay = BARANGAY_VALUES.includes(req.query.barangay) ? req.query.barangay : '';
  const dispatchQuery = String(req.query.dispatch || '');
  const dispatchFilter = ['unassigned', 'active', 'reassign'].includes(dispatchQuery)
    ? dispatchQuery
    : '';

  const clauses = [];
  const params = [];

  if (status) {
    clauses.push('r.status = ?');
    params.push(status);
  }
  if (category) {
    clauses.push('r.category = ?');
    params.push(category);
  }
  if (barangay) {
    clauses.push('r.barangay = ?');
    params.push(barangay);
  }
  if (urgency === 'urgent') {
    clauses.push("r.urgency IN ('high', 'critical')");
  } else if (urgency) {
    clauses.push('r.urgency = ?');
    params.push(urgency);
  }
  if (dispatchFilter === 'unassigned') {
    clauses.push(`r.status NOT IN ('resolved', 'closed') AND NOT EXISTS (
      SELECT 1 FROM dispatches active
      WHERE active.report_id = r.id AND active.status IN (${ACTIVE_DISPATCH_SQL})
    )`);
  } else if (dispatchFilter === 'active') {
    clauses.push(`EXISTS (
      SELECT 1 FROM dispatches active
      WHERE active.report_id = r.id AND active.status IN (${ACTIVE_DISPATCH_SQL})
    )`);
  } else if (dispatchFilter === 'reassign') {
    clauses.push(`
      r.status NOT IN ('resolved', 'closed')
      AND NOT EXISTS (
        SELECT 1 FROM dispatches active
        WHERE active.report_id = r.id AND active.status IN (${ACTIVE_DISPATCH_SQL})
      )
      AND (
        SELECT declined_at FROM dispatches latest
        WHERE latest.report_id = r.id
        ORDER BY latest.id DESC
        LIMIT 1
      ) IS NOT NULL
    `);
  }
  if (q) {
    const like = `%${q}%`;
    clauses.push(`(
      r.reference LIKE ? OR r.subject LIKE ?
      OR COALESCE(r.name, '') LIKE ? OR COALESCE(r.email, '') LIKE ?
      OR COALESCE(r.phone, '') LIKE ? OR COALESCE(r.barangay, '') LIKE ?
      OR COALESCE(r.location, '') LIKE ?
    )`);
    params.push(like, like, like, like, like, like, like);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const fromSql = 'FROM reports r';
  const { count: total } = db.prepare(`SELECT COUNT(*) AS count ${fromSql} ${where}`).get(...params);
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
  const page = Math.min(Math.max(Number.parseInt(req.query.page, 10) || 1, 1), totalPages);
  const offset = (page - 1) * PER_PAGE;

  const reports = db.prepare(`
    SELECT r.id, r.reference, r.name, r.phone, r.email, r.barangay, r.location,
           r.latitude, r.longitude,
           r.category, r.urgency, r.people_affected, r.subject, r.status,
           r.agency_response_status, r.created_at, r.updated_at,
           (
             SELECT d.status FROM dispatches d
             WHERE d.report_id = r.id AND d.status IN (${ACTIVE_DISPATCH_SQL})
             ORDER BY d.id DESC
             LIMIT 1
           ) AS dispatch_status,
           (
             SELECT u.name FROM dispatches d
             JOIN response_units u ON u.id = d.unit_id
             WHERE d.report_id = r.id AND d.status IN (${ACTIVE_DISPATCH_SQL})
             ORDER BY d.id DESC
             LIMIT 1
           ) AS unit_name,
           (
             SELECT COUNT(*) FROM dispatches d
             WHERE d.report_id = r.id AND d.status IN (${ACTIVE_DISPATCH_SQL})
           ) AS active_dispatch_count,
           (
             SELECT declined_at FROM dispatches latest
             WHERE latest.report_id = r.id
             ORDER BY latest.id DESC
             LIMIT 1
           ) AS latest_declined_at,
           (
             SELECT decline_reason FROM dispatches latest
             WHERE latest.report_id = r.id
             ORDER BY latest.id DESC
             LIMIT 1
           ) AS latest_decline_reason
    ${fromSql} ${where}
    ORDER BY
      CASE r.urgency
        WHEN 'critical' THEN 0
        WHEN 'high' THEN 1
        WHEN 'medium' THEN 2
        ELSE 3
      END,
      r.created_at DESC,
      r.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, PER_PAGE, offset);

  const statRows = db.prepare('SELECT status, COUNT(*) AS count FROM reports GROUP BY status').all();
  const stats = {
    total: 0,
    new: 0,
    in_progress: 0,
    resolved: 0,
    closed: 0,
    urgent: 0,
  };
  for (const row of statRows) {
    stats[row.status] = row.count;
    stats.total += row.count;
  }
  stats.urgent = db.prepare(
    "SELECT COUNT(*) AS count FROM reports WHERE urgency IN ('high', 'critical')"
  ).get().count;
  stats.unassigned = db.prepare(`
    SELECT COUNT(*) AS count FROM reports r
    WHERE r.status NOT IN ('resolved', 'closed')
      AND NOT EXISTS (
        SELECT 1 FROM dispatches d
        WHERE d.report_id = r.id AND d.status IN (${ACTIVE_DISPATCH_SQL})
      )
  `).get().count;
  stats.activeDispatches = db.prepare(
    `SELECT COUNT(*) AS count FROM dispatches WHERE status IN (${ACTIVE_DISPATCH_SQL})`
  ).get().count;
  stats.availableUnits = db.prepare(
    "SELECT COUNT(*) AS count FROM response_units WHERE status = 'available'"
  ).get().count;
  stats.totalUnits = db.prepare('SELECT COUNT(*) AS count FROM response_units').get().count;

  const capacityByKind = new Map(
    db.prepare(`
      SELECT kind,
             SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) AS available,
             COUNT(*) AS total
      FROM response_units
      GROUP BY kind
    `).all().map((row) => [row.kind, row])
  );
  const unitCapacity = UNIT_KINDS
    .map((kind) => ({
      ...kind,
      available: capacityByKind.get(kind.value)?.available || 0,
      total: capacityByKind.get(kind.value)?.total || 0,
    }))
    .filter((kind) => kind.total > 0);

  const activeDispatches = listActiveDispatches(db);
  const dispatchMetrics = buildDispatchMetrics(db);
  const analytics = buildAnalytics(db);

  const pageUrl = (targetPage) => {
    const query = new URLSearchParams();
    if (status) query.set('status', status);
    if (category) query.set('category', category);
    if (urgency) query.set('urgency', urgency);
    if (barangay) query.set('barangay', barangay);
    if (dispatchFilter) query.set('dispatch', dispatchFilter);
    if (q) query.set('q', q);
    if (targetPage > 1) query.set('page', String(targetPage));
    const suffix = query.toString();
    return suffix ? `/admin?${suffix}` : '/admin';
  };

  res.render('admin/dashboard', {
    title: 'Assistance requests',
    liveBoard: true,
    liveRefreshSeconds: 15,
    reports,
    stats,
    analytics,
    filters: { status, category, urgency, barangay, dispatch: dispatchFilter, q },
    categories: CATEGORIES,
    urgencies: URGENCIES,
    statuses: STATUSES,
    barangays: BARANGAYS,
    activeDispatches,
    availableResponders: availableUnits(db),
    unitCapacity,
    dispatchMetrics,
    categoryLabel,
    urgencyLabel,
    statusLabel,
    page,
    totalPages,
    total,
    perPage: PER_PAGE,
    firstShown: total === 0 ? 0 : offset + 1,
    lastShown: Math.min(offset + reports.length, total),
    pageUrl,
    hasFilters: Boolean(status || category || urgency || barangay || dispatchFilter || q),
  });
});

router.get('/reports', (req, res) => {
  const days = parsePeriod(req.query.days);
  const summary = buildReportSummary(db, days);

  return res.render('admin/reports', {
    title: 'Reports',
    summary,
    periods: PERIODS,
    periodLabel: PERIODS.find((period) => period.days === days).label,
  });
});

router.get('/reports/export.csv', (req, res) => {
  const days = parsePeriod(req.query.days);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="mdrrmo-requests-${days > 0 ? `${days}-days` : 'all-time'}.csv"`
  );
  return res.send(buildReportCsv(db, days));
});

router.get('/reports/:id', (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return next();

  const view = buildReportView(db, id);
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

router.post('/reports/:id/update', (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return next();

  const report = loadReport(id);
  if (!report) return next();

  const activeDispatch = activeDispatchFor(db, report.id);
  const submittedStatus = String(req.body.status || '');
  if (activeDispatch && submittedStatus !== report.status && submittedStatus !== 'in_progress') {
    flash(req, 'error', 'A response unit is active. Complete or cancel the dispatch before changing the request status.');
    return res.redirect(`/admin/reports/${id}`);
  }

  const status = String(req.body.status || '');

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

  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE reports
      SET status = ?, urgency = ?, admin_response = ?, admin_note = ?, updated_at = ?
      WHERE id = ?
    `).run(status, urgency, adminResponse || null, adminNote || null, now, id);

    if (changes.length > 0) {
      db.prepare(`
        INSERT INTO report_events (report_id, action, detail, actor, created_at)
        VALUES (?, 'updated', ?, ?, ?)
      `).run(id, changes.join('. '), req.session.adminUsername, now);
    }

    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    return next(error);
  }

  flash(req, 'success', changes.length > 0 ? 'Request updated.' : 'No changes were made.');
  return res.redirect(`/admin/reports/${id}`);
});

router.post('/reports/:id/dispatch', handleDispatch);

router.post('/reports/:id/dispatch/:dispatchId/status', handleDispatchStatus);

router.post('/reports/:id/delete', (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return next();

  const report = loadReport(id);
  if (!report) return next();

  const activeDispatch = activeDispatchFor(db, id);
  if (activeDispatch) {
    flash(req, 'error', 'Complete or cancel the active dispatch before deleting this request.');
    return res.redirect(`/admin/reports/${id}`);
  }

  db.prepare('DELETE FROM reports WHERE id = ?').run(id);
  removeUpload(report.photo_path);
  flash(req, 'success', `Request ${report.reference} was deleted.`);
  return res.redirect('/admin');
});

router.get('/units', (req, res) => {
  return renderUnits(req, res);
});

router.post('/units', (req, res) => {
  const { errors, values, isValid } = validateUnit(req.body);

  if (values.status === 'deployed') {
    errors.status = 'A new unit cannot start as deployed.';
  }

  if (isValid && db.prepare('SELECT id FROM response_units WHERE name = ?').get(values.name)) {
    errors.name = 'A unit with that name already exists.';
  }

  if (Object.keys(errors).length > 0) {
    return renderUnits(req, res, { status: 422, values, errors });
  }

  const now = new Date().toISOString();
  db.prepare(`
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

router.post('/units/:id/status', (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return next();

  const unit = db.prepare('SELECT id, name FROM response_units WHERE id = ?').get(id);
  if (!unit) return next();

  const status = String(req.body.status || '');
  if (!UNIT_STATUS_VALUES.includes(status) || status === 'deployed') {
    flash(req, 'error', 'Choose Available or Off duty.');
    return res.redirect('/admin/units');
  }

  const active = db.prepare(
    `SELECT id FROM dispatches WHERE unit_id = ? AND status IN (${ACTIVE_DISPATCH_SQL})`
  ).get(id);

  if (active) {
    flash(req, 'error', `${unit.name} has an active dispatch. Complete or cancel it first.`);
    return res.redirect('/admin/units');
  }

  db.prepare('UPDATE response_units SET status = ?, updated_at = ? WHERE id = ?')
    .run(status, new Date().toISOString(), id);

  flash(req, 'success', `${unit.name} is now ${unitStatusLabel(status).toLowerCase()}.`);
  return res.redirect('/admin/units');
});

router.get('/users', (req, res) => {
  return renderUsers(req, res);
});

router.post('/users', (req, res) => {
  const { errors, values, isValid } = validateNewUser(req.body);

  if (isValid && db.prepare('SELECT id FROM admins WHERE username = ? COLLATE NOCASE').get(values.username)) {
    errors.username = 'That username is already in use.';
  }

  if (Object.keys(errors).length > 0) {
    return renderUsers(req, res, { status: 422, values, errors });
  }

  const hash = bcrypt.hashSync(values.password, 12);
  db.prepare(`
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

router.post('/users/:id/password', (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return next();

  const user = db.prepare(
    "SELECT id, username FROM admins WHERE id = ? AND role IN ('staff', 'department_head', 'responder')"
  ).get(id);
  if (!user) return next();

  const { errors, password, isValid } = validateAccountPassword(req.body);
  if (!isValid) {
    flash(req, 'error', errors.password);
    return res.redirect('/admin/users');
  }

  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?')
    .run(bcrypt.hashSync(password, 12), id);

  flash(req, 'success', `Password reset for ${user.username}.`);
  return res.redirect('/admin/users');
});

router.post('/users/:id/delete', (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return next();

  const user = db.prepare(
    "SELECT id, username FROM admins WHERE id = ? AND role IN ('staff', 'department_head', 'responder')"
  ).get(id);
  if (!user) return next();

  db.prepare('DELETE FROM admins WHERE id = ?').run(id);
  flash(req, 'success', `Account "${user.username}" removed.`);
  return res.redirect('/admin/users');
});

router.get('/settings', (req, res, next) => {
  const admin = db.prepare(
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

router.post('/settings/password', (req, res, next) => {
  const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(req.session.adminId);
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
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(hash, admin.id);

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
