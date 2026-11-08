const {
  BARANGAY_VALUES,
  CATEGORY_VALUES,
  URGENCY_VALUES,
  STATUS_VALUES,
  UNIT_KINDS,
  ACTIVE_DISPATCH_VALUES,
} = require('./constants');
const { listActiveDispatches, availableUnits } = require('./dispatch');

const ACTIVE_DISPATCH_SQL = ACTIVE_DISPATCH_VALUES.map((value) => `'${value}'`).join(', ');
const PER_PAGE = 15;

function buildBoard(db, query = {}, basePath = '/admin') {
  const status = STATUS_VALUES.includes(query.status) ? query.status : '';
  const category = CATEGORY_VALUES.includes(query.category) ? query.category : '';
  const urgencyQuery = String(query.urgency || '');
  const urgency = URGENCY_VALUES.includes(urgencyQuery)
    ? urgencyQuery
    : urgencyQuery === 'urgent'
      ? 'urgent'
      : '';
  const q = String(query.q || '').trim().slice(0, 100);
  const barangay = BARANGAY_VALUES.includes(query.barangay) ? query.barangay : '';
  const dispatchQuery = String(query.dispatch || '');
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
      d.id IS NULL AND r.status NOT IN ('resolved', 'closed')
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
  const page = Math.min(Math.max(Number.parseInt(query.page, 10) || 1, 1), totalPages);
  const offset = (page - 1) * PER_PAGE;

  const reports = db.prepare(`
    SELECT r.id, r.reference, r.name, r.phone, r.email, r.barangay, r.location,
           r.latitude, r.longitude,
           r.category, r.urgency, r.people_affected, r.subject, r.status,
           r.created_at, r.updated_at,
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
  const dispatchMetrics = db.prepare(`
    SELECT
      COUNT(*) AS completed,
      AVG((julianday(d.assigned_at) - julianday(r.created_at)) * 1440) AS avg_assignment_minutes,
      AVG(
        CASE WHEN d.arrived_at IS NOT NULL
          THEN (julianday(d.arrived_at) - julianday(d.assigned_at)) * 1440
        END
      ) AS avg_arrival_minutes,
      AVG(
        CASE WHEN d.completed_at IS NOT NULL
          THEN (julianday(d.completed_at) - julianday(d.assigned_at)) * 1440
        END
      ) AS avg_completion_minutes
    FROM dispatches d
    JOIN reports r ON r.id = d.report_id
    WHERE d.status = 'completed'
  `).get();

  const pageUrl = (targetPage) => {
    const search = new URLSearchParams();
    if (status) search.set('status', status);
    if (category) search.set('category', category);
    if (urgency) search.set('urgency', urgency);
    if (barangay) search.set('barangay', barangay);
    if (dispatchFilter) search.set('dispatch', dispatchFilter);
    if (q) search.set('q', q);
    if (targetPage > 1) search.set('page', String(targetPage));
    const suffix = search.toString();
    return suffix ? `${basePath}?${suffix}` : basePath;
  };

  return {
    reports,
    stats,
    filters: { status, category, urgency, barangay, dispatch: dispatchFilter, q },
    activeDispatches,
    availableResponders: availableUnits(db),
    unitCapacity,
    dispatchMetrics,
    page,
    totalPages,
    total,
    perPage: PER_PAGE,
    firstShown: total === 0 ? 0 : offset + 1,
    lastShown: Math.min(offset + reports.length, total),
    pageUrl,
    hasFilters: Boolean(status || category || urgency || barangay || dispatchFilter || q),
  };
}

module.exports = { buildBoard, PER_PAGE };
