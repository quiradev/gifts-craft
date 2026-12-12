# Investigación: App Check, instalación de la PWA y límites de GitHub Pages

**Cómo leer esto.** Cada afirmación lleva su origen, porque la diferencia entre "lo dice la
documentación" y "lo he visto en este despliegue" es justo lo que hace falta para decidir:

- **[documentado]** — está en una fuente primaria (Firebase, web.dev/Chrome, MDN, GitHub Docs),
  citada al final con su fecha de última actualización y la fecha de acceso.
- **[medido]** — comprobado hoy (2026-12-12) contra este repositorio o contra los dos hosts en
  producción; el comando o la lectura se indica al lado.
- **[inferido]** — consecuencia lógica de lo anterior que **no** se ha comprobado; quien la use
  como base de una decisión debe medirla antes.

Se escribió para cerrar T08 (`t_ec977789`), que pedía respuestas con fecha y fuente a tres
preguntas: App Check en `*.github.io`, los criterios de instalación de Chrome y el scope del
service worker bajo un subpath.

---

## 1. App Check con reCAPTCHA sobre `*.github.io`

**La clave está atada a dominios, y un dominio cubre sus subdominios.** Firebase lo dice así: la
clave "es única para los dominios y subdominios que especifiques… si especificas un dominio (por
ejemplo, `examplepetstore.com`), no necesitas especificar sus subdominios (por ejemplo,
`subdomain.examplepetstore.com`)" **[documentado]**. De ahí la trampa de este proyecto:

- Añadir `github.io` a la lista **cubriría todos los sitios de GitHub Pages del mundo**, porque
  `quiradev.github.io` es un subdominio de `github.io`. No se hace.
- Lo correcto es el host exacto que sirve la app: `quiradev.github.io`, más
  `giftscraft-c7c9e.web.app` y `giftscraft-c7c9e.firebaseapp.com`.
- `localhost` **nunca** va en la clave de producción; el desarrollo local usa el *debug provider*
  (`VITE_FIREBASE_APPCHECK_DEBUG_TOKEN`), que en este repo sólo se aplica cuando
  `import.meta.env.DEV` es cierto **[documentado + medido en `src/firebase.ts`]**.
- Tope: App Check no soporta apps web servidas desde más de **250 dominios** **[documentado]**.

