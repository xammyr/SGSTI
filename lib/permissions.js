// Control de acceso basado en roles (RBAC) — SGSTI-INDRA (Cap. XIII.2)
const PERMISSIONS = {
  usuario: ['tickets.create', 'tickets.viewOwn', 'kb.view'],
  service_desk: ['dashboard', 'tickets.create', 'tickets.viewAll', 'tickets.manage', 'tickets.close',
                 'problems.view', 'kb.view', 'kb.write', 'cmdb.view'],
  n2: ['dashboard', 'tickets.create', 'tickets.viewAll', 'tickets.manage',
       'problems.view', 'problems.write', 'kb.view', 'kb.write', 'cmdb.view'],
  especialista_seguridad: ['dashboard', 'tickets.create', 'tickets.viewAll', 'tickets.manage',
       'problems.view', 'problems.write', 'kb.view', 'kb.write', 'cmdb.view'],
  admin: ['dashboard', 'tickets.create', 'tickets.viewAll', 'tickets.manage', 'tickets.close',
          'problems.view', 'problems.write', 'kb.view', 'kb.write', 'cmdb.view', 'users.admin'],
};

function can(user, permission) {
  return !!user && (PERMISSIONS[user.rol] || []).includes(permission);
}

function require_(permission) {
  return (req, res, next) => {
    if (!can(req.session.user, permission)) {
      return res.status(403).render('error', { message: 'Acceso denegado: su rol no tiene permiso para esta operación.' });
    }
    next();
  };
}

module.exports = { PERMISSIONS, can, require: require_ };
