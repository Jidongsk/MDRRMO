const {
  CATEGORIES,
  STATUSES,
  URGENCIES,
  categoryLabel,
  urgencyLabel,
  statusLabel,
} = require('./constants');
const { minutesBetween } = require('./analytics');

const PERIODS = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 0, label: 'All time' },
];

const DEFAULT_PERIOD = 30;

function parsePeriod(value) {
  const days = Number.parseInt(value, 10);
  return PERIODS.some((period) => period.days === days) ? days : DEFAULT_PERIOD;
}

function periodSince(days, now) {
  return days > 0 ? new Date(now - days * 86400000).toISOString() : null;
}

function shareOf(count, total) {
  return total > 0 ? count / total : 0;
}

async function buildReportSummary(db, days = DEFAULT_PERIOD, now = Date.now()) {
  const since = periodSince(days, now);
  const reportWhere = since ? 'created_at >= ?' : '1 = 1';
  const reportArgs = since ? [since] : [];

  const total = (await db.prepare(`SELECT COUNT(*) AS count FROM reports WHERE ${reportWhere}`)
    .get(...reportArgs)).count;

  const statusCounts = new Map(
    (await db.prepare(`SELECT status, COUNT(*) AS count FROM reports WHERE ${reportWhere} GROUP BY status`)
      .all(...reportArgs))
      .map((row) => [row.status, row.count])
  );
  const statuses = STATUSES.map((status) => ({
    value: status.value,
    label: status.label,
    count: statusCounts.get(status.value) || 0,
    share: shareOf(statusCounts.get(status.value) || 0, total),
  }));

  const categoryCounts = new Map(
    (await db.prepare(`SELECT category, COUNT(*) AS count FROM reports WHERE ${reportWhere} GROUP BY category`)
      .all(...reportArgs))
      .map((row) => [row.category, row.count])
  );
  const categories = CATEGORIES
    .map((category) => ({
      value: category.value,
      label: category.label,
      count: categoryCounts.get(category.value) || 0,
      share: shareOf(categoryCounts.get(category.value) || 0, total),
    }))
    .filter((category) => category.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const urgencyCounts = new Map(
    (await db.prepare(`SELECT urgency, COUNT(*) AS count FROM reports WHERE ${reportWhere} GROUP BY urgency`)
      .all(...reportArgs))
      .map((row) => [row.urgency, row.count])
  );
  const urgencies = URGENCIES.map((urgency) => ({
    value: urgency.value,
    label: urgency.label,
    count: urgencyCounts.get(urgency.value) || 0,
    share: shareOf(urgencyCounts.get(urgency.value) || 0, total),
  }));

  const barangays = (await db.prepare(`
    SELECT barangay, COUNT(*) AS count
    FROM reports
    WHERE ${reportWhere}
    GROUP BY barangay
    ORDER BY count DESC, barangay ASC
  `).all(...reportArgs))
    .map((row) => ({ name: row.barangay, count: row.count, share: shareOf(row.count, total) }));
  const barangayMax = barangays.length > 0 ? barangays[0].count : 0;

  const assignmentMinutes = minutesBetween('d.assigned_at', 'r.created_at');
  const arrivalMinutes = minutesBetween('d.arrived_at', 'd.assigned_at');
  const completionMinutes = minutesBetween('d.completed_at', 'd.assigned_at');

  const response = await db.prepare(`
    SELECT
      COUNT(*) AS completed,
      AVG(${assignmentMinutes}) AS avg_assignment_minutes,
      AVG(CASE WHEN d.arrived_at IS NOT NULL THEN ${arrivalMinutes} END) AS avg_response_minutes,
      AVG(CASE WHEN d.completed_at IS NOT NULL THEN ${completionMinutes} END) AS avg_completion_minutes,
      SUM(
        CASE WHEN d.arrived_at IS NOT NULL AND ${arrivalMinutes} <= 15
          THEN 1 ELSE 0 END
      ) AS arrived_within_15,
      SUM(CASE WHEN d.arrived_at IS NOT NULL THEN 1 ELSE 0 END) AS arrivals
    FROM dispatches d
    JOIN reports r ON r.id = d.report_id
    WHERE d.status = 'completed' ${since ? 'AND r.created_at >= ?' : ''}
  `).get(...reportArgs);

  const resolved = statuses.find((status) => status.value === 'resolved')?.count || 0;
  const closed = statuses.find((status) => status.value === 'closed')?.count || 0;
  const highCritical = urgencies
    .filter((urgency) => urgency.value === 'high' || urgency.value === 'critical')
    .reduce((sum, urgency) => sum + urgency.count, 0);

  return {
    days,
    since,
    generatedAt: new Date(now).toISOString(),
    total,
    open: total - resolved - closed,
    resolved,
    closed,
    highCritical,
    statuses,
    categories,
    urgencies,
    barangays,
    barangayMax,
    response,
  };
}

function csvCell(value) {
  const text = value == null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

async function buildReportCsv(db, days = DEFAULT_PERIOD) {
  const since = periodSince(days, Date.now());
  const rows = await db.prepare(`
    SELECT
      r.reference, r.created_at, r.barangay, r.category, r.urgency, r.status,
      r.admin_response, u.name AS unit_name
    FROM reports r
    LEFT JOIN dispatches d
      ON d.id = (SELECT MAX(id) FROM dispatches WHERE report_id = r.id)
    LEFT JOIN response_units u ON u.id = d.unit_id
    ${since ? 'WHERE r.created_at >= ?' : ''}
    ORDER BY r.created_at ASC
  `).all(...(since ? [since] : []));

  const header = [
    'Reference', 'Received', 'Barangay', 'Type', 'Urgency',
    'Status', 'Assigned unit', 'Public update',
  ];
  const lines = rows.map((row) => [
    row.reference,
    row.created_at,
    row.barangay,
    categoryLabel(row.category),
    urgencyLabel(row.urgency),
    statusLabel(row.status),
    row.unit_name || '',
    row.admin_response || '',
  ]);
  return '\uFEFF' + [header, ...lines]
    .map((line) => line.map(csvCell).join(','))
    .join('\r\n') + '\r\n';
}

module.exports = {
  PERIODS,
  DEFAULT_PERIOD,
  parsePeriod,
  buildReportSummary,
  buildReportCsv,
  csvCell,
};
