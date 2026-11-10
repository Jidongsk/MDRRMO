const { CATEGORIES, STATUSES } = require('./constants');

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

  return {
    days,
    trendTotal,
    trendMax,
    categories,
    categoryMax,
    statuses,
    total,
  };
}

function buildDispatchMetrics(db) {
  return db.prepare(`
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
}

module.exports = { buildAnalytics, buildDispatchMetrics };
