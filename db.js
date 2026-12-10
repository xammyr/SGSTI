// db.js — capa de acceso a datos (SQLite nativo de Node, módulo node:sqlite)
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'sgsti.db');

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  rol TEXT NOT NULL CHECK(rol IN ('Usuario','ServiceDesk','N2','Admin'))
);

CREATE TABLE IF NOT EXISTS cis (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT UNIQUE NOT NULL,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL,
  responsable TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'Activo',
  servicio TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS problemas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT UNIQUE NOT NULL,
  titulo TEXT NOT NULL,
  descripcion TEXT,
  causa_raiz TEXT,
  estado TEXT NOT NULL DEFAULT 'Abierto',
  fecha_registro TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kb_articulos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT UNIQUE NOT NULL,
  titulo TEXT NOT NULL,
  categoria TEXT NOT NULL,
  sintoma TEXT,
  solucion TEXT,
  ci_codigo TEXT,
  fecha_registro TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS incidentes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT UNIQUE NOT NULL,
  titulo TEXT NOT NULL,
  descripcion TEXT,
  categoria TEXT NOT NULL,
  impacto TEXT NOT NULL CHECK(impacto IN ('Alto','Medio','Bajo')),
  urgencia TEXT NOT NULL CHECK(urgencia IN ('Alta','Media','Baja')),
  prioridad TEXT NOT NULL CHECK(prioridad IN ('P1','P2','P3','P4')),
  ci_codigo TEXT,
  reportado_por TEXT NOT NULL,
  nivel TEXT NOT NULL DEFAULT 'N1',
  tecnico_asignado TEXT,
  estado TEXT NOT NULL DEFAULT 'Abierto',
  problema_id INTEGER,
  fecha_registro TEXT NOT NULL,
  fecha_limite_respuesta TEXT NOT NULL,
  fecha_limite_resolucion TEXT NOT NULL,
  fecha_respuesta TEXT,
  fecha_resolucion TEXT,
  bitacora TEXT DEFAULT '[]',
  FOREIGN KEY (problema_id) REFERENCES problemas(id)
);

CREATE TABLE IF NOT EXISTS solicitudes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT UNIQUE NOT NULL,
  tipo TEXT NOT NULL,
  descripcion TEXT,
  solicitante TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'Pendiente',
  fecha_registro TEXT NOT NULL,
  fecha_limite TEXT NOT NULL
);
`);

module.exports = db;
