# GiftsCraft — Arquitectura

Versión 0.2 · alineada con el código de `src/` y con el despliegue real (Fase 1 entregada,
fases 2–4 con la capa de datos y la lógica hechas)

## 1. Decisión de stack

| Capa | Decisión | Motivo |
|---|---|---|
| Lenguaje | **TypeScript 7** sobre ES2022, módulos nativos | Tipado en compilación; `tsc --noEmit` es el lint del proyecto. |
| UI | **React 19** + `react-dom` | Estado por vista, i18n por contexto y listas que se reutilizan sin perder foco. Coste aceptado: ~57 KB br en su propio chunk, a cambio de no mantener a mano el ciclo de vida y el re-render. |
| Estilos | **Tailwind v4** vía `@tailwindcss/vite` → `src/styles/app.css`; tokens en `src/styles/theme.css`, generados desde `DESIGN.md` con `npm run tokens` | Sin CDN en producción (el Play CDN pesa ~120 KB y compila en el navegador). |
| Build | **Vite 8 obligatorio para producción** | `npm run build` = `tsc --noEmit && vite build` → `dist/`. `base: './'` para que el mismo artefacto valga en raíz y en subpath. |
| PWA | **`vite-plugin-pwa` (Workbox)** | Precache del shell; `registerType: 'prompt'` —un despliegue nuevo avisa y espera, nunca sustituye la pestaña en silencio—; `NetworkOnly` para Firestore/Auth (nunca datos de caché), `CacheFirst` para imágenes de tienda. |
| Config | Variables `VITE_FIREBASE_*` (`.env` en local, secretos del repo en CI) | Las claves web son públicas por diseño; la seguridad está en las reglas, App Check y la lista de dominios. |
| Auth | Firebase Authentication, `GoogleAuthProvider`, `signInWithPopup` con fallback a `signInWithRedirect` | Único login requerido. `src/auth/errors.ts` traduce cada código a una frase que nombra la página de consola que lo arregla. |
| Datos | Firestore (SDK modular: `onSnapshot` + `runTransaction`) | Listeners en tiempo real, reglas declarativas, cero backend propio. |
| Hosting | **Firebase Hosting y GitHub Pages**, un solo `dist/` | Estático puro en ambos. Hosting aporta cabeceras de caché por ruta, rollback y dominio propio; Pages aporta ~10× de cuota de banda ancha. Rutas relativas + hash hacen el mismo artefacto válido en raíz y en subpath. |
| Routing | Hash router (`#/g/<groupId>/...`, `#/join/<code>`, `src/app/router.ts`) | Ningún host reescribe rutas; el hash evita 404 al recargar y mantiene el artefacto válido bajo subpath. |

Descartado explícitamente después de Fase 0: **vanilla JS sin bundler** (se adoptaron Vite y React al
crecer la app), Preact/Alpine (no compensan frente a React cuando ya hay estado por vista), SSR (no
hay servidor, por restricción del proyecto), backend propio, y **Firebase Analytics** (~60 KB y
cookies → banner de consentimiento en la UE, para cero información accionable todavía).

## 2. Capas

```
┌─────────────────────────────────────────────────┐
│ Vistas (src/views/*.tsx)                        │ componen pantalla; no hablan con Firestore
├─────────────────────────────────────────────────┤
│ Componentes e i18n (src/components, src/i18n)   │ shell, tarjetas, catalogues tipados en/es
├─────────────────────────────────────────────────┤
│ Sesión y ruta (src/auth, src/app)               │ AuthProvider + guardas, hash router, errores
├─────────────────────────────────────────────────┤
│ Dominio puro (src/lib/*)                        │ settings, draw, money, wishes, metadata, config
├─────────────────────────────────────────────────┤
│ Acceso a datos (src/data/*)                     │ subscribe*/CRUD + transacciones con onSnapshot
├─────────────────────────────────────────────────┤
│ Firebase SDK (src/firebase.ts)                  │ init, auth, db, App Check
└─────────────────────────────────────────────────┘
```

Regla de dependencia: **las capas de arriba importan a las de abajo, nunca al revés**, y `src/lib/*`
no importa Firebase: son funciones puras que se prueban con Vitest sin emulador (`npm test`).

