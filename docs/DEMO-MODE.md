# Modo demo del desarrollador (T92)

Análisis y diseño · **2026-12-19** · estado: **declarado, nada construido**

Petición del dueño (textual, resumida): un **modo demo** dentro de la propia aplicación, disponible
solo para su cuenta de desarrollador, con un **panel** para **crear usuarios**, **meterlos en
grupos**, **cambiarse a esos usuarios** y ver así que todas las funcionalidades se ven y funcionan
como deben, pudiendo **crear varios grupos** distintos. De momento **no se construye**: el proyecto
está en la fase de medición de lecturas/escrituras (`T88`/`T89`), y los ejemplos creados también
tienen que servir si algún día hay más tráfico del normal.

Este documento deja escrita la decisión que falta, las opciones evaluadas contra el código real y
el orden de construcción. No toca código ni datos.

## 1. Lo que manda el proyecto (medido en el árbol, no supuesto)

| Hecho | Dónde se ve | Consecuencia para el modo demo |
|---|---|---|
| La app es **100 % estática**, sin backend propio; la identidad es `request.auth.uid` en las reglas | `ARCHITECTURE.md §1–2`, `firestore.rules` | **Cambiarse de usuario es cambiar de sesión de Auth de verdad.** Ningún campo, bandera ni ruta puede hacer que las reglas te traten como otro; si el panel «simulara» un usuario en el cliente, no probaría la app real (ni la ceguera del destinatario, ni el reparto, ni la compra). |
| El único botón de entrada es **Google** (`AuthProvider.signIn`) | `src/auth/AuthProvider.tsx:78-101` | Para cambiar de usuario hace falta una segunda puerta: `signInWithEmailAndPassword`. |
| El proveedor **Email/Password ya está activo** en el proyecto | `scripts/verify-rules.mjs:10,21`, `docs/PENDING.md §2` | Ya se crean cuentas de usar y tirar con ese proveedor; no hay que encender nada nuevo para los usuarios de prueba. |
| App Check: **Firestore ENFORCED**, Auth **UNENFORCED** | `TASKS.md` (entrada 2026-12-11), `src/firebase.ts` | Crear y entrar con usuarios de prueba desde el navegador funciona; si algún día se activa el *enforcement* en Auth, hay que adjuntar App Check también a la app secundaria. |
| `technicians/{uid}` (T20) está **declarado pero no existe** en `firestore.rules` ni en `DATA-MODEL.md` | búsqueda en el árbol, 2026-12-19 | La puerta de «quién es desarrollador» hay que construirla; T92 depende de T20. |
| Un miembro solo lista los grupos con su uid en `memberUids` (`where('memberUids','array-contains', uid)`); y `users/{uid}` solo lo lee su dueño | `firestore.rules:452`, `firestore.rules:346` | Los grupos demo creados por cuentas demo **no aparecen** al resto de usuarios reales. A cambio, el técnico **no** puede listar los grupos de una cuenta demo sin cambiar a ella (o sin la lectura entre grupos de T20). |
| Los datos de demo **cuentan** como cualquier otro uso: Spark son 50 000 lecturas/día y 20 000 escrituras/día, y `T88` está tomando la línea base | `ARCHITECTURE.md §11`, `TASKS.md` T88 | La actividad de demo **contamina la medición**. Hasta que cierre la ventana del tag y las 24–48 h de `T88`, no conviene usarlo; cuando se use, se anota el día en `T88`/`PENDING.md`. |
| Crear grupo es un formulario normal (`createGroup`) que escribe grupo + primer miembro + invitación + perfil en una transacción | `src/data/groups.ts:173-230` | «Crear grupos» y «asignar a grupos» deben **pasar por los flujos reales** (`createGroup`, `joinGroupByCode`), no por escrituras del técnico: las reglas no le dejarían y, si le dejaran, no probaría el flujo. |
| Un usuario Email/Password no trae `displayName` de Google | `src/data/users.ts:33-49`; bug de T22 con el nombre vacío | Al crear la cuenta hay que poner `displayName` (`updateProfile`) o la ficha saldrá sin nombre. |

## 2. Opciones evaluadas

