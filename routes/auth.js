const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../lib/db');
const router = express.Router();

router.get('/login', (req, res) => {
  res.render('login', { error: null });
});

router.post('/login', (req, res) => {
  const { usuario, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE usuario = ?').get(usuario);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.render('login', { error: 'Usuario o contraseña incorrectos.' });
  }
  req.session.user = { id: user.id, nombre: user.nombre, rol: user.rol, area: user.area, usuario: user.usuario };
  res.redirect('/');
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

module.exports = router;
