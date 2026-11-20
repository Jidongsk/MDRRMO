const { CATEGORIES, STATUSES, URGENCIES } = require('./constants');

function chartCeiling(value) {
  return Math.max(4, Math.ceil(value / 4) * 4);
}

function buildAnalytics(db) {
  const statRows = db.prepare('SELECT status, COUNT(*) AS count FROM reports GROUP BY status').all();
  const statusCounts = new Map(statRows.map((row) => [row.status, row.count]));
  const total = statRows.reduce((sum, row) => sum + row.count, 0);

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const dayCounts = new Map(
    db.prepare(`
      SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS count
      FROM reports
      WHERE created_at >= ?
      GROUP BY day
    `).all(new Date(today.getTime() - 13 * 86400000).toISOString())
      .map((row) => [row.day, row.count])
  );

  const days = [];
  for (let offset = 13; offset >= 0; offset -= 1) {
    const date = new Date(today.getTime() - offset * 86400000);
    const key = date.toISOString().slice(0, 10);
    days.push({
      key,
      label: date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }),
      count: dayCounts.get(key) || 0,
    });
  }

  const trendTotal = days.reduce((sum, day) => sum + day.count, 0);
  const trendMax = chartCeiling(Math.max(...days.map((day) => day.count), 1));

  const categoryCounts = new Map(
    db.prepare('SELECT category, COUNT(*) AS count FROM reports GROUP BY category')
      .all()
      .map((row) => [row.category, row.count])
  );
  const categories = CATEGORIES
    .map((category) => ({
      value: category.value,
      label: category.label,
      count: categoryCounts.get(category.value) || 0,
    }))
    .filter((category) => category.count > 0)
    .sort((a, b) => b.count - a.count);
  const categoryMax = Math.max(...categories.map((category) => category.count), 1);

  const statuses = STATUSES
    .map((status) => ({
      value: status.value,
      label: status.label,
      count: statusCounts.get(status.value) || 0,
    }))
    .filter((status) => status.count > 0);

  const urgencyCounts = new Map(
    db.prepare('SELECT urgency, COUNT(*) AS count FROM reports GROUP BY urgency')
      .all()
      .map((row) => [row.urgency, row.count])
  );
  const urgencies = URGENCIES
    .map((urgency) => ({
      value: urgency.value,
      label: urgency.label,
      count: urgencyCounts.get(urgency.value) || 0,
    }))
    .filter((urgency) => urgency.count > 0);

  const barangayRows = db.prepare(`
    SELECT barangay, COUNT(*) AS count
    FROM reports
    GROUP BY barangay
    ORDER BY count DESC, barangay ASC
    LIMIT 6
  `).all();
  const barangays = barangayRows.map((row) => ({
    name: row.barangay,
    count: row.count,
    share: total ? row.count / total : 0,
  }));
  const barangayMax = Math.max(...barangays.map((row) => row.count), 1);

  const openUrgent = db.prepare(`
    SELECT COUNT(*) AS count
    FROM reports
    WHERE urgency IN ('high', 'critical')
      AND status NOT IN ('resolved', 'closed')
  `).get().count;

  return {
    days,
    trendTotal,
    trendMax,
    categories,
    categoryMax,
    statuses,
    urgencies,
    barangays,
    barangayMax,
    openUrgent,
    total,
  };
}

function buildDispatchMetrics(db) {
  const totals = db.prepare(`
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

  const buckets = db.prepare(`
    SELECT
      SUM(CASE WHEN minutes < 15 THEN 1 ELSE 0 END) AS under_15,
      SUM(CASE WHEN minutes >= 15 AND minutes < 30 THEN 1 ELSE 0 END) AS under_30,
      SUM(CASE WHEN minutes >= 30 AND minutes < 60 THEN 1 ELSE 0 END) AS under_60,
      SUM(CASE WHEN minutes >= 60 THEN 1 ELSE 0 END) AS over_60,
      COUNT(*) AS arrived
    FROM (
      SELECT (julianday(arrived_at) - julianday(assigned_at)) * 1440 AS minutes
      FROM dispatches
      WHERE arrived_at IS NOT NULL AND assigned_at IS NOT NULL
    )
  `).get();

  return {
    ...totals,
    arrivalBuckets: [
      { label: 'Under 15 min', count: buckets.under_15 || 0 },
      { label: '15–30 min', count: buckets.under_30 || 0 },
      { label: '30–60 min', count: buckets.under_60 || 0 },
      { label: 'Over 60 min', count: buckets.over_60 || 0 },
    ],
    arrivals: buckets.arrived || 0,
  };
}

module.exports = { buildAnalytics, buildDispatchMetrics };
