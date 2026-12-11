# GiftsCraft — Arquitectura

Versión 0.1 · Fase 0

## 1. Decisión de stack

| Capa | Decisión | Motivo |
|---|---|---|
| Lenguaje | JavaScript ES2022, módulos nativos (`type="module"`) | Cero transpilación. `import` real, no bundler. |
| UI | **Vanilla JS + plantillas `<template>`** | La app tiene ~8 vistas; un framework añadiría 40–80 KB y un paso de build para ahorrar poco. Los componentes son funciones que devuelven `HTMLElement`. |
| Estilos | **Tailwind v4 compilado en autoría a `assets/css/styles.css` (commiteado)** | `theme.css` se exporta de `DESIGN.md` con `designmd export --format css-tailwind`. Sin CDN en producción (el Play CDN pesa ~120 KB y compila en el navegador). |
| Auth | Firebase Authentication, `GoogleAuthProvider`, `signInWithPopup` con fallback a `signInWithRedirect` | Único login requerido. |
| Datos | Firestore (modular SDK v10+, ESM desde `gstatic`) | Listeners `onSnapshot`, reglas declarativas. |
| Hosting | **Firebase Hosting y GitHub Pages**, un solo `dist/` | Estático puro en ambos. Hosting aporta cabeceras de caché por ruta, rollback y dominio propio; Pages aporta ~10× de cuota de banda ancha. Rutas relativas + hash hacen el mismo artefacto válido en raíz y en subpath. |
| Routing | Hash router (`#/g/<groupId>/...`) | Ningún host reescribe rutas; el hash evita 404 al recargar y mantiene el artefacto válido bajo subpath. |
| Build | **Opcional**, solo para CSS | `npm run css` en local; el repo contiene el CSS compilado. |

Descartado explícitamente: Vite como requisito (el usuario debe poder clonar y servir),
Preact/Alpine (no compensan con 8 vistas), SSR (imposible en Pages), backend propio
(contra la restricción del proyecto).

## 2. Capas

```
┌─────────────────────────────────────────────┐
│  Vistas (views/*.js)                        │  renderizan DOM, no hablan con Firestore
├─────────────────────────────────────────────┤
│  Componentes (ui/*.js)                      │  tarjetas, insignias, hojas modales
├─────────────────────────────────────────────┤
│  Store (store.js)                           │  estado por grupo + suscripción (pub/sub)
├─────────────────────────────────────────────┤
│  Dominio (rules-engine.js, draw-algorithm.js,│  lógica pura, testeable sin red
│           money.js, visibility.js,           │
│           config-validator.js)               │
├─────────────────────────────────────────────┤
│  Acceso a datos (groups.js, wishes.js,       │  CRUD + onSnapshot + transacciones
│  chat.js, auth.js)                           │
├─────────────────────────────────────────────┤
│  Firebase SDK                                │
└─────────────────────────────────────────────┘
```

Regla de dependencia: **las capas de arriba importan a las de abajo, nunca al revés.**
`rules-engine.js`, `money.js` y `draw-algorithm.js` no importan Firebase: son funciones
puras y se pueden probar con `node --test` sin emulador.

## 3. Árbol de ficheros

```
gifts-craft/
├── index.html                  # shell + <template> de todas las vistas
├── 404.html                    → no necesario con hash routing (el workflow no lo publica)
├── DESIGN.md
├── AGENTS.md                   # (protegido: ver docs/PROJECT-CONTEXT.md)
├── firestore.rules
├── firebase.json               # hosting (dist + cabeceras) y reglas de Firestore
├── .firebaserc                 # id del proyecto por defecto
├── package.json                # devDependencies: tailwindcss, firebase-tools (no runtime)
├── README.md
├── docs/
│   ├── PROJECT-CONTEXT.md
│   ├── PRODUCT-SPEC.md
│   ├── ARCHITECTURE.md
│   ├── DATA-MODEL.md
│   └── RULES-ENGINE.md
├── assets/
│   ├── css/
│   │   ├── theme.css           # generado desde DESIGN.md (tokens)
│   │   └── styles.css          # compilado, commiteado
│   ├── img/fallback-store.svg
│   └── icons/                  # iconos de línea 20px, sprite SVG
├── js/
│   ├── firebase-config.js      # SOLO config pública
│   ├── firebase.js             # init + exports de auth/db
│   ├── auth.js                 # login/logout, sesión, perfil
│   ├── router.js               # hash router + guardas
│   ├── store.js               # estado del grupo activo + suscripciones
│   ├── groups.js              # crear/unirse/miembros/roles/código invitación
│   ├── wishes.js              # CRUD deseos, reservas, compras, transacciones
│   ├── draw-algorithm.js      # sorteo con exclusiones (puro)
│   ├── rules-engine.js        # presets, validación, permisos derivados (puro)
│   ├── money.js               # céntimos, reparto, formato (puro)
│   ├── metadata.js            # Microlink + normalización de URL + buscador tiendas
│   ├── chat.js                # hilos de negociación y chat por destinatario
│   ├── visibility.js          # alias, redacción por destinatario (puro)
│   └── ui/
│       ├── cards.js           # tarjeta de deseo, tarjeta de miembro
│       ├── sheet.js           # hoja modal accesible (focus trap)
│       ├── badges.js          # insignias de estado
│       ├── money-calc.js      # calculadora de cuotas
│       └── toast.js
├── views/
│   ├── login.js
│   ├── dashboard.js
│   ├── create-group.js        # asistente de reglas
│   ├── group.js               # pestañas por miembro + panel admin
│   ├── admin.js               # matriz de exclusiones, sorteo, reglas
│   └── chat.js
└── tests/
    ├── draw-algorithm.test.js
    ├── money.test.js
    └── rules-engine.test.js
```