Regla de seguridad, que manda sobre la anterior: **la ceguera del destinatario no se implementa en el
cliente**. Vive en las reglas de Firestore y en el reparto en documentos separados
(`wishes/{id}` público + `wishes/{id}/private/state`, denegado al destinatario). El cliente sólo
sabe convivir con lo que no puede leer (`state === null`, que es exactamente lo que ve el
destinatario); nunca decide qué ocultar.

## 3. Árbol de ficheros

```
gifts-craft/
├── index.html                  # shell: <div id="root"> + módulo src/main.tsx
├── DESIGN.md                   # sistema de diseño, normativo
├── README.md                   # arranque, proyecto Firebase paso a paso, hosting
├── LICENSE
├── package.json                # scripts: dev, build, build:deploy, test, preview, tokens, deploy*
├── tsconfig.json
├── vite.config.ts              # base relativa, PWA (manifest + workbox), chunks de firebase/react
├── firebase.json               # hosting (dist + cabeceras por ruta) y reglas de Firestore
├── .firebaserc                 # id del proyecto por defecto
├── .env.example                # nombres de las variables; los valores van en .env o en secretos
├── firestore.rules             # reglas de seguridad (desplegables con firebase deploy)
├── firestore.indexes.json
├── .github/workflows/deploy.yml  # un build → dos hosts (jobs `pages` y `hosting`)
├── public/icons/               # iconos PWA 192, 512 y maskable-512
├── docs/
│   ├── PROJECT-CONTEXT.md      # lectura obligatoria para agentes
│   ├── PRODUCT-SPEC.md
│   ├── ARCHITECTURE.md         # este documento
│   ├── DATA-MODEL.md
│   ├── RULES-ENGINE.md
│   ├── DEPLOYMENT.md           # credenciales, rutas de despliegue, verificación, rotación
│   └── TASKS.md                # registro de tareas + log
└── src/
    ├── main.tsx                # bootstrap: App Check → providers → App
    ├── firebase.ts             # init condicionado a config válida; auth, db, initAppCheck()
    ├── app/
    │   ├── App.tsx             # resuelve sesión y elige vista; nada de grupo antes de la sesión
    │   └── router.ts           # parseRoute / navigate / useRoute / useOnline
    ├── auth/
    │   ├── AuthProvider.tsx    # sesión, popup→redirect, watchdog, signOut
    │   └── errors.ts           # código de Auth → clave de traducción
    ├── components/Shell.tsx    # cabecera, idioma, contenedor móvil
    │   └── ShareInvite.tsx     # copiar/compartir el enlace de invitación (nativo o portapapeles)
    ├── i18n/
    │   ├── en.ts, es.ts        # catalogues tipados (es es la referencia de claves)
    │   └── index.tsx           # provider, detección de locale, persistencia
    ├── data/                   # acceso a datos: suscripciones + CRUD transaccional
    │   ├── groups.ts           # crear/unirse, miembros, roles, códigos de invitación
    │   ├── groupAdmin.ts       # ajustes, exclusiones, asignaciones, cambio de rol
    │   ├── wishes.ts           # deseos: reservar, unirse, pagos, cerrar, liberar
    │   └── users.ts            # documento espejo del usuario
    ├── lib/                    # dominio puro, sin Firebase
    │   ├── settings.ts         # presets, normalización y validación de reglas
    │   ├── draw.ts             # sorteo con exclusiones
    │   ├── money.ts            # céntimos, reparto, formato
    │   ├── wishes.ts           # máquina de estados del deseo + alias + redacción
    │   ├── metadata.ts         # Microlink, normalización de URL, buscador de tiendas
    │   ├── invite.ts           # enlaces `#/join/CODE`, normalización e invitación pendiente
    │   └── config.ts           # validación por forma de la config de Firebase
    ├── styles/
    │   ├── app.css             # entrada de Tailwind
    │   └── theme.css           # generado desde DESIGN.md (no editar a mano)
    └── views/                  # Login, Dashboard, CreateGroup, GroupView, JoinInvite
