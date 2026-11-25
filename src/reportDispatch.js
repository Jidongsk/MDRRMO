const { validateDispatch } = require('./validation');
const { DISPATCH_STATUS_VALUES, dispatchStatusLabel } = require('./constants');
const { createDispatch, advanceDispatch } = require('./dispatch');
const { db } = require('./db');
const { parseId, loadReport } = require('./reportData');

function flash(req, type, message) {
  req.session.flash = { type, message };
}

function flashErrors(req, errors, fallback) {
  const first = Object.values(errors)[0];
  flash(req, 'error', first || fallback);
}

async function handleDispatch(req, res, next) {
  const id = parseId(req.params.id);
  if (!id) return next();

  const report = await loadReport(db, id);
  if (!report) return next();

  const { errors, values, unitId, etaMinutes, isValid } = validateDispatch(req.body);
  if (!isValid) {
    flashErrors(req, errors, 'Check the dispatch details.');
    return res.redirect(`${req.baseUrl}/reports/${id}`);
  }

  try {
    await createDispatch(db, {
      reportId: id,
      unitId,
      adminId: req.session.adminId,
      username: req.session.adminUsername,
      etaMinutes,
      notes: values.notes,
    });
  } catch (error) {
    flash(req, 'error', error.message);
    return res.redirect(`${req.baseUrl}/reports/${id}`);
  }

  flash(req, 'success', 'Response unit dispatched.');
  return res.redirect(`${req.baseUrl}/reports/${id}`);
}

async function handleDispatchStatus(req, res, next) {
  const id = parseId(req.params.id);
  const dispatchId = parseId(req.params.dispatchId);
  if (!id || !dispatchId) return next();

  const nextStatus = String(req.body.status || '');
  if (!DISPATCH_STATUS_VALUES.includes(nextStatus)) {
    flash(req, 'error', 'Choose a valid dispatch status.');
    return res.redirect(`${req.baseUrl}/reports/${id}`);
  }

  const cancelReason = String(req.body.cancel_reason || '').trim().slice(0, 500);

  try {
    await advanceDispatch(db, {
      dispatchId,
      reportId: id,
      nextStatus,
      username: req.session.adminUsername,
      cancelReason,
    });
  } catch (error) {
    flash(req, 'error', error.message);
    return res.redirect(`${req.baseUrl}/reports/${id}`);
  }

  flash(req, 'success', `Dispatch marked ${dispatchStatusLabel(nextStatus).toLowerCase()}.`);
  return res.redirect(`${req.baseUrl}/reports/${id}`);
}

module.exports = { handleDispatch, handleDispatchStatus };
