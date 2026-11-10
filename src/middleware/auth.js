const { db } = require('../db');

function homeForRole(role) {
  if (role === 'staff') return '/staff';
  if (role === 'department_head') return '/department';
  return '/admin';
}

function isSafeRedirect(target) {
  return typeof target === 'string'
    && (target.startsWith('/admin') || target.startsWith('/staff') || target.startsWith('/department'))
    && !target.startsWith('//');
}

function requireRole(role) {
  return (req, res, next) => {
    if (req.session && req.session.adminId && req.session.adminRole === role) {
      const account = db.prepare('SELECT role FROM admins WHERE id = ?').get(req.session.adminId);
      if (account && account.role === req.session.adminRole) {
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
  };
}

const requireAdmin = requireRole('admin');
const requireStaff = requireRole('staff');
const requireDepartmentHead = requireRole('department_head');

module.exports = {
  requireAdmin,
  requireStaff,
  requireDepartmentHead,
  requireRole,
  isSafeRedirect,
  homeForRole,
};
