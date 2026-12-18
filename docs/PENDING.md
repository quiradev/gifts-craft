# Pendiente de aplicar en tu máquina

Este fichero existe para que no haya que recordar nada de memoria: **lo que está en `main` y todavía
no está aplicado**, en orden, con los comandos listos para pegar. Se tacha al hacerlo y se borra
cuando esté todo.

Última actualización: **2026-12-17**. El **bundle** de T79–T84 está publicado (runs `49911342985` y
`49911789369`), pero **las reglas NO**: el job sale en verde sin desplegarlas. Eso es lo que rompe
crear una sorpresa en el móvil — empieza por §13.

## Estado de un vistazo

| Qué | Estado |
|---|---|
| **Reglas de Firestore: NO desplegadas** | **No hay que fiarse del verde.** El job `firestore` sale en verde *sin desplegar* cuando a la cuenta de servicio le falta `roles/firebaserules.admin`: imprime un *warning* y `exit 0`. Comprobado el 2026-12-17 leyendo las anotaciones del job en GitHub (API pública): **los tres últimos pushes, T79 incluido, no publicaron el ruleset**. Hasta que se conceda el rol (o se despliegue a mano), lo que está vivo es el ruleset del 2026-12-14 y **todo lo que dependa de reglas nuevas falla en el teléfono con «faltan las reglas»**. Ver §13. |
| Reglas de Firestore | **Publicadas** el 2026-12-14 junto al commit `0bcbf7e`: esquema v2 validado (T69), subgrupos y asociaciones (`teams`/`associations`, T73), además de lo que ya estaba (prioridad T60, lista negra T59, foto T64, ideas T74). |
| `npm run verify:rules` | **197/197 en verde contra el ruleset desplegado** (los 12 de T73 incluidos), y 197/197 también en el emulador antes de publicar. |
| Bundle (sitio) | **Publicado**: `main` lleva T69–T73 además de lo anterior, y las dos URLs sirven ya el mismo `index-Ds0BwCwO.js` (marcadores `drawCulprits` y `per_relation_fixed` presentes). |
| Documentación | **Publicada** con el mismo push (`docs/TASKS.md`, `DATA-MODEL`, `PRODUCT-SPEC`, `RULES-ENGINE`, `MEMBER-PAGE-AND-PREFERENCES`). |
| Aviso de versión (T58) | **Publicado con este push**; queda confirmarlo en tu dispositivo: tras un despliegue, **un solo** toque en «Actualizar» debe dejar la build nueva. |
| Prioridad 1–5 (T60) | **Publicada** con este push (el selector y la escala de la tarjeta; las reglas ya lo estaban). |
| Iconos y cabecera (T63) | **Publicados** con este push: Material Icons autohospedado, cabecera del grupo con el nombre a varias líneas, controles como iconos y el menú flotante `⋮` en miembros. |
| Foto del deseo (T64) | **Reglas desplegadas y verificadas** (11 casos dentro de los 153); el bundle sale con este push. |
| Lista negra y ficha (T59, T61) | **En `main` y publicadas con este push**: lista negra en la ficha del miembro (regla desplegada) y página `#/g/<id>/m/<uid>` con filtros y orden. |
| `NaN` en el aviso de reglas | **Arreglado y publicado**: un grupo creado antes del freno ya no pinta «NaN €»; los ajustes se completan con sus valores por defecto al leer el grupo. |
| Subgrupos y asociaciones (T73) | **Desplegadas y verificadas**: `teams` y `associations` con lectura del grupo y escritura de dueño/admin; la pestaña aparece en topología `directed` (preset «custom») y expone el sorteo. |
| Barra inferior del grupo | **Publicada**; el hueco de debajo era el `transform` de la animación de entrada (arreglado 2026-12-14) y en el móvil es **solo iconos** (59 px, 8 px de aire bajo el icono, etiqueta solo para el lector de pantalla, activo en naranja con el óvalo pegado al icono). **Falta verla en tu teléfono**; lo demás está medido en Chromium. |
| Barra y gastos (T76 + T77) | **Publicada** el 2026-12-16 (run `49832804696`, tres jobs en verde: Pages, Hosting y reglas): mano tendida en vez del icono de compartir, interruptor de «Partner Exchange» (subgrupos) donde aplica, «Ver mi lista» con etiqueta, «No regalar» en el tablero de deseos, gastos centrados en tu gasto y barra que desaparece con una sola sección. **Falta verlo en tu teléfono.** |
| Registro del grupo (T79) | **Publicado** el 2026-12-17 (run `49911342985`): `groups/{gid}/events` (append-only, sin borrado) ya está en el ruleset desplegado. |
| Enlace en píldora (T80) | **Publicado** con el mismo push. Sin reglas. |
| Emoji, iconos y categorías (T81 + T82) | **Publicado** con el mismo push (commits `64b67a6`): emoji o icono como imagen de un deseo sin foto, la misma miniatura en todas las listas, el «+» de la lista negra en el móvil y las categorías sugeridas y filtrables. |
| Salidas de una reserva (T83) | **En `main`**: quitarse uno mismo sin vaciar el regalo, abrir/cerrar la participación después, marcar comprado con el importe real (solo el pagador/comprador, T86) y deshacerlo. Verificado en el emulador (256/256). El deploy de reglas sigue pendiente del rol `firebaserules.admin`. |
| Tarjetas y deseos ocultos (T84) | **Publicado**: la tarjeta dorada de lo que añadió otra persona y la tarjeta «deseos ocultos: N» en la lista del destinatario, con su colección `groups/{gid}/hidden/{uid}` en el ruleset. |
| Paseo de dos cuentas | **No hecho** por el agente (requiere tu navegador y dos sesiones). Es el único hueco que queda en la interfaz. |

