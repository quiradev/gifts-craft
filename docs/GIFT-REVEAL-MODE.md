# GiftsCraft — Modo «abrir regalos»

> **Sustituido en ruta y estado (2026-12-23).** La entrega de regalos se implementa con el diseño
> consolidado de `docs/specs/amigo-invisible-celebracion.md`: `groups/{gid}/state/ceremony` (no
> `reveal/state`), tarjeta en Miembros y pestaña dinámica «Entrega» (T105). Este documento se
> conserva como referencia histórica del primer diseño.

Estado: **especificado, no construido** (2026-12-13) — superado por la ceremonia de 2026-12-17. Tarjetas: **T65** (núcleo: estado,
congelación y pantalla compartida), **T66** (adivinar quién regaló, con puntuación), **T67**
(navegación del grupo: barra inferior / botón) y **T68** (ajustes como pantalla propia con
«Volver» y transición). Las cuatro están en el backlog **sin poder iniciarse**.

## 0. Las tres frases

1. Cuando llega la hora de abrir, el grupo **se cierra**: nadie añade deseos, nadie entra, nada
   se edita.
2. Todos los móviles enseñan **la misma pantalla**: a quién le toca abrir y qué le han regalado.
   Solo el dueño o un admin pasa al siguiente; los demás miran.
3. Si el grupo esconde quién regala, esa pantalla puede **preguntar y puntuar** («¿quién crees
   que te lo regaló?»), y eso da una puntuación por miembro sin escribir una sola agregación.

El objetivo no es una pantalla más: es el **único momento del año en que varios móviles miran lo
mismo a la vez**. Hoy la app es individual; esto la vuelve una actividad de grupo.

## 1. Qué congela el modo (y qué no)

| Qué | ¿Se congela? | Por qué |
|---|---|---|
| Crear / editar / borrar un deseo | **sí** | el grupo ya está jugando; un deseo nuevo a mitad es un regalo que nadie ha comprado |
| Reservar, colaborar, marca de comprado, precio, foto | **sí** | reservar durante el reparto es la manera de que quede un regalo sin abrir |
| Entrar por invitación / salir / roles | **sí** | «cerrar el grupo» es literal: la lista de participantes es la del reparto |
| Ajustes, exclusiones, volver a sortear | **sí** | cambiar las reglas a mitad de la apertura invalida lo que ya está en pantalla |
| Leer todo lo que ya se veía | no | la pantalla de apertura **es** una lectura |
| Avanzar / retroceder / cerrar la apertura | no, pero solo dueño y admin | es el interruptor de la sala |
| Chatear, reaccionar | no existe | no hay chat en la app; no se abre uno por esta tarea |

Un admin **no** gana permisos sobre los deseos por esto: sigue siendo un miembro más delante de las
listas. El modo solo le da el mando de la apertura.

## 2. Lo que hace hoy el código (verificado, no supuesto)

- **No hay estado de apertura.** `Group` (`src/data/groups.ts:23-37`) tiene `assignments`,
  `assignmentsDrawnAt` y `assignmentsRevealedAt`; nada que diga «el grupo está abriendo regalos».
  `assignmentsRevealedAt` no lo lee nadie (`docs/DATA-MODEL.md`).
- **Las pestañas se pintan siempre**, también en `#/g/<id>/settings`: `src/views/GroupView.tsx:331-347`,
  sin condición sobre `activeTab`. Es el arreglo de T68.
- **La cabecera siempre vuelve fuera del grupo** («← Tus grupos», `#/`) y ofrece ⚙, ⓘ y compartir en
  todas las rutas: `src/components/GroupHeader.tsx:38-54`. Desde los ajustes, «atrás» te saca del
  grupo, que es la dirección equivocada.
- **`#/g/<id>/settings` ya es una ruta propia** (`src/app/router.ts:11`), no un diálogo: la
  transición lateral de T68 puede colgarse del cambio de ruta.
- **Las animaciones de revelado ya existen** y son CSS puro, sin dependencias:
  `src/styles/app.css:81-131` (`gifts-reel`, `gifts-pop`, `gifts-confetti`), consumidas por
  `src/components/RevealOverlay.tsx` (el sobre con la tarjeta del sorteo). «Abrir regalos» puede
  reutilizarlas en vez de estrenar una librería de animación.
