const test = require('node:test');
const assert = require('node:assert');

const { csrfProtection } = require('../src/csrf');

function makeReq({ path, session = {}, csrf }) {
  return {
    method: 'POST',
    path,
    body: { _csrf: csrf },
    session,
    is: () => false,
  };
}

function makeRes() {
  return {
    locals: {},
    status(code) {
      this.code = code;
      return this;
    },
    render() {
      this.rendered = true;
      return this;
    },
    redirect(target) {
      this.redirected = target;
      return this;
    },
  };
}

test('expired session on a signed-in POST redirects to login instead of 403', () => {
  const res = makeRes();
  csrfProtection(makeReq({ path: '/staff/reports/23/dispatch', csrf: 'stale' }), res, () => {});
  assert.strictEqual(res.redirected, '/admin/login');
  assert.strictEqual(res.code, undefined);
});

test('token mismatch inside a live session is still rejected', () => {
  const res = makeRes();
  const session = { adminId: 1, csrfToken: 'good' };
  csrfProtection(makeReq({ path: '/staff/reports/23/dispatch', session, csrf: 'bad' }), res, () => {});
  assert.strictEqual(res.code, 403);
  assert.strictEqual(res.redirected, undefined);
});

test('public POSTs with no session keep the 403', () => {
  const res = makeRes();
  csrfProtection(makeReq({ path: '/reports', csrf: 'stale' }), res, () => {});
  assert.strictEqual(res.code, 403);
});