## 1. Qué acaba de entrar en producción (reglas)

El ruleset anterior era del **2026-12-12 13:56Z** y no tenía: la sorpresa (`recipientWishes`, T12),
la salida del creador y el relevo (`leftAt`, `removedAt`, `governs`, T37), ni la edición de precio
(T53). El nuevo añade además, en esta misma pasada (T57):

- **`settingsValid()`** — la forma del mapa de ajustes se valida al crear y al editar el grupo: los
  enums (`mode`, las tres anclas `gift`/`person`/`recipient`, `budgetMode`, `visibilityMode`,
  `wishlistMode`), los booleanos, los enteros de céntimos y los límites (0..50 regalos, 1..20
  compradores). Un valor que la app no conoce ya no se guarda.
- **`priceWithinCeiling()`** — con precios **estrictos** y ancla por regalo o por receptor, un deseo no
  puede nacer ni repreciarse por encima de `maxBudgetCents`. Con precios flexibles el importe sigue
  siendo una guía y no bloquea. El **total por pagador** (ancla `person` y el freno) es una suma sobre
  la colección: no se puede comprobar en reglas y se queda en la transacción del cliente
  (`RULES-ENGINE.md §6.4`).
- **`validPriority()`** — la prioridad de un deseo es 1..5 o falta; un 0, un 6 o un texto se rechazan
  al crear y al editar, en las dos rutas (lista propia y sorpresa).

**Si alguna vez hay que repetirlo** (la fuente es el repo, nunca la consola):

```bash
GOOGLE_APPLICATION_CREDENTIALS=~/.config/giftscraft/deploy-key.json \
  firebase deploy --only firestore:rules --non-interactive
```

Y se comprueba que el release es el fichero del commit: `releases` → `rulesetName` →
`source.files[0].content`, sha256 contra `git show <sha>:firestore.rules`.

## 2. Verificar de nuevo (opcional; ya está en verde)

```bash
npm run verify:rules
```

- Necesita `.env` con la config del proyecto y el proveedor **Email/Password activo** (el script crea
  dos cuentas de usar y tirar y las borra al final).
- El árbol tiene **133 casos**. Los **12 de T57** son los de esta pasada: el ancla por receptor con
  freno se puede guardar; un ancla inventada, un importe negativo, 99 regalos o un freno que no es
  número se rechazan; con estricto por regalo, 80,01 € se rechaza y 80,00 € pasa (también al crear el
  deseo); con precios flexibles, los mismos 80,01 € pasan.
- Los **6 de la sorpresa** (T12) y los **7 de la salida** (T37) siguen ahí y siguen verdes.
- Si uno falla, el script dice **cuál**. A las pocas horas de un despliegue puede fallar algún caso
  suelto: es propagación del ruleset, se relanza una vez antes de tocar nada.

## 3. El sitio ya está publicado; queda un commit de documentación

El bundle que sirve Pages (`index-4mozR5s1.js`) es la build de `T57`, así que la pantalla nueva ya se
ve en producción. Lo que **no** está en `origin/main` es este fichero ni el registro del task: van en
un commit local. Para subirlo, cuando quieras:

```bash
git push origin main
```

El workflow `Deploy` publica los dos hosts y, desde `4feea02`, **también intenta publicar
`firestore.rules`**; si la cuenta de servicio no tiene el rol, deja la anotación
`Firestore rules NOT deployed` y el resto del despliegue sigue (es lo que pasó en el run de las
21:06Z: las reglas las publiqué a mano a las 21:04Z).

