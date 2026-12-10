-- SGSTI-INDRA — Esquema de base de datos (SQLite)
-- Sistema de Gestión de Servicios de TI y Service Desk — Indra Perú S.A.

-- Esquema inicial. No contiene instrucciones DROP para proteger los datos existentes.

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  usuario TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('usuario','service_desk','n2','especialista_seguridad','admin')),
  area TEXT
);

CREATE TABLE cis (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT NOT NULL UNIQUE,         -- CI-SRV-001, CI-SW-001, CI-FW-001, CI-SCN-001, CI-PC-001...
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL,                  -- Hardware, Red, Seguridad, Conectividad
  descripcion TEXT,
  responsable TEXT,
  estado TEXT NOT NULL DEFAULT 'Activo',
  servicio TEXT
);

CREATE TABLE tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT NOT NULL UNIQUE,          -- INC-00001 / SOL-00001
  tipo TEXT NOT NULL CHECK (tipo IN ('incidente','solicitud')),
  titulo TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  categoria TEXT NOT NULL,              -- Red, Servidor, Seguridad, Escaner, Estacion, Accesos, Software
  ci_id INTEGER REFERENCES cis(id),
  solicitante_id INTEGER REFERENCES users(id),
  impacto TEXT NOT NULL CHECK (impacto IN ('Alto','Medio','Bajo')),
  urgencia TEXT NOT NULL CHECK (urgencia IN ('Alta','Media','Baja')),
  prioridad TEXT NOT NULL CHECK (prioridad IN ('P1','P2','P3','P4')),
  estado TEXT NOT NULL DEFAULT 'Abierto' CHECK (estado IN ('Abierto','Asignado','Escalado','Resuelto','Cerrado')),
  asignado_a INTEGER REFERENCES users(id),
  nivel_actual TEXT NOT NULL DEFAULT 'N1' CHECK (nivel_actual IN ('N1','N2','Especialista','Proveedor')),
  created_at TEXT NOT NULL,
  response_due_at TEXT NOT NULL,
  resolution_due_at TEXT NOT NULL,
  responded_at TEXT,
  resolved_at TEXT,
  closed_at TEXT,
  satisfaction_rating INTEGER CHECK (satisfaction_rating BETWEEN 1 AND 5),
  satisfaction_comment TEXT,
  solucion TEXT
);

CREATE TABLE ticket_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL REFERENCES tickets(id),
  fecha TEXT NOT NULL,
  usuario TEXT NOT NULL,
  accion TEXT NOT NULL,
  detalle TEXT
);

CREATE TABLE kb_articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT NOT NULL UNIQUE,          -- KB-001...
  titulo TEXT NOT NULL,
  categoria TEXT NOT NULL,
  sintomas TEXT NOT NULL,
  causa TEXT NOT NULL,
  solucion TEXT NOT NULL,
  prevencion TEXT,
  relacionado TEXT,
  created_at TEXT NOT NULL,
  origen TEXT NOT NULL DEFAULT 'manual',            -- 'automatico' (generado al resolver un incidente) | 'manual'
  clasificacion TEXT NOT NULL DEFAULT 'Nueva',      -- Nueva | Excepcional | Recurrente
  revisado INTEGER NOT NULL DEFAULT 1,              -- 0 = generado automáticamente, pendiente de revisión
  ocurrencias INTEGER NOT NULL DEFAULT 1,
  ultima_ocurrencia TEXT,
  clave TEXT,
  updated_at TEXT
);

CREATE TABLE problems (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT NOT NULL UNIQUE,          -- PRB-001...
  titulo TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  why1 TEXT, why2 TEXT, why3 TEXT, why4 TEXT, why5 TEXT,
  causa_raiz TEXT,
  accion_correctiva TEXT,
  kb_id INTEGER REFERENCES kb_articles(id),
  estado TEXT NOT NULL DEFAULT 'Abierto' CHECK (estado IN ('Abierto','En análisis','Error Conocido','Cerrado')),
  created_at TEXT NOT NULL,
  closed_at TEXT
);

CREATE TABLE problem_tickets (
  problem_id INTEGER NOT NULL REFERENCES problems(id),
  ticket_id INTEGER NOT NULL REFERENCES tickets(id),
  PRIMARY KEY (problem_id, ticket_id)
);