| Opción | Qué es | Veredicto |
|---|---|---|
| **A. Cuentas reales Email/Password + cambio de sesión** | El panel crea cuentas de prueba de verdad (con una app secundaria de Firebase), las guarda en un registro de Firestore y «entrar como» hace `signOut` + `signInWithEmailAndPassword`. | **Recomendada para el modo demo dentro de la app.** Es la única que prueba la app entera de verdad — reglas, App Check, ceguera, reparto, compras — sin backend nuevo. |
| B. Emulador local de Firebase (Auth + Firestore) | `emulators:start` con proyecto demo, script que siembra usuarios y grupos y la app apuntando a los emuladores por variables de entorno. | **Recomendada para el día a día (T93).** Prueba las reglas de verdad, con cero cuota y cero datos reales, y no ensucia la medición; no es la app publicada ni prueba App Check/Google real. Ver §3.1. |
| C. Modo demo con datos falsos en el cliente (otra capa de datos en `localStorage`) | Un `subscribe*/CRUD` paralelo que finge usuarios y grupos. | **Descartada para QA.** Duplica `src/data/*` y **nunca** ejercita las reglas ni la ceguera: es justo donde aparecieron los fallos reales (T12, T37, T49, T83). Podría tener sentido como *escaparate* comercial algún día, no para probar la app. |
| D. Tokens personalizados con Cloud Functions (Admin SDK) | Una función `callable` que acuña un token para cualquier uid (suplantación «de verdad»). | **Descartada.** Rompe «sin backend propio» y pide plan Blaze; además la suplantación salta las reglas de Auth normal. No compensa para un panel de pruebas. |
| E. Script de siembra con la cuenta de servicio | `scripts/demo-seed.mjs` con `~/.config/giftscraft/deploy-key.json` creando usuarios y datos por Admin SDK. | **Complemento útil** (sobre todo para **limpiar** cuentas de Auth por prefijo de correo y para sembrar volumen), pero el Admin SDK **salta las reglas**: lo que escribe no prueba los flujos de la app. |

## 3. Diseño recomendado (fase 1: lo mínimo que ya sirve)

```
technicians/{uid}                        # T20: quién es técnico. Ninguna escritura de cliente.
  └─ demoAccounts/{uid}  { email, displayName, createdAt }   # cuentas de prueba, solo lectura/escritura del técnico
```

1. **Quién es técnico (reutilizar T20).** Un documento `technicians/{uid}` que solo el dueño lee; el
   registro se crea desde la consola/CLI. Regla: lectura del propio documento, **todas las
   escrituras de cliente denegadas** (en create y en update) — un registro en el que uno pueda
   apuntarse convierte el panel en público, y con T20 encima sería lectura de todos los grupos.
   `isTechnician()` = `exists(/databases/$(database)/documents/technicians/$(uid()))`, declarado una
   vez y usado una vez por bloque (coste de `exists` por evaluación, nota de T20).
2. **Crear usuarios sin cerrar la sesión del dueño.** Una segunda app de Firebase
   (`initializeApp(config, 'demo-creator')` → `getAuth(...)`) con
   `createUserWithEmailAndPassword` + `updateProfile({ displayName })`: la sesión primaria (Google,
   la del desarrollador) **no se toca**. Después se apunta la cuenta en
   `technicians/{suUid}/demoAccounts/{uid}`. Correo con prefijo reconocible
   (`demo-…@giftscraft.test` o similar) y contraseña aleatoria de usar y tirar; se guarda en el
   documento del registro, legible solo por el técnico. **Decisión a confirmar:** guardar la
   contraseña en Firestore (cómodo desde cualquier dispositivo; son cuentas sin privilegios) o solo
   en `localStorage` del dispositivo. Recomiendo el registro, y decirlo en el propio panel.
   *Matiz de seguridad:* el proveedor Email/Password ya está encendido y la API key web es pública,
   así que cualquiera puede crear cuentas de Auth contra el proyecto aunque no vea el panel. Lo que
   el registro protege es **la lista de cuentas demo y los datos demo**, no la existencia de la API.
3. **Cambiarse de usuario.** `AuthProvider` gana `signInAsDemo(email, password)`:
   `signOut(auth)` + `signInWithEmailAndPassword(auth, email, password)`. El `onAuthStateChanged`
   existente ya cambia la sesión de toda la app y desmonta/desuscribe las vistas. Volver a la cuenta
   del dueño es **un clic en «Volver a mi cuenta»** y un popup de Google (`prompt: 'select_account'`
   ya está puesto). Mientras dure la demo, una **banda visible** arriba («Modo demo · ves la app
   como *Ana (demo)* · Volver a mi cuenta»), en cualquier pantalla, para que no se confunda una
   acción hecha como demo con una real; el estado de «estoy en demo» se guarda en `sessionStorage`
   al cambiar y se borra al volver.