**Qué se nota con el bundle nuevo:** en Ajustes del grupo aparecen las tres tarjetas de ancla
(*Por persona que paga / Por persona que recibe / Por regalo*), «Regalos por persona» justo al lado, la
casilla del freno y una tarjeta que recalcula el reparto mientras escribes. Con 3 regalos y 5 € por
regalo, la tarjeta dice **15 € por persona**.

## 4. Opcional pero recomendado: que las reglas se desplieguen solas

El job `firestore` de `.github/workflows/deploy.yml` ya publica `firestore.rules` en cada push, pero la
cuenta de servicio **no tiene permiso todavía**:

> Firestore rules NOT deployed — The service account needs `roles/firebaserules.admin`.

Para cerrarlo: IAM → la cuenta de servicio
`firebase-adminsdk-…@giftscraft-c7c9e.iam.gserviceaccount.com` → añadir el rol **Firebase Rules
Admin** (`roles/firebaserules.admin`) → guardar. Después, relanzar el workflow (Actions → Deploy →
*Re-run all jobs*). Desde ahí, un push con reglas nuevas las publica sin que nadie tenga que
acordarse — y evita el estado en el que estaba producción esta mañana: bundle nuevo con un ruleset de
hacía un día.

## 5. Los deseos antiguos: nada que migrar

Los deseos que se escribieron **antes** de T12 en `wishes` eran pruebas o ya están borrados —lo
confirmó el dueño el 2026-12-13—, así que el destinatario no tiene nada que seguir viendo. Si alguna
vez apareciera uno, se arregla en dos clics: se borra (su autor o un admin) y se vuelve a añadir, que
ya nace en la ruta privada. No hay script de migración a propósito.

## 6. El aviso de versión: por qué había que recargar varias veces (T58)

Medido el 2026-12-13 con `curl -I`, no supuesto:

| Host | `/` y `/sw.js` | Consecuencia |
|---|---|---|
| `quiradev.github.io/gifts-craft` | `Cache-Control: max-age=600` (`X-Cache: HIT`) | hasta **10 minutos** de HTML y de `sw.js` viejos; Pages no deja cambiar cabeceras |
| `giftscraft-c7c9e.web.app` | `no-cache, must-revalidate` (lo fija `firebase.json`) | sin problema |

Y el registro del service worker lo hacía el plugin **sin `updateViaCache`**, así que la comprobación
de `sw.js` podía resolverse desde la caché HTTP: dentro de esos diez minutos no había worker en
`waiting`, el botón hacía una recarga normal y volvía a la misma build. Es exactamente el «le doy a
recargar y no cambia; a la tercera sí».

El arreglo va en tres piezas, todas en el cliente porque Pages no admite cabeceras:

1. El registro fija `updateViaCache: 'none'`: la comprobación del worker va siempre a la red.
2. Pulsar «Actualizar» **pregunta antes al servidor** (`registration.update()`) y decide después, en
   lugar de decidir con lo que ya tenía en la mano.
3. La recarga navega a `?v=<timestamp>`: una clave de caché que nadie ha visto, así que ni el
   `max-age=600` de Pages ni su CDN pueden devolver el `index.html` anterior. `main.tsx` limpia ese
   parámetro al arrancar, antes de tocar la ruta.

**Cómo comprobarlo tú:** abre la app con el bundle publicado, espera el aviso tras un despliegue y
pulsa «Actualizar» **una vez**. Debe quedar la build nueva (DevTools → Network, el `index-*.js`). Si
sigue haciendo falta pulsar más, es un fallo real: mándame el `?v=` que quede en la barra.

## 7. Lo que no está probado (y no se va a decir que sí)

| Hueco | Por qué |
|---|---|
| **Paseo de dos cuentas** (creador + admin + salida + relevo, y una reserva que se pasa del freno) | Necesita dos sesiones de navegador con cuentas reales; el agente no las tiene. `verify:rules` prueba las puertas del servidor, no la interfaz. |
| **Total por pagador** aplicado por el servidor | Imposible en reglas (agregado). Lo aplica el cliente; un cliente manipulado puede saltárselo. Documentado en `RULES-ENGINE.md §6.4` y `DATA-MODEL.md §5`. |
| **PWA / aviso de versión** | Se comprueba en el dispositivo del dueño, con dos builds. |
| **La cámara del móvil** (T64) | El campo `capture="environment"` abre la cámara en iOS/Android, pero eso solo se ve en un teléfono de verdad: en el banco de pruebas se eligió una foto con el selector de ficheros (y se comprobó la reducción). |
| **Los iconos en un iPhone** | El `woff2` se sirve desde el propio sitio y va precacheado, pero el aspecto final (tamaños, el «⋮») conviene mirarlo en el móvil del dueño. |
| **La barra inferior del grupo en un teléfono** | La forma de las esquinas, el alto útil con el `safe-area-inset-bottom` real y cómo cae el dedo se juzgan en el dispositivo; en Chromium solo se comprobó la geometría (390×844 y 1280×800, con 34 px de inset simulados). |

