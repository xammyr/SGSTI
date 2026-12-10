// Motor de priorización automática y control de SLA — SGSTI-INDRA
// Basado en la Matriz de Prioridad (Cap. V.2) y el SLA-INDRA-2026-001 (Cap. V.1)

// Matriz Impacto x Urgencia -> Prioridad
const PRIORITY_MATRIX = {
  Alto:  { Alta: 'P1', Media: 'P1', Baja: 'P2' },
  Medio: { Alta: 'P1', Media: 'P2', Baja: 'P3' },
  Bajo:  { Alta: 'P2', Media: 'P3', Baja: 'P4' },
};

// Tiempos máximos en minutos: [respuesta, resolución]
const SLA_MINUTES = {
  P1: { respuesta: 15,  resolucion: 120 },
  P2: { respuesta: 30,  resolucion: 240 },
  P3: { respuesta: 60,  resolucion: 480 },
  P4: { respuesta: 240, resolucion: 1440 },
};

function computePriority(impacto, urgencia) {
  return PRIORITY_MATRIX[impacto][urgencia];
}

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60000);
}

function computeDueDates(prioridad, createdAt) {
  const sla = SLA_MINUTES[prioridad];
  return {
    response_due_at: addMinutes(createdAt, sla.respuesta).toISOString(),
    resolution_due_at: addMinutes(createdAt, sla.resolucion).toISOString(),
  };
}

// Estado semafórico del SLA de un ticket, evaluado "ahora" o al momento de resolución
function slaStatus(ticket, now = new Date()) {
  const resolutionDue = new Date(ticket.resolution_due_at);
  const createdAt = new Date(ticket.created_at);
  const totalWindow = resolutionDue - createdAt;

  if (ticket.resolved_at || ticket.closed_at) {
    const resolvedAt = new Date(ticket.resolved_at || ticket.closed_at);
    return resolvedAt <= resolutionDue
      ? { code: 'verde', label: 'Dentro del SLA' }
      : { code: 'rojo', label: 'SLA incumplido' };
  }

  const remaining = resolutionDue - now;
  if (remaining <= 0) return { code: 'rojo', label: 'SLA incumplido' };
  if (remaining <= totalWindow * 0.25) return { code: 'ambar', label: 'Próximo a vencer' };
  return { code: 'verde', label: 'Dentro del SLA' };
}

// Agrupación de prioridades en tres niveles para reportes y listados:
// Crítico = P1 y P2, Medio = P3, Bajo = P4.
const NIVELES = ['Crítico', 'Medio', 'Bajo'];
const NIVEL_GRUPO = { P1: 'Crítico', P2: 'Crítico', P3: 'Medio', P4: 'Bajo' };
function nivelGrupo(prioridad) { return NIVEL_GRUPO[prioridad] || 'Bajo'; }

module.exports = { NIVELES, NIVEL_GRUPO, nivelGrupo, PRIORITY_MATRIX, SLA_MINUTES, computePriority, computeDueDates, slaStatus };
