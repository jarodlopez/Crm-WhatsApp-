# Kodialabs CRM

CRM conversacional para WhatsApp, multiempresa. Varias personas de un negocio atienden sus números desde una sola bandeja, con reparto de chats, tiempos de respuesta, leads, pipeline, campañas y analítica.

Funciona completo en **modo demo**, con datos ficticios y un simulador de clientes. No necesita credenciales de Meta.

| Documento | Para qué |
|---|---|
| [SETUP.md](SETUP.md) | Publicarlo y conectar Firebase, Vercel, Meta, el número y el dominio |
| [COSTOS.md](COSTOS.md) | Precios y límites de cada servicio |
| [ARQUITECTURA.md](ARQUITECTURA.md) | Datos, permisos, flujos y decisiones |
| [PROGRESO.md](PROGRESO.md) | Qué está hecho, qué no se probó y cómo seguir |

## Correrlo en tu computadora

Necesitás [Node 24](https://nodejs.org) y [Java 25](https://adoptium.net), que usan los emuladores de Firebase.

```bash
npm install
npm run dev:demo
```

Abrí `http://localhost:3000` y elegí un rol para entrar. La primera vez tarda porque descarga los emuladores. Los datos viven en memoria: al cerrar se pierden.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run lint` y `npm run typecheck` | Estilo y tipos |
| `npm test` | Pruebas unitarias |
| `npm run test:rules` | Reglas de Firestore, en el emulador |
| `npm run test:integration` | Servidor completo, en el emulador |
| `npm run test:e2e` | Recorridos en navegador. Antes, una vez: `npx playwright install chromium` |
| `npm run build` | Compila para producción |
| `npm run publicar` | Publica reglas e índices en Firebase. También se puede desde `/instalacion` |

## Tecnología

Next.js 16 (App Router) y TypeScript estricto, Tailwind 4, Firebase Auth y Firestore, desplegado en Vercel. GitHub Actions corre estilo, tipos, pruebas y build en cada cambio.
