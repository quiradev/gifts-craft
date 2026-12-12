# GiftsCraft — Salir del grupo (creador incluido) y el Registro

Versión 0.1 · 2026-12-12 · **§2 y §4.1–§4.3 son decisiones del dueño** (dictadas en conversación);
lo demás son propuestas, marcadas como tales. Nada de esto está implementado salvo lo que dice §1.

Especifica **T37** (salir siendo el creador, sin borrar nada) y **T38** (el Registro del grupo).

## 0. Lo que pidió el dueño, en sus palabras

- «Aunque sea creador debería poderse salir y que otro quede como admin. Da igual que se quede su
  uuid como creador: si ya no está en el grupo es algo visual, no tendría acceso al grupo.»
- «El resto de miembros deberían poder seguir estando en él.»
- «El salir no debería implicar borrar nada, únicamente su lista de deseos.»
- «Sí se deberían ajustar presupuestos al haber un integrante menos y demás.»
- «Pero hechos acontecidos como compra de algo —y eso implica que hubiera un dinero— no se debería
  modificar.»
- «Sería interesante tener un **Registro del grupo** que línea a línea se vean las acciones que se
  han llevado en el grupo con la fecha, tipo "miembro entró en el grupo", "miembro agregó tal"
  (siguiendo la configuración del grupo: si son anónimos o ciertos datos secretos no deberían
  aparecer), pero modelarlo como **eventos que se carguen sin duplicar datos**: la petición haría
  una lectura a diferentes stores que den la información que toque según la config del grupo y el
  miembro que sea.»

## 1. Qué hace hoy el código (verificado en el fichero, no supuesto)

| # | Hecho | Dónde |
|---|---|---|
| H1 | El creador **no** puede salir: la rama de salida exige `ownerUid != uid()` | `firestore.rules:212` |
| H2 | Salir borra la ficha de miembro y quita el grupo del perfil | `src/data/groupAdmin.ts:146,161` |
| H3 | Salir **no** toca ni los deseos ni las reservas del que se va | `src/data/groupAdmin.ts` (no hay una sola escritura sobre `wishes`) |
| H4 | El grupo solo lo borra el creador → sin creador dentro, nadie puede borrarlo | `firestore.rules:238` |
| H5 | El rol lo mueve solo el creador | `firestore.rules:271`, `src/data/groupAdmin.ts:113` |
| H6 | `isMemberUid` = *existe la ficha* → quien deja ficha (o se fue) puede seguir siendo destinatario | `firestore.rules:44` |
| H7 | El `state` de un deseo lleva el uid del destinatario y los uids de los compradores | `firestore.rules:337-392` |
| H8 | La expulsión exige que el creador siga dentro (`memberUids.hasAll([ownerUid])`) | `firestore.rules:233` |
| H9 | No existe ningún registro de lo que ha pasado en el grupo | — |

H4, H5 y H8 son la razón de que «el creador no puede salir» no fuera una decisión de producto sino
una consecuencia del modelo: con un solo `ownerUid`, fuera del grupo el puesto se quedaba sin casa.

## 2. Salir siendo el creador (T37)

### 2.1 La decisión

1. **Cualquiera puede salir, el creador incluido.** `ownerUid` no se toca: es el fundador histórico.
   Mientras no esté en `memberUids` **no lee el grupo, no lo gobierna y no puede borrarlo** (la
   lectura ya exige pertenencia; el gobierno pasa a los admins, §2.2). Si vuelve a entrar por el
   enlace de siempre, vuelve a ser quien dice el campo (decisión §4.3).
2. **El puesto no se va con él.** Al salir, si no queda ningún otro admin, hay que nombrar uno **en
   el mismo batch** — el mismo patrón que T24 ya usa para un admin que se va. El sucesor es el
   miembro más antiguo que no sea el que se va (`src/lib/succession.ts`), y la confirmación de salida
   lo dice antes de salir.
3. **Si ya hay otro admin, no se nombra a nadie**: el grupo queda gobernado por él y nada más.

