const express = require('express');
const { db } = require('../lib/db');
const { computePriority, computeDueDates, slaStatus, NIVELES, nivelGrupo } = require('../lib/sla');
const { syncFromTicket } = require('../lib/kbauto');
const { CATEGORIAS } = require('../lib/catalogos');
const perm = require('../lib/permissions');
const router = express.Router();

function withSla(t) {
  return { ...t, sla: slaStatus(t) };
}

router.get('/', (req, res) => {
  const { estado, prioridad, categoria, tecnico, desde, hasta } = req.query;
  let sql = 'SELECT tickets.*, users.nombre AS tecnico_nombre FROM tickets LEFT JOIN users ON users.id=tickets.asignado_a WHERE 1=1';
  const params = [];
  if (!perm.can(req.session.user, 'tickets.viewAll')) { sql += ' AND solicitante_id = ?'; params.push(req.session.user.id); }
  if (estado) { sql += ' AND estado = ?'; params.push(estado); }
  if (prioridad) { sql += ' AND prioridad = ?'; params.push(prioridad); }
  if (categoria) { sql += ' AND categoria = ?'; params.push(categoria); }
  if (tecnico) { sql += ' AND asignado_a = ?'; params.push(tecnico); }
  if (desde) { sql += ' AND date(created_at) >= date(?)'; params.push(desde); }
  if (hasta) { sql += ' AND date(created_at) <= date(?)'; params.push(hasta); }
  sql += ' ORDER BY created_at DESC';
  const tickets = db.prepare(sql).all(...params).map(withSla).map(t => ({ ...t, nivel: nivelGrupo(t.prioridad) }));
  const agrupar = ['categoria', 'nivel', 'lista'].includes(req.query.agrupar) ? req.query.agrupar : 'categoria';
  // Matriz resumen categoría × nivel (Crítico = P1-P2, Medio = P3, Bajo = P4) y grupos para la vista.
  const cats = [...CATEGORIAS, ...[...new Set(tickets.map(t => t.categoria))].filter(c => !CATEGORIAS.includes(c))];
  const matriz = cats.map(c => {
    const delCat = tickets.filter(t => t.categoria === c);
    return { categoria: c, total: delCat.length, niveles: Object.fromEntries(NIVELES.map(n => [n, delCat.filter(t => t.nivel === n)])) };
  }).filter(f => f.total);
  const totalesNivel = Object.fromEntries(NIVELES.map(n => [n, tickets.filter(t => t.nivel === n)]));
  const tecnicos = db.prepare("SELECT id,nombre FROM users WHERE rol IN ('service_desk','n2','especialista_seguridad') ORDER BY nombre").all();
  res.render('tickets/list', { tickets, tecnicos, agrupar, matriz, totalesNivel, NIVELES, filtros: { estado, prioridad, categoria, tecnico, desde, hasta } });
});

router.get('/nuevo', (req, res) => {
  const cis = db.prepare('SELECT * FROM cis ORDER BY codigo').all();
  res.render('tickets/new', { cis, error: null });
});

function nextCode(tipo) {
  const prefix = tipo === 'incidente' ? 'INC-' : 'SOL-';
  const row = db.prepare(`SELECT codigo FROM tickets WHERE tipo = ? ORDER BY id DESC LIMIT 1`).get(tipo);
  const n = row ? parseInt(row.codigo.split('-')[1], 10) + 1 : 1;
  return prefix + String(n).padStart(5, '0');
}

router.post('/', (req, res) => {
  const { tipo, titulo, descripcion, categoria, ci_id, impacto, urgencia } = req.body;
  if (!titulo || !descripcion || !categoria || !impacto || !urgencia) {
    const cis = db.prepare('SELECT * FROM cis ORDER BY codigo').all();
    return res.render('tickets/new', { cis, error: 'Todos los campos obligatorios deben completarse.' });
  }
  const prioridad = computePriority(impacto, urgencia);
  const createdAt = new Date();
  const due = computeDueDates(prioridad, createdAt);
  const codigo = nextCode(tipo);

  const info = db.prepare(`INSERT INTO tickets
    (codigo, tipo, titulo, descripcion, categoria, ci_id, solicitante_id, impacto, urgencia, prioridad, estado, nivel_actual, created_at, response_due_at, resolution_due_at)
    VALUES (?,?,?,?,?,?,?,?,?,?, 'Abierto', 'N1', ?,?,?)`
  ).run(codigo, tipo, titulo, descripcion, categoria, ci_id || null, req.session.user.id, impacto, urgencia, prioridad,
        createdAt.toISOString(), due.response_due_at, due.resolution_due_at);

  const ticketId = Number(info.lastInsertRowid);
  db.prepare(`INSERT INTO ticket_log (ticket_id, fecha, usuario, accion, detalle) VALUES (?,?,?,?,?)`)
    .run(ticketId, createdAt.toISOString(), req.session.user.nombre, 'Registro',
      `Ticket creado como ${tipo}; prioridad calculada automáticamente: ${prioridad} (Impacto ${impacto} / Urgencia ${urgencia})`);

  res.redirect('/tickets/' + ticketId);
});

