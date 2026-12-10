const express = require('express');
const { db } = require('../lib/db');
const perm = require('../lib/permissions');
const { makeKey } = require('../lib/kbkey');
const { nextKbCode } = require('../lib/kbauto');
const { CATEGORIAS, CLASIFICACIONES, CLASIFICACIONES_MANUALES } = require('../lib/catalogos');
const router = express.Router();

// Listado agrupado por categoría. Filtros: texto, origen (automático/manual), clasificación y pendientes de revisión.
router.get('/', (req, res) => {
  const { q, origen, clasificacion, pendientes } = req.query;
  let sql = 'SELECT * FROM kb_articles WHERE 1=1';
  const params = [];
  if (q) { const like = `%${q}%`; sql += ' AND (titulo LIKE ? OR sintomas LIKE ? OR categoria LIKE ? OR solucion LIKE ?)'; params.push(like, like, like, like); }
  if (['automatico', 'manual'].includes(origen)) { sql += ' AND origen = ?'; params.push(origen); }
  if (CLASIFICACIONES.includes(clasificacion)) { sql += ' AND clasificacion = ?'; params.push(clasificacion); }
  if (pendientes === '1') sql += ' AND revisado = 0';
  sql += ' ORDER BY categoria, ocurrencias DESC, id DESC';
  const articles = db.prepare(sql).all(...params);
  const orden = [...CATEGORIAS, ...[...new Set(articles.map(a => a.categoria))].filter(c => !CATEGORIAS.includes(c))];
  const grupos = orden.map(c => ({ categoria: c, items: articles.filter(a => a.categoria === c) })).filter(g => g.items.length);
  const resumen = db.prepare(`SELECT COUNT(*) total,
      SUM(CASE WHEN origen='automatico' THEN 1 ELSE 0 END) automaticos,
      SUM(CASE WHEN origen='manual' THEN 1 ELSE 0 END) manuales,
      SUM(CASE WHEN revisado=0 THEN 1 ELSE 0 END) pendientes FROM kb_articles`).get();
  res.render('kb/list', { grupos, total: articles.length, resumen, q: q || '', filtros: { origen, clasificacion, pendientes } });
});

function incidentesSinKb() {
  return db.prepare(`SELECT id, codigo, titulo FROM tickets WHERE tipo='incidente' AND estado IN ('Resuelto','Cerrado')
    AND id NOT IN (SELECT ticket_id FROM kb_tickets) ORDER BY id DESC`).all();
}
function renderForm(res, status, { article, error, edit }) {
  res.status(status).render('kb/form', {
    article, error: error || null, edit: !!edit, categorias: CATEGORIAS,
    clasificaciones: edit ? CLASIFICACIONES : CLASIFICACIONES_MANUALES,
    incidentes: edit ? [] : incidentesSinKb(),
  });
}
const VACIO = { titulo: '', categoria: CATEGORIAS[0], sintomas: '', causa: '', solucion: '', prevencion: '', relacionado: '', clasificacion: 'Nueva', ticket_id: '' };

// Registro manual de incidencias nuevas o excepcionales. Con ?ticket=ID se precarga desde un incidente.
router.get('/nuevo', perm.require('kb.write'), (req, res) => {
  const article = { ...VACIO };
  const t = req.query.ticket ? db.prepare("SELECT * FROM tickets WHERE id = ? AND tipo='incidente'").get(req.query.ticket) : null;
  if (t) Object.assign(article, { titulo: t.titulo, categoria: t.categoria, sintomas: t.descripcion, solucion: t.solucion || '', ticket_id: String(t.id), relacionado: t.codigo });
  renderForm(res, 200, { article });
});

function validar(b, { edit }) {
  const campos = ['titulo', 'sintomas', 'causa', 'solucion'];
  for (const c of campos) if (!String(b[c] || '').trim()) return 'Complete título, síntomas, causa y solución.';
  if (!CATEGORIAS.includes(b.categoria)) return 'Categoría no válida.';
  if (!(edit ? CLASIFICACIONES : CLASIFICACIONES_MANUALES).includes(b.clasificacion)) return 'Clasificación no válida.';
  return null;
}

