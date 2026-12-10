// Genera la Base de Conocimiento a partir de los incidentes que ya estaban resueltos o cerrados
// antes de activar la KB automática. Es idempotente: no duplica artículos ni vínculos.
const { initSchema, db } = require('../lib/db');
const { syncFromTicket } = require('../lib/kbauto');
initSchema();
let creados = 0, actualizados = 0;
for (const t of db.prepare(`SELECT * FROM tickets WHERE tipo='incidente' AND estado IN ('Resuelto','Cerrado') AND solucion IS NOT NULL
    AND id NOT IN (SELECT ticket_id FROM kb_tickets) ORDER BY COALESCE(resolved_at, closed_at), id`).all()) {
  const r = syncFromTicket(t, { usuario: 'Sistema (KB automática)', fecha: t.resolved_at || t.closed_at, vincularOrigen: true });
  if (r && r.creado) creados++; else if (r) actualizados++;
}
console.log(`KB actualizada: ${creados} artículos creados, ${actualizados} incidentes vinculados o sumados a artículos existentes.`);