## Cómo saber que está todo bien (en la app)

1. **Sorpresa**: en un grupo de dos, añade un deseo a la lista del otro. Debe guardarse, y **la otra
   persona no debe verlo** (ni el título). Tú sí, y cualquier tercer miembro también.
2. **Precio**: abre un deseo tuyo y cámbialo. Debe guardarse sin avisos. Con el grupo en estricto y
   ancla por regalo, un precio por encima del tope debe rechazarse.
3. **Ajustes**: elige «Por regalo», 5 € y 3 regalos. La tarjeta debe decir **15 € por persona**. Activa
   el freno a 12 € y debe avisar en rojo de que 3 regalos de 5 € no caben en 12 €.
4. **Aviso de versión**: tras un despliegue, **un solo** toque en «Actualizar» deja la build nueva y
   el aviso no vuelve. Si hay que tocar dos veces, es un fallo real (ver §6).

## 8. Lo que trae el despliegue siguiente (T63 + T64)

Dos despliegues, en este orden, y el de reglas primero:

```bash
GOOGLE_APPLICATION_CREDENTIALS=~/.config/giftscraft/deploy-key.json \
  firebase deploy --only firestore:rules --non-interactive
npm run verify:rules      # 149/149; los 11 nuevos son los de la foto
npm run deploy            # git push + firebase deploy --only hosting
```

Qué mirar en el móvil, en dos minutos:

1. **Cabecera del grupo**: el nombre largo se ve **entero**, en varias líneas, y los tres iconos
   (⚙, ⓘ, compartir) están arriba a la derecha, junto a «Tus grupos».
2. **Miembros**: cada fila acaba en un `⋮`; al tocarlo salen «Hacer admin» / «Quitar del grupo» con
   sus iconos, en una ventana flotante que se cierra con Escape o tocando fuera.
3. **Foto de un deseo**: abre un deseo propio, toca «Cámara» o «Galería», guarda y vuelve a entrar:
   la miniatura de la tarjeta tiene que ser la foto. «Quitar» devuelve la imagen del enlace.
4. Si al guardar la foto sale «faltan las reglas nuevas de Firestore», es que el paso 1 no se hizo.

## 9. La barra, los gastos y la lista negra (T76 + T77) — **publicado**

Bundle publicado el **2026-12-16** (run `49832804696`; Pages, Hosting y reglas en verde, y el bundle
de los dos hosts comprobado a mano: `assets/index-BXzLBVFs.js` contiene «No regalar», «Partner
Exchange» y `handshake`). **No hubo cambios de reglas**: `enableAssociations` entra en el mapa de
ajustes y `settingsValid()` deja pasar claves que no conoce a propósito.

Lo que queda es mirarlo en tu teléfono. Ojo: la app es una PWA, así que la pestaña abierta sigue con
el bundle viejo hasta que aceptes el aviso de versión nueva (o recargues).

Qué mirar en el móvil, en dos minutos:

1. **Barra**: el icono de subgrupos es una **mano tendida**, ya no la flecha de compartir.
2. **Ajustes → subgrupos**: en un grupo con subgrupos (`custom`) aparece el interruptor «Subgrupos y
   asociaciones (Partner Exchange)». Al apagarlo, la pestaña desaparece de la barra; al encenderlo,
   vuelve. En un amigo invisible el interruptor no se ofrece, porque ahí no aplica.
3. **Deseos**: arriba a la derecha hay un botón **«Ver mi lista»** con su texto, al lado de «Añadir un
   deseo» (antes era un icono de persona suelto).
4. **Gastos**: la pestaña abre con **«Tu gasto»** — comprado, comprometido, presupuesto y lo que queda,
   con su barra —, después «Lo que lleva el resto» (solo si la modalidad comparte precios; en amigo
   invisible dice que cada uno ve lo suyo) y «Tus regalos». El desglose técnico de antes sigue ahí,
   plegado en «Desglose por regla».
5. **Miembros**: en un amigo invisible solo lo ven el creador y los admins; **«Salir del grupo» está
   también en Ajustes**, para que nadie se quede sin poder irse. Y si los ajustes dejan una sola
   sección visible, la barra de abajo no se pinta.
