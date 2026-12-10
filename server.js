const express = require('express');
const session = require('express-session');
const path = require('path');
const { db, initSchema } = require('./lib/db');

// Garantiza que el esquema exista antes de que las rutas consulten SQLite.
// La inicialización es aditiva: no elimina tablas ni registros existentes.
initSchema();
const perm = require('./lib/permissions');

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({ secret: 'sgsti-indra-demo-secret', resave: false, saveUninitialized: false }));

const ROLE_LABELS = {
  usuario: 'Usuario Final',
  service_desk: 'Service Desk (N1)',
  n2: 'Soporte N2',
  especialista_seguridad: 'Especialista en Seguridad',
  admin: 'Administrador / Responsable TI',
};
app.locals.ROLE_LABELS = ROLE_LABELS;

app.use((req, res, next) => {
  res.locals.currentUser = req.session.user || null;
  res.locals.can = (p) => perm.can(req.session.user, p);
  next();
});

function requireLogin(req, res, next) {
  if (!req.session.user) return res.redirect('/login');
  next();
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session.user) return res.redirect('/login');
    if (!roles.includes(req.session.user.rol)) {
      return res.status(403).render('error', { message: 'No tiene permisos para acceder a esta sección.' });
    }
    next();
  };
}

app.use('/', require('./routes/auth'));
app.use('/', requireLogin, (req, res, next) => {
  if (req.path === '/' && !perm.can(req.session.user, 'dashboard')) return res.redirect('/tickets');
  next();
}, require('./routes/dashboard'));
app.use('/tickets', requireLogin, require('./routes/tickets'));
app.use('/problems', requireLogin, perm.require('problems.view'), require('./routes/problems'));
app.use('/kb', requireLogin, require('./routes/kb'));
app.use('/cmdb', requireLogin, perm.require('cmdb.view'), require('./routes/cmdb'));
app.use('/reports', requireLogin, perm.require('dashboard'), require('./routes/reports'));

app.use((req, res) => res.status(404).render('error', { message: 'Página no encontrada.' }));

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(PORT, () => console.log(`SGSTI-INDRA escuchando en http://localhost:${PORT}`));
}

module.exports = { app, requireLogin, requireRole };
