const rateLimit = require('express-rate-limit');
const { db, withTransaction } = require('../db');
const { createRouter } = require('../router');
const {
  validateReport,
  validateResponderAccept,
  validateResponderDecline,
  validateResponderOutcome,
} = require('../validation');
const { generateReference, clientIp } = require('../util');
const { handlePhotoUpload, removeUpload } = require('../uploads');
const { csrfTokenMatches, rejectCsrf } = require('../csrf');
const {
  dispatchByToken,
  acknowledgeDispatch,
  advanceDispatch,
} = require('../dispatch');
const {
  BARANGAYS,
  CATEGORIES,
  URGENCIES,
  categoryLabel,
  urgencyLabel,
  statusLabel,
  unitKindLabel,
  dispatchStatusLabel,
  outcomeLabel,
} = require('../constants');

const router = createRouter();

const emptyReport = {
  name: '',
  phone: '',
  email: '',
  barangay: '',
  location: '',
  latitude: '',
  longitude: '',
  category: '',
  urgency: 'medium',
  people_affected: '',
  subject: '',
  message: '',
};

const submitLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).render('error', {
      title: 'Too many requests',
      status: 429,
      message: 'You have sent several requests in a short time. Please wait a while and try again. If you are in immediate danger, call 911.',
    });
  },
});

const responderLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).render('error', {
      title: 'Too many requests',
      status: 429,
      message: 'Too many responder actions were submitted. Wait a moment, then reload the dispatch link.',
    });
  },
});

function setFlash(req, type, message) {
  req.session.flash = { type, message };
}

function validResponderToken(value) {
  return /^[a-f0-9]{64}$/.test(String(value || ''));
}

// Responder console submits the same token forms; send those users back to their console.
function respondRedirect(req, token) {
  const next = String(req.body.next || '');
  return /^\/responder\/reports\/\d+$/.test(next) ? next : `/respond/${token}`;
}

router.use('/respond', responderLimiter, (req, res, next) => {
  res.set('Referrer-Policy', 'no-referrer');
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/', (req, res) => {
  res.render('home', {
    title: 'Request disaster assistance',
    values: { ...emptyReport },
    errors: {},
    barangays: BARANGAYS,
    categories: CATEGORIES,
    urgencies: URGENCIES,
  });
});

router.post('/reports', submitLimiter, handlePhotoUpload, async (req, res, next) => {
  if (!csrfTokenMatches(req)) {
    await removeUpload(req.photoPath);
    return rejectCsrf(res);
  }

  const { errors, values, coordinates, isValid } = validateReport(req.body);
  if (req.photoError) errors.photo = req.photoError;

  if (!isValid || Object.keys(errors).length > 0) {
    await removeUpload(req.photoPath);
    return res.status(422).render('home', {
      title: 'Request disaster assistance',
      values,
      errors,
      barangays: BARANGAYS,
      categories: CATEGORIES,
      urgencies: URGENCIES,
    });
  }

  const reference = await generateReference(db);
  const now = new Date().toISOString();
  const peopleAffected = values.people_affected ? Number(values.people_affected) : null;
  const subject = values.subject
    || `${categoryLabel(values.category)} emergency in ${values.barangay}${values.location ? ` (${values.location})` : ''}`.slice(0, 120);

  try {
    await withTransaction(async (tx) => {
      const result = await tx.prepare(`
        INSERT INTO reports (
          reference, name, phone, email, barangay, location, latitude, longitude,
          category, urgency, people_affected, subject, message, status, photo_path,
          ip, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?)
        RETURNING id
      `).run(
        reference,
        values.name || null,
        values.phone || null,
        values.email || null,
        values.barangay,
        values.location,
        coordinates.latitude,
        coordinates.longitude,
        values.category,
        values.urgency,
        peopleAffected,
        subject,
        values.message,
        req.photoPath || null,
        clientIp(req),
        now,
        now
      );

      await tx.prepare(`
        INSERT INTO report_events (report_id, action, detail, actor, created_at)
        VALUES (?, 'created', 'Assistance request submitted', 'requester', ?)
      `).run(result.rows[0].id, now);
    });
  } catch (error) {
    await removeUpload(req.photoPath);
    return next(error);
  }

  return res.redirect(`/success/${reference}`);
});

router.get('/success/:reference', async (req, res, next) => {
  const report = await db.prepare(`
    SELECT reference, subject, category, urgency, created_at
    FROM reports WHERE reference = ?
  `).get(String(req.params.reference).toUpperCase());

  if (!report) return next();

  return res.render('success', {
    title: 'Request received',
    report,
    categoryLabel,
    urgencyLabel,
  });
});

const trackLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).render('error', {
      title: 'Too many lookups',
      status: 429,
      message: 'Too many tracking lookups from this connection. Please wait a few minutes and try again.',
    });
  },
});