**Qué falla si el host no está en la lista.** El token no se emite o no se acredita y *todas* las
llamadas a Firestore vuelven rechazadas, con una app que compila, carga y se ve perfecta. Es el
síntoma que ya está en `DEPLOYMENT.md §6` ("Sign-in works, then **every** Firestore call fails with
a generic `permission-denied`"), y es el motivo de que este documento insista en la lista de
dominios antes de tocar la enforcement **[inferido a partir del comportamiento documentado de App
Check]**.

**v3 frente a Enterprise.** App Check ofrece los dos proveedores; este proyecto usa
`ReCaptchaEnterpriseProvider` **[medido]**: en las dos raíces se carga
`https://www.google.com/recaptcha/enterprise.js?render=<site key>` (leído del DOM con el navegador
en `https://quiradev.github.io/gifts-craft/`, 2026-12-12). La clave es *score-based*, sin checkbox
de desafío, como exige App Check **[documentado]**.

**Lo que no prueba nada de esto.** Que el script cargue no demuestra que el token sea aceptado: eso
se ve en el servidor. La única evidencia de aceptación que hay es indirecta — el dueño inició sesión
y usó la app en producción con dos cuentas (registrado en el log de T04). Una sonda de aceptación
real necesitaría un `curl` con token válido, que es exactamente lo que App Check impide por diseño.

## 2. Criterios de instalación de Chrome

**La lista vigente** (web.dev, actualizada el 2024-09-19) **[documentado]** — Chrome muestra la
promoción de instalación y dispara `beforeinstallprompt` cuando:

1. la app no está ya instalada;
2. se cumplen los heurísticos de uso: **al menos un clic o toque** en la página, en cualquier
   momento (incluso de una visita anterior), y **30 segundos** de permanencia;
3. se sirve por **HTTPS**;
4. el manifest incluye `short_name` o `name`, `icons` con **192 px y 512 px**, `start_url`,
   `display` ∈ {`fullscreen`, `standalone`, `minimal-ui`, `window-controls-overlay`}, y
   `prefer_related_applications` ausente o `false`.

**El service worker ya no es requisito para instalar.** Chrome retiró la exigencia de un `fetch`
handler para la instalación desde el menú en la **108 en móvil** y la **112 en escritorio**; para
quien no trae handler propio, Chrome sirve una página offline por defecto. El prompt sigue teniendo
su propio algoritmo, y el equipo avisa de que experimentará con los campos del manifest en el
futuro **[documentado, blog de Chrome del 2023-12-05]**. Consecuencia práctica: tener un service
worker sigue siendo lo que da la experiencia offline, pero ya no es la puerta de la instalación.

**GiftsCraft cumple la lista, y está medido.** `dist/manifest.webmanifest` (leído tras el build de
esta sesión) trae `name` y `short_name` "GiftsCraft", `start_url: "./"`, `display: "standalone"`,
`scope: "./"`, iconos `192x192`, `512x512` y `512x512 maskable`, y **no** trae
`prefer_related_applications` **[medido]**. Es decir: los cuatro campos obligatorios y los iconos en
los dos tamaños que pide Chrome.

**Lo que no está medido:** los heurísticos de engagement (necesitan un usuario real con 30 s y un
clic) y la instalación en un dispositivo. Nadie ha instalado esta PWA y la ha abierto en ventana
standalone; por eso `DEPLOYMENT.md §6.1` dice explícitamente que ese camino no está ejercitado.

**Nota que ahorra una tarde:** Lighthouse retiró su categoría PWA porque sus comprobaciones eran
las de instalabilidad, y las de instalación cambiaron. Un "PWA ✓" en Lighthouse ya no significa
nada **para instalar** **[documentado, mismo blog]**.

## 3. Scope del service worker bajo un subpath

**La regla:** "el scope por defecto de un service worker es el directorio donde se encuentra el
worker", y `Service-Worker-Allowed` es la cabecera que permite ampliarlo **[documentado, MDN,
modificado por última vez el 2026-09-25]**.

**Medido en el host con subpath** (2026-12-12, navegador real sobre
`https://quiradev.github.io/gifts-craft/`): con el worker en `/gifts-craft/sw.js` y `scope: './'`,
`registration.scope` devuelve **`https://quiradev.github.io/gifts-craft/`**. Controla el subpath y
nada más — no puede interceptar `quiradev.github.io/` ni otros repositorios, que es justo lo que se
quiere de un host compartido **[medido]**.

No hace falta `Service-Worker-Allowed` aquí: se pediría sólo si el scope tuviera que ser más amplio
que el directorio del worker, y no lo es. Con `base: './'` el mismo artefacto vale en `/` (Hosting)
y en `/gifts-craft/` (Pages), que es la razón de que el manifest use rutas relativas **[medido: el
mismo `dist/` sirve a los dos hosts]**.

**Lo que un subpath sí cambia:** el `navigateFallback` y los `globPatterns` de Workbox trabajan con
rutas relativas al scope, así que una ruta absoluta (`/index.html`) funcionaría en Hosting y
fallaría en Pages. En este repo todas son relativas **[medido en `vite.config.ts` y `dist/sw.js`]**.

## 4. Caché y cuotas: donde los dos hosts no se parecen

Medido hoy con `curl -I` sobre los dos hosts **[medido]**:

| Respuesta | GitHub Pages | Firebase Hosting |
|---|---|---|
| `/` | `Cache-Control: max-age=600` (y `expires` a +10 min, `x-proxy-cache: MISS`) | `no-cache, must-revalidate` (regla de `firebase.json`) |
| `/sw.js` | **sin cabecera de caché** | `no-cache, must-revalidate` |
| `/assets/**` | sin cabecera | `immutable` (hash en el nombre) |
| Cabeceras configurables | no hay mecanismo: GitHub sólo permite ajustar *tipos MIME*, no cabeceras arbitrarias | sí, por ruta en `firebase.json` |

**Los límites de GitHub Pages**, tal como están escritos hoy **[documentado, GitHub Docs]**: sitio
publicado de **1 GB** como máximo, **100 GB/mes** de banda (*soft*), **10 builds/hora** (*soft*, no
aplica si publicas con tu propio workflow de Actions — este repo lo hace así), *timeout* de
despliegue de **10 minutos**, y un aviso de uso que excluye Pages como hosting de un negocio
comercial. En la práctica: Pages sirve de espejo con más banda, no de host principal.

**Por qué esto importa para el síntoma del dueño.** En Pages, una recarga manual puede recibir un
`index.html` de hasta diez minutos antes, y no hay forma de evitarlo desde el repositorio. El
`sw.js`, en cambio, **siempre se revalida**: la especificación usa `updateViaCache: "imports"` por
defecto, que saca de la caché el script del worker y sólo deja cacheados sus `importScripts`
**[documentado en la especificación de Service Workers, citada vía MDN]**. Por eso el aviso de
"versión nueva" de T31 funciona igual en los dos hosts, y lo que cambia entre ellos es sólo el
documento HTML de una recarga dura. Está desarrollado en `DEPLOYMENT.md §6.1`.

## 5. Lo que esta investigación no cubre

- **Instalación real** en Android o escritorio, y el aviso de versión nueva dentro de la ventana
  standalone. La mecánica es la misma que en pestaña, pero no está observada.
- **Aceptación del token de App Check** medida de extremo a extremo (necesitaría saltarse App
  Check, que es lo que no se quiere).
- **Heurísticos de engagement** de Chrome: no medidos.
- **Safari/iOS**: fuera de alcance. Ahí el manifest no es requisito, "Añadir a pantalla de inicio"
  es manual y no hay `beforeinstallprompt`.
- **reCAPTCHA v3** como proveedor alternativo: el proyecto usa Enterprise; v3 sigue existiendo en
  App Check pero no se ha probado aquí.

## Fuentes

Todas accedidas el **2026-12-12**; la fecha entre paréntesis es la de última actualización que
declara la propia página.

1. web.dev, *What does it take to be installable?* (2024-09-19) — criterios de instalación vigentes.
   https://web.dev/articles/install-criteria
2. Chrome for Developers, *Revisiting Chrome's installability criteria* (2023-12-05) — retirada del
   requisito de `fetch` handler en Chrome 108/112, fin de la categoría PWA de Lighthouse.
   https://developer.chrome.com/blog/update-install-criteria
3. Firebase, *Create score-based reCAPTCHA keys* — dominios y subdominios, tope de 250 dominios,
   prohibición de `localhost` en claves de producción.
   https://firebase.google.com/docs/app-check/recaptcha-keys
4. Firebase, *Get started using App Check with reCAPTCHA Enterprise in web apps* — clave
   score-based, sin checkbox de desafío, `ReCaptchaEnterpriseProvider`.
   https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider
5. MDN, *Using Service Workers* (2026-09-25) — scope por defecto = directorio del worker,
   `Service-Worker-Allowed`.
   https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers
6. GitHub Docs, *GitHub Pages limits* — 1 GB de sitio, 100 GB/mes de banda, 10 builds/hora,
   timeout de 10 min.
   https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
7. GitHub Docs, *Creating a GitHub Pages site* — los tipos MIME no se pueden fijar por fichero (y
   no hay cabeceras configurables).
   https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site