- **El reparto no es secreto hoy.** `group.assignments` vive en el documento del grupo, que lee
  **cualquier miembro** (`firestore.rules:244`), y la interfaz solo lo oculta. La ruta
  `groups/{gid}/assignments/{giverUid}` (lectura del regalante y del admin, listado del dueño) está
  especificada en `docs/DATA-MODEL.md §6.1/§4.5` y **no** está en `firestore.rules`. Es la
  dependencia dura de T66: sin ese traslado, el juego de adivinar tiene las respuestas en la pestaña
  de red.
- **Los iconos ya son Material Icons autohospedados** con lista cerrada (`src/components/Icon.tsx`),
  así que el botón nuevo necesita su nombre añadido a `ICONS` y nada más.

## 3. El estado: `groups/{gid}/reveal/state`

Un documento. Lo leen todos los miembros, lo escribe **solo** el dueño o un admin. Es el mismo
patrón de permiso que `settings`, y por eso no se mete *dentro* de `settings`: el estado cambia con
cada toque, todos los móviles escuchan el documento del grupo, y un campo caliente ahí re-renderiza
la lista entera para todo el mundo. Y el validador `settingsValid()` se queda siendo lo que su nombre
dice —la forma de las reglas del juego— en vez de mezclarse con la partida en curso.

| Campo | Tipo | Quién escribe | Para qué |
|---|---|---|---|
| `status` | `'open' \| 'finished'` | admin | documento ausente o `'closed'` = cerrado |
| `order` | `string[]` (uids) | admin | orden fijado al abrir; por defecto el de `members`, en desorden si el dueño lo pide |
| `index` | `number` | admin | a quién le toca abrir |
| `revealStyle` | `'plain' \| 'guess'` | admin | copia de `settings.revealMode` **al abrir**: cambiar los ajustes no altera una partida en curso |
| `openedUids` | `string[]` | admin | quién ya abrió, para retroceder y para el resumen final |
| `startedBy` | `string` (uid) | admin | quién abrió el modo, para el «lo abrió X» del aviso |
| `startedAt`, `updatedAt` | `timestamp` | admin | reloj de la partida |

Transiciones (todas de admin, todas idempotentes):

```
closed ──abrir──▶ open ──siguiente──▶ open ──terminar──▶ finished
                    │  ◀──anterior──┘                      │
                    └───────────── cerrar ─────────────────┘
```

- Abrir con `order` vacío = el orden de `members`. Con menos de dos miembros el botón está
  deshabilitado: un grupo de uno no abre regalos, tiene una lista.
- `finished` no es un callejón: el resumen sigue visible y un admin puede volver a `open` (alguien
  llegó tarde) o a `closed` (se acabó la noche). Cerrar no borra navegación ni datos: `wishes` no se
  toca.
- El documento **no caduca**. Un modo abierto y olvidado se cierra desde el aviso del propio grupo
  («El grupo está abriendo regalos · Terminar»), que solo ven los admins.

## 4. La congelación, en reglas

Una sola condición nueva, usada en cada rama de escritura que el modo cierra:

```
function revealClosed(gid) {
  return !exists(/databases/$(database)/documents/groups/$(gid)/reveal/state)
      || get(/databases/$(database)/documents/groups/$(gid)/reveal/state).data.status != 'open';
}
```

Ramas que la reciben (línea de hoy en `firestore.rules`, para no buscarlas):

| Rama | Línea | Qué se cierra |
|---|---|---|
| `groups/{gid}` update (admin) | 261 | ajustes, exclusiones, nombre, código |
| `groups/{gid}` update (entrada) | 277 | unirse con el código |
| `groups/{gid}` update (salida) | 303, 334 | irse, ceder el mando |
| `groups/{gid}` delete | 350 | cerrar el grupo entero a mitad de partida |
| `members/{uid}` create / update / delete | 359, 372-449 | entrar, ficha, rol, expulsión |
| `wishes/{id}` create / update / delete | 461, 481, 489 | deseos propios |
| `wishes/{id}/private` y `media` | 495-539, 661-673 | estado, foto, precio |
| `recipientWishes/{rid}/surprises` + `private` + `media` | 688-711, 716-755, 873-885 | sorpresas |
| `invites/{code}` create / update | 211, 218 | códigos nuevos y usos |

Coste: un `get()` más por escritura. `docs/DATA-MODEL.md §4.5` lleva la cuenta del presupuesto
(10 `get()` por documento); la rama más cara hoy está en 5, así que cabe — pero **se cuenta y se
escribe en el documento**, no se supone.

Lo que **no** se cierra: las lecturas, y el propio `reveal/*`. Si un miembro sale del grupo no
puede: intenta salir y recibe `permission-denied`, que la interfaz traduce a «el grupo está abriendo
regalos; pídele a un admin que termine» en vez de un error genérico.

