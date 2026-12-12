# klayhub-crm

KLAY Hub — B2B admin & operations console for sports clubs, built with
Nuxt 3, Vue 3, Nuxt UI, Tailwind and a Firebase serverless backend.

Multi-tenant template: each club deploys its own Firebase project + Vercel
deployment with its own credentials (`service-account.json`, env vars).
Current vertical: padel court-slot reservations (`/api/courts`,
`/api/club`, Stripe deposit holds via `server/utils/court-booking.ts`).

Fase B activa por defecto: recepción/check-in por reserva confirmada y
operación multi-sede. `FEATURE_CHECKIN_QR=0` o `FEATURE_MULTI_BRANCH=0`
desactivan cada módulo en la navegación de un despliegue.
Los agregadores Wellhub/TotalPass permanecen fuera del selector: su
validador es un mock y el endpoint responde 503 salvo en un entorno
de demo configurado explícitamente con `PARTNER_CHECKIN_MOCK=1`.

## Catálogo de navegación (demo)

`node scripts/bootstrap-demo.mjs --apply` carga, **solo sobre un
Firestore vacío**, dos sedes, cinco canchas, tres instructores, un plan
de prueba y contenido
comercial etiquetado DEMO. Crea una cuenta de cada rol del Hub con
contraseñas aleatorias en `.staff-bootstrap-credentials.json` (ignorado por
Git; permisos `600`). No crea clientes ni reservas. El plan demo permite
inscribir clientes con un primer pago manual en efectivo (sin Stripe).
El anticipo del club
queda en `0%` para explorar las reservas sin Stripe y la venta de anuncios
queda desactivada. **No son datos ni ofertas publicables**. Las reglas e
índices se despliegan por separado con Firebase CLI. No ejecutar el viejo
`scripts/seed.mjs` en un club real: usa contraseñas y PIN conocidos.

Sibling repo: `klayhub-app` — member-facing Flutter app.

See `AGENTS.md` for the permission matrix and `FIRESTORE.md` for the data
model.

## Firebase del nuevo club

El archivo local `.env` (ignorado por Git) contiene
`NUXT_PUBLIC_FIREBASE_CONFIG`, extraído de `config-firebase-new.md`.
`service-account.json` (también ignorado por Git) ya está en la raíz y
coincide con el proyecto web. En Vercel, define
`FIREBASE_SERVICE_ACCOUNT` con el contenido completo del JSON. Configura
también `NUXT_PUBLIC_FIREBASE_CONFIG` en Vercel; `.env` solo funciona
localmente. No envíes la clave privada por chat ni la incluyas en Git.