6. **Tablero de deseos**: arriba hay un botón que cambia entre **«Sus deseos»** y **«No regalar»** —
   lo que cada persona ha pedido que no le regalen, sin tener que entrar en su ficha. Es una primera
   versión: si prefieres verlo junto a los deseos (unos chips bajo cada nombre, sin botón), dilo y se
   cambia.

**Lo que el agente no ha podido probar:** el paseo con dos cuentas reales. `tsc`, **269 pruebas** y
`build` están en verde y las pantallas se han mirado en Chromium a 390×844 y 1280×800, pero un grupo
vivo con dos sesiones es cosa tuya.

## 10. Lo que trae el despliegue siguiente (T78 + T79 + T80)

Un push y nada más: el job `firestore` del workflow publica `firestore.rules`, que ahora incluye la
colección del Registro. **Si el despliegue de reglas falla, no pasa nada**: el ruleset viejo sigue en
pie y el bundle nuevo seguiría funcionando (la app escribe eventos y, si la regla no está, los pierde
en silencio — por eso conviene mirar el run).

Qué mirar, en dos minutos:

1. **Miembros → Registro**: conmutador arriba, como en Deseos. Debe listar lo que ha pasado en el
   grupo (quién entró y salió, quién es admin, cuándo se sorteó, qué reglas cambiaron, qué deseo se
   añadió y qué se compró y por cuánto) de lo más reciente a lo más antiguo. Se lee de los propios
   datos, así que funciona aunque la colección de eventos no esté; los hechos sin fecha en ningún
   sitio (reglas, renombrados, roles, expulsiones, sorteo) empiezan a contarse desde el despliegue.
2. **Un enlace largo**: pega una URL de 300 caracteres en un deseo y mira la tarjeta. Debe salir una
   píldora con el dominio (`pccomponentes.com`) y nada desbordado; al abrir el deseo, esa píldora
   abre la página.
3. **Subgrupos**: el interruptor de Partner Exchange y la mano tendida, como en el despliegue
   anterior.

## 11. Aviso: datos de prueba en el proyecto de verdad (16 dic)

La primera tanda de comprobaciones de reglas de T79 se corrió **contra el proyecto real** en lugar del
emulador (faltaba `RULES_EMULATOR=1` en el comando). Consecuencia: quedaron en Firestore los
documentos de esas pasadas — grupos llamados **`Rules check`**, **`Log check`** y **`fresh`** con sus
miembros, deseos, invitaciones y perfiles — y en Authentication las cuentas de prueba
`giftscraft-owner-…@example.com`, `giftscraft-member-…`, `giftscraft-guest-…` y
`giftscraft-other-…`. El script limpia lo suyo solo cuando tiene credenciales de administrador
(`firebase login`), y no las tenía, así que no limpió nada.

Los documentos se pueden borrar desde la consola de Firebase (Firestore → grupos con esos nombres) y
las cuentas desde Authentication → Users. Si prefieres un comando, se escribe un script de limpieza
con la cuenta de servicio de despliegue (borra por nombre de grupo y por prefijo de email) y se
corre una vez. No afectan a nada de la app: son datos de un grupo que nadie ve.

Si los ~415 borrados de 16 dic son de esa limpieza o de un borrado manual, encajan: cada borrado
de un deseo puede arrastrar sus comentarios, su estado, su foto y su cara, y cada grupo de prueba
arrastra miembros, invitaciones y perfiles. `scripts/verify-rules.mjs` sólo borra documentos de
primer nivel, así que una limpieza por script puede dejar subdocumentos huérfanos (no se leen, pero
conviene comprobarlos). Lo que no hay que confundir: publicar reglas no escribe ni lee datos de
la app; las escrituras/lecturas de ese día vienen de las pasadas de prueba y del uso real.

## 12. El despliegue de T81–T84 — **publicado el 2026-12-17** (queda mirarlo en el teléfono)

Publicado con el push `64b67a6` y el run `49911342985`: **el bundle** (Pages y Hosting) y las dos URLs
sirviendo lo mismo (`index-CswXeTpq.js`, con «Quitar mi participación», «Deseos ocultos», «Añadido
por» y «Cuánto pongo» dentro). **Las reglas no salieron de ese push**: el job se pinta en verde pero
avisa de que no pudo publicarlas (ver §13). Y falta el paseo en tu móvil, que es lo único que no
puede hacer el agente.

Este despliegue **necesita** un ruleset con cinco ramas nuevas por ruta (`wishes` y `surprises`) — y
ese ruleset no está publicado (§13). Las ramas son:
quitarse una fila, devolver el regalo al salir el último, el interruptor de participación, el cierre
de la compra con su importe y el deshacerlo; además la colección `groups/{gid}/hidden/{uid}` y un
libro mayor que ya no exige ser admin ni un motivo para deshacer.

