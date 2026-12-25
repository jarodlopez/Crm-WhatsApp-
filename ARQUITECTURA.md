# Arquitectura de Kodialabs CRM

CRM conversacional multiempresa para WhatsApp. Este documento explica cómo está hecho, por qué, y en qué orden se construye. Si algo del código contradice este archivo, el código manda y hay que corregir el archivo.

## 1. Idea general

```mermaid
flowchart LR
  subgraph Navegador
    UI[Interfaz Next.js]
  end
  subgraph Vercel
    API[API por negocio<br/>permiso + validación + límite]
    WH[Webhook de canales]
    TICK[Tick: SLA, cola, campañas,<br/>recordatorios]
  end
  subgraph Firebase
    AUTH[Auth]
    FS[(Firestore)]
  end
  META[WhatsApp Cloud API]
  SIM[Simulador]

  UI -- "lee en tiempo real (reglas)" --> FS
  UI -- "escribe siempre por aquí" --> API
  UI --> AUTH
  API --> FS
  WH --> FS
  TICK --> FS
  API <--> META
  META --> WH
  SIM -- "mismo formato y firma que Meta" --> WH
```

Tres reglas sostienen todo el diseño:

1. **Se lee directo, se escribe por el servidor.** El navegador escucha Firestore en tiempo real, limitado por reglas. Toda escritura pasa por la API, que valida permiso, datos y límite de peticiones. La única excepción es la presencia ("Ana está escribiendo"), que el navegador escribe en un documento propio y acotado por reglas.
2. **La lógica de negocio es pura.** SLA, asignación, enrutamiento, segmentos, costos y métricas son funciones sin base de datos, en `src/shared`. Se prueban solas y las usan igual el servidor, la interfaz y los datos demo.
3. **El simulador no es un atajo.** Genera el mismo JSON que manda Meta, lo firma y entra por el mismo webhook. Lo que funciona en demo recorre el camino de producción.

## 2. Decisiones y su porqué

| Decisión | Motivo | Qué se descartó |
|---|---|---|
| Next.js 16 (App Router), Node 24 | `firebase` 13 exige Node 24.12 o superior y `firebase-admin` 14 exige Node 22 o superior | Node 22 |
| TypeScript 6.0 y ESLint 9 | `eslint-config-next` 16.5 pide TypeScript menor que 6.1, y su plugin de React llega hasta ESLint 9 | TypeScript 7, ESLint 10 (todavía sin soporte del ecosistema) |
| API con ID token en `Authorization` | Sin cookies de sesión no hay CSRF que mitigar, y es el mismo token que usan las reglas | Cookies de sesión |
| Un registro central de endpoints por negocio | No se puede registrar un endpoint sin declarar permiso, esquema y límite. Un test lo comprueba | Un archivo suelto por ruta |
| Rol y equipos en `members/{uid}`, no en el token | Un cambio de rol aplica al instante. Los *custom claims* tardan hasta una hora en refrescarse | Roles en *custom claims* (solo se usa para superadmin) |
| Identidad del cliente en documentos aparte | Desde 2026 WhatsApp puede omitir el teléfono si la persona usa nombre de usuario y mandar solo un ID (BSUID) | Usar el teléfono como llave |
| "Tick" disparado por varios orígenes | Los cron de Vercel Hobby corren una vez al día. El tick lo disparan también las pantallas abiertas, con candado para que corra una sola vez | Depender solo del cron |
| Métricas en agregados por día y equipo | Un tablero de 30 días lee decenas de documentos, no miles de mensajes | Calcular leyendo mensajes |
| Multimedia en Firestore por trozos, o en Cloud Storage | Cloud Storage exige el plan Blaze. En demo funciona sin tarjeta y en producción se activa con una variable | Solo Cloud Storage |
| Consultas como datos, en `src/shared/queries.ts` | El navegador y el servidor arman la misma consulta, y un test comprueba que cada una tenga su índice | Escribir cada consulta donde se usa |
| Repartir sin candados y escribir con condición | Con transacciones, varios clientes escribiendo a la vez se esperaban entre ellos hasta 20 segundos | Una transacción que bloquea al equipo |
| Límites y candados se borran en el mantenimiento diario | El borrado automático de Firestore (TTL) exige facturación activa y rompería la publicación en el plan gratis | TTL |
| Firestore por REST en producción | En funciones sin servidor arranca más rápido que gRPC. La integración corre de las dos formas | Solo gRPC |