`scripts/verify-rules.mjs` necesita, por cada fila de esa tabla, **su caso positivo y su negativo**
con el estado en `open`: la escritura se rechaza con la partida abierta y se acepta en cuanto el
admin la cierra. Un `verify-rules` verde sobre las reglas viejas no dice nada de esto.

## 5. La pantalla

**Ruta:** `#/g/<id>/reveal`. Se añade al tipo `GroupTab` y a `TABS` del router para que se pueda
recargar y compartir, pero **no** entra en `visibleTabs()`: no es una pestaña, es un estado. La regla
que manda es esta, y va en `resolveTab()` (`src/app/groupTabs.ts:30-33`):

> Con `status === 'open'`, cualquier ruta del grupo resuelve a `reveal`; sin él, `reveal` resuelve a
> `wishes`.

Así el estado gana a la URL, un enlace viejo no deja a nadie en una pantalla muerta, y el botón
«atrás» del móvil no puede sacar a nadie de la partida por accidente.

**Qué se ve:**

- **El que abre**: avatar grande, nombre, «va a abrir 3 regalos» (el número de deseos suyos en la
  lista) y la rueda de quiénes ya abrieron.
- **El regalo**: las tarjetas de su lista, **una a una**. El que abre toca «Abrir» y la tarjeta se
  da la vuelta; la pantalla de los demás sigue al que abre, porque todos escuchan el mismo
  documento. Regalo a regalo y no la lista entera: el regalo de abrir algo es el gesto, no el
  listado (decisión D2).
- **El control**: un único botón primario, **«Siguiente persona»**. Debajo, en texto, «Anterior» y
  «Terminar». Quien no es admin ve el botón deshabilitado con «Esperando a <nombre>».
- **El final**: `finished` pinta el resumen — quién abrió, cuántos regalos, la puntuación si la
  partida era de adivinar, y dos o tres superlativos («el regalo más caro», «el que más acertó»)
  calculados con lo que ya está en pantalla, sin escrituras nuevas.
- **Sin conexión**: la pantalla es función del estado, así que se cura sola al volver; mientras
  tanto, un `state.offline` ya existe en el armazón (`Shell.tsx:66-73`) y no hace falta inventar uno.

## 6. Las cosas curiosas

Todas reutilizan lo que ya hay, porque el coste de una animación nueva es un `prefers-reduced-motion`
que nadie prueba y un paquete más en el precache:

| Gracia | Cómo | Coste |
|---|---|---|
| Redoble + confeti al cambiar de persona | `gifts-reel` + `gifts-confetti` de `app.css` | 0 |
| Tarjeta que se da la vuelta al abrir | `gifts-pop` sobre la tarjeta del deseo | 0 |
| Contador en directo («Ana lleva 2 de 3») | derivado de `openedUids` | 0 |
| «¿Quién me lo regaló?» | §7 | una ruta nueva de datos |
| Aplauso | destello local en el móvil de quien lo toca | 0, y **es local**: no es una reacción compartida, y no se va a fingir que lo es |

Nada de vídeo, audio ni notificaciones: la app no tiene push y el momento es presencial.

## 7. El juego: «¿quién me lo regaló?»

Solo tiene sentido cuando el regalante es anónimo (`visibilityMode: 'hidden'`, amigo invisible). En
«todos a todos» los compradores se ven en la tarjeta, así que ahí no hay nada que adivinar: la
pantalla funciona como apertura simple y la configuración no ofrece el juego.

**Envoltorio de datos:** `groups/{gid}/reveal/guesses/{wishId}` — un documento por regalo, no una
colección aparte por persona, porque la clave natural es el regalo y así el id del documento impide
dos respuestas para el mismo regalo.

| Campo | Tipo | Quién lo escribe | Regla |
|---|---|---|---|
| `guesserUid` | uid | el destinatario | `uid() == wishRecipient(gid, wishId)`, una vez |
| `guessUid` | uid | el destinatario | miembro del grupo, distinto de uno mismo |
| `verdict` | `'pending' \| 'hit' \| 'miss'` | **el regalante** | solo `uid() == giverUid`, una vez, y solo desde `pending` |
| `at`, `judgedAt` | timestamp | cada uno | — |

**Puntuación derivada.** Los puntos son el número de `verdict == 'hit'` por `guesserUid`. No se
escribe nada en `members/{uid}`: nadie puede escribir la ficha de otro, y un miembro sumándose
puntos a sí mismo es la trampa obvia. Todo el marcador sale de los documentos de `guesses`, que la
partida ya está leyendo.

