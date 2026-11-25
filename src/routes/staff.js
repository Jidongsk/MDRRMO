const { db } = require('../db');
const { createRouter } = require('../router');
const {
  BARANGAYS,
  CATEGORIES,
  URGENCIES,
  STATUSES,
  categoryLabel,
  urgencyLabel,
  statusLabel,
  unitKindLabel,
  unitStatusLabel,
  dispatchStatusLabel,
} = require('../constants');
const { buildBoard } = require('../board');
const { buildReportView, parseId } = require('../reportData');
const { handleDispatch, handleDispatchStatus } = require('../reportDispatch');

const router = createRouter();

router.get('/', async (req, res) => {
  const board = await buildBoard(db, req.query, '/staff');

  return res.render('admin/dashboard', {
    title: 'MDRRMO personnel board',
    liveBoard: true,
    liveRefreshSeconds: 15,
    ...board,
    staffView: true,
    basePath: '/staff',
    categories: CATEGORIES,
    urgencies: URGENCIES,
    statuses: STATUSES,
    barangays: BARANGAYS,
  });
});

router.get('/reports/:id', async (req, res, next) => {
  const id = parseId(req.params.id);
  if (!id) return next();

  const view = await buildReportView(db, id);
  if (!view) return next();

  return res.render('admin/report', {
    title: `Request ${view.report.reference}`,
    ...view,
    staffView: true,
    basePath: '/staff',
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

router.post('/reports/:id/dispatch', handleDispatch);

router.post('/reports/:id/dispatch/:dispatchId/status', handleDispatchStatus);

module.exports = router;
