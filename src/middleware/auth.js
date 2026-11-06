function homeForRole(role) {
  return role === 'staff' ? '/staff' : '/admin';
}

function isSafeRedirect(target) {
  return typeof target === 'string'
    && (target.startsWith('/admin') || target.startsWith('/staff'))
    && !target.startsWith('//');
}

function requireRole(role) {
  return (req, res, next) => {
    if (req.session && req.session.adminId && req.session.adminRole === role) {
      return next();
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

module.exports = { requireAdmin, requireStaff, requireRole, isSafeRedirect, homeForRole };
