const {
  ACTIVE_DISPATCH_VALUES,
  STATUS_VALUES,
  categoriesForAgency,
  responderAgencyShortLabel,
} = require('./constants');
const { latestDispatchFor, withTransaction } = require('./dispatch');

const ACTIVE_DISPATCH_SQL = ACTIVE_DISPATCH_VALUES.map((value) => `'${value}'`).join(', ');
const PER_PAGE = 15;

function categoryPlaceholders(categories) {
  return categories.map(() => '?').join(', ');
}

async function countResponderUnread(db, { agency, seenAt }) {
  const categories = categoriesForAgency(agency);
  if (categories.length === 0) return 0;

  return (await db.prepare(`
    SELECT COUNT(*) AS count
    FROM reports
    WHERE category IN (${categoryPlaceholders(categories)})
      AND status IN ('new', 'in_progress')
      AND created_at > ?
  `).get(...categories, seenAt || '')).count;
}

async function buildResponderInbox(db, { agency, seenAt, query = {} }) {
  const categories = categoriesForAgency(agency);
  const empty = {
    reports: [],
    stats: { total: 0, open: 0, urgent: 0, unread: 0, activeDispatches: 0 },
    filters: { status: 'open' },
    page: 1,
    totalPages: 1,
    total: 0,
    firstShown: 0,
    lastShown: 0,
    pageUrl: () => '/responder',
    hasFilters: false,
  };
  if (categories.length === 0) return empty;

  const requestedStatus = String(query.status || '');
  const status = STATUS_VALUES.includes(requestedStatus) ? requestedStatus : '';
  const showAll = requestedStatus === 'all';
  const clauses = [`r.category IN (${categoryPlaceholders(categories)})`];
  const params = [...categories];

  if (status) {
    clauses.push('r.status = ?');
    params.push(status);
  } else if (!showAll) {
    clauses.push("r.status IN ('new', 'in_progress')");
  }

  const where = `WHERE ${clauses.join(' AND ')}`;
  const total = (await db.prepare(`SELECT COUNT(*) AS count FROM reports r ${where}`).get(...params)).count;
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
  const page = Math.min(Math.max(Number.parseInt(query.page, 10) || 1, 1), totalPages);
  const offset = (page - 1) * PER_PAGE;

  const reports = (await db.prepare(`
    SELECT r.id, r.reference, r.name, r.phone, r.barangay, r.location,
           r.latitude, r.longitude, r.category, r.urgency, r.people_affected,
           r.subject, r.status, r.agency_response_status, r.created_at, r.updated_at,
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
           ) AS active_dispatch_count
    FROM reports r
    ${where}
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
  `).all(...params, PER_PAGE, offset)).map((report) => ({
    ...report,
    isNew: report.created_at > (seenAt || ''),
  }));

  const statusFilter = status || (showAll ? 'all' : 'open');
  const openStats = await db.prepare(`
    SELECT
      COUNT(*) AS open,
      SUM(CASE WHEN urgency IN ('high', 'critical') THEN 1 ELSE 0 END) AS urgent
    FROM reports
    WHERE category IN (${categoryPlaceholders(categories)})
      AND status IN ('new', 'in_progress')
  `).get(...categories);
  const activeDispatches = (await db.prepare(`
    SELECT COUNT(*) AS count
    FROM dispatches d
    JOIN reports r ON r.id = d.report_id
    WHERE r.category IN (${categoryPlaceholders(categories)})
      AND d.status IN (${ACTIVE_DISPATCH_SQL})
  `).get(...categories)).count;

  const pageUrl = (targetPage) => {
    const search = new URLSearchParams();
    if (statusFilter !== 'open') search.set('status', statusFilter);
    if (targetPage > 1) search.set('page', String(targetPage));
    const suffix = search.toString();
    return suffix ? `/responder?${suffix}` : '/responder';
  };

  return {
    reports,
    stats: {
      total: (await db.prepare(
        `SELECT COUNT(*) AS count FROM reports WHERE category IN (${categoryPlaceholders(categories)})`
      ).get(...categories)).count,
      open: openStats.open,
      urgent: openStats.urgent || 0,
      unread: await countResponderUnread(db, { agency, seenAt }),
      activeDispatches,
    },
    filters: { status: statusFilter },
    page,
    totalPages,
    total,
    firstShown: total === 0 ? 0 : offset + 1,
    lastShown: Math.min(offset + reports.length, total),
    pageUrl,
    hasFilters: statusFilter !== 'open',
  };
}

async function loadResponderReport(db, { agency, id }) {
  const categories = categoriesForAgency(agency);
  if (categories.length === 0) return null;

  const report = await db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
  if (!report || !categories.includes(report.category)) return null;

  return {
    report,
    latestDispatch: await latestDispatchFor(db, report.id),
  };
}

function saveAgencyResponse(db, { reportId, agency, action, reason, username }) {
  if (!['accepted', 'declined'].includes(action)) {
    throw new Error('Choose whether to accept or decline the incident.');
  }

  const categories = categoriesForAgency(agency);
  if (categories.length === 0) throw new Error('Incident not found.');

  return withTransaction(async (tx) => {
    const report = await tx.prepare(
      'SELECT id, category, status, agency_response_status FROM reports WHERE id = ?'
    ).get(reportId);

    if (!report || !categories.includes(report.category)) {
      throw new Error('Incident not found.');
    }
    if (report.status === 'resolved' || report.status === 'closed') {
      throw new Error('This incident is already closed.');
    }
    if (report.agency_response_status) {
      throw new Error('Your agency has already responded to this incident.');
    }

    const now = new Date().toISOString();
    const declineReason = action === 'declined' ? String(reason || '').trim().slice(0, 500) || null : null;
    const result = await tx.prepare(`
      UPDATE reports
      SET agency_response_status = ?, agency_responded_by = ?, agency_responded_at = ?,
          agency_decline_reason = ?, updated_at = ?
      WHERE id = ? AND agency_response_status IS NULL
    `).run(action, username, now, declineReason, now, report.id);

    if (result.changes === 0) {
      throw new Error('Your agency has already responded to this incident.');
    }

    const agencyLabel = responderAgencyShortLabel(agency);
    const detail = action === 'accepted'
      ? `${agencyLabel} accepted the incident.`
      : `${agencyLabel} declined the incident.${declineReason ? ` Reason: ${declineReason}` : ''}`;

    await tx.prepare(`
      INSERT INTO report_events (report_id, action, detail, actor, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      report.id,
      action === 'accepted' ? 'agency_accepted' : 'agency_declined',
      detail,
      username,
      now
    );

    return action;
  });
}

async function markResponderSeen(db, adminId) {
  await db.prepare('UPDATE admins SET responder_seen_at = ? WHERE id = ?')
    .run(new Date().toISOString(), adminId);
}

module.exports = {
  countResponderUnread,
  buildResponderInbox,
  loadResponderReport,
  saveAgencyResponse,
  markResponderSeen,
};
