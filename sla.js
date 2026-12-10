// sla.js — Reglas de negocio ITIL: matriz de prioridad y control de SLA
// Basado en el SLA-INDRA-2026-001 (Cap. V del informe) y en el RF03/RF07.

// Matriz de prioridad Impacto x Urgencia (Cap. 5.2)
const MATRIZ_PRIORIDAD = {
  Alto:  { Alta: 'P1', Media: 'P1', Baja: 'P2' },
  Medio: { Alta: 'P1', Media: 'P2', Baja: 'P3' },
  Bajo:  { Alta: 'P2', Media: 'P3', Baja: 'P4' },
};

// Tiempos máximos de respuesta y resolución por prioridad (en minutos)
const SLA_MINUTOS = {
  P1: { respuesta: 15,  resolucion: 120 },
  P2: { respuesta: 30,  resolucion: 240 },
  P3: { respuesta: 60,  resolucion: 480 },
  P4: { respuesta: 240, resolucion: 1440 },
};

function calcularPrioridad(impacto, urgencia) {
  const fila = MATRIZ_PRIORIDAD[impacto];
  if (!fila || !fila[urgencia]) throw new Error('Impacto o urgencia inválidos');
  return fila[urgencia];
}

function calcularFechasLimite(prioridad, desde = new Date()) {
  const { respuesta, resolucion } = SLA_MINUTOS[prioridad];
  const fechaLimiteRespuesta = new Date(desde.getTime() + respuesta * 60000);
  const fechaLimiteResolucion = new Date(desde.getTime() + resolucion * 60000);
  return {
    fechaLimiteRespuesta: fechaLimiteRespuesta.toISOString(),
    fechaLimiteResolucion: fechaLimiteResolucion.toISOString(),
  };
}

// Estado semafórico del SLA de resolución: Dentro del SLA / Próximo a vencer / SLA incumplido
function estadoSLA(incidente, ahora = new Date()) {
  if (incidente.estado === 'Cerrado' || incidente.estado === 'Resuelto') {
    const limite = new Date(incidente.fecha_limite_resolucion);
    const resuelto = new Date(incidente.fecha_resolucion || incidente.fecha_registro);
    return resuelto <= limite ? 'Cumplido' : 'SLA incumplido';
  }
  const inicio = new Date(incidente.fecha_registro);
  const limite = new Date(incidente.fecha_limite_resolucion);
  const total = limite - inicio;
  const restante = limite - ahora;
  if (restante <= 0) return 'SLA incumplido';
  if (restante / total <= 0.25) return 'Próximo a vencer';
  return 'Dentro del SLA';
}

module.exports = { MATRIZ_PRIORIDAD, SLA_MINUTOS, calcularPrioridad, calcularFechasLimite, estadoSLA };