```

Los tests viven junto al módulo que prueban (`src/lib/*.test.ts`, `src/auth/errors.test.ts`), no en
un directorio aparte: `npm test` (Vitest) corre la suite completa. Un módulo nuevo va dentro de estos
directorios — `src/data/<dominio>.ts` para acceso a datos, `src/lib/<dominio>.ts` para lógica pura,
`src/views/<Nombre>.tsx` para pantallas —, no en una carpeta nueva por funcionalidad.

## 4. Flujo de datos

```
Auth state ──▶ App ──▶ useRoute ──▶ vista
                                    │
                       src/data.subscribe*(groupId) ──▶ estado local de la vista
                                    │
   Firestore onSnapshot(groups/{g}) ┤
   Firestore onSnapshot(members) ───┤──▶ setState (React agrupa el re-render)
   Firestore onSnapshot(wishes) ────┘
```

- **Sin store global.** Cada vista se suscribe a lo que muestra y devuelve su `unsubscribe` en el
  cleanup del `useEffect`. Cambiar de grupo desuscribe lo anterior: no quedan listeners huérfanos ni
  fugas de datos entre grupos.
- **Un solo grupo activo.** Las suscripciones se abren por el `groupId` de la ruta actual; la única
  consulta "ancha" es la lista de grupos del dashboard.
- **La vista no filtra por seguridad.** Recibe lo que Firestore le dejó leer y muestra lo que hay,
  incluido el caso "no puedo leer esto": `state === null` es exactamente lo que ve el destinatario.
- **Escrituras transaccionales** donde hay contadores o exclusividad (reservar, unirse, pagar,
  cerrar, sortear): `runTransaction` con re-lectura y comprobación de idempotencia dentro.

## 5. Orden de arranque

1. `index.html` carga `src/main.tsx` como módulo.
2. `await initAppCheck()` — App Check se adjunta **antes** de la primera llamada a Auth o Firestore, y
   sólo si hay site key que supere la validación por forma.
3. Render: `I18nProvider` → `AuthProvider` → `App`.
4. `App` resuelve la sesión; mientras no la tenga muestra carga, y **nunca** renderiza contenido de
   grupo antes de resolverla: un flash con datos de otro usuario es un bug de seguridad visual.
5. Sin sesión → `Login`. Con sesión → según la ruta: `Dashboard`, `CreateGroup` o `GroupView`.

## 6. Reglas de implementación

- **Transacciones** para todo lo que toca contadores o exclusividad: reservar un regalo, unirse a un
  regalo, pagar, sortear, unirse a un grupo. `runTransaction` con re-lectura.
- **Idempotencia**: reservar dos veces seguidas no debe duplicar al comprador; se comprueba dentro de
  la transacción (`buyers.some(b => b.uid === uid)`).
- **Batches** para cambios multi-documento (crear grupo + primer miembro + `user.groupIds`).
- **Sin listeners globales**: cada vista limpia sus suscripciones al desmontarse.
- **Errores**: los códigos de Auth y Firestore se mapean a claves de traducción
  (`src/auth/errors.ts`, `AppError` en `src/data/groups.ts`) y de ahí a frases del catálogo i18n;
  nunca se muestra el código crudo como único mensaje.
- **Sin `dangerouslySetInnerHTML`** con datos de usuario (XSS). React escapa por defecto, y eso es la
  red de seguridad, no una excusa para saltársela. Las URLs se validan con `new URL()` y se limitan a
  `http:`/`https:` (`src/lib/metadata.ts`).

## 7. Plantillas de búsqueda multi-tienda

Implementado en `src/lib/metadata.ts` (`STORE_SEARCH` + `storeSearchLinks()`):

```ts
export const STORE_SEARCH = [
  { id: 'amazon',     name: 'Amazon.es',       url: q => `https://www.amazon.es/s?k=${q}` },
  { id: 'aliexpress', name: 'AliExpress',      url: q => `https://es.aliexpress.com/w/wholesale-${q}.html` },
  { id: 'elcorte',    name: 'El Corte Inglés', url: q => `https://www.elcorteingles.es/search/?s=${q}` },
  { id: 'pccomp',     name: 'PcComponentes',   url: q => `https://www.pccomponentes.com/search/?query=${q}` },
  { id: 'mediamarkt', name: 'MediaMarkt',      url: q => `https://www.mediamarkt.es/es/search.html?query=${q}` },
  { id: 'google',     name: 'Google Shopping', url: q => `https://www.google.com/search?tbm=shop&q=${q}` },
];
```

`q` se codifica con `encodeURIComponent(term.trim())`. Añadir o quitar tiendas es un cambio de datos,
no de UI: el buscador se genera en bucle.

## 8. Metadatos de producto

Implementado en `src/lib/metadata.ts` (`fetchMetadata`): sin servidor propio, una URL pegada se
enriquece con la API pública de Microlink dentro de un timeout duro.

```ts
export async function fetchMetadata(rawUrl: string, { timeoutMs = 8000 } = {}): Promise<MetadataResult> {
  const normalized = normalizeUrl(rawUrl);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(
      `https://api.microlink.io/?url=${encodeURIComponent(normalized)}&meta=true`,
      { signal: ctrl.signal },
    );
    if (!res.ok) return { ok: false, reason: res.status === 429 ? 'rate_limited' : 'blocked' };
    const { status, data } = await res.json();
    if (status !== 'success') return { ok: false, reason: 'unparsable' };
    return { ok: true, data: mapMicrolink(data, normalized) };
  } catch (e) {
    return { ok: false, reason: e.name === 'AbortError' ? 'timeout' : 'network' };
  } finally {
    clearTimeout(t);
  }
}
```

Límites conocidos del plan gratuito de Microlink: cuota diaria baja y 429 con frecuencia en horas
punta. Por eso el fallback manual **es el camino normal**, no la excepción: el formulario debe ser
usable en menos de 10 segundos con teclado y el deseo se guarda con lo que el usuario haya escrito.

## 9. Despliegue

Un solo artefacto (`dist/`) sirve a dos hosts. Procedimiento completo, credenciales y verificación:
[`DEPLOYMENT.md`](DEPLOYMENT.md).

**GitHub Pages**
1. Settings → Pages → Source: **GitHub Actions** — no "Deploy from a branch": `deploy-pages`
   consume el artifact que sube el workflow, y con fuente de rama ese paso falla.
2. `.github/workflows/deploy.yml` corre tests, construye y publica el artifact.
3. La app no usa rutas limpias: `#/...` funciona sin 404, así que no hace falta `404.html`.
4. El sitio queda bajo un subpath (`/<repo>/`), válido gracias a `base: './'` y al scope relativo del
   service worker.

**Firebase Hosting**
1. `firebase.json` → `hosting.public = "dist"` y `predeploy = npm run build:deploy`, con cabeceras
   por ruta: `no-cache` en `/`, `index.html`, `sw.js` y `manifest.webmanifest`; `immutable` en
   `/assets/**`; un día en `/icons/**`. La regla de `/index.html` **no** cubre `/`: hacen falta las
   dos.
2. `firebase deploy --only hosting`, o el job `hosting` de CI (requiere el secreto del service
   account; sin él se salta a sí mismo con un aviso).

**Cuando hay una versión nueva** (T31). El worker se registra en modo **prompt**: un build nuevo
espera en `waiting` en vez de reclamar la pestaña, porque con `autoUpdate` el worker se instalaba en
silencio, limpiaba el precache viejo y la pestaña se quedaba pidiendo un chunk que ya no existía — la
pantalla en blanco. Ahora:

- `UpdatePrompt` escucha `onNeedRefresh` y pinta el aviso «Hay una versión nueva · Recargar»;
  recargar manda `SKIP_WAITING`, el worker nuevo activa y la página vuelve a cargar con su
  `index.html` y su precache, que viajan juntos.
- La pestaña pregunta por un worker nuevo al registrarse, al volver visible (`visibilitychange`) y
  cada 30 minutos; sin ese sondeo una pestaña abierta durante horas no se enteraría nunca.
- Si aun así falta un chunk de un build anterior, `installStaleChunkGuard` (`src/lib/pwa.ts`) pinta
  un panel de recarga con estilos en línea —sin React y sin el CSS del bundle, que puede ser
  justamente lo que falta— y `AppErrorBoundary` cubre el caso que sí llega a renderizar.

Medido en un Chromium real y en los dos hosts: [`DEPLOYMENT.md §6.1`](DEPLOYMENT.md).

**Firebase (backend)**
1. Authentication → *Sign-in method* → Google habilitado.
2. Authentication → Settings → *Authorized domains*: `localhost`, `<proyecto>.firebaseapp.com`,
   `<proyecto>.web.app`, `<usuario>.github.io` y el dominio propio si existe. Es por origen: el que
   falte falla sólo en ese host.
3. Firestore en modo producción, región `europe-west1`, con las reglas desplegadas aparte:
   `firebase deploy --only firestore:rules`. El deploy del sitio no toca las reglas.
4. App Check con reCAPTCHA Enterprise: la clave se crea en Google Cloud (*Security → Fraud Defense*)
   con **todos** los hosts en su lista de dominios, y se registra en App Check → Apps. El cliente usa
   `ReCaptchaEnterpriseProvider`: registrarlo para v3 invalida todos los tokens. El *enforcement* se
   activa **después** de ver tokens válidos en métricas (`DEPLOYMENT.md §5`).
5. La config web va por variables de entorno (`VITE_FIREBASE_*`): `.env` en local, secretos del repo
   en CI. Nunca un fichero de config commiteado.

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
| 1 | Shell, auth, router, Firestore rules, crear/unirse a grupo | ✅ código entregado: login real, grupo persistido, reglas desplegadas |
| 2 | Listas de deseos, metadatos, buscador multi-tienda | Crear deseo desde URL con fallback — `src/lib/metadata.ts` y `src/data/wishes.ts` implementados; falta la UI de la pestaña |
| 3 | Reserva, colaboración, cuotas, estados | Ciclo `available→reserved→bought` con dinero exacto — lógica y transacciones en `src/data/wishes.ts`; pendiente cerrar la UI |
| 4 | Sorteo con exclusiones + panel admin | Validador rechaza grafos imposibles con motivo — `src/lib/draw.ts` listo; falta el panel |
| 5 | Chats (negociación + destinatario) y ceguera | Test de payload: 0 campos sensibles para el destinatario |
| 6 | Pulido, accesibilidad, tests, README | Lighthouse a11y ≥ 95, `npm test` (Vitest) verde |

Estado a 2026-12-11, leído del código de `src/`: fases 0 y 1 cerradas; 2–4 tienen ya la capa de datos
y la lógica pura, con la interfaz a medias. El despliegue a los dos hosts está resuelto y verificado
en vivo (`DEPLOYMENT.md §4`).

## 11. Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Firestore no oculta campos por documento | Ceguera del destinatario incompleta | Reparto público/secreto en subcolecciones (`DATA-MODEL.md §4`) |
| Microlink 429/bloqueo | Alta fricción al añadir deseos | Fallback manual primero; nunca bloquear guardado |
| 1 doc = 1 MB, 20k writes/día gratis | Grupos muy grandes | Listeners acotados al grupo; sin escribir en cada tecla |
| Listeners por miembro | Coste de lecturas (50k/día en Spark) | Un snapshot de `wishes` por grupo, agrupado por pestaña; desuscribir al cambiar de vista |
| Alias anónimos revelables por DevTools | Fuga de identidad en modo oculto | Autoría en subdoc privado (`DATA-MODEL.md §4.3`) |
| GitHub Pages no permite cabeceras | Sin CSP por header y caché de `sw.js` no controlable (actualizaciones con retardo) | Firebase Hosting sí las controla y es el host principal; en Pages, `<meta http-equiv="Content-Security-Policy">` parcial + sin `innerHTML`, y aceptar el retardo del service worker |
| App Check con *enforcement* activado antes de tiempo | Un cliente sin token válido — script de reCAPTCHA bloqueado por el navegador, host ausente en la clave, o el propio `localhost` de desarrollo — pierde Firestore y Auth de golpe | No se activa hasta ver tokens válidos en métricas, servicio por servicio, y se desactiva al instante si algo cae; el desarrollo local usa el proveedor de *debug* porque `localhost` nunca debe figurar en una clave de producción (`DEPLOYMENT.md §5`) |
| Pérdida de datos por un borrado, no por una caída | En Spark no hay backup gestionado (PITR, backups, restore y clone quedan fuera de la cuota gratuita) y las reglas permiten a un owner borrar su grupo | El servicio caído no pierde nada; el borrado sí. Decidir backup propio o Blaze *antes* de abrir al público, revisar la superficie de borrado de las reglas y probar la restauración (`DEPLOYMENT.md §9`, T15) |
