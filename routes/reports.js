const express=require('express');
const {db}=require('../lib/db');
const {slaStatus}=require('../lib/sla');
const router=express.Router();
const q=(v)=>'"'+String(v??'').replace(/"/g,'""')+'"';
function csv(res,name,headers,rows){
  const body='\uFEFF'+[headers,...rows].map(r=>r.map(q).join(';')).join('\r\n');
  res.setHeader('Content-Type','text/csv; charset=utf-8');
  res.setHeader('Content-Disposition',`attachment; filename="${name}"`);
  res.send(body);
}
router.get('/tickets.csv',(req,res)=>{
 const y=Number(req.query.year)||new Date().getFullYear(),m=Number(req.query.month)||new Date().getMonth()+1;
 const start=`${y}-${String(m).padStart(2,'0')}-01`,end=new Date(y,m,1).toISOString().slice(0,10);
 const rows=db.prepare(`SELECT t.codigo,t.tipo,t.titulo,t.categoria,t.prioridad,t.estado,t.created_at,t.resolved_at,t.closed_at,u.nombre tecnico
 FROM tickets t LEFT JOIN users u ON u.id=t.asignado_a WHERE date(t.created_at)>=date(?) AND date(t.created_at)<date(?) ORDER BY t.created_at`).all(start,end);
 csv(res,`tickets-${y}-${String(m).padStart(2,'0')}.csv`,['Código','Tipo','Título','Categoría','Prioridad','Estado','Creado','Resuelto','Cerrado','Técnico'],rows.map(t=>Object.values(t)));
});
router.get('/problems.csv',(req,res)=>{
 const rows=db.prepare(`SELECT p.codigo,p.titulo,p.estado,p.causa_raiz,p.accion_correctiva,p.created_at,p.closed_at,
 (SELECT COUNT(*) FROM problem_tickets pt WHERE pt.problem_id=p.id) incidentes FROM problems p ORDER BY p.created_at`).all();
 csv(res,'reporte-problemas.csv',['Código','Título','Estado','Causa raíz','Acción correctiva','Creado','Cerrado','Incidentes vinculados'],rows.map(x=>Object.values(x)));
});
router.get('/satisfaction.csv',(req,res)=>{
 const rows=db.prepare(`SELECT s.submitted_at,t.codigo,u.nombre,s.rating,s.comment FROM satisfaction_surveys s
 JOIN tickets t ON t.id=s.ticket_id LEFT JOIN users u ON u.id=s.user_id ORDER BY s.submitted_at`).all();
 csv(res,'reporte-satisfaccion.csv',['Fecha','Ticket','Usuario','Calificación','Comentario'],rows.map(x=>Object.values(x)));
});
router.get('/sla.csv',(req,res)=>{
 const rows=db.prepare(`SELECT t.codigo,t.prioridad,t.estado,t.created_at,t.response_due_at,t.responded_at,t.resolution_due_at,
 COALESCE(t.resolved_at,t.closed_at) fecha_resolucion,u.nombre tecnico FROM tickets t LEFT JOIN users u ON u.id=t.asignado_a ORDER BY t.created_at`).all();
 csv(res,'reporte-sla.csv',['Ticket','Prioridad','Estado','Creado','Límite respuesta','Respondido','Límite resolución','Resuelto','Técnico','Resultado SLA'],
 rows.map(t=>[t.codigo,t.prioridad,t.estado,t.created_at,t.response_due_at,t.responded_at,t.resolution_due_at,t.fecha_resolucion,t.tecnico,
 t.fecha_resolucion?(new Date(t.fecha_resolucion)<=new Date(t.resolution_due_at)?'Cumplido':'Incumplido'):slaStatus(t).label]));
});
router.get('/team.csv',(req,res)=>{
 const rows=db.prepare(`SELECT u.nombre,u.area,COUNT(t.id) asignados,
 SUM(CASE WHEN t.estado IN ('Resuelto','Cerrado') THEN 1 ELSE 0 END) resueltos,
 SUM(CASE WHEN t.id IS NOT NULL AND t.estado NOT IN ('Resuelto','Cerrado') THEN 1 ELSE 0 END) pendientes,
 ROUND(AVG(CASE WHEN t.resolved_at IS NOT NULL THEN (julianday(t.resolved_at)-julianday(t.created_at))*24 END),2) mttr
 FROM users u LEFT JOIN tickets t ON t.asignado_a=u.id WHERE u.rol IN ('service_desk','n2','especialista_seguridad') GROUP BY u.id ORDER BY u.nombre`).all();
 csv(res,'rendimiento-equipo.csv',['Técnico','Área','Asignados','Resueltos','Pendientes','MTTR horas'],rows.map(x=>Object.values(x)));
});
// PDF sencillo generado localmente, sin datos externos ni dependencias adicionales.
function makePdf(lines){
 const clean=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7E]/g,'').replace(/([\\()])/g,'\\$1');
 const pages=[]; for(let i=0;i<lines.length;i+=48) pages.push(lines.slice(i,i+48));
 if(!pages.length) pages.push(['Sin registros para el reporte seleccionado.']);
 const objects=[];
 objects[1]='<< /Type /Catalog /Pages 2 0 R >>';
 objects[2]='';
 objects[3]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
 const kids=[];
 pages.forEach((page,i)=>{
   const contentId=4+i*2,pageId=5+i*2;kids.push(`${pageId} 0 R`);
   const stream='BT /F1 10 Tf 42 800 Td 14 TL '+page.map((line,j)=>(j?'T* ':'')+'('+clean(line).slice(0,115)+') Tj').join(' ')+' ET';
   objects[contentId]=`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`;
   objects[pageId]=`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`;
 });
 objects[2]=`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`;
 let pdf='%PDF-1.4\n',offsets=[0];
 for(let i=1;i<objects.length;i++){offsets[i]=Buffer.byteLength(pdf);pdf+=`${i} 0 obj\n${objects[i]}\nendobj\n`;}
 const xref=Buffer.byteLength(pdf);
 pdf+=`xref\n0 ${objects.length}\n0000000000 65535 f \n`;
 for(let i=1;i<objects.length;i++) pdf+=String(offsets[i]).padStart(10,'0')+' 00000 n \n';
 pdf+=`trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
 return Buffer.from(pdf,'binary');
}
router.get('/pdf',(req,res)=>{
 const y=Number(req.query.year)||new Date().getFullYear(),m=Number(req.query.month)||new Date().getMonth()+1;
 const start=`${y}-${String(m).padStart(2,'0')}-01`,end=new Date(y,m,1).toISOString().slice(0,10);
 const type=['tickets','problems','satisfaction','sla','team'].includes(req.query.type)?req.query.type:'monthly';
 let lines=['SGSTI-INDRA | REPORTE DE GESTION DE SERVICIOS TI',`Tipo: ${type.toUpperCase()}`,`Periodo de referencia: ${String(m).padStart(2,'0')}/${y}`,'',''];
 if(type==='tickets'){
   const rows=db.prepare(`SELECT t.codigo,t.estado,t.prioridad,t.titulo,u.nombre tecnico FROM tickets t LEFT JOIN users u ON u.id=t.asignado_a WHERE date(t.created_at)>=date(?) AND date(t.created_at)<date(?) ORDER BY t.created_at`).all(start,end);
   lines.push('TICKETS REGISTRADOS EN EL PERIODO',`Total: ${rows.length}`,'');
   rows.forEach(t=>lines.push(`${t.codigo} | ${t.estado} | ${t.prioridad} | ${t.tecnico||'Sin asignar'} | ${t.titulo}`));
 }else if(type==='problems'){
   const rows=db.prepare('SELECT codigo,estado,titulo,causa_raiz FROM problems ORDER BY created_at DESC').all();
   lines.push('REGISTRO DE PROBLEMAS',`Total: ${rows.length}`,'');
   rows.forEach(t=>lines.push(`${t.codigo} | ${t.estado} | ${t.titulo}`,`Causa raiz: ${t.causa_raiz||'Pendiente'}`,''));
 }else if(type==='satisfaction'){
   const rows=db.prepare(`SELECT s.submitted_at,t.codigo,s.rating,s.comment FROM satisfaction_surveys s JOIN tickets t ON t.id=s.ticket_id ORDER BY s.submitted_at DESC`).all();
   const avg=db.prepare('SELECT COUNT(*) n,ROUND(AVG(rating),2) avg FROM satisfaction_surveys').get();
   lines.push(`Evaluaciones: ${avg.n}`,`Promedio: ${avg.n?avg.avg+'/5':'N/D'}`,'HISTORIAL');
   rows.forEach(t=>lines.push(`${t.submitted_at} | ${t.codigo} | ${t.rating}/5 | ${t.comment||''}`));
 }else if(type==='sla'){
   const rows=db.prepare(`SELECT t.codigo,t.prioridad,t.estado,t.resolution_due_at,COALESCE(t.resolved_at,t.closed_at) finalizado FROM tickets t ORDER BY t.created_at DESC`).all();
   lines.push('CUMPLIMIENTO DE SLA',`Tickets evaluados: ${rows.filter(t=>t.finalizado).length}`,'');
   rows.forEach(t=>lines.push(`${t.codigo} | ${t.prioridad} | ${t.estado} | ${t.finalizado?(new Date(t.finalizado)<=new Date(t.resolution_due_at)?'Cumplido':'Incumplido'):'Pendiente'}`));
 }else if(type==='team'){
   const rows=db.prepare(`SELECT u.nombre,COUNT(t.id) asignados,SUM(CASE WHEN t.estado IN ('Resuelto','Cerrado') THEN 1 ELSE 0 END) resueltos,
   SUM(CASE WHEN t.id IS NOT NULL AND t.estado NOT IN ('Resuelto','Cerrado') THEN 1 ELSE 0 END) pendientes,
   ROUND(AVG(CASE WHEN t.resolved_at IS NOT NULL THEN (julianday(t.resolved_at)-julianday(t.created_at))*24 END),2) mttr
   FROM users u LEFT JOIN tickets t ON t.asignado_a=u.id WHERE u.rol IN ('service_desk','n2','especialista_seguridad') GROUP BY u.id ORDER BY u.nombre`).all();
   lines.push('RENDIMIENTO DEL EQUIPO');
   rows.forEach(t=>lines.push(`${t.nombre} | Asignados: ${t.asignados||0} | Resueltos: ${t.resueltos||0} | Pendientes: ${t.pendientes||0} | MTTR h: ${t.mttr??'N/D'}`));
 }else{
   const total=db.prepare('SELECT COUNT(*) n FROM tickets WHERE date(created_at)>=date(?) AND date(created_at)<date(?)').get(start,end).n;
   const solved=db.prepare('SELECT COUNT(*) n FROM tickets WHERE date(resolved_at)>=date(?) AND date(resolved_at)<date(?)').get(start,end).n;
   const probs=db.prepare("SELECT COUNT(*) n FROM problems WHERE estado='Cerrado' AND date(closed_at)>=date(?) AND date(closed_at)<date(?)").get(start,end).n;
   const sat=db.prepare('SELECT COUNT(*) n,ROUND(AVG(rating),2) avg FROM satisfaction_surveys WHERE date(submitted_at)>=date(?) AND date(submitted_at)<date(?)').get(start,end);
   const resolved=db.prepare("SELECT COUNT(*) n FROM tickets WHERE COALESCE(resolved_at,closed_at)>=? AND COALESCE(resolved_at,closed_at)<?").get(start,end).n;
   lines.push('RESUMEN MENSUAL',`Tickets generados: ${total}`,`Tickets resueltos: ${solved}`,`Problemas cerrados: ${probs}`,
    `Evaluaciones: ${sat.n}`,`Promedio de satisfaccion: ${sat.n?sat.avg+'/5':'N/D'}`,`Tickets finalizados para SLA: ${resolved}`,
    '','Los valores se obtienen de los registros almacenados en la base de datos.');
 }
 const data=makePdf(lines);
 res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition',`attachment; filename="SGSTI-INDRA-${type}-${y}-${m}.pdf"`);res.send(data);
});
module.exports=router;
