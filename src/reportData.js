const {
  activeDispatchesFor,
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

  const origin = `${req.protocol}://${req.get('host')}`;
  const activeDispatches = activeDispatchesFor(db, report.id).map((dispatch) => {
    const responderUrl = dispatch.responder_token
      ? `${origin}/respond/${dispatch.responder_token}`
      : null;
    const shareMessage = responderUrl
      ? `MDRRMO dispatch for ${report.reference}: ${dispatch.unit_name}. Accept and update the response here: ${responderUrl}`
      : '';

    return {
      ...dispatch,
      responderUrl,
      shareMessage,
      smsUrl: shareMessage ? `sms:?&body=${encodeURIComponent(shareMessage)}` : null,
      emailUrl: shareMessage
        ? `mailto:?subject=${encodeURIComponent(`MDRRMO dispatch ${report.reference}`)}&body=${encodeURIComponent(shareMessage)}`
        : null,
      nextStatuses: nextDispatchStatuses(dispatch.status),
    };
  });

  return {
    report,
    events: timelineFor(db, report.id),
    activeDispatches,
    latestDispatch: latestDispatchFor(db, report.id),
    availableUnits: availableUnits(db),
  };
}

module.exports = { parseId, loadReport, timelineFor, buildReportView };