## 3. Aislamiento entre negocios

Todo lo de un negocio vive bajo `tenants/{negocio}`. No hay colecciones compartidas entre negocios, salvo índices internos que ningún cliente puede leer. Tres capas independientes lo protegen:

- **Reglas de Firestore**: exigen ser miembro activo del negocio que aparece en la ruta.
- **API**: arma el contexto (negocio, miembro, rol, equipos) desde la base de datos, nunca desde lo que diga el navegador.
- **Webhook**: el negocio se resuelve por el `phone_number_id` registrado, no por datos del mensaje.

El superadmin gestiona negocios, planes y límites, pero **no lee conversaciones ni leads** de los clientes.

## 4. Modelo de datos

Fechas en milisegundos UTC (número). La única excepción es la presencia, que escribe el navegador: usa la hora del servidor de Firestore y las reglas la comprueban.

| Ruta | Contenido | Quién lee |
|---|---|---|
| `users/{uid}` | Perfil global y negocios a los que pertenece | La propia persona |
| `plans/{id}` | Planes y límites | Superadmin |
| `tenants/{t}` | Datos del negocio, horarios, feriados, sucursales, catálogo, etapas, campos, etiquetas, reglas de enrutamiento, límites | Miembros |
| `…/members/{uid}` | Rol, equipos, habilidades, disponibilidad, horario, carga actual | Miembros |
| `…/teams/{id}` | Estrategia de asignación y metas de SLA | Miembros |
| `…/channels/{id}` | Número o canal, estado y límites. Sin secretos | Miembros |
| `…/leads/{id}` | Ficha del lead | Según rol |
| `…/leads/{id}/timeline/{id}` | Línea de tiempo | Según rol |
| `…/conversations/{id}` | Conversación: estado, responsable, SLA, ventana de 24 h | Según rol |
| `…/conversations/{id}/messages/{id}` | Mensajes, notas internas y eventos | Según rol |
| `…/conversations/{id}/assignments/{id}` | Historial de asignación, con motivo y nota | Según rol |
| `…/conversations/{id}/presence/{uid}` | Quién está viendo o escribiendo | Según rol |
| `…/tasks/{id}` | Tareas y recordatorios | Responsable, su supervisor y admin |
| `…/quickReplies/{id}` | Respuestas rápidas | Quien atiende |
| `…/templates/{id}` | Plantillas de WhatsApp | Quien atiende |
| `…/segments/{id}`, `…/campaigns/{id}` | Segmentos y campañas | Admin, supervisor y lectura |
| `…/campaigns/{id}/recipients/{lead}` | Cola de envío | Admin |
| `…/notifications/{id}` | Avisos personales | Destinatario |
| `…/audit/{id}` | Auditoría | Admin |
| `…/stats/{día_equipo_n}` | Agregados | Solo servidor |
| `…/media/{id}` y `chunks` | Archivos | Solo servidor (la API revisa el permiso) |
| `…/identities/{llave}` | Teléfono o BSUID hacia lead y conversación | Solo servidor |
| `…/usage/{canal_mes_n}` | Consumo de mensajes del mes, en particiones | Solo servidor |
| `channelIndex/{phone_number_id}` | A qué negocio pertenece un número | Solo servidor |
| `secrets/{t}__{canal}` | Token cifrado | Solo servidor |
| `rateLimits/{llave}`, `locks/{llave}` | Límites de peticiones y candados | Solo servidor |

**Lead y contacto son lo mismo.** Una persona es un lead con una etapa. Puede tener una conversación por cada número del negocio. El responsable del lead y el de su conversación abierta se mueven juntos.

**Estados de una conversación.** `abierta`, `cerrada` y `latente`. Latente es la que creó una campaña y el cliente todavía no respondió: no aparece en la bandeja, así un envío a mil personas no la llena.

**Duplicados.** Cada ficha guarda si comparte teléfono o correo con otra (`duplicated`). Al fusionar, la conversación sigue por el número al que escribe el cliente.

