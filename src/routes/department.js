const express = require('express');
const { db } = require('../db');
const { buildAnalytics, buildDispatchMetrics } = require('../analytics');

const router = express.Router();

router.get('/', (req, res) => {
  const analytics = buildAnalytics(db);
  const dispatchMetrics = buildDispatchMetrics(db);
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
