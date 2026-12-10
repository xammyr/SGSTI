const express = require('express');
const { db } = require('../lib/db');
const router = express.Router();

router.get('/', (req, res) => {
  const cis = db.prepare(`
    SELECT cis.*, COUNT(tickets.id) AS fallas
    FROM cis LEFT JOIN tickets ON tickets.ci_id = cis.id
    GROUP BY cis.id ORDER BY fallas DESC, cis.codigo ASC
  `).all();
  res.render('cmdb/list', { cis });
});

router.get('/:id', (req, res) => {
  const ci = db.prepare('SELECT * FROM cis WHERE id = ?').get(req.params.id);
  if (!ci) return res.status(404).render('error', { message: 'CI no encontrado.' });
  const tickets = db.prepare('SELECT * FROM tickets WHERE ci_id = ? ORDER BY created_at DESC').all(ci.id);
  res.render('cmdb/detail', { ci, tickets });
});

module.exports = router;
