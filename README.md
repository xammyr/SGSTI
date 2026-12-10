# SGSTI-INDRA
Sistema de Gestión de Servicios de TI y Service Desk — Proyecto Final Integrador · UTP.

## Requisitos
- Windows 10/11.
- Node.js 22 o superior (incluye `node:sqlite`).
- Navegador actualizado.

## Instalación y ejecución en Windows
1. Descomprimir el ZIP en una carpeta, por ejemplo `C:\SGSTI-INDRA`.
2. Abrir CMD en la carpeta `sgsti-indra`.
3. Si `node_modules` no existe, ejecutar `npm install`.
4. Ejecutar `npm start`. La aplicación crea automáticamente el esquema SQLite si todavía no existe, sin borrar tablas ni registros.
5. **Primera instalación solamente, si deseas las cuentas y registros de demostración:** detener el servidor con `Ctrl + C` y ejecutar `npm run seed`; después volver a ejecutar `npm start`.
6. Abrir `http://localhost:3000`.

Para detener el servidor: `Ctrl + C`.

**Importante:** no ejecutar `npm run seed` sobre una base con información que se desea conservar. El comando carga datos iniciales y está destinado a la primera instalación. El esquema se inicializa automáticamente al arrancar. Las migraciones de la aplicación son aditivas y no eliminan tablas ni registros. El comando `npm run seed` es únicamente para una base nueva y vacía; no debe repetirse sobre una base con información.

## Usuarios de demostración
| Usuario | Contraseña | Rol |
|---|---|---|
| david | david123 | Service Desk / Soporte N1 |
| cfajardo | cfajardo123 | Soporte N2 — Infraestructura y Red |
| ccordero | ccordero123 | Especialista en Seguridad |
| diogo | diogo123 | Soporte N2 — Procesos y Aplicaciones |
| steven | steven123 | Administrador / Responsable TI |
| operador | operador123 | Usuario final |

Las credenciales son de demostración académica; no utilizarlas en producción.

## Funcionalidades
- Registro, asignación, escalamiento, resolución y cierre de tickets.
- Priorización automática por impacto y urgencia.
- Control de SLA, identificación de vencidos, tiempo de respuesta y resolución.
- Bitácora de acciones de tickets y problemas.
- Encuestas de satisfacción de 1 a 5 estrellas por el solicitante después de la resolución.
- Indicadores KPI globales y por mes/año, con datos de SQLite.
- Comparativos y gráficos de actividad mensual.
- Métricas de equipo según el técnico actualmente asignado.
- Gestión de problemas, causa raíz, análisis de 5 Porqués y vínculo a incidentes.
- Filtros de tickets por estado, prioridad, técnico y rango de fechas.
- Reportes CSV compatibles con Excel y reporte PDF mensual descargable.
- **Base de Conocimiento automática:** cada incidente que se resuelve crea un artículo KB (pendiente de revisión) o suma una ocurrencia al artículo de la misma incidencia (misma categoría y título, sin importar números como «#10»). Los artículos recurrentes pasan a tipo *Recurrente* y guardan el historial de incidentes y soluciones aplicadas. Las solicitudes de servicio no generan artículos.
- **Registro manual de incidencias nuevas o excepcionales:** desde *Base de Conocimiento → Registrar incidencia nueva / excepcional* (o desde un incidente resuelto con «Registrar manualmente en la KB»). También se pueden completar y marcar como revisados los artículos automáticos.
- **Tickets agrupados** por categoría y nivel, solo por nivel o en lista plana: **Crítico** = P1 y P2, **Medio** = P3, **Bajo** = P4, con matriz resumen de cantidades. La base de conocimiento también se agrupa por categoría y se filtra por origen, tipo y pendientes de revisión.
- CMDB conservada.
- Control de acceso por roles existente.

## Reportes
Desde el Dashboard se pueden descargar:
- Tickets mensuales: `/reports/tickets.csv?year=2026&month=12`
- Problemas: `/reports/problems.csv`
- Satisfacción: `/reports/satisfaction.csv`
- SLA: `/reports/sla.csv`
- Rendimiento del equipo: `/reports/team.csv`
- PDF mensual: `/reports/pdf?year=2026&month=12`

El CSV usa codificación UTF-8 con BOM y separador punto y coma para facilitar su apertura en Excel en configuración regional española. Los reportes PDF admiten `type=tickets`, `type=problems`, `type=satisfaction`, `type=sla` y `type=team`; sin tipo se genera el resumen mensual.

## Actualizar una instalación existente (sin perder datos)
1. Copiar los archivos nuevos **sin reemplazar** `db/sgsti.db`.
2. Ejecutar `npm start`: las columnas y tablas nuevas de la KB se agregan solas, sin borrar nada.
3. Opcional, una sola vez: `npm run kb:backfill` genera la KB a partir de los incidentes que ya estaban resueltos o cerrados. Es seguro repetirlo: no duplica artículos.

## Pruebas
Ejecutar `npm test`. Las pruebas automatizadas cubren autenticación, ciclo de tickets, prioridad, SLA, asignación, escalamiento, base de conocimiento automática y manual, agrupación de tickets, problemas, CMDB, dashboard, reportes y permisos (27 pruebas).

## Base de datos
SQLite se almacena por defecto en `db/sgsti.db`. Para usar otra ubicación, definir la variable de entorno `SGSTI_DB`. La aplicación aplica migraciones aditivas para conservar bases de datos anteriores.