Y una cosa que se aprendió a golpes esta vez, por si vuelve a pasar: **el presupuesto de expresiones
de Firestore es de 1.000 por documento y cuenta todas las reglas juntas**. Las cinco ramas nuevas,
puestas al final del bloque de `private/state`, dejaron las reglas de **miembros** sin poder
evaluarse — volver al grupo con un código, el relevo de admin y salir dejaron de funcionar sin que
nadie las tocara —. Por eso ahora van **antes** de la cadena larga. Si en el futuro un `verify:rules`
en rojo señala un `Unable to evaluate the expression as the maximum of 1000 expressions`, el
remedio no es reescribir la rama que falla: es bajar el número de expresiones que se evalúan antes de
llegar a ella.

Qué mirar, en tres minutos, con dos cuentas (o una tuya y otra de alguien):

1. **Quitarse de un regalo compartido.** Reserva un regalo «con más gente», entra con la otra cuenta,
   apúntate, y sal con la segunda. Debe quedar la primera persona dentro y el regalo seguir
   reservado; si sales tú siendo el último, vuelve a la lista. El botón dice **«Quitar mi
   participación»** (o «Dejar libre el regalo» si estás solo).
2. **Lo de «solo yo» y «con más gente».** Con la reserva ya hecha, cambia el interruptor en las dos
   direcciones: cerrarlo no debe echar a nadie.
3. **Marcar comprado.** Dale desde cualquier cuenta: se abre un paso que pregunta **cuánto costó al
   final**, precargado con el total. Escribe menos de lo previsto y comprueba que tu cuota baja sola
   (Gastos → lo que llevas comprometido). Y **deshacer compra** debe dejarlo como estaba, sin pedirte
   motivo.
4. **Deseos ocultos.** Con una cuenta, añade un deseo a la lista de la otra persona (una sorpresa);
   con la otra, mira su lista: debe aparecer una tarjeta dorada «Deseos ocultos: 1» sin decir de qué
   es. Al borrar la sorpresa, el número baja.
5. **Las tarjetas.** Lo que ha añadido otra persona sale en dorado suave con «Añadido por …»; lo
   tuyo, en blanco.

Si algo de esto se queda «en blanco» o no responde, es que el ruleset viejo sigue en pie: no hay
nada roto en el bundle, solo falta la mitad del servidor.

## 13. Lo que hay que hacer YA: desplegar las reglas de verdad

**Síntoma en el teléfono (2026-12-17):** al crear un deseo en la lista de otra persona, la app dice
que ese despliegue todavía no acepta regalos sorpresa / que faltan las reglas nuevas de Firestore.

**La causa, con la prueba:** el bundle nuevo escribe el contador de deseos ocultos
(`groups/{gid}/hidden/{uid}`) en el mismo batch que la sorpresa, y esa ruta **no existe** en el
ruleset que está vivo. La escritura se deniega, el batch entero cae, y la app traduce
`permission-denied` a «faltan las reglas» — que es exactamente lo que pasa. Lo mismo vale para
quitarse de un regalo compartido, el interruptor «solo yo ↔ con más gente», marcar comprado con el
importe real y deshacerlo.

**Por qué el job estaba en verde:** `.github/workflows/deploy.yml` sale con `exit 0` a propósito
cuando el deploy falla por permisos, para que cada push no quede en rojo mientras falte el rol. Su
anotación —*Firestore rules NOT deployed: The service account needs roles/firebaserules.admin*— está
en los tres últimos runs. La lección: **el verde del job no prueba que las reglas estén publicadas**;
se comprueba en las anotaciones del run o en la consola de Firebase (Firestore → Reglas → fecha del
release). Desde este push, si `firestore.rules` cambia y no se puede publicar, el job **falla** en vez
de avisar.

**Publicado a mano por el dueño en la consola** el 2026-12-17 por la noche (el `select-all` + pegar
en el móvil se le cortó una vez y la consola lo rechazó —valida antes de publicar, que es justo lo
que debe hacer—; a la segunda, fichero entero y publicación correcta).

**Actualización:** el dueño ya concedió los roles al service account (incluido
`roles/serviceusage.serviceUsageConsumer`), así que el job `firestore` del deploy ya puede publicar
el ruleset; queda confirmarlo con un tag de release. Mientras no se cree el tag, la consola sigue
siendo la última fuente publicada.

**El error de verdad (2026-12-17, 22:26 UTC, run del commit `18746bb`):** el mensaje que el workflow
daba —«needs `roles/firebaserules.admin`»— era una suposición suya, y era **falsa**. El error real,
que ahora viaja en la propia anotación del run, es este:

```
Error: Request to https://serviceusage.googleapis.com/v1/projects/<proyecto>/services/firestore.googleapis.com
had HTTP Error: 403, Permission denied to get service [firestore.googleapis.com]
```

`firebase deploy --only firestore:rules` **pregunta antes si la API de Firestore está habilitada**, y
esa llamada necesita otro permiso distinto del de reglas. La cuenta del secreto ya está confirmada
por la anotación: `github-hosting-deploy@giftscraft-c7c9e.iam.gserviceaccount.com` (la misma que
despliega el hosting, que sí funciona porque no pregunta por las APIs).

**Opción A (la buena, una vez):** concede **dos** roles a
`github-hosting-deploy@giftscraft-c7c9e.iam.gserviceaccount.com`:

| Rol | Para qué |
|---|---|
| **Administrador de reglas de Firebase** (`roles/firebaserules.admin`) | publicar el ruleset — **ya concedido**, según tu captura del IAM |
| **Consumidor de Service Usage** (`roles/serviceusage.serviceUsageConsumer`) | **falta este**: preguntar si la API de Firestore está habilitada, que es el primer paso del deploy y el que devuelve el 403 |

Se conceden en Google Cloud → IAM y administración → IAM → la cuenta → Editar (lápiz) → Añadir otro
rol. Desde ahí, cada push publica el ruleset solo.

**Opción B (ahora mismo, desde ULTRON):**

```bash
git pull
firebase deploy --only firestore:rules --project giftscraft-c7c9e
```

Y se comprueba que el release es el fichero del commit: Firebase → Firestore → Reglas (fecha del
release), o `releases` → `rulesetName` → sha256 contra `git show <sha>:firestore.rules`.

**Después, en el móvil:** toca «Actualizar» si sale el aviso y repite lo que fallaba: crear un deseo
en otra lista, quitarse de un regalo compartido, el interruptor, marcar comprado con el importe real.
Si algo sigue fallando **después** de desplegar, entonces sí es otra cosa y toca mirar la consola del
navegador.

## 14. Coordinación: salas secretas y comentarios de regalo (pendiente de desplegar)

**Qué entra:** ajuste de grupo `enableCoordination` + `allowSecretAliases` (apagados en Amigo invisible),
alias único por miembro (`members/{uid}.aliasSecreto`, máx. 20), sala secreta por destinatario
(`groups/{gid}/secretRooms/{rid}/messages`), comentarios por regalo
(`…/comments` bajo `wishes` y `surprises`; solo con **dos o más compradores** y solo los leen y
escriben quienes están apuntados al regalo) y la UI completa (botón «Sala secreta» en el
tablero, «Ir a sala secreta» en la ficha del miembro, sala a pantalla completa con alias y
sugerencias, subventana «Ir a comentarios» en *Este deseo*, y los dos checkboxes en Reglas del grupo).

**Reglas nuevas que hay que publicar** (la consola es la fuente hasta que el CI tenga permisos; ver §13):
esta vez `firestore.rules` añade la colección `secretRooms`, la regla `comments` bajo `wishes` y
`surprises` (lectura/creación solo para compradores y solo si hay ≥2), la rama de `aliasSecreto` en
`members` y la validación booleana de los dos ajustes nuevos.
Sin publicarlas, la sala y los comentarios se ven vacíos y no dejan escribir.

```bash
firebase deploy --only firestore:rules --project giftscraft-c7c9e
# o pegar firestore.rules en la consola de Firebase → Firestore → Reglas
```

**Verificado aquí:** `tsc` limpio, **311 pruebas** (8 nuevas de coordinación y hora relativa),
`build` verde y **`npm run verify:rules` 252/252 en el emulador** (17 casos nuevos: alias propio y
ajeno, lectura/escritura de la sala con el destinatario fuera, edición y borrado de mensajes y
comentarios, y regalo con un solo comprador sin comentarios). Las pantallas se han mirado en Chromium a 390×844; **falta el paseo con dos cuentas
reales** y publicar las reglas.

## 15. T86 — quién marca comprado y quién ha pagado (pendiente publicar reglas)

**Qué entra:** marcar comprado y deshacerlo ya no lo puede hacer cualquier miembro: solo el
pagador, que es un comprador del regalo. Al marcar comprado hay que decir **quién ha pagado**
(`paidByUid`, uno de los compradores y el mismo que marca); `boughtByUid` queda como quién lo
marcó y el Registro dice «marcó como comprado», no «compró». Un admin puede deshacer la compra,
pero no cerrarla si no es comprador: no podría escribir un precio que no ve. El «Pendiente/Pagado»
de los compradores solo existe con el regalo ya comprado: cada comprador confirma lo que ha puesto
(la app sugiere lo que queda por repartir) y puede desmarcarlo o corregir la cantidad cuando quiera.
En **Gastos** hay una sección **Deudas**: lo que debes a quien pagó, con botón «Resolver», y lo que
te deben.

