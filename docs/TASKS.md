# Task Register — GiftsCraft

Single place where work is declared before it is executed. A task is written here first
(intent, scope, acceptance), then mirrored onto the Hermes kanban board **`giftscraft`**,
where the orchestrator (the `default` profile) decides which agent owns it.

- **Board:** `hermes kanban --board giftscraft`
- **Project:** `hermes project show giftscraft` → `D:\workspace\gifts-craft`
- **Task workspace:** the repo itself (`--workspace dir:D:/workspace/gifts-craft`).
  Scratch workspaces are ephemeral and their output is deleted — never use them here.

## Status vocabulary

| Status | Meaning |
|---|---|
| `backlog` | Written here, not yet on the board. |
| `blocked` | On the board, deliberately parked. The dispatcher will not pick it up. |
| `ready` / `running` | Dispatcher may claim it / an agent is working on it right now. |
| `review` | Delivered, waiting for `critique` or a human read. |
| `done` | Acceptance verified. Kanban task completed with a summary. |

## Workflow (orchestrator)

1. **Write the row** in the table below: ID, title, owner role, acceptance criteria.
2. **Mirror to kanban** as `blocked`, so the dispatcher does not grab it while it is still
   being scoped:
   ```bash
   hermes kanban --board giftscraft create "<title>" \
     --assignee <profile> \
     --body "Acceptance: ..." \
     --workspace dir:D:/workspace/gifts-craft \
     --initial-status blocked --json
   ```
   Record the returned `t_xxxxxxxx` id in the table's **Kanban** column.
3. **Unblock when the work should start** (`hermes kanban --board giftscraft unblock <id>`).
   From that moment the dispatcher can claim it; one task, one agent.
   **Never `hermes kanban claim` a task to work on it yourself.** A CLI claim is not a lock: it
   carries no heartbeat, so the dispatcher treats it as stale within minutes, reclaims the task
   and spawns a worker in the same folder — two agents writing one working tree, which is how
   `src/lib/invite.ts` got edited by someone else mid-task. Leave the task `blocked` while you
   build in the foreground and `complete` it once it is verified.
4. **Close the loop:** when the agent reports, verify the acceptance criteria yourself,
   `hermes kanban --board giftscraft complete <id>`, and flip the row to `done` here with a
   one-line result. The kanban task is the execution record; this file is the narrative one.

Rule of thumb: **if it is not in this table, it does not exist.** No agent starts work from
a chat instruction alone — chat produces rows, rows produce kanban tasks.

**Task numbers are allocated by the supervisor.** Before writing a row, read the highest one
(`grep -oE '^\| T[0-9]+' docs/TASKS.md | sort -V | tail -1`) and take the next. A worker that
needs an id asks for one instead of picking it: on 2026-12-12 two rows got T23, two got T30 and
two got T32/T33, all within a couple of hours, because three agents were numbering rows in the
same file at once.

## Commits belong to the supervisor

**Only the orchestrator (`default`) commits and pushes.** A worker never runs `git add`,
`git commit` or `git push`: it leaves its diff in the tree and reports the paths it touched. A
worker that commits writes an author nobody reviewed, over a tree someone else may be editing —
it has already cost us twice (`1361af6` + `8d62263` went in from a `git worktree` while the main
checkout was mid-edit, so the code and its documentation ended up in different copies, and
merging them back was a manual job).

- **One commit per task**, task id in the subject (`feat(group): … (T29)`) and the numbers that
  were actually run in the body: `npm test`, `vite build`, `verify:rules N/N`, and what was *not*
  run.
- **A task is not done because the code works.** The row flips to `done` and the card closes
  after the commit exists, not before.
- **Never commit a tree another agent is writing.** `git status` first, path by path: anything
  owned by a card that is still `running` stays out of the commit. When it will not separate
  cleanly, wait for that card or commit from a `git worktree` at the base commit.
- **Commits that gate work are cards of their own** (`commit: …`, owner `default`, `blocked`
  until it is worked). A card that writes code depends on the pending-commit card it needs
  (`hermes kanban link <commit-card> <card>`); while that parent is open the child cannot be
  promoted. That is the mechanism that stops three features from piling up in one working tree.

## Tasks

| ID | Title | Owner | Depends on | Kanban | Status |
|---|---|---|---|---|---|
| T01 | Bootstrap the PWA shell: Vite + TS + Tailwind + installable manifest | `fullstack-dev` | — | `t_fb4ee557` | done |
| T02 | Spec the group screen and the reserve sheet (mobile, en/es copy) | `designer` | T01 | `t_b277d27c` | done |
| T03 | Firestore rules v1: public/secret split + negative tests | `architect` | T01 | `t_2b82fb82` | done |
| T04 | Wire Google OAuth, App Check and session bootstrap | `fullstack-dev` | T01 | `t_fd741635` | done · signed in live |
| T05 | i18n layer: en/es catalogues, persistence, switcher | `fullstack-dev` | T01 | `t_763ec58b` | done |
| T06 | Draw engine with exclusions, validation and unit tests | `architect` | T01 | `t_1c100666` | done |
| T07 | Security review: recipient blindness and hidden-mode anonymity | `critique` | T03, T04 | `t_c8ef588a` | done |
| T08 | Verify App Check, PWA install criteria and GitHub Pages limits | `researcher` | — | `t_ec977789` | done |
| T09 | Translate the Phase 0 docs to English and align them with the new stack | `architect` | T01 | `t_4aa637d7` | blocked |
| T10 | Group pages: wishes, draw, members, rules editor | `default` | T01 | — | done |
| T11 | Store metadata + multi-store search on wish creation | `default` | T10 | — | done |
| T12 | Sorpresas en su propia ruta: el dueño de la lista no las recibe | `default` | T03 | `t_de52b5c4` | review · mínimo construido; reglas por desplegar; acotar por reparto necesita T33 |
| T13 | Gift lifecycle chats: negotiation thread + per-recipient chat | `fullstack-dev` | T10, T12 | `t_983b496b` | blocked |
| T14 | Live rules verification script with two throwaway accounts | `default` | T03 | — | done |
| T15 | Firestore data durability: backup and restore plan before opening to the public | `architect` | T03, T14 | `t_942ba715` | blocked · export verified, restore pending |
| T16 | Per-user rate limiting for writes (rules-validated counter) | `architect` | T03 | `t_39a67f78` | blocked |
| T17 | Group deletion: deliberate confirmation plus approval by every owner | `architect` | T03, T14 | `t_fe3029eb` | blocked |
| T18 | Delete a group from the UI, cascading to everything under it | `default` | T10 | — | done |
| T19 | Card reveal: reel of member avatars, confetti and the recipient's list | `default` | T10 | — | done |
| T20 | Technical mode: private developer panel, blurred by default | `fullstack-dev` | T03, T14 | `t_ca28a39d` | blocked |
| T21 | Shareable invite link: one link joins a group after sign-in | `default` | T10 | `t_305de2f3` | done |
| T22 | Leave a group: a member can take themselves out (the owner cannot) | `default` | T10 | `t_67fca5b7` | done |
| T23 | Settings as a screen (gear beside the title) and a home that follows the mode | `designer` | T02, T10 | `t_969326ca` | blocked |
| T24 | Split report/purchase/scope in the rules editor and hide the fields the mode makes irrelevant | `architect` | T23 | `t_788f339e` | blocked |
| T25 | `recipientWishes/{rid}/items` + `teams`: cada miembro solo ve la lista de su asignado | `architect` | T24, T33 | `t_57f27ec9` | blocked · el reparto sale de aquí (`MODES §11.1`) |
| T26 | Real buyer anonymity: identity out of the public state document | `architect` | T25 | `t_60c0ce3b` | blocked · diseño cerrado (`MODES §11.2`) |
| T27 | Team chat (only when the gift has more than one buyer) | `fullstack-dev` | T25 | `t_db27ef36` | blocked |
| T28 | Flexible prices, share-based quotas and the rules dialog every member sees | `default` | T10 | `t_8e928244` | done |
| T29 | Remove a member: an admin takes somebody else out | `default` | T22 | `t_947be636` | done |
| T30 | Account panel: display name, avatar and language, moved out of the header | `default` | T05 | — | done |
| T31 | PWA updates: a new deploy is not announced, and a reload can land on a blank screen | `fullstack-dev` | T01 | `t_c0efe575` | done |
| T32 | Roles without `adminUids`: la insignia y la autoridad salen de `members.role` (M3) | `fullstack-dev` | — | — | backlog · `MODES §11.4` |
| T33 | Migrar el reparto a `assignments/{giverUid}` y quitarlo del grupo (B1) | `fullstack-dev` | T32 | — | backlog · `MODES §11.1`, `DATA-MODEL §6.1` |
| T34 | `commit:` documentación del tablero, revisión de seguridad y T30 (sin código) | `default` | — | `t_05f7be10` | done |
| T35 | `commit:` el trabajo pendiente del árbol (reglas + perfiles + documentos) | `default` | — | `t_10c7eb0b` | done |
| T36 | Leaving as an admin: the seat hands over, and `adminUids` stops keeping ghosts | `default` | T29 | `t_83726d23` | done |
| T37 | Salir siendo el creador: el grupo sigue vivo, y nada se borra salvo su lista de deseos | `default` | T36 | `t_52d29660` | done |
| T38 | El Registro del grupo: eventos sin duplicar datos, leídos según la config y quién mira | `default` | T37 | `t_8178b5e2` | blocked · spec escrito |
| T39 | Sorteo: lo ejecuta un admin, y repetirlo vive en la zona peligrosa con doble confirmación | `default` | T10 | `t_34c393ab` | blocked |
| T40 | Sin sorteo no se ve ninguna lista; en todos-a-todos, todas | `default` | T39 | `t_6de5ecb1` | blocked |
| T41 | Aplicar de verdad los ajustes que ya existen: regalos por persona y plaza libre | `default` | T10 | `t_7ff908a6` | blocked |
| T42 | Sheet: real focus trap and the close label from the catalogue (m4) | `critique` | T10 | `t_4e0dc0d0` | done |
| T43 | RevealOverlay: same focus trap, declared aria-modal until now (m4) | `designer` | T19 | `t_00d2f83a` | done |
| T44 | Does one Escape close the native select list and the Sheet at once? (platform) | `researcher` | T42 | `t_c41e480a` | done |
| T45 | Rules: B2, B4, M1, M2 and the minor findings, with negative cases | `critique` | T07 | `t_e407096a` | done |
| T46 | Decide the blindness gaps in writing: B1, B3, B5, M3 | `architect` | T07 | `t_b3e890e5` | done |
| T47 | El grupo es los deseos: ajustes tras un engranaje junto al título, y el sorteo solo si hace falta | `default` | — | `t_b1ecf40e` | done |
| T48 | Editar y borrar un deseo desde la tarjeta: el lápiz que faltaba | `default` | T10 | — | done |
| T49 | Solo edita el dueño de la lista (y el autor de una sorpresa): un admin deja de reescribir deseos ajenos | `default` | T48 | — | review · regla escrita, despliegue pendiente |
| T50 | El botón "Recargar" del aviso de versión no hacía nada: recarga siempre, y a la segunda pulsación se lleva el worker por delante | `default` | T31 | — | review · reproducido y arreglado en local, falta el dispositivo del dueño |
| T51 | Tocar un deseo lo abre en detalle: la tarjeta es un botón y la hoja enseña notas, categoría y enlace | `default` | T48 | — | review · marcado verificado con SSR, falta el paseo con datos reales |
| T52 | Elegir un deseo al azar entre los libres, y pasar de uno a otro sin cerrar la hoja | `default` | T51 | — | blocked · idea del dueño, faltan tres decisiones |
| T53 | El precio se edita cuando quieras, no solo al crear | `default` | T48 | — | review · regla escrita, despliegue pendiente |
| T54 | Colaborar por defecto: una reserva nace abierta a que entre alguien | `default` | — | — | blocked · falta una decisión |
| T55 | Vista de deudas: quién le debe cuánto a quién, regalo por regalo | `default` | T26 | — | blocked · diseño, necesita T26 |
| T56 | La pestaña de sorteo, solo cuando hay algo que sortear; y elegir preset ya no borra los límites | `default` | T47 | `t_3a349d2d` | done |
| T57 | Tres anclas del presupuesto (pagador / receptor / regalo), el multiplicador de regalos y el freno por pagador | `default` | T56 | `t_980b6daa` | done · reglas desplegadas · verify:rules 133/133 |
| T58 | El aviso de versión recargaba la misma build: `updateViaCache`, pregunta al servidor y URL con `?v=` | `default` | T31 | `t_b7dcca97` | review · falta el dispositivo del dueño |
| T59 | Lista negra por miembro (`avoid`): campo, regla y edición de su dueño | `default` | T57 | `t_5a016de7` | done · reglas desplegadas · verify:rules 142/142 |
| T60 | Prioridad 1–5 en el deseo: campo, rango en reglas y selector | `default` | T58 | `t_e9f14bbf` | done · reglas desplegadas · verify:rules 138/138 |
| T61 | Página de miembro: ficha con lista negra, deseos, filtros y orden | `default` | T59, T60 | `t_c6404c70` | done · fusionada en `main` · 166 tests |
| T62 | Ideas «solo yo»: ruta propia para el deseo privado entre compradores | `default` | T61 | `t_efd0843e` | blocked · **reemplazada por T74** |
| T63 | Iconos de Google (Material Icons) y la cabecera del grupo en móvil: nombre sin cortar, controles como iconos y las acciones del miembro en una ventana flotante | `default` | T60 | `t_035b69a8` | done · sin publicar · falta el paseo en el dispositivo del dueño |
| T64 | Foto propia en el deseo (galería o cámara): documento `media/photo` bajo el deseo y el enlace solo como respaldo | `default` | T60 | `t_3e1ccf0c` | done · reglas desplegadas · verify:rules 153/153 |
| T65 | Modo «abrir regalos»: el grupo se congela y todos los móviles ven la misma pantalla, con `reveal/state` y el avance de un admin | `default` | T57 | `t_d48c5de4` | blocked · spec en `GIFT-REVEAL-MODE.md`, no iniciar |
| T66 | Adivinar quién regaló: conjetura del destinatario, veredicto del regalante y puntuación derivada | `default` | T65, B1 | `t_e1a4699b` | blocked · spec §7, necesita el reparto en `assignments/{giverUid}` |
| T67 | Navegación del grupo: barra inferior en móvil, sticky en escritorio y el botón de abrir regalos | `default` | T65 | `t_6764d294` | review · barra hecha y pegada al canto con las esquinas hacia arriba (2026-12-14) · **falta el botón** (llega con T65) |
| T68 | Los ajustes como pantalla propia: sin pestañas, «Volver al grupo» y transición lateral | `default` | — | `t_d3f0d356` | done · en el árbol · 179 tests · falta el paseo |
| T69 | Esquema financiero v2: topologías, alcances, presets y normalización compatible | `architect` | — | `t_967f07ad` | done · 5 presets + `validateSettings` con 10 combinaciones imposibles · 246 tests · commit `0bcbf7e` |
| T70 | Motor acumulativo de saldos, escalado N→M y redondeo exacto | `architect` | T69 | `t_f76ac1e9` | done · `finance.ts` 432 líneas + 131 de pruebas (10 € vs 2×5 €, dos compradores sin duplicar, freno agregado, N/M) · commit `0bcbf7e` |
| T71 | Transiciones financieras reversibles y ledger de comprado/reservado | `fullstack-dev` | T69, T70 | `t_004988e7` | done · toda transición en `runTransaction` + `recordFinancialTransition`, reversión `bought→reserved` con importes fijados y auditoría, atomicidad probada · commit `0bcbf7e` |
| T72 | Pestaña Gastos: asignado, comprado, reservado y saldos real/proyectado | `fullstack-dev` | T71 | `t_228395cd` | done · pestaña solo con dinero, desglose por alcance, disponible real/proyectado, lista de regalos, ceguera del destinatario · commit `0bcbf7e` |
| T73 | Subgrupos y asociaciones manuales, sorteo y modo mixto | `fullstack-dev` | T69, T70 | `t_d982212f` | done · motor 21 tests + oráculo · pestaña cableada con sorteo · reglas `teams`/`associations` desplegadas · verify:rules 197/197 · commit `0bcbf7e` |
| T74 | Ideas secretas con la visibilidad que elija su autor: `type`, `viewerUids` y cambio de visibilidad sin perder autor | `default` | T61 | `t_d1c3e1f3` | done · reglas desplegadas · verify:rules 169/169 · commits c630620, 8f99467, bfc597c · 179 tests |
| T75 | El precio se ve según la modalidad, y un secreto solo se comparte con quien también regala a esa persona | `default` | T70, T74 | `t_5bd975a5` | done · `src/lib/audience.ts` + 15 pruebas · 261 tests · tsc 0 |
| T76 | La barra y los gastos, según lo que el grupo permite: mano tendida en vez del icono de compartir, interruptor de Partner Exchange, «Ver mi lista» con etiqueta, gastos personales y barra que desaparece cuando solo queda una sección | `default` | T73, T75 | — | done · 269 tests · tsc y build verdes · medido a 390×844 y 1280×800 |
| T77 | La lista negra en el tablero: un botón cambia entre los deseos y lo que cada persona ha pedido que no le regalen | `default` | T76 | — | done · primera versión · medido a 390×844 y 1280×800 |
| T78 | El dinero de una reserva: reservar sin importe, por qué no se puede uno apuntar, y corregir tu parte | `default` | T77 | — | done · commit `8672c73` · 269 tests · tsc y build verdes |
| T79 | El Registro del grupo: una colección que solo crece, con la línea de cada hecho, dentro de la pestaña de Miembros | `default` | T37 | — | done · reglas nuevas verificadas en el emulador · 279 tests · tsc y build verdes |
| T80 | El enlace, como píldora con su dominio, y ningún texto largo rompiendo una tarjeta | `default` | T77 | — | done · `domainOf` con 4 casos · medido a 390×844 y 1280×800 (scrollWidth == viewport) |
| T81 | El símbolo de un deseo sin foto (emoji o icono de Material) y una sola miniatura en todas las listas | `default` | T77, T79 | — | done · `src/lib/symbols.ts` + `WishThumb` · `verify:rules` 211/211 en el emulador (3 casos nuevos) · 294 tests · tsc y build verdes · medido a 390×844 y 1280×800 |
| T82 | El «+» de la lista negra en el móvil, y las categorías: sugeridas al añadir y filtrables en el tablero | `default` | T61, T77 | — | done · `src/lib/categories.ts` + 16 chips · 294 tests · medido a 390×844 y 1280×800 |
| T83 | Las salidas de una reserva: quitarse uno mismo (no a todos), abrir/cerrar la participación, marcar comprado con el importe real y deshacerlo. T86 después limitó el cierre al pagador/comprador. | `default` | T78 | — | done · `verify:rules` 232/232 en el emulador · 301 tests · tsc y build verdes · medido a 390×844 y 1280×800 · **reglas sin desplegar** |
| T84 | La tarjeta dice quién la escribió, y cuántos deseos hay ocultos para ti | `default` | T81 | — | done · `groups/{gid}/hidden/{uid}` · 301 tests · medido a 390×844 y 1280×800 |
| T85 | Modalidad estricta de reversión: solo el dueño y los admins deshacen una compra o vacían una reserva | `architect` | T83 | — | backlog · declarada el 2026-12-17 a petición del dueño («eso no lo quiero ahora») |
| T86 | Marcar comprado solo el pagador (un comprador), el pago se confirma después por cada comprador con su cantidad, y las deudas se cobran al que pagó | `default` | T83 | — | done · `paidByUid` + `src/lib/debts.ts` + sección Deudas en Gastos · `verify:rules` 256/256 en el emulador · 321 tests · tsc y build verdes · **reglas sin publicar** |
| T87 | El botón de sala secreta muestra cuántos mensajes hay, sin saber quién los ha leído | `default` | T86 | — | done · `fetchRoomCount` (agregación) + `useRoomCounts` · badge en la ficha del miembro y en el tablero · 321 tests · tsc y build verdes · **reglas sin cambios** |
| T88 | Análisis de lecturas/escrituras de 16 dic y optimización medidas (caché de Firestore, listeners por topología, límite de watchers) | `default` | T87 | — | done · `docs/MEASUREMENT-PLAN.md §9` · base limpia 19–23 dic con `v2026.12.18.1` (sin tags ni deploys después del 18): ≈4.000 lecturas/día (≈8 % de la cuota gratuita, pico ~5.750), ~14 escrituras/día, 0 borrados; 24 h: 2.300/14/0 · reglas y suscripciones sin anomalías en días limpios · capturas en `docs/measurements/2026-12-23/` · optimización (caché) pasa a T89 |
| T89 | Caché persistente de Firestore con cierre seguro: `initializeFirestore` + `persistentLocalCache`/multi-pestaña, `terminate` + `clearIndexedDbPersistence` + recarga completa en logout, y pruebas frío/caliente, multi-pestaña y dispositivo compartido | `default` | T88 | — | ready · desbloqueada al cerrar la base (T88); solo reduce lecturas en reaperturas en caliente (no escrituras ni primera carga en frío); medir después con el mismo protocolo (`MEASUREMENT-PLAN.md §6`) |
| T90 | Badge «Compartido»/«Shared» para reservas abiertas con un solo comprador, compra en la ruta de sorpresas, toast de errores visible en cualquier scroll, comentarios en reservas individuales para pedir entrar, referencias a cualquier regalo en la sala secreta | `default` | T83, T86 | — | done · 329 tests · `tsc` y `build` verdes · `verify:rules` 265/265 en el emulador · reglas pendientes de publicar |
| T91 | Despliegue solo por tags `v*`; CI aparte para `main`/PR; script `npm run release -- <version>` para que los agentes liberen desde terminal sin abrir GitHub; `verify` bloquea Pages/Hosting/reglas | `default` | T90 | — | done · `.github/workflows/ci.yml` + `deploy.yml` por tags · `scripts/release.mjs` · `npm test` y `npm run lint` verdes · roles del service account configurados; tag `v2026.12.18`: verify/hosting/firestore verdes (reglas publicadas por CI), `pages` pendiente; el patrón `v*` ya está añadido al entorno `github-pages` y se validará en el próximo tag |
| T92 | Modo demo del desarrollador: panel dentro de la app para crear usuarios de prueba, meterlos en grupos y cambiar de sesión para recorrer la app como ellos | `fullstack-dev` | T20 | — | backlog · análisis y decisiones en `docs/DEMO-MODE.md`; opcional: para el día a día se recomienda T93 (emulador local) |
| T93 | Modo local con emuladores: la app apunta a Auth/Firestore locales con `VITE_USE_EMULATORS=1`, login de prueba Email/Password y cuentas recordadas en el dispositivo, sin tocar el proyecto real ni las estadísticas | `default` | — | — | done · `VITE_USE_EMULATORS=1` en `.env.local` + `npm run demo:emulators` + `npm run dev -- --host`; `resolveEmulatorConfig` con tests (348 tests), `tsc` y `build` verdes; probado en Chromium 390×844 contra emuladores locales y por túnel HTTPS (`VITE_EMULATOR_ORIGIN=auto`): crear cuenta, crear grupo, invitar y unirse, cambiar de usuario; sin lecturas/escrituras en el proyecto real |
| T94 | Aviso antes de entrar: cuadro en el acceso y en la invitación que explica que la cuenta de Google solo sirve para iniciar sesión e identificarte como usuario único, que no se usan los datos para otra finalidad, que solo se guardan los deseos y que el resto de datos se cifrará próximamente | `default` | T93 | — | done · componente compartido `SignInNotice` montado en `Login` y en la entrada sin sesión de `JoinInvite`; claves nuevas en es/en; el cifrado de mensajes queda declarado como T95 (backlog): el aviso no dice que ya esté cifrado |
| T95 | Cifrado de mensajes y del resto de datos que no son deseos, con gestión de claves por decidir (diseño pendiente) | `architect` | T94 | — | backlog · declarada el 2026-12-21 a petición del dueño («más adelante se deberá mirar cómo hacer el cifrado de mensajes, guardando claves o similar»); el aviso de T94 lo anuncia como próxima actualización |
| T96 | Acceso con Google y con email/contraseña en la app final: botón de Google como principal y formulario de email con entrar/crear cuenta, compartido por el acceso y la tarjeta de invitación; en la demo el botón de Google avisa de que no está disponible y el formulario arranca abierto | `default` | T94 | — | done · `SignInOptions` sustituye a `EmulatorLogin`; claves `login.email.*` en es/en; 372 tests, lint, tsc y build verdes; verificado en la demo local (entrar como Ana, crear cuenta y aviso de Google) |
| T97 | Barras de progreso en Gastos: gasto por persona (destinatario), presupuesto por persona del resto del grupo, contador de regalos cuando hay límite y barra de deuda pagada/pendiente por persona | `default` | T94 | — | done · `src/lib/expenseProgress.ts` con tests (26 nuevos, 381 en total), `ProgressBar` compartido, claves `expenses.progress.*` y `expenses.debts.progress*` en es/en; corregido que la pestaña Gastos cargue todos los estados perezosos de deseos (antes salían a cero en grupos sin presupuesto ni tope); verificado en la demo como Pepe (Regalo de Reyes y Cumpleaños de Eva) |
| T98 | Asistente de creación de grupo en 3 pantallas con tarjetas animadas: modalidad (5 presets con escena SVG), configuración (nombre + opciones visuales de colectivos en Amistad invisible o sistema de regalo en Personalizado) y resumen con reglas; cuadro de «más información» por preset y escenas reutilizadas en «Reglas del grupo» | `default` | T94 | — | done · `PresetScene` (5 escenas SVG animadas con CSS y `prefers-reduced-motion`) + `CreateGroup` en 3 pasos + `createGroup` acepta `settings` de la elección; `PresetScene` reutilizado en el modal `GroupRules`; claves `create.*` en es/en; 381 tests, lint, tsc y build verdes; verificado en la demo (modalidad, info, configuración y resumen) |
| T99 | Desambiguar colectivos frente a sorteo individual en la interfaz: «Sorteo por colectivos» con exclusiones entre colectivos, «Regalos colectivos» pasa a llamarse «Sorteo por colectivos» en uno a uno, se ocultan los límites de regalos individuales y compradores por regalo cuando hay colectivos, la pestaña de asociaciones pasa a «Reparto dirigido» y ya no se ofrece el sorteo individual junto al sorteo dirigido | `default` | T98 | — | done · `draw.teams.pageTitle/pageHint/exclusions*/run/rerun`, `settings.teamsDraw`, `settings.system.teamNote`, `tab.associations`/`associations.title`/`subtitle`; `rules.scope.teams` y `rules.team.*` en el resumen de reglas; `visibleTabs` oculta `draw` en dirigido con asociaciones; 383 tests, lint, tsc y build verdes; verificado en la demo (COLECT y EQUIPO) |
| T100 | Icono de la app con sus dos estados (bloque C antes, regalo con lazo después), favicon/PWA/maskable/apple-touch, marca en cabecera, acceso, invitación y estado de carga, y paleta de colores alineada con los iconos | `default` | T99 | — | done · `public/icons/*` (gift 192/512, maskable con fondo azul, `mark-256`, `gift-256`, `apple-touch-icon` 180) generados con fondo transparente; `BrandMark` (`mark`/`gift`) en Shell, Login, JoinInvite y carga inicial (`brand-float` solo con movimiento permitido); `theme.css`/`DESIGN.md`/`theme-color`/manifest con rojo del lazo, azul tinta y crema; 383 tests, lint, tsc y build verdes; verificado en la demo |
| T101 | La página no hace zoom en móvil: `touch-action: pan-x pan-y` en `html, body` bloquea el zoom por pinza y doble toque y conserva el desplazamiento | `default` | T100 | — | done · `src/styles/app.css` · 383 tests · tsc y build verdes · medido a 390×844 |
| T102 | Enseñar los colectivos en la lista de deseos y en la revelación: tarjeta «Tu colectivo → Regaláis a …» en amigo invisible por colectivos, «Tu reparto dirigido» y etiquetas de equipo en Personalizado dirigido, y resumen de reglas dirigido | `default` | T101 | — | done · `src/lib/collectiveMode.ts` (+ 7 tests), `WishesTab.tsx`, `RevealOverlay.tsx`, `rulesSummary.ts` (+ 1 test), i18n; 391 tests · tsc y build verdes; visto con Bruno en los dos grupos de la demo |
| T103 | Icono del regalo con su contorno negro restaurado (PWA, favicon, apple-touch, maskable y marca) y el lazo en la cabecera de las pantallas de grupo | `default` | T100 | — | done · `public/icons/{gift-256,icon-192,icon-512,maskable-512,apple-touch-icon}.png` regenerados desde el arte original de `attachments/9477.jpg` (anillo de contorno reconstruido); `Shell.tsx` elige `gift` dentro de un grupo y `mark` fuera; build verde |
| T104 | Modo colectivos coherente: uno a uno dentro de la pareja de colectivos o un regalo para todo el colectivo, sala del colectivo (reglas + chat), y sorteo dirigido que solo usa colectivos o personas sueltas | `default` | T102 | — | done · `drawTeamAssignments` (`giftMode`), `TeamRoom.tsx`, `data/rooms.ts`, router `#/g/<id>/team/<teamId>/room`, reglas `teams/{id}/messages`, `AssociationsPanel.tsx`; 393 tests · tsc y build verdes; verificado con Bruno en COLECT y EQUIPO |
| T105 | Entrega de regalos en vivo (fase 1): ceremonia en `state/ceremony`, tarjeta en Miembros, pestaña dinámica Entrega, gestor/abridor/espectador, apertura de regalos y apuesta final en amigo invisible | `default` | T65–T67 | — | review · hecho y commiteado (2026-12-23, sin desplegar) ·  `src/lib/ceremony.ts` (+ tests), `data/ceremony.ts`, `CeremonyScreen.tsx`, `MembersTab`, reglas `state/ceremony`; cualquier miembro que mire puede marcar la apuesta del abridor; punto verde en la pestaña Entrega y en las tarjetas de Tus grupos; reglas afinadas (abridor ya no cierra/cambia turno), subdocs privados de regalo con autor/título y veredicto en Reyes, pasar la gestión, barra de progreso; incluye modo explícito, veredicto y contador en AI, privados y veredicto en Reyes, revelados, archivo base, Siguiente con ruleta y playedUids, pestaña Entrega siempre disponible; pendiente congelación real de archivados, endurecer contenido de la lista de regalos, verify-rules, UI fiel a la preview (modal de sorteo y Tocar para abrir) y fase 3; sin desplegar |
| T106 | Fecha de apertura de regalos como recordatorio en Configuración y banner en Deseos | `default` | — | — | review · `settings.openingAt` (epoch ms, opcional) editable con `datetime-local` en Configuración; tarjeta recordatorio compacta en Deseos solo si faltan ≤2 días o es el día, con «Ver más información» que lleva a la pestaña Entrega (siempre disponible; en reposo muestra fecha/hora completa y «Todavía no está iniciada»); semilla de Regalo de Reyes con 25 dic 2026; sin desplegar |
| T107 | Puntuación de la entrega dentro de la propia pestaña Entrega (interruptor arriba «Entrega en directo / Puntuación»), por porcentaje de acierto, regalos sorpresa, animaciones +1/−1 y trofeo/castigo configurables | `default` | T105 | — | review · `src/lib/reveal.ts` (+ tests), `RevealScreen.tsx` embebido en la pestaña Entrega, `ceremony.history` conserva todos los turnos, premios solo admin/owner, reglas y verify-rules 310/310; 412 tests; verificado en la demo local a 390×844 y escritorio |
| T108 | Tres modalidades de premio (ganador / castigo / podio 1º·2º·3º), podio animado con avatares de perfil, animaciones de ganador y castigo, y transiciones suaves entre pestañas, vistas y pantallas | `default` | T107 | — | review · `prizeMode` + premios de 2º/3º en `state/ceremony` (reglas y verify-rules 311/311), podio 2-1-3 con barras y corona, avatares en podio, clasificación, destacados y turnos, `screen-enter` en pestañas/vistas de Entrega y `screen-fade` en App; 413 tests; verificado en la demo local a 390×844 y escritorio |
| T109 | Entrega: títulos visibles tras cambiar abridor/gestor, el gestor puede abrir su propio turno, pantalla «Pasa el móvil», estado «Entrega finalizada» con volver a iniciar y puntuación al cerrar | `default` | T105, T107 | — | review · `seesAllTitles` incluye gestor/abridor/admin; gestor seleccionable como abridor (MembersTab, cambiar abridor, siguiente); regla `ceremonyOpenerReyes` para leer el estado propio durante el turno activo en Reyes; `PassPhone` al cambiar abridor o gestión en el mismo móvil; `CeremonyIdle` finalizada con «Ver puntuación» y «Volver a iniciar la apertura» (conserva premios); verify-rules 313/313; verificado en demo local |
| T110 | Pantalla definitiva de puntuación: todas las personas editables aunque pongan «Sin intentos», carga de regalos de su lista y todos los regalos del turno visibles | `default` | T107, T109 | — | review · `RevealScreen` pinta una tarjeta por participante (también sin turno) con «Cargar regalos de la lista (N)» desde los deseos comprados/reservados y sus compradores, añadir sorpresa y marcar Acertó/Falló; en entrega cerrada se muestran todos los regalos del turno (no solo abiertos); sin reiniciar la entrega; 413 tests, build verde; verificado en demo local |
| T111 | El owner/admin también ve y agrega sus propios regalos en la clasificación final (botón «Cargar regalos de la lista» en su tarjeta) | `default` | T110 | — | review · regla `ceremonyFinishedReyes` deja leer el estado propio con la entrega de Reyes cerrada; `RevealScreen` lee los estados propios con `fetchWishStates` y los usa en `listGiftsFor`; verify-rules 315/315; verificado en demo como Bruno (Cascos bluetooth con Dani y Pepe como regalantes) |

