const express = require('express');
const { db } = require('../lib/db');
const { slaStatus } = require('../lib/sla');
const router = express.Router();

const pad = n => String(n).padStart(2, '0');
const monthStart = (y, m) => new Date(Date.UTC(y, m, 1)).toISOString();
const monthEnd = (y, m) => new Date(Date.UTC(y, m + 1, 1)).toISOString();
const hoursBetween = (a, b) => a && b ? Math.max(0, (new Date(b) - new Date(a)) / 3600000) : null;

router.get('/', (req, res) => {
  const now = new Date();
  const year = /^\d{4}$/.test(req.query.year || '') ? Number(req.query.year) : now.getFullYear();
  const month = /^\d{1,2}$/.test(req.query.month || '') && Number(req.query.month) >= 1 && Number(req.query.month) <= 12 ? Number(req.query.month) : now.getMonth() + 1;
  const start = monthStart(year, month - 1), end = monthEnd(year, month);
  const tickets = db.prepare('SELECT * FROM tickets').all();
  const total = tickets.length;
  const abiertos = tickets.filter(t => ['Abierto','Asignado','Escalado'].includes(t.estado)).length;
  const resueltos = tickets.filter(t => ['Resuelto','Cerrado'].includes(t.estado)).length;
  const cerrados = tickets.filter(t => t.estado === 'Cerrado').length;
  const inMonth = (field) => tickets.filter(t => t[field] && t[field] >= start && t[field] < end);
  const monthCreated = inMonth('created_at'), monthResolved = inMonth('resolved_at');
  const monthClosed = inMonth('closed_at');
  const completed = tickets.filter(t => t.resolved_at || t.closed_at);
  const onTime = completed.filter(t => slaStatus(t).code !== 'rojo').length;
  const pctSLA = completed.length ? Math.round(onTime / completed.length * 100) : null;
  const mttrValues = completed.map(t => hoursBetween(t.created_at, t.resolved_at || t.closed_at)).filter(v => v !== null);
  const mttrHoras = mttrValues.length ? mttrValues.reduce((a,b)=>a+b,0)/mttrValues.length : null;

  const satisfaction = db.prepare(`SELECT COUNT(*) encuestas, ROUND(AVG(rating),2) promedio,
    ROUND(100.0 * SUM(CASE WHEN rating >= 4 THEN 1 ELSE 0 END) / NULLIF(COUNT(*),0),1) porcentaje
    FROM satisfaction_surveys WHERE submitted_at >= ? AND submitted_at < ?`).get(start,end);
  const allSatisfaction = db.prepare(`SELECT COUNT(*) encuestas, ROUND(AVG(rating),2) promedio,
    ROUND(100.0 * SUM(CASE WHEN rating >= 4 THEN 1 ELSE 0 END) / NULLIF(COUNT(*),0),1) porcentaje
    FROM satisfaction_surveys`).get();
  const problems = db.prepare('SELECT * FROM problems').all();
  const problemasAbiertos = problems.filter(p => ['Abierto','En análisis','Error Conocido'].includes(p.estado)).length;
  const problemasAnalisis = problems.filter(p => p.estado === 'En análisis').length;
  const problemasCerrados = problems.filter(p => p.estado === 'Cerrado').length;
  const problemasMes = problems.filter(p => p.closed_at && p.closed_at >= start && p.closed_at < end).length;

  const monthly = [];
  for (let m=0; m<12; m++) {
    const a=monthStart(year,m), b=monthEnd(year,m);
    const created = db.prepare('SELECT COUNT(*) n FROM tickets WHERE created_at>=? AND created_at<?').get(a,b).n;
    const resolved = db.prepare('SELECT COUNT(*) n FROM tickets WHERE resolved_at>=? AND resolved_at<?').get(a,b).n;
    const closedProblems = db.prepare("SELECT COUNT(*) n FROM problems WHERE estado='Cerrado' AND closed_at>=? AND closed_at<?").get(a,b).n;
    const sat = db.prepare(`SELECT COUNT(*) n, ROUND(AVG(rating),2) avg FROM satisfaction_surveys WHERE submitted_at>=? AND submitted_at<?`).get(a,b);
    const duration = db.prepare(`SELECT AVG((julianday(COALESCE(resolved_at,closed_at))-julianday(created_at))*24) avg
      FROM tickets WHERE COALESCE(resolved_at,closed_at)>=? AND COALESCE(resolved_at,closed_at)<?`).get(a,b).avg;
    monthly.push({ label:new Date(Date.UTC(year,m,1)).toLocaleDateString('es-PE',{month:'short',timeZone:'UTC'}), month:m+1,
      creados:created,resueltos:resolved,problemas:closedProblems,satisfaccion:sat.n ? Number(sat.avg) : null,
      mttr:duration===null ? null : Number(duration.toFixed(1)) });
  }
  const porPrioridad = Object.fromEntries(['P1','P2','P3','P4'].map(p=>[p,tickets.filter(t=>t.prioridad===p).length]));
  const porCategoria = {};
  tickets.forEach(t=>porCategoria[t.categoria]=(porCategoria[t.categoria]||0)+1);
  const porCI = db.prepare(`SELECT cis.codigo,cis.nombre,COUNT(tickets.id) fallas FROM cis
    LEFT JOIN tickets ON tickets.ci_id=cis.id GROUP BY cis.id ORDER BY fallas DESC`).all();
  const recurrentes = porCI.filter(c=>c.fallas>1).length;
  const kbCount = db.prepare('SELECT COUNT(*) n FROM kb_articles').get().n;
  const pendientes = tickets.filter(t=>!['Resuelto','Cerrado'].includes(t.estado));
  const overdue = pendientes.filter(t=>new Date(t.resolution_due_at)<now).length;

  const surveyHistory = db.prepare(`SELECT s.submitted_at,t.codigo,u.nombre,s.rating,s.comment
    FROM satisfaction_surveys s JOIN tickets t ON t.id=s.ticket_id LEFT JOIN users u ON u.id=s.user_id
    ORDER BY s.submitted_at DESC LIMIT 12`).all();
  const team = db.prepare(`SELECT u.id,u.nombre,u.rol,u.area,
    COUNT(t.id) asignados,
    SUM(CASE WHEN t.estado IN ('Resuelto','Cerrado') THEN 1 ELSE 0 END) resueltos,
    SUM(CASE WHEN t.id IS NOT NULL AND t.estado NOT IN ('Resuelto','Cerrado') THEN 1 ELSE 0 END) pendientes,
    AVG(CASE WHEN t.resolved_at IS NOT NULL THEN (julianday(t.resolved_at)-julianday(t.created_at))*24 END) mttr,
    SUM(CASE WHEN t.resolved_at IS NOT NULL OR t.closed_at IS NOT NULL THEN
      CASE WHEN julianday(COALESCE(t.resolved_at,t.closed_at)) <= julianday(t.resolution_due_at) THEN 1 ELSE 0 END ELSE 0 END) sla_ok,
    SUM(CASE WHEN t.resolved_at IS NOT NULL OR t.closed_at IS NOT NULL THEN 1 ELSE 0 END) sla_total
    FROM users u LEFT JOIN tickets t ON t.asignado_a=u.id
    WHERE u.rol IN ('service_desk','n2','especialista_seguridad')
    GROUP BY u.id ORDER BY u.nombre`).all().map(t=>({...t,mttr:t.mttr===null?null:Number(t.mttr.toFixed(1)),
      sla:t.sla_total?Math.round(t.sla_ok/t.sla_total*100):null}));
  res.render('dashboard',{kpi:{total,abiertos,resueltos,cerrados,pctSLA,mttrHoras:mttrHoras===null?null:mttrHoras.toFixed(1),
    monthCreated:monthCreated.length,monthResolved:monthResolved.length,monthClosed:monthClosed.length,
    monthProblems:problemasMes,overdue,problemasAbiertos,problemasAnalisis,problemasCerrados,
    satisfaction,allSatisfaction,monthly,porPrioridad,porCategoria,porCI,recurrentes,kbCount,team,surveyHistory,
    pendientes:pendientes.length,selected:{year,month},years:Array.from({length:6},(_,i)=>now.getFullYear()-i)}});
});

module.exports=router;
