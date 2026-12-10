// Pruebas funcionales automatizadas — SGSTI-INDRA (Cap. XV.1)
// Ejecutar con:  npm test
const os = require('os'); const path = require('path'); const fs = require('fs');
process.env.SGSTI_DB = path.join(os.tmpdir(), 'sgsti-test-' + Date.now() + '.db');
const test = require('node:test'); const assert = require('node:assert/strict');
require('../db/seed.js');                       // BD de prueba limpia con datos semilla
const { app } = require('../server.js');
const { computePriority, computeDueDates, slaStatus, SLA_MINUTES } = require('../lib/sla');
const { db } = require('../lib/db');

let server, base;
test.before(async () => { await new Promise(r => { server = app.listen(0, () => { base = 'http://localhost:' + server.address().port; r(); }); }); });
test.after(() => { server.close(); try { fs.unlinkSync(process.env.SGSTI_DB); } catch {} });

const encode = (o) => { const u = new URLSearchParams(); for (const [k, v] of Object.entries(o)) [].concat(v).forEach(x => u.append(k, x)); return u.toString(); };
class Client {
  constructor() { this.cookie = ''; }
  async req(method, url, body) {
    const res = await fetch(base + url, { method, redirect: 'manual',
      headers: { cookie: this.cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: body ? encode(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  }
  get(u) { return this.req('GET', u); } post(u, b) { return this.req('POST', u, b); }
  async login(u, p) { return this.post('/login', { usuario: u, password: p }); }
}
const newTicket = (c, o = {}) => c.post('/tickets', { tipo: 'incidente', titulo: 'Ticket de prueba', descripcion: 'desc', categoria: 'Red', ci_id: '', impacto: 'Alto', urgencia: 'Alta', ...o });
const idFrom = (loc) => loc.split('/').pop();

test('CP01 Autenticación: credenciales válidas e inválidas', async () => {
  const c = new Client();
  const bad = await c.login('david', 'incorrecta');
  assert.equal(bad.status, 200); assert.match(bad.text, /incorrectos/);
  const ok = await c.login('david', 'david123');
  assert.equal(ok.status, 302); assert.equal(ok.location, '/');
});

test('CP02 RF01/RF02 Registrar y categorizar un incidente', async () => {
  const c = new Client(); await c.login('david', 'david123');
  const r = await newTicket(c, { categoria: 'Seguridad', titulo: 'Intento de intrusión' });
  assert.equal(r.status, 302); assert.match(r.location, /^\/tickets\/\d+$/);
  const d = await c.get(r.location);
  assert.match(d.text, /INC-\d{5}/); assert.match(d.text, /Seguridad/);
});

test('CP03 RF03 Prioridad automática: las 9 combinaciones Impacto x Urgencia', () => {
  const esperado = { Alto: { Alta: 'P1', Media: 'P1', Baja: 'P2' }, Medio: { Alta: 'P1', Media: 'P2', Baja: 'P3' }, Bajo: { Alta: 'P2', Media: 'P3', Baja: 'P4' } };
  for (const i of Object.keys(esperado)) for (const u of Object.keys(esperado[i])) assert.equal(computePriority(i, u), esperado[i][u], `${i}/${u}`);
});

test('CP04 Tiempos límite del SLA por prioridad (15/120, 30/240, 60/480, 240/1440 min)', () => {
  const t0 = new Date('2026-11-10T10:00:00Z');
  const exp = { P1: [15, 120], P2: [30, 240], P3: [60, 480], P4: [240, 1440] };
  for (const [p, [resp, reso]] of Object.entries(exp)) {
    const d = computeDueDates(p, t0);
    assert.equal(new Date(d.response_due_at) - t0, resp * 60000);
    assert.equal(new Date(d.resolution_due_at) - t0, reso * 60000);
  }
});

test('CP05 RF07 Semáforo SLA: Dentro / Próximo a vencer / Incumplido', () => {
  const created = new Date('2026-11-10T10:00:00Z');
  const t = { created_at: created.toISOString(), resolution_due_at: new Date(created.getTime() + 120 * 60000).toISOString() }; // P1: 2 h
  assert.equal(slaStatus(t, new Date(created.getTime() + 30 * 60000)).code, 'verde');
  assert.equal(slaStatus(t, new Date(created.getTime() + 100 * 60000)).code, 'ambar');   // resta < 25 %
  assert.equal(slaStatus(t, new Date(created.getTime() + 130 * 60000)).code, 'rojo');
  assert.equal(slaStatus({ ...t, resolved_at: new Date(created.getTime() + 90 * 60000).toISOString() }).code, 'verde');
  assert.equal(slaStatus({ ...t, resolved_at: new Date(created.getTime() + 150 * 60000).toISOString() }).code, 'rojo');
});

test('CP06 RF04 Asignar técnico', async () => {
  const c = new Client(); await c.login('david', 'david123');
  const id = idFrom((await newTicket(c)).location);
  const cord = db.prepare("SELECT id FROM users WHERE usuario='ccordero'").get().id;
  await c.post(`/tickets/${id}/asignar`, { tecnico_id: cord });
  const t = db.prepare('SELECT * FROM tickets WHERE id=?').get(id);
  assert.equal(t.estado, 'Asignado'); assert.equal(t.asignado_a, cord); assert.ok(t.responded_at);
});

test('CP07 RF05 Escalar a N2 / Especialista con registro en bitácora', async () => {
  const c = new Client(); await c.login('david', 'david123');
  const id = idFrom((await newTicket(c)).location);
  await c.post(`/tickets/${id}/escalar`, { nivel: 'Especialista', motivo: 'Posible ataque por IP', tecnico_id: '' });
  const t = db.prepare('SELECT * FROM tickets WHERE id=?').get(id);
  assert.equal(t.estado, 'Escalado'); assert.equal(t.nivel_actual, 'Especialista');
  const log = db.prepare("SELECT * FROM ticket_log WHERE ticket_id=? AND accion LIKE 'Escalamiento%'").get(id);
  assert.equal(log.detalle, 'Posible ataque por IP');
});

test('CP08 Ciclo completo: registrar → resolver → cerrar (con bitácora)', async () => {
  const c = new Client(); await c.login('david', 'david123');
  const id = idFrom((await newTicket(c, { impacto: 'Bajo', urgencia: 'Baja', categoria: 'Estacion' })).location);
  await c.post(`/tickets/${id}/resolver`, { solucion: 'Reinicio de adaptador de red' });
  assert.equal(db.prepare('SELECT estado FROM tickets WHERE id=?').get(id).estado, 'Resuelto');
  await c.post(`/tickets/${id}/cerrar`, {});
  const t = db.prepare('SELECT * FROM tickets WHERE id=?').get(id);
  assert.equal(t.estado, 'Cerrado'); assert.ok(t.closed_at);
  // registro + resolución + entrada automática de la KB + cierre
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ticket_log WHERE ticket_id=?').get(id).n, 4);
});

test('CP09 RF08 Registrar solicitud de servicio (código SOL-)', async () => {
  const c = new Client(); await c.login('operador', 'operador123');
  const r = await newTicket(c, { tipo: 'solicitud', categoria: 'Accesos', impacto: 'Bajo', urgencia: 'Baja', titulo: 'Restablecer contraseña' });
  const d = await c.get(r.location);
  assert.match(d.text, /SOL-\d{5}/); assert.match(d.text, /P4/);
});

test('CP10 RF06/RF09 Registrar artículo KB y consultarlo por palabra clave', async () => {
  const c = new Client(); await c.login('david', 'david123');
  const r = await c.post('/kb', { titulo: 'Escáner con líneas verticales', categoria: 'Escaner', sintomas: 'Imágenes con rayas', causa: 'Sensor sucio', solucion: 'Limpiar sensor y recalibrar', prevencion: 'Mantenimiento semanal', relacionado: '' });
  assert.equal(r.status, 302);
  const s = await c.get('/kb?q=' + encodeURIComponent('rayas'));
  assert.match(s.text, /Escáner con líneas verticales/);
  const none = await c.get('/kb?q=zzzinexistente'); assert.doesNotMatch(none.text, /Escáner con líneas verticales/);
});

test('CP11 RF11 Registrar problema con análisis de 5 Porqués y vínculo a incidentes', async () => {
  const c = new Client(); await c.login('ccordero', 'ccordero123');
  const r = await c.post('/problems', { titulo: 'Caídas recurrentes del switch', descripcion: 'Varias caídas', ticket_ids: ['1', '2'], why1: 'a', why2: 'b', why3: 'c', why4: 'd', why5: 'e', causa_raiz: 'Sin redundancia', accion_correctiva: 'RFC de redundancia' });
  assert.equal(r.status, 302);
  const id = idFrom(r.location);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM problem_tickets WHERE problem_id=?').get(id).n, 2);
});

test('CP12 RF12 Vínculo ticket ↔ CI de la CMDB e historial por activo', async () => {
  const c = new Client(); await c.login('david', 'david123');
  const ci = db.prepare("SELECT id FROM cis WHERE codigo='CI-ISP-001'").get().id;
  await newTicket(c, { ci_id: String(ci), titulo: 'Corte de enlace ISP' });
  const d = await c.get('/cmdb/' + ci);
  assert.match(d.text, /Corte de enlace ISP/);
});

test('CP13 RF10 Dashboard muestra KPI calculados desde la BD', async () => {
  const c = new Client(); await c.login('steven', 'steven123');
  const d = await c.get('/');
  assert.equal(d.status, 200);
  for (const txt of ['Cumplimiento de SLA', 'MTTR', 'Tickets por prioridad', 'chartCategoria']) assert.match(d.text, new RegExp(txt));
});

test('CP14 Roles: el usuario final solo ve sus tickets y no accede a gestión', async () => {
  const c = new Client(); await c.login('operador', 'operador123');
  assert.equal((await c.get('/')).location, '/tickets');                  // sin dashboard
  assert.equal((await c.get('/problems')).status, 403);
  assert.equal((await c.get('/cmdb')).status, 403);
  assert.equal((await c.get('/kb/nuevo')).status, 403);
  const otro = db.prepare("SELECT id FROM tickets WHERE solicitante_id != (SELECT id FROM users WHERE usuario='operador') LIMIT 1").get();
  if (otro) assert.equal((await c.get('/tickets/' + otro.id)).status, 403);
  const id = db.prepare("SELECT id FROM tickets WHERE solicitante_id=(SELECT id FROM users WHERE usuario='operador') LIMIT 1").get().id;
  assert.equal((await c.post(`/tickets/${id}/asignar`, { tecnico_id: '1' })).status, 403);
  assert.equal((await c.post(`/tickets/${id}/resolver`, { solucion: 'x' })).status, 403);
});

test('CP15 Roles: solo Service Desk y Administrador pueden cerrar tickets; sin sesión se redirige a login', async () => {
  const c = new Client(); await c.login('cfajardo', 'cfajardo123');
  const id = db.prepare("SELECT id FROM tickets WHERE estado='Resuelto' LIMIT 1").get().id;
  assert.equal((await c.post(`/tickets/${id}/cerrar`, {})).status, 403);
  const anon = new Client();
  const r = await anon.get('/tickets'); assert.equal(r.status, 302); assert.equal(r.location, '/login');
});


test('CP16 Encuesta: solo solicitante, ticket resuelto, rating válido y registro histórico', async () => {
  const owner = new Client(); await owner.login('operador','operador123');
  const created = await newTicket(owner,{titulo:'Evaluación de satisfacción',impacto:'Bajo',urgencia:'Baja'});
  const id = idFrom(created.location);
  const tech = new Client(); await tech.login('david','david123');
  assert.equal((await tech.post(`/tickets/${id}/resolver`,{solucion:'Servicio restablecido'})).status,302);
  assert.equal((await owner.post(`/tickets/${id}/satisfaccion`,{satisfaction_rating:'5',satisfaction_comment:'Atención clara'})).status,302);
  assert.equal(db.prepare('SELECT satisfaction_rating FROM tickets WHERE id=?').get(id).satisfaction_rating,5);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM satisfaction_surveys WHERE ticket_id=?').get(id).n,1);
  const detail=await owner.get(`/tickets/${id}`); assert.equal(detail.status,200); assert.match(detail.text,/Atención clara/);
  assert.equal((await owner.post(`/tickets/${id}/satisfaccion`,{satisfaction_rating:'4'})).status,409);
});

test('CP17 Filtros de tickets y permisos de reportes', async () => {
  const admin = new Client(); await admin.login('steven','steven123');
  const filtered = await admin.get('/tickets?estado=Cerrado&prioridad=P1');
  assert.equal(filtered.status,200);
  assert.match(filtered.text,/Desde/);
  const csv = await admin.get('/reports/tickets.csv?year=2026&month=12');
  assert.equal(csv.status,200); assert.match(csv.text,/text|INC-|SOL-/);
  const pdf = await admin.get('/reports/pdf?year=2026&month=12');
  assert.equal(pdf.status,200); assert.match(pdf.text,/%PDF-1.4/);
  for(const type of ['tickets','problems','satisfaction','sla','team']){
    const report=await admin.get('/reports/pdf?type='+type);
    assert.equal(report.status,200,type); assert.match(report.text,/%PDF-1.4/,type);
  }
  const user = new Client(); await user.login('operador','operador123');
  assert.equal((await user.get('/reports/team.csv')).status,403);
});

test('CP18 Problemas: historial de creación y cambios de estado', async () => {
  const admin = new Client(); await admin.login('steven','steven123');
  const r = await admin.post('/problems',{titulo:'Problema para bitácora',descripcion:'Prueba',why1:'1',why2:'2',why3:'3',why4:'4',why5:'5',causa_raiz:'Causa',accion_correctiva:'Corrección'});
  const id=idFrom(r.location);
  assert.equal((await admin.post(`/problems/${id}/estado`,{estado:'Cerrado'})).status,302);
  const log=db.prepare('SELECT COUNT(*) n FROM problem_log WHERE problem_id=?').get(id).n;
  assert.equal(log,2);
  const detail=await admin.get(`/problems/${id}`); assert.equal(detail.status,200); assert.match(detail.text,/Historial de cambios/);
  assert.equal((await admin.get('/problems')).status,200);
  assert.ok(db.prepare('SELECT closed_at FROM problems WHERE id=?').get(id).closed_at);
});

test('CP19 Reportes CSV especializados disponibles', async () => {
  const admin = new Client(); await admin.login('steven','steven123');
  for(const path of ['/reports/problems.csv','/reports/satisfaction.csv','/reports/sla.csv','/reports/team.csv']){
    const r=await admin.get(path); assert.equal(r.status,200,path); assert.ok(r.text.length>20,path);
  }
});


// ---------- Base de Conocimiento automática y agrupación de tickets ----------
const resolver = async (c, id, extra = {}) => c.post(`/tickets/${id}/resolver`, { solucion: 'Solución aplicada de prueba', ...extra });

test('CP20 KB automática: al resolver un incidente se crea un artículo vinculado y pendiente de revisión', async () => {
  const c = new Client(); await c.login('david', 'david123');
  const id = idFrom((await newTicket(c, { titulo: 'Impresora de etiquetas sin tinta KBAUTO', categoria: 'Software', impacto: 'Bajo', urgencia: 'Baja' })).location);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM kb_tickets WHERE ticket_id=?').get(id).n, 0);
  await resolver(c, id, { solucion: 'Reemplazo de cartucho' });
  const link = db.prepare('SELECT * FROM kb_tickets WHERE ticket_id=?').get(id);
  assert.ok(link); assert.equal(link.accion, 'creado');
  const kb = db.prepare('SELECT * FROM kb_articles WHERE id=?').get(link.kb_id);
  assert.equal(kb.origen, 'automatico'); assert.equal(kb.revisado, 0); assert.equal(kb.ocurrencias, 1);
  assert.equal(kb.clasificacion, 'Nueva'); assert.equal(kb.solucion, 'Reemplazo de cartucho'); assert.equal(kb.categoria, 'Software');
  const det = await c.get(`/tickets/${id}`); assert.match(det.text, new RegExp(kb.codigo));
});

test('CP21 KB automática: un incidente repetido suma una ocurrencia sin duplicar el artículo', async () => {
  const c = new Client(); await c.login('david', 'david123');
  const a = idFrom((await newTicket(c, { titulo: 'Switch de planta sin energía #3', categoria: 'Red', impacto: 'Medio', urgencia: 'Media' })).location);
  await resolver(c, a, { solucion: 'Cambio de fuente' });
  const b = idFrom((await newTicket(c, { titulo: 'Switch de planta sin energía #7', categoria: 'Red', impacto: 'Medio', urgencia: 'Media' })).location);
  await resolver(c, b, { solucion: 'Cambio de fuente de poder' });
  const la = db.prepare('SELECT kb_id FROM kb_tickets WHERE ticket_id=?').get(a), lb = db.prepare('SELECT kb_id FROM kb_tickets WHERE ticket_id=?').get(b);
  assert.equal(la.kb_id, lb.kb_id);
  const kb = db.prepare('SELECT * FROM kb_articles WHERE id=?').get(la.kb_id);
  assert.equal(kb.ocurrencias, 2); assert.equal(kb.clasificacion, 'Recurrente');
  assert.equal(db.prepare('SELECT accion FROM kb_tickets WHERE ticket_id=?').get(b).accion, 'actualizado');
  assert.match((await c.get(`/kb/${kb.id}`)).text, /Historial de incidentes \(2\)/);
});

test('CP22 KB automática: las solicitudes no generan artículos y resolver dos veces no duplica', async () => {
  const c = new Client(); await c.login('david', 'david123');
  const antes = db.prepare('SELECT COUNT(*) n FROM kb_articles').get().n;
  const sol = idFrom((await newTicket(c, { tipo: 'solicitud', titulo: 'Solicitud sin KB', categoria: 'Accesos', impacto: 'Bajo', urgencia: 'Baja' })).location);
  await resolver(c, sol);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM kb_articles').get().n, antes);
  const inc = idFrom((await newTicket(c, { titulo: 'Incidente resuelto dos veces', categoria: 'Servidor' })).location);
  await resolver(c, inc);
  const again = await resolver(c, inc);
  assert.equal(again.status, 409);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM kb_tickets WHERE ticket_id=?').get(inc).n, 1);
});

test('CP23 KB automática: se puede sumar la ocurrencia a un artículo existente elegido a mano', async () => {
  const c = new Client(); await c.login('david', 'david123');
  const kb = db.prepare("SELECT id, ocurrencias FROM kb_articles WHERE codigo='KB-007'").get();
  const id = idFrom((await newTicket(c, { titulo: 'Tráfico anómalo con otro título', categoria: 'Seguridad' })).location);
  assert.equal((await resolver(c, id, { kb_id: '99999' })).status, 400);
  await resolver(c, id, { kb_id: String(kb.id) });
  assert.equal(db.prepare('SELECT kb_id FROM kb_tickets WHERE ticket_id=?').get(id).kb_id, kb.id);
  assert.equal(db.prepare('SELECT ocurrencias FROM kb_articles WHERE id=?').get(kb.id).ocurrencias, kb.ocurrencias + 1);
});

test('CP24 KB manual: registrar incidencia excepcional, validar datos y evitar duplicados', async () => {
  const c = new Client(); await c.login('ccordero', 'ccordero123');
  const datos = { titulo: 'Corte eléctrico en sala de servidores', categoria: 'Servidor', clasificacion: 'Excepcional', sintomas: 'Apagado súbito del servidor', causa: 'Falla del suministro eléctrico', solucion: 'Encendido ordenado con UPS', prevencion: 'Mantenimiento del UPS', relacionado: '', ticket_id: '' };
  const ok = await c.post('/kb', datos);
  assert.equal(ok.status, 302);
  const kb = db.prepare("SELECT * FROM kb_articles WHERE titulo=?").get(datos.titulo);
  assert.equal(kb.origen, 'manual'); assert.equal(kb.clasificacion, 'Excepcional'); assert.equal(kb.revisado, 1);
  assert.equal((await c.post('/kb', datos)).status, 409);
  assert.equal((await c.post('/kb', { ...datos, titulo: 'Otro', clasificacion: 'Recurrente' })).status, 400);
  assert.equal((await c.post('/kb', { ...datos, titulo: 'Otro', categoria: 'Inventada' })).status, 400);
  assert.equal((await c.post('/kb', { ...datos, titulo: 'Sin causa', causa: '' })).status, 400);
  const u = new Client(); await u.login('operador', 'operador123');
  assert.equal((await u.post('/kb', { ...datos, titulo: 'No permitido' })).status, 403);
});

test('CP25 KB manual: precargar desde un ticket y completar/revisar un artículo automático', async () => {
  const c = new Client(); await c.login('david', 'david123');
  const id = idFrom((await newTicket(c, { titulo: 'Fallo de lector de códigos MANUAL', categoria: 'Escaner' })).location);
  await resolver(c, id, { solucion: 'Cambio de cable USB' });
  const form = await c.get(`/kb/nuevo?ticket=${id}`);
  assert.equal(form.status, 200); assert.match(form.text, /Fallo de lector de códigos MANUAL/);
  const kbId = db.prepare('SELECT kb_id FROM kb_tickets WHERE ticket_id=?').get(id).kb_id;
  const bad = await c.post(`/kb/${kbId}/editar`, { titulo: 'x', categoria: 'Escaner', clasificacion: 'Excepcional', sintomas: 's', causa: '', solucion: 'x' });
  assert.equal(bad.status, 400);
  const edit = await c.post(`/kb/${kbId}/editar`, { titulo: 'Fallo de lector de códigos MANUAL', categoria: 'Escaner', clasificacion: 'Excepcional', sintomas: 'No lee', causa: 'Cable dañado', solucion: 'Cambio de cable USB', prevencion: 'Revisar cables', relacionado: '' });
  assert.equal(edit.status, 302);
  const kb = db.prepare('SELECT * FROM kb_articles WHERE id=?').get(kbId);
  assert.equal(kb.revisado, 1); assert.equal(kb.clasificacion, 'Excepcional'); assert.equal(kb.causa, 'Cable dañado');
});

test('CP26 Agrupación de tickets: Crítico = P1-P2, Medio = P3, Bajo = P4, por categoría y por nivel', async () => {
  const { nivelGrupo, NIVELES } = require('../lib/sla');
  assert.deepEqual(NIVELES, ['Crítico', 'Medio', 'Bajo']);
  assert.deepEqual(['P1', 'P2', 'P3', 'P4'].map(nivelGrupo), ['Crítico', 'Crítico', 'Medio', 'Bajo']);
  const c = new Client(); await c.login('steven', 'steven123');
  const porCat = await c.get('/tickets?agrupar=categoria');
  assert.equal(porCat.status, 200);
  assert.match(porCat.text, /class="group-title">Seguridad</); assert.match(porCat.text, /subgroup nivel-Crítico/);
  const porNivel = await c.get('/tickets?agrupar=nivel');
  for (const n of NIVELES) assert.match(porNivel.text, new RegExp('group-title nivel-' + n));
  const plana = await c.get('/tickets?agrupar=lista'); assert.doesNotMatch(plana.text, /class="group-title"/);
  const filtrado = await c.get('/tickets?agrupar=nivel&prioridad=P4'); assert.doesNotMatch(filtrado.text, /group-title nivel-Crítico/);
  const u = new Client(); await u.login('operador', 'operador123'); assert.equal((await u.get('/tickets')).status, 200);
});

test('CP27 KB: listado agrupado por categoría con filtros de origen, tipo y pendientes', async () => {
  const c = new Client(); await c.login('david', 'david123');
  const all = await c.get('/kb'); assert.match(all.text, /class="group-title">Red</);
  const auto = await c.get('/kb?origen=automatico'); assert.match(auto.text, /Automático/); assert.doesNotMatch(auto.text, /KB-007/);
  const man = await c.get('/kb?origen=manual'); assert.match(man.text, /KB-007/);
  const pend = await c.get('/kb?pendientes=1'); assert.match(pend.text, /Pendiente de revisión/);
  const rec = await c.get('/kb?clasificacion=Recurrente'); assert.equal(rec.status, 200);
  assert.equal((await c.get('/kb?origen=zzz')).status, 200);
});
