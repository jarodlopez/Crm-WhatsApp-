# Progreso

Bitácora para retomar el trabajo en otra sesión. El diseño está en `ARQUITECTURA.md`.

## Estado

| Fase | Estado |
|---|---|
| 0. Arquitectura y plan | Terminada |
| 1. Base, tema, acceso y CI | Código listo. Falta: `/instalacion`, CI y primer build |
| 2. Datos, roles, reglas y datos demo | Reglas probadas en el emulador. API y datos demo escritos, sin pruebas de integración |
| 3. Bandeja y simulador | Servidor escrito. Faltan las pantallas |
| 4. Asignación y SLA | Servidor escrito y lógica con pruebas unitarias. Falta la pantalla de monitoreo |
| 5. Leads, negocio, pipeline y tareas | Servidor escrito. Faltan las pantallas |
| 6. Respuestas rápidas y campañas | Servidor escrito. Faltan las pantallas |
| 7. Analítica, auditoría y avisos | Servidor escrito. Faltan las pantallas |
| 8. Integración con Meta | Adaptador y webhook escritos. Nunca probados contra Meta real |
| 9. Despliegue y entrega | Pendiente |

## Dónde está cada cosa

- `src/shared`: reglas de negocio puras (SLA, asignación, permisos, segmentos, estadísticas, esquemas).
- `src/server/services`: una acción del negocio por función. `src/server/api`: los endpoints, con permiso y límite.
- `src/server/channels`: adaptadores. `simulator.ts` usa el mismo camino que un webhook real.
- `src/server/demo`: datos de demostración.
- `src/client` y `src/components`: sesión, tiempo real y piezas de interfaz.
- `src/app/(app)`: pantallas del negocio. El menú está en `src/components/shell/nav.ts`.

## Lo que sigue, en orden

1. Pantallas: bandeja, simulador, leads, pipeline, tareas, monitoreo, respuestas, campañas, analítica, auditoría, ajustes.
2. `/kodialabs` (superadmin) e `/instalacion`.
3. Pruebas de integración con el emulador y E2E del flujo principal.
4. CI, `vercel.json`, `.env.example`, `SETUP.md` y lista de costos.

## Para retomar

- Usar Node 24 (`firebase` 13 lo exige) y Java 25 para los emuladores (`firebase-tools` 16 lo exige).
- Emuladores: `npx --yes firebase-tools@16.0.1 emulators:start --project demo-kodialabs --only auth,firestore`.
- El entorno de Claude en la nube no abre los sitios de Meta, Firebase ni Vercel. La documentación se consultó por buscador; la de Next.js viene en `node_modules/next/dist/docs`.