`—` in the Kanban column means the task was delivered in the foreground by the orchestrator,
so there was never a card to claim: T10, T11, T14, T18, T19, T48, T76–T84 are execution records in
this log rather than on the board. Everything else has a card, and the card is the execution record.

### T76 — La barra y los gastos, según lo que el grupo permite (done)

Cinco peticiones del dueño, todas del mismo tipo: pantallas que ofrecen lo que la modalidad del grupo
no usa, y datos que no contestan a la pregunta que se hace.

**1. El icono de subgrupos.** La pestaña de asociaciones llevaba el glifo de compartir (`share`), que
es el de invitar. Ahora es una **mano tendida** (`handshake`). Google tiene un `partner_exchange`
exacto, pero **no está en la fuente que usamos**: medido con la `woff2` de `@fontsource/material-icons`
en Chromium, `partner_exchange` se pinta como **palabra** (384 px de ancho frente a 24 de un glifo real);
es una adición de Material Symbols. `handshake` sí existe y es lo más cercano que hay.

**2. Partner Exchange, con interruptor.** `settings.enableAssociations` (nuevo, booleano): encendido en
el preset `custom`, apagado en los demás, y **`normalizeSettings` lo fuerza a `false` fuera de la
topología `directed`** — sin aristas no hay subgrupo al que apuntar, así que no es un ajuste
irrelevante, es un ajuste sin sentido. El interruptor aparece solo donde aplica (modo `custom`) y
apagarlo quita la pestaña de la barra; un enlace viejo cae en deseos. Grupos creados antes del campo:
`custom` lo tiene encendido (conservan su pestaña), el resto no lo tuvo nunca. Sin cambio de reglas:
`settingsValid()` deja pasar claves desconocidas a propósito para que un campo nuevo del cliente no
necesite publicar reglas.

**3. «Ver mi lista».** El acceso a la lista propia era un glifo de persona suelto junto al título, sin
texto: se leía como un segundo avatar. Ahora es un botón con etiqueta (`wishes.openMine`) al lado de
«Añadir un deseo», y la clave `member.openMine` muere con él.

**4. Gastos, en el orden en que se pregunta.** La pestaña abría con saldos por alcance —«asignado /
comprado / reservado / saldo real / proyectado»—, que es el vocabulario del libro mayor y no contesta
a nadie; el destinatario no podía saber de quién era ese dinero. Ahora `summarizeMyExpenses()`
(`src/lib/expenses.ts`, puro y con 4 casos) devuelve **lo que he comprado**, **lo que tengo
comprometido**, **mi presupuesto** y **lo que me queda**, más **lo que lleva el resto** y **mis
regalos**. Dos exclusiones deliberadas: **lo que se ha gastado en mí no aparece** (ni siendo admin: no
es un número de esta pestaña, y junto a «lo que he gastado» se leería como un solo saldo), y **el
dinero de los demás solo se enseña cuando la modalidad comparte precios** (`priceAudience === 'group'`;
en un amigo invisible sería una lista de guiones). Una parte que no se puede leer **no suma cero**: se
avisa de que los totales son parciales. El motor de siempre no se tira: el desglose por regla queda
plegado en un `<details>` al final, que es lo que un admin necesita para corregir precios.

**5. Miembros, y una barra que puede no existir.** La lista de miembros es una herramienta, no un
directorio: donde el miembro corriente elige a quién regala (`all_to_all`) o lee los subgrupos
(`directed`) la ve; en un sorteo uno-a-uno o en una bolsa ciega **se queda para los admins**, porque
no hay nada que hacer con ella. Como salir del grupo es un derecho de cualquiera, la tarjeta de
**«Salir del grupo» se muda a `LeaveGroupCard.tsx`** y se pinta en las dos pantallas (miembros y
ajustes): una copia, una confirmación, el mismo relevo de admin. Y si los ajustes dejan **una sola
sección** visible, la barra no se pinta: un botón que apunta a la pantalla en la que ya estás. El
`viewer` entra en `visibleTabs`/`resolveTab` con `isAdmin` **por defecto `false`** (un llamante
despistado recibe la respuesta restrictiva, nunca la permisiva).

**Verificado aquí:** `tsc` limpio, **269 pruebas** (8 nuevas: 5 de pestañas, 4 de gastos —menos una
que se convirtió en caso de las tablas—), `build` verde, y las dos superficies miradas en un banco de
pruebas en Chromium (`preview.html` + `src/preview/*`, borrados al terminar) a **390×844** y
**1280×800**: la barra de cinco secciones con la mano tendida (y sin la etiqueta en el móvil, como
manda T52), la de dos secciones de un miembro, y la pestaña de gastos con su resumen y su desglose.
**Lo que no está probado:** el paseo con datos reales y dos cuentas — el agente no tiene sesión —, así
que el interruptor de Partner Exchange sobre un grupo vivo y el aspecto de la tarjeta de salida en
ajustes siguen siendo cosa del dispositivo del dueño. No hay despliegue de reglas que hacer.

### T77 — La lista negra, en el tablero (done)

La lista negra («no quiero que me regaléis esto») vivía en la ficha de cada miembro: para comparar lo
que quiere cada uno con lo que **no** quiere había que entrar ficha por ficha. En el tablero hay ahora
un botón que cambia la vista, porque en un móvil las dos listas a la vez convierten cada persona en un
muro:

| Vista | Qué enseña |
|---|---|
| **Sus deseos** | lo de siempre: mi lista y las de los demás, con sus tarjetas |
| **No regalar** | una tarjeta por persona con sus términos como chips, `Editar la mía` en la propia y «no ha pedido que le eviten nada» donde no hay nada |

Detalles que son decisión, no adorno: el dato **ya era del grupo** (`Member.avoid`, un campo de la
ficha de miembro que lee todo el grupo y escribe solo su dueño), así que esto no toca reglas ni datos
— es una vista que faltaba. Se reutiliza el vocabulario de la ficha (`members.you`, el mismo
`member.avoid`), el botón lleva `aria-pressed` (no es un enlace, es un cambio de vista) y desde `sm`
las tarjetas van a dos columnas para no dejar una lista de chips a lo ancho de la pantalla. La
componente es presentacional (`src/components/AvoidBoard.tsx`, sin Firestore) para poder montarla en
un banco y juzgarla a 390 px, que es donde se decide si esto cabe o estorba.

**Es una primera versión, a propósito.** Si en el teléfono del dueño resulta que pasar de una vista a
otra es peor que verlo todo junto, el cambio es meter unos chips bajo cada nombre en la vista de
deseos y borrar el botón: por eso la regla de negocio no se movió a ningún sitio nuevo.

**Verificado:** `tsc` limpio, **269 pruebas** (sin casos nuevos: la vista no tiene reglas propias — los
datos y sus permisos ya estaban probados), `build` verde, y las dos vistas miradas en Chromium a
**390×844** y **1280×800** con el banco de pruebas borrado al terminar (cambio de vista incluido,
pulsando el botón, no solo montado).

### T79 — El Registro del grupo (done)

El dueño lo pidió el 2026-12-12 (`docs/GROUP-HISTORY.md §3`) y esta es su primera mitad: **una línea
por hecho, en una colección que solo crece**.

```
groups/{gid}/events/{eventId}   { type, actorUid, subjectUid, detail, at }
```

**Corrección de diseño (17 dic), y es la versión que vale.** La primera entrega guardaba *todos* los
hechos en la colección, y con ella llegaron dos problemas: en producción el Registro decía «no se ha
podido cargar» (la colección depende de que la release de reglas haya llegado; si no, la lectura se
deniega) y el suplemento era más grande de lo que el dueño había pedido — «no había una tabla como
tal, sino lecturas agregadas de los datos almacenados, ordenados por fecha». Ahora se **deriva** todo
lo que ya tiene fecha en su documento y solo se guarda lo que no la tiene en ningún sitio:

| Hecho | De dónde sale |
|---|---|
| Grupo creado | `group.createdAt` + `ownerUid` |
| Alguien entró | `member.joinedAt` |
| Alguien salió | `member.leftAt` |
| Deseo añadido | `wish.createdAt` + `createdByUid` |
| Regalo comprado | `state.boughtAt` + `boughtByUid` + `priceCents` |
| Reglas cambiadas, renombrado, roles, expulsión, sorteo | **guardado** en `groups/{gid}/events` |

Un hecho, una fuente: nada se cuenta dos veces, y el registro **se lee entero aunque la colección no
esté** (si falta, se dice en una línea discreta, sin error). Además, las líneas de la compra solo
pueden venir de ahí: su precio vive en el espacio del comprador y el destinatario no lo lee, que es
la ceguera que la app promete. Las escrituras del suplemento **nunca van dentro del batch de la
acción** (un registro que puede hacer fallar lo que registra es peor que un registro al que le falta
una línea).

Cuatro decisiones que costaron una vuelta cada una:

1. **Referencias, no copias.** Un evento guarda uids; el nombre se resuelve al pintar desde la ficha
   de miembro. Es lo que pidió el dueño («sin duplicar datos») y lo que hace que un cambio de nombre
   cuente el pasado con el nombre de hoy.
2. **Ningún evento puede hacer fallar la acción que registra.** La primera versión escribía la línea
   del alta y la de la creación del grupo *dentro* de su batch, con una rama `getAfter` en la regla;
   medida en el emulador, esa rama devolvía `permission-denied` (se evalúa con avaricia y un
   documento ausente la convierte en error). Ahora esas dos líneas se escriben **después** de su
   batch, cuando `isMember` ya contesta que sí: mejor un registro al que le falta una línea que un
   alta que falla por culpa del registro.
3. **Sin borrado, ni para el que gobierna.** Probado: con `allow delete: if governs(gid)` el dueño
   podía borrar líneas sueltas, y eso es un registro reescribible. El precio, declarado: la cascada
   de borrado del grupo **no toca el registro**, así que un grupo deshecho deja sus eventos como
   documentos que ya nadie puede leer (la lectura exige una pertenencia que ya no existe).
4. **La frase no vive en el motor.** `src/lib/events.ts` devuelve claves y nombres; los textos están
   en los catálogos. El detalle de un cambio de reglas son los **nombres de los campos** que
   cambiaron (`enableMoneyTracking,visibilityMode`), nunca sus valores: el evento no es una segunda
   copia de los ajustes.

**Dónde vive en la interfaz**: dentro de la pestaña de Miembros, con el mismo conmutador que el
tablero de deseos («Miembros / Registro») — lo pidió así el dueño, y la barra de abajo ya va llena en
un móvil. Se suscribe **solo al abrirse**, y pinta la fecha con `Intl` en la lengua de quien mira.

**Verificado**: `scripts/verify-rules.mjs` gana 9 casos (línea del fundador, línea del alta escrita
después, campos cambiados, lectura por un miembro, edición prohibida, borrado prohibido, tipo
desconocido, fecha del cliente rechazada, desconocido que no escribe) y la suite corre **entera en el
emulador local** (Firestore + Auth, con un JRE descargado en `/opt/data/tools`, sin tocar el
proyecto): todo verde. `tsc` limpio, **279 pruebas**, `build` verde.

### T80 — El enlace, como píldora (done)

El dueño: «si se pone una URL muy grande o muy larga… habría que acortar o directamente poner solo el
dominio como una píldora, con el icono de un enlace». Una URL pegada son 300 caracteres **sin
espacios**: no puede partirse, así que o desborda la tarjeta o se corta a mitad de palabra. Ahora
`domainOf()` (`src/lib/metadata.ts`, 4 casos) saca el dominio y `LinkPill` lo pinta con el glifo de la
cadena.

**Dos formas en el mismo componente, y es deliberado**: la tarjeta entera es **un `<button>`** (un
toque abre el deseo), y un `<a>` dentro de un `<button>` no es HTML válido — así que ahí la píldora es
la señal visual (y el título del elemento lleva la URL completa); en la hoja, donde el deseo está
abierto, la píldora **es el enlace** y abre la página. Ambas truncan con puntos suspensivos.

De paso, la clase entera de fallo que el dueño pedía atajar («que en ninguno de los sitios pase
esto»): un hijo de flex sin `min-w-0` no encoge, así que `truncate` no truncaba nada. Corregido en la
fila de metadatos de la tarjeta, en los nombres de compradores, en los equipos y en el reparto.

**Y una cosa más, sobre la foto**: el tablero leía la foto de cada deseo **una sola vez por sesión** y
marcaba el deseo como leído *antes* de saber la respuesta, así que un fallo pasajero (429, red caída,
reglas que llegan un segundo tarde) dejaba esa tarjeta con las iniciales para el resto de la sesión
mientras la hoja — que lee el mismo documento al abrirse — sí enseñaba la foto. Ahora se reintenta una
vez y luego se rinde.

**Verificado**: `tsc`, **279 pruebas**, `build`, y las dos superficies miradas en Chromium a
**390×844** y **1280×800** con una URL de más de 300 caracteres: sin desbordes
(`document.scrollWidth === innerWidth` en las dos anchuras) y con la píldora en su sitio.

### T81 — El símbolo del deseo, y una sola miniatura (done)

Dos quejas del dueño, y resultaron ser el mismo cuadrado.

**1. «En la miniatura de la lista de deseos no se ve la imagen, solo las iniciales.»** La causa está
medida, no supuesta: `MemberPage` (la ficha de una persona, que es «la pantalla de deseos inmediata»)
**nunca recibía `customImages`** y nunca pasaba `imageSrc` a `WishCard`, así que todo deseo cuya foto
vive en `media/photo` — o sea, la que se sube desde el móvil — caía en las iniciales; en el tablero sí
se veía, porque `WishesTab` sí lo pasaba, y de ahí que la misma foto apareciera en un sitio y no en el
otro. El mismo hueco estaba en las listas de los demás del tablero, que tampoco lo pasaban, y al ir a
mirarlo apareció un tercero, este sin que nadie lo hubiera reportado: `RevealOverlay` pintaba
`<img src={wish.imageUrl}>` **crudo**, así que con el marcador `media` montaba una imagen rota en la
lista del revelado.

La corrección es una sola pieza, `WishThumb` (`src/components/WishThumb.tsx`), que ahora usan la
tarjeta, la hoja del deseo, la ficha del miembro y el revelado, y una sola regla de preferencia:
foto → símbolo → iniciales. `customImages` viaja hasta `MemberPage` y hasta todas las tarjetas del
tablero.

**2. «Que se pueda poner un emoji o un icono, para que no sea las letras, porque así se identifica
raro.»** Un deseo sin foto es la mayoría de los deseos, y «SE» (las dos primeras letras de *setas*) no
identifica nada. Junto a Galería y Cámara hay ahora **Emoji** e **Icono**: 24 emoji y 24 iconos de
Material en una rejilla de un toque, y el elegido se pinta en el mismo cuadrado, en la tarjeta y en la
lista.

**Dónde se guarda, y por qué no hay campo nuevo.** En `imageUrl`, con un prefijo que no puede
confundirse con una URL: `emoji:🎁` e `icon:home` (`src/lib/symbols.ts`). Es el mismo campo que ya
llevaba el marcador `media`, y las reglas ya lo aceptan en `create` **y** en `update` sin mirar su
forma, así que esto no necesita release de reglas ni migración. Tres casos nuevos en
`verify:rules` lo sujetan: un deseo **puede** nacer con un emoji, su dueño **puede** cambiarlo por un
icono y **puede** quitarlo — si algún día alguien añade un «`imageUrl` tiene que ser una URL», salta
ahí y no en un teléfono. `wishImageSrc()` devuelve `null` para un símbolo (nunca llega a un `<img>`), y
un nombre de icono que no esté en el catálogo se trata como **ningún** símbolo: la fuente es de
ligaduras y un nombre desconocido pinta la palabra.

**Y «Quitar» ahora quita.** Antes, quitar una foto caía en la imagen del enlace (deliberado) pero
quitar la imagen del enlace no cambiaba nada visible; ahora dejar el cuadrado vacío es lo que hace, y
si había foto guardada en `media/photo`, su documento se borra también en ese mismo guardado.

**Verificado**: `tsc` limpio, **294 pruebas** (11 nuevas: 7 de `symbols.ts` —incluida la que exige que cada
chip sea **un solo grafema**— y 3 de `categories.ts`, más 1 de `wishImageSrc`), `build` verde, `verify:rules`
**211/211 en el emulador local** con `RULES_EMULATOR=1` (sin tocar el proyecto real), y las superficies
miradas en Chromium a **390×844** y **1280×800** con el banco de pruebas borrado al terminar: la ficha
del miembro y el tablero pintan la misma foto (medido en el DOM: `img 160px` en las dos), la rejilla de
los 24 iconos mide **22×22 px cada uno** (un nombre sin ligadura mediría cientos de píxeles, como el
`partner_exchange` de T76) y el filtro de categorías del tablero se pulsó, no solo se montó.

**Lo que NO se ha podido comprobar aquí**: los emoji. Este contenedor **no tiene ninguna fuente de
emoji** (`fc-list | grep -ci emoji` = 0), así que en las capturas solo se pintan los tres que cubre la
fuente de reserva (☕ ✈️ ❤️) y el resto salen como cajas — es la máquina, no la app. Lo que sí está
sujeto por pruebas es que los 24 son emoji de Unicode 6.0–11.0 (todo teléfono desde 2018) y que cada
uno es **un solo grafema**. Conviene que el dueño mire la rejilla una vez en su móvil.

### T82 — El «+» de la lista negra y las categorías (done)

**1. «El botón de añadir en modo móvil no se ve bien.»** El campo de «Mejor no regalarme» era un
`flex-1` **sin `min-w-0`**: un hijo de flex no encoge por debajo de su ancho intrínseco, así que a
390 px empujaba a la píldora de «Añadir algo» y su texto se partía en dos líneas. Ahora el campo tiene
`min-w-0` y el botón es **un cuadrado de 44×44 con un «+»** —el nombre sigue en `aria-label` y en el
`title`, así que un lector de pantalla y una pulsación larga lo dicen igual—, que es literalmente lo
que el dueño pidió.

**2. «En las listas poder filtrar por las categorías, y sugerir unas cuantas, lo típico: hogar, salud,
belleza, viajes.»** Al añadir un deseo, la categoría tiene ya **16 chips** (Hogar, Tecnología, Ropa,
Belleza, Salud, Libros, Cocina, Deporte, Viajes, Música, Juguetes, Mascotas, Jardín, Coche, Trabajo,
Otros) y el campo sigue aceptando cualquier palabra. El chip **escribe su etiqueta**, no una clave: es
lo que la lista enseña y por lo que filtra después (`src/lib/categories.ts` explica el trueque), y así
un deseo guardado antes de los chips sigue funcionando sin migrar nada.

En el tablero, encima de las listas, hay una fila con **las categorías que el grupo ha escrito de
verdad** y un «Todas». Con un filtro puesto, quien no tiene nada en esa categoría **no deja una caja
vacía**: en una lista por persona, eso era una línea de ruido por miembro. La ficha del miembro ya
tenía filtros (T61); esto los pone donde el grupo decide qué comprar.

**Verificado**: `tsc` limpio, **294 pruebas**, `build` verde y las dos superficies a **390×844** y
**1280×800** con el banco borrado al terminar: el campo y el «+» miden 272 + 44 px en un móvil de 390
(sin desborde), y el chip «Cocina» se pulsó y dejó solo los dos deseos de esa categoría.

### T83 — Las salidas de una reserva (done)

Cinco cosas del dueño, y la primera era un fallo de los que se descubren usando la app: reservó un
regalo **junto con otra persona**, quiso quitarse un momento para mirarlo, pulsó «Liberar» y
**desaparecieron todos** — su fila y la del otro. La regla hacía exactamente eso
(`releaseWish` vaciaba `buyers`), y la única puerta era el reserver o un admin.

**1. Quitarse es quitarse uno.** El botón es ahora **«Quitar mi participación»** y quita la fila del
que lo pulsa: si quedan filas, el regalo sigue reservado para los demás y la autoría pasa a la
primera que queda (una reserva no puede nombrar a quien ya no está); si era la última, vuelve a la
lista y se limpia, que es el caso en que vaciarlo es lo correcto. Los administradores no tienen una
puerta aparte: la regla nueva se lee del espejo `buyerUids`, no del rol.

**2. «Solo yo» ↔ «con más gente», después y en las dos direcciones.** Antes, la decisión se tomaba
solo al reservar y cambiarla obligaba a salirse y volver a entrar (y de «con más gente» a «solo yo» no
había manera). Ahora hay un interruptor en la ficha que mueve `openForMoreCollaborators`, y solo lo
mueve quien hizo la reserva. Cerrarlo **no echa a nadie**: eso es «quitar mi participación», y son
dos intenciones distintas.

**3. Marcar comprado lo puede hacer cualquier miembro.** No solo los compradores: el grupo está
mirando el mismo regalo la misma tarde y quien lo paga lo marca. El documento guarda quién lo marcó
(`boughtByUid`, que además viaja al libro) pero ya no es una puerta.

**4. Al marcarlo, se pregunta el importe real.** Al darle a «Marcar comprado» la hoja abre un paso
—«¿Cuánto costó al final?», precargado con el total del deseo o con la suma de lo que cada uno puso—
y con ese número se **reparten las partes otra vez**, en proporción a lo que cada uno había previsto
(`rescaleShares`, céntimo exacto por resto mayor): si se reservaron 10 € cada uno para algo de 30 € y
el ticket fue de 24 €, cada fila pasa a 8 € y los 2 € de cada uno vuelven a su cuota. Sin esto, el
importe real no llegaba a las cuotas: `committedCentsFor` suma las filas.

**5. Deshacerlo, también cualquier miembro.** Vuelve a `reserved` con las mismas personas y los
mismos importes — duplicar la compra es un toque — y el motivo deja de ser obligatorio: el actor
queda escrito en el libro, que es donde el grupo lo lee.

**Lo que las reglas NO pueden comprobar, y por qué.** Rules v2 no sabe sumar una lista de mapas: al
cerrar la compra se puede comprobar que son **las mismas personas** (mismo número de filas y el mismo
espejo `buyerUids`), el precio contra el techo y que el importe no sea negativo, pero no que la suma
de las partes dé el total. Es el límite ya aceptado en `DATA-MODEL §5` («un comprador puede tocar la
fila de otro mientras el tamaño no cambie»), y aquí se paga a cambio de que la cuenta no viva en
ningún servidor.

**Un techo que apareció a mitad de camino, y es el hallazgo de la tarjeta.** Las cinco ramas nuevas
parecían inofensivas, y al probarlas el amigo invisible se rompió: las reglas de **miembros** dejaron
de poder evaluarse con `Unable to evaluate the expression as the maximum of 1000 expressions has been
reached`, así que volver a entrar con un código, entregar el puesto de admin o salir del grupo
dejaron de funcionar *sin que ninguna de esas ramas se hubiera tocado*. Se aprendió lo importante: el
presupuesto de expresiones es **por documento y para todas sus reglas**, y lo barato es que la rama
buena se evalúe antes que la cadena larga. Las cinco se movieron **delante** de la máquina de estados
en las dos rutas, y el contador de T84 —que iba a ser un campo más del miembro— se sacó a su propia
colección. Sin el `verify:rules` esto llegaba a producción como «la app no me deja volver al grupo».

**Verificado**: `tsc` limpio, **301 pruebas** (7 nuevas, de las que 6 son de `rescaleShares` y el
resto del libro y de las decisiones), `build` verde y **`verify:rules` 232/232 en el emulador local**
(`RULES_EMULATOR=1`) con los casos nuevos: una
fila se va y la otra queda, un `buyerUids` no puede perder a alguien que no es el que escribe, el
autor no puede dejar `reservedByUid` en nadie, el interruptor solo lo mueve el reserver, un miembro
que **no** está en el regalo puede cerrarlo con su importe real, el destinatario no puede tocarlo, y
el último comprador en salir devuelve el regalo a la lista. Medido en Chromium a **390×844** y
**1280×800** (banco borrado al terminar): un solo campo de importe en la ficha, el interruptor en
«Con más gente», el paso de compra con el total precargado y los dos botones del pie sin desbordes.

### T84 — Quién escribió la tarjeta, y cuántos deseos están ocultos (done)

Dos cosas del dueño, y las dos son de lectura.

**1. Cada tarjeta dice de quién es.** Las que escribió el dueño de la lista van en blanco; las que
añadió otra persona (una sorpresa) van en un **dorado suave** (`bg-tertiary/10`, dentro de los tokens
existentes) y llevan una insignia con el nombre del autor. Se lee del documento
(`createdByUid !== recipientUid`), no se adivina, y la insignia y el fondo son la misma condición,
así que no pueden discrepar.

**2. Cuántos deseos hay ocultos, sin enseñar ninguno.** El destinatario no puede leer ni el nombre de
lo que le están preparando — es la ceguera, y es lo que hace que la sorpresa sea una sorpresa — así
que lo que cruza la pared es **un número**: `groups/{gid}/hidden/{uid}` con `{count}`, legible por
todo el grupo y escrito con `increment` **en el mismo batch** que el alta o el borrado del regalo (o
el estado no puede mentir). La lista del destinatario pinta una tarjeta: «Deseos ocultos: 3 · son
sorpresas que alguien del grupo está preparando para ti; no puedes ver ni siquiera sus nombres».

Dos decisiones que costaron su rato: el contador **no** cabe en el documento de miembro (el bloque de
miembros ya está en el techo de expresiones, ver T83), y el borrado de un deseo es una **transacción**
y no un `increment(-1)` a ciegas: una sorpresa escrita antes de que el contador existiera no tiene
documento que bajar, y eso no puede impedir borrarla. El contador entra además en la cascada de borrado
del grupo (`deleteGroupCascade`), con los demás hijos.

**Verificado**: `tsc` limpio, **301 pruebas**, `build` verde, **`verify:rules` 232/232** con siete
casos del contador (nace en uno, sube de uno en uno, no salta de dos en dos, no baja de cero, el
destinatario lo **lee** pero no lo escribe), y las superficies miradas en Chromium a 390×844 y
1280×800 con el banco borrado al terminar: la tarjeta dorada con la insignia del autor, el contador en
dorado, y las dos en la misma pantalla sin desbordes (`scrollWidth === innerWidth`).

