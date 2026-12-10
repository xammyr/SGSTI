// Seed de datos iniciales — SGSTI-INDRA (Indra Perú S.A.)
const bcrypt = require('bcryptjs');
const { db, initSchema } = require('../lib/db');
const { computePriority, computeDueDates } = require('../lib/sla');
const { makeKey } = require('../lib/kbkey');
const { syncFromTicket } = require('../lib/kbauto');

initSchema();

function hash(pw) { return bcrypt.hashSync(pw, 8); }

const insertUser = db.prepare(`INSERT INTO users (nombre, usuario, password_hash, rol, area) VALUES (?,?,?,?,?)`);
const users = [
  ['Antony David Uchuya Palomino', 'david', hash('david123'), 'service_desk', 'Service Desk / Soporte N1'],
  ['Carlos Fajardo Sabastizagal', 'cfajardo', hash('cfajardo123'), 'n2', 'Infraestructura y Red (N2)'],
  ['Carlos Cordero Espino', 'ccordero', hash('ccordero123'), 'especialista_seguridad', 'Seguridad de la Información'],
  ['Diogo Guerrero García', 'diogo', hash('diogo123'), 'n2', 'Procesos, Calidad y Aplicaciones (N2)'],
  ['Steven Soto Pillaca', 'steven', hash('steven123'), 'admin', 'Coordinación de TI / Responsable de Servicio'],
  ['Operador de Digitalización (Planta)', 'operador', hash('operador123'), 'usuario', 'Operaciones de Digitalización'],
];
const userIds = {};
for (const u of users) {
  const info = insertUser.run(...u);
  userIds[u[1]] = Number(info.lastInsertRowid);
}

const insertCI = db.prepare(`INSERT INTO cis (codigo, nombre, tipo, descripcion, responsable, estado, servicio) VALUES (?,?,?,?,?,?,?)`);
const cis = [
  ['CI-SRV-001', 'Servidor de Almacenamiento Documental', 'Hardware', 'Almacena y custodia los expedientes digitalizados', 'Carlos Fajardo', 'Activo', 'Almacenamiento y custodia documental'],
  ['CI-SW-001', 'Switch Principal', 'Red', 'Conecta las estaciones de digitalización y el servidor central', 'Carlos Fajardo', 'Activo', 'Administración de red'],
  ['CI-FW-001', 'Firewall Perimetral', 'Seguridad', 'Protección perimetral de la red y del servidor documental', 'Carlos Cordero', 'Activo', 'Seguridad de la información'],
  ['CI-ISP-001', 'Enlace de Internet (ISP)', 'Conectividad', 'Conexión externa a Internet', 'Carlos Fajardo', 'Activo', 'Administración de red'],
  ['CI-SCN-001', 'Escáner de Alto Volumen #1', 'Hardware', 'Equipo de escaneo de documentos físicos', 'David Uchuya', 'Activo', 'Digitalización documental'],
  ['CI-SCN-002', 'Escáner de Alto Volumen #2', 'Hardware', 'Equipo de escaneo de documentos físicos', 'David Uchuya', 'Activo', 'Digitalización documental'],
  ['CI-PC-010', 'Estación de Indexación #10', 'Hardware', 'Estación de trabajo para revisión e indexación', 'David Uchuya', 'Activo', 'Digitalización documental'],
];
const ciIds = {};
for (const c of cis) {
  const info = insertCI.run(...c);
  ciIds[c[0]] = Number(info.lastInsertRowid);
}