**Reglas nuevas que hay que publicar** (misma consola de §13/§14): la rama de compra exige que el
que marca sea comprador y que `boughtByUid == paidByUid`, con `paidByUid` en `buyerUids`; la de
deshacer exige comprador o admin y limpia `paidByUid`. Si no se publican, marcar comprado con el
cliente nuevo falla en el móvil.

```bash
firebase deploy --only firestore:rules --project giftscraft-c7c9e
# o pegar firestore.rules en la consola de Firebase → Firestore → Reglas
```

**Verificado aquí:** `tsc` limpio, **321 pruebas** (canMarkBought/canUndoPurchase reescritos, 8
nuevas de importes sugeridos, pago propio y deudas, más las de pagador ajeno y no comprador), `build`
verde y **`verify:rules` 256/256 en el emulador**. Falta la prueba en el móvil con dos cuentas.

## 16. T87 — Contador de mensajes en la sala secreta (sin leer estado de lectura)

**Qué entra:** la ficha de cada miembro y la pestaña de deseos muestran un badge con el número de
mensajes de la sala secreta de esa persona. Es una agregación `getCountFromServer` (una lectura por
sala y por carga, sin descargar mensajes) y no hay reglas nuevas ni escrituras: se refresca al
abrir la tabla y al volver a la pestaña (Firestore 13 no tiene escucha en tiempo real para
agregaciones). Al entrar en la sala, los mensajes ya se escuchan en vivo.

**Por qué no hay estado de lectura por usuario:** escribir cada vez que alguien abre la sala
implicaría una escritura por abrió y, si fuera por evento, reglas nuevas; el contador sin lecturas
individuales es la versión barata y no tiene sentido mostrar «nuevo» sin saber si yo ya lo vi.
**Limitación asumida:** el número puede quedar un instante desactualizado si entra una sala que no
se está viendo; se corrige al volver a la tabla. La sala en uso sí refleja mensajes nuevos al instante.

**Verificado aquí:** `tsc` limpio, `build` verde, 317 pruebas. Falta una captura de las dos
pantallas con una sala con mensajes.

## 17. T90 — badge Compartido/Shared, compra en sorpresas, toast de errores y comentarios para pedir entrar (publicar reglas)

**Qué entra:** una reserva abierta a más gente muestra **«Compartido»/«Shared»** aunque solo la
tenga una persona; marcar comprado funciona en la ruta de **sorpresas** con las mismas reglas que en la lista
normal (solo el comprador/pagador, con `paidByUid` e importe real si hay dinero activado) y se puede
deshacer; los errores salen en un **toast fijo abajo** (visible aunque estés al final de la pantalla
o con una hoja abierta); los **comentarios** de un regalo reservado en solitario se abren para que
cualquiera del grupo pida participar y quien reservó le conteste; y la **sala secreta** deja
mencionar cualquier regalo visible del grupo, con mini tarjeta clicable que abre el detalle.

**Reglas nuevas que hay que publicar** (misma consola de §13): `canCommentOnWish` y
`canCommentOnSurprise` bajan el mínimo de compradores de 2 a 1 y dejan escribir a cualquier miembro
que no sea el destinatario; la rama de compra de `recipientWishes/.../surprises` iguala a la de
`wishes` (incluye `paidByUid`, `priceConfirmedByUid` y exige que el que marca sea comprador), y su
rama de deshacer admite y limpia `paidByUid`/`priceConfirmedByUid`.

```bash
firebase deploy --only firestore:rules --project giftscraft-c7c9e
# o pegar firestore.rules en la consola de Firebase → Firestore → Reglas
```

**Verificado aquí:** `tsc` limpio, **329 pruebas**, `build` verde y **`verify:rules` 265/265 en el
emulador** (casos nuevos de comentarios con un solo comprador, pedir entrar, compra/deshacer de una
sorpresa y compra con dinero activado en la ruta de sorpresas). Falta el paseo en el móvil con dos
cuentas y publicar las reglas.

## Lo que NO hay que hacer

- No editar `firestore.rules` en la consola y dejarlo solo ahí: el repo es la fuente, y el job lo
  volvería a pisar.
- No desplegar reglas con un ruleset que no haya pasado `npm run verify:rules` si el cambio toca la
  máquina de estados, la ceguera o la forma de los ajustes.
- No comparar el release con el árbol de trabajo: se compara con `git show <sha>:firestore.rules`,
  porque el árbol puede tener cambios sin commitear.