4. **Crear grupos y meter gente en ellos, por los flujos reales.**
   - *Crear grupo*: el panel ofrece «Crear grupo como *Ana*» → cambia de sesión y abre `#/new`
     (el `CreateGroup` de siempre). Opcional después: plantillas (preset, número de deseos) que
     rellenen el formulario, no que escriban por detrás.
   - *Asignar*: con la sesión ya en la cuenta demo, entrar con el **código de invitación** del
     grupo (`joinGroupByCode`) o con el enlace `#/join/CODE`. El técnico **no** escribe
     `memberUids` a mano: la regla no lo permite fuera de los batches de alta/salida, y no debe
     permitirlo.
   - *Identificar lo demo*: un grupo es demo si su `ownerUid` es una cuenta del registro (o si
     todos sus miembros lo son). No hace falta campo nuevo en el grupo (el `create` no usa
     `keys().hasOnly`, así que un campo extra pasaría, pero sería un dato más que mantener y no
     aporta). El panel **rechaza** tocar grupos donde aparezca el uid real del dueño.
5. **Listar y volver a entrar.** Las cuentas demo salen del registro. Los grupos de una cuenta demo
   se ven **entrando como ella** (su lista de `groupIds` vive en su `users/{uid}`, que solo lee su
   dueño, `firestore.rules:346`) — no hace falta la lectura entre grupos de T20 para la fase 1.
   Cuando T20 esté, el panel podrá enseñar todos los grupos demo sin cambiar de sesión.
6. **Borrar.** Fase 1: borrar un grupo demo con la cascada que ya existe (`deleteGroupCascade`, T18)
   estando dentro como su dueño; borrar la cuenta de Auth se hace estando dentro de ella
   (`deleteUser(auth.currentUser)`) tras vaciar sus grupos. Fase 2: script `scripts/demo-clean.mjs`
   con la cuenta de servicio, por prefijo de correo y por ids de grupo conocidos, para limpiar de
   una vez; el script solo toca correos demo y avisa de lo que borra. (La cuenta de servicio ya está
   en `~/.config/giftscraft/deploy-key.json`, `DEPLOYMENT.md §2.1`.)
7. **Reglas nuevas (las mínimas).**
   - `match /technicians/{techUid}`: `allow read: if signedIn() && uid() == techUid;` y
     `allow write: if false;`.
   - `match /technicians/{techUid}/demoAccounts/{demoUid}`: leer y escribir solo si
     `isTechnician()` (y `techUid == uid()`).
   - Casos negativos en `scripts/verify-rules.mjs`: un miembro normal no lee ni escribe su propio
     `technicians` ni el registro demo; un técnico sí; ningún cliente puede ascender a nadie
     (create/update/delete denegados incluso para el técnico en `technicians/{uid}`).
   - **La ceguera del destinatario no se toca.** El modo demo no abre ninguna lectura nueva sobre
     los grupos reales.

### 3.1. Modo local con emuladores de Firebase (T93) — recomendado para el día a día

Sí se puede, y para «probar sin que cuenten las estadísticas» es la vía más directa: los
**emuladores locales de Firebase** (Auth + Firestore) son Firebase de verdad ejecutándose en tu
ordenador, con el mismo `firestore.rules`, sin tocar el proyecto `giftscraft-c7c9e` ni sumar una
sola lectura a las 50 000/día. El repo ya los usa: `firebase.json` tiene los puertos (Auth 9099,
Firestore 8080, UI 4000) y `scripts/verify-rules.mjs` corre contra ellos con `RULES_EMULATOR=1`.
Lo que falta es que **la app** apunte a ellos.

- **Arranque:** `npx -y firebase-tools@15 emulators:start --only auth,firestore --project demo-giftscraft`.
  Necesita Java 11+ (en ULTRON, instalar un JDK 21; en este contenedor está en
  `/opt/data/tools/jdk-21.0.13.1+2-jre`). No hace falta Docker: el CLI ya trae los emuladores y la
  UI en `http://localhost:4000` sirve de panel de administración (ver usuarios de Auth, editar
  documentos, crear datos a mano). Docker solo sería una forma de no instalar Java.