**Por qué juzga el regalante y no el servidor.** Una regla *podría* comparar `guessUid` con el
reparto y rechazar el fallo — pero rechazar es contestar: el cliente diría «no» y el que adivina
tendría un oráculo gratis para probar N−1 nombres. Además, la regla necesitaría leer el reparto
desde la escritura del destinatario, que es exactamente el dato que no debe poder leer. El veredicto
lo da quien ya lo sabe, y el servidor solo comprueba **quién** puede darlo. Si el regalante no está,
el veredicto queda `pending` y la partida sigue: el documento no caduca.

**No puntúan** los regalos con más de un comprador: un regalo conjunto no tiene una respuesta única
(decisión D3). Se marcan como «regalo en equipo» y no entran al marcador.

**Lo que el servidor no garantiza:** colusión entre amigos (evidente), y que el dueño no se
autojuzgue si además es regalante — se puede, y es correcto: quien abre el regalo y quien lo dio son
personas distintas por definición del sorteo.

## 8. Configuración nueva

| Campo | Valores | Por defecto | Nota |
|---|---|---|---|
| `settings.revealMode` | `'off' \| 'plain' \| 'guess'` | `'off'` | `'off'` es el comportamiento de hoy: sin modo, no aparece nada. `guess` solo se ofrece con `visibilityMode: 'hidden'` |

Lo que arrastra, en este orden (es la lista de comprobación de T65):

1. `src/lib/settings.ts`: el tipo, los tres presets y `normalizeSettings` (un grupo creado antes de
   este campo llega sin él: el valor por defecto se pone **al leer**, no solo al escribir).
2. `settingsValid()` en `firestore.rules`: el enum, o el ajuste no se puede guardar.
3. `docs/PRODUCT-SPEC.md §4` (matriz de reglas), `docs/DATA-MODEL.md §5` (forma de `settings`),
   `docs/RULES-ENGINE.md` (presets) y este documento.
4. i18n: `en` primero, `es` después — `TranslationKey` sale de `en`, así que el orden no es
   negociable.

## 9. Navegación del grupo (T67)

Hoy la navegación es una fila de pastillas **dentro** de la página: `src/views/GroupView.tsx:332`,
`overflow-x-auto`, y en escritorio se va con el scroll.

- **Móvil (< 640 px):** barra inferior fija con las pestañas que `visibleTabs()` ya decide (dos en
  «todos a todos», tres con sorteo) y el botón de abrir regalos como **botón flotante elevado sobre
  la barra**, con icono (`redeem`) y etiqueta corta. Con icono se ve pequeño, que es justo lo que
  pidió el dueño. La barra ocupa el canto entero —ancho completo, opaca, con el
  `env(safe-area-inset-bottom)` pintado por ella— y sus esquinas de arriba **suben** hacia el canto
  con un arco de 14 px en vez de recortarse: el menú se lee como el borde redondeado de la propia
  pantalla, y nada del tablero se transparenta por debajo. **Sin texto visible**: la etiqueta de
  cada pestaña va en `sr-only` (nombra el botón para el lector de pantalla y vuelve a verse en
  escritorio), porque con el nombre debajo de cada icono la barra se queda en etiquetas y sube a
  73,5 px; con solo iconos mide **59 px** (6 px sobre el icono, la fila de 44 y **8 px por debajo**,
  más lo que sume `env(safe-area-inset-bottom)`: en Android la barra del sistema queda fuera del web
  view, el inset vale 0 y sin ese margen el óvalo activo tocaba el canto —lo vio el dueño en su
  móvil—) y el activo es un óvalo `primary-soft` pegado al glifo, no una losa del ancho de la
  pestaña.
- **Escritorio:** la misma barra como fila **sticky** justo debajo de la cabecera (la cabecera de la
  app es `h-16` y ya es sticky: `src/components/Shell.tsx:47`), con el botón al final a la derecha.
  Deja de irse con el scroll sin cambiar de sitio los contenidos.
- **En la pantalla de apertura la barra desaparece**: no hay a dónde navegar mientras el grupo está
  abriendo, y un botón «Deseos» ahí sería una puerta cerrada.