### T18 — Deleting a group (done)
Owner-only, in the rules tab, behind a two-step confirmation. It is a **cascade**: subcollections
are not removed with their parent, so the button walks the tree bottom-up in batches — every
wish, its `private/state`, the members, the invite code and finally the group — and tidies the
owner's own profile. Two rules had to change for it to be possible at all: deleting a
`private/state` (was `allow delete: if false`, which left orphans nobody could clean up) and
retiring an invite. What it cannot do is strip the id from *other* members' profiles, since a
`users/{uid}` document is writable only by its owner; harmless, because the app lists groups from
`memberUids` on the group. Verified live: 27/27 checks.

Covers the confirmation half of **T17** (a deliberate, two-step delete). T17's other half —
approval by every owner — is not expressible in a client-only app and would need a trusted
backend; leaving that task open for the decision rather than pretending it is done.

### T19 — The card reveal (done)
The first time a member opens the group after a draw, an overlay runs a reel of the group's
avatars and lands on their card with confetti, who they give to, and that person's list inline
with a shortcut to it. Pure CSS animations, no dependency. "Already seen" is stored per member
per **draw**: the key carries the draw timestamp, so re-drawing replays the animation for
everyone, which is exactly the intent.

### T14 — Live rules verification (done)
`npm run verify:rules` creates two accounts on the real project and asserts both directions of
every rule: 21 checks, including membership, the wish public/secret split (the recipient is
denied their own gift's state in read *and* write) and the rules-editing path an admin needs.
It found two real defects the first time it ran — see the log. It stands at **51/51** as of
2026-12-12, the join/leave/removal batches and the collection queries included.

### T15 — Firestore data durability
**Why:** a service incident does not lose data; a delete does. On Spark there is no managed backup,
and the rules currently allow a group owner to delete a group (Firestore does not cascade, so the
subcollections are orphaned instead).
**Acceptance:** a written decision, in `docs/DEPLOYMENT.md §9`, between Blaze + scheduled backups/PITR
and a recurring manual export; a tested recursive export (collections *and* subcollections) and a
restore path proven against a scratch project or the emulator; and a review of the delete surface the
rules expose, since that is the real data-loss vector.
**Output:** `docs/DEPLOYMENT.md` (decision + procedure), any script it needs, log entry.

**Export half verified 2026-12-12:** a recursive walk over the REST API with the Firebase CLI's own
refreshed token, against `firestore.googleapis.com` **ENFORCED**: 6 collection paths (root
`groups`, `invites`, `users` plus `groups/{gid}/members`, `groups/{gid}/wishes` and
`groups/{gid}/wishes/{wid}/private`), 8 documents, ~5 KB of NDJSON. **Restore still theory:**
`firestore:import` needs Blaze and the emulator needs Java 11+, while this machine has JDK 1.8, so
the "restored into a scratch project or the emulator" half of the acceptance cannot run here as
configured. Card `t_942ba715` stays blocked on that one dependency.

### T16 — Per-user rate limiting
**Why:** Firestore has no per-user quota — the free limits are per project (50k reads/day). App Check
removes anonymous abuse but a signed-in client can still hammer the project and burn the daily quota
for everyone.
**Acceptance:** writes throttled by a rules-validated counter (`rateLimits/{uid}` with `windowStart` +
`count`), where the rule requires `count == resource.data.count + 1` and
`request.time < windowStart + window`, rejecting anything over the cap; negative cases tested (over
cap, replayed window, tampered count). Reads are out of scope by design: Firestore cannot gate a read
on a client-maintained counter without a write per read, so reads stay controlled by listener scope,
`limit()` and the project quota.
**Output:** `firestore.rules`, the client path that maintains the counter, tests, log entry.

### T17 — Group deletion
**Why:** today an owner can delete a group in one click, Firestore does not cascade, and the
subcollections are left orphaned — the same path a mistake or a client bug would take. Leaving a group
is the common case and must stay easy.
**Acceptance:**
1. Deleting is never one action: an explicit confirm step states what disappears (group, members,
   wishes and their history) and requires a deliberate act — typing the group name, or a held press —
   before the request is recorded.
2. With a single owner that request is enough. With **more than one owner** it is a *request* that
   every owner must approve; until then the group is intact and a banner names who is still to
   approve. The requester may withdraw and an approval may be revoked.
3. A member — and an owner — can always **leave** the group instead, with its own confirmation.
   Leaving as the last owner is refused unless it goes through the deletion path.
4. Model decision first: today there is a single `ownerUid` plus `adminUids`, so "every owner" needs
   either multiple owners or an approver set of owner + admins. Record the choice in
   `docs/DATA-MODEL.md`.
5. Rules enforce every transition server-side: a partial approval deletes nothing and nobody can forge
   the state. Negative cases belong in `npm run verify:rules`.
6. Decide the cascade: the approved flow deletes the subcollections deliberately, or marks the group
   `deletedAt` for a later sweep. Orphans are not an acceptable end state.
**Output:** `firestore.rules`, `docs/DATA-MODEL.md`, the group admin UI, verification-script cases.

**Punto 3 entregado por T22:** un miembro (y un admin) ya puede salir del grupo con su propia
confirmación, y salir siendo el último dueño está rechazado por las reglas.

**El "echar" a otra persona lo entregó T29** (`t_947be636`): un admin puede expulsar a un miembro,
con la regla fijando la forma del batch (sale exactamente un uid, el que escribe y el dueño se
quedan) y la pertenencia exigiendo las dos mitades, así que un batch a medias no concede nada.
Lo único que sigue abierto aquí es la **aprobación por parte de todos los dueños**, que con un
solo `ownerUid` y sin backend propio no es expresable.

### T21 — The invite link (done)

`#/join/CODE` is the shareable form of the invite code. The code itself is unchanged: the link
is a hash route so GitHub Pages and Firebase Hosting serve it with no rewrite, it survives a
reload, and it never reaches a server log. The old `?invite=CODE` share form is still read at
boot and canonicalised to the hash (`src/main.tsx`).

The flow, in the order a visitor meets it:

1. **Signed out**, the link renders an invitation card — app logo, "Te han invitado a un grupo",
   the code, and the Google button (`src/views/JoinInvite.tsx`). It is the one screen that
   renders before a session exists, so it sits ahead of the auth gate in `App.tsx`.
2. The code is remembered in **`sessionStorage`** the moment the link opens — not when the
   person signs in, because that is the only moment the app still has it. The OAuth popup, the
   Safari redirect fallback and a reload all come back to the invitation, and signing in from
   the dashboard instead of the link still lands on it (`App.tsx` reads the pending code on the
   home route). `sessionStorage` and not `localStorage`: an invitation opened a week ago must
   not ambush a later session.
3. **Signed in**, the card names the group and asks to confirm. Naming it needs the invite
   document, which is readable by signed-in users only — deliberately: making `invites` public
   would let anyone enumerate codes and walk into groups. That is also why the signed-out card
   shows the code but not the group name.
4. Confirm joins (the existing no-reads batch) and **redirects to the group**; "Ahora no"
   clears the invitation and goes home.
5. Already a member → straight to the group, no card. Invalid or revoked code → "Esta
   invitación no es válida", nothing written.

The card reads the name from the invite document, not from the group — a signed-in stranger
cannot read the group. That copy has to follow a rename, so `updateGroupName` now writes the
group **and** its invite in one batch (the `allow update` that permits `groupName` is separate
from the one that permits `uses`, so a member still cannot touch it).

Sharing: `ShareInvite` sits in the group header (any member, compact) and in the settings tab
(with the link in a field). It uses the native share sheet where there is one and the clipboard
everywhere else, with the old `execCommand` path behind it.

**Verified:** `npm run verify:rules` 31/31 — four new assertions cover exactly what the link
leans on: an anonymous client cannot resolve a code, any signed-in stranger can, a non-member
is denied their own membership document (`isMemberOf` reads that denial as "not a member"), and
a member can read it again. Plus 39 unit tests (`parseRoute`, code normalisation, link shape)
and `tsc` + build green. Walked live in a browser against the real project with throwaway
accounts (sign out → link → card → sign in from the dashboard → confirm → group; re-open the
link as a member → group; bad code → invalid card): the join wrote `memberCount` 2, the invite
`uses` 1 and the profile's `groupIds`, and every throwaway document and account was deleted
afterwards. `docs/PRODUCT-SPEC.md` F1 now describes the link.

### T22 — Salir de un grupo (done)

Joining was one batch; leaving is its mirror, and it was impossible until now: a member could
not be removed from `memberUids` by anybody (the group-update rule listed the fields an
admin may touch, and `memberUids` was not one of them). The only way out was the owner
deleting the whole group.

**One batch** — `leaveGroup` (`src/data/groupAdmin.ts`) deletes the caller's membership
document, removes exactly their uid from `memberUids`, decrements `memberCount` and clears the
group id from their own profile (only its owner can touch a profile document, so that half can
live nowhere else).

**The rules pin it from both sides** (`firestore.rules`):

- `resource.data.memberUids.hasAll(resource.data.memberUids.removeAll([uid()]))` — everyone else
  must survive the write, so nobody can take a second person out with them;
- `!existsAfter(memberRef(gid, uid()))` — the counters cannot be shrunk while the membership
  document stays behind, which would leave `memberUids` and membership disagreeing;
- `resource.data.ownerUid != uid()` — **the owner cannot leave**. There is one `ownerUid` and no
  succession, so an ownerless group is not a state this model has; the owner's path is deleting
  the group, and the members tab says so instead of offering a button that would fail.

**UI:** members tab, behind a confirmation that names the group. The confirm button is
"Salir del grupo", not "Salir" — the header's sign-out button already owns that word, and two
identical labels in one screen is a bug waiting to happen (the first browser run proved it:
the flow "left" the group by signing out of the app).

**Verified:** `npm run verify:rules` **38/38** — five new cases (a member cannot shrink the
counters without deleting their membership; cannot take someone else out; the owner cannot
leave; a member *can* leave with the whole batch; the group is unreadable to them afterwards;
and the leaver can come back with the invite code). Then the whole thing was walked in a browser
against the real project with throwaway accounts: the guest joined through the invite link,
pressed "Salir del grupo" and landed on an empty dashboard; Firestore read back `memberCount` 1,
`memberUids` = the host alone, only the host's membership document, and the leaver's profile with
`groupIds` empty. The owner's own view shows the explanation and no button. All test documents
and accounts were deleted afterwards.

**Still open in T17:** approval by every owner before a deletion. The other half that used to be
listed here — an admin removing *someone else* — was built as **T29**: the group-update rule now
has a branch that shrinks `memberUids` by exactly one and keeps the caller and the owner, and
membership became the intersection of the membership document and `memberUids`, so the old
"owner can delete a membership but not the counter" inconsistency can no longer grant anything.

### T29 — Expulsar a un miembro (done · card `t_947be636`)

Faltaba la otra mitad de T22: cada cual podía salir, pero nadie podía sacar a otro. Ahora un
**admin** (y el creador, que cuenta como admin) tiene "Quitar del grupo" en cada fila que puede
tocar — nunca la del creador, nunca la suya — detrás de una confirmación que nombra a la persona.

El batch es el espejo de la salida: se va la ficha del expulsado, sale **exactamente su uid** de
`memberUids`, baja uno el contador y se limpia su entrada en `adminUids` si la tenía. Las reglas
no pueden nombrar a la víctima, así que fijan la **forma**: sale uno exacto, el que escribe y el
creador se quedan, el contador baja justo uno, y `adminUids` solo puede perder nombres (una
expulsión no es una forma de ascenderse uno mismo). Y la pertenencia pasa a ser la **intersección
de las dos mitades** (`exists(ficha)` **y** `uid() in memberUids`), así que un batch a medias no
concede nada — que es lo que hace segura una regla que solo mira la forma.

**El terminal del expulsado**, como en WhatsApp: lo que su sesión ya tenía se queda en pantalla,
no llega nada nuevo (sus listeners están muertos: Firestore responde `permission-denied` y la
vista lo lee como expulsión, no como error) y se le ofrece la única escritura que sigue siendo
suya — quitar el grupo de su propio perfil, que es el último sitio de su cuenta donde aparece.

**Verificado:** `npm run verify:rules` **51/51** con los casos en las dos direcciones (el dueño y
un admin pueden expulsar; un miembro normal no; al creador no se le puede expulsar; una expulsión
no puede mover el contador por más de uno ni ascender a quien la ejecuta), 39 tests unitarios,
`tsc` y build verdes. Y el recorrido en navegador con tres cuentas desechables: el admin expulsa
desde la pestaña de miembros, la pantalla del expulsado pasa al aviso, y "Quitar de mi lista" deja
su perfil limpio y aterriza en un dashboard vacío. Las reglas están desplegadas.

**Lo que deliberadamente no lleva:** aprobación de otros dueños antes de expulsar (T17) y poder
expulsar al creador. Un admin que lo haga a mano (SDK) podría dejar la ficha dentro y bajar el
contador: la ficha huérfana no da acceso a nada, porque la pertenencia exige las dos mitades.

### T31 — Las actualizaciones de la PWA (declarada, `t_c0efe575`)

**Síntomas del dueño, con dos cuentas y sobre lo desplegado:** tras un despliegue el otro
dispositivo siguió con el bundle viejo hasta recargar (una vez «parecía que no había vaciado la
caché» y hubo que repetirlo), y abrir la app con la página ya cargada antes deja a veces una
pantalla **en blanco** que se arregla recargando.

**Lo medido hoy, para que la tarjeta no empiece de cero:** `dist/sw.js` lleva `skipWaiting`,
`clientsClaim`, `cleanupOutdatedCaches` y `createHandlerBoundToURL("index.html")`, se registra
desde `registerSW.js` con scope `./` (`vite.config.ts`: `registerType: 'autoUpdate'`,
`injectRegister: 'auto'`); **ningún fichero de `src/` escucha** `updatefound`, `waiting` ni
`controllerchange`, y no hay ningún aviso de versión nueva — el worker se cambia y reclama la
pestaña en silencio. Y el reparto no es simétrico: `firebase.json` sirve `/`, `/index.html`,
`/sw.js`, `/registerSW.js` y el manifest con `no-cache, must-revalidate`, pero **GitHub Pages no
permite cabeceras** y sirve `index.html` con `max-age=600`, así que una recarga recién desplegada
puede recibir el índice viejo.

**La hipótesis a confirmar o descartar:** una pestaña que aún corre el build anterior pide un chunk
con hash que el worker nuevo ya no precachea (limpió la caché obsoleta y reclamó la página), y la
navegación termina en nada — la pantalla en blanco. La aceptación completa está en la tarjeta.

**Qué NO es:** no es un problema de sesión ni de Auth (el login está verificado en vivo), y no se
toca `NetworkOnly` de Firestore/Auth ni el shell offline.

**Seguimiento: el botón de recargar del aviso no hacía nada — T50.**

### T50 — El botón "Recargar" del aviso de versión (review)

**Síntoma del dueño, sobre lo desplegado:** el aviso de versión nueva aparece y "Ahora no" funciona
(el mensaje se va), pero **"Recargar" no hace nada**: ni recarga ni cierra el aviso. Recargando la
página a mano dos o tres veces, entonces sí.

**Causa.** `UpdatePrompt` llamaba a `updateServiceWorker(true)` de `vite-plugin-pwa`, que recarga
**solo** desde un oyente de `controllerchange`. Si ese evento se pierde —el worker se activó solo
entre la pulsación y el oyente, la pestaña nunca estuvo controlada, o la instalación no llegó a
`waiting`— el clic se queda sin nada que hacer: ni recarga ni error. Y con `registerType: 'prompt'`
la navegación la sigue sirviendo el worker **viejo** (`createHandlerBoundToURL('index.html')`), así
que cada recarga a mano puede devolver el índice antiguo; de ahí que hagan falta dos o tres.

**Arreglo (`src/lib/pwa.ts`, `UpdatePrompt.tsx`).** `applyUpdate()` decide en tres pasos, y está
separado de la UI para poder probarlo:

| Pulsación | Qué hace |
|---|---|
| hay worker esperando | `SKIP_WAITING`, espera el relevo **con tope de 1,5 s** y recarga pase lo que pase |
| no hay worker esperando | recarga sin tocar nada (es el caso que el código viejo se saltaba) |
| segunda pulsación en la misma pestaña | `unregister()` + borrar todas las cachés + recarga — exactamente lo que el dueño hacía a mano |

El contador vive en `sessionStorage` (sobrevive a la recarga, no a la pestaña), el botón se deshabilita
mientras trabaja con el texto `pwa.update.working`, y vuelve a estar disponible a los 3 s si la
navegación no ocurre. Nada de esto toca `registerType` ni el precacheado.

**Verificado aquí, con un banco de pruebas local** (dos builds consecutivos servidos en
`localhost`, que es origen seguro para un service worker): se reprodujo el aviso con worker en
espera, se pulsó con un clic real y se comprobó que la página **recarga y aterriza en el bundle
nuevo**, en los dos caminos probados (relevo normal y escalada con el contador a 1). `tsc` limpio,
**101 tests** (6 nuevos en `src/lib/pwa.test.ts`, que fijan el orden de llamadas y que la recarga
ocurre aunque el relevo no llegue) y build verde.

**Lo que no se puede verificar desde aquí:** el dispositivo del dueño (PWA instalada, móvil). El
banco de pruebas es local y no se commitea.

**Aviso de huevo y gallina:** el arreglo viaja **en el bundle**, así que la primera actualización
después de este commit hay que seguir haciéndola a mano (las dos o tres recargas de siempre). A
partir de ahí el botón funciona.

### T36 — El relevo del puesto de admin (done)

Un admin ya podía salir (T22), pero se llevaba dos cosas raras: su uid **se quedaba en
`adminUids`** — y como la interfaz pinta el rol leyendo esa lista, si volvía aparecía como ADMIN
aunque su ficha dijera `member` y las reglas no le dieran ningún poder — y el grupo se quedaba
sin ningún admin *nombrado* (solo el creador, que manda por ser `ownerUid`).

Ahora, al salir un admin: su entrada se va con él, y si era **el último admin nombrado** el
puesto pasa en el mismo batch al **miembro más antiguo que no sea el creador** (el creador no
hereda nada porque ya manda), con su ficha puesta en `admin`. La decisión vive en
`src/lib/succession.ts` (puro y con tests), y la confirmación de salida lo dice en voz alta:
"«Nombre» pasa a ser admin al salirte."

**Las reglas solo lo permiten en ese momento**, que es el detalle fino: la rama de la ficha dice
que el que escribe **está saliendo** (`!existsAfter(su ficha)`), que **era admin** y que el
destinatario no es ni él mismo ni el creador, y solo puede poner `admin` (nunca degradar a
nadie). En la rama del grupo, `adminUids` puede perder al que se va y ganar como mucho un
sustituto que esté dentro de `memberUids`. Resultado: un admin que se queda no puede repartir
puestos (no es el dueño), un miembro normal que se va tampoco —no pierde nada, así que no puede
ganar nada— y nadie puede nombrar al creador ni a alguien de fuera.

**Verificado:** `npm run verify:rules` **59/59** (seis casos nuevos); 44 tests unitarios (5 de
`succession.ts`), `tsc` y build verdes. Y el recorrido en navegador: el admin pulsa "Salir del
grupo", la confirmación le dice que `member E2E` pasa a ser admin, sale y aterriza en un dashboard
vacío; Firestore queda con `adminUids` = el sucesor, dos fichas y la del sucesor en `admin`; y al
entrar el creador, el sucesor aparece como **ADMIN** con sus botones de admin. Reglas desplegadas.

**Lo que sigue sin existir:** el creador no puede salir. Ceder el *grupo* es una transferencia de
propiedad, que este modelo (un solo `ownerUid`, sin sucesión) no tiene; si algún día se quiere,
es esa la decisión que hay que tomar.

### T37 — Salir siendo el creador (done · `t_52d29660`)

El creador no podía salir, y no era una decisión de producto: con un solo `ownerUid`, fuera del grupo
el puesto se quedaba sin casa (y el grupo sin nadie que lo cerrara, `firestore.rules` H4/H5/H8). Ahora
sale como cualquiera, y el puesto no se va con él.

- **`governs`**: manda el creador mientras está dentro y, si no está, los admins. Es lo que sustituye a
  `isOwner` en las tres puertas que eran solo suyas (borrar el grupo, mover roles, retirar la
  invitación). Sin eso, un grupo sin creador quedaba zombi. `isOwner` pasa a exigir pertenencia: un
  ex-creador no lee el grupo, ni lo gobierna, ni lo borra.
- **El relevo**: si no queda ningún admin, sale con un sucesor nombrado en el mismo batch (el miembro
  más antiguo, o el que elija: elegir es opcional). La regla de salida permite al creador sentar a
  **uno** en su lugar — los demás solo pueden perder puestos al irse, así que un miembro normal nunca
  reparte sillones.
- **Salir no borra nada**: la ficha de miembro se marca (`leftAt`) en vez de borrarse, y el acceso lo
  decide `memberUids` (la intersección de siempre). Es lo que permitirá al Registro (T38) nombrar a
  quien se fue sin duplicar el nombre. Vale también para la expulsión (`removedAt`), y volver a entrar
  limpia la marca con el código vivo.
- **Lo único que se va con él es su lista de deseos**, menos lo que ya tenga dinero encima: un deseo
  `bought` se queda (un hecho no lo edita una salida), y sus reservas **no pagadas** se liberan para
  que la cuota de los demás deje de contar a quien no está. El sorteo que lo nombraba queda invalidado.
- `isMemberUid` exige pertenencia **actual**: no se puede escribir un deseo para quien se fue.

**Verificado:** `npm run verify:rules` **66/66** (siete puertas nuevas: el creador sale; no puede salir
dejando el grupo sin nadie al mando; el grupo es ilegible y no borrable para él; quien hereda gobierna y
cierra el grupo; la ficha sobrevive marcada; no se puede marcar sin salir; el que se fue vuelve con el
código), reglas **desplegadas** y build verde. `npm test` 52/52, `tsc` limpio. Las dos decisiones del
dueño del 2026-12-12 quedan escritas en `docs/GROUP-HISTORY.md §2.1, §3.3 y §4`.

### T48 — Editar y borrar un deseo desde la tarjeta (done)

**El hueco:** la matriz de roles de `PRODUCT-SPEC §3` prometía "crear/editar sus propios deseos",
la regla desplegada ya dejaba escribir la cara pública a tres personas (destinatario, autor y
admin — T49 lo dejó en dos) y `src/data/wishes.ts` tenía `updateWishDetails` y `deleteWish`
**sin un solo llamante**: no había forma de llegar a ninguna de las dos desde la interfaz. Un
dedazo en el enlace solo se arreglaba borrando el deseo entero, y para eso tampoco había botón.

**Lo construido:** un lápiz en la tarjeta (`wishes.editLabel`) que abre **la misma hoja** de crear
—`AddWishSheet` pasa a `WishSheet`, con `wish` para editar— ya rellenada. Sin formulario nuevo,
sin campos de segunda: el lector de enlaces, las búsquedas de tienda y la validación son los
mismos. La hoja se monta por deseo (`key` en `WishesTab`) y arranca su estado desde las props, así
que un snapshot nuevo del mismo deseo no borra lo que se está escribiendo.

**Las dos cosas que el servidor decide, y por eso no son campos:**

- **El destinatario se muestra, no se elige.** `recipientUid` no está en la whitelist de la regla;
  mover un deseo a otra lista es crear otro.
- **El precio no se edita.** `priceCents` vive en `private/state`, de él salen todas las cuotas y
  B4 lo dejó fijo al crear (`DATA-MODEL §4.2`). La hoja lo enseña en solo lectura y, en la lista
  propio, ni eso: el destinatario es ciego a su parte privada, así que el campo empieza vacío y se
  dice con `wishForm.priceUnknown` en vez de dejar un hueco que parezca un fallo. **(Cambiado por
  T53: el precio ya se edita; aquel «no se puede» era una decisión mía, y el dueño la corrigió.)**

**Borrar** lo pueden el destinatario de la lista o un admin —nunca el autor de una sorpresa, que
vive en la lista de otra persona—; la confirmación nombra el deseo y avisa cuando ya hay alguien
dentro, porque la reserva se va con él. `deleteWish` ya hacía el batch de las dos caras.

**Permisos en código, no en JSX:** `canEditWish` / `canDeleteWish` (`src/lib/wishes.ts`) son la
copia cliente de la regla, con la misma forma que `canReserve`/`canRelease`, y cinco casos nuevos
en `src/lib/wishes.test.ts` fijan las dos direcciones — incluido el que importa: la tarjeta del
destinatario llega **ciega** (`state === null`) y aun así se edita, porque la ceguera esconde la
compra y no el renglón que esa persona escribió. El estado no se mira a propósito: un deseo
reservado se puede corregir; lo que no se mueve es el precio.

De paso, dos callejones sin salida de la tarjeta: el botón de un deseo `bought` decía `common.edit`
y abría la hoja de reserva, que en ese estado no ofrece nada — ahora no hay botón de ciclo de vida
en `bought`, solo el lápiz; y la tarjeta del destinatario ya no es un objeto inerte.

**Verificado:** `tsc --noEmit` limpio, `npm test` **95/95** (15 ficheros; 5 casos nuevos),
`npm run build` verde con las cadenas nuevas y `bg-danger` en el CSS construido, y el marcado de la
hoja volcado con `react-dom/server` en cinco configuraciones (lista propia, ciega, sorpresa
reservada, ajeno sin permiso, crear) para comprobar que el lápiz, el precio de solo lectura y el
botón de borrar aparecen exactamente donde la regla los deja.

**Lo que no lleva:** editar el precio (decisión B4, arriba). Borrar una sorpresa propia, que
tampoco traía, sí se puede desde T12 — y tenía que poder: el dueño de la lista no la ve, así que
sin eso nadie salvo un admin podía deshacer una sorpresa añadida por error.

**Sin caso nuevo en `verify:rules`:** el script ya cubre las dos direcciones de esta regla que
importan (el destinatario **sí** reescribe su deseo, un miembro ajeno **no**), pero la rama del
autor de una sorpresa no tiene caso propio. No se añadió desde aquí a propósito: este contenedor
no tiene `.env` ni credenciales, el script no puede correr, y un caso escrito sin ejecutar es un
rojo a ciegas en la máquina del dueño. Queda como una línea para el próximo pase de reglas.

### T49 — Solo el dueño de la lista edita (review: regla escrita, despliegue pendiente)

**La decisión del dueño (2026-12-13):** cada persona tiene una lista y es suya. Se crea y se edita
en ella; **un admin no reescribe el deseo de nadie**. Lo único que un admin conserva es *borrar*
—que además es lo que sostiene el borrado del grupo entero (T18): la cascada quita todos los
deseos y sus `private/state` como creador del grupo, que no es el destinatario de casi ninguno— y
editar las reglas del grupo.

**Lo cambiado:** `firestore.rules` (`wishes/{wishId}` → `allow update`) pierde la rama
`|| isAdmin(gid)`; queda destinatario o autor. `canEditWish` pierde el rol **del todo** (no es que
lo ignore: ya no lo recibe), así que no hay una rama que se pueda equivocar ni una tarjeta que
pinte el lápiz "porque admin". `canDeleteWish` sigue con el admin, y ahora el comentario de la
regla dice por qué.

**Verificado:** `tsc --noEmit` limpio, `npm test` **95/95**, con el caso «keeps everybody else out,
admins included» en las dos formas (sorpresa de otro y deseo propio ajeno). Build verde.

**Pendiente, y no es opcional:** las reglas **no están desplegadas** desde aquí (este contenedor no
tiene `.env`, ni firebase CLI, ni Java) y `npm run verify:rules` tampoco se ha corrido. Hasta que
se liberen, el servidor sigue aceptando la escritura de un admin: la interfaz ya no se la ofrece,
que es lo que se ve, pero la regla es la que manda. Orden: `firebase deploy --only
firestore:rules` → `npm run verify:rules`. **Ojo:** la suite no tiene caso propio para «un admin
NO reescribe un deseo ajeno», y ese es justo el que conviene escribir al desplegar.

**Lo que esta tarjeta NO hace, y el dueño pidió en la misma frase:**

| Petición | Estado real | Dónde vive |
|---|---|---|
| El dueño de la lista no ve las **sorpresas** que le han metido | **No se cumple.** Hoy la cara pública del deseo la lee todo el grupo, y el destinatario solo queda ciego a `private/state` (estado, precio, compradores). Título y enlace de una sorpresa **sí** se le muestran. | T12 (ruta `recipientWishes/{rid}/surprises`) y T25 |
| En modo sorteo la sorpresa la ve **solo quien tiene que regalar**; en «todos a todos», todo el grupo | **No se cumple todavía**, pero ya está decidido: `MODES §11.3` (2026-12-13) escribe la regla por modo. El orden es **T33 → T12** (la regla del ciclo se apoya en el reparto). | T12, T33 |
| El **precio de una sorpresa** no se le enseña al resto | **No se cumple**: `priceCents` está en `private/state`, que lee cualquier miembro que no sea el destinatario. | B3/T26 (`wishes/{id}/buyers/{uid}` + `state` sin importes) |
| En «todos a todos» no hay pestaña de sorteo | **Ya está hecho** (T47): `visibleTabs` la quita y un enlace viejo cae en deseos. | `src/app/groupTabs.ts:12` |

Las tres primeras no son un campo ni un botón: piden mover documentos y cambiar reglas de lectura,
que es exactamente lo que T25/T26 tienen escritos y bloqueados. No se hicieron aquí porque **no se
puede verificar una regla de lectura sin emulador ni credenciales**, y una regla de ceguera sin
probar es peor que la ausencia.

### T51 — El deseo entero, en una hoja (review)

**El hueco, del dueño:** «no permite hacer clic en un deseo para ver las notas o toda la información
de ese deseo, tipo el enlace que ha puesto». Y era literal: la tarjeta corta las notas a dos líneas
(`line-clamp-2`), no tiene sitio para la categoría y el enlace desaparecía dentro del `<button>`…
salvo que el dueño de la lista no podía abrir **nada**, porque su tarjeta no tenía ni un botón.

**Una hoja, no dos.** La tentación era un visor de solo lectura y dejar las acciones donde estaban.
Se descartó: dos puertas a la misma cosa, y la de actuar se llamaba «Lo compro yo» antes de que
nadie hubiera leído qué era. `ReserveSheet` pasa a **`WishDetailSheet`** y hace las dos cosas —
enseña el artículo entero y conserva el ciclo de vida (reservar, unirse, pagar tu parte, marcar
comprado, liberar).

**Lo que cambió:**

- `WishCard`: **la tarjeta entera es un botón** (`wishes.openLabel`) que abre la hoja. Se va el botón
  de ciclo de vida (era una segunda puerta) y se va el `<a>` del enlace (un enlace dentro de un
  `<button>` no es HTML válido); el enlace vive en la hoja. El lápiz queda en una fila bajo la
  tarjeta, fuera del botón.
- `WishDetailSheet`: miniatura de 80, título completo sin recortar, categoría en píldora, **notas
  completas** (`whitespace-pre-line`: los saltos de línea que escribió la persona se respetan) y el
  enlace de la tienda con `target="_blank"`; `common.edit` en el pie para quien puede reescribirlo
  (cierra el detalle y abre el formulario).
- **Un fallo que esto destapó:** con la hoja abierta por el destinatario, el bloque de dinero (mi
  parte, presupuesto, reparto) aparecía vacío delante de la persona a la que se le regala. Antes no
  se veía porque no había forma de abrirla. Ahora va con `!blind`, no con `state`.
- i18n: entran `wishDetail.title` y `wishes.openLabel`; **`reserve.title` muere** (era el título de
  la hoja antigua y ya no lo usa nadie).

**Verificado:** volcado del marcado con `react-dom/server` en cuatro configuraciones — detalle con
comprador, detalle del destinatario (con notas y enlace, sin precio, sin estado y sin caja de
dinero), tarjeta con comprador y tarjeta del destinatario con su lápiz —, `tsc --noEmit` limpio,
**101 tests** y build verde. **Falta el paseo con datos reales**: este contenedor no tiene sesión ni
Firestore, así que el clic no se ha caminado contra el proyecto.

### T52 — Azar y deslizar entre deseos (blocked, faltan decisiones)

Idea del dueño, en la misma frase: «un botón de aleatorio que haga una animación… hala, tú compras
esto», «que solo coja los que no están escogidos», «que a los escogidos los siga viendo, pero me
diga quién lo ha seleccionado si las reglas del grupo lo permiten», y «vas de izquierda a derecha
para seleccionar un deseo».

Lo que **no** hace falta decidir porque ya está: `available` / `reserved` / `bought` existen, y
quién tiene cada regalo ya se enseña según `visibilityMode` (en `hidden`, alias `#1`, `#2`… — la
identidad no la esconde la interfaz, la esconde la regla; si el grupo está en `hidden`, «quién lo ha
seleccionado» no se puede decir sin romper lo que ese modo promete).

Lo que sí:

1. **¿Quién puede echar el dado?** ¿Cualquiera sobre los deseos que puede reservar, o en modo sorteo
   solo sobre la lista de su asignado? Lo segundo necesita T33.
2. **¿El azar reserva, o solo propone?** Propuesta por defecto: proponer y abrir la hoja con el botón
   de reservar, sin escribir nada. Reservar solo es un clic más y no puede dejar un regalo cogido
   por accidente.
3. **¿La animación es el carrusel del reveal?** `gifts-reel` ya existe (`src/styles/app.css`); la
   alternativa es una fila de miniaturas que se detiene en la elegida, sin dependencia nueva.

Nada construido: primero las tres respuestas, luego una función pura (`pickRandomReservable`) con
sus casos — ninguno libre, uno solo, el propio excluido — y la hoja pasando de uno a otro con
botones anterior/siguiente.

### T53 — El precio se edita cuando quieras (review)

**La corrección del dueño:** «el precio siempre se puede editar; sale un mensaje de que no se puede
solo al crear, eso no funciona así». Tenía razón y el mensaje era mío: leí el «inmutable después de
crear (B4)» de `DATA-MODEL §4.2` como una decisión cerrada cuando era el modelo *objetivo* de la
reescritura que aún no existe, y la regla desplegada ya dejaba a un admin cambiar el precio.

**Construido:** el campo de precio de la hoja de edición es un campo, no una línea de solo lectura.
Se escribe en **su propio documento y su propia rama de regla** (`priceCents` + `updatedAt`, y nada
más), y lo puede cambiar **quien puede editar el deseo** — su dueño o su autor, no un admin (T49).
La rama de admin se queda: sigue sirviendo para corregir un precio en un regalo que ya tiene gente
dentro.

**La sutileza, en `priceEdit` (`src/lib/money.ts`) con tests:** un campo **vacío** significa dos
cosas distintas según quién mira. Si el valor llegó relleno, vaciarlo es «sin precio». En la lista
propia el destinatario **no lee** su parte privada, así que el campo empieza vacío y vacío tiene que
significar «no lo toques» — si no, cambiar el título borraría un precio que nadie puede ver. Es la
misma regla que protege la ceguera, aplicada al formulario.

**Verificado:** `tsc` limpio, **108 tests** (3 nuevos de `priceEdit`), build verde. **La regla no está
desplegada** (sin `.env` ni Java aquí), así que hasta que se libere el servidor rechaza el cambio de
precio de un autor normal: la hoja ya lo ofrece.

### T54 — Colaborar por defecto (blocked: falta una decisión)

**Lo que pide el dueño:** «cuando alguien reserva un deseo de otra persona puede ser en modo
colaborativo siempre; si no lo reserva para cogerlo, otra persona puede decidir entrar para que salga
más barato».

Hoy la reserva nace **cerrada**: `openForMoreCollaborators` es `false` salvo que quien reserva marque
«dejar una plaza libre», y `canJoin` exige ese campo. Lo que falta decidir es una sola cosa, y cambia
el diseño:

1. **¿Quien reserva puede cerrar el regalo a los demás?** Si sí, «siempre» es «abierto por defecto y
   se puede cerrar» (dos líneas: el valor por defecto y la copia). Si no, el selector «Yo solo / Con
   más gente» pierde la mitad de su sentido y hay que rehacer la hoja.
2. **¿Cuenta contra `allowCollaborations` del grupo?** Lo razonable es que sí: un grupo que apagó las
   colaboraciones no las enciende porque alguien reserve.

### T55 — La vista de deudas (blocked: diseño, y necesita T26)

**Lo que pide el dueño:** «lo que aporta cada uno puede ser más tarde, porque alguien lo compra y pone
el importe, entonces a las otras personas que estuvieran en colaboración les marcaría las deudas que
tienen para cada regalo, en otra vista o pestaña».

Hay una parte que **ya existe** y conviene no duplicar: cada comprador tiene su importe
(`amountCents`) y su bandera `paid`, y la hoja del regalo ya los enseña y los deja tocar. Lo que falta
es la vista **por persona**: «en este regalo pones 12,50 y no has pagado; en este otro, 8 y sí».

Diseño mínimo, cuando toque:

- Una pestaña o sección `#/g/:id/deudas` que, para el que mira, liste sus filas: regalo, su parte, si
  está pagada, y a quién le corresponde el dinero (el que reservó). Los regalos `bought` son los que
  importan; los `available`/`reserved` son una previsión y deben verse distintos.
- **No** se puede calcular «cuánto debe cada uno» sin las filas por comprador, y hoy `buyers` vive
  dentro de `private/state`, que cualquier miembro no destinatario lee entero: sumar de ahí ya se
  puede, pero enseñar los importes de otro es justo lo que `visibilityMode: hidden` promete no hacer.
  Por eso depende de **T26** (`wishes/{id}/buyers/{uid}`, cada uno lee su fila y el admin las todas).
- Decisiones que necesitará: si la deuda se marca a mano («ya te lo he dado») o solo se lee de
  `paid`; y si el que reservó puede ver lo que debe cada colaborador (hoy lo ve, y es lo que hace
  falta para cobrar).

### T20 — Technical mode
**Why:** the developer needs to see every group and its state to debug, without that panel being
reachable by accident and without exposing gift details to whoever is looking over their shoulder.
**Acceptance:**
1. **Who is a technician is data, not code.** A Firestore registry decides it — `technicians/{uid}`, or
   a `role: 'technician'` field on `users/{uid}` — so the answer comes from the database in the same
   session. The client reads its own record and only then renders the technical-mode entry point; no
   other account sees the button, and the route shows nothing to a non-technician even when typed by
   URL.
2. **The registry must not be client-writable.** The rules deny every client write to it, on create as
   well as on update: a self-service promotion path — even one hidden behind a UI gate — turns a
   debugging panel into a public one. Registering a technician is done from the console, the CLI or a
   privileged script.
3. Across-group reads are granted by the rules to whatever uid the registry lists
   (`exists(/databases/$(database)/documents/technicians/$(uid()))`), never to a uid hardcoded in the
   rules. Mind the cost: `get`/`exists` are limited per rule evaluation, so the check lives in one
   helper used once per match block rather than repeated per branch.
4. **Blurred by default**: gift name, image, price/amounts and payment state render blurred until the
   technician unblurs, globally from a control at the top right or per item. Non-sensitive context
   (author, dates, group name, member count, status transitions) may stay readable; state is per
   session, with a visible indication that technical mode is on.
5. The panel reports rule-denied documents as "denied", never as "missing" — that distinction is what
   makes it useful for debugging rules.
6. The member-facing recipient-blindness invariants must not be weakened to make it work, and
   `npm run verify:rules` must stay green, including a case proving a non-technician gets nothing.
7. The blur is a shoulder-surfing measure, **not** a security boundary: whatever the browser receives
   is readable in DevTools, so no access decision may rest on it. Access control lives in the rules.
8. **Decision taken** (owner, 2026-12-11): the panel ships in the same published bundle. The code
   being readable is accepted, because the entry point is invisible and the rules deny everyone the
   registry does not list — so no separate build is needed unless that changes.
**Output:** `docs/DATA-MODEL.md`, `firestore.rules`, the technical-mode route, panel UI.

### T93 — Modo local con emuladores (backlog · analizado, sin construir)

Aclaración del dueño (2026-12-19): antes que un panel dentro de la app publicada, ¿no se puede
**levantar todo en local** (Firebase simulado con sus emuladores o Docker) y probar ahí todas las
funcionalidades, sin estar en remoto y **sin que cuenten las estadísticas**? Sí: es la opción B del
análisis, y pasa a ser la **recomendada para el día a día**.

Los emuladores de Firebase (Auth + Firestore) ejecutan las **mismas reglas** (`firestore.rules`) en
la máquina del dueño: cero lecturas y escrituras contra `giftscraft-c7c9e`, cero cuentas en
Authentication, cero contaminación de la medición de T88/T89. El repo ya tiene los puertos en
`firebase.json` (Auth 9099, Firestore 8080, UI 4000) y `scripts/verify-rules.mjs` ya corre contra
ellos con `RULES_EMULATOR=1`. Lo que falta es que la app apunte al emulador:

- `VITE_USE_EMULATORS=1` en `.env.local` (ignorado por git) + `connectAuthEmulator` /
  `connectFirestoreEmulator` en `src/firebase.ts`, solo en DEV, y sin App Check.
- El emulador de Auth **no soporta el popup de Google**: formulario Email/Password solo en modo
  local y, si se quiere, lista de «entrar como» con los usuarios sembrados.
- Un seed (`scripts/demo-seed.mjs`) que crea usuarios y varios grupos con deseos, reservas y sorteos;
  opcional `--import/--export-on-exit` para conservar los datos entre sesiones. La UI del emulador
  en `http://localhost:4000` hace de panel de administración.
- Necesita Java 11+ (JDK 21 en ULTRON; en este contenedor ya está en `/opt/data/tools`). Docker no
  es necesario.
- Lo que **no** prueba: App Check, Google real, el service worker/aviso de versión ni la latencia
  de los hosts; eso sigue siendo el paseo en el móvil.

Detalles en `docs/DEMO-MODE.md §3.1`. T92 queda como opcional (probar la app publicada con Google y
App Check reales).

### T92 — Modo demo del desarrollador (backlog · analizado, sin construir)

Petición del dueño (2026-12-19): un **modo demo** en su cuenta de desarrollador, con un panel
**dentro de la app** para crear usuarios de prueba, asignarlos a grupos, **cambiarse a ellos** para
ver que todo se ve y funciona como debe, y crear varios grupos. De momento **no se construye** —
es fase de medición (`T88`/`T89`) —, pero el análisis queda escrito para decidir cómo hacerlo.

Lo que manda el proyecto: la identidad son las reglas de Firestore sobre `request.auth.uid`, así
que **cambiar de usuario es cambiar de sesión de Auth de verdad**; el proveedor Email/Password ya
está activo (lo usa `verify:rules`); App Check está *enforced* en Firestore pero no en Auth; y
`technicians/{uid}` (T20) está declarado pero todavía no existe en las reglas. La opción
recomendada es **cuentas reales Email/Password** creadas con una app secundaria de Firebase (la
sesión del dueño no se toca), un registro `technicians/{uid}/demoAccounts/{uid}` legible solo por
el técnico, `signOut` + `signInWithEmailAndPassword` para entrar como cada cuenta, y volver con un
popup de Google; los grupos y las uniones se hacen por los flujos reales (`createGroup`,
`joinGroupByCode`), nunca escribiendo `memberUids` a mano. Descartadas: capa de datos falsa en el
cliente (no prueba las reglas), tokens personalizados con Cloud Functions (pide backend y Blaze) y
el emulador local como *modo demo* (sirve de complemento para los agentes, no es la app del dueño).
El Admin SDK con la cuenta de servicio queda para **limpiar** cuentas y para sembrar volumen.

Detalles, opciones, riesgos y las cinco decisiones que necesita el dueño: **`docs/DEMO-MODE.md`**.
Depende de T20 (registro de técnicos); no necesita T32/T33. Cuidado con T88: usar la demo durante
la línea base de medición suma lecturas/escrituras que no son tráfico real.

### T23–T27 — Modos, alcance y visibilidad (diseño)

Cards created 2026-12-12, all `blocked` so the dispatcher leaves them alone until someone unblocks
one deliberately; the ids are in the table above. None of them is started: the model lives in
`docs/MODES-AND-VISIBILITY.md`, and T28 already shipped the two pieces that did not need the model
change (flexible prices and the rules dialog every member sees).

**Why:** `mode` only pre-fills defaults, so every group behaves the same; the wishes tab
shows every member's list in every mode; and the draw table and buyer uids sit in documents
every member can read. The product promise ("nadie sabe a quién regalas", "no se sabe quién
compró") is enforced only by the UI today. Full model in `docs/MODES-AND-VISIBILITY.md`.

- **T23** — settings leave the tab bar and live at `#/g/:id/settings` behind a gear beside the
  title; the group home renders the block that belongs to the mode (cycle: "you gift X" + X's
  list; free: member index) and nothing else. Acceptance: no tab bar; back link keeps the
  group; the draw entry exists only in `cycle`; no dead field on screen.
- **T24** — `topology` / `purchase` / `scope` / `buyersVisibility` become the four knobs;
  `mode` only presets them. Fields a mode makes irrelevant are hidden, not disabled; the form
  shows a live summary (who sees what, budget per gift). Acceptance: `normalizeSettings`
  remains the single writer; no impossible combination reaches Firestore.
- **T25** — `items` move to `recipientWishes/{uid}/items` plus `teams/{recipientUid}`; **el
  reparto ya no va aquí**: se decidió el 2026-12-12 (`MODES §11.1`) y es T33. Acceptance: a member
  cannot list another recipient's wishes outside their assignment; negative cases in
  `npm run verify:rules`. **No absorbe T12**: la sorpresa tiene su propia ruta decidida
  (`MODES §11.3`) y se implementa aparte.
- **T26** — diseño cerrado 2026-12-12 (`MODES §11.2`): el `state` se queda con recuentos y
  etiquetas; cada comprador tiene su fila en `wishes/{id}/buyers/{uid}`, legible por
  co-compradores y admin y escribible solo por su dueño, y `ledger/{uid}` guarda los compromisos
  propios. Acceptance: en `hidden`, ningún documento que lea un no comprador contiene un uid de
  comprador; en `visual`, `boughtByLabel` se escribe explícitamente y solo entonces.
- **T27** — chat under `teams/{rid}/messages`, readable only by the team; hidden when the gift
  has a single buyer. Acceptance: in `cycle` a non-assigned member is denied; in `free` every
  member except the recipient can write.

### T28 — Flexible prices and the rules on screen (done)

`budgetMode: 'flexible' | 'strict'` on `settings`. **Flexible is the default and the value of
every preset** because nothing blocked a reservation before the field existed; strict is an
explicit opt-in, so no group silently starts refusing gifts.

`projectBudget()` (`src/lib/wishes.ts`) is now the single calculation behind every budget
message and check:

- it consumes the **buyer's share**, not the gift total, so several people can pool an
  expensive present and still have quota for another one;
- `remainingCents` may go **negative on purpose**: with flexible prices that is a balance,
  not an error. Only `strict` turns `exceeds` into `budget_exceeded`; below the minimum it
  only warns;
- `canReserve` — dead code until now, the sheet never called it — uses the same projection.

`ReserveSheet` shows limit, committed and what is left, explains the negative balance in
flexible mode, disables the reserve/join button in strict mode, reports a share over the
total, and now defaults a join to the even share instead of the full price.

Settings gain the flexibility control and a hint under every block that changes behaviour
(money, pooling, gift limits, buyer visibility, wishlists), plus a live plain-language
preview of the result. `RulesSummary` (`src/lib/rulesSummary.ts`) is one pure function that
both that preview and the member-facing dialog render; a **ⓘ button beside the group title**
(any member) opens the dialog, which auto-opens once per rules version — the localStorage key
carries a hash of the settings, so changing a rule brings it back for everybody — and waits
for the draw reveal when one is on screen.

Verified: `tsc --noEmit` clean, 53 unit tests (budget mode, share vs total, signature
stability, every summary branch rendered against the real catalogue), production build green.

### T30 — The account panel (done)

The language switch left the header. The header now carries one entry point — the person's
avatar and name — which opens a panel with **how they appear** (display name, avatar link,
initial fallback) and their **interface preferences** (language today, room for more).

- `users/{uid}` gains `profileCustomised` and `preferences.locale`. The flag is what makes an
  edited name survive: `ensureUserDoc` used to write the Google values on every sign-in and
  would have wiped it a second after it was set.
- The name is denormalised into every group (`members/{uid}`), so saving fans out one write
  per group — sequentially, not as a batch, so a single denied group cannot undo the rest —
  and the panel says how many groups still show the old name.
- A rules branch lets a member update **their own** `displayName`/`photoURL` and nothing else.
  Without it the fan-out would be denied everywhere; with it, the header avatar, the members
  list, the draw card and the buyer list all follow one save.
- The language is a device preference that is also stored in the profile: a new device adopts
  it only when it has never chosen one itself, so two devices cannot fight over it.
- `src/lib/profile.ts` holds the validation (non-empty name, 60 characters, http(s) link) so
  the panel has no logic of its own, and `Avatar` falls back to the initials when a link is
  broken instead of showing a torn-image icon.

Verified: `tsc` clean, **62 unit tests**, production build green, and the panel walked in a
browser against a mock profile — an empty name and a bad link both block the save, a valid save
reports success, and a dead image link falls back to the initials. Rules deployed
(`firebase deploy --only firestore:rules`, compiled and released) and `npm run verify:rules`
green at **58/58** with seven new assertions: a member can rename themselves in a group, cannot
promote themselves through that door, cannot rename anyone else, cannot write a name past the
limit, can save the edited name with its flag, can store their language, and cannot smuggle
another field into their own profile. Cleanup: 8/8 documents deleted.

### T10 — Group pages (done)
Four tabs behind `#/g/:id/<tab>`: wishes (per-member sections, add sheet, reserve sheet),
draw (veto matrix + draw + assignments), members (roles), rules (full settings editor).
**The point of the rules tab:** a preset only pre-fills the form. `updateGroupSettings`
writes whatever the owner saves at any moment, so a group created as Secret Santa can end
up behaving like a Kings gift and vice versa. Verified: build + 29 unit tests green,
`firestore.rules` compiled and released to the project.

### T11 — Metadata and store search (done)
`src/lib/metadata.ts`: URL normalisation (tracking params stripped), Microlink lookup with
an 8s hard timeout, and a manual fallback that never blocks saving. Store search cards for
Amazon.es, AliExpress, El Corte Inglés, PcComponentes, MediaMarkt and Google Shopping.

### T12 — Sorpresas en su propia ruta (review: construido, reglas por desplegar)

**El fallo, del dueño:** «he agregado un deseo en otra lista y se ha publicado, lo ha visto la otra
persona». Y era verdad, y no era un descuido de la interfaz: el deseo se escribía en `wishes`, y esa
colección la lista el destinatario. Firestore **falla la consulta entera** en cuanto un candidato no
pasa la regla, así que «todos menos él» no cabe como campo en la colección que él lee.

**Construido (el mínimo de `MODES §11.3`):**

| Pieza | Qué hace |
|---|---|
| `groups/{gid}/recipientWishes/{rid}/surprises/{id}` | una sorpresa vive aquí, con su `private/state` debajo, igual que un deseo normal |
| `firestore.rules` | `match` propio: lee todo miembro **salvo `rid`**; escribe su autor si `wishlistMode != 'strict_list'`; edita su autor (T49: ni un admin); borra su autor o un admin. El `private/state` lleva la misma máquina de estados, copiada, con el destinatario leído del **path** en vez de un campo |
| `src/lib/wishes.ts` | `isSurpriseWish` y `wishDocPath` — la ruta, pura y con tests, para que el cliente y las reglas no se separen |
| `src/data/wishes.ts` | `createWish` elige la ruta; todas las funciones de estado y de edición reciben el deseo (no el id) y sacan la ruta de ahí; el feed abre **un bucket por cada otro miembro** y nunca el propio |
| `src/data/groupAdmin.ts` | la cascada de T18 borra también las sorpresas de cada bucket: sin eso el grupo dejaba huérfanos ilegibles |

**Lo que esto arregla de paso:** el autor de una sorpresa puede **borrarla** (antes no podía nadie
salvo un admin, y el dueño de la lista ni la ve), y una sorpresa borrada no deja el `state` huérfano.

**Verificado:** `tsc --noEmit` limpio, **105 tests** (5 nuevos: las dos rutas, el bucket por miembro
que nunca es el propio, la sorpresa en el tablero con su buyer space debajo, y el borrado por el
autor), build verde. **Sin desplegar y sin caminar:** este contenedor no tiene `.env` ni Java, así
que `npm run verify:rules` no se ha corrido y las reglas no están liberadas.

**Pasos obligatorios, en este orden, en ULTRON:**

1. `firebase deploy --only firestore:rules` — **antes de crear otra sorpresa**: con las reglas viejas
   la ruta nueva no existe y el alta falla con `permission-denied`.
2. `npm run verify:rules` — la suite ya trae seis casos para la ruta nueva: el autor la escribe (con
   su `state`), el destinatario **no** puede leerla, ni listar su propio bucket, ni leer el `state`;
   cualquier otro miembro sí lee y lista; el autor edita y borra. Escritos aquí y **nunca
   ejecutados** (sin `.env` ni Java): si uno falla, nombra el fallo, que es para lo que están.
3. El deseo que ya se publicó: **bórralo y vuelve a añadirlo**. Se fue a `wishes` con las reglas
   viejas, así que sigue visible para esa persona hasta que lo quites (como creador del grupo puedes
   borrarlo; o un admin). No hay script de migración a propósito: mover documentos de producción con
   un script que no se puede probar aquí es peor que dos clics.

**Lo que sigue pendiente:** en `secret_santa` la sorpresa la ve **todo el grupo menos él**, no solo
quien regala. Acotarlo es la regla por modo de `MODES §11.3`, y necesita el reparto en su propio
documento (T33). Hasta entonces la promesa es la de `all_to_all` en los dos modos, y así está escrito
en `PRODUCT-SPEC §5.1`.

### T13 — Chats
Negotiation thread per reserved gift (with aliases in `hidden` mode) and the per-recipient
chat the recipient can never read.

### T01 — Bootstrap the PWA shell
**Why:** nothing else can be parallelised until the repo has a build, a router and a
design-token pipeline.
**Scope:** `package.json`, `vite.config.ts`, `tsconfig*.json`, `index.html`, `src/main.tsx`,
`src/app/*`, `src/styles/*`, `public/icons/*`, `.github/workflows/deploy.yml`.
**Acceptance:** `npm run build` passes; manifest + service worker registered; app shell
renders Login and Dashboard with hash routing; no secret in the bundle; `dist/` deployable
to a project subpath (`base` correct).

### T02 — Group screen and reserve sheet
**Acceptance:** anatomy top-to-bottom, state matrix (empty / loading / error / offline /
no-permission), exact `en` and `es` strings, tokens from `DESIGN.md`, no new colour.
**Output:** `docs/specs/group-screen.md`.

### T03 — Firestore rules v1
**Acceptance:** the recipient cannot read `wishes/{id}/private/state`, negotiation thread
messages, or `recipientChats/{recipientUid}` about themselves; buyer anonymity holds in
`visibility_mode = 'hidden'`; negative cases documented and exercised.
**Output:** `firestore.rules`, `docs/DATA-MODEL.md` (English), rules test notes.

**Delivered, closed 2026-12-12 (card `t_2b82fb82`):** the split is in the rules and deployed, and
the negative suite is `npm run verify:rules` — **51/51** today, in both directions, including the
wish public/secret split, invite gating, the collection queries and the join/leave/removal
batches. The chat clauses never applied: negotiation threads and `recipientChats` do not exist
yet (T13, T27), so they get their own cases the day the documents do.

### T04 — Auth + App Check
**Acceptance:** `signInWithPopup` with redirect fallback, App Check attached when
`VITE_FIREBASE_APPCHECK_SITE_KEY` is set, session restored on reload, sign-out clears
listeners and cache.
**Output:** `src/firebase.ts`, `src/auth/*`, `.env.example`.

**Delivered, closed 2026-12-12 (card `t_fd741635`):** the wiring came with the T01 shell, and the
blocker was never code — it was Authentication → Google disabled on `giftscraft-c7c9e`. Re-probed
today: `accounts:createAuthUri` answers with an `authUri` carrying the project's `client_id`
instead of `CONFIGURATION_NOT_FOUND`, so the provider is on. App Check for
`firestore.googleapis.com` is `ENFORCED` with the key present in both deployed bundles, and local
development attests through the debug token. **Confirmed live by the owner (2026-12-12):** sign-in
worked with their own account and with a second person's. The one thing that did not behave was
the client update path (old bundle until a reload, an occasional blank screen) — that is not Auth
and it is now T31.

### T05 — i18n layer
**Acceptance:** typed `en`/`es` catalogues, no hard-coded UI string in components, locale
from `navigator.languages` persisted in `localStorage`, switcher in the header, date and
currency formatted per locale.
**Output:** `src/i18n/*`.

### T06 — Draw engine
**Acceptance:** no self-assignment, exclusions honoured, deterministic with a seeded RNG,
impossible graphs rejected with the blocking exclusion list, `vitest` green.
**Output:** `src/lib/draw.ts`, `src/lib/draw.test.ts`.

### T07 — Security review
**Acceptance:** verdict plus findings with `file:line`, reproduction path and severity
(`BLOCKER` / `MAJOR` / `MINOR` / `NIT`). No code changes.
**Output:** `docs/reviews/<date>-security.md`.

### T08 — Platform verification
**Acceptance:** dated primary-source answers on App Check on `*.github.io`, Chrome
installability criteria, service-worker scope under a project subpath, and the free-tier
limits that matter. Each claim labelled `confirmed` / `measured` / `estimated`.
**Output:** `docs/RESEARCH.md`.

## Log

| Date | Entry |
|---|---|
| 2026-12-11 | Phase 0 docs created (`DESIGN.md`, `docs/*`). Task register introduced; board `giftscraft` created with T01–T08. |
| 2026-12-11 | Kanban dispatch auto-claims tasks the moment they are `ready`. First batch was spawned into ephemeral scratch workspaces and had to be reclaimed and archived. From now on every task is created `blocked`. |
| 2026-12-11 | T01 done (orchestrator, `default`): Vite 8 + TS 7 + React 19 + Tailwind 4 + vite-plugin-pwa shell, hash router, typed en/es i18n, App Check hook, `firestore.rules` v1, Actions deploy workflow. Verified: `npm test` 10/10, `npm run build` green, browser run on the production build (es→en switch, SW registered, 448px column). Found and fixed a real token collision: `spacing.md` in DESIGN.md exported as `--spacing-md`, which Tailwind picked up for `max-w-md` (28rem → 16px); tokens renamed `spacing.gutter-*`. |
| 2026-12-11 | T05 and T06 closed as delivered by the shell (i18n catalogues + switcher; draw engine with 6 passing cases). T04 code wrapped up with a watchdog so a silent Auth leaves the app on a spinner never again, plus code→sentence error mapping. |
| 2026-12-11 | Firebase project `giftscraft-c7c9e` wired into `.env` (apiKey, appId, authDomain, projectId, bucket, sender id all valid). Server-side probe of `accounts:createAuthUri` returns `CONFIGURATION_NOT_FOUND` and the browser returns `auth/configuration-not-found`: **Google sign-in is not enabled yet**. App Check site key and debug token are still placeholders, so App Check stays off (by design). |
| 2026-12-11 | `.env` values are now shape-checked (`src/lib/config.ts`): a config still holding console templates disables the sign-in button and names the exact variables to paste, instead of enabling a button that can only fail. |
| 2026-12-11 | T10 + T11 built by the orchestrator: four group tabs (wishes, draw, members, rules), wish creation from a URL with metadata fallback and multi-store search, reservation sheet with split calculator, veto matrix and draw, and a rules editor that edits any group at any time. Presets renamed: `all_to_all` shows as **Regalo de Reyes** (en: *Three Kings gift*), `secret_santa` as *Amigo invisible*. `firestore.rules` extended with the wishes + `private/state` split, compiled and **released to project `giftscraft-c7c9e`**. |
| 2026-12-11 | Design correction found while writing the rules: an `audience` field cannot separate recipient-visible from recipient-hidden documents, because Firestore fails the whole query when any candidate document is denied. `wishes` now carries one uniform member rule; surprises move to a per-recipient path (T12). `.firebaserc` fixed: it pointed at a project id that does not exist. |
| 2026-12-11 | Sign-in path proven up to Google: the popup reaches `accounts.google.com` carrying the project's `client_id` and Firebase's `__/auth/handler`. Completing it needs a real account, so the signed-in walk-through is handed to the owner. |
| 2026-12-11 | **Production outage found and fixed.** Firestore had App Check *enforced* while the CI artifact carried **no** App Check site key: the repository secret `VITE_FIREBASE_APPCHECK_SITE_KEY` did not exist, and GitHub substitutes a missing secret with an empty string, so the workflow stayed green. Every Firestore request from a signed-in user was rejected. Fix: the secret now exists, `initAppCheck()` logs a loud error when the key is absent in a production build, and enforcement is switched back to `UNENFORCED` until a deploy that carries the key has been verified (three-step check written into `DEPLOYMENT.md §5`). |
| 2026-12-11 | **Joining a group was broken.** `joinGroupByCode` read the group inside a transaction, and a non-member cannot read a group, so the whole join was denied; a rule fix that dropped the membership requirement then let anyone who knew a group id join without the code. Both were caught by the new verification script. Final shape: the join is one batch with **no reads**, and the group-update rule checks `getAfter()` on the caller's membership document, so the invite code is required and write order stops mattering. |
| 2026-12-11 | T03 acceptance met: `npm run verify:rules` runs 21 live checks against `giftscraft-c7c9e` and passes 21/21 — membership, invite-code gating, the wish public/secret split in both directions, and rule editing by owner/admin vs plain member. |
| 2026-12-11 | **The group list never loaded.** The dashboard query `where('memberUids','array-contains', uid)` was answered with `permission-denied` because the rule was `allow read: if isMember(gid)` — an `exists()` lookup cannot be evaluated for a *collection query*, only for a document read or a subcollection list (both of which worked, which is why it looked like "no data"). The client had no error callback, so it rendered the empty state for ever: indistinguishable from "you have no groups". Fixed by making the rule provable from the document (`uid() in resource.data.memberUids`), adding error callbacks to the three subscriptions so a denied read is visible, and adding list queries to `verify-rules.mjs` — the harness only tested document reads, which is exactly why it passed 21/21 while the app could not list anything. Now 25/25. |
| 2026-12-11 | Two-person groups can now draw. `MIN_MEMBERS` was 3 and refused a couple or two friends for no reason — with two people the only legal cycle is each gifting the other, which the algorithm already builds. `validateSettings` carried the same hard-coded 3 and the settings tab printed raw issue codes at the reader; both now speak in sentences (`issue.*` in en/es, numbers interpolated). 30 unit tests, tsc clean. |
| 2026-12-11 | T18 + T19 built: owner-only group deletion with a full cascade (wishes, their private state, members, invite, group) behind a two-step confirmation, and the card reveal (avatar reel → confetti card with the recipient's list). Draw is now owner-only, re-draw always allowed but confirmed, and the full assignment table is rendered for the owner alone; `PRODUCT-SPEC` F3 and `RULES-ENGINE` §5.5 updated to match. Rules deployed; `npm run verify:rules` now 27/27 including the delete permissions the cascade needs. |
| 2026-12-11 | Cleanup after verification: the throwaway accounts and every document the script created were deleted; the project now holds exactly the owner's real group (`Navidad 2026 QuiRa-Friends`, 1 member) and their profile. The Email/Password provider is still enabled because `npm run verify:rules` needs it — turn it off in *Authentication → Sign-in method* if you would rather not keep it. |
| 2026-12-11 | App Check wiring verified on the **deployed** artifact this time: both hosts serve a bundle containing the site key, and the page loads `recaptcha/enterprise.js` and completes `exchangeRecaptchaEnterpriseToken` with no console errors. Enforcement stays `UNENFORCED` until the metrics show verified requests after a signed-in session — that is the last step of the three in `DEPLOYMENT.md §5`. |
| 2026-12-11 | GitHub Actions secrets created; repository Pages source set to **GitHub Actions**. Run `f1ca1917` is green on both jobs with nothing skipped: CI published the Pages site **and** released Firestore-backed Hosting (release `1797000573979000`). Verified live: `https://quiradev.github.io/gifts-craft/` returns 200, the app boots configured (no missing-config banner), the service worker registers with scope `/gifts-craft/`, the manifest resolves under the subpath, and the Google popup opens carrying this project's `client_id` — so `quiradev.github.io` is authorized for sign-in. Hosting still serves `no-cache` on `/`, `index.html`, `sw.js` and the manifest, where Pages serves `max-age=600`: that difference is by design, not drift. Remaining: turn App Check *enforcement* on only after the console metrics show valid tokens on both hosts. |
| 2026-12-11 | Two product tasks declared by the owner and mirrored to the board as `blocked`: **T17** (`t_fe3029eb`) group deletion behind an explicit confirmation plus approval by every owner, with leaving the group as the always-available alternative; **T18** (`t_ca28a39d`) a developer panel behind a deliberate *technical mode*, readable across groups only by that account through the rules, with gift name, image and prices blurred by default. Both record the decisions they need first — the single-`ownerUid` model, the missing cascade on delete, and whether the panel ships inside the published bundle (its blur is a shoulder-surfing measure; the rules are the access control). |
| 2026-12-11 | **App Check enforcement ON for Firestore** (`firestore.googleapis.com` → `ENFORCED`, set and read back through the App Check API; Authentication deliberately left `UNENFORCED` so sign-in cannot break while the switch is watched). Local development keeps working through a registered debug token now in `.env` (`VITE_FIREBASE_APPCHECK_DEBUG_TOKEN`, verified against the `exchangeDebugToken` endpoint before being written — the API never returns an existing token's value, and the token id in the resource name is *not* the token). Recorded in `DEPLOYMENT.md §5` with the rollback one-liner. Still open and now declared as tasks: **T15** (backup + restore plan, because PITR and managed backups are outside the free quota and the rules do allow an owner to delete a group) and **T16** (per-user write throttling, since Firestore has no per-user quota) — both mirrored to the board as `blocked`. The rules themselves *are* exercised against negative cases: `npm run verify:rules` (T14) runs 21 assertions against the real project with two throwaway accounts. |
| 2026-12-11 | `docs/ARCHITECTURE.md` aligned with the real code (it still described the Phase 0 vanilla-JS layout): stack table, layer diagram, file tree, data flow, startup order, implementation rules and phase status now match `src/`. Added a risk row and a runbook section (`DEPLOYMENT.md §5`) for App Check *enforcement*: it is a separate per-service switch, off because the failure mode is silent (clients whose reCAPTCHA is blocked, or a host missing from the key, lose Firestore outright), and local development is covered by the debug provider rather than by `localhost` in a production key. T09 (English translation of the Phase 0 docs) remains open and untouched. |
| 2026-12-11 | Dual hosting wired (GitHub Pages + Firebase Hosting) from a single `dist/`: `firebase.json` gains a `hosting` block on `dist` with per-path `Cache-Control` and a `predeploy` build; `deploy.yml` grew a `hosting` job that skips itself while the service-account secret is absent; Auth authorized domains now include `quiradev.github.io`; the App Check client moved to `ReCaptchaEnterpriseProvider` to match the console registration. Runbook in `docs/DEPLOYMENT.md` (secrets, deploy paths, verification, rotation). `docs/ARCHITECTURE.md §9` corrected: it prescribed *Deploy from a branch* as the Pages source, which `deploy-pages` cannot use — the real cause of the failing `pages` job. |
| 2026-12-11 | **T21 built: the invite link.** `#/join/CODE` renders an invitation card before there is a session, remembers the code in `sessionStorage` the moment the link opens (so the OAuth popup, the Safari redirect fallback or a sign-in from the dashboard all come back to it) and, once there is a session, names the group and joins on confirm, landing on the group. `ShareInvite` puts the link behind a native share sheet or the clipboard in the group header (any member) and in the settings tab. The `?invite=CODE` form the spec mentioned is still read at boot and canonicalised. No rules change: `invites/{code}` stays readable to signed-in users only — which is exactly why the signed-out card shows the code but not the group name, and why nothing could be anonymous. |
| 2026-12-11 | T21 verified against the real project: `npm run verify:rules` **31/31** with four new assertions (anonymous cannot resolve a code; any signed-in stranger can; a non-member is denied their own membership document, which `isMemberOf` reads as "not a member"; a member can read it again), 39 unit tests, `tsc` + build green. Then the whole flow was walked in a browser with throwaway accounts — sign out → link → card → sign in from the dashboard → the app returned to the invitation → confirm → the group (`memberCount` 2, invite `uses` 1, profile `groupIds`), re-opening the link as a member going straight to the group, and a bad code landing on the invalid card with nothing written. Every test account and document was deleted afterwards; the project holds exactly one profile, one group and one invite again. |
| 2026-12-11 | Two defects the walkthrough found, both fixed: the pending invitation was written only *after* sign-in (so the code was already lost by then — it is stored the moment the link opens, signed in or not), and the confirm card said "Entrarás como ." for an account with no display name (it now falls back to the email, and to a sentence without a name). |
| 2026-12-11 | **`verify:rules` was lying about its own cleanup.** It used whatever `access_token` happened to sit in the Firebase CLI's configstore, which the CLI only refreshes when the CLI itself runs — an expired token made all eight deletes fail with 401 and the helper still printed a tidy `cleanup: 0/8 documents deleted`, leaving throwaway `users/{uid}` documents behind (four of them had accumulated). It now mints a fresh token from the stored refresh token and names anything it could not delete. The four orphans were removed by hand. |
| 2026-12-11 | **T22: leaving a group now exists.** Until today a member could not be removed from `memberUids` by anyone — the group-update rule listed what an admin may touch and `memberUids` was not on the list — so the only way out was the owner deleting the whole group. `leaveGroup` is now the mirror of the join: one batch that deletes the membership document, removes exactly the caller's uid, decrements `memberCount` and clears the group id from their own profile. The rules pin it from both sides (`removeAll` keeps everyone else in, `!existsAfter` forbids shrinking the counters while the membership document stays), and the owner is refused outright: one `ownerUid`, no succession, so an ownerless group is not a state this model has. |
| 2026-12-11 | T22 verified: `npm run verify:rules` **38/38** with five new cases (owner cannot leave, member cannot take anyone else out, counters cannot shrink without deleting the membership document, a member *can* leave, and the group is unreadable to them afterwards — then they can rejoin with the code). Walked live with throwaway accounts too: joined through the invite link, left from the members tab, landed on an empty dashboard, and Firestore read back `memberCount` 1, only the host's membership document and an empty `groupIds` on the leaver. Rules deployed; the project holds one profile, one group and one invite again. |
| 2026-12-11 | Two bugs the browser run of T22 caught: the confirm button was labelled "Salir", exactly like the header's sign-out, so the first attempt "left" the group by signing out of the app (now "Salir del grupo"); and a member whose account carries no `displayName` (possible with email/password, never with Google) showed up in the members list as an empty name — the join now falls back to the email, like the invite card already did. |
| 2026-12-11 | `docs/DATA-MODEL.md §4.6` still showed the Phase-0 rules for groups, members and invites (no `getAfter` join, no `get`-only invites, and an `ownerUid` transfer that was never built). Rewritten from the deployed file, with the two `allow update` branches for the group — join and leave — side by side, and the reason `read` is a condition over the document instead of `isMember()`. |
| 2026-12-11 | The invite card was announcing a stale name. `invites/{code}.groupName` is a copy written when the group was created, and renaming the group left it behind — the owner's own group already had it (`QuiRa-Friends` vs `QuiRa & Friends`), so the first real user would have seen the old name on the card. `updateGroupName` now writes the group and its invite in one batch, the rules gain a `groupName` branch restricted to admins (separate from the `uses` branch the join needs), `verify:rules` covers both directions (40/40), and the real invite was corrected by hand. |
| 2026-12-12 | T21 + T22 shipped: four commits to `main`, run **48969718666** green on both jobs (Pages and Hosting). Verified in production rather than assumed: both hosts serve the same bundle and it carries the feature (`giftscraft.pendingInvite`, `invite.landing.title`, `#/join/`), the Hosting cache headers are still `no-cache, must-revalidate` on `/`, `/index.html`, `/sw.js` and the manifest, and the real link `https://quiradev.github.io/gifts-craft/#/join/XKWJW3` opens the invitation card with no session. The bundle hash differs from a local build (CI runs Node 22, this machine 24) — same sources, different hasher input. |
| 2026-12-12 | Decision recorded after the owner asked why a link would expose the group code: **it is meant to**. One anonymous, reusable `invites/{code}` per group, no recipient and no expiry, because the whole point is sending it to whoever you like; `PRODUCT-SPEC` F1.6 and `DATA-MODEL` now say so, so nobody "fixes" it later by adding per-user invitations. |
| 2026-12-12 | Found while answering that: `allow delete` on `members/{memberUid}` reads `uid() == memberUid || isOwner(gid)`, and the owner branch exists for the delete cascade (one batch takes the group and everyone's membership documents with it). The side effect is that an owner can also wipe a single membership **without** touching `memberUids`, and then the "removed" person keeps reading the group document — the read rule is `uid() in memberUids` — which includes `assignments`. No UI calls it, so it is latent, and T22 says so; closing it means pinning the owner's branch to `!existsAfter(groupRef(gid))` and having the cascade delete the group first. |
| 2026-12-12 | **T23 built: removal.** Leaning on T22's batch shape, an admin (or the owner) removes somebody else from the members tab behind a confirmation. The rule pins the shape — exactly one uid leaves, the caller and the owner stay, the counter drops by one, `adminUids` may only shed a name — and membership became the intersection of the membership document and `memberUids`, so a half-done write grants nothing. `verify:rules` 51/51, and the flow walked with three throwaway accounts in two browsers (the admin removes; the removed screen flips to the notice; "Quitar de mi lista" empties their profile). Rules deployed. |
| 2026-12-12 | The removal walkthrough cost more than it should have: the first `verify:rules` run died with a bare `permission-denied` **between** checks, because a setup write after the removal tried to demote a membership document that had just been deleted. The script now prints each check as it happens and the setup writes are checks too, so the next failure will name itself. A second diagnostic (`scripts/.diag.mjs`, deleted) is what showed the difference between "the rules refuse it" and "the harness asked the wrong thing". |
| 2026-12-12 | Second time (see the entry above) that a task was worked with another agent writing to the same tree: this time the dispatcher was idle and it was a *different* feature in flight (reparto/visibilidad: `settings.ts`, `wishes.ts`, `ReserveSheet.tsx`, `GroupRules.tsx`, `rulesSummary.ts`, `i18n`). The lesson is not "coordinate better" but "do not share a working tree": T23 was committed and pushed from a `git worktree` at a clean HEAD, with only its own files and only its own i18n keys, so neither agent's work was touched. Left in place for the next one. |
| 2026-12-11 | **Two agents, one working tree.** Claiming the task with `hermes kanban claim` looked like a lock; it is not (no heartbeat), so the dispatcher reclaimed it as stale 16 minutes later and spawned a `default` worker into the same folder — which is who edited `src/lib/invite.ts` mid-task, changing the pending invitation from `localStorage` to `sessionStorage`. The change is right (an invitation opened a week ago should not ambush a later session) and was kept; the duplicate worker was reclaimed and killed, and the rule is now written down in the workflow above. |
| 2026-12-12 | Design note for the modes: `docs/MODES-AND-VISIBILITY.md` separates the four axes (reparto, compra, alcance, identidad), explains why `maxCollaboratorsPerGift` is a cap and not "todos a todos", and proposes settings as a screen plus a mode-dependent home. While writing it, three gaps were confirmed against the code rather than assumed: the group document carries `assignments` and every member can read it (`firestore.rules:118`), `private/state` hands every non-recipient the buyers' uids even in `hidden` mode (`firestore.rules:232`, `src/lib/wishes.ts:158`), and `mode` changes nothing outside `normalizeSettings` (`src/lib/settings.ts:82`). Declared as T23–T27 (backlog, not mirrored to the board yet); N-to-M stays written down only. |
| 2026-12-12 | **T28 built: flexible prices and the rules where people can see them.** `budgetMode` (`flexible` by default, `strict` as an opt-in) turns the budget into a guide: spending above the range warns, the remaining balance goes negative and nothing blocks; strict refuses a reservation over the maximum. `projectBudget()` charges the buyer's **share**, not the gift total, so several people can pool a bigger present and still have quota for another. `ReserveSheet` shows limit/committed/left, the negative balance, the over-split note, and now defaults a join to the even share; `canJoin`/`canReserve` were dead code until now and the sheet still does not run the full rule set (max gifts remains a gap, declared). Settings gained a hint per block and a live plain-language preview, and every member gets a **ⓘ** beside the group title whose dialog opens once per rules version (hash of the settings in the localStorage key) and waits for the draw reveal. Verified: `tsc` clean, 53 tests, build green. |
| 2026-12-12 | **Board audit: two cards closed, five created, one unblocked.** All 13 `blocked` cards were parked at creation (`initial_status`), never by a dependency — the board's `blocked` means "do not dispatch", not "waiting on something". Closed `t_2b82fb82` (T03) and `t_fd741635` (T04) with their evidence, plus `t_8e928244`, a retrospective card for T28, which had shipped without one. Created the five mode cards that `MODES-AND-VISIBILITY` had declared but never mirrored — T23 `t_969326ca`, T24 `t_788f339e`, T25 `t_57f27ec9`, T26 `t_60c0ce3b`, T27 `t_db27ef36`, all `blocked` — and unblocked T07 (`t_c8ef588a`), whose two parents had just closed, because a security review of rules nobody re-reads is worth more than an idle board. Rules redeployed and `npm run verify:rules` re-run: **51/51 green**, nothing skipped, cleanup 8/8. |
| 2026-12-12 | **The T15 export is real now; the restore is not.** Ran the recursive export from `DEPLOYMENT.md §9` against the live project (App Check `ENFORCED`, ADC token): 6 collection paths including `groups/{gid}/wishes/{wid}/private`, 8 documents, 5 KB of NDJSON, no rejection — the free path works. The restore half cannot be proven here: `firestore:import` needs Blaze and the emulator needs Java 11+ while this machine has JDK 1.8. Recorded on the card so nobody counts it as done. |
| 2026-12-12 | **`docs/TASKS.md` was lying and is fixed.** The table had rows T15–T20 stranded *after* two narrative sections, the removal task had been given **T23** — a number the design task already owned, so two rows shared it — and the T17/T22 notes still said eviction was "declared, not built" when `t_947be636` had already shipped it. Renumbered the removal task to **T29**, rebuilt the table in order T01–T29 with every card id, explained what `—` in the Kanban column means, and wrote T29 into T17. `PRODUCT-SPEC` F1b still ended with "las reglas solo permiten la auto-salida: nadie puede sacar a otro", which F1c two lines below contradicts, so that ✅ now states what the two branches actually pin. Also merged the doc half of commit `8d62263` back into this working tree: the card worker had committed its docs from a `git worktree`, so this checkout was missing `DATA-MODEL §4.6` and `PRODUCT-SPEC` F1c while carrying the T28 docs — committing the tree as it stood would have reverted them. |
| 2026-12-12 | **T04 is signed in for real.** The owner signed in with their own Google account and with a second person's, so the last owed step of `t_fd741635` is done — the card had been closed on the strength of the console probe, and the live walkthrough now backs it. Two behaviours the owner reported instead are *not* auth: a deploy that keeps the old bundle until a reload (and, on one try, needed it twice) and an occasional blank screen when the app was already loaded. Declared as **T31** (card `t_c0efe575`), `blocked`. |
| 2026-12-12 | **Commits are the supervisor's now, and there are gate cards.** Three agents committed on their own today (`1361af6`, `8d62263`, `3003558`, `10bc367`, `9dd5859`), which is how the checkout ended up missing the documentation of a feature whose code it had. From now on `docs/TASKS.md` §"Commits belong to the supervisor" applies: only `default` commits and pushes, a worker leaves its diff and reports the paths, one commit per task with the real numbers in the body, and a card that writes code depends on the pending-commit card. Two commit cards were created: **T34** (`t_05f7be10`, docs) and **T35** (`t_10c7eb0b`, code + rules), and T31/T23–T27/T16/T12/T13/T15/T17/T20 were linked as children of T35 so nothing else starts until the tree is in. First supervised commits: `453a38c` (audit, T31, the policy) and `7384a91` (the critique verdict, which the worker had left untracked). |
| 2026-12-12 | **Consolidación, commit y despliegue.** El árbol tenía tres features y una reescritura de reglas a la vez. Se commiteó en dos unidades — `85d383c` (T28 + T30 + la trampa de foco: 81 tests, `tsc` limpio, build verde) y `6a71f1e` (B2/B4/M1/M2 + los menores, 27 casos negativos nuevos, **107 checks**) — y las reglas se liberaron **antes** de commitear, para poder medirlas: **76/107** con el conjunto que estaba desplegado, **104/107** nada más liberar y **107/107** en una segunda pasada segundos después. Esa primera pasada en rojo es propagación del ruleset, no un defecto, y quedó escrito en `DEPLOYMENT.md` para que nadie "arregle" las reglas por un rojo de 30 segundos. | 
| 2026-12-12 | **T35 cerrada y los dos hosts verificados.** Hosting liberado y `main` empujado; Pages reconstruyó desde el mismo commit y ambos hosts sirven `assets/index-CN8znlHr.js`, con los marcadores de lo nuevo dentro (`budgetMode`, `group.removed.title`, `rules.title`). La compuerta `t_10c7eb0b` se cerró con los hashes. | 
| 2026-12-12 | **Dos cosas que se recuperaron en vez de perder.** `docs/GROUP-HISTORY.md` estaba en el índice para borrarse y su especificación de **T38** (el Registro) no existía en ningún otro fichero: se restauró, y T37/T38/T39/T40/T41 — las cinco tarjetas que se habían creado sin fila — quedaron registradas en la tabla. Y la clave de servicio salió del árbol de trabajo: está en `~/.config/giftscraft/deploy-key.json` (checksum idéntico antes y después, y nada del repo la leía: `firebase deploy`, el CI y `verify:rules` usan sus propias credenciales). Documentado en `DEPLOYMENT.md §2.1`. |
| 2026-12-12 | **T30 built: the account panel.** The language switch left the header; the header now carries the person's avatar and name, and that opens a panel with how they appear (display name, avatar link, initial fallback) and their interface preferences (language today). `users/{uid}` gained `profileCustomised` and `preferences.locale`: without the first one `ensureUserDoc` would have wiped an edited name at the very next sign-in, and without the second a new device could not adopt the language. Saving fans the name out to `members/{uid}` in every group — sequential writes, so one denied group cannot undo the rest — and the panel reports how many groups still show the old name. Two rule branches went with it: a member may update their own `displayName`/`photoURL` (and nothing else) in a membership document, and `profileCustomised`/`preferences` joined the writable keys of `users`. Rules deployed and `npm run verify:rules` green at **58/58** with seven new assertions — rename self yes, promote self no, rename another no, name over the limit no, save the flag yes, store the language yes, smuggle a foreign field no. `tsc` clean, 62 unit tests, build green; panel walked in a browser with a mock profile (validation blocks, save reports, dead image falls back to initials). |
| 2026-12-12 | **Los cuatro huecos de la ceguera, decididos por escrito** (`t_b3e890e5`, a raíz de la revisión NO APTO). **B1:** el reparto sale a `groups/{gid}/assignments/{giverUid}` (`{recipientUids, drawnAt, seenAt}`), `get` para el giver o un admin y `list`/`write` solo para el owner; el grupo pierde `assignments` y `assignmentsRevealedAt`; **migración con script, no re-sorteo** (un re-sorteo cambia lo que la gente ya vio), desplegando script → reglas → sitio. **B3:** `private/state` se queda sin `recipientUid`, `buyers`, `reservedByUid`, `boughtByUid` ni `isSurprise` —recuentos y etiquetas solo—, cada comprador pasa a `wishes/{id}/buyers/{uid}` (co-compradores y admin lo leen, cada uno escribe **solo su fila**, lo que además cierra B4 por forma) y los compromisos propios van a `ledger/{uid}`, porque sin uids el cliente ya no puede sumar su presupuesto. **B5:** T12 mínimo, `recipientWishes/{rid}/surprises/{wishId}` en un solo documento, legible por todos menos el destinatario; `audience`/`isSurprise` fuera. **M3:** `adminUids` desaparece; el rol sale de `members.role`, que ya era la autoridad de `isAdmin`. Coste por acción y qué rompe a los 50 miembros en `DATA-MODEL §7`; forma de los documentos y reglas en `§2` y `§4.3`; decisión, alternativas descartadas y orden de implementación (M3 → B1 → B3 → B5 → guardas de B2/B4) en `MODES-AND-VISIBILITY §11`. Declaradas T32 (roles) y T33 (migración del reparto); T25 ya no absorbe T12. Nada de esto está implementado: la tarjeta solo tocó docs. |
| 2026-12-12 | **T36: al salir un admin, el puesto se cubre.** Un admin podía irse (T22) pero dejaba su uid en `adminUids` — con la interfaz pintando ADMIN a quien volviera, aunque las reglas no le dieran nada — y el grupo se quedaba sin admin nombrado. Ahora su entrada se va con él y, si era el último, el puesto pasa al miembro más antiguo que no sea el creador, en el mismo batch y con su ficha en `admin`. Las reglas solo permiten ese relevo mientras el que escribe está saliendo: sin irse no se puede nombrar a nadie, ni al creador, ni a alguien de fuera, y un miembro normal no reparte puestos. `verify:rules` **59/59** con seis casos nuevos, 44 tests, y el recorrido en navegador (el admin sale, la confirmación dice a quién deja el mando, el creador ve al sucesor como ADMIN). Reglas desplegadas; `main` = `3003558`. |
| 2026-12-12 | El probe que costó menos de lo que parecía: antes de tocar nada comprobé con dos cuentas desechables qué hacía **hoy** un admin al salir (`adminUids` con un uid que ya no es miembro, contador bien). Sin ese dato habría "arreglado" algo que ya funcionaba y no habría visto el fantasma de `adminUids`. |
| 2026-12-12 | **El relevo se replicó al árbol compartido.** El commit salió desde un worktree propio, así que el árbol de trabajo seguía con copias viejas de `firestore.rules`, `groupAdmin.ts`, `MembersTab.tsx`, los catálogos y el script de verificación: un `git add -A` desde ahí habría revertido el relevo sin que nadie lo notara. Ahora está replicado (ediciones dirigidas, sin tocar lo del otro agente), y en el árbol convive con su reescritura de `verify-rules.mjs` (modo emulador) y su renumeración del tablero. |
| 2026-12-12 | **T28 + T30 commiteados: `70e405c`** (`feat(settings,cuenta): precios flexibles, resumen de reglas y panel de cuenta`). Se hizo por rutas, no con `git add -A`, porque el árbol era de dos: los ficheros que también tocaba la tarjeta en vuelo (`src/lib/wishes.ts`, `src/views/GroupView.tsx`, `src/views/group/WishesTab.tsx`, `src/lib/wishes.test.ts`, `firestore.rules`) se reconstruyeron desde HEAD con solo mis hunks y se metieron por el índice (`hash-object` + `update-index`), así que el árbol de trabajo no se tocó y su trabajo sigue exactamente donde estaba. Dos trampas por el camino, ambas ciertas: mi primer intento metió el `wishes.test.ts` del árbol (con un `needsEveryWishState` que solo existe en su `lib/wishes.ts` sin commitear) y el commit **no compilaba**; y el `git add -A` inicial, con `scripts/verify-rules.mjs` a +413 líneas suyas, habría metido su tarjeta entera. Verificación independiente del commit, no del árbol: worktree aparte con `node_modules` enlazado → `tsc` limpio y **67/67** (el árbol daba 74 porque incluía su test en vuelo). Queda para T35 lo suyo: las ramas B2/B4 de las reglas, `buyerUids`, el feed perezoso y el script. |
| 2026-12-12 | **T37: el creador también sale, y salir no borra nada.** `isOwner` pasa a exigir pertenencia y entra `governs` (creador dentro, o admins si no está) en las tres puertas que eran suyas: sin eso, un grupo sin creador no se podía ni cerrar ni volver a nombrar admins. La ficha de miembro **se marca** (`leftAt`) en vez de borrarse —el acceso lo decide `memberUids`— y volver a entrar limpia la marca con el código vivo. Lo único que se va con él es su lista de deseos, salvo lo ya pagado; sus reservas sin pagar se liberan y el sorteo que lo nombraba queda invalidado: se ajusta el plan, no los hechos. `verify:rules` **66/66** con siete puertas nuevas, 52 tests, reglas desplegadas. |
| 2026-12-12 | **T47: el grupo vuelve a ser las listas.** Lo que quedaba suelto de la configuración no era código, era sitio. `settings` deja de ser pestaña y se entra por el engranaje junto al título (`#/g/<id>/settings`, ruta que ya existía); la barra queda en deseos + sorteo + miembros, y el **sorteo solo aparece en ciclo**: en «todos a todos» no hay nada que sortear y esa pestaña solo servía para explicar por qué estaba vacía. Un enlace viejo a una pestaña oculta cae en deseos en vez de pintar una pestaña fantasma. La regla es una función pura (`visibleTabs`/`resolveTab`) con cuatro tests, no un condicional suelto en el JSX. El ⓘ de reglas se queda al lado: es la explicación rápida; el motor está en ajustes. |
| 2026-12-12 | **Dos fallos propios que la verificación cazó antes de que llegaran a nadie.** El primero, de reglas: la rama de salida solo dejaba *perder* puestos de admin, así que el creador —que no está en `adminUids`— no podía sentar a nadie y su salida era imposible; ahora la excepción es suya y de a uno. El segundo, de guion: mis dos casos nuevos firmaban como el creador y el reencuentro se ejecutaba con la sesión equivocada, lo que hizo caer seis casos en cadena. Sin `verify:rules` corriendo contra el proyecto real, los dos habrían salido como "funciona" en la interfaz. |
| 2026-12-12 | **T31 declared with the measured starting point, not a hunch.** `dist/sw.js` carries `skipWaiting` + `clientsClaim` + `cleanupOutdatedCaches` + `createHandlerBoundToURL("index.html")`, registered with scope `./` by the injected `registerSW.js` (`registerType: 'autoUpdate'`); nothing in `src/` listens to `updatefound`/`waiting`/`controllerchange`, so the worker swaps and claims the page with no notice. `firebase.json` sets `no-cache` on `/`, `index.html`, `sw.js`, `registerSW.js` and the manifest, but GitHub Pages cannot set headers and serves `index.html` with `max-age=600` (measured on the live host), so a reload right after a deploy can still get the old index. The blank screen hypothesis to prove or refute: an old tab asks for a hashed chunk the new worker no longer precaches. |
| 2026-12-12 | **T02 escrita desde el código, no desde el deseo.** `docs/specs/group-screen.md`: orden del DOM de cada superficie de `#/g/<id>/<tab>` (chrome, cabecera del grupo, bandas de aviso, las tres pestañas, la tarjeta de deseo, la hoja de reserva), matriz de estados (cargando/vacío/error/sin conexión/sin permiso/congelado), tokens usados (todos existentes, ningún color nuevo) y la copia exacta en+es de las **157 claves** que pinta la pantalla, extraídas de los catálogos. Recoge lo que un lector asumiría mal: `settings` no es una pestaña sino el engranaje, `all_to_all` no tiene pestaña de sorteo, y las tres ausencias de una tarjeta (regalo propio, espacio del comprador aún sin escuchar, estado `unknown`) no pueden parecerse. Deja abiertas tres preguntas para el dueño: la barra inferior con chat de `DESIGN.md` (no construida), `state.loading` sin esqueleto y el toast de 6 s. |
| 2026-12-12 | **T08: respuestas con fecha y fuente, no con opinión.** `docs/RESEARCH.md`. App Check: la clave de reCAPTCHA cubre los subdominios del dominio que añadas, así que `github.io` no se añade (cubriría todos los Pages del mundo) — van los hosts exactos; `localhost` nunca en la clave de producción y el repo ya sólo aplica el debug token en DEV (`src/firebase.ts:78`); tope de 250 dominios. Instalación: la lista vigente de Chrome ya **no** exige service worker (retirado en Chrome 108 móvil / 112 escritorio) y el manifest del build cumple los cuatro campos y los iconos 192/512 + maskable (medido). Scope: por defecto es el directorio del worker; medido en Pages, `registration.scope` = `https://quiradev.github.io/gifts-craft/`, sin necesidad de `Service-Worker-Allowed`. Se añade la tabla medida de cabeceras de los dos hosts (Pages `max-age=600` en `/`, sin cabecera en `sw.js`) y los límites de Pages (1 GB, 100 GB/mes, 10 builds/hora). Lo no comprobado queda dicho: instalación real en dispositivo, heurísticos de engagement y aceptación del token de App Check de extremo a extremo. |
| 2026-12-13 | **T48: el lápiz que faltaba.** Editar un deseo ya existía en todas partes menos en la interfaz: `PRODUCT-SPEC §3` lo prometía, `firestore.rules` dejaba escribir la cara pública al destinatario, al autor y a un admin, y `updateWishDetails`/`deleteWish` llevaban tiempo en `src/data/wishes.ts` sin un solo llamante. Ahora la tarjeta lleva un lápiz (`canEditWish`, copia cliente de la regla) que abre **la misma hoja** de crear —`AddWishSheet` → `WishSheet`— ya rellenada, y borrar está donde la regla lo permite (destinatario de la lista o admin), con confirmación que nombra el deseo y avisa si ya hay alguien dentro. Dos ausencias son decisión, no olvido: el destinatario se muestra y no se elige (`recipientUid` fuera de la whitelist) y el precio no se edita (B4 lo congeló al crear; en la lista propia ni se enseña, porque el destinatario es ciego a su parte privada). Verificado: `tsc` limpio, **95/95** tests (5 nuevos), build verde con las cadenas dentro y `bg-danger` en el CSS, y el marcado de la hoja volcado con `react-dom/server` en cinco configuraciones. **No desplegado ni recorrido en vivo:** este contenedor no tiene `.env`, ni firebase CLI, ni Java, así que `npm run verify:rules` y el paseo en navegador contra el proyecto quedan para ULTRON; no hay cambios de reglas que desplegar, así que el commit no mueve el servidor. |
| 2026-12-13 | **T49: la lista es de su dueña.** Aclaración del dueño: cada persona tiene una lista y solo ella la edita; **un admin no reescribe deseos ajenos**, modera borrando (que es lo que además sostiene la cascada de T18). `firestore.rules` pierde la rama `|| isAdmin(gid)` del `allow update` de `wishes`, y `canEditWish` deja de recibir el rol —no lo ignora, no lo tiene—; `canDeleteWish` conserva el admin, con el comentario de la regla explicando por qué. `tsc` limpio, **95/95** tests (el caso «admins included» en las dos formas), build verde. **Las reglas no están desplegadas**: sin `.env`/CLI/Java en este contenedor no hay despliegue ni `verify:rules`, así que el servidor sigue aceptando la escritura de un admin hasta que se liberen en ULTRON — la interfaz ya no la ofrece. En la misma frase el dueño pidió tres cosas que **no** hace esta tarjeta y que hoy no se cumplen: la sorpresa visible al destinatario (su cara pública la lee todo el grupo; solo `private/state` está ciego), la sorpresa visible solo para quien regala en modo sorteo (eso es la visibilidad por reparto de T25, y contradice el diseño escrito de T12), y el precio de una sorpresa oculto al resto (`priceCents` vive en `private/state`, legible por cualquier miembro). La cuarta —sin pestaña de sorteo en «todos a todos»— ya estaba hecha en T47. |
| 2026-12-13 | **La visibilidad de la sorpresa, decidida y alineada.** El dueño la cerró en una frase: la sorpresa la meten otros y **el dueño de la lista no la ve ni sabe que existe**; en modo sorteo la ve **solo quien le regala**, en «todos a todos» todo el grupo; y el precio de una sorpresa no se le enseña al resto. `MODES §11.3` deja de decir «legible por todos menos el destinatario» y pasa a una tabla por modo con la regla escrita para cada uno; `PRODUCT-SPEC §5.1` y `§7.1` recogen la promesa fuerte (el destinatario no recibe el documento, no un documento con campos vacíos). El precio de una sorpresa no pide regla propia: viaja en el documento que solo leen los que regalan — y por eso **no** se arregla con un campo en la colección que hoy lee todo el grupo. Consecuencia de orden: la regla del ciclo se apoya en el reparto, así que **T33 (B1) va antes que T12**, y T12 se declara dependiente de ella. Nada construido: es la decisión escrita, y ninguna regla de ceguera se despliega sin emulador o credenciales. |
| 2026-12-13 | **T50: el botón de recargar ya recarga.** El dueño lo reportó sobre lo desplegado: el aviso de versión nueva sale, «Ahora no» funciona y **«Recargar» no hace nada**; a mano, dos o tres recargas y entonces sí. La causa estaba en el atajo: `updateServiceWorker(true)` del plugin recarga **solo** desde `controllerchange`, y si el evento se pierde (worker que se activó solo, pestaña nunca controlada, instalación que no llegó a `waiting`) el clic se queda sin nada que hacer; encima, con `prompt` la navegación la sirve el worker viejo, que es por lo que hacen falta varias. Ahora `applyUpdate()` (`src/lib/pwa.ts`) pide `SKIP_WAITING`, espera el relevo con **tope de 1,5 s** y **recarga siempre**; sin worker en espera recarga y ya; y a la **segunda pulsación** en la misma pestaña se lleva el worker por delante (`unregister` + borrar cachés), que es exactamente lo que el dueño hacía a mano. Contador en `sessionStorage`, botón deshabilitado con `pwa.update.working` y liberado a los 3 s si la navegación no ocurre. Verificado con un banco local de dos builds consecutivos en `localhost`: reproduce el aviso, clic real, recarga al bundle nuevo en los dos caminos; `tsc` limpio, **101 tests** (6 nuevos) y build verde. Falta el dispositivo del dueño, y ojo: el arreglo viaja en el bundle, así que la primera actualización posterior hay que hacerla todavía a mano. |
| 2026-12-13 | **T51: el deseo entero, en una hoja.** El dueño lo dijo simple: «no permite hacer clic en un deseo para ver las notas o toda la información… el enlace que ha puesto». Era literal — `line-clamp-2` en las notas, sin categoría, el enlace metido en un `<button>` — y el destinatario no podía abrir **nada**. Ahora **la tarjeta entera es un botón** (`wishes.openLabel`) y `ReserveSheet` pasa a **`WishDetailSheet`**: una sola hoja que enseña miniatura, título completo, categoría, notas enteras (`whitespace-pre-line`) y el enlace de la tienda, y que conserva el ciclo de vida entero. Se va el botón «Lo compro yo» de la tarjeta (era una segunda puerta, etiquetada antes de leer qué era) y `common.edit` entra en el pie de la hoja. De paso, un fallo que solo se veía al poder abrir tu propia lista: el bloque de dinero salía vacío delante del destinatario; ahora va con `!blind`. `reserve.title` muere. Verificado con `react-dom/server` en cuatro configuraciones, `tsc` limpio, **101 tests** y build verde; falta el paseo con datos reales. Queda registrada **T52** (azar entre los libres + deslizar entre deseos) con las tres decisiones que necesita, sin construir nada. |
| 2026-12-13 | **T12: la sorpresa se muda, y el dueño de la lista deja de verla.** El dueño lo cazó en producción: «he agregado un deseo en otra lista y se ha publicado». No era la interfaz — el deseo se escribía en `wishes`, la colección que el destinatario lista, y Firestore tira **la consulta entera** si un candidato no pasa la regla, así que «todos menos él» no cabe como campo. Ahora una sorpresa vive en `groups/{gid}/recipientWishes/{rid}/surprises/{id}` con su `private/state` debajo, con `match` propio: lee todo miembro salvo `rid`, escribe y edita su autor (ni un admin, T49), borra su autor o un admin. `wishDocPath`/`isSurpriseWish` son puras y con tests; `createWish` elige la ruta, las funciones de estado reciben el deseo en vez del id, y el feed abre **un bucket por cada otro miembro y nunca el propio**. La cascada de T18 borra también esos buckets. **105 tests** (5 nuevos), `tsc` y build verdes. **Las reglas no están desplegadas** y `verify:rules` no se ha corrido (sin `.env` ni Java aquí): desplegar **antes** de crear otra sorpresa, y el deseo ya publicado se borra y se vuelve a añadir (no hay script de migración a propósito). Sigue pendiente acotar la lectura al que regala en `secret_santa`, que necesita T33. |
| 2026-12-13 | **T53: el precio se edita, y el mensaje que lo negaba era mío.** «El precio siempre se puede editar», dijo el dueño, y tenía razón: leí el «inmutable después de crear (B4)» de `DATA-MODEL §4.2` como decisión cerrada cuando era el modelo objetivo de la reescritura que aún no existe — y la regla desplegada ya dejaba a un admin cambiarlo. Ahora el campo es un campo, se escribe en su propio documento con su rama de regla (`priceCents` y nada más), y lo cambia quien puede editar el deseo (dueño o autor; la rama de admin se queda para corregir un regalo que ya tiene gente). La sutileza vive en `priceEdit` con tests: un campo vacío es «sin precio» cuando el valor llegó relleno y «no lo toques» en la lista propia, donde el destinatario no lee su parte privada y vaciarlo borraría un precio invisible. `tsc` limpio, **108 tests**, build verde; regla **sin desplegar**. Y de la misma frase quedan registradas **T54** (que una reserva nazca abierta a colaboradores, con la decisión que falta) y **T55** (la vista de deudas por persona, que depende de T26) — sin construir, con el diseño escrito. |
| 2026-12-13 | **T56: el sorteo aparece cuando hay algo que sortear, y el preset deja de borrar.** El dueño lo vio en producción: «aparece la pestaña de sorteo cuando en las reglas se configuró como regalo de todos a todos». No era el despliegue —medido: `main` = `origin/main`, los dos hosts sirven el bundle de la build de `57d8e68`, y el ruleset desplegado tiene el sha256 del `firestore.rules` commiteado—: el grupo vivo guarda `settings.mode = "custom"` (presupuesto afinado a 20 € por persona, sin límite de regalos y sin vetos) y `visibleTabs` sólo miraba el modo. La regla pasa a depender de si las reglas pueden nombrar un emparejamiento: `secret_santa` siempre, `custom` con `maxGifts`/`minGifts` o con una pareja vetada, y nada cuando el grupo es «todos a todos» con otro nombre. Además `SettingsTab` ya no sustituye todo el objeto de ajustes al elegir preset (era lo que empujaba al dueño a `custom` para no perder sus números): cambia el modo y `normalizeSettings` sigue fijando un regalo por persona en amigo invisible. `tsc`, 110 tests y `build` verdes. Sin desplegar: el dueño pidió no subir nada desde esta máquina. |
| 2026-12-13 | **T37 vuelve, y esta vez queda escrito por qué se perdió.** El dueño lo vio en producción: el grupo no le deja salir al creador. T37 sí existió —`2ef67c4`, con sus reglas publicadas a las 13:28Z— y dos commits construidos desde una copia del árbol anterior a él lo sobrescribieron veinticinco minutos después: `85d383c` (UI y datos) y `6a71f1e` (reglas y guion) devolvieron `members.ownerCannotLeave` y borraron `leftAt`, `removedAt` y `governs`, dejando la tarjeta y este registro diciendo `done` sobre un código que ya no estaba. Se reaplica sobre el árbol actual: `isMemberUid` exige pertenencia de hoy, `isOwner` solo cuenta dentro, entra `governs` en las puertas que eran del creador, la salida **marca** la ficha en vez de borrarla, el creador se sienta a un relevo en el mismo lote, volver con el código limpia las marcas, y el derribo del grupo deja la ficha del creador atrás. En el cliente: `leaveGroup` en un lote (marca, libera reservas sin pagar, vacía el reparto), `removeMember` marca `removedAt`, y `deleteGroupCascade` deja cerrar el grupo desde un admin cuando el creador ya no está. Siete casos nuevos en `verify:rules` (**121** en el árbol). `tsc`, **118 tests** y build verdes; las reglas del árbol **compilan** contra el proyecto (API `:test`, sin publicar nada). Sin desplegar y sin push: la publicación de reglas sigue siendo el paso pendiente de `docs/PENDING.md`, y `verify:rules` es el único artefacto que puede probar esta rama. |
| 2026-12-13 | **T57: el dinero se ancla, y el número de regalos lo multiplica.** El dueño cerró la lógica de regalos con tres anclas posibles (pagador, receptor, regalo) y una cuarta variable que las cruza: la cantidad. `budgetScope` solo tenía `gift` y `person`, no existía el bote por receptor, y un «5 € por regalo» con 3 regalos no se traducía a 15 € en ninguna pantalla. Ahora: `budgetScope` gana `recipient`, nace `maxSpendPerGiverCents` como freno opcional de gasto total por persona (solo con ancla `gift`/`recipient`; con `person` se normaliza a `null` porque repetiría la regla), `estimateBudget()` es la cuenta pura que la tarjeta de ajustes enseña en vivo, y `validateSettings()` avisa de las dos combinaciones imposibles (`cap_below_minimum`, `cap_below_gift`). En pantalla: tres tarjetas de ancla, el importe, «regalos por persona» justo al lado —es el multiplicador— y el freno con su casilla; amigo invisible pasa a nacer anclado al pagador y los otros dos presets, por regalo. Reglas: `settingsValid()` valida la forma del mapa en el alta y en la edición del grupo, y `priceWithinCeiling()` impide que un deseo nazca o se reprecie por encima del tope en estricto con ancla `gift`/`recipient`; el total por pagador es un agregado y queda en la transacción de cliente (`RULES-ENGINE §6.4`). Medido: `tsc` limpio, **132 tests**, `build` verde, las reglas **compilan** por la API `:test` antes de tocar nada, el ruleset desplegado (`2026-12-13T21:04Z`) tiene el sha256 del fichero commiteado, y `verify:rules` **133/133** en la misma pasada (12 casos nuevos, 0 saltados, limpieza 14/14). Lo que no está: el bundle va 3 commits por delante de `origin/main` —la pantalla nueva no está publicada— y el paseo de dos cuentas sigue sin hacer. El release anterior era del 12-12 13:56Z: producción llevaba un día sin la sorpresa, sin la salida del creador y sin la edición de precio, que es exactamente lo que `PENDING.md` decía y ahora ya no. |
| 2026-12-13 | **T58: la recarga del aviso de versión no invalidaba la caché de GitHub Pages.** El dueño lo describió exacto: «se le da a recargar pero le cuesta, no invalida todo; depende de si es hosting de firebase o de github». Medido con `curl -I`: Pages sirve `/` y `/sw.js` con `max-age=600` y `X-Cache: HIT` (no admite cabeceras propias), mientras que Hosting manda `no-cache, must-revalidate` desde `firebase.json`. Y el registro del service worker lo hacía el plugin **sin `updateViaCache`**, así que la comprobación de `sw.js` podía resolverse desde la caché HTTP: dentro de esos diez minutos no había worker en `waiting`, la pulsación caía en el camino «sin swap» y recargaba la misma build. Tres piezas, todas en cliente: `updateViaCache: 'none'` al registrar; la pulsación **pregunta antes** al servidor (`registration.update()`, a través de `pressUpdate`, que se salta la pregunta solo en la escalada al reset duro); y la recarga navega a `?v=<timestamp>` con `location.replace`, una clave de caché que nadie tiene, que `main.tsx` limpia al arrancar. El panel del chunk perdido recarga igual, y el tope de espera del swap sube a 2,5 s. 6 tests nuevos (**139** en total) y build verde; en `dist/sw.js` sigue habiendo `skipWaiting` solo dentro del manejador `SKIP_WAITING` y ningún `clientsClaim`. Sin publicar todavía: la prueba que cierra esto es un despliegue real y **un solo** toque en «Actualizar» en el dispositivo del dueño, y eso no lo puede hacer el agente. |
| 2026-12-13 | **T60: cada deseo puede llevar su prioridad, y las otras tres piezas quedan especificadas.** El dueño pidió cuatro cosas a la vez: lista negra por miembro, una página de miembro con filtros y orden, prioridad 1–5 al añadir, y poder marcar una idea como privada para el resto de compradores de esa persona. La prioridad es la única que se podía cerrar sin decisiones nuevas, así que se construyó: `priority: 1..5 | null` en la cara del deseo (la declara quien tiene la lista y la ve todo el grupo, el homenajeado incluido), cinco marcas en la hoja —volver a tocar la elegida la quita— y una escala de cinco puntos en la tarjeta. `validPriority()` en reglas la limita en las dos altas y en las dos ediciones de cara; `normalizePriority()` la normaliza también al leer, porque los deseos anteriores no traen el campo. Medido: `tsc` limpio, **140 tests**, `build` verde, reglas compiladas por `:test` antes de publicar, desplegadas (sha `ce4e71cf…` = `git show HEAD:firestore.rules`) y `verify:rules` **138/138** con 5 casos nuevos (rango al crear y al editar), limpieza 14/14. Las otras tres van a tarjeta con la especificación escrita en `docs/MEMBER-PAGE-AND-PREFERENCES.md`: T59 lista negra como campo `avoid` del miembro (la ficha ya la lee todo el grupo), T61 página de miembro con filtros y orden, y T62 ideas «solo yo», que necesita **ruta propia** porque un campo de visibilidad en la colección actual rompería la consulta entera (el axioma de las reglas por documento). Ocho decisiones con su recomendación quedan en el documento, no en la cabeza. |
| 2026-12-13 | **T64: la foto del deseo la pone quien quiere, y no hace falta un bucket para ello.** El dueño: «meter imágenes personalizadas ya sea de galería o de la cámara del móvil… si se pone link lo carga del link, a no ser que se sustituya la imagen». Cloud Storage **no está**: `GET https://firebasestorage.googleapis.com/v0/b/giftscraft-c7c9e.firebasestorage.app/o` contesta **404** (medido hoy), y en un proyecto nuevo exige plan de pago — así que la foto vive en un documento propio `…/media/photo` bajo el deseo y `imageUrl` guarda el marcador `media`. Una lista con veinte fotos no arrastra veinte data URLs en cada snapshot: la foto se lee una vez por deseo que tenga una. `src/lib/images.ts` reduce a 1280 px de lado mayor y recomprime hasta caber en 600 000 caracteres (el mismo tope que la regla); probado en el navegador con una foto real: 3024×2016 y 190 KB de entrada → **1280×853 y 34 635 caracteres** de data URL. Al recomprimir se va el EXIF, o sea también el GPS de casa de quien hace la foto. Dos campos de fichero en el formulario (uno con `capture="environment"` para la cámara), botón de quitar que devuelve la imagen del enlace, y leer un enlace ya no pisa una foto elegida a mano. Reglas nuevas para las dos rutas — lista propia y sorpresa — con forma, tamaño y autor comprobados, y el destinatario de una sorpresa fuera de la foto igual que del deseo: **12 casos nuevos** en `scripts/verify-rules.mjs` (6 permitidos, 6 denegados). `tsc` limpio, **151 pruebas** (5 nuevas de escalado y de la forma aceptada), build verde: reglas escritas, **sin desplegar**. |
| 2026-12-13 | **T63: los iconos de Google, y la cabecera del grupo deja de pelearse con el nombre.** El dueño lo pidió con el dedo en la pantalla: «en la versión de móvil muchos textos no se ven bien… el texto se corta del nombre del grupo, debería estar en los renglones que necesite… todo con iconos». `@fontsource/material-icons` entra autohospedado (nada de CDN: la PWA tiene que seguir viéndose sin red; el `woff2` va precacheado, 22 entradas / 1301 KiB de precache) con `font-display: block` en `app.css`, porque la fuente pinta *palabras* (`settings`, `delete`) hasta que carga. Un solo `Icon.tsx` con lista cerrada de nombres y un `IconButton` de 36 px; se van `⚙`, `✎`, `✕` y el `<svg>` a mano de `RulesButton`. La cabecera es ahora `GroupHeader.tsx` (presentacional, sin auth ni Firestore, que es lo que permite montarla en un banco): fila «Tus grupos» con ⚙ · ⓘ · compartir a la derecha, y el nombre debajo a varias líneas. En `MembersTab`, de `sm` para arriba quedan los botones de texto de siempre y por debajo un `⋮` que abre «Hacer admin» / «Quitar del grupo» en un menú flotante portado a `document.body` (`Menu.tsx`, `role=menu`, flechas, Escape, foco de vuelta al botón, y voltea hacia arriba si no cabe: medido, `menuTop` 493 con el botón en 599). Escritorio: miembros/sorteo/reglas centrados (`mx-auto max-w-2xl|3xl`) y la lista de deseos a tres columnas desde `lg`. Verificado en navegador real a 390 px y 1280 px con las tres superficies montadas (`preview.html` + `src/devPreview.tsx`, borrados al terminar): los iconos se pintan, el menú abre y voltea. `tsc` limpio, **151 pruebas**, build verde. |
| 2026-12-13 | **El `NaN` de las reglas, y la fusión con los iconos y la foto.** El dueño vio «Cada persona que compra queda topada en NaN €»: su grupo se creó antes de `maxSpendPerGiverCents`, la clave no existe, el valor llega `undefined` y la condición `!== null` se cumplía. Se arregla en dos sitios: `summarizeRules` lee el freno y el rango a través de un `?? null`, y `data/groups.ts` **hidrata** el grupo al leerlo (`hydrateGroup` → `normalizeSettings`), que además quita los importes en blanco del formulario. Tres casos nuevos. Con `wt/t59-t61` rebasada sobre `b37bd69` (T63 iconos, T64 foto) el código mezcló sin conflictos; solo los documentos chocaron y se resolvieron a mano. Medido en el worktree: `tsc` limpio, **166 tests**, `build` verde, reglas compiladas por `:test`, **desplegadas** (release 22:23Z, sha `6a994172…` = el del commit) y `verify:rules` **153/153** (los 11 de la foto incluidos), limpieza 14/14. Nota para no repetirlo: la primera pasada dio 152/153 con «the list owner CAN store a photo» denegado; era propagación del ruleset recién publicado — la segunda pasada, sin tocar nada, dio 153/153, así que no se toca una regla por un fallo de la primera pasada. |
| 2026-12-13 | **T59 y T61: la lista negra y la ficha de cada miembro.** El dueño pidió ver, por persona, lo que no quiere que le regalen y todos sus deseos con filtros y orden. La lista negra es un campo de la ficha de miembro (`avoid`), no una colección: esa ficha ya la lee todo el grupo, que es exactamente la audiencia, y la regla nueva solo deja escribirla a su dueño (`validAvoid`: lista, ≤20, 800 caracteres en total; el cliente corta a 40 por entrada). La ficha es una ruta (`#/g/<id>/m/<uid>`) con botón de atrás, a la que se entra desde el icono junto al título de los deseos y desde la cabecera de cada miembro, y lleva los deseos de esa persona —suyos y de otros— con filtros por categoría, prioridad, estado y autor, y cuatro órdenes (prioridad, precio, recientes, A–Z); el filtro de estado no se le ofrece a quien no puede leer el estado. El filtrado y el orden viven en `src/lib/memberPage.ts` con 12 casos: un deseo sin estado legible no cuenta como disponible y uno sin precio va al final en los dos sentidos. Medido en un worktree limpio sobre `f4f8e3e` porque el árbol compartido lo está editando otra sesión: `tsc` limpio, **152 tests**, `build` verde, reglas compiladas por `:test`, desplegadas (sha `1015164c…` = `git show 5154c0f:firestore.rules`) y `verify:rules` **142/142** con 4 casos nuevos de la lista negra, limpieza 14/14. El commit queda en la rama `wt/t59-t61`, sin fusionar ni publicar. |
| 2026-12-13 | **Especificado el modo abrir regalos (T65–T68), sin construir.** El dueño describió el momento del año que la app no cubre: al abrir los regalos el grupo se cierra, todos los móviles miran lo mismo y solo un admin pasa a la siguiente persona; además, en amigo invisible la pantalla puede preguntar «¿quién te lo regaló?» y puntuar. `docs/GIFT-REVEAL-MODE.md` lleva las tres frases, la tabla de lo que se congela y lo que no, el estado en un documento propio (`groups/{gid}/reveal/state`: lectura de todo el grupo, escritura solo dueño/admin, con `revealStyle` copiado al abrir para que cambiar ajustes no altere la partida), la condición `revealClosed(gid)` y la lista de ramas de `firestore.rules` que la reciben **con su línea de hoy** (deseos 461/481/489, `private` y `media` 495-539 y 661-673, sorpresas 688-755/873-885, miembros 359-449, grupo 261/277/303/334/350, invitaciones 211/218), la ruta `#/g/<id>/reveal` con la regla de que el estado gana a la URL, y el juego: conjetura del destinatario y veredicto del regalante en `reveal/guesses/{wishId}`, puntuación derivada sin escribir en `members/{uid}`, y el motivo por el que juzgar en reglas sería un oráculo gratis. Dato verificado que condiciona el juego: `group.assignments` vive hoy en el documento del grupo, que lee cualquier miembro (`firestore.rules:244`); la ruta `assignments/{giverUid}` está especificada en `DATA-MODEL §6.1/§4.5` y **no** está en el fichero, así que T66 depende de ese traslado. Van con la misma especificación la navegación (barra inferior en móvil con el botón de abrir regalos flotante, sticky en escritorio: hoy es una fila de pastillas dentro de la página, `GroupView.tsx:332`) y los ajustes como pantalla propia con «Volver al grupo» y transición de View Transitions (hoy las pestañas se pintan también en `settings`, `GroupView.tsx:331-347`, y el atrás siempre sale del grupo). Cuatro tarjetas `blocked` en el tablero (T65 `t_d48c5de4`, T66 `t_e1a4699b`, T67 `t_6764d294`, T68 `t_d3f0d356`), T66 y T67 enlazadas a T65. Nada de código: no hay tests, reglas ni despliegue que reportar de esta pasada. |
| 2026-12-13 | **T74: una idea puede ser pública, secreta o para los que su autor marque.** El dueño corrigió T62: no quería «solo yo» como una ruta aparte, sino elegir al añadir un deseo a la lista de otra persona quién lo ve (público al grupo / solo yo / solo estos), poder cambiarlo después y que se conserve quién lo creó, y que funcione en lista fija con sorpresas. Se reescribe `MEMBER-PAGE-AND-PREFERENCES §D` separando lo que es un eje de ruta de lo que puede ser un campo: el destinatario sigue fuera por la ruta (`surprises` no existe por gusto, `src/lib/wishes.ts:339-346`), y «quién más» sí puede ir en el documento como `viewerUids`, porque `where('viewerUids','array-contains', uid())` se demuestra desde la consulta igual que `memberUids` en la regla de `groups/{gid}`. «Solo yo» deja de ser un caso: es la lista con un uid. Cambiar de visibilidad es un `writeBatch` que crea en la ruta de destino y borra en la de origen con el mismo id, y `createdByUid` se copia. Se documenta también lo rechazado y por qué, con el número: `visibility` como campo en `surprises` duplica las consultas por miembro (de una a dos por bucket) y exige reescribir todos los documentos existentes antes de desplegar, o desaparecen del listado. Y `strict_list`, que hoy cierra todas las sorpresas (`firestore.rules:691-694`), se abre solo para lo restringido: «no me toques la lista, pero sorpréndeme». Tarjeta nueva `t_d1c3e1f3`, `blocked` (T74); T62 (`t_efd0843e`) queda comentada como reemplazada y sin construir. Documentos tocados: `MEMBER-PAGE-AND-PREFERENCES.md` (§D, decisión D4, D9 nueva, plan y respuestas del dueño) y este registro. Nada de código: sin tests ni despliegue que reportar. |
| 2026-12-13 | **T74: una idea es pública, secreta o para quien su autor marque — construido, sin desplegar.** El dueño aclaró que es lo mismo que T62 («añadir deseos a la lista de otro de forma privada y decidir quién los ve»), con una tercera opción: compartida con unos pocos. Se implementa con dos rutas y un campo: `groups/{gid}/recipientWishes/{rid}/ideas/{ideaId}` con `type: 'idea'` y `viewerUids` (autor siempre dentro, destinatario siempre fuera), lectura por `viewerUids` y consulta `where('viewerUids','array-contains',uid())`, que es la única forma que Firestore puede resolver sin depender de un campo que mienta. La tercera opción («público») es la ruta `surprises` que ya existía; cambiar de clase es un `writeBatch` que copia la cara y su estado al destino y borra el origen, y `createdAt`/`createdByUid` viajan. Una idea **no tiene `private/state`** a propósito: no se reserva ni se compra; publicarla es lo que se lo crea. Cliente: `createWish` elige la ruta por `viewerUids`, el feed abre un listener de `ideas` por bucket ajeno además del de `surprises`, `WishSheet` gana el selector de tres posiciones con la lista de miembros (y abre el selector de destinatario también en `strict_list`, donde solo queda disponible lo restringido), `WishCard` pinta el candado y oculta estado, precio y compradores. Reglas: una rama nueva con `hasAll([uid()])`, `!hasAny([rid])` y `memberUids.hasAll(viewerUids)`. Medido: `tsc` limpio, **179 tests** (13 nuevos en `src/lib/ideas.test.ts` y el mock del feed actualizado), `build` verde. **No verificado en reglas ni en navegador**: el emulador de Firestore exige JDK 21 y aquí hay un 8, así que queda desplegar (`firebase deploy --only firestore:rules`) y pasar `verify:rules` con sus casos nuevos; sin desplegar, la consulta de `ideas` se deniega y el feed la trata como bucket vacío, así que la app no se rompe — simplemente no muestra ideas. |
| 2026-12-13 | **T68: los ajustes dejan de ser una pestaña disfrazada.** El dueño lo pidió tal cual: al pinchar la rueda «que no se vea nada más que eso», sin las pestañas de Deseos o Miembros, con un botón de volver al grupo en vez de «Tus grupos», y que la entrada y la salida se muevan. `GroupHeader` gana `variant: 'board' | 'settings'`: en los ajustes el atrás va a `#/g/<id>/wishes` con `group.back` («Volver al grupo») y desaparecen la rueda, las reglas y compartir; el código de invitación se queda en el tablero, que es donde se necesita. `GroupView` no pinta el `<nav>` de pestañas cuando la ruta es `settings` y envuelve la pantalla en un contenedor con `key` por vista, para que el cambio monte de nuevo y corra la animación: al entrar, de derecha a izquierda; al volver, al revés. Se hace con un keyframe sobre la pantalla que llega, no con View Transitions: el router de hash cambia el árbol dentro del mismo render de React, así que no hay instante con las dos pantallas para fotografiar, y con `prefers-reduced-motion` no se anima nada. Medido: `tsc` limpio, **179 tests**, `build` verde. **No hay paseo de navegador**: el grupo exige sesión de Firebase y el agente no tiene dos cuentas; la comprobación visual de la cabecera y de la transición queda para el dueño. |
| 2026-12-13 | **T67, la mitad de la navegación: barra inferior en móvil y sticky en escritorio.** El dueño avisó de que la fila de pestañas se sobrecarga; se saca a `src/components/GroupTabs.tsx` (presentacional, sin Firestore, para poder montarla en un banco): en móvil es una barra `fixed` al pie con `env(safe-area-inset-bottom)` e iconos con etiqueta corta, y desde `sm` la misma fila queda `sticky top-16` bajo la cabecera de la app. El `main` de `Shell` pasa a `pb-24` por debajo de `sm` para que la última tarjeta no quede debajo. Tres iconos nuevos en la lista cerrada (`redeem`, `casino`, `groups`). **El botón de abrir regalos no entra**: necesita la ruta de T65. Verificado en un navegador real con `preview.html` + `src/preview/tabs.tsx` (borrados al terminar) a **390×844** y **1280×800**: en móvil la barra queda al pie con «Deseos · Sorteo · Miembros» y el activo en color, y en escritorio es la fila con la pastilla activa pegada al contenido. `tsc` limpio, **179 tests**, `build` verde. |
| 2026-12-14 | **T73 cerrado por el motor y por la puerta del servidor, no por el sorteo en pantalla.** El motor que había aceptaba ciclos disjuntos y los llamaba «cadena cerrada», que es justo lo que §5.4 prohíbe: se reescribe con una capa = un ciclo único, caída a emparejamiento con `warnings:['multiple_cycles']`, diagnóstico por persona con la exclusión culpable y búsqueda del conjunto mínimo que restaura la solución, y las aristas fijas reservadas por capa para que ninguna se repita entre pasadas. Medido: **21 pruebas** (incluye oráculo por fuerza bruta sobre n=5 — 9 veredictos «ciclo», 2 «emparejamiento», 5 imposibles reales) y 30 miembros en **0,81 ms** de mediana. La pestaña que `visibleTabs` anunciaba en topología `directed` **no la pintaba nadie**: `GroupView` monta ahora `AssociationsPanel` con `useAssociations` (hook por encima de los guards) y el panel esconde formularios y borrado a quien no administra. Reglas nuevas para `groups/{gid}/teams` y `groups/{gid}/associations` (lee todo el grupo, escribe dueño/admin, forma fijada: miembros del grupo, `spendMode` y `mode` conocidos, `active` booleano, sin auto-asociación) con **12 casos** en `verify-rules.mjs`: **197/197 en el emulador** (Firestore + Auth, `RULES_EMULATOR=1`). `tsc` limpio y **246 pruebas** en el árbol. Lo que no está: **no hay commit ni despliegue** —las reglas de `teams`/`associations` no están publicadas, así que en producción esas escrituras siguen denegadas—, `budgets` no tiene rama porque ningún cliente lo escribe todavía, y el paseo de dos cuentas sigue sin hacer. |
| 2026-12-14 | **T69–T73, cerrado y publicado de una pasada.** El lote financiero se termina y se sube: esquema v2 con sus cinco presets y `validateSettings` rechazando las diez combinaciones imposibles; `finance.ts` como motor puro (reparto exacto con céntimo residual determinista, escalado N/M, clave contable y saldos asignado/comprado/reservado/real/proyectado más freno agregado); todas las transiciones de dinero en `runTransaction` + `recordFinancialTransition` con `revision` y evento de ledger inmutable, reversión `bought→reserved` con importes fijados y auditoría; pestaña Gastos solo con dinero y respetando la ceguera del destinatario; y el motor de asociaciones reescrito (una cadena por capa, nunca ciclos disjuntos como «cadena cerrada», caída a emparejamiento con aviso, diagnóstico por persona con la exclusión culpable, conjunto mínimo que restaura la solución, aristas manuales reservadas por capa). La pestaña de asociaciones que `visibleTabs` anunciaba **no la pintaba nadie**: ahora monta el panel, es solo-lectura para quien no administra y expone el sorteo (unidades, destinos, cerrado/abierto, re-sorteo que solo reemplaza lo sorteado, fallo por persona). Reglas: `teams` y `associations` no tenían rama (Firestore denegaba toda escritura) y llegan con 12 casos. Medido: `tsc` exit 0, **246 pruebas** en 24 ficheros, motor de asociaciones con **21 pruebas** y oráculo por fuerza bruta (9 ciclo / 2 emparejamiento / 5 imposibles), 30 miembros en **0,81 ms**, reglas **197/197 en emulador y 197/197 contra el ruleset ya desplegado**, commit `0bcbf7e` subido a `main` y **el mismo bundle (`index-Ds0BwCwO.js`) sirviéndose en las dos URLs** con los marcadores `drawCulprits` y `per_relation_fixed`. Lo que no cubre: el paseo de dos cuentas en dispositivo real. |
| 2026-12-14 | **El precio deja de ser un dato del grupo y pasa a ser un dato del comprador, según la modalidad.** El dueño lo pidió así: «si es una a una la relación el precio no debería ser visible nada más que por el que regala; si es varios a uno sí, para poder gestionar los precios». Hasta hoy `redactFor` solo apartaba al destinatario, así que en un amigo invisible cualquiera veía lo que otro se gastaba. `src/lib/audience.ts` decide ahora por topología: `one_to_one` → solo el comprador, quien ya marcó `boughtByUid` o el giver que el sorteo asignó; `many_to_one`, `all_to_all` y `directed` → el grupo, que es lo que permite repartir un bote. El destinatario no lo ve nunca, ni siendo admin. La redacción **nula los importes y conserva el estado y los compradores**: «reservado» no es un precio y ocultarlo haría que la tarjeta mintiera. En la pestaña de gastos, uno a uno deja a cada miembro con su propia línea y el admin con el tablero entero. Y el checklist de «quién puede verlo» de un deseo secreto ofrece a los **co-grantes** de esa persona (los que el sorteo le asignó), manteniendo a quien ya estaba elegido; antes del sorteo, el grupo entero. Medido: **15 pruebas nuevas** (política, redacción, mapa de co-grantes y candidatos), `tsc` exit 0, **261 pruebas** en 25 ficheros y `build` verde. Sin cambio de reglas: esto es lo que pinta la interfaz; el reparto de `private/state` por topología sigue siendo una tarjeta aparte, porque Firestore autoriza documentos, no campos. |
| 2026-12-14 | **La barra inferior del grupo deja de flotar sobre un hueco y se integra en el canto de la pantalla.** El dueño la miró en el móvil y lo dijo tal cual: «se ve como un hueco abajo por el que se ve la pantalla atrás», iba estrecha, y las esquinas las quería «al revés, como redondeado pero hacia la pantalla, una rampa hacia arriba». Dos causas, las dos de CSS: el `bg-surface/95` con `backdrop-blur` dejaba pasar el 5% del tablero justo por el borde inferior, y la barra medía 51,5 px con iconos de 20 px. Ahora es opaca (`bg-surface` en móvil, el blur solo se queda en la fila de escritorio, que sí va sobre contenido), mide **73,5 px** y los iconos pasan a **24 px** con `py-2.5` y `gap-1`, así que cada pestaña tiene ~96 px de ancho y el pulgar no toca el canto. Las esquinas de arriba ya no se recortan: dos SVG de 14 px —relleno `text-surface` y arco `stroke-border`, los mismos tokens que la barra— suben el borde desde el canto hasta la línea superior, y `sm:hidden` los esconde porque en escritorio la navegación sigue siendo la pastilla sticky bajo la cabecera. `Shell` pasa de `pb-24` a `pb-28` para que la última tarjeta no quede bajo la rampa, y en ajustes, en la ficha del miembro y con el grupo cerrado la barra sigue sin pintarse: son rutas con su propio camino de vuelta (T68), no pestañas. Medido en un banco de pruebas en Chromium (`preview.html` + `src/preview/*`, borrados al terminar) a **390×844** con `deviceScaleFactor` 2 y a **1280×800**: fondo `rgb(255, 255, 255)` sin transparencia, la barra llega al borde inferior con **34 px** de `safe-area-inset-bottom` simulados sin dejar ninguna franja, y las dos esquinas se comprueban ampliadas a 7× y 8×. `tsc` exit 0, **261 pruebas** en 25 ficheros, `build` verde. Nada de reglas, datos ni despliegue: es la forma de la barra y el aire de sus iconos. |
| 2026-12-14 | **El hueco de debajo de la barra no era la barra: era el `transform` de la animación de entrada.** El dueño insistió («sigue habiendo un hueco debajo», «mira a ver si es que hay un margen o algo que se ha quedado en la página») y tenía razón en las dos cosas: el hueco existe y lo deja un margen que no pinta el menú. Reproducido en un banco (`navgap.html` + `src/preview/navGap.tsx`, borrados al terminar): con la barra montada dentro del envoltorio que lleva `group-enter-left`, su `navBottom` es **1385 px** con una ventana de 844 — la barra se ancla al **contenido**, no a la pantalla. Medido con la animación ya terminada (`Animation.finish()`): el `transform` del envoltorio se queda en `matrix(1, 0, 0, 1, 0, 0)`, una identidad, porque `animation-fill-mode: both` la mantiene aplicada; y **cualquier `transform` distinto de `none` convierte ese elemento en el bloque contenedor de `position: fixed`** (CSS Transforms §3). O sea que `fixed inset-x-0 bottom-0` se resolvía contra la caja del contenido: en un tablero corto, la barra queda por encima del canto con la página viéndose debajo (el hueco), y en uno más largo que la pantalla se va fuera por abajo. Quitando la clase, el transform vuelve a `none` y la barra salta a 844. Arreglado en dos capas, porque una sola deja el fallo a medias: la animación pasa a **dos envoltorios que no contienen nada `fixed`** (el bloque del título y el cuerpo; la barra y los diálogos son hermanos, nunca descendientes) y además la clase **se retira por estado a los 280 ms** (`MOTION_MS`, la animación dura 220), así que ninguna transform sobrevive a la transición — eso protege también a las hojas, que **no** van por portal (`Sheet.tsx`), y la barra queda fuera de los envoltorios animados, así que ni se mueve durante los 220 ms. De paso, el activo de la barra deja de distinguirse solo por el tono: en el móvil es **el naranja de la marca** (`text-primary` sobre `bg-primary-soft`, medido `rgb(201, 63, 34)`), como pidió el dueño; en escritorio sigue la pastilla oscura que manda el token `tab-active`. `tsc` exit 0, **261 pruebas** en 25 ficheros, `build` verde; la geometría comprobada en Chromium a 390×844 (barra en el canto, corners a 7×) y la fila sticky en 1280×800. |
| 2026-12-14 | **La barra del móvil se queda en iconos.** El dueño la vio bien de forma pero ancha y con demasiado aire: «en la versión de móvil yo creo que solo iconos, para que no quede tan ancho», y preguntó si el texto debe salir al pulsar o quedarse solo para accesibilidad. Se elige lo segundo: la etiqueta de cada pestaña pasa a `sr-only` (sigue en el árbol de accesibilidad, así que el botón conserva su nombre; `hidden` lo habría sacado también para el lector de pantalla en móvil) y vuelve a verse desde `sm`, donde la fila mantiene icono + texto como manda el token `tab-active`. El óvalo del activo deja de ocupar la pestaña entera y se pega al glifo (`size-11`, 44 px), que era justo lo que se veía como losa. La barra baja de **73,5 a 51 px** (medido en Chromium a 390×844 con `deviceScaleFactor` 2: `nav.height` 51, borde inferior en 844 = `innerHeight`, glifo activo 44 px frente a una pestaña de 95), el color sigue siendo el naranja de marca sobre `primary-soft`, y el estado se apoya en color **y** forma para no depender del color solo. Verificado en el árbol de accesibilidad (`Accessibility.getFullAXTree`): los cuatro botones siguen llamándose Wishes, Draw, Expenses y Members, y el `nav` «Group sections». En escritorio, medida de control: 46 px, `sticky`, pill activa `rgb(27, 42, 47)` con texto visible. `tsc` exit 0, **261 pruebas**, `build` verde. |
| 2026-12-14 | **Margen bajo los iconos de la barra, medido sobre la captura del dueño.** Con la barra en solo iconos llegó la foto de su móvil (Android, WebAPK de Chrome: 1060×2376 = 390×873 CSS, factor 2,72) y el detalle que él describió —«un poco más de margen abajo opaco, porque se ve algo justo»—: muestreando el JPEG, el óvalo activo acababa en la fila 2306 y el blanco de la barra en la 2308, o sea **el icono tocaba el canto**; el `env(safe-area-inset-bottom)` de ese dispositivo vale **0** (la barra de gestos de Android queda fuera del web view, pintada con el `theme-color`), así que el `pb-[env(safe-area-inset-bottom)]` no aportaba nada y la barra quedaba en 51 px con 0 px por debajo. Ahora es `pb-[calc(env(safe-area-inset-bottom)_+_0.5rem)]`: 8 px medidos bajo el óvalo (7 px encima, 6 de padding más el borde) y **59 px** de barra, con el borde inferior en `innerHeight` y la regla presente en el CSS construido (`padding-bottom:calc(env(safe-area-inset-bottom) + .5rem)`). Sobre un iPhone el inset de 34 px se sigue sumando en vez de sustituirse. `tsc` exit 0, **261 pruebas**, `build` verde. |
| 2026-12-16 | **T76: la barra y los gastos, atados a lo que la modalidad del grupo permite.** Cinco cosas del dueño, todas del mismo tipo: la interfaz ofrecía lo que el modo no usa y los gastos no contestaban a la pregunta. **Icono:** la pestaña de asociaciones deja el glifo de compartir (`share`, que es el de invitar) por una **mano tendida** — el `partner_exchange` que pidió el dueño no existe en la fuente que usamos: medido con la `woff2` de `@fontsource/material-icons` en Chromium, se pinta como palabra (384 px frente a 24 de un glifo), es de Material Symbols. **Interruptor:** `settings.enableAssociations`, encendido en `custom` y apagado en el resto, y `normalizeSettings` lo fuerza a `false` fuera de `directed` (sin aristas no hay subgrupo al que apuntar); apagarlo quita la pestaña y un enlace viejo cae en deseos. Sin reglas que desplegar: `settingsValid()` deja pasar claves desconocidas a propósito. **Mi lista:** el glifo de persona suelto junto al título pasa a botón con etiqueta «Ver mi lista» al lado de «Añadir un deseo» (`member.openMine` muere). **Gastos:** `summarizeMyExpenses()` (puro, 4 casos) da comprado, comprometido, presupuesto y restante, más lo que lleva el resto y mis regalos; **lo gastado en mí no aparece** (ni siendo admin) y **lo de los demás solo cuando la modalidad comparte precios**; una parte ilegible no suma cero (se avisa de que el total es parcial) y el desglose por regla queda plegado en un `<details>`. **Miembros y barra:** el roster es una herramienta — se ve donde el miembro elige a quién regala o lee los subgrupos, y en un sorteo uno-a-uno se queda para los admins —, así que «Salir del grupo» se muda a `LeaveGroupCard.tsx` y se pinta también en ajustes, y si solo queda **una sección** la barra no se dibuja. `visibleTabs`/`resolveTab` reciben el `viewer` con `isAdmin` por defecto `false`. Medido: `tsc` limpio, **269 pruebas**, `build` verde y las dos superficies vistas en Chromium a 390×844 y 1280×800 con un banco borrado al terminar; el paseo con dos cuentas sigue sin hacer. |
| 2026-12-16 | **T77: la lista negra, en el tablero.** El dueño: «en la parte de deseos se pudiera ver lo que no quieren que se les regale… ahora mismo solo puedo ver eso si me meto en la lista de alguien», y pidió un botón que cambie la vista, con la idea de iterar según cómo se vea. El dato ya era del grupo (`Member.avoid`: lo lee cualquiera, lo escribe su dueño), así que no hay reglas ni escrituras nuevas: falta era la vista. El tablero de deseos gana un conmutador **«Sus deseos / No regalar»** (dos botones con `aria-pressed`, a ancho completo en el móvil y del tamaño del texto desde `sm`), y `AvoidBoard` (`src/components/AvoidBoard.tsx`, presentacional) pinta una tarjeta por persona con sus términos como chips, «Editar la mía» en la propia y un hueco dicho en voz alta donde no hay nada. Medido: `tsc` limpio, **269 pruebas**, `build` verde y las dos vistas en Chromium a **390×844** y **1280×800** con el banco borrado al terminar (el cambio de vista pulsado, no solo montado), y de paso dos retoques que la captura de escritorio pidió: el conmutador deja de estirarse a lo ancho y las tarjetas pasan a dos columnas desde `sm`. Es una primera versión a propósito: si en el teléfono estorba, se cambia por chips bajo cada nombre y se borra el botón. |
| 2026-12-16 | **T79 + T80: el Registro del grupo, y el enlace como píldora.** El Registro (`groups/{gid}/events`, append-only) entra con los hechos del grupo — creado, renombrado, reglas, entradas, salidas, expulsiones, roles y sorteo — dentro de la pestaña de Miembros con el mismo conmutador que el tablero de deseos; los hechos de un regalo quedan para su propia ruta, porque un evento de compra en la colección del grupo lo leería el destinatario. Tres cosas se midieron en lugar de suponerse: una rama `getAfter` en la regla devolvía `permission-denied` (se evalúa con avaricia y un documento ausente la convierte en error), así que la línea del alta y la del grupo recién creado se escriben **después** de su batch, cuando `isMember` ya contesta que sí; `allow delete: if governs(gid)` dejaba al dueño borrar líneas sueltas, así que el borrado queda prohibido del todo y la cascada del grupo **no toca** el registro (precio declarado: eventos ilegibles para siempre); y la primera verificación de reglas que corrí **fue contra el proyecto real** por no poner `RULES_EMULATOR=1` — ver nota aparte. De paso, el enlace de un deseo pasa de URL cruda a **píldora con su dominio** (`domainOf` + `LinkPill`): una URL pegada no tiene espacios, así que no se parte y se lleva por delante la tarjeta; la píldora es visual dentro de la tarjeta (que es un `<button>`, y un `<a>` dentro no es HTML válido) y **es el enlace** en la hoja. Y la clase de fallo que pedía atajar el dueño: un hijo de flex sin `min-w-0` no encoge, así que `truncate` no truncaba — corregido en la tarjeta, en los compradores, en los equipos y en el reparto. La foto del tablero se leía una sola vez por sesión y se marcaba como leída antes de saber la respuesta: ahora reintenta una vez. `tsc` limpio, **279 pruebas**, `build` verde, suite de reglas **verde en el emulador local** y las dos superficies medidas a 390×844 y 1280×800 (sin desbordes). |
| 2026-12-17 | **T79 corregido: el Registro se deriva, y solo se guarda lo que no tiene fecha en ningún sitio.** El dueño: «en Miembros el registro no funciona bien, dice que no ha podido cargarlo… recuerda que no había una tabla como tal, sino lecturas agregadas de los datos almacenados ordenados por fecha; como mucho, si algunas cosas no persisten, tiene sentido guardarlo mínimamente pero sin duplicar muchos datos». Las dos cosas eran verdad. La lectura fallaba en producción porque el Registro dependía de que la release de reglas de la colección hubiera llegado; y el suplemento era más grande de lo pedido. Ahora se derivan seis hechos de los documentos que ya los cuentan (`createdAt` del grupo y del deseo, `joinedAt`, `leftAt`, `boughtAt` con su importe) y se guardan solo los cinco que no tienen fecha en ningún sitio (reglas, renombrado, roles, expulsión, sorteo). Un hecho, una fuente: sin líneas repetidas, sin tabla paralela, y **el registro se lee entero aunque la colección no esté** — si falta, lo dice en una línea discreta en vez de enseñar un error. Las compras, además, solo pueden venir de ahí: su precio vive en el espacio del comprador y el destinatario no lo lee. Y las escrituras del suplemento ya **no van dentro del batch de la acción**: con la versión anterior, un ruleset sin la colección hacía fallar guardar las reglas, salir del grupo, expulsar o sortear (una mina que no llegó a pisarse porque nadie tocó esas pantallas). `tsc` limpio, **283 pruebas** (4 nuevas de la derivación, incluida la que comprueba que nunca se le enseña al que mira lo gastado en él), `build` verde, y la lista compuesta mirada a 390×844. |
| 2026-12-17 | **T81 + T82: el símbolo del deseo, una sola miniatura, el «+» de la lista negra y las categorías.** Cuatro cosas del dueño y la primera era un fallo de verdad: «en la miniatura de la lista de deseos no se ve la imagen, solo las iniciales» — `MemberPage` **nunca recibía `customImages`**, así que la foto que se sube desde el móvil (la que vive en `media/photo`, con `imageUrl == 'media'`) caía en las iniciales justo donde se decide qué comprar, mientras el tablero sí la enseñaba; el mismo hueco estaba en las listas de los demás y, de propina, `RevealOverlay` pintaba `<img src={wish.imageUrl}>` crudo, o sea una imagen rota con el marcador. Se arregla con una pieza compartida (`WishThumb`) en la tarjeta, la hoja, la ficha y el revelado, con una sola preferencia: foto → símbolo → iniciales. Y como un deseo sin foto es la mayoría, `imageUrl` puede llevar ahora un **emoji o un icono de Material** (`emoji:🎁`, `icon:home`, en `src/lib/symbols.ts`): 24 y 24 en una rejilla de un toque junto a Galería y Cámara, sin campo nuevo, sin migración y sin release de reglas —`imageUrl` ya era una cadena libre en `create` y en `update`—, con **tres casos nuevos en `verify:rules`** que sujetan justo eso, y un nombre de icono fuera del catálogo tratado como ningún símbolo (la fuente es de ligaduras: un nombre desconocido pinta la palabra). De paso, «Quitar» ahora quita de verdad. En el móvil el campo de la lista negra no encogía (`flex-1` sin `min-w-0`, la clase de fallo de T80) y empujaba una píldora cuyo texto se partía: ahora es un botón cuadrado con un «+». Y la categoría deja de ser texto suelto: 16 chips sugeridos al añadir —escriben su etiqueta, que es lo que la lista enseña y por lo que filtra— y una fila de chips en el tablero con las categorías que el grupo ha escrito de verdad, que esconde a quien no tiene nada en esa categoría en vez de dejar una caja vacía por miembro. Medido: `tsc` limpio, **294 pruebas** (11 nuevas), `build` verde, **`verify:rules` 211/211 en e... [truncated]
| 2026-12-17 | **T83 + T84: las salidas de una reserva, y lo que la tarjeta dice de sí misma.** El dueño reservó un regalo en conjunto, se quiso quitar un momento y «Liberar» **borró a todos** — la regla vaciaba `buyers`, y la única puerta era el reserver o un admin. Ahora el botón es «Quitar mi participación» y se lleva **tu fila**: si quedan filas el regalo sigue reservado (la autoría pasa a la primera que queda, que una reserva no nombra a quien ya no está) y si eras la última vuelve a la lista. De paso, las otras tres puertas que faltaban: el interruptor «solo yo ↔ con más gente» funciona **después** de reservar y en las dos direcciones (cerrarlo no echa a nadie), marcar comprado lo puede hacer **cualquier miembro** y **pregunta el importe real** —con ese total se reparten las partes otra vez en proporción (`rescaleShares`, céntimo exacto), así que lo que costó de menos vuelve a la cuota de cada uno—, y deshacer una compra también lo puede hacer cualquiera, sin motivo obligatorio (el actor queda en el libro). Y la ficha deja de tener dos campos de importe a la vez: uno antes de entrar, otro cuando ya estás dentro. **El hallazgo fue el techo de expresiones**: las cinco ramas nuevas rompieron el amigo invisible sin tocarlo — las reglas de **miembros** dejaron de evaluarse (`maximum of 1000 expressions`) y con ellas volver con un código, el relevo de admin y salir del grupo; el presupuesto es por documento y para todas sus reglas, así que las ramas baratas van ahora **delante** de la cadena larga y el contador de T84 se sacó a su propia colección. Sin `verify:rules` eso llega a producción como «no me deja volver al grupo». **T84**: cada tarjeta dice quién la escribió —blanco para el dueño de la lista, dorado suave con la insignia del autor para lo que añadió otra persona— y el destinatario ve una tarjeta con **cuántos deseos tiene ocultos** (`groups/{gid}/hidden/{uid}`, `increment` en el mismo batch que el alta, borrado en transacción para que una sorpresa vieja sin contador no impida borrarla, y el contador dentro de la cascada del grupo). Medido: `tsc` limpio, **301 pruebas**, `build` verde, **`verify:rules` 232/232 en el emulador local** (21 casos nuevos: la fila que se va y la que queda, el espejo que no puede perder a otro, el interruptor solo del reserver, un miembro que no está en el regalo cerrándolo con su importe, el destinatario fuera, el último en salir devolviendo el regalo, y el contador de ocultos), y las superficies miradas en Chromium a 390×844 y 1280×800 con el banco borrado al terminar. **Las reglas NO están publicadas**: hasta el despliegue, quitarse en conjunto, el interruptor, el importe real y el contador de ocultos los rechaza el servidor. |
| 2026-12-19 | **T92 declarada: modo demo del desarrollador, analizado y sin construir.** A petición del dueño se analiza cómo tener en su cuenta un panel dentro de la app para crear usuarios de prueba, asignarlos a grupos, cambiar de sesión para recorrerlo todo como ellos y crear varios grupos. Lo que manda el proyecto: la identidad son las reglas sobre `request.auth.uid`, así que cambiar de usuario es cambiar de sesión de Auth de verdad; Email/Password ya está activo (lo usa `verify:rules`); App Check está *enforced* en Firestore pero no en Auth; y `technicians/{uid}` (T20) está declarado pero no existe aún en las reglas. `docs/DEMO-MODE.md` deja las cinco opciones evaluadas (recomendada: cuentas reales Email/Password con una app secundaria de Firebase, registro `technicians/{uid}/demoAccounts/{uid}` legible solo por el técnico, `signInWithEmailAndPassword` para entrar como cada cuenta y Google para volver; descartados los datos falsos en cliente y los tokens personalizados con Cloud Functions), el diseño por fases, las reglas mínimas con sus casos negativos, los riesgos —cuota Spark y la línea base de T88, cuentas de Auth acumuladas, aislamiento de los grupos reales— y las cinco decisiones pendientes del dueño. Fila T92 en el registro (`backlog`, depende de T20) y `DEMO-MODE.md` añadido a `PROJECT-CONTEXT.md`. Solo documentación: ningún fichero de `src/` ni de reglas se toca. |
| 2026-12-19 | **T93 declarada: el modo local con emuladores pasa a ser la vía recomendada.** El dueño preguntó si se puede levantar todo en local (Firebase simulado o Docker) para probar sin tocar lo remoto ni contar en las estadísticas. Sí: los emuladores de Auth + Firestore ejecutan el mismo `firestore.rules`, y el repo ya tiene los puertos en `firebase.json` y el script de reglas corriendo contra ellos con `RULES_EMULATOR=1`; falta que la app apunte al emulador (`VITE_USE_EMULATORS=1` en `.env.local`, `connectAuthEmulator`/`connectFirestoreEmulator` solo en DEV, sin App Check), un login Email/Password local —el emulador no soporta el popup de Google—, una lista de «entrar como» y un seed de usuarios y grupos; Java 11+ es el único requisito y Docker no hace falta. Cero lecturas/escrituras en `giftscraft-c7c9e`, cero cuentas en Authentication y T88/T89 sin contaminar. Lo que no cubre (App Check, Google real, service worker, latencia) se sigue mirando en el móvil con el bundle publicado. `DEMO-MODE.md §3.1` actualizado, fila T93 en el registro y T92 queda como opcional para probar la app publicada. Solo documentación. |
| 2026-12-19 | **T93 construida: modo local con emuladores.** La app detecta `VITE_USE_EMULATORS=1` (bandera de build, nunca en el bundle publicado) y se conecta a Auth (`:9099`) y Firestore (`:8080`) del emulador con el mismo `firestore.rules`, sin App Check y sin tocar `giftscraft-c7c9e`. Nuevo `src/lib/emulator.ts` (config + cuentas de prueba en localStorage, con tests), `src/firebase.ts` con proyecto demo `demo-giftscraft` y modo `VITE_EMULATOR_ORIGIN=auto` para proxy/túnel HTTPS de mismo origen (`initializeFirestore` con host+ssl, `connectAuthEmulator` al origen), login Email/Password en `EmulatorLogin` (el emulador no soporta el popup de Google) reutilizado en el enlace de invitación, cuentas recordadas en el dispositivo para volver con un toque, errores de Email/Password traducidos, y `npm run demo:emulators`. `firebase.json` ata Auth y Firestore a `0.0.0.0` para que el móvil en la misma Wi-Fi alcance los emuladores de ULTRON. Verificado en Chromium 390×844 contra los emuladores locales (crear Ana, crear grupo, invitar, entrar como Bruno, unirse con código, cerrar sesión y volver) y por túnel HTTPS con proxy de mismo origen (crear Carlos, Firestore Listen/Write 200). 348 tests, `tsc` y `build` verdes. `verify:rules` no se ha vuelto a correr (solo cambia el host de escucha en `firebase.json`). |
| 2026-12-19 | **Documentado el flujo demo → producción.** Nuevo `docs/WORKFLOW-DEMO-TO-DEPLOY.md` (en referencia en `PROJECT-CONTEXT.md`, `DEMO-MODE.md §3.1` y `DEPLOYMENT.md §3`): qué aísla la demo (`demo-giftscraft`, emuladores, `.env.local` ignorado, cero escrituras en `giftscraft-c7c9e`), ciclo de prueba en ULTRON y en el móvil por Wi-Fi, túnel temporal `*.trycloudflare.com` con sus reglas de uso, y despliegue posterior solo con `npm run release -- AAAA.MM.DD` (tag `v*`); verificado además que sin `VITE_USE_EMULATORS` la app muestra el login de Google normal. Documentación y skill local del agente; sin cambios de código. || 2026-12-20 | **Amigo invisible por colectivos, sorteo secreto y terminología unificada.** «Regalos colectivos» en uno a uno activa el sorteo por colectivos (mínimo 3, explicado en la tarjeta porque con 2 el reparto sería A↔B y no habría azar): el admin crea y reparte colectivos en la pestaña Sorteo, el sorteo empareja colectivos (`drawTeamAssignments`, exclusiones traducidas a pares de colectivos) y cada miembro del colectivo emisor recibe como destinatarios a todos los del colectivo asignado. Nuevo ajuste «Qué regala cada colectivo»: un regalo a cada miembro (`per_member`) o un regalo colectivo único, un present (`collective`) para todo el colectivo; se refleja en la tarjeta de asignación, la revelación y el aviso de la lista de deseos. Las asignaciones salen del documento del grupo a `groups/{gid}/assignments/{giverUid}`: solo las lee su destinatario (ni creador ni admin leen las de otros; verificado en reglas), `assignmentsId` invalida sorteos viejos y desaparece la «Tabla completa». Vocabulario unificado a «colectivo» en toda la interfaz. Verificado: `verify-rules` 291/291, **372 tests**, `tsc`/lint/build verdes; demo local re-sembrada (7 grupos, nuevo «Amigo invisible por colectivos» con 3 colectivos y present activado) y sorteo por colectivos probado en navegador como creadora y como miembro. |
| 2026-12-21 | **T94 construida: aviso de datos antes de entrar.** A petición del dueño, `SignInNotice` (componente compartido, icono `lock`, tres puntos) se muestra en `Login` y en la entrada sin sesión de `JoinInvite`: la cuenta de Google solo sirve para iniciar sesión e identificarte como usuario único, no se usan los datos para otra finalidad, solo se guardan los deseos y el resto se cifrará en una próxima actualización. El texto del cifrado es deliberadamente futuro: el cifrado no existe todavía y queda declarado como T95 (backlog). `login.legal` se ajusta para no contradecir el cuadro. Claves nuevas en `es` y `en`. |
| 2026-12-21 | **T96 construida: Google y email/contraseña en el acceso final.** A petición del dueño, el acceso y la invitación comparten `SignInOptions`: botón de Google como principal y botón secundario que despliega el formulario de email/contraseña (entrar o crear cuenta). En modo demo el botón de Google avisa de que no está disponible y el formulario arranca abierto, conservando las cuentas de prueba recordadas. `EmulatorLogin` desaparece; `AuthProvider` documenta que email/contraseña ya no es solo del emulador (el proveedor Email/Password ya está activo en el proyecto). Mensajes de error de email sin «cuenta de prueba». |
| 2026-12-21 | **T97 construida: barras de progreso en Gastos.** A petición del dueño, además de la barra del presupuesto total: barras por persona del resto del grupo contra su presupuesto (cuando las reglas fijan uno), barras de gasto por destinatario cuando el que mira da a varios, contador con barra cuando hay límite de número de regalos, y barras por persona de deuda pagada/pendiente. Lógica pura en `src/lib/expenseProgress.ts` (`progressOf`, `recipientProgress`, `giftCountProgress`, `debtProgress`) con 9 tests, y `ProgressBar` compartido. De paso se corrige que la pestaña Gastos no cargaba los estados de los deseos en grupos sin presupuesto ni tope (las cifras salían a cero): `eagerWishStates` incluye la pestaña Gastos. Verificado en la demo local (Pepe en Regalo de Reyes y Cumpleaños de Eva). |
| 2026-12-21 | **T98 construida: asistente visual de creación de grupo.** A petición del dueño, la creación pasa a tres pantallas (Modalidad, Configuración, Resumen). Modalidad: cinco tarjetas con escena SVG animada por preset y botón «Más información» que abre un cuadro con la escena y las reglas reales (`RulesSummary`). Configuración: nombre y tarjetas visuales para la opción que define el grupo (uno a uno o por colectivos en Amigo invisible; sistema de regalo en Personalizado); ningún preset desaparece de la oferta (el formulario anterior solo listaba tres). Resumen: escena, nombre y reglas resultantes antes de crear. `PresetScene` es un SVG + CSS puro (animaciones `ps-*`, desactivadas con `prefers-reduced-motion`) y se reutiliza en el modal de Reglas del grupo. `createGroup` acepta ahora un `settings` parcial para aplicar lo elegido. |
| 2026-12-21 | **T99 construida: menos confusión entre colectivos y sorteo individual.** En uno a uno con colectivos, el sorteo se titula «Sorteo por colectivos», su ayuda y las exclusiones hablan de colectivos, el interruptor de reglas se llama «Sorteo por colectivos» (no «Regalos colectivos») y se ocultan los campos que no aplican (límite de regalos por persona y compradores por regalo). El resumen de reglas explica el reparto por colectivos y la modalidad de regalo en vez de la cadena individual. En Personalizado dirigido la pestaña «Colectivos y asociaciones» pasa a «Reparto dirigido» con subtítulo, y cuando las asociaciones están activas ya no se muestra también la pestaña del sorteo individual: el sorteo dirigido es el único. |
| 2026-12-21 | **T100 construida: icono de la app (dos estados) y paleta de los iconos.** Se añaden los dos artes del dueño recortados con fondo transparente (`public/icons/mark-256.png` bloque C de antes y `gift-256.png` regalo con lazo de después) más los iconos PWA/favicon (192/512), maskable sobre azul tinta y apple-touch 180 sobre crema. `BrandMark` elige variante según el sitio: `mark` en la cabecera y en la carga inicial (que además flota suavemente, sin animación si el sistema pide movimiento reducido), `gift` en acceso e invitación. La paleta del tema, `DESIGN.md`, `theme-color` y el manifest pasan a rojo del lazo `#D7262E`, azul tinta `#2D3854`, oro tostado `#D4A85A` y crema `#FAF4E8`. |
| 2026-12-23 | **T88 cerrada: base limpia de Firestore 19–23 dic medida y documentada.** Con las capturas de la consola del dueño (7 días y 24 h; guardadas en `docs/measurements/2026-12-23/`) se separa la ventana limpia (19–23 dic, build único `v2026.12.18.1`, sin tags ni deploys después del 18: solo runs de CI en `main`) de los días contaminados 17–18 (limpieza de pruebas + deploy). Uso normal: ≈4.000 lecturas/día (≈18.500 en 4,6 días; pico ~5.750), ~14 escrituras/día, 0 borrados; corte de 24 h: 2.300 lecturas, 14 escrituras, 0 borrados; ≈8 % de la cuota gratuita diaria de lecturas. Reglas: 39.000 autorizaciones, 3.100 rechazos y 75 errores en 7 días, con rechazos/errores solo el 17–18 y pegados a cero desde el 19. Suscripciones: máximo 110 listeners y 5 conexiones, estables sin crecimiento. Veredicto: consumo mínimo; la caché pasa a T89 (`ready`) como optimización de reaperturas en caliente. `MEASUREMENT-PLAN.md §9`, filas T88/T89 actualizadas; sigue pendiente la limpieza de los datos de prueba `prueba` del 16 dic. |
| 2026-12-23 | **T105 (fase 1): la entrega de regalos ya se puede abrir en la demo.** Se implementa el diseño consolidado de `docs/specs/amigo-invisible-celebracion.md` —que gana la ruta y el estado frente a `GIFT-REVEAL-MODE.md`: un único `groups/{gid}/state/ceremony` público escuchado por todos en vez de `reveal/state`. Tarjeta «Entrega de regalos» en Miembros para iniciar (cualquier miembro; quien inicia queda como gestor y elige abridor), pestaña dinámica «Entrega» solo mientras está activa, vistas de gestor / abridor / espectador, marcar regalos abiertos, añadir regalo sorpresa, cambiar de abridor y finalizar. En Reyes los regalos salen de los deseos comprados o reservados del abridor y se ve el título al abrirse (el gestor los ve todos); en amigo invisible el documento no lleva títulos ni autores, solo cuenta y apuesta final con candidatos. `state/ceremony` tiene reglas propias (lectura para miembros; crear/actualizar gestor, admin o abridor; forma validada). **Pendiente declarado:** congelación de escrituras del grupo durante la ceremonia, subdocumentos privados por regalo (en Reyes el título viaja en el documento público), veredicto de las apuestas (la conjetura se guarda sin corregir) y casos nuevos en `verify-rules`; fase 2 de revelación y archivo sin tocar. `tsc` limpio, 399 tests, build verde; probado en la demo local como Bruno y Ana (iniciar, abrir, desmarcar y ver la apuesta); sin commitear ni desplegar. |
| 2026-12-23 | **T105 ajustado tras la revisión del dueño.** (1) La conjetura de quien abre ya no exige que quien abre la pulse en su móvil: cualquier miembro que esté mirando la partida puede marcar (o cambiar) la apuesta, en Reyes regalo a regalo y en amigo invisible la apuesta final; las reglas permiten esa actualización sin dejar tocar turno, abridor, modo ni número de regalos. (2) La pestaña dinámica «Entrega» lleva un punto verde y las tarjetas de «Tus grupos» muestran una insignia verde «Abriendo regalos» y enlazan directamente a la entrega cuando hay ceremonia activa (un listener por grupo en el tablero). Probado en la demo como Bruno (gestor) y Pepe (miembro): Pepe cambia la apuesta de Ana y ve la insignia en su lista de grupos. |
| 2026-12-23 | **T105 segunda pasada + T106 (fecha de apertura).** Ceremonia: subdocumentos privados `state/ceremony/private/{giftId}` con `fromId` y título (los leen autor y owner/admin; no el gestor), creados al iniciar y al cambiar de abridor; veredicto de la apuesta en Reyes contra el subdoc privado (`correct` + `giverId`, badge Acertado/Fallado y nombre real; cambiar la apuesta limpia el veredicto); «Pasar la gestión» a otro miembro; reglas: el abridor ya no puede cerrar ni cambiar turno, cualquier miembro solo puede marcar aperturas/apuestas sin tocar turno/abridor/modo/número de regalos; barra de progreso y botón «Abrir» para el abridor; el gestor ve títulos y el abridor solo al abrir. T106: `settings.openingAt` editable en Configuración (`datetime-local`, con botón para quitarla) y banner recordatorio en Deseos con icono `card_giftcard` («Los regalos se abrirán el …», «¡Ya es el día!», o verde si está en directo); no bloquea abrir antes desde Miembros. Probado en la demo como Bruno: banner de fecha, ceremonia con privado de `w3-lampara`, apuesta a Eva → «Fallado · era Bruno». 401 tests, `tsc` y build verdes; sin desplegar ni commitear. |
| 2026-12-23 | **T105 tercera pasada: modo explícito y AI más usable; mensajes sin Firebase.** Nuevo ajuste `settings.ceremonyMode` (Automático / Regalo de Reyes / Amigo invisible) en Configuración del grupo; al guardar un cambio con ceremonia activa pide confirmación y la cierra. En amigo invisible, el abridor o el gestor tienen «¿Ya abriste todos? Pasar a adivinar» y el gestor ve «Marcar siguiente paquete». Se quita la jerga de Firebase/Firestore de los mensajes de error (`state.loadFailed`, `error.network`, avisos de reglas): ahora dicen «Hubo un problema…». 402 tests, `tsc` y build verdes; demo re-servida; sin commitear ni desplegar. |
| 2026-12-23 | **T105 fase 2 parcial: regalos revelados y archivo de grupo.** Al cerrar la ceremonia se completan los autores que falten en Reyes (leyendo los subdocs privados), se marcan los privados con `revealed: true` (reglas admiten la clave) y Deseos muestra la sección «Regalos revelados» con título, para quién es, de quién y el resultado de la apuesta; en amigo invisible se enseña la apuesta final. Se añade `archived`/`archivedAt`/`archivedBy` al grupo (regla de actualización de owner/admin actualizada), badge «Archivado» en Tus grupos, tarjeta Archivar/Desarchivar en Configuración y bloqueo del inicio de ceremonia si está archivado. Probado en la demo: cerrar Regalo de Reyes enseña «Lámpara de mesa nórdica · Para Ana · de Bruno · Fallado · era Bruno»; archivar/desarchivar funciona. **Pendiente:** congelación real de escrituras de un grupo archivado en todas las ramas de reglas, casos nuevos en `verify-rules`, veredicto/contador en amigo invisible y fase 3 (borrado). 402 tests, `tsc` y build verdes; sin commitear ni desplegar. |
| 2026-12-23 | **T105: botón «Siguiente» con elección o ruleta al terminar cada turno.** Cuando el abridor termina (todos los regalos abiertos), el abridor o el gestor ven «Siguiente»: se abre una hoja con ruleta «Al azar» (nombres rotando con anillo giratorio y aterrizaje) o lista para elegir a mano entre el resto de miembros (sin el gestor ni quien acaba de abrir). El siguiente recibe sus regalos y los privados nuevos. Probado en la demo: tras abrir la lámpara, la ruleta eligió a Dani y el turno cambió. 402 tests, `tsc` y build verdes; demo con Ana abierta y «Siguiente» listo; sin commitear ni desplegar. |
| 2026-12-23 | **T105: contador y veredicto en amigo invisible; confeti en la ceremonia.** Al iniciar una entrega en amigo invisible el gestor fija el número de regalos (contador real, genéricos sin título) y se conserva al cambiar de abridor; el regalante (según su asignación secreta) confirma «Sí, acertó / No, falló» (`aiFinalCorrect`, regla y validación añadidas) y se muestra a todos. Confeti al abrir un regalo, al cerrar y al pasar de turno; validCeremony bloquea ceremonia activa en grupo archivado. Probado en «Amigo invisible — ya sorteado» (contador 2, apuesta final, Eva vio la pregunta). 402 tests, `tsc` y build verdes; sin commitear ni desplegar. |
| 2026-12-23 | **T105/T106: cabecera a ancho completo, confeti desde el botón, turnos ya abiertos y Entrega en reposo.** La barra de progreso ocupa todo el ancho de la tarjeta y el contador queda centrado. El confeti sale del botón pulsado solo al elegir manualmente al siguiente abridor o al acertar una apuesta (no en la ruleta, al abrir ni al cerrar). `playedUids` se persiste en `state/ceremony` (regla validada): la cabecera muestra «Ya han abierto: …», la lista de Siguiente marca «Ya ha abierto» con confirmación para repetir y la ruleta excluye a los ya abiertos mientras haya pendientes. La pestaña Entrega está siempre disponible: en reposo (CeremonyIdle) enseña fecha/hora completa, «Todavía no está iniciada» y accesos a Miembros y regalos revelados; en Deseos el recordatorio solo sale con ≤2 días o el día, compacto y con «Ver más información». 402 tests, `tsc` y build verdes. |
| 2026-12-23 | **T102 construida: los colectivos también se ven en los deseos.** El dueño lo vio en la demo: en «Amigo invisible por colectivos» las listas de otro equipo se leían como si Bruno regalara a varias personas sueltas, y en «Intercambio entre colectivos» el reparto dirigido no aparecía al lado de las listas. En amigo invisible por colectivos la pestaña Deseos abre con una tarjeta de tu colectivo y a quién regaláis (`Colectivo Rojo → Colectivo Verde`), explica si toca un regalo por miembro o un present colectivo y agrupa las listas asignadas bajo «Listas de {colectivo}» con la etiqueta del equipo en cada persona; la tarjeta de revelación habla de colectivos («Tu colectivo regala a …»). En Personalizado dirigido la lista de deseos muestra «Tu reparto dirigido» con lo que regala tu equipo y lo que regalas tú, con etiquetas de equipo, y el resumen de reglas describe el reparto dirigido en vez de «todos a todos». La lógica vive en `src/lib/collectiveMode.ts` con pruebas. `tsc` limpio, 391 tests, build verde; comprobado como Bruno en ambos grupos. No cambia el comportamiento: en amigo invisible por colectivos solo se regala de colectivo a colectivo; para regalar persona a persona se usa Amigo invisible sin colectivos o Personalizado dirigido. |
| 2026-12-23 | **T103 construida: el contorno negro vuelve al icono del regalo y el lazo entra en los grupos.** El arte original (`attachments/9477.jpg`) tenía el contorno negro fundido con el fondo negro; el recorte anterior lo había borrado. Se regenera el recorte manteniendo un anillo de contorno de 19 px alrededor del arte (fondo transparente) y de ahí salen `gift-256`, `icon-192`, `icon-512`, `maskable-512` y `apple-touch-icon`. La cabecera usa el icono del lazo dentro de un grupo (Deseos, Sorteo, Gastos, Miembros, salas) y mantiene el bloque C en el inicio y la carga. |
| 2026-12-23 | **T104 construida: colectivos coherentes en los dos sentidos.** `drawTeamAssignments` recibe `giftMode`: en `per_member` empareja colectivos y dentro de cada pareja asigna a cada persona una persona concreta del otro colectivo (varias al mismo destino si el emisor es más grande; alguna cubre dos si es más pequeño), y cada uno ve solo la lista de su persona; en `collective` todos los miembros ven todas las listas del destino (un solo regalo tipo bolsa ciega). Nueva sala del colectivo (`groups/{gid}/teams/{teamId}/messages`, reglas solo para miembros, pantalla `TeamRoom` en `#/g/<id>/team/<teamId>/room`) y enlace desde la tarjeta de colectivo y del reparto dirigido. El sorteo dirigido de `AssociationsPanel` pasa a usar solo los colectivos (más personas sin colectivo), de modo que dos equipos se intercambian sin aristas individuales; copias y resumen de reglas actualizados. `tsc` limpio, 393 tests, build verde; verificado en la demo con Bruno. |
| 2026-12-23 | **T101 construida: la página deja de hacer zoom.** El dueño lo vio en la demo: «parece que puedo hacer zoom en la página entonces pierde un poco la funcionalidad de la aplicación». Era el zoom del navegador: la app no lo bloqueaba y, al ampliar la página, la cabecera pegajosa y la barra fija quedan fuera de la pantalla. Se fija con `touch-action: pan-x pan-y` en `html, body` (`src/styles/app.css`), que bloquea pinza y doble toque en Chrome, Firefox y iOS Safari 13+ —que ya ignora `user-scalable=no`— y mantiene el desplazamiento vertical y horizontal y las hojas. No se toca el meta viewport para no incumplir la auditoría de accesibilidad de Lighthouse. `tsc` limpio, 383 tests y build de demo verdes; comprobado en Chromium a 390×844. |
| 2026-12-26 | **T107 construida: pestaña Revelación con puntuación de los regalos.** Al cerrar la entrega aparece una pestaña dinámica «Revelación» (icono `emoji_events`) que puntúa todos los turnos jugados, no solo el último: `state/ceremony` guarda un `history` con cada turno (abridor, regalos, apuesta final en AI) y los turnos anteriores ya no se pierden al cambiar de abridor. La clasificación ordena por **porcentaje de acierto** —«el que falle menos», no el que más regalos recibe— y desempata por fallos, aciertos, intentos y nombre; hay un interruptor «Puntuar por equipos» cuando el grupo tiene colectivos y suma los intentos de sus miembros. Cada regalo se puede marcar como **sorpresa** (los añadidos en la entrega ya lo son), añadir regalos sorpresa no listados con destinatario y varios regalantes, y marcar el veredicto «Acertó/Falló»; en Reyes se acepta que varios compradores regalen a la vez (basta acertar con uno) y en AI se puntúa la apuesta final y las sorpresas. Gestionan la puntuación el gestor de la ceremonia, quien abre o un admin; los **premios de ganador y perdedor** (texto libre, p. ej. «un regalo extra» / «comprar el regalón de Reyes») solo los cambia un admin/owner, con regla propia. Al marcar acierto/fallo salta un `+1` con confeti o un `−1` rojo (CSS puro, respeta `prefers-reduced-motion`). Reglas: `history`, `prizes` y `revealByTeams` admitidos en `validCeremony`, premios protegidos para no-admins, 310/310 en verify-rules. `tsc` limpio, 412 tests, build verde; probado en la demo local como Bruno (admin/gestor) y Pepe (miembro solo lectura), en escritorio y a 390×844. |
| 2026-12-26 | **T107 corregida: la puntuación va dentro de Entrega, no en una pestaña aparte.** El dueño aclaró que no quería una pestaña más: la clasificación vive en la misma pestaña Entrega con un interruptor arriba, como el tablero de Deseos —«Entrega en directo / Puntuación»—; al cerrar la entrega la vista abre directamente en Puntuación y durante la entrega se puede mirar la clasificación en directo (solo lectura mientras se abre; se puntúa con las apuestas y veredictos de la ceremonia). Se retira la pestaña Revelación del router, la barra y las etiquetas; los premios se renombran como «Trofeo y castigo» (trofeo/premio del ganador, castigo/premio del perdedor). `tsc` limpio, 412 tests, build verde. |
| 2026-12-27 | **T109 construida: arreglos de la entrega en vivo antes de desplegar.** El dueño reportó que al cambiar abridor/gestor en el mismo móvil los regalos se veían como «aún sin abrir» (sin títulos) y no dejaba abrir hasta cambiar uno de los dos roles; y que el gestor no podía abrir su propio turno. Se corrige `seesAllTitles` para incluir gestor, abridor y admin; se permite elegir al gestor como abridor en Miembros, «Cambiar de abridor» y «Siguiente»; para que el gestor pueda abrir su propio turno en Reyes se añade la regla `ceremonyOpenerReyes` (el abridor activo de Reyes puede leer el estado de sus propios deseos mientras dura su turno) y `fetchWishStates` hidrata su lista para construir los regalos y sus subdocs privados (también al cerrar). Al cambiar abridor o pasar la gestión a otra persona en el mismo dispositivo aparece una pantalla a pantalla completa **«Pasa el móvil a {nombre}»** con su avatar y «Soy {nombre}, continuar» (portal para cubrir cabecera y barra). Al finalizar, la vista cambia sola a Puntuación y «Entrega en directo» muestra **«Entrega finalizada»** con «Ver la puntuación» y un botón secundario rojo **«Volver a iniciar la apertura de regalos»** (hoja con abridor y, en AI, número de regalos; conserva premios y modalidad, reinicia entrega y puntuación). `tsc` limpio, 413 tests, build verde, verify-rules **313/313**; probado en demo local como Bruno: reinicio como abridor propio (Cascos bluetooth visibles), cambio a Ana con pantalla de pasar el móvil, pasar gestión a Ana con títulos visibles tras el traspaso, y finalizar cayendo en Puntuación. |
| 2026-12-27 | **T110 construida: toda la plantilla editable en la puntuación final.** El dueño pidió que la pantalla definitiva de puntuación deje entrar en cualquier persona aunque ponga «Sin intentos», para marcar Acertó/Falló, añadir regalos sorpresa y cargar lo que le regalaron sin tener que reiniciar la apertura. `RevealScreen` recibe ahora `wishes` (`visibleWishes`); en «Regalos por participante» se pinta una tarjeta para cada miembro aunque no tenga turno ni regalos, con un botón **«Cargar regalos de la lista (N)»** que construye los regalos comprados/reservados de su lista (con los compradores como regalantes) y los persiste en un turno; en Reyes, con la entrega cerrada se muestran **todos** los regalos del turno (no solo los abiertos) para poder puntuarlos; cada tarjeta permite añadir regalo sorpresa para esa persona y marcar/quitar Acertó/Falló, editar quién lo regaló ya desde cualquier participante. El botón opcional de «Volver a iniciar la apertura de regalos» se mantiene intacto en la vista «Entrega en directo». `tsc` limpio, 413 tests, build verde; probado en demo local: Ana sin turno carga su Lámpara de mesa nórdica y se marca Acertó (50% 1/2), Dani sin turno añade Chocolates como sorpresa (100% 1/1) y persiste tras recargar. |
| 2026-12-27 | **T111 construida: el owner/admin también carga sus propios regalos en la clasificación.** El dueño vio que su propia tarjeta en la puntuación final solo tenía «Añadir regalo sorpresa», sin «Cargar regalos de la lista», porque las reglas le seguían ocultando el estado de su propia lista incluso con la entrega cerrada. Se añade `ceremonyFinishedReyes(gid)` en reglas: con la ceremonia de Reyes cerrada (`active == false`), cada miembro puede leer su propio `private/state`; `RevealScreen` trae esos estados con `fetchWishStates` cuando la vista es la clasificación final y `listGiftsFor` los usa para el propio viewer. Ahora el owner/admin ve el botón «Cargar regalos de la lista (N)» en su tarjeta y puede traer sus deseos comprados/reservados (con sus compradores como regalantes) y marcarlos. `tsc` limpio, 413 tests, build verde, verify-rules **315/315**; probado en la demo como Bruno: su tarjeta sin turno muestra «Cargar regalos de la lista (1)» y carga «Cascos bluetooth» (de Dani, Pepe). |
| 2026-12-26 | **T108 construida: premios de tres tipos, podio con avatares y transiciones suaves.** El dueño pidió que la puntuación pueda ser «por castigo, por ganador o de clasificación (1º, 2º, 3º)», con el típico podio, iconos de perfil (también en ganador y perdedor en las tres modalidades) con animaciones, y transiciones amigables entre pantallas. Se añade `prizeMode: 'winner' | 'punish' | 'podium'` (por defecto `winner`) y premios de 2º y 3º en `prizes` (`winner` es el 1º); solo un admin/owner los cambia (regla y verify-rules 311/311). En la sección «Trofeo y castigo» el admin elige la modalidad: Ganador → tarjeta destacada con el avatar, porcentaje y trofeo; Castigo → destacado del último con su avatar y castigo; Podio → podio clásico 2-1-3 con barras oro/plata/bronce, corona, confeti, anillos y brillo animados, y premio por puesto (1º/2º/3º). La clasificación y los turnos pasan a llevar `Avatar` (foto o iniciales) en todas las filas, y en los destacados hay animaciones de flotación/brillo para el ganador y balanceo suave para el castigo (todas bajo `prefers-reduced-motion`). Transiciones: `.screen-enter` (subida de 8 px + fundido, 220 ms, clase retirada a los 280 ms como la de ajustes para no dejar transform que rompa elementos `fixed`) al cambiar de pestaña o entre «Entrega en directo / Puntuación», `.group-enter-*` se conserva para tablero ↔ configuración, y `.screen-fade` en App para login/invitación/portada/grupo (sin transform, para no tocar la barra fija). `tsc` limpio, 413 tests, build verde; probado en demo local como Bruno en las tres modalidades con el podio a 390×844 y avatar con foto real. |