## 4. Flujo de datos

```
Auth state ──▶ router ──▶ vista ──▶ store.subscribe(groupId)
                                   │
Firestore onSnapshot(groups/{g}) ──┤
Firestore onSnapshot(members) ─────┤──▶ store.state ──▶ re-render selectivo
Firestore onSnapshot(wishes) ──────┘
```

- **Un solo store por grupo activo.** Cambiar de grupo desuscribe todo (evita listeners
  huérfanos y fugas de datos entre grupos).
- El store aplica `visibility.redactFor(viewerUid)` **antes** de exponer el estado a
  las vistas. La vista nunca ve un campo prohibido: no puede "olvidarse" de ocultarlo.
- Re-render por `requestAnimationFrame` agrupado; sin virtual DOM. Las listas de deseos
  se reutilizan por `wishId` para no perder foco ni scroll.

## 5. Orden de arranque (index.html)

1. Carga `theme.css` + `styles.css`.
2. Carga `js/app.js` como módulo (importa router).
3. Router evalúa sesión → `login` o `dashboard`.
4. Nunca se renderiza contenido de grupo antes de resolver la sesión: flash de datos
   de otro usuario es un bug de seguridad visual.

## 6. Reglas de implementación

- **Transacciones** para todo lo que toca contadores o exclusividad: reservar un regalo,
  unirse a un regalo, sortear, unirse a un grupo. `runTransaction` con re-lectura.
- **Idempotencia**: reservar dos veces seguidas no debe duplicar al comprador; se
  comprueba `buyers.some(b => b.uid === uid)` dentro de la transacción.
- **Batches** para cambios multi-documento (crear grupo + member + user.groupIds).
- **Sin listeners globales**: cada vista limpia sus `unsubscribe` en `destroy()`.
- **Errores**: mapear códigos de Firestore (`permission-denied`, `unavailable`) a
  mensajes en español; nunca mostrar el código crudo.
- **Sin `innerHTML` con datos de usuario** (XSS). Solo `textContent` y `createElement`.
  Las URLs se validan con `new URL()` y se limitan a `http:`/`https:`.

## 7. Plantillas de búsqueda multi-tienda

```js
const STORES = [
  { id: 'amazon',    name: 'Amazon.es',        url: q => `https://www.amazon.es/s?k=${q}` },
  { id: 'aliexpress',name: 'AliExpress',       url: q => `https://es.aliexpress.com/w/wholesale-${q}.html` },
  { id: 'elcorte',   name: 'El Corte Inglés',  url: q => `https://www.elcorteingles.es/search/?s=${q}` },
  { id: 'pccomp',    name: 'PcComponentes',    url: q => `https://www.pccomponentes.com/search/?query=${q}` },
  { id: 'mediamarkt',name: 'MediaMarkt',       url: q => `https://www.mediamarkt.es/es/search.html?query=${q}` },
  { id: 'google',    name: 'Google Shopping',  url: q => `https://www.google.com/search?tbm=shop&q=${q}` }
];
```

`q = encodeURIComponent(term.trim())`. Añadir/quitar tiendas es un cambio de datos, no
de UI: el buscador se genera en bucle.

## 8. Metadatos de producto

```js
// js/metadata.js
export async function fetchMetadata(url, { timeoutMs = 8000 } = {}) {
  const normalized = normalizeUrl(url);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(
      `https://api.microlink.io/?url=${encodeURIComponent(normalized)}&meta=true`,
      { signal: ctrl.signal }
    );
    if (!res.ok) return { ok: false, reason: res.status === 429 ? 'rate_limited' : 'blocked' };
    const { status, data } = await res.json();
    if (status !== 'success') return { ok: false, reason: 'unparsable' };
    return { ok: true, data: mapMicrolink(data, normalized) };
  } catch (e) {
    return { ok: false, reason: e.name === 'AbortError' ? 'timeout' : 'network' };
  } finally { clearTimeout(t); }
}
```

Límites conocidos del plan gratuito de Microlink: cuota diaria baja y 429 con frecuencia
en horas punta. Por eso el fallback manual **es el camino normal**, no la excepción: el
formulario debe ser usable en menos de 10 segundos con teclado.

## 9. Despliegue

Un solo artefacto (`dist/`) sirve a dos hosts. Procedimiento completo, credenciales y
verificación: [`DEPLOYMENT.md`](DEPLOYMENT.md).

**GitHub Pages**
1. Settings → Pages → Source: **GitHub Actions** — no "Deploy from a branch": `deploy-pages`
   consume el artifact que sube el workflow, y con fuente de rama ese paso falla.
2. `.github/workflows/deploy.yml` corre tests, construye y publica el artifact.
3. La app no usa rutas limpias: `#/...` funciona sin 404, así que no hace falta `404.html`.
4. El sitio queda bajo un subpath (`/<repo>/`), válido gracias a `base: './'` y al scope
   relativo del service worker.