router.get('/:id', (req, res) => {
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(req.params.id);
  if (!ticket) return res.status(404).render('error', { message: 'Ticket no encontrado.' });
  if (!perm.can(req.session.user, 'tickets.viewAll') && ticket.solicitante_id !== req.session.user.id) {
    return res.status(403).render('error', { message: 'Acceso denegado: solo puede consultar los tickets que usted registró.' });
  }
  const logs = db.prepare('SELECT * FROM ticket_log WHERE ticket_id = ? ORDER BY fecha ASC').all(ticket.id);
  const ci = ticket.ci_id ? db.prepare('SELECT * FROM cis WHERE id = ?').get(ticket.ci_id) : null;
  const tecnicos = db.prepare(`SELECT * FROM users WHERE rol IN ('service_desk','n2','especialista_seguridad') ORDER BY nombre`).all();
  const kbSugeridos = db.prepare(`SELECT * FROM kb_articles WHERE categoria = ? ORDER BY id DESC LIMIT 3`).all(ticket.categoria);
  const kbVinculados = db.prepare(`SELECT kb.id, kb.codigo, kb.titulo, kb.ocurrencias, kb.clasificacion, kt.accion
    FROM kb_tickets kt JOIN kb_articles kb ON kb.id = kt.kb_id WHERE kt.ticket_id = ?`).all(ticket.id);
  const kbCandidatos = ticket.tipo === 'incidente'
    ? db.prepare('SELECT id, codigo, titulo FROM kb_articles WHERE categoria = ? ORDER BY id DESC').all(ticket.categoria) : [];
  res.render('tickets/detail', { ticket: { ...withSla(ticket), nivel: nivelGrupo(ticket.prioridad) }, logs, ci, tecnicos, kbSugeridos, kbVinculados, kbCandidatos });
});

router.post('/:id/asignar', perm.require('tickets.manage'), (req, res) => {
  const { tecnico_id } = req.body;
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(req.params.id);
  if (!ticket) return res.status(404).render('error', { message: 'Ticket no encontrado.' });
  const tecnico = db.prepare('SELECT * FROM users WHERE id = ?').get(tecnico_id);
  if (!tecnico || !['service_desk','n2','especialista_seguridad'].includes(tecnico.rol)) return res.status(400).render('error', { message: 'Técnico no válido.' });
  db.prepare(`UPDATE tickets SET estado = 'Asignado', asignado_a = ?, responded_at = COALESCE(responded_at, ?) WHERE id = ?`)
    .run(tecnico_id, new Date().toISOString(), ticket.id);
  db.prepare(`INSERT INTO ticket_log (ticket_id, fecha, usuario, accion, detalle) VALUES (?,?,?,?,?)`)
    .run(ticket.id, new Date().toISOString(), req.session.user.nombre, 'Asignación', `Asignado a ${tecnico.nombre} (${tecnico.area})`);
  res.redirect('/tickets/' + ticket.id);
});

router.post('/:id/escalar', perm.require('tickets.manage'), (req, res) => {
  const { nivel, motivo, tecnico_id } = req.body;
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(req.params.id);
  if (!ticket) return res.status(404).render('error', { message: 'Ticket no encontrado.' });
  if (!['N2','Especialista','Proveedor'].includes(nivel)) return res.status(400).render('error', { message: 'Nivel de escalamiento no válido.' });
  if (tecnico_id) {
    const assigned = db.prepare('SELECT rol FROM users WHERE id=?').get(tecnico_id);
    if (!assigned || !['service_desk','n2','especialista_seguridad'].includes(assigned.rol)) return res.status(400).render('error', { message: 'Técnico no válido.' });
  }
  db.prepare(`UPDATE tickets SET estado = 'Escalado', nivel_actual = ?, asignado_a = COALESCE(?, asignado_a) WHERE id = ?`)
    .run(nivel, tecnico_id || null, ticket.id);
  db.prepare(`INSERT INTO ticket_log (ticket_id, fecha, usuario, accion, detalle) VALUES (?,?,?,?,?)`)
    .run(ticket.id, new Date().toISOString(), req.session.user.nombre, `Escalamiento a ${nivel}`, motivo || null);
  res.redirect('/tickets/' + ticket.id);
});

