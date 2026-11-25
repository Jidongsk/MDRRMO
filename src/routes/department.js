const { db } = require('../db');
const { createRouter } = require('../router');
const { buildAnalytics, buildDispatchMetrics } = require('../analytics');

const router = createRouter();

router.get('/', async (req, res) => {
  const analytics = await buildAnalytics(db);
  const dispatchMetrics = await buildDispatchMetrics(db);
  const statusCounts = new Map(analytics.statuses.map((status) => [status.value, status.count]));

  return res.render('department/analytics', {
    title: 'Department analytics',
    analytics,
    dispatchMetrics,
    summary: {
      total: analytics.total,
      new: statusCounts.get('new') || 0,
      in_progress: statusCounts.get('in_progress') || 0,
      resolved: statusCounts.get('resolved') || 0,
      completed: dispatchMetrics.completed,
    },
  });
});

module.exports = router;