**Identidad.** Al llegar un mensaje se busca primero por BSUID y después por teléfono. Si aparecen los dos, quedan enlazados al mismo lead. Así, si más adelante la persona oculta su teléfono, la conversación continúa donde estaba.

## 5. Permisos

| Acción | Superadmin | Admin | Supervisor | Asesor | Lectura |
|---|:-:|:-:|:-:|:-:|:-:|
| Negocios, planes y límites | Sí | | | | |
| Ajustes, usuarios, equipos, números | | Sí | | | |
| Ver conversaciones y leads | | Todo | Sus equipos | Propios y cola de su equipo | |
| Responder | | Todo | Sus equipos | Propios | |
| Tomar de la cola | | Sí | Sí | Sí | |
| Asignar y reasignar a otros | | Sí | Sus equipos | Solo transferir los propios, con nota | |
| Importar leads | | Sí | Sí | | |
| Exportar leads | | Sí | Sus equipos | | |
| Fusionar duplicados | | Sí | Sus equipos | | |
| Campañas, segmentos y plantillas | | Gestiona | Ve | | Ve |
| Respuestas rápidas | | Todas | Las de su equipo y propias | Propias | |
| Monitoreo de SLA | | Sí | Sus equipos | | |
| Analítica | | Todo | Sus equipos | | Todo |
| Auditoría | | Sí | | | |

La matriz vive en `src/shared/permissions.ts`. La usan la API para autorizar y la interfaz para mostrar u ocultar. Las reglas de Firestore la repiten en su propio lenguaje, y `tests/rules` comprueba que coincidan.

## 6. Flujos

### 6.1 Entra un mensaje

1. `POST /api/webhooks/whatsapp` lee el cuerpo sin procesar y valida la firma `X-Hub-Signature-256`.
2. El `phone_number_id` indica negocio y canal.
3. Una transacción busca la identidad, crea o reabre lead y conversación, guarda el mensaje, abre la ventana de 24 h, arranca el reloj de SLA y suma a las métricas.
4. **Idempotencia**: el ID del documento sale del ID de WhatsApp. Si Meta repite el aviso, el documento ya existe y no pasa nada.
5. Si trae `referral` (anuncio de clic a WhatsApp), se guardan anuncio, titular, enlace y `ctwa_clid` en el lead.
6. Si el texto es una palabra de baja ("BAJA", "STOP"), se revoca el consentimiento y se confirma.
7. Se aplica el enrutamiento y, ya fuera de la transacción, la asignación automática.
8. Si algo falla, se responde 500 y Meta reintenta. Un chat que quedó sin repartir lo toma la siguiente revisión.

Meta manda la hora en segundos enteros. Los mensajes del mismo segundo se ordenan por llegada.

### 6.2 Asignación

Primero las **reglas de enrutamiento** (canal, anuncio, campaña o palabras clave) eligen equipo, habilidad y, si se quiere, asesores concretos. Después el equipo aplica su estrategia: manual, por turno (*round robin*), por carga o por habilidad.

Solo participa quien está activo, disponible, dentro de su horario y por debajo de su máximo de chats. Cada asignación guarda **el motivo** en el historial ("Por carga: tenía 3 chats, el menor del equipo").

- **Quien ya atendió a la persona la recibe de nuevo** si está disponible, también en equipos manuales. Es configurable.
- **Quien devolvió un chat a la cola no lo vuelve a recibir** hasta que se cierre y se abra otra vez.
- **Sin bloqueos.** Se decide con una foto del equipo y se escribe solo si el chat y la persona elegida siguen iguales. Si otro reparto se adelantó, se decide otra vez con datos nuevos, hasta 12 intentos. Dos mensajes simultáneos no se esperan ni caen mal repartidos.

### 6.3 SLA

- **Primera respuesta**: del primer mensaje del cliente a la primera respuesta humana.
- **Respuesta promedio**: cada vez que el cliente queda esperando.
- **Resolución**: de la apertura al cierre.

El reloj cuenta solo horario hábil, descontando feriados, en la zona horaria del negocio. El semáforo cambia a amarillo al llegar al porcentaje de aviso configurado y a rojo al vencer. Las respuestas automáticas no cuentan como atención.

### 6.4 Sale un mensaje