**Elegir al sucesor es opcional (decidido por el dueño, 2026-12-12).** Por defecto hereda el miembro
más antiguo que no sea el que se va, y quien se marcha puede cambiarlo si quiere; no está obligado a
elegir a nadie. La regla ya admite *cualquier* miembro como sucesor (lo único que exige es que haya
alguno cuando el grupo se quedaría sin gobierno), así que la elección es interfaz, no permiso.

### 2.2 La autoridad cuando el creador no está dentro

```
governs(gid) = isOwner(gid)                                    // creador, y está dentro
            || (isAdmin(gid) && !ownerIsMember(gid))           // admins de un grupo sin creador
```

Es lo que sustituye a `isOwner` en las tres puertas que hoy son solo suyas: **borrar el grupo**,
**mover roles** y **retirar la invitación**. Sin esto, un grupo al que se le fue el creador se queda
zombi: nadie puede cerrarlo, nadie puede nombrar admins, y la única salida sería editar Firestore a
mano. `isOwner` pasa a exigir pertenencia (`ownerUid == uid() && uid() in memberUids`), que es lo que
impide que un ex-creador borre el grupo desde fuera.

### 2.3 «Salir no borra nada»: la ficha de miembro se queda como registro

La ficha de miembro deja de borrarse: se **marca** (`leftAt`) y su uid sale de `memberUids`. El
acceso se decide por la intersección que ya existe (`exists(ficha) && uid() in memberUids`), así que
el que se fue no entra, pero su nombre sigue teniendo dónde resolverse.

- La lista de miembros de la interfaz filtra por `memberUids` (los que ya no están no se pintan).
- `isMemberUid` (destinatario de un deseo) pasa a exigir **pertenencia actual**: no se puede escribir
  un deseo para quien se fue.
- Lo mismo para la expulsión: la ficha se marca (`removedAt`), no se borra. Es la misma idea de
  «el grupo le aparece congelado» de T29, pero sin perder el rastro.

**Por qué así y no borrando**: el Registro (§3) tiene que poder decir *quién* entró y quién se fue, y
el dueño pidió explícitamente que salir no borre nada. Duplicar el nombre dentro del evento está
descartado por el propio encargo («sin duplicar datos»).

### 2.4 Lo único que se borra: su lista de deseos

En el mismo batch, el que se va borra **los deseos de su lista** (y su estado privado). Con una
excepción, que es la del dinero:

| Estado del deseo | Qué se hace | Por qué |
|---|---|---|
| Sin reservar | se borra | es su lista |
| Reservado (sin pagar) | se borra, y **se liberan** las reservas: la cuota de quien reservaba baja | es un plan |
| **Comprado (pagado)** | se registra el hecho en el Registro (importe, fecha) y **después** se borra el deseo | el dinero ya se gastó: es un hecho, y sobrevive en el Registro |

### 2.5 Lo que se ajusta (planes) y lo que se congela (hechos)

| Plano | Al salir alguien | Por qué |
|---|---|---|
| Presupuesto / cuotas | se recalcula: las reservas **no pagadas** del que se va se liberan y su cuota deja de contar | es derivado, no una verdad |
| Sorteo (`assignments`) | si incluía al que se va, queda inválido: se limpia y se avisa (re-sorteo a un toque) | es un plan |
| Invitación, nombre, reglas | no se tocan | no dependen de quién esté |
| **Registro y compras pagadas** | **nunca se modifican** | son hechos |

El presupuesto no se guarda en ningún sitio (es `settings.maxBudgetCents` por regalo o por persona
+ lo comprometido, calculado en el cliente), así que «ajustar el presupuesto» es exactamente
*liberar sus reservas y recalcular*. No hay ninguna cifra almacenada que reescribir.

### 2.6 Casos que la regla tiene que impedir

- El creador se va sin dejar admin y sin quedar ninguno → prohibido.
- El creador que se va se nombra admin **a sí mismo** → prohibido (no está dentro).
- Un ex-creador intenta borrar el grupo, mover un rol o retirar la invitación → prohibido.
- Un ex-miembro intenta leer el grupo o figurar como destinatario de un deseo → prohibido.
- Alguien intenta expulsar al creador cuando el creador está dentro → prohibido (sigue igual).
- La expulsión deja de exigir que el creador esté dentro (H8): un grupo sin creador también expulsa.