- Obligaciones: `env(safe-area-inset-bottom)` en la barra **más 8 px** (`calc(... + 0.5rem)`: el inset
  es 0 cuando la barra del sistema vive fuera del web view, y sin ese margen el icono toca el canto),
  `pb-28` en `main` por debajo de `sm`
  (`Shell.tsx:78`) para que la última tarjeta no quede debajo ni bajo la rampa de las esquinas, y los
  `touch-target` que ya existen.
  El `aria-current` de la pestaña activa se mantiene; la barra es un `<nav>` real, no un div con
  botones.

## 10. Los ajustes como pantalla propia (T68)

Hoy `#/g/<id>/settings` se pinta **dentro** del tablero: las pestañas siguen ahí
(`GroupView.tsx:331-347`), la cabecera mantiene ⚙ⓘ⤴ y «← Tus grupos» te saca del grupo. Es una
pantalla de administración disfrazada de pestaña.

- Con `activeTab === 'settings'`: **sin pestañas**, sin iconos de reglas ni compartir en la cabecera,
  y el enlace de atrás pasa a **«← Volver al grupo»** → `#/g/<id>/wishes`.
- La pantalla lleva su propio `h1` («Ajustes de <grupo>») para no parecer una pestaña más.
- **Transición:** el tablero sale hacia la izquierda y los ajustes entran desde la derecha; al volver,
  al revés. Se hace con `document.startViewTransition()` y una regla `::view-transition-*` en
  `src/styles/app.css`, no con un `keyframe` normal: el nodo viejo se desmonta en el mismo fotograma y
  una animación de entrada deja un hueco blanco donde estaba. View Transitions fotografía los dos
  estados. Mientras eso no existe, la entrada se anima con `group-enter-right/left` sobre **dos
  envoltorios que no contienen nada `fixed`** (el bloque del título y el cuerpo), y la clase se retira
  cuando la animación acaba: un `transform` —incluida la matriz identidad que deja una animación con
  `fill-mode: both`— convierte al elemento en el bloque contenedor de `position: fixed`, y la barra
  inferior pasaba a colgar del contenido (un hueco debajo en un tablero corto, y fuera de la pantalla
  en uno largo).
- **Sin la API no hay animación**, y no pasa nada: Chrome Android y Safari 18+ la tienen; el resto
  cambia de pantalla como hoy. Y con `prefers-reduced-motion: reduce` no se anima aunque exista.
- La dirección la da la ruta, que ya se conoce (`useRoute()`): entrar en `settings` es siempre
  «más profundo», salir de él es lo contrario.

## 11. Decisiones abiertas

| # | Decisión | Recomendación |
|---|---|---|
| D1 | ¿Quién abre el modo? | dueño y admins, como el resto de la administración; por defecto lo abre quien organiza |
| D2 | ¿La lista se revela entera o regalo a regalo? | regalo a regalo, con un «Abrir» por tarjeta |
| D3 | ¿Puntúan los regalos con varios compradores? | no: se marcan como regalo en equipo |
| D4 | ¿Se puede salir del grupo con el modo abierto? | no; un admin cierra primero y la salida sigue disponible después |
| D5 | ¿El modo caduca solo? | no; el aviso para admins cubre el olvido |
| D6 | ¿El orden es el de la lista o al azar? | al azar con semilla guardada en `order`, que es lo que hace gracia y lo que permite repetirlo |
| D7 | ¿Un veredicto pendiente bloquea el final? | no: el resumen muestra los pendientes y se pueden juzgar después |

## 12. Fuera de alcance

- Fotos o vídeo del momento, chat en directo, reacciones compartidas.
- Notificaciones push (no hay infraestructura en la app).
- Ranking entre grupos o puntuación permanente: la puntuación es de la partida.
- Cambiar el reparto durante la apertura, o «reabrir» un regalo ya abierto.

## 13. Cómo se probará

- `scripts/verify-rules.mjs`: un grupo con partida abierta, con **su caso positivo y su negativo por
  rama** (§4) y los del juego: el destinatario escribe su conjetura, el regalante su veredicto, nadie
  más ninguno de los dos, y una segunda conjetura para el mismo regalo se rechaza.
- `npm test`: la máquina de estados (abrir / siguiente / anterior / terminar) y el cálculo del
  marcador son funciones puras, con la misma forma que `src/lib/draw.ts` y sus casos.
- Preview a dos anchos con `preview.html` + `src/devPreview.tsx` (el patrón ya usado en T63): la barra
  inferior, el flotante y la cabecera de los ajustes sin pestañas son presentacionales y se montan sin
  sesión.
- El paseo de dos cuentas —abrir, avanzar, adivinar, juzgar— es del dueño: el agente no tiene dos
  sesiones reales y no va a decir que lo ha visto.
