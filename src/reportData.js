const {
  activeDispatchesFor,
  latestDispatchFor,
  availableUnits,
  nextDispatchStatuses,
} = require('./dispatch');
const { agencyForCategory } = require('./constants');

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

async function buildReportView(db, id) {
  const report = await loadReport(db, id);
  if (!report) return null;

  const activeDispatches = (await activeDispatchesFor(db, report.id)).map((dispatch) => ({
    ...dispatch,
    nextStatuses: nextDispatchStatuses(dispatch.status),
  }));

  return {
    report,
    events: await timelineFor(db, report.id),
    activeDispatches,
    latestDispatch: await latestDispatchFor(db, report.id),
    availableUnits: await availableUnits(db, { category: report.category }),
    dispatchAgency: agencyForCategory(report.category),
  };
}

module.exports = { parseId, loadReport, timelineFor, buildReportView };