## 3. El Registro del grupo (T38)

### 3.1 La forma: eventos que apuntan, no copias

```
groups/{gid}/events/{eventId}   { type, at, actorUid, subjectUid?, wishId?, amountCents? }
```

Ni un nombre, ni un título, ni el nombre del grupo: **referencias**. El nombre se resuelve al pintar
desde `groups/{gid}/members/*` (que ahora conserva a quien se fue: §2.3 es lo que hace posible este
punto) y el título del deseo desde el propio deseo cuando sigue existiendo.

`type` (v1): `group.created`, `group.renamed`, `settings.changed`, `member.joined`, `member.left`,
`member.removed`, `role.granted`, `role.revoked`, `draw.drawn`, `draw.invalidated`, `wish.added`,
`wish.reserved`, `wish.released`, `wish.bought`, `wish.deleted`.

### 3.2 Dos caminos, porque Firestore autoriza por documento y deniega la consulta entera

| Camino | Qué lleva | Regla |
|---|---|---|
| `groups/{gid}/events/{id}` | hechos del **grupo**: creado, renombrado, reglas, entradas/salidas, roles, sorteo | `read: isMember(gid)` (uniforme) |
| `groups/{gid}/wishes/{wishId}/events/{id}` | hechos del **regalo**: añadido, reservado, liberado, comprado | `read: isMember(gid) && uid() != wishRecipient(gid, wishId)` |

La segunda ruta es la que sostiene la ceguera: **quien debe ser ciego no puede ni listar** ese camino
(la regla es constante porque el `wishId` está en la ruta), exactamente el mismo patrón que las
sorpresas (`MODES-AND-VISIBILITY.md §6.2`). Y no se mezclan en una sola colección porque Firestore
rechaza la consulta completa si **un** documento candidato falla la regla: un evento de compra en la
colección del grupo rompería el Registro entero para el destinatario.

La petición del cliente hace, entonces, lo que pidió el dueño: **una lectura por store y merge en
cliente** — 1 consulta de eventos del grupo + los eventos de los deseos que ese miembro ya puede ver,
ordenados por fecha y paginados (50 por página).

### 3.3 La matriz: qué se ve según la configuración y quién mira

| Evento | Quién puede verlo | Qué se enseña |
|---|---|---|
| Grupo creado / renombrado / reglas cambiadas | todo miembro | el nombre y qué cambió |
| Alguien entró / salió / fue expulsado | todo miembro | el nombre (no es secreto en ningún modo de hoy) |
| Admin nombrado / retirado | todo miembro | el nombre |
| Sorteo hecho / invalidado | todo miembro | la fecha, **nunca** las asignaciones (esas viven en su propia ruta, B1) |
| Deseo añadido | miembro ≠ destinatario | autor según `wishlistMode` (en `strict_list` no hay deseos ajenos) |
| Deseo reservado / liberado | miembro ≠ destinatario | quién, según `visibilityMode`: `visual` → nombre; `hidden` → «alguien» |
| Deseo comprado | miembro ≠ destinatario | **importe siempre** (el precio lo paga el grupo, no una persona); quién, según `visibilityMode` |

**Decidido por el dueño (2026-12-12): en modo oculto el uid sí se guarda y la interfaz lo tapa.**
El evento lleva siempre `actorUid`; con `visibilityMode == 'hidden'` el Registro no lo pinta (dice
«alguien»). Queda escrito el coste, sin adornos: el dato está en el servidor, así que un miembro con
la consola abierta puede leerlo — la ceguera es de interfaz, no de servidor. Es lo contrario de lo
que propone B3 (`MODES-AND-VISIBILITY.md §6.4`), que borra las etiquetas del pasado al pasar a
oculto; si algún día se quiere esa versión, es un cambio de una rama de regla más el lector.

### 3.4 Sin duplicar datos: lo que un evento **no** lleva

