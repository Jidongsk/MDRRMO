const {
  activeDispatchFor,
  latestDispatchFor,
  availableUnits,
  nextDispatchStatuses,
} = require('./dispatch');

function parseId(value) {
  const id = Number.parseInt(value, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function loadReport(db, id) {
  return db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
}

function timelineFor(db, reportId) {
  return db.prepare(`
    SELECT action, detail, actor, created_at FROM report_events
    WHERE report_id = ? ORDER BY created_at ASC, id ASC
  `).all(reportId);
}

function buildReportView(db, req, id) {
  const report = loadReport(db, id);
  if (!report) return null;

  const activeDispatch = activeDispatchFor(db, report.id);
  const latestDispatch = latestDispatchFor(db, report.id);
  const responderUrl = activeDispatch && activeDispatch.responder_token
    ? `${req.protocol}://${req.get('host')}/respond/${activeDispatch.responder_token}`
    : null;

  return {
    report,
    events: timelineFor(db, report.id),
    activeDispatch,
    latestDispatch,
    responderUrl,
    nextDispatchStatuses: activeDispatch ? nextDispatchStatuses(activeDispatch.status) : [],
    availableUnits: availableUnits(db),
  };
}

module.exports = { parseId, loadReport, timelineFor, buildReportView };
