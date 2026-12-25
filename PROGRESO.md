# Progreso

Bitácora para retomar el trabajo en otra sesión. Última actualización: 25 de diciembre de 2026.

## Estado

| Fase | Estado |
|---|---|
| 0. Arquitectura y plan | Terminada |
| 1. Base, tema, acceso y CI | Terminada |
| 2. Datos, roles, reglas y datos demo | Terminada |
| 3. Bandeja y simulador | Terminada |
| 4. Asignación y SLA | Terminada |
| 5. Leads, negocio, pipeline y tareas | Terminada |
| 6. Respuestas rápidas y campañas | Terminada |
| 7. Analítica, auditoría y avisos | Terminada |
| 8. Integración con Meta | Código terminado y probado con respuestas simuladas. **Nunca habló con Meta de verdad** |
| 9. Despliegue y entrega | Documentos listos. **Falta publicarla**: necesita tus cuentas de Vercel y Firebase |

## Lo que sigue

1. Crear la rama `main` (la producción de Vercel sale de ahí).
2. Seguir SETUP.md, parte A: Vercel, Firebase y `/instalacion`. Con eso queda la demo en internet.
3. Seguir la parte B con un número de prueba, y revisar la lista de abajo.

## Qué no se pudo probar

Este entorno no abre los sitios de Meta, Firebase ni Vercel, y no hay credenciales. Falta comprobar con servicios reales:

- **Vercel**: el despliegue, el cron, y los tiempos de respuesta con la base de datos a distancia.
- **Firebase**: publicar reglas e índices desde `/instalacion`, crear cuentas reales y los correos para cambiar la contraseña. Contra el emulador funciona todo lo que el emulador permite.
- **Meta**: conectar un número, registrar el PIN, recibir y enviar mensajes, archivos y plantillas, los estados de entrega y los errores reales. El webhook y el adaptador se probaron con el formato que publica Meta.
- **Cloud Storage**: opcional, para archivos de más de 5 MB. Sin él se guardan en Firestore, y eso sí está probado.
- **Embedded Signup**: necesita una app aprobada. Está apagado.
- **Tarifas de Latinoamérica**: las cifras salen de terceros. Ver COSTOS.md.
- **Mucho volumen**: se probó con decenas de chats a la vez, no con miles.

## Decisiones que conviene conocer

- **La revisión periódica necesita a alguien conectado, o Vercel Pro.** El reparto de chats es inmediato. Los SLA vencidos, las campañas y los recordatorios se revisan cada minuto mientras alguien tenga el CRM a la vista. Con todo cerrado dependen del cron: una vez al día en Vercel Hobby, cada minuto en Pro con el cambio del paso 10 de SETUP.md.
- **La demo comparte datos entre quienes entran** y se reinicia sola cada 20 horas.
- **Un número con conversaciones no se borra**, se desactiva, para no perder el historial.
- **Coexistencia** (usar el mismo número en el teléfono y en el CRM) no está incluida: exige una variante de Embedded Signup.

## Ideas para después

No se pidieron y no están hechas: Instagram y Messenger (la interfaz de canales está lista), cobro automático de los planes, aplicación para el teléfono con avisos, respuestas con inteligencia artificial.

## Dónde está cada cosa

- `src/shared`: reglas de negocio puras (SLA, asignación, permisos, segmentos, estadísticas, esquemas, consultas).
- `src/server/services`: una acción del negocio por función. `src/server/api`: los endpoints, con permiso y límite.
- `src/server/channels`: adaptadores. `simulator.ts` usa el mismo camino que un webhook real.
- `src/server/demo`: datos de demostración.
- `src/client` y `src/components`: sesión, tiempo real y piezas de interfaz.
- `src/app/(app)`: pantallas del negocio. El menú está en `src/components/shell/nav.ts`.
- `tests`: unitarias, reglas, integración y navegador.

## Para retomar

- Node 24 y Java 25. Todo se corre con los comandos del README.
- Una sesión de Claude Code en la nube trae versiones anteriores. Esto la prepara en medio minuto, desde la carpeta del repositorio:

  ```bash
  V=https://nodejs.org/dist/latest-v24.x
  mkdir -p ~/node24
  curl -fsSL "$V/$(curl -fsSL $V/SHASUMS256.txt | awk '/linux-x64.tar.xz/ {print $2}')" | tar -xJ --strip-components=1 -C ~/node24
  apt-get update -qq && apt-get install -y -qq openjdk-25-jre-headless
  export JAVA_HOME=/usr/lib/jvm/java-1.25.0-openjdk-amd64
  export PATH=~/node24/bin:$JAVA_HOME/bin:$PATH
  npm ci
  ```

- Una consulta nueva va en `src/shared/queries.ts` y su índice en `firestore.indexes.json`. Si falta, `npm test` lo dice.
- Un endpoint nuevo va en `src/server/api`, con su permiso y su límite. La matriz de permisos está en `src/shared/permissions.ts` y su copia para lectura, en `firestore.rules`.
- La documentación de Next.js viene en `node_modules/next/dist/docs`.
