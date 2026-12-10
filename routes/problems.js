const express = require('express');
const { db } = require('../lib/db');
const perm = require('../lib/permissions');
const router = express.Router();

router.get('/', (req, res) => {
  const {estado}=req.query;
  let sql=`SELECT p.*,(SELECT COUNT(*) FROM problem_tickets pt WHERE pt.problem_id=p.id) AS incidentes
    FROM problems p WHERE 1=1`; const args=[];
  if(estado){sql+=' AND p.estado=?';args.push(estado);}
  sql+=' ORDER BY p.created_at DESC';
  const problems=db.prepare(sql).all(...args);
  const resumen=db.prepare(`SELECT estado,COUNT(*) n FROM problems GROUP BY estado`).all();
  res.render('problems/list',{problems,estado,resumen});
});

router.get('/nuevo', perm.require('problems.write'), (req, res) => {
  const tickets = db.prepare(`SELECT * FROM tickets WHERE tipo = 'incidente' ORDER BY created_at DESC`).all();
  res.render('problems/new', { tickets });
});

function nextCode() {
  const row = db.prepare(`SELECT codigo FROM problems ORDER BY id DESC LIMIT 1`).get();
  const n = row ? parseInt(row.codigo.split('-')[1], 10) + 1 : 1;
  return 'PRB-' + String(n).padStart(3, '0');
}

router.post('/', perm.require('problems.write'), (req, res) => {
  const { titulo, descripcion, ticket_ids, why1, why2, why3, why4, why5, causa_raiz, accion_correctiva } = req.body;
  const codigo = nextCode();
  const info = db.prepare(`INSERT INTO problems (codigo, titulo, descripcion, why1, why2, why3, why4, why5, causa_raiz, accion_correctiva, estado, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?, 'En análisis', ?)`)
    .run(codigo, titulo, descripcion, why1, why2, why3, why4, why5, causa_raiz, accion_correctiva, new Date().toISOString());
  const problemId = Number(info.lastInsertRowid);
  db.prepare('INSERT INTO problem_log(problem_id,fecha,usuario,accion,detalle) VALUES(?,?,?,?,?)')
    .run(problemId,new Date().toISOString(),req.session.user.nombre,'Registro','Problema creado y análisis de causa raíz iniciado');
  const ids = [].concat(ticket_ids || []);
  for (const tid of ids) {
    db.prepare(`INSERT OR IGNORE INTO problem_tickets (problem_id, ticket_id) VALUES (?,?)`).run(problemId, tid);
  }
  res.redirect('/problems/' + problemId);
});

router.get('/:id', (req, res) => {
  const problem = db.prepare('SELECT * FROM problems WHERE id = ?').get(req.params.id);
  if (!problem) return res.status(404).render('error', { message: 'Problema no encontrado.' });
  const tickets = db.prepare(`
    SELECT tickets.* FROM tickets
    JOIN problem_tickets ON problem_tickets.ticket_id = tickets.id
    WHERE problem_tickets.problem_id = ?`).all(problem.id);
  const history = db.prepare('SELECT * FROM problem_log WHERE problem_id=? ORDER BY fecha').all(problem.id);
  const kb = problem.kb_id ? db.prepare('SELECT * FROM kb_articles WHERE id = ?').get(problem.kb_id) : null;
  res.render('problems/detail', { problem, tickets, kb, history });
});

router.post('/:id/estado', perm.require('problems.write'), (req, res) => {
  const { estado } = req.body;
  if (!['Abierto','En análisis','Error Conocido','Cerrado'].includes(estado)) return res.status(400).render('error',{message:'Estado de problema no válido.'});
  const problem=db.prepare('SELECT * FROM problems WHERE id=?').get(req.params.id);
  if(!problem) return res.status(404).render('error',{message:'Problema no encontrado.'});
  const now=new Date().toISOString(), closedAt=estado==='Cerrado'?(problem.closed_at||now):null;
  db.prepare('UPDATE problems SET estado=?,closed_at=? WHERE id=?').run(estado,closedAt,problem.id);
  db.prepare('INSERT INTO problem_log(problem_id,fecha,usuario,accion,detalle) VALUES(?,?,?,?,?)')
    .run(problem.id,now,req.session.user.nombre,'Cambio de estado',`${problem.estado} → ${estado}`);
  res.redirect('/problems/' + problem.id);
});

module.exports = router;
