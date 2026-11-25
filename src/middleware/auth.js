const { db } = require('../db');

function homeForRole(role) {
  if (role === 'staff') return '/staff';
  if (role === 'department_head') return '/department';
  if (role === 'responder') return '/responder';
  return '/admin';
}

function isSafeRedirect(target) {
  return typeof target === 'string'
    && (
      target.startsWith('/admin')
      || target.startsWith('/staff')
      || target.startsWith('/department')
      || target.startsWith('/responder')
    )
    && !target.startsWith('//');
}

function requireRole(role) {
  return async (req, res, next) => {
    try {
      if (req.session && req.session.adminId && req.session.adminRole === role) {
        const account = await db.prepare('SELECT role, agency FROM admins WHERE id = ?').get(req.session.adminId);
        if (account && account.role === req.session.adminRole) {
          req.account = account;
          return next();
        }
        return req.session.destroy(() => res.redirect('/admin/login'));
      }

      if (req.session && req.session.adminId) {
        if (!req.session.adminRole) return res.redirect('/admin/login');
        return res.redirect(homeForRole(req.session.adminRole));
      }

      if (req.method === 'GET' && isSafeRedirect(req.originalUrl)) {
        req.session.returnTo = req.originalUrl;
      }

      return res.redirect('/admin/login');
    } catch (error) {
      return next(error);
    }
  };
}

const requireAdmin = requireRole('admin');
const requireStaff = requireRole('staff');
const requireDepartmentHead = requireRole('department_head');
const requireResponder = requireRole('responder');

module.exports = {
  requireAdmin,
  requireStaff,
  requireDepartmentHead,
  requireResponder,
  requireRole,
  isSafeRedirect,
  homeForRole,
};