1. Se comprueba el permiso y la **ventana de 24 h**. Cerrada, solo se permite una plantilla aprobada.
2. El mensaje se guarda "en cola" con el ID que generó el navegador, así un doble clic no lo duplica.
3. Se envía por el adaptador del canal. Al confirmarse, se registra la respuesta en el SLA. Si falla, queda marcado con el motivo y opción de reintentar.
4. Los estados (entregado, leído) llegan por webhook y nunca retroceden. WhatsApp omite "entregado" si el mensaje se lee de inmediato, así que "leído" cuenta como ambos.

### 6.5 Campañas

Segmento → se excluye a quien no dio consentimiento → destinatarios en cola → envío por lotes dentro del límite por minuto y del límite diario del número → reintentos con espera creciente solo en errores temporales → métricas por estados.

Las métricas se cuentan sobre los destinatarios, que son la fuente real. No hay contadores que se desvíen ni un documento que reciba miles de escrituras seguidas.

Un destinatario reclamado que quedó sin confirmar **no se reenvía**: es preferible un mensaje menos que uno repetido y cobrado dos veces.

### 6.6 Tick

`tick(negocio)` revisa SLA por vencer y vencidos, reasigna, reparte la cola, avanza campañas y manda recordatorios. Lo disparan:

- las pantallas abiertas, una vez por minuto;
- el cron de Vercel (`/api/cron/tick`);
- cualquier programador externo que conozca `CRON_SECRET`.

Un candado por negocio, sin transacción, evita ejecuciones simultáneas. Cada paso va por separado: si uno falla, los demás siguen y el que falló se intenta en la próxima revisión.

Una vez al día, el cron además corrige contadores de carga, borra avisos de más de 45 días y límites vencidos, y renueva la demo.

### 6.7 Analítica

Cada evento suma, en la misma transacción, a un documento por **día, equipo y partición**. El tablero lee solo esos documentos, y la comparación con el periodo anterior es la misma consulta con otras fechas. Un supervisor recibe únicamente las métricas de sus equipos porque el servidor filtra por equipo.

## 7. Canales

`src/server/channels` define una interfaz única (`ChannelAdapter`): enviar texto, multimedia y plantillas, marcar como leído, descargar archivos e interpretar webhooks.

| Adaptador | Estado |
|---|---|
| `simulador` | Completo. Es el que usa el modo demo |
| `whatsapp` | Completo, contra Graph API v27.0. Requiere credenciales para probarse con Meta |
| `instagram`, `messenger` | Interfaz lista. Declaran sus capacidades y rechazan envíos con un mensaje claro |

**Lo que cambió en Meta durante 2026 y el sistema ya contempla:**

- Desde el 1 de octubre de 2026 los mensajes de servicio se cobran, con 1.000 gratis por número al mes. Las plantillas de utilidad dentro de la ventana de 24 h también. El CRM lleva la cuenta por número.
- El teléfono puede no venir en el webhook. Se usa el BSUID para identificar y para responder (campo `recipient`).
- Embedded Signup v2 y v3 quedaron obsoletos en octubre de 2026. La versión ahora se elige en la configuración de Facebook Login for Business.
- Un usuario puede darse de baja de mensajes de marketing desde WhatsApp. Llega por el webhook `user_preferences` y se aplica como baja.

## 8. Seguridad

- Sin secretos en el repositorio. `.env.example` lista todas las variables.
- Tokens de Meta cifrados con AES-256-GCM. La llave vive solo en variables de entorno.
- Cada endpoint declara permiso, esquema (Zod) y límite de peticiones.
- Límites en memoria para todo, y en Firestore para lo sensible (acceso demo, envíos, importaciones, campañas).
- Comparación en tiempo constante para firmas y secretos.
- Cabeceras de seguridad en todas las páginas: CSP, HSTS, sin marcos externos.
- El token de Meta solo viaja a dominios de Meta, también al descargar archivos.
- Un número se activa solo después de comprobar su token. Nadie puede quedarse con el de otro negocio.
- Las exportaciones CSV neutralizan fórmulas.
- Un negocio demo **no puede conectar un número real**, para que los datos ficticios nunca reciban mensajes de verdad.
- Auditoría de acciones sensibles con autor, fecha y detalle.

## 9. Modo demo

Con `NEXT_PUBLIC_DEMO_MODE=true`:

