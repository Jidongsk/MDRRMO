const crypto = require('crypto');
const {
  ACTIVE_DISPATCH_VALUES,
  DISPATCH_TRANSITIONS,
  DISPATCH_OUTCOME_VALUES,
  dispatchStatusLabel,
  outcomeLabel,
  unitKindLabel,
  agencyForCategory,
  responderAgencyShortLabel,
} = require('./constants');

const ACTIVE_SQL = ACTIVE_DISPATCH_VALUES.map((value) => `'${value}'`).join(', ');

function newResponderToken() {
  return crypto.randomBytes(32).toString('hex');
}

function activeDispatchFor(db, reportId) {
  return db.prepare(`
    SELECT d.*, u.name AS unit_name, u.kind AS unit_kind, u.agency AS unit_agency, u.contact AS unit_contact,
           a.username AS assigned_by_username
    FROM dispatches d
    JOIN response_units u ON u.id = d.unit_id
    LEFT JOIN admins a ON a.id = d.assigned_by
    WHERE d.report_id = ? AND d.status IN (${ACTIVE_SQL})
    ORDER BY d.id DESC
    LIMIT 1
  `).get(reportId);
}

function activeDispatchesFor(db, reportId) {
  return db.prepare(`
    SELECT d.*, u.name AS unit_name, u.kind AS unit_kind, u.agency AS unit_agency, u.contact AS unit_contact,
           a.username AS assigned_by_username
    FROM dispatches d
    JOIN response_units u ON u.id = d.unit_id
    LEFT JOIN admins a ON a.id = d.assigned_by
    WHERE d.report_id = ? AND d.status IN (${ACTIVE_SQL})
    ORDER BY
      CASE d.status WHEN 'on_scene' THEN 0 WHEN 'en_route' THEN 1 ELSE 2 END,
      d.assigned_at ASC,
      d.id ASC
  `).all(reportId);
}

function latestDispatchFor(db, reportId) {
  return db.prepare(`
    SELECT d.*, u.name AS unit_name, u.kind AS unit_kind, u.agency AS unit_agency, u.contact AS unit_contact,
           a.username AS assigned_by_username
    FROM dispatches d
    JOIN response_units u ON u.id = d.unit_id
    LEFT JOIN admins a ON a.id = d.assigned_by
    WHERE d.report_id = ?
    ORDER BY d.id DESC
    LIMIT 1
  `).get(reportId);
}

function dispatchByToken(db, token) {
  return db.prepare(`
    SELECT d.*, u.name AS unit_name, u.kind AS unit_kind, u.agency AS unit_agency, u.contact AS unit_contact,
           r.id AS report_id, r.reference, r.name AS report_name, r.phone AS report_phone,
           r.barangay, r.location, r.latitude, r.longitude,
           r.category, r.urgency, r.people_affected,
           r.subject, r.message, r.status AS report_status, r.admin_response,
           r.created_at AS report_created_at
    FROM dispatches d
    JOIN response_units u ON u.id = d.unit_id
    JOIN reports r ON r.id = d.report_id
    WHERE d.responder_token = ?
  `).get(token);
}

function listActiveDispatches(db) {
  return db.prepare(`
    SELECT d.id AS dispatch_id, d.status AS dispatch_status, d.assigned_at, d.eta_at,
           d.acknowledged_at, d.acknowledged_by,
           r.id AS report_id, r.reference, r.subject, r.urgency, r.barangay,
           r.latitude, r.longitude,
           u.name AS unit_name, u.kind AS unit_kind, u.agency AS unit_agency
    FROM dispatches d
    JOIN reports r ON r.id = d.report_id
    JOIN response_units u ON u.id = d.unit_id
    WHERE d.status IN (${ACTIVE_SQL})
    ORDER BY
      CASE d.status WHEN 'on_scene' THEN 0 WHEN 'en_route' THEN 1 ELSE 2 END,
      CASE r.urgency WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
      d.assigned_at ASC
  `).all();
}