router.post('/:id/resolver', perm.require('tickets.manage'), (req, res) => {
  const { solucion } = req.body;
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(req.params.id);
  if (!ticket) return res.status(404).render('error', { message: 'Ticket no encontrado.' });
  if (['Resuelto','Cerrado'].includes(ticket.estado)) return res.status(409).render('error', { message: 'El ticket ya está resuelto o cerrado.' });
  if (!String(solucion||'').trim()) return res.status(400).render('error', { message: 'Debe registrar la solución aplicada.' });
  // kb_id vacío = automático (crea o actualiza según categoría y título); con valor = suma la ocurrencia a ese artículo.
  let kbId = null;
  if (req.body.kb_id) {
    const art = db.prepare('SELECT id FROM kb_articles WHERE id = ?').get(req.body.kb_id);
    if (!art) return res.status(400).render('error', { message: 'Artículo de la Base de Conocimiento no válido.' });
    kbId = art.id;
  }
  const now = new Date().toISOString();
  db.prepare(`UPDATE tickets SET estado = 'Resuelto', resolved_at = ?, solucion = ? WHERE id = ?`).run(now, solucion, ticket.id);
  db.prepare(`INSERT INTO ticket_log (ticket_id, fecha, usuario, accion, detalle) VALUES (?,?,?,?,?)`)
    .run(ticket.id, now, req.session.user.nombre, 'Resolución', solucion);
  // La Base de Conocimiento se actualiza sola con cada incidente resuelto.
  syncFromTicket({ ...ticket, solucion, resolved_at: now }, { kbId, usuario: 'Sistema (KB automática)' });
  res.redirect('/tickets/' + ticket.id);
});


router.post('/:id/satisfaccion', (req, res) => {
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(req.params.id);
  if (!ticket) return res.status(404).render('error', { message: 'Ticket no encontrado.' });
  if (ticket.solicitante_id !== req.session.user.id) {
    return res.status(403).render('error', { message: 'Solo quien registró el ticket puede calificar la atención.' });
  }
  if (!['Resuelto', 'Cerrado'].includes(ticket.estado)) {
    return res.status(400).render('error', { message: 'Solo puede calificar un ticket resuelto.' });
  }
  const rating = Number(req.body.satisfaction_rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).render('error', { message: 'Seleccione una calificación entre 1 y 5.' });
  }
  if (ticket.satisfaction_rating !== null) {
    return res.status(409).render('error', { message: 'Este ticket ya cuenta con una evaluación registrada.' });
  }
  const comment = (req.body.satisfaction_comment || '').trim() || null;
  const submittedAt = new Date().toISOString();
  db.prepare('UPDATE tickets SET satisfaction_rating = ?, satisfaction_comment = ? WHERE id = ?')
    .run(rating, comment, ticket.id);
  db.prepare('INSERT INTO satisfaction_surveys(ticket_id,user_id,rating,comment,submitted_at) VALUES(?,?,?,?,?)')
    .run(ticket.id, req.session.user.id, rating, comment, submittedAt);
  db.prepare('INSERT INTO ticket_log (ticket_id, fecha, usuario, accion, detalle) VALUES (?,?,?,?,?)')
    .run(ticket.id, new Date().toISOString(), req.session.user.nombre, 'Encuesta de satisfacción', `Calificación: ${rating}/5`);
  res.redirect('/tickets/' + ticket.id);
});

router.post('/:id/cerrar', perm.require('tickets.close'), (req, res) => {
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(req.params.id);
  if (!ticket) return res.status(404).render('error', { message: 'Ticket no encontrado.' });
  if (ticket.estado !== 'Resuelto') return res.status(409).render('error', { message: 'Solo se pueden cerrar tickets previamente resueltos.' });
  const now = new Date().toISOString();
  db.prepare(`UPDATE tickets SET estado = 'Cerrado', closed_at = ? WHERE id = ?`).run(now, ticket.id);
  db.prepare(`INSERT INTO ticket_log (ticket_id, fecha, usuario, accion, detalle) VALUES (?,?,?,?,?)`)
    .run(ticket.id, now, req.session.user.nombre, 'Cierre', 'Validado por el usuario y cerrado');
  res.redirect('/tickets/' + ticket.id);
});

module.exports = router;