Nada de `displayName`, ni `wishTitle`, ni `groupName`, ni el precio del deseo copiado. La única cifra
que un evento guarda es el **importe pagado**, y no es una copia: en cuanto el deseo se borra (§2.4),
ese importe no existe en ningún otro sitio. Es un hecho, y por eso vive en el Registro.

### 3.5 Coste

| Acción | Coste |
|---|---|
| Abrir el Registro | 1 consulta (eventos del grupo) + una por deseo visible, perezosa y de una en una |
| Cualquier acción registrable | +1 escritura, dentro del batch que ya se hacía |
| Ceguera del destinatario | 0: no puede leer esa ruta |
| `collectionGroup` | **ninguno**: descartado, exige índice nuevo y su regla no está demostrada (B3, §11.2) |

### 3.6 Fuera de alcance en v1 (declarado)

- Editar o borrar eventos: no. Un registro que se puede reescribir no es un registro.
- Retención: se pagina; el recorte de grupos muy viejos queda como decisión abierta (§4.5).
- Los eventos de chat y de equipos llegan con T13 y T25–T27.

### 3.7 Cruce con B2/B4 (anotado 2026-12-12, no construido)

La liberación de una reserva al salir —`reserved → reserved` con un comprador menos— hoy pasa porque la
regla del estado es permisiva con los campos de la compra. Cuando aterrice el cierre de B2/B4 (la máquina
de estados estricta de `MODES-AND-VISIBILITY.md §11.5`, **aún sin desplegar**: ningún ruleset en
producción la lleva), esa transición necesita su propia rama: el que se va quita **su** fila, y sin ella
su salida fallaría en bloque en cuanto compartiera un regalo.

## 4. Decisiones abiertas

**Estado (2026-12-12): 1 y 4 las decidió el dueño (arriba); 2, 3 y 5 siguen con la recomendación
como valor por defecto y están implementadas con ella.** Cambiar cualquiera es un cambio localizado:
la 1 y la 4 tocan una rama de regla, la 2 una puerta, la 3 un campo.

1. **Quién hereda cuando sale el creador** — **decidido: automático por defecto, y elegir a
   otra persona es opcional** (§2.1).
2. **Quién puede borrar el grupo cuando el creador ya no está** — *Recomendado: los admins*
   (`governs`). La alternativa (nadie) deja grupos que no se pueden cerrar nunca.
3. **Si el creador vuelve a entrar** — *Recomendado: recupera el puesto*, porque el campo dice
   `ownerUid` y no hay un segundo campo de propiedad. La alternativa —ceder el puesto para siempre al
   admin nombrado— exige `ownerUid` histórico + un `successorUid`, y no la pide nadie.
4. **Los eventos de dinero en modo oculto** — **decidido: el evento guarda el uid y la interfaz
   lo oculta** (§3.3), con el coste escrito: la ceguera es de interfaz, no de servidor.
5. **Retención del Registro** — *Recomendado: paginar ahora y decidir el recorte cuando un grupo real
   pase de 500 eventos.* Nadie tiene un grupo así todavía.

## 5. Orden de implementación

| # | Paso | Ficheros |
|---|---|---|
| 1 | **T37** — salir siendo el creador, ficha como registro, nada borrado salvo su lista, ajustes de plan | `firestore.rules`, `src/lib/succession.ts`, `src/data/groupAdmin.ts`, `src/data/groups.ts`, `src/views/group/MembersTab.tsx`, `src/views/GroupView.tsx`, `src/data/wishes.ts`, `scripts/verify-rules.mjs` |
| 2 | **T38** — el Registro: eventos + reglas + lector que compone por config y por miembro + pestaña | `firestore.rules`, `src/data/events.ts`, `src/lib/events.ts`, `src/views/group/LogTab.tsx`, `src/app/router.ts`, i18n, `scripts/verify-rules.mjs` |

**Aceptación conjunta:** `verify:rules` con los casos nuevos (el creador sale y el grupo sigue vivo y
gobernado por un admin; un ex-creador no lee ni borra; la ficha sigue ahí como registro; el
destinatario no puede listar los eventos de su deseo; en modo oculto el evento de compra no guarda
uid) **y** los que ya existían siguen verdes (`tsc --noEmit`, `npm test`, `npm run build`).
