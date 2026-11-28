  const express = require('express');
  const { db } = require('../db');
  const {
    responderAgencyLabel,
    responderAgencyShortLabel,
  } = require('../constants');
  const {
    countResponderUnread,
    buildResponderInbox,
    loadResponderReport,
    saveAgencyResponse,
    markResponderSeen,
  } = require('../responder');
  const { parseId } = require('../reportData');

  const router = express.Router();

  function loadAccount(req) {
    return db.prepare(`
      SELECT id, username, agency, last_login_at, responder_seen_at, created_at
      FROM admins
      WHERE id = ?
    `).get(req.session.adminId);
  }

  router.use((req, res, next) => {
    const account = loadAccount(req);
    if (!account || account.agency == null) {
      return req.session.destroy(() => res.redirect('/admin/login'));
    }

    res.locals.responderAccount = account;
    res.locals.responderAgencyLabel = responderAgencyLabel(account.agency);
    res.locals.responderAgencyShortLabel = responderAgencyShortLabel(account.agency);
    res.locals.responderUnread = countResponderUnread(db, {
      agency: account.agency,
      seenAt: account.responder_seen_at,
    });

    return next();
  });

  router.get('/', (req, res) => {
    const account = res.locals.responderAccount;
    const inbox = buildResponderInbox(db, {
      agency: account.agency,
      seenAt: account.responder_seen_at,
      query: req.query,
    });

    return res.render('responder/inbox', {
      title: `${res.locals.responderAgencyShortLabel} incident inbox`,
      account,
      ...inbox,
      liveBoard: true,
      liveRefreshSeconds: 30,
    });
  });

  router.post('/read', (req, res) => {
    markResponderSeen(db, req.session.adminId);
    req.session.flash = { type: 'success', message: 'Incident notifications marked as read.' };
    return res.redirect('/responder');
  });

  router.post('/reports/:id/response', (req, res, next) => {
    const id = parseId(req.params.id);
    if (!id) return next();

    const account = res.locals.responderAccount;
    try {
      const action = String(req.body.action || '');
      saveAgencyResponse(db, {
        reportId: id,
        agency: account.agency,
        action,
        reason: req.body.reason,
        username: account.username,
      });
      req.session.flash = {
        type: 'success',
        message: action === 'accepted'
          ? 'Incident accepted. MDRRMO dispatch has been updated.'
          : 'Incident declined. MDRRMO dispatch has been updated.',
      };
    } catch (error) {
      req.session.flash = { type: 'error', message: error.message };
    }

    return res.redirect(`/responder/reports/${id}`);
  });

  router.get('/reports/:id', (req, res, next) => {
    const id = parseId(req.params.id);
    if (!id) return next();

    const view = loadResponderReport(db, {
      agency: res.locals.responderAccount.agency,
      id,
    });
    if (!view) return next();

    return res.render('responder/report', {
      title: `${view.report.reference} incident`,
      ...view,
      basePath: '/responder',
    });
  });

  module.exports = router;