router.get('/track', trackLimiter, async (req, res) => {
  const rawReference = String(req.query.reference || '').trim().toUpperCase();
  let report = null;
  let events = [];
  let dispatches = [];
  let notFound = false;

  if (rawReference) {
    report = await db.prepare(`
      SELECT reference, barangay, location, latitude, longitude, category, urgency,
             subject, status, admin_response, photo_path, created_at, updated_at
      FROM reports WHERE reference = ?
    `).get(rawReference);

    if (!report) {
      notFound = true;
    } else {
      events = await db.prepare(`
        SELECT action, detail, created_at FROM report_events
        WHERE report_id = (SELECT id FROM reports WHERE reference = ?)
        ORDER BY created_at ASC, id ASC
      `).all(rawReference);

      dispatches = await db.prepare(`
        SELECT d.status, d.eta_at, d.assigned_at, d.en_route_at, d.arrived_at,
               d.completed_at, d.cancelled_at, d.acknowledged_at, d.outcome,
               d.declined_at, d.decline_reason,
               u.name AS unit_name, u.kind AS unit_kind
        FROM dispatches d
        JOIN response_units u ON u.id = d.unit_id
        WHERE d.report_id = (SELECT id FROM reports WHERE reference = ?)
        ORDER BY
          CASE d.status WHEN 'on_scene' THEN 0 WHEN 'en_route' THEN 1
            WHEN 'assigned' THEN 2 ELSE 3 END,
          d.id DESC
        LIMIT 8
      `).all(rawReference);
    }
  }

  const hasActiveDispatch = dispatches.some(
    (dispatch) => ['assigned', 'en_route', 'on_scene'].includes(dispatch.status)
  );
  const refreshSeconds = report && (
    hasActiveDispatch || report.status === 'new' || report.status === 'in_progress'
  ) ? 30 : null;

  res.render('track', {
    title: 'Track a request',
    reference: rawReference,
    report,
    events,
    dispatches,
    notFound,
    refreshSeconds,
    noindex: true,
    categoryLabel,
    urgencyLabel,
    statusLabel,
    unitKindLabel,
    dispatchStatusLabel,
    outcomeLabel,
  });
});

router.get('/respond/:token', async (req, res, next) => {
  const token = String(req.params.token || '');
  if (!validResponderToken(token)) return next();

  const dispatch = await dispatchByToken(db, token);
  if (!dispatch) return next();

  const active = ['assigned', 'en_route', 'on_scene'].includes(dispatch.status);
  return res.render('respond', {
    title: `Respond to ${dispatch.reference}`,
    dispatch,
    active,
    canAccept: active && !dispatch.acknowledged_at,
    canDecline: active && dispatch.status !== 'on_scene',
    refreshSeconds: null,
    noindex: true,
    categoryLabel,
    urgencyLabel,
    statusLabel,
    unitKindLabel,
    dispatchStatusLabel,
    outcomeLabel,
  });
});

router.post('/respond/:token/accept', async (req, res, next) => {
  const token = String(req.params.token || '');
  if (!validResponderToken(token)) return next();

  const dispatch = await dispatchByToken(db, token);
  if (!dispatch) return next();

  const { errors, responderName, isValid } = validateResponderAccept(req.body);
  if (!isValid) {
    setFlash(req, 'error', Object.values(errors)[0]);
    return res.redirect(respondRedirect(req, token));
  }

  try {
    await acknowledgeDispatch(db, {
      token,
      responderName,
      responderLabel: `Responder (${responderName})`,
    });
  } catch (error) {
    setFlash(req, 'error', error.message);
    return res.redirect(respondRedirect(req, token));
  }

  setFlash(req, 'success', 'Dispatch accepted. You can now start the response.');
  return res.redirect(respondRedirect(req, token));
});

router.post('/respond/:token/status', async (req, res, next) => {
  const token = String(req.params.token || '');
  if (!validResponderToken(token)) return next();

  const dispatch = await dispatchByToken(db, token);
  if (!dispatch) return next();

  const nextStatus = String(req.body.status || '');
  if (!['en_route', 'on_scene', 'completed'].includes(nextStatus)) {
    setFlash(req, 'error', 'Choose a valid responder action.');
    return res.redirect(respondRedirect(req, token));
  }

  if (!dispatch.acknowledged_at) {
    setFlash(req, 'error', 'Accept the dispatch before updating the response.');
    return res.redirect(respondRedirect(req, token));
  }

  let outcome = null;
  let outcomeNotes = null;
  if (nextStatus === 'completed') {
    const result = validateResponderOutcome(req.body);
    if (!result.isValid) {
      setFlash(req, 'error', Object.values(result.errors)[0]);
      return res.redirect(respondRedirect(req, token));
    }
    outcome = result.outcome;
    outcomeNotes = result.notes;
  }

  try {
    await advanceDispatch(db, {
      dispatchId: dispatch.id,
      reportId: dispatch.report_id,
      nextStatus,
      responder: true,
      outcome,
      outcomeNotes,
    });
  } catch (error) {
    setFlash(req, 'error', error.message);
    return res.redirect(respondRedirect(req, token));
  }

  const messages = {
    en_route: 'Response started. The dispatcher and resident can see you are en route.',
    on_scene: 'Marked on scene.',
    completed: 'Response completed and outcome recorded.',
  };
  setFlash(req, 'success', messages[nextStatus]);
  return res.redirect(respondRedirect(req, token));
});

router.post('/respond/:token/decline', async (req, res, next) => {
  const token = String(req.params.token || '');
  if (!validResponderToken(token)) return next();

  const dispatch = await dispatchByToken(db, token);
  if (!dispatch) return next();

  if (dispatch.status === 'on_scene') {
    setFlash(req, 'error', 'You are already on scene. Ask the dispatcher to cancel this dispatch.');
    return res.redirect(respondRedirect(req, token));
  }

  const { errors, reason, isValid } = validateResponderDecline(req.body);
  if (!isValid) {
    setFlash(req, 'error', Object.values(errors)[0]);
    return res.redirect(respondRedirect(req, token));
  }

  try {
    await advanceDispatch(db, {
      dispatchId: dispatch.id,
      reportId: dispatch.report_id,
      nextStatus: 'cancelled',
      responder: true,
      declined: true,
      cancelReason: reason,
    });
  } catch (error) {
    setFlash(req, 'error', error.message);
    return res.redirect(respondRedirect(req, token));
  }

  setFlash(req, 'success', 'Dispatch declined. The dispatcher has been notified in the activity log.');
  return res.redirect(respondRedirect(req, token));
});

router.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

module.exports = router;