const insertTicket = db.prepare(`INSERT INTO tickets
  (codigo, tipo, titulo, descripcion, categoria, ci_id, solicitante_id, impacto, urgencia, prioridad, estado, asignado_a, nivel_actual,
   created_at, response_due_at, resolution_due_at, responded_at, resolved_at, closed_at, solucion)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const insertLog = db.prepare(`INSERT INTO ticket_log (ticket_id, fecha, usuario, accion, detalle) VALUES (?,?,?,?,?)`);

let ticketSeq = 0;
function nextCode(tipo) {
  ticketSeq += 1;
  return (tipo === 'incidente' ? 'INC-' : 'SOL-') + String(ticketSeq).padStart(5, '0');
}

function createTicket({ tipo, titulo, descripcion, categoria, ci, solicitante, impacto, urgencia, createdAt, estado, asignado_a, nivel_actual, respondedAt, resolvedAt, closedAt, solucion, logs }) {
  const prioridad = computePriority(impacto, urgencia);
  const due = computeDueDates(prioridad, createdAt);
  const codigo = nextCode(tipo);
  const info = insertTicket.run(
    codigo, tipo, titulo, descripcion, categoria, ciIds[ci] || null, userIds[solicitante] || null,
    impacto, urgencia, prioridad, estado, asignado_a ? userIds[asignado_a] : null, nivel_actual || 'N1',
    createdAt.toISOString(), due.response_due_at, due.resolution_due_at,
    respondedAt ? respondedAt.toISOString() : null,
    resolvedAt ? resolvedAt.toISOString() : null,
    closedAt ? closedAt.toISOString() : null,
    solucion || null
  );
  const ticketId = Number(info.lastInsertRowid);
  for (const l of (logs || [])) {
    insertLog.run(ticketId, l.fecha.toISOString(), l.usuario, l.accion, l.detalle || null);
  }
  return ticketId;
}

const d = (s) => new Date(s);

// ---- Caso histórico: Ataque de IPs a la red de servidores (INC-00124 en el informe) ----
const incAtaqueId = createTicket({
  tipo: 'incidente',
  titulo: 'Pérdida de disponibilidad del servidor por ataque de IPs a la red',
  descripcion: 'Múltiples usuarios reportan lentitud extrema y caída del acceso al repositorio documental. El log del firewall muestra cientos de conexiones simultáneas desde IP externas no habituales (patrón de ataque DDoS / escaneo con intentos de fuerza bruta).',
  categoria: 'Seguridad',
  ci: 'CI-SRV-001',
  solicitante: 'operador',
  impacto: 'Alto',
  urgencia: 'Alta',
  createdAt: d('2026-10-14T08:45:00-05:00'),
  estado: 'Cerrado',
  asignado_a: 'ccordero',
  nivel_actual: 'Especialista',
  respondedAt: d('2026-10-14T08:55:00-05:00'),
  resolvedAt: d('2026-10-14T10:30:00-05:00'),
  closedAt: d('2026-10-14T10:30:00-05:00'),
  solucion: 'Bloqueo de IP de origen identificadas, activación de rate limiting en el firewall y monitoreo reforzado del tráfico entrante.',
  logs: [
    { fecha: d('2026-10-14T08:45:00-05:00'), usuario: 'David Uchuya', accion: 'Registro', detalle: 'Ticket registrado como Infraestructura/Red, prioridad preliminar P2' },
    { fecha: d('2026-10-14T08:50:00-05:00'), usuario: 'Carlos Fajardo', accion: 'Diagnóstico', detalle: 'Se descarta falla física; se detecta saturación del enlace hacia el servidor' },
    { fecha: d('2026-10-14T08:55:00-05:00'), usuario: 'Carlos Cordero', accion: 'Escalamiento a Especialista', detalle: 'Confirmado patrón de ataque por IP; se reclasifica a Seguridad, prioridad P1' },
    { fecha: d('2026-10-14T09:08:00-05:00'), usuario: 'Carlos Cordero', accion: 'Contención', detalle: 'Bloqueo de IP de origen y activación de rate limiting' },
    { fecha: d('2026-10-14T09:45:00-05:00'), usuario: 'Carlos Cordero', accion: 'Resolución', detalle: 'Servicio restablecido; monitoreo reforzado activo' },
    { fecha: d('2026-10-14T10:30:00-05:00'), usuario: 'Steven Soto', accion: 'Cierre', detalle: 'Incidente cerrado; se deriva PRB-010 para análisis de causa raíz' },
  ],
});

const insertKB = db.prepare(`INSERT INTO kb_articles (codigo, titulo, categoria, sintomas, causa, solucion, prevencion, relacionado, created_at) VALUES (?,?,?,?,?,?,?,?,?)`);
const kbInfo = insertKB.run(
  'KB-007',
  'Pérdida de disponibilidad del servidor por ataque de IPs a la red',
  'Seguridad',
  'Lentitud extrema o caída total del acceso al repositorio documental; múltiples conexiones simultáneas desde IP externas en el log del firewall.',
  'Ausencia de filtrado de tráfico y de límite de conexiones por IP (rate limiting) en el firewall perimetral.',
  'Bloquear las IP de origen identificadas, activar rate limiting y escalar a Seguridad para monitoreo reforzado del tráfico.',
  'Mantener reglas de firewall / IDS-IPS activas y revisar periódicamente los logs de tráfico entrante.',
  'INC-00124 (ver historial), PRB-010, RFC-003',
  d('2026-10-14T11:00:00-05:00').toISOString()
);
const kbId = Number(kbInfo.lastInsertRowid);
// KB-007 es un registro manual de una incidencia excepcional vinculada al incidente del ataque de IPs.
db.prepare(`UPDATE kb_articles SET origen='manual', clasificacion='Excepcional', revisado=1, ocurrencias=1, ultima_ocurrencia=?, clave=?, updated_at=? WHERE id=?`)
  .run(d('2026-10-14T11:00:00-05:00').toISOString(), makeKey('Seguridad', 'Pérdida de disponibilidad del servidor por ataque de IPs a la red'), d('2026-10-14T11:00:00-05:00').toISOString(), kbId);
db.prepare(`INSERT INTO kb_tickets (kb_id, ticket_id, fecha, accion, solucion_aplicada) VALUES (?,?,?,?,?)`)
  .run(kbId, incAtaqueId, d('2026-10-14T11:00:00-05:00').toISOString(), 'manual', 'Bloqueo de IP de origen identificadas, activación de rate limiting en el firewall y monitoreo reforzado del tráfico entrante.');

const insertProblem = db.prepare(`INSERT INTO problems (codigo, titulo, descripcion, why1, why2, why3, why4, why5, causa_raiz, accion_correctiva, kb_id, estado, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const prbInfo = insertProblem.run(
  'PRB-010',
  'Riesgo recurrente de ataques por IP a la red de servidores',
  'Se abre este registro de problema tras el incidente INC-00124 (ataque de IPs al servidor de almacenamiento), dado que ya existían antecedentes de caídas de red sin causa confirmada.',
  '¿Por qué se interrumpió el acceso al servidor? Porque un alto volumen de conexiones simultáneas desde múltiples IP externas saturó el servicio.',
  '¿Por qué el servidor no pudo contener ese volumen? Porque no existía un mecanismo de limitación de tasa (rate limiting) ni filtrado de tráfico anómalo.',
  '¿Por qué no existía ese filtrado? Porque el firewall perimetral no contaba con reglas avanzadas de detección (IDS/IPS).',
  '¿Por qué no se habían implementado esas reglas? Porque no existía un proceso formal de gestión de vulnerabilidades ni revisiones periódicas de seguridad.',
  '¿Por qué no existía ese proceso formal? Porque la gestión de seguridad de la información no estaba formalizada dentro del área de TI antes de este proyecto.',
  'Ausencia de un proceso formal de gestión de seguridad perimetral (políticas, monitoreo continuo y reglas de firewall/IDS-IPS) en el área de TI de Indra Perú.',
  'RFC-003: configurar reglas de firewall, IDS/IPS y rate limiting; formalizar el rol de seguridad de la información (Carlos Cordero); evaluar acuerdo de mitigación DDoS con el ISP.',
  kbId,
  'Error Conocido',
  d('2026-10-14T11:30:00-05:00').toISOString()
);
const prbId = Number(prbInfo.lastInsertRowid);
db.prepare(`INSERT INTO problem_tickets (problem_id, ticket_id) VALUES (?,?)`).run(prbId, incAtaqueId);

// ---- Otros tickets para poblar el dashboard y evidenciar los distintos estados/prioridades ----
createTicket({
  tipo: 'incidente', titulo: 'Estación de indexación #10 sin conexión a red',
  descripcion: 'El operador reporta que la estación no logra ver el repositorio documental compartido.',
  categoria: 'Red', ci: 'CI-PC-010', solicitante: 'operador', impacto: 'Bajo', urgencia: 'Media',
  createdAt: d('2026-11-05T09:10:00-05:00'), estado: 'Cerrado', asignado_a: 'david', nivel_actual: 'N1',
  respondedAt: d('2026-11-05T09:20:00-05:00'), resolvedAt: d('2026-11-05T10:00:00-05:00'), closedAt: d('2026-11-05T10:05:00-05:00'),
  solucion: 'Reinicio de adaptador de red y renovación de IP; cable de red reemplazado.',
  logs: [
    { fecha: d('2026-11-05T09:10:00-05:00'), usuario: 'David Uchuya', accion: 'Registro', detalle: 'Ticket registrado' },
    { fecha: d('2026-11-05T10:05:00-05:00'), usuario: 'David Uchuya', accion: 'Cierre', detalle: 'Resuelto en primer contacto (N1)' },
  ],
});

createTicket({
  tipo: 'incidente', titulo: 'Error de calibración en Escáner de Alto Volumen #2',
  descripcion: 'Las imágenes digitalizadas presentan líneas verticales y recorte incorrecto.',
  categoria: 'Escaner', ci: 'CI-SCN-002', solicitante: 'operador', impacto: 'Medio', urgencia: 'Media',
  createdAt: d('2026-11-07T14:00:00-05:00'), estado: 'Resuelto', asignado_a: 'diogo', nivel_actual: 'N2',
  respondedAt: d('2026-11-07T14:25:00-05:00'), resolvedAt: d('2026-11-07T17:30:00-05:00'),
  solucion: 'Recalibración del sensor óptico y limpieza del rodillo de arrastre.',
  logs: [
    { fecha: d('2026-11-07T14:00:00-05:00'), usuario: 'David Uchuya', accion: 'Registro', detalle: 'Ticket registrado, escalado a N2 por tipo de falla' },
    { fecha: d('2026-11-07T17:30:00-05:00'), usuario: 'Diogo Guerrero', accion: 'Resolución', detalle: 'Pendiente validación del usuario' },
  ],
});

createTicket({
  tipo: 'incidente', titulo: 'Caída intermitente del switch principal',
  descripcion: 'Varias estaciones de indexación pierden la conexión de forma simultánea por periodos cortos.',
  categoria: 'Red', ci: 'CI-SW-001', solicitante: 'operador', impacto: 'Medio', urgencia: 'Alta',
  createdAt: new Date(Date.now() - 3 * 3600 * 1000), estado: 'Escalado', asignado_a: 'cfajardo', nivel_actual: 'N2',
  respondedAt: new Date(Date.now() - 3 * 3600 * 1000 + 25 * 60000),
  logs: [
    { fecha: new Date(Date.now() - 3 * 3600 * 1000), usuario: 'David Uchuya', accion: 'Registro', detalle: 'Ticket registrado' },
    { fecha: new Date(Date.now() - 3 * 3600 * 1000 + 25 * 60000), usuario: 'David Uchuya', accion: 'Escalamiento a N2', detalle: 'Falla de infraestructura de red, se escala a Carlos Fajardo' },
  ],
});

createTicket({
  tipo: 'incidente', titulo: 'Intentos de acceso sospechosos detectados en el firewall',
  descripcion: 'El monitoreo reforzado (post KB-007) detecta un nuevo patrón de conexiones repetidas desde IP externas.',
  categoria: 'Seguridad', ci: 'CI-FW-001', solicitante: 'operador', impacto: 'Alto', urgencia: 'Alta',
  createdAt: new Date(Date.now() - 40 * 60000), estado: 'Asignado', asignado_a: 'ccordero', nivel_actual: 'Especialista',
  respondedAt: new Date(Date.now() - 30 * 60000),
  logs: [
    { fecha: new Date(Date.now() - 40 * 60000), usuario: 'David Uchuya', accion: 'Registro', detalle: 'Ticket registrado y escalado de inmediato a Seguridad' },
    { fecha: new Date(Date.now() - 30 * 60000), usuario: 'Carlos Cordero', accion: 'Diagnóstico', detalle: 'Aplicando KB-007; verificando reglas de bloqueo activas' },
  ],
});

createTicket({
  tipo: 'solicitud', titulo: 'Creación de usuario para nuevo operador de digitalización',
  descripcion: 'Se requiere cuenta de acceso para nuevo ingreso del área de Operaciones.',
  categoria: 'Accesos', ci: 'CI-SRV-001', solicitante: 'operador', impacto: 'Bajo', urgencia: 'Baja',
  createdAt: new Date(Date.now() - 5 * 3600 * 1000), estado: 'Abierto', nivel_actual: 'N1',
  logs: [ { fecha: new Date(Date.now() - 5 * 3600 * 1000), usuario: 'David Uchuya', accion: 'Registro', detalle: 'Solicitud registrada, pendiente de aprobación' } ],
});

createTicket({
  tipo: 'solicitud', titulo: 'Acceso a carpeta de clientes "Banco Sur" en el servidor',
  descripcion: 'Supervisor solicita acceso de lectura a la carpeta del cliente para auditoría interna.',
  categoria: 'Accesos', ci: 'CI-SRV-001', solicitante: 'operador', impacto: 'Bajo', urgencia: 'Media',
  createdAt: d('2026-11-08T10:00:00-05:00'), estado: 'Cerrado', asignado_a: 'cfajardo', nivel_actual: 'N2',
  respondedAt: d('2026-11-08T10:30:00-05:00'), resolvedAt: d('2026-11-08T13:00:00-05:00'), closedAt: d('2026-11-08T13:10:00-05:00'),
  solucion: 'Acceso de solo lectura otorgado según principio de mínimo privilegio, previa autorización de Steven Soto.',
  logs: [
    { fecha: d('2026-11-08T10:00:00-05:00'), usuario: 'David Uchuya', accion: 'Registro', detalle: 'Solicitud registrada' },
    { fecha: d('2026-11-08T13:10:00-05:00'), usuario: 'Carlos Fajardo', accion: 'Cierre', detalle: 'Acceso asignado y validado' },
  ],
});

// Repetición de una incidencia conocida: la KB suma una ocurrencia en lugar de crear otro artículo.
createTicket({
  tipo: 'incidente', titulo: 'Estación de indexación #11 sin conexión a red',
  descripcion: 'La estación no logra ver el repositorio documental compartido tras reiniciar.',
  categoria: 'Red', ci: 'CI-PC-010', solicitante: 'operador', impacto: 'Bajo', urgencia: 'Media',
  createdAt: d('2026-11-12T08:30:00-05:00'), estado: 'Cerrado', asignado_a: 'david', nivel_actual: 'N1',
  respondedAt: d('2026-11-12T08:40:00-05:00'), resolvedAt: d('2026-11-12T09:05:00-05:00'), closedAt: d('2026-11-12T09:10:00-05:00'),
  solucion: 'Renovación de IP y reinicio del adaptador de red, según el artículo de la KB.',
  logs: [ { fecha: d('2026-11-12T08:30:00-05:00'), usuario: 'David Uchuya', accion: 'Registro', detalle: 'Ticket registrado' } ],
});

// Base de Conocimiento automática: cada incidente ya resuelto o cerrado genera / actualiza su artículo.
for (const t of db.prepare(`SELECT * FROM tickets WHERE tipo='incidente' AND estado IN ('Resuelto','Cerrado') ORDER BY id`).all()) {
  syncFromTicket(t, { usuario: 'Sistema (KB automática)', fecha: t.resolved_at || t.closed_at });
}

console.log('Seed completado correctamente.');
console.log('Usuarios demo (usuario / password):');
console.log(' david / david123          (Service Desk - N1)');
console.log(' cfajardo / cfajardo123    (N2 - Infraestructura y Red)');
console.log(' ccordero / ccordero123    (Especialista - Seguridad)');
console.log(' diogo / diogo123          (N2 - Procesos y Aplicaciones)');
console.log(' steven / steven123        (Administrador - Responsable TI)');
console.log(' operador / operador123    (Usuario final)');
