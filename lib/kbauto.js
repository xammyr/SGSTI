// Base de Conocimiento automática (RF06 ampliado):
// cada incidente que se resuelve crea un artículo KB o suma una ocurrencia a uno existente.
const { db } = require('./db');
const { makeKey } = require('./kbkey');

function nextKbCode() {
  const row = db.prepare('SELECT codigo FROM kb_articles ORDER BY id DESC LIMIT 1').get();
  const n = row ? parseInt(row.codigo.split('-')[1], 10) + 1 : 1;
  return 'KB-' + String(n).padStart(3, '0');
}

function log(ticketId, fecha, usuario, detalle) {
  db.prepare('INSERT INTO ticket_log (ticket_id, fecha, usuario, accion, detalle) VALUES (?,?,?,?,?)')
    .run(ticketId, fecha, usuario, 'Base de Conocimiento', detalle);
}

/**
 * Registra un incidente resuelto en la KB.
 * - Solo incidentes (las solicitudes no generan artículos).
 * - Idempotente: si el ticket ya está vinculado a un artículo, no hace nada.
 * - kbId (opcional): fuerza el artículo existente al que se suma la ocurrencia.
 * - vincularOrigen (solo migración): vincula sin sumar ocurrencia a un artículo manual aún sin incidentes.
 * - Sin kbId: busca un artículo con la misma categoría y título normalizado; si no existe, lo crea.
 * Devuelve { id, codigo, creado } o null si no corresponde.
 */
function syncFromTicket(ticket, { kbId = null, usuario = 'Sistema', fecha = null, vincularOrigen = false } = {}) {
  if (!ticket || ticket.tipo !== 'incidente') return null;
  const ya = db.prepare('SELECT kb_id FROM kb_tickets WHERE ticket_id = ?').get(ticket.id);
  if (ya) {
    const a = db.prepare('SELECT id, codigo FROM kb_articles WHERE id = ?').get(ya.kb_id);
    return { ...a, creado: false };
  }
  const now = fecha || new Date().toISOString();
  const solucion = ticket.solucion || '';
  let article = null;
  if (kbId) article = db.prepare('SELECT * FROM kb_articles WHERE id = ?').get(kbId);
  else article = db.prepare('SELECT * FROM kb_articles WHERE clave = ? ORDER BY id LIMIT 1')
    .get(makeKey(ticket.categoria, ticket.titulo));

  let result;
  db.exec('BEGIN');
  try {
    const sinVinculos = article && !db.prepare('SELECT 1 FROM kb_tickets WHERE kb_id = ?').get(article.id);
    if (article && vincularOrigen && article.origen === 'manual' && sinVinculos) {
      // Migración: el artículo manual ya describe este incidente; se vincula sin contarlo como repetición.
      db.prepare('INSERT INTO kb_tickets (kb_id, ticket_id, fecha, accion, solucion_aplicada) VALUES (?,?,?,?,?)')
        .run(article.id, ticket.id, now, 'manual', solucion);
      result = { id: article.id, codigo: article.codigo, creado: false };
      log(ticket.id, now, usuario, `Vinculado al artículo manual ${article.codigo}`);
    } else if (article) {
      const ocurrencias = article.ocurrencias + 1;
      const clasificacion = article.clasificacion === 'Excepcional' ? 'Excepcional' : 'Recurrente';
      db.prepare('UPDATE kb_articles SET ocurrencias = ?, ultima_ocurrencia = ?, clasificacion = ?, updated_at = ? WHERE id = ?')
        .run(ocurrencias, now, clasificacion, now, article.id);
      db.prepare('INSERT INTO kb_tickets (kb_id, ticket_id, fecha, accion, solucion_aplicada) VALUES (?,?,?,?,?)')
        .run(article.id, ticket.id, now, 'actualizado', solucion);
      result = { id: article.id, codigo: article.codigo, creado: false };
      log(ticket.id, now, usuario, `Ocurrencia #${ocurrencias} registrada en ${article.codigo} (${article.titulo})`);
    } else {
      const codigo = nextKbCode();
      const info = db.prepare(`INSERT INTO kb_articles
        (codigo, titulo, categoria, sintomas, causa, solucion, prevencion, relacionado, created_at,
         origen, clasificacion, revisado, ocurrencias, ultima_ocurrencia, clave, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?, 'automatico', 'Nueva', 0, 1, ?, ?, ?)`)
        .run(codigo, ticket.titulo, ticket.categoria, ticket.descripcion,
          'Pendiente de análisis. Artículo generado automáticamente al resolver el incidente; si se repite, registrar un problema para determinar la causa raíz.',
          solucion, null, ticket.codigo, now, now, makeKey(ticket.categoria, ticket.titulo), now);
      const id = Number(info.lastInsertRowid);
      db.prepare('INSERT INTO kb_tickets (kb_id, ticket_id, fecha, accion, solucion_aplicada) VALUES (?,?,?,?,?)')
        .run(id, ticket.id, now, 'creado', solucion);
      result = { id, codigo, creado: true };
      log(ticket.id, now, usuario, `Artículo ${codigo} creado automáticamente (pendiente de revisión)`);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return result;
}

module.exports = { syncFromTicket, nextKbCode };
