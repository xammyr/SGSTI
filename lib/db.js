const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const { makeKey } = require('./kbkey');
const DB_PATH = process.env.SGSTI_DB || path.join(__dirname, '..', 'db', 'sgsti.db');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
function ensureColumn(table,column,definition){
  const columns=db.prepare(`PRAGMA table_info(${table})`).all().map(c=>c.name);
  if(columns.length && !columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
function migrate(){
  const baseExists=db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='tickets'").get().n;
  if (!baseExists) return;
  ensureColumn('tickets','satisfaction_rating','INTEGER');
  ensureColumn('tickets','satisfaction_comment','TEXT');
  ensureColumn('problems','closed_at','TEXT');
  // Base de Conocimiento automática: origen, clasificación y conteo de ocurrencias.
  ensureColumn('kb_articles','origen',"TEXT NOT NULL DEFAULT 'manual'");
  ensureColumn('kb_articles','clasificacion',"TEXT NOT NULL DEFAULT 'Nueva'");
  ensureColumn('kb_articles','revisado','INTEGER NOT NULL DEFAULT 1');
  ensureColumn('kb_articles','ocurrencias','INTEGER NOT NULL DEFAULT 1');
  ensureColumn('kb_articles','ultima_ocurrencia','TEXT');
  ensureColumn('kb_articles','clave','TEXT');
  ensureColumn('kb_articles','updated_at','TEXT');
  db.exec(`
    CREATE TABLE IF NOT EXISTS satisfaction_surveys(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES tickets(id),
      user_id INTEGER REFERENCES users(id),
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comment TEXT,
      submitted_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_surveys_submitted ON satisfaction_surveys(submitted_at);
    CREATE TABLE IF NOT EXISTS problem_log(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      problem_id INTEGER NOT NULL REFERENCES problems(id),
      fecha TEXT NOT NULL,
      usuario TEXT NOT NULL,
      accion TEXT NOT NULL,
      detalle TEXT
    );
    CREATE TABLE IF NOT EXISTS kb_tickets(
      kb_id INTEGER NOT NULL REFERENCES kb_articles(id),
      ticket_id INTEGER NOT NULL REFERENCES tickets(id),
      fecha TEXT NOT NULL,
      accion TEXT NOT NULL,
      solucion_aplicada TEXT,
      PRIMARY KEY (kb_id, ticket_id)
    );
    CREATE INDEX IF NOT EXISTS idx_kb_clave ON kb_articles(clave);
    CREATE INDEX IF NOT EXISTS idx_tickets_created ON tickets(created_at);
    CREATE INDEX IF NOT EXISTS idx_tickets_assignee ON tickets(asignado_a);
  `);
  // Artículos anteriores: calcula su clave de coincidencia sin modificar el contenido.
  for (const a of db.prepare('SELECT id,categoria,titulo FROM kb_articles WHERE clave IS NULL').all())
    db.prepare('UPDATE kb_articles SET clave=? WHERE id=?').run(makeKey(a.categoria, a.titulo), a.id);
  // Conserva y migra las calificaciones existentes sin duplicarlas.
  db.exec(`INSERT INTO satisfaction_surveys(ticket_id,rating,comment,submitted_at)
    SELECT t.id,t.satisfaction_rating,t.satisfaction_comment,COALESCE(t.closed_at,t.resolved_at,t.created_at)
    FROM tickets t WHERE t.satisfaction_rating IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM satisfaction_surveys s WHERE s.ticket_id=t.id)`);
}
migrate();
function initSchema(){
  // Solo crea el esquema si la BD está vacía; nunca elimina tablas ni datos existentes.
  const exists=db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='users'").get().n;
  if(!exists) db.exec(fs.readFileSync(path.join(__dirname,'..','db','schema.sql'),'utf8'));
  migrate();
}
module.exports={db,initSchema,DB_PATH};