- **La app:** en `src/firebase.ts`, si `import.meta.env.DEV && VITE_USE_EMULATORS === '1'`, llamar a
  `connectAuthEmulator(auth, 'http://127.0.0.1:9099')` y
  `connectFirestoreEmulator(db, '127.0.0.1', 8080)` **antes** de cualquier operación, y no
  inicializar App Check. La variable vive en `.env.local` (ya está en `.gitignore`: `.env.*`), así
  que el bundle publicado nunca puede apuntar al emulador. El proyecto sale como `demo-giftscraft`
  (los proyectos `demo-*` funcionan sin credenciales).
- **Entrar:** el emulador de Auth **no soporta el popup de Google**. Para el modo local se añade al
  login un formulario Email/Password (solo con la bandera puesta) y, si se quiere, una lista de
  «entrar como» con los usuarios sembrados. Crear usuarios: seed con Admin SDK apuntando al
  emulador, la propia UI de Auth en `:4000`, o el botón de crear cuenta.
- **Datos de ejemplo:** `scripts/demo-seed.mjs` (o la UI) crea N usuarios y grupos, deseos,
  reservas, sorteo… La forma más fiel es un seed que use el **SDK cliente** autenticándose como
  cada usuario (así las reglas se aplican igual que en producción) o, más rápido, Admin SDK por
  datos. El emulador se borra al pararse; si se quiere conservar entre sesiones:
  `--import ./demo-data --export-on-exit=./demo-data` (carpeta fuera de git).
- **Qué prueba y qué no:** prueba **todo lo de las reglas** (ceguera, reparto, compras, deudas,
  salidas, roles, eventos) y toda la interfaz; **no** prueba App Check, el login de Google real, el
  service worker/aviso de versión de los hosts ni la latencia de red. Para eso sigue estando el
  paseo en el móvil con el bundle publicado.
- **Coste en el proyecto real:** **cero** lecturas, escrituras y cuentas de Auth. La medición de
  T88/T89 queda limpia. Es también la opción que evita acumular cuentas demo en Authentication y no
  necesita reglas de «técnico»: nadie más alcanza `localhost`.

Por eso el orden recomendado cambia: **primero T93 (local, barato y sin estadísticas)**, y el modo
demo dentro de la app publicada (T92) solo si hace falta probar la app real con Google y App Check
en la misma sesión.

## 4. Pantallas y piezas (cuando se construya)

| Pieza | Dónde | Qué hace |
|---|---|---|
| Registro técnico | `firestore.rules` + caso en `verify-rules.mjs` | `technicians/{uid}` y `technicians/{uid}/demoAccounts/{uid}` |
| Cuentas demo | `src/data/demo.ts` | listar/crear (app secundaria)/borrar cuentas del registro, con `src/lib/demo.ts` puro para nombres, correos y contraseñas |
| Sesión demo | `src/auth/AuthProvider.tsx` | `signInAsDemo(email, password)`, salida a la cuenta real, `demoSession` en `sessionStorage` |
| Panel | `src/views/DemoPanel.tsx`, ruta `#/dev` (o `#/demo`) | lista de cuentas, «Crear cuenta», «Entrar como», «Crear grupo como…», «Volver a mi cuenta»; **solo se pinta si el uid es técnico** y la ruta sin serlo cae en inicio |
| Aviso | `src/components/DemoBanner.tsx` (o en `Shell`) | «Modo demo · ves la app como X · Volver a mi cuenta» |
| Navegación | `src/app/router.ts`, `App.tsx` | ruta nueva, sin tocar las existentes |
| Copy | `src/i18n/es.ts`, `en.ts` | todo el texto del panel y de la banda |
| Limpieza | fase 1 con la cascada; fase 2 `scripts/demo-clean.mjs` | borrar grupos, perfiles y cuentas de Auth demo |

## 5. Decisiones que necesita el dueño antes de construir

1. **Dónde vive la demo.** Recomendación: **el modo local con emuladores (T93)** para el trabajo
   diario —cero estadísticas, cero cuentas acumuladas, mismas reglas—; el panel dentro de la app
   publicada (T92) queda como opcional para probar el bundle real con Google y App Check. El
   proyecto de verdad solo sería necesario si se quiere enseñar una demo a distancia.
2. **¿Se guarda la contraseña de las cuentas demo en el registro de Firestore?** Recomendación: sí,
   solo legible por el técnico; son cuentas sin privilegios. Si no, solo en el dispositivo.