function availableUnits(db, { category = '' } = {}) {
  const agency = category ? agencyForCategory(category) : null;
  const where = agency
    ? "status = 'available' AND agency = ?"
    : category
      ? "status = 'available' AND agency IS NULL"
      : "status = 'available'";

  return db.prepare(`
    SELECT id, name, kind, agency, contact, notes
    FROM response_units
    WHERE ${where}
    ORDER BY name ASC
  `).all(...(agency ? [agency.value] : []));
}

function nextDispatchStatuses(status) {
  return DISPATCH_TRANSITIONS[status] || [];
}

function withTransaction(db, work) {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function addEvent(db, reportId, action, detail, actor, now) {
  db.prepare(`
    INSERT INTO report_events (report_id, action, detail, actor, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(reportId, action, detail, actor, now);
}

function createDispatch(db, { reportId, unitId, adminId, username, etaMinutes, notes }) {
  return withTransaction(db, () => {
    const report = db.prepare('SELECT id, status, category FROM reports WHERE id = ?').get(reportId);
    if (!report) throw new Error('Request not found.');
    if (report.status === 'resolved' || report.status === 'closed') {
      throw new Error('This request is already closed. Reopen it before dispatching.');
    }

    const unit = db.prepare(
      'SELECT id, name, kind, status, agency FROM response_units WHERE id = ?'
    ).get(unitId);
    if (!unit) throw new Error('Response unit not found.');
    if (unit.status !== 'available') {
      throw new Error(`${unit.name} is not available for dispatch.`);
    }

    const requiredAgency = agencyForCategory(report.category);
    if (requiredAgency && unit.agency !== requiredAgency.value) {
      throw new Error(
        `${unit.name} is not a ${requiredAgency.shortLabel} unit. This request must be dispatched to ${requiredAgency.shortLabel}.`
      );
    }
    if (!requiredAgency && unit.agency) {
      throw new Error(
        `${unit.name} belongs to ${responderAgencyShortLabel(unit.agency)}. Choose a general MDRRMO unit for this request.`
      );
    }

    const now = new Date().toISOString();
    const etaAt = new Date(Date.now() + etaMinutes * 60000).toISOString();

    const result = db.prepare(`
      INSERT INTO dispatches (
        report_id, unit_id, assigned_by, status, responder_token, eta_at, notes,
        assigned_at, created_at, updated_at
      )
      VALUES (?, ?, ?, 'assigned', ?, ?, ?, ?, ?, ?)
    `).run(reportId, unit.id, adminId, newResponderToken(), etaAt, notes || null, now, now, now);

    db.prepare('UPDATE response_units SET status = ?, updated_at = ? WHERE id = ?')
      .run('deployed', now, unit.id);

    if (report.status === 'new') {
      db.prepare('UPDATE reports SET status = ?, updated_at = ? WHERE id = ?')
        .run('in_progress', now, reportId);
    }

    addEvent(
      db,
      reportId,
      'dispatched',
      `${unit.name} (${unitKindLabel(unit.kind)}) assigned. ETA ${etaMinutes} minute${etaMinutes === 1 ? '' : 's'}.`,
      username,
      now
    );

    return result.lastInsertRowid;
  });
}

function advanceDispatch(db, {
  dispatchId,
  reportId,
  nextStatus,
  username,
  cancelReason,
  outcome,
  outcomeNotes,
  declined = false,
  responder = false,
}) {
  return withTransaction(db, () => {
    const dispatch = db.prepare(`
      SELECT d.*, u.name AS unit_name
      FROM dispatches d
      JOIN response_units u ON u.id = d.unit_id
      WHERE d.id = ? AND d.report_id = ?
    `).get(dispatchId, reportId);

    if (!dispatch) throw new Error('Dispatch not found.');

    const allowed = nextDispatchStatuses(dispatch.status);
    if (!allowed.includes(nextStatus)) {
      throw new Error(
        `Cannot change a dispatch from ${dispatchStatusLabel(dispatch.status)} to ${dispatchStatusLabel(nextStatus)}.`
      );
    }

    if (nextStatus === 'completed' && responder && !outcome) {
      throw new Error('Choose an outcome before completing the response.');
    }

    if (outcome && !DISPATCH_OUTCOME_VALUES.includes(outcome)) {
      throw new Error('Choose a valid response outcome.');
    }

    const now = new Date().toISOString();
    const timestampColumn = {
      en_route: 'en_route_at',
      on_scene: 'arrived_at',
      completed: 'completed_at',
      cancelled: 'cancelled_at',
    }[nextStatus];

    const updates = ['status = ?', `${timestampColumn} = ?`, 'updated_at = ?'];
    const params = [nextStatus, now, now];

    if (nextStatus === 'cancelled') {
      if (declined) {
        updates.push('declined_at = ?', 'decline_reason = ?', 'cancel_reason = NULL');
        params.push(now, cancelReason || null);
      } else {
        updates.push('cancel_reason = ?');
        params.push(cancelReason || null);
      }
    }

    if (nextStatus === 'completed') {
      updates.push('outcome = ?', 'outcome_notes = ?');
      params.push(outcome || null, outcomeNotes || null);
    }

    params.push(dispatch.id);
    db.prepare(`UPDATE dispatches SET ${updates.join(', ')} WHERE id = ?`).run(...params);

    if (nextStatus === 'completed' || nextStatus === 'cancelled') {
      db.prepare("UPDATE response_units SET status = 'available', updated_at = ? WHERE id = ? AND status = 'deployed'")
        .run(now, dispatch.unit_id);
    }

    const report = db.prepare('SELECT id, status FROM reports WHERE id = ?').get(reportId);
    const { count: remainingActive } = db.prepare(`
      SELECT COUNT(*) AS count FROM dispatches
      WHERE report_id = ? AND status IN (${ACTIVE_SQL})
    `).get(reportId);

    let reportStatus = null;
    if (nextStatus === 'en_route' || nextStatus === 'on_scene') {
      reportStatus = 'in_progress';
    } else if (remainingActive > 0) {
      if (report && report.status !== 'in_progress') reportStatus = 'in_progress';
    } else if (nextStatus === 'completed') {
      reportStatus = report && report.status === 'closed' ? null : 'resolved';
    } else if (nextStatus === 'cancelled' && report && report.status === 'in_progress') {
      reportStatus = 'new';
    }

    if (reportStatus) {
      db.prepare('UPDATE reports SET status = ?, updated_at = ? WHERE id = ?')
        .run(reportStatus, now, reportId);
    }

    const details = {
      en_route: `${dispatch.unit_name} is en route.`,
      on_scene: `${dispatch.unit_name} arrived on scene.`,
      completed: outcome
        ? `${dispatch.unit_name} completed the response. Outcome: ${outcomeLabel(outcome)}.`
        : `${dispatch.unit_name} completed the response.`,
      cancelled: declined
        ? `${dispatch.unit_name} declined the dispatch. Reason: ${cancelReason || 'Not provided'}.`
        : `Dispatch of ${dispatch.unit_name} was cancelled.`,
    };

    const action = declined ? 'dispatch_declined' : `dispatch_${nextStatus}`;
    const actor = responder ? `Responder (${dispatch.unit_name})` : username;
    addEvent(db, reportId, action, details[nextStatus], actor, now);

    return nextStatus;
  });
}

function acknowledgeDispatch(db, { token, responderName, responderLabel }) {
  return withTransaction(db, () => {
    const dispatch = dispatchByToken(db, token);
    if (!dispatch) throw new Error('This responder link is not valid.');

    if (!ACTIVE_DISPATCH_VALUES.includes(dispatch.status)) {
      throw new Error('This dispatch is already closed.');
    }

    if (dispatch.acknowledged_at) {
      throw new Error('This dispatch was already accepted.');
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE dispatches
      SET acknowledged_at = ?, acknowledged_by = ?, updated_at = ?
      WHERE id = ?
    `).run(now, responderName, now, dispatch.id);

    addEvent(
      db,
      dispatch.report_id,
      'dispatch_acknowledged',
      `${dispatch.unit_name} accepted the dispatch.`,
      responderLabel || `Responder (${responderName})`,
      now
    );

    return dispatch;
  });
}

module.exports = {
  activeDispatchFor,
  activeDispatchesFor,
  latestDispatchFor,
  dispatchByToken,
  listActiveDispatches,
  availableUnits,
  nextDispatchStatuses,
  createDispatch,
  acknowledgeDispatch,
  advanceDispatch,
  withTransaction,
};