- El acceso muestra un botón por rol, sin contraseñas en el navegador: el servidor emite un token para la cuenta demo.
- Hay tres negocios de ejemplo (clínica, dealer y tienda) con datos recientes y 60 días de métricas.
- El simulador permite escribir como cliente, llegar desde un anuncio y mandar ráfagas.
- Los datos se reinician con un botón, y solos cada 20 horas. Los chats abiertos se ponen en hora cada 3, para que no se vean todos vencidos.
- Lo que alguien cree en la consola de Kodialabs de la demo se borra en la siguiente recarga.
- Agregar personas o negocios no crea cuentas reales.

Al apagarlo, las cuentas demo dejan de funcionar y sus negocios quedan quietos. `/instalacion` permite borrarlos sin tocar los reales.

## 10. Pruebas

| Tipo | Qué cubre | Comando |
|---|---|---|
| Unitarias | SLA, asignación, enrutamiento, segmentos, costos, teléfonos, CSV, métricas, permisos, índices | `npm test` |
| Reglas | Aislamiento entre negocios y matriz de permisos, con emulador | `npm run test:rules` |
| Integración | Webhook firmado, idempotencia, concurrencia, asignación, SLA, campañas, API, adaptador de Meta con respuestas simuladas, demo | `npm run test:integration` |
| Navegador | Flujo principal entre dos personas, roles, campañas, importación, pipeline, ajustes, móvil y accesibilidad (axe) en los dos temas | `npm run test:e2e` |

Las tres últimas levantan los emuladores solas. Necesitan Node 24 y Java 25. Con `FIRESTORE_PREFER_REST=true` la integración usa REST, como producción.

## 11. Plan por fases

| Fase | Contenido | Se cierra cuando |
|---|---|---|
| 0 | Arquitectura y plan | Este documento está en el repo |
| 1 | Base, tema, acceso, CI | Compila, pasa lint y se puede entrar |
| 2 | Datos, roles, reglas, auditoría, datos demo | Los tests de reglas pasan en el emulador |
| 3 | Bandeja y simulador | Un mensaje simulado llega, se responde y se lee |
| 4 | Asignación y SLA | Tests unitarios y de integración pasan |
| 5 | Leads, negocio, pipeline, tareas | Importar, fusionar, mover etapa y exportar funcionan |
| 6 | Respuestas rápidas y campañas | Una campaña simulada termina con métricas |
| 7 | Analítica, auditoría y avisos | El tablero cuadra con los datos |
| 8 | Integración con Meta | Webhook firmado y adaptador probados con respuestas simuladas de Graph |
| 9 | Despliegue y entrega | E2E en verde, SETUP.md y costos listos |

El avance real está en `PROGRESO.md`.

## 12. Fuentes consultadas

Meta: [webhook](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint), [mensajes de texto y referral](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/text/), [estados](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status), [BSUID](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids/), [preferencias de usuario](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/user_preferences/), [precios](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing), [cambios de precio](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages), [límites de mensajería](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits), [rendimiento](https://developers.facebook.com/documentation/business-messaging/whatsapp/throughput/), [Embedded Signup](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/implementation/), [alta de clientes](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-customers-as-a-tech-provider), [Graph API v27.0](https://developers.facebook.com/blog/post/2026/11/04/introducing-graph-api-v27-and-marketing-api-v27/).

Vercel: [cron](https://vercel.com/docs/cron-jobs/manage-cron-jobs), [límites](https://vercel.com/docs/limits), [límites de funciones](https://vercel.com/docs/functions/limitations), [Git](https://vercel.com/docs/git). Firebase: [precios](https://firebase.google.com/pricing), [cuotas de Firestore](https://firebase.google.com/docs/firestore/quotas), [TTL](https://firebase.google.com/docs/firestore/ttl), [reglas](https://firebase.google.com/docs/firestore/security/rules-conditions), [creación de índices](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.collectionGroups.indexes/create), [Admin SDK 14](https://firebase.google.com/support/release-notes/admin/node). Next.js: documentación incluida en `node_modules/next/dist/docs`.

El entorno donde se construyó no podía abrir esos sitios directamente. Se consultaron por buscador, así que conviene contrastar precios y campos con la página viva antes de conectar un número real.