router.post('/', perm.require('kb.write'), (req, res) => {
  const b = { ...VACIO, ...req.body };
  const error = validar(b, { edit: false });
  if (error) return renderForm(res, 400, { article: b, error });
  const clave = makeKey(b.categoria, b.titulo);
  const dup = db.prepare('SELECT codigo FROM kb_articles WHERE clave = ?').get(clave);
  if (dup) return renderForm(res, 409, { article: b, error: `Ya existe ${dup.codigo} para esta incidencia. Edítelo en lugar de crear un duplicado.` });
  let ticket = null;
  if (b.ticket_id) {
    ticket = db.prepare("SELECT * FROM tickets WHERE id = ? AND tipo='incidente'").get(b.ticket_id);
    if (!ticket) return renderForm(res, 400, { article: b, error: 'Incidente no válido.' });
    if (db.prepare('SELECT 1 FROM kb_tickets WHERE ticket_id = ?').get(ticket.id)) return renderForm(res, 409, { article: b, error: 'Ese incidente ya está vinculado a un artículo.' });
  }
  const now = new Date().toISOString();
  const codigo = nextKbCode();
  const info = db.prepare(`INSERT INTO kb_articles (codigo, titulo, categoria, sintomas, causa, solucion, prevencion, relacionado, created_at,
      origen, clasificacion, revisado, ocurrencias, ultima_ocurrencia, clave, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?, 'manual', ?, 1, ?, ?, ?, ?)`)
    .run(codigo, b.titulo.trim(), b.categoria, b.sintomas.trim(), b.causa.trim(), b.solucion.trim(), (b.prevencion || '').trim() || null,
      (b.relacionado || '').trim() || null, now, b.clasificacion, ticket ? 1 : 0, now, clave, now);
  const id = Number(info.lastInsertRowid);
  if (ticket) {
    db.prepare('INSERT INTO kb_tickets (kb_id, ticket_id, fecha, accion, solucion_aplicada) VALUES (?,?,?,?,?)').run(id, ticket.id, now, 'manual', b.solucion.trim());
    db.prepare('INSERT INTO ticket_log (ticket_id, fecha, usuario, accion, detalle) VALUES (?,?,?,?,?)')
      .run(ticket.id, now, req.session.user.nombre, 'Base de Conocimiento', `Registrado manualmente en ${codigo} como incidencia ${b.clasificacion.toLowerCase()}`);
  }
  res.redirect('/kb/' + id);
});

router.get('/:id/editar', perm.require('kb.write'), (req, res) => {
  const article = db.prepare('SELECT * FROM kb_articles WHERE id = ?').get(req.params.id);
  if (!article) return res.status(404).render('error', { message: 'Artículo no encontrado.' });
  renderForm(res, 200, { article, edit: true });
});

router.post('/:id/editar', perm.require('kb.write'), (req, res) => {
  const actual = db.prepare('SELECT * FROM kb_articles WHERE id = ?').get(req.params.id);
  if (!actual) return res.status(404).render('error', { message: 'Artículo no encontrado.' });
  const b = { ...actual, ...req.body };
  const error = validar(b, { edit: true });
  if (error) return renderForm(res, 400, { article: { ...b, id: actual.id, codigo: actual.codigo }, error, edit: true });
  const clave = makeKey(b.categoria, b.titulo);
  const dup = db.prepare('SELECT codigo FROM kb_articles WHERE clave = ? AND id != ?').get(clave, actual.id);
  if (dup) return renderForm(res, 409, { article: { ...b, id: actual.id, codigo: actual.codigo }, error: `Ya existe ${dup.codigo} con ese título y categoría.`, edit: true });
  db.prepare(`UPDATE kb_articles SET titulo=?, categoria=?, sintomas=?, causa=?, solucion=?, prevencion=?, relacionado=?, clasificacion=?, revisado=1, clave=?, updated_at=? WHERE id=?`)
    .run(b.titulo.trim(), b.categoria, b.sintomas.trim(), b.causa.trim(), b.solucion.trim(), (b.prevencion || '').trim() || null,
      (b.relacionado || '').trim() || null, b.clasificacion, clave, new Date().toISOString(), actual.id);
  res.redirect('/kb/' + actual.id);
});

router.post('/:id/revisar', perm.require('kb.write'), (req, res) => {
  const a = db.prepare('SELECT id FROM kb_articles WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).render('error', { message: 'Artículo no encontrado.' });
  db.prepare('UPDATE kb_articles SET revisado = 1, updated_at = ? WHERE id = ?').run(new Date().toISOString(), a.id);
  res.redirect('/kb/' + a.id);
});

router.get('/:id', (req, res) => {
  const article = db.prepare('SELECT * FROM kb_articles WHERE id = ?').get(req.params.id);
  if (!article) return res.status(404).render('error', { message: 'Artículo no encontrado.' });
  const historial = db.prepare(`SELECT kt.fecha, kt.accion, kt.solucion_aplicada, t.id ticket_id, t.codigo, t.titulo, t.prioridad
    FROM kb_tickets kt JOIN tickets t ON t.id = kt.ticket_id WHERE kt.kb_id = ? ORDER BY kt.fecha DESC`).all(article.id);
  res.render('kb/detail', { article, historial });
});

module.exports = router;