**Firebase Hosting**
1. `firebase.json` → `hosting.public = "dist"` y `predeploy = npm run build:deploy`, con
   cabeceras por ruta: `no-cache` en `/`, `index.html`, `sw.js` y `manifest.webmanifest`;
   `immutable` en `/assets/**`; un día en `/icons/**`. La regla de `/index.html` **no** cubre
   `/`: hacen falta las dos.
2. `firebase deploy --only hosting`, o el job `hosting` de CI (requiere el secreto del service
   account; sin él se salta a sí mismo con un aviso).

**Firebase (backend)**
1. Authentication → *Sign-in method* → Google habilitado.
2. Authentication → Settings → *Authorized domains*: `localhost`,
   `<proyecto>.firebaseapp.com`, `<proyecto>.web.app`, `<usuario>.github.io` y el dominio propio
   si existe. Es por origen: el que falte falla sólo en ese host.
3. Firestore en modo producción, región `europe-west1`, con las reglas desplegadas aparte:
   `firebase deploy --only firestore:rules`. El deploy del sitio no toca las reglas.
4. App Check con reCAPTCHA Enterprise: la clave se crea en Google Cloud (*Security → Fraud
   Defense*) con **todos** los hosts en su lista de dominios, y se registra en App Check → Apps.
   El cliente usa `ReCaptchaEnterpriseProvider`: registrarlo para v3 invalida todos los tokens.
5. La config web va por variables de entorno (`VITE_FIREBASE_*`): `.env` en local, secretos del
   repo en CI. Nunca un fichero de config commiteado.

**Local**
```bash
npm install
npm run dev                                  # http://localhost:5173
npm test                                     # lógica de dominio pura
npm run build                                # → dist/
python -m http.server 8137 --directory dist  # o: npm run preview
```

## 10. Fases

| Fase | Entregable | Criterio de salida |
|---|---|---|
| 0 | Docs base (`DESIGN.md`, `docs/*`) | ✅ hecho |
| 1 | Shell, auth, router, Firestore rules, crear/unirse a grupo | Login real + grupo persistido + reglas desplegadas |
| 2 | Listas de deseos, metadatos, buscador multi-tienda | Crear deseo desde URL con fallback |
| 3 | Reserva, colaboración, cuotas, estados | Ciclo `available→reserved→bought` con dinero exacto |
| 4 | Sorteo con exclusiones + panel admin | Validador rechaza grafos imposibles con motivo |
| 5 | Chats (negociación + destinatario) y ceguera | Test de payload: 0 campos sensibles para el destinatario |
| 6 | Pulido, accesibilidad, tests, README | Lighthouse a11y ≥ 95, `node --test` verde |

## 11. Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Firestore no oculta campos por documento | Ceguera del destinatario incompleta | Reparto público/secreto en subcolecciones (`DATA-MODEL.md §4`) |
| Microlink 429/bloqueo | Alta fricción al añadir deseos | Fallback manual primero; nunca bloquear guardado |
| 1 doc = 1 MB, 20k writes/día gratis | Grupos muy grandes | Listeners acotados al grupo; sin escribir en cada tecla |
| Listeners por miembro | Coste de lecturas | Un snapshot de `wishes` por grupo, agrupado por pestaña |
| Alias anónimos revelables por DevTools | Fuga de identidad en modo oculto | Autoría en subdoc privado (`DATA-MODEL.md §4.3`) |
| GitHub Pages no permite cabeceras | Sin CSP por header y caché de `sw.js` no controlable (actualizaciones con retardo) | Firebase Hosting sí las controla y es el host principal; en Pages, `<meta http-equiv="Content-Security-Policy">` parcial + sin `innerHTML`, y aceptar el retardo del service worker |