3. **¿Quién es técnico?** Solo el uid del dueño, creado a mano en la consola
   (`technicians/<uid>` con un `{ createdAt }`). Confirmar si se quiere poder añadir a alguien más.
4. **¿Cuándo se usa?** Hasta que cierre la ventana de medición de T88/T89, conviene no generar
   lecturas ni escrituras de demo; cuando se empiece, anotar las fechas de las pruebas en
   `PENDING.md` y en la fila T88 para que la línea base no se confunda con uso real.
5. **¿Basta la fase 1?** La fase 1 ya permite crear cuentas, cambiar a ellas, crear grupos y
   unirse con invitación. La fase 2 (datos de ejemplo sembrados: deseos, reservas, sorteo, gastos,
   deudas, sorpresas) y el borrado masivo pueden esperar a que el dueño recorra la fase 1.

## 6. Lo que este modo NO hace (y conviene decir)

- **No es suplantación silenciosa:** cambiar de usuario es cerrar la sesión del dueño y abrir la de
  una cuenta de prueba; volver pide un popup de Google. No es un fallo, es lo que garantiza que lo
  que se ve es exactamente lo que vería esa persona según las reglas.
- **No prueba la interfaz de dos personas a la vez en el mismo móvil:** una pestaña = una sesión
  de Auth (la sesión se comparte entre pestañas del mismo navegador). Para mirar «los dos a la vez»
  siguen haciendo falta dos navegadores/perfiles, como hasta ahora. El cambio rápido reduce el
  coste de pasearse por todas las pantallas como cada persona, que es lo que faltaba.
- **No altera la ceguera ni el reparto:** si una vista sale mal como cuenta demo, es un fallo real
  de la app, que es justo lo que se busca.
- **No es una consola de administración:** no lee grupos reales ajenos (eso es T20) ni modifica
  datos de usuarios reales.
- **No sale del bundle publicado:** el panel viaja en el mismo artefacto (decisión de T20 #8: el
  código es público, la puerta son las reglas). La invisibilidad en la interfaz es comodidad, no
  seguridad.

## 7. Orden de construcción y aceptación (para cuando se desbloquee)

1. `technicians/{uid}` + `technicians/{uid}/demoAccounts/{uid}` en reglas, con casos negativos y
   positivos en `verify:rules` (emulador local: `RULES_EMULATOR=1`).
2. `src/lib/demo.ts` (nombres, correo, contraseña, validación de «es demo/no es real») con tests
   unitarios.
3. `src/data/demo.ts` + `AuthProvider.signInAsDemo` + banda de demo.
4. `DemoPanel` en `#/dev`, visible solo para el técnico; crear cuenta, entrar como, crear grupo
   como, volver; 390×844 y 1280×800 medidos en Chromium con un banco de pruebas (borrado al
   terminar) y luego un paseo real con la cuenta del dueño.
5. `verify:rules` verde en el emulador y contra el ruleset desplegado; `tsc`, `npm test` y
   `npm run build` verdes; commit y despliegue por tag según `DEPLOYMENT.md`.

**Aceptación mínima de la fase 1:** el dueño, desde su cuenta en la app publicada, ve el panel; crea
dos cuentas demo; entra como una, crea un grupo, vuelve a su cuenta y comprueba que **no** ve ese
grupo en su panel de inicio; entra como la otra, se une con el código de invitación y ve el grupo;
vuelve a su cuenta con un popup. Y un usuario normal (o el dueño sin ser técnico) no ve el panel ni
puede leer el registro: lo prueba `verify:rules`, no la interfaz.

## 8. Relación con otras tarjetas

- **T93 (modo local con emuladores)** — la vía recomendada para probar sin tocar producción; usa
  los mismos puertos y el mismo script de reglas que `verify:rules`.
- **T20 (modo técnico)** — dueña del registro `technicians/{uid}`, de la lectura entre grupos y de
  la decisión de que el panel viaje en el bundle. T92 la reutiliza; no la sustituye.
- **T88 / T89 (medición y caché)** — cualquier uso del modo demo suma lecturas y escrituras; no
  arrancarlo durante la línea base.
- **T14 (`verify:rules`)** — donde se prueban las puertas nuevas, en el emulador.
- **T15 (durabilidad)** — la cuenta de servicio y el script de limpieza comparten credenciales y
  cuidado con el Admin SDK.
- **T32 / T33** — no son requisito previo: la fase 1 funciona con el modelo actual de miembros y
  reparto.
