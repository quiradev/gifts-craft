# GiftsCraft — Modelo de datos y seguridad

Versión 0.1 · Fase 0

## 1. Principio rector

Firestore autoriza **por documento, no por campo**. Por tanto, todo campo que un
miembro del grupo no debe leer vive en **otro documento**. Esa es la única forma de que
la ceguera del destinatario sea real y no cosmética.

Consecuencia de diseño: cada deseo son **dos documentos** (o tres, si es sorpresa).

## 2. Colecciones

### `users/{uid}`

```js
{
  displayName: string,
  email: string,
  photoURL: string,
  groupIds: string[],
  profileCustomised: boolean,   // true once the person edited their own name/photo
  preferences: { locale: 'en' | 'es' },  // optional; interface only, for now
  createdAt: Timestamp,
  lastSeenAt: Timestamp
}
```

The document starts as a **mirror** of the Google profile and stops being one the moment the
person edits it: `profileCustomised` makes the sign-in mirror write only `lastSeenAt`, so a
chosen name and avatar survive every login. Groups never read this document — they hold a
denormalised copy in `groups/{gid}/members/{uid}` — so saving a profile writes the owner's
document **and** fans the name out to every group in `groupIds` (one write each, not a batch:
a single denied group must not undo the rest).

### `invites/{code}` — índice de invitaciones

**Anónima y reutilizable:** no tiene destinatario ni caducidad, y `uses` es un contador, no
un cupo. El enlace `#/join/{code}` expone el código a quien lo recibe, que es exactamente
lo que se quiere: compartir el grupo con quien quieras sin darlo de alta antes. `revoked`
existe en el modelo pero el camino real de cierre es borrar el documento (el dueño).

Necesario porque un no-miembro debe poder resolver un código sin leer `groups` (que
está cerrado a miembros). Documento plano, `code` = 6 caracteres `A-Z0-9` sin
ambigüedad (`0/O`, `1/I` excluidos).

```js
{ groupId: string, groupName: string, createdByUid: string,
  createdAt: Timestamp, expiresAt: Timestamp | null, revoked: boolean, uses: number }
```

### `groups/{groupId}`

```js
{
  name: string,
  inviteCode: string,
  ownerUid: string,
  settings: {                       // ver RULES-ENGINE.md §1.1–§2
    mode: 'secret_santa' | 'all_to_all' | 'custom' | 'birthday_pot' | 'blind_bag',
    topology: 'one_to_one' | 'all_to_all' | 'many_to_one' | 'directed' | 'unassigned',
    participantUnit: 'individual' | 'subgroup',
    accountingScope: 'per_gift' | 'per_relation' | 'per_giver' | 'per_recipient' | 'per_relation_fixed',
    amountMode: 'range' | 'fixed' | 'equal_pot' | 'open',
    giftCountMode: 'exact' | 'range' | 'unlimited',
    giftCountUnit: 'per_subgroup' | 'per_recipient_member' | null,
    subgroupMultiplier: 'per_emitter_member' | 'per_recipient_member' | null,
    splitMode: 'even' | 'wallet' | 'custom',
    potTargetCents: number | null,
    activeParticipantCount: number | null,
    maxGifts: number | null,        // cuántos regalos compra cada persona (multiplicador)
    minGifts: number | null,
    maxBudgetCents: number | null,  // el importe, anclado según budgetScope
    minBudgetCents: number | null,
    budgetScope: 'gift' | 'person' | 'recipient',
    budgetMode: 'flexible' | 'strict',
    maxSpendPerGiverCents: number | null, // freno por pagador; null con ancla 'person'
    enableMoneyTracking: boolean,
    allowCollaborations: boolean,
    maxCollaboratorsPerGift: number | null,
    visibilityMode: 'visual' | 'hidden',
    wishlistMode: 'strict_list' | 'flexible' | 'free_ideas'
  },
  exclusions: [{ uidA: string, uidB: string, proposedBy: string, approved: boolean }],
  assignmentsDrawnAt: Timestamp | null,   // cuándo se sorteó; el reparto está en la subcolección
  currency: 'EUR',
  createdAt: Timestamp,
  updatedAt: Timestamp,
  memberCount: number               // denormalizado para validar límites en reglas
}
```

**Lo que este documento ya no lleva (decidido 2026-12-12, B1 y M3).** `assignments` sale a
`groups/{gid}/assignments/{giverUid}` porque este documento lo lee **cualquier** miembro, el
destinatario incluido, y Firestore no oculta campos. `adminUids` desaparece porque no era la
autoridad —`isAdmin` ya lee `members/{uid}.role`— y solo servía para pintar insignias, con el
efecto de que un admin podía reescribir la lista entera (la regla de expulsión solo comparaba
tamaños). `assignmentsRevealedAt` se va con ellos: nadie lo leía y el "quién ha visto su
tarjeta" pasa a `assignments/{giverUid}.seenAt`. Detalle y coste: `MODES-AND-VISIBILITY.md §11`.

### `groups/{groupId}/assignments/{giverUid}` — el reparto, una fila por persona

```js
{ recipientUids: string[], drawnAt: Timestamp, seenAt: Timestamp | null }
```

- El id del documento es **quien regala**, no quien recibe: el cliente lee un único documento
  (`assignments/{uid()}`), y esa ruta fija el `giverUid` de la regla — no hay consulta que pueda
  devolver otra fila. `recipientUids` es un array para no cerrar la puerta a N:M
  (`MODES-AND-VISIBILITY.md §9`); hoy lleva exactamente un uid, o el documento no existe.
- En `cycle` la escribe **el sorteo** (owner) en el mismo batch que `assignmentsDrawnAt`. En
  `free` no existe: el equipo es "todos menos el destinatario" y se calcula sin documento.
- `seenAt` lo escribe el propio giver la primera vez que ve su tarjeta: 1 escritura por persona
  y sorteo. Es lo que permite al owner decir "3 de 6 ya lo vieron" antes de un re-sorteo que
  cambia la asignación de todos; `assignmentsRevealedAt` no lo leía nadie.
- Reglas: `get` si `uid() == giverUid || isOwner(gid)`; `list` solo `isOwner(gid)`; `write` solo
  `isOwner(gid)`; el giver solo puede poner `seenAt`, una vez. El destinatario **no** lee la
  fila de quien le regala: eso es la sorpresa.
- Coste: +1 lectura al abrir el grupo (la fila propia, `subscribeAssignment`); el panel del
  owner pasa a 1 consulta = N lecturas, y solo cuando lo abre; el sorteo pasa de 1 escritura a
  N+1 (101 en un grupo de 100, bajo el tope de 500 por batch).

### `groups/{groupId}/ledger/{uid}/events/{wishId_revision}` — mi libro de compras

```js
{
  wishId: string, recipientUid: string, isSurprise: boolean, revision: number,
  buyerUid: string, actorUid: string,
  fromStatus: 'available'|'reserved'|'bought', toStatus: 'available'|'reserved'|'bought',
  amountCents: number, deltaBoughtCents: number, deltaReservedCents: number,
  reason: string|null, createdAt: Timestamp
}
```

- Registro inmutable por comprador; solo ese comprador puede leerlo. Se crea en la misma
  transacción que cambia `private/state`. La regla comprueba que la revisión avanza una unidad,
  que los estados coinciden con `get()`/`getAfter()` y que el actor pertenece al regalo.
- Cada evento guarda deltas firmados: `reserved → bought` resta compromiso y suma gasto real;
  `bought → reserved` hace lo contrario. La reversión administrativa conserva compradores e
  importes y exige motivo. `available` no suma saldo.
- No es un agregado autoritativo: los balances se reconstruyen desde estados y aportaciones que
  el visor tiene permiso para leer; no se usan estos eventos para inferir estados ciegos. Si una
  escritura antigua no lleva revisión, se trata como revisión 0 al migrar; no se migran reservas
  a compras.

### `groups/{groupId}/members/{uid}`

```js
{ uid, displayName, photoURL, role: 'owner'|'admin'|'member', joinedAt: Timestamp,
  inviteCode: string, leftAt?: Timestamp|null, removedAt?: Timestamp|null }
```

La ficha **no se borra** al salir ni al ser expulsado: se marca (`leftAt` / `removedAt`) y el
acceso lo decide `memberUids`, así que una ficha marcada no concede nada. Volver con el código vivo
limpia las marcas (`joinGroupByCode` escribe encima). Solo el derribo del grupo borra fichas, y la
del creador ni entonces — ningún admin puede borrarla a mano.

Denormalización deliberada: el nombre y la foto se copian para poder pintar la lista de
miembros sin leer `users/{uid}` de cada uno (N lecturas → 1). `role` es la **única** autoridad
sobre quién es admin (decisión M3): el documento del grupo ya no lleva `adminUids`, así que no
hay una segunda lista que pueda desmentirle.

### `groups/{groupId}/hidden/{uid}` — cuántos deseos se le esconden a alguien

```js
{ count: number, updatedAt: Timestamp }
```

Un regalo sorpresa y una idea están **denegados a la persona a la que van**: eso es la ceguera, y es
por lo que su lista no puede contarlos. Lo único que cruza esa pared es **un número**, y vive aquí:
legible por todo el grupo, escrito por quien añade o quita el deseo —`increment(1)` **en el mismo
batch** que el alta, y una transacción al borrar, porque una sorpresa escrita antes de que existiera
el contador no tiene documento que bajar y eso no puede impedir borrarla—, y con dos ramas que solo
dejan moverlo de uno en uno y nunca por debajo de cero. El destinatario lo **lee** y no lo escribe.

No es un campo de `members/{uid}` a propósito: el bloque de reglas de miembros está en el techo de
1.000 expresiones de Firestore (ver `TASKS.md`, T83), y un contador cosmético no puede ser la razón
por la que un relevo de admin o una salida dejen de evaluarse. Entra en la cascada de borrado del
grupo (`deleteGroupCascade`).

### `groups/{groupId}/wishes/{wishId}` — cara pública

> **Corrección (2026-12-11), importante:** la versión original de este documento proponía un
> campo `audience` para separar los deseos visibles al destinatario de las sorpresas. **No
> funciona**: Firestore rechaza la consulta *completa* de una colección si algún documento
> candidato falla la regla, así que una colección con documentos de legibilidad mixta rompe el
> listado para todo el mundo. La colección `wishes` lleva por tanto **una única regla uniforme**
> (`isMember`) y las sorpresas necesitan **su propio camino por destinatario**
> `groups/{gid}/recipientWishes/{recipientUid}/surprises/{wishId}`, con la regla
> `allow read: if isMember(gid) && uid() != recipientUid`, que sí es uniforme y demostrable
> desde la ruta). **Decidido el 2026-12-12 (B5):** se implementa como T12 mínimo, y `items` se
> queda en `wishes` hasta T25.

Solo campos que el **destinatario puede leer**, y solo los escribe él: la lista de cada persona
es suya (`recipientUid == createdByUid == uid()`). Con eso `wishlistMode: 'strict_list'` deja de
ser una cláusula de regla y pasa a ser la forma del dato. **Un deseo de un tercero ya no se
escribe aquí**: si alguien propone un regalo para otro, es una sorpresa y va a
`recipientWishes/{rid}/surprises` (B5, más abajo). Por eso `audience` desaparece.

```js
{
  recipientUid: string,            // siempre uid()
  createdByUid: string,            // siempre uid(); == recipientUid
  title: string,
  description: string | null,
  category: string | null,
  url: string | null,
  imageUrl: string | null,         // URL del enlace, o el marcador 'media' (ver 2.1.1), o null
  storeName: string | null,
  priority: number | null,         // 1..5 o null; lo declara el destinatario y lo ve el grupo
  createdAt: Timestamp,
  updatedAt: Timestamp
}
```

Prohibido aquí: `status`, `priceCents`, compradores, contadores, `isSurprise`, `audience` y
cualquier referencia a hilos. Si aparece uno de esos campos, es un fallo de diseño que rompe la
regla de oro.

#### 2.1.1 `groups/{groupId}/wishes/{wishId}/media/photo` — la foto que puso una persona

**Decidido el 2026-12-13 (T64), sin desplegar.** El dueño pidió poder poner una imagen propia en un
deseo, de la galería o de la cámara del móvil. **No hay Cloud Storage en este proyecto**: el bucket
`giftscraft-c7c9e.firebasestorage.app` no existe (`GET /v0/b/…/o` → 404, medido el 2026-12-13) y
habilitarlo en un proyecto nuevo exige un plan de pago, así que el fichero se guarda como data URL.

```js
{ dataUrl: string, updatedAt: Timestamp }   // JPEG en base64, <= 600 000 caracteres
```

| Detalle | Decisión |
|---|---|
| Dónde | documento propio bajo el deseo, no un campo de `wishes/{wishId}` |
| Por qué | cada escritura de la cara pública entrega el documento entero a todos los miembros: unos cientos de KB ahí se descargan en cada cambio de la lista |
| El puntero | `imageUrl == 'media'`; la URL real se lee de aquí **una vez por deseo que tenga foto** |
| El enlace | mientras no haya foto, `imageUrl` lleva el `og:image` del enlace; elegir foto lo sustituye, quitarla vuelve al enlace |
| Tamaño | 1280 px de lado mayor y recompresión en el cliente (`src/lib/images.ts`); el tope real lo pone la regla |
| Privacidad | la recompresión tira el EXIF (incluido el GPS). En una sorpresa la regla deja fuera al destinatario, igual que del deseo |
| Borrado | `deleteWish` se lleva la foto en el mismo batch: Firestore no borra en cascada |
| Lectura | `isMember(gid)`; en la sorpresa, `isMember(gid) && uid() != rid` |
| Escritura | el mismo par que edita el deseo (destinatario o autor), nunca un admin |

### `groups/{groupId}/wishes/{wishId}/private/state` — cara secreta

```js
{
  status: 'available' | 'reserved' | 'bought',
  priceCents: number | null,          // editable cuando quiera su dueño o su autor (T53)
  buyerCount: number,                 // agregado del cliente; cosmético
  paidCount: number,                  // agregado del cliente; cosmético
  openForMoreCollaborators: boolean,
  maxCollaborators: number | null,
  reservedByLabel: string | null,     // solo en `visual`; en `hidden` la regla exige null
  boughtAt: Timestamp | null,
  boughtByLabel: string | null,       // solo en `visual`, se escribe al confirmar
  updatedAt: Timestamp
}
```

**Ni un uid.** `recipientUid`, `reservedByUid`, `boughtByUid`, `isSurprise` y el array `buyers`
salen del documento (B3). El primero era una copia que la regla creía en vez de leer el padre
(B2); los demás convertían el anonimato en una etiqueta, porque con la colección `members` a mano
el mapa `uid → displayName` estaba a una línea. `reservedByUid` y `boughtByUid` no tenían ningún
consumidor en `src/`. Lo que ve un tercero ahora: cuántos compradores hay, cuántos han pagado, el
precio y, **solo si el grupo eligió `visual`**, un nombre ya resuelto en el momento del cambio de
estado.

`reservedByLabel` / `boughtByLabel` son una foto, no una unión: si la persona se renombra
después, la etiqueta se queda como estaba. La regla las ata al actor
(`== get(memberRef).data.displayName`) para que nadie firme con el nombre de otro, y exige `null`
cuando `visibilityMode == 'hidden'`: "en oculto nunca viaja un nombre" pasa a ser una invariante
del servidor, no una decisión de la UI.

Ruta `private` como **documento único**: `wishes/{wishId}/private/state`. Lectura y escritura
exigen `uid() != wishRecipient(gid, wishId)`: el destinatario sale del **padre**, no de una copia.

#### Las transiciones que aceptan las reglas hoy (2026-12-17)

La máquina de estados está escrita como un encadenado de ramas **más cinco ramas propias**, y el
orden importa: las cinco van **antes** de la cadena porque el presupuesto de expresiones es de 1.000
por documento y para todas sus reglas juntas (`TASKS.md`, T83).

| Movimiento | Quién | Qué puede cambiar |
|---|---|---|
| `available → reserved` | cualquier miembro menos el destinatario | una fila, la suya: `buyers`, `buyerUids`, `reservedByUid`, `openForMoreCollaborators` |
| `reserved → reserved` (apuntarse) | cualquier miembro que no esté dentro | una fila más, y solo la suya; exige `openForMoreCollaborators` y el espejo completo |
| `reserved → reserved` (ajustar tu parte) | quien está en el regalo | los importes y `paid` de las filas; quién está dentro y quién reservó, congelados |
| `reserved → reserved` (quitarse) | **la fila que se va**, leída del espejo | una fila menos, y tiene que ser la suya; `reservedByUid` pasa a una fila que queda si se va su autor |
| `reserved → available` (irse el último) | quien estaba dentro | vacía filas y limpia la reserva: el regalo vuelve a la lista |
| `reserved → reserved` (abrir/cerrar) | quien hizo la reserva | solo `openForMoreCollaborators`; cerrar **no** echa a nadie |
| `reserved → bought` | **cualquier miembro** menos el destinatario, con el importe real | las mismas personas (mismo número de filas y el mismo espejo) y los importes de cada fila, repartidos por `rescaleShares` |
| `bought → reserved` | **cualquier miembro** menos el destinatario | solo el sello de la compra: `buyers` congelados |

El evento del libro (`ledger/{uid}/events/{wishId}_{revision}`) acompaña a cada transición y exige
`event.actorUid == uid()` y que la revisión sea la del estado después y la anterior más uno. Desde el
2026-12-17 **no exige ser admin ni un motivo escrito**: el actor es el registro.

### `groups/{groupId}/wishes/{wishId}/buyers/{uid}` — quién puso cuánto

```js
{ alias: string, role: 'reserver' | 'collaborator', amountCents: number | null,
  paid: boolean, joinedAt: Timestamp }
```

- Legible por los **co-compradores** del regalo y por un admin (`isBuyer(gid, wishId) ||
  isAdmin(gid)`), no por el resto del grupo. Es la contrapartida de sacar los uids del `state`:
  el equipo que compra junto sigue necesitando importes y `paid` por persona, y sin esta ruta el
  reparto de cuotas no se puede ni mostrar ni marcar.
- Lo que se gana no es solo anonimato: cada uno **solo puede escribir su propia fila**
  (`uid() == buyerUid`; `update` limitado a `amountCents` y `paid`), así que el agujero de B4
  —cualquier miembro reescribía importes y `paid` ajenos— se cierra por forma, no por condición.
  Un admin puede corregir `paid`, nada más.
- `alias` (`#1`, `#2`…) es lo que ve un co-comprador en `hidden`; `role` distingue a quien
  reservó (puede liberar, con un admin) de quien se unió.
- Coste: al abrir la hoja de un regalo, 1 lectura por comprador (≤ 20 por
  `maxCollaboratorsPerGift`); el resto del grupo hace **0** lecturas de esta ruta. Escrituras:
  reservar/unirse crean 1 fila propia; pagar escribe 1 fila propia.

### `groups/{groupId}/recipientWishes/{rid}/surprises/{wishId}` — el regalo sorpresa

Un **solo** documento: cara y estado de compra juntos.

```js
{
  recipientUid: string,            // == rid; la ruta es la autoridad
  createdByUid: string,
  title, description, category, url, imageUrl, storeName,
  status: 'available' | 'reserved' | 'bought',
  priceCents: number | null,
  buyerCount: number, paidCount: number,
  openForMoreCollaborators: boolean, maxCollaborators: number | null,
  reservedByLabel: string | null, boughtAt: Timestamp | null, boughtByLabel: string | null,
  createdAt: Timestamp, updatedAt: Timestamp
}
```

- Separado de `wishes` porque Firestore rechaza la consulta **entera** de una colección si un
  candidato falla la regla: un documento que el destinatario no puede leer rompería su lista.
  Aquí la regla es `isMember(gid) && uid() != rid`, y `rid` es constante dentro de la ruta, así
  que la consulta es demostrable y el destinatario no puede ni listar.
- Es **un** documento y no dos (cara + `private/state`) a propósito: el único ciego es el
  destinatario, que no lee **nada** de esta ruta; el lado de la compra lo ve todo el equipo, así
  que separarlo duplicaría lecturas (2n en vez de n) y escrituras sin comprar privacidad.
- Lo escriben los miembros que regalan: cualquiera ≠ destinatario, y solo si
  `wishlistMode != 'strict_list'` — en `strict_list` nadie añade nada a la lista de otro.
- Las compras cuelgan igual: `.../surprises/{wishId}/buyers/{uid}`.
- Coste: la lista de propuestas de **un** destinatario = 1 consulta (n documentos). Se suscribe
  en perezoso: solo la lista abierta, una a la vez; en un grupo de 100 nunca se abren 99.

### `groups/{groupId}/wishes/{wishId}/threads/{threadId}` — negociación

`threadId` es fijo: `main`. Un hilo por regalo (no por par), como pide la spec.

```js
{ wishId, open: boolean, participantSlots: number, createdAt, closedAt }
```

### `.../threads/main/messages/{msgId}`

```js
{ slot: number, alias: string, text: string, offerUrl: string | null, createdAt: Timestamp }
```

Sin `senderUid`. La autoría va en un subdocumento:

### `.../messages/{msgId}/private/meta`

```js
{ authorUid: string }
```

Reglas: legible solo por el autor y por los admins. Así un tercero en modo oculto no
puede descubrir la identidad ni inspeccionando el payload.

### `groups/{groupId}/recipientChats/{recipientUid}`

```js
{ recipientUid, messageCount: number, lastMessageAt: Timestamp }
```

`.../recipientChats/{recipientUid}/messages/{msgId}`

```js
{ senderUid, senderName, text, createdAt }
```

Aquí la identidad **sí** es pública dentro del grupo (es un chat normal); lo único
prohibido es que el destinatario lo lea.

### `groups/{groupId}/audit/{eventId}` (admin)

```js
{ type: 'role_change'|'rule_change'|'draw'|'force_release'|'group_delete',
  actorUid, payload: object, createdAt }
```

## 3. Índices

```json
[
  { "collectionGroup": "wishes", "fields": [
      { "fieldPath": "recipientUid", "order": "ASCENDING" },
      { "fieldPath": "createdAt", "order": "DESCENDING" } ] }
]
```

Colecciones con `collectionGroup` queries no son necesarias en v1: todo se consulta por
subcolección de un grupo. Si en el futuro hay un "mis regalos en todos mis grupos",
será `collectionGroup('wishes')` + índice compuesto con `recipientUid`.

## 4. Reglas de seguridad (`firestore.rules`)

### 4.1 Helpers

```
rules_version = '2';
service cloud.firestore {
  match /databases/{db}/documents {

    function signedIn() { return request.auth != null; }
    function uid()      { return request.auth.uid; }

    function memberDoc(gid) {
      return /databases/$(db)/documents/groups/$(gid)/members/$(uid());
    }
    function isMember(gid)  { return signedIn() && exists(memberDoc(gid)); }
    function memberRole(gid) {
      return isMember(gid) ? get(memberDoc(gid)).data.role : '';
    }
    function isAdmin(gid) {
      return memberRole(gid) in ['owner', 'admin'];
    }
    function isOwner(gid) {
      return isMember(gid) && get(/databases/$(db)/documents/groups/$(gid)).data.ownerUid == uid();
    }
    function groupData(gid) {
      return get(/databases/$(db)/documents/groups/$(gid)).data;
    }
    function isSettingsOnlyChange() {
      return request.resource.data.diff(resource.data).affectedKeys()
             .hasOnly(['settings', 'exclusions', 'updatedAt', 'assignmentsDrawnAt']);
    }
```

Cada `get`/`exists` cuenta como lectura y está limitado a 10 por evaluación de petición
individual (20 en queries por lotes). El patrón anterior usa como mucho 3.

### 4.2 `users`

```
match /users/{userId} {
  allow read:   if signedIn() && (uid() == userId || isCoMember(userId));
  allow create: if uid() == userId
                && request.resource.data.keys().hasAll(['displayName','email','photoURL'])
                && request.resource.data.groupIds.size() <= 50;
  // `profileCustomised` y `preferences` son ajustes propios: el primero protege el nombre
  // editado del espejo de Google, el segundo guarda el idioma de la interfaz.
  allow update: if uid() == userId
                && request.resource.data.diff(resource.data).affectedKeys()
                     .hasOnly(['displayName','photoURL','groupIds','lastSeenAt',
                               'profileCustomised','preferences']);
  allow delete: if false;
}
```

`isCoMember(target)` no se puede expresar sin leer ambos grupos (coste alto). Alternativa
adoptada: `users` legible solo por su dueño; los datos de otros miembros se leen de
`members/{uid}` (que ya está denormalizado). Simplifica y abarata.

### 4.3 Deseos — el núcleo de la ceguera (decidido 2026-12-12; **no desplegado**)

> **Lo que hay desplegado hoy** es la forma anterior: cara + `private/state` con `buyers[]`, la
> lista paralela `buyerUids` y `reservedByUid`/`boughtByUid`. `t_e407096a` cerró B2 y B4 *sobre
> esa forma* (transiciones explícitas, importes que solo toca un admin, destinatario leído del
> padre con `get`/`getAfter`). El paso 3 de `docs/MODES-AND-VISIBILITY.md §11.5` sustituye esas
> ramas por las de abajo; las dos formas no conviven.
>
> **Ojo con `buyerUids`:** las reglas desplegadas hasta ahora no lo exigían
> (`git show HEAD:firestore.rules | grep -c buyerUids` = 0), así que **ningún documento de
> producción lo lleva** aunque el cliente lo escriba desde este cambio. Por eso las ramas de "un comprador mantiene su fila" y
> `reserved → bought` aceptan también a **quien reservó** (`reservedByUid`), y la primera
> escritura de esa persona siembra el espejo con todas las filas. Una reserva antigua con varios
> compradores sigue legible, pero hasta que su reservador (o un admin) la toque, los demás no
> pueden editar su importe.

Tres rutas con una regla uniforme cada una. Ninguna decide quién lee con un campo que escriba el
cliente: el destinatario se lee del **padre** y lo demás se prueba con la ruta. Esquema (la forma
final y sus casos negativos son de T26/T12 en `scripts/verify-rules.mjs`).

> **Lo que sí está desplegado y no es un esquema:** las **dos** rutas del deseo (lista propia y
> sorpresa) llevan además un bloque `match /media/{mediaId}` con la foto propia de T64 — forma, tipo
> y tope de tamaño comprobados en el servidor y el destinatario de una sorpresa excluido
> (§2.1.1). Se apoya en el padre (`get(wishRef…)` / `get(surpriseRef…)`), como el resto.

```js
function wishRef(gid, wishId)  { return /databases/$(db)/documents/groups/$(gid)/wishes/$(wishId); }
function stateRef(gid, wishId) { return /databases/$(db)/documents/groups/$(gid)/wishes/$(wishId)/private/state; }
function buyerRef(gid, wishId, buyerUid) {
  return /databases/$(db)/documents/groups/$(gid)/wishes/$(wishId)/buyers/$(buyerUid);
}
function wishRecipient(gid, wishId) { return get(wishRef(gid, wishId)).data.recipientUid; }
function isBuyer(gid, wishId) { return exists(buyerRef(gid, wishId, uid())); }
function isVisual(gid) { return groupData(gid).settings.get('visibilityMode', 'visual') == 'visual'; }
function ownName(gid) { return get(memberDoc(gid)).data.displayName; }

match /groups/{gid}/wishes/{wishId} {
  // Cara pública: la lista de cada persona, escrita por ella. Una sola regla para toda la
  // colección, porque Firestore rechaza la consulta entera si un candidato falla.
  allow read: if isMember(gid);
  allow create: if isMember(gid)
    && request.resource.data.createdByUid == uid()
    && request.resource.data.recipientUid == uid()        // mi lista es mía (adiós cláusula M1)
    && request.resource.data.title is string
    && request.resource.data.title.size() > 0
    && request.resource.data.title.size() <= 200;
  allow update: if isMember(gid) && uid() == resource.data.createdByUid
    && changedKeys().hasOnly(['title','description','category','url','imageUrl','storeName','updatedAt']);
  allow delete: if isMember(gid) && (uid() == resource.data.recipientUid || isAdmin(gid));

  match /private/{docId} {
    // Cara secreta. `recipientUid` NO se duplica aquí: era la copia que la regla creía (B2).
    allow get: if isMember(gid) && uid() != wishRecipient(gid, wishId);
    allow list: if false;                       // es un documento, no una colección

    allow create: if docId == 'state'
      && isMember(gid) && uid() != wishRecipient(gid, wishId)
      && request.resource.data.status == 'available'
      && request.resource.data.buyerCount == 0
      && request.resource.data.paidCount == 0
      && request.resource.data.reservedByLabel == null
      && request.resource.data.boughtByLabel == null
      && (request.resource.data.priceCents == null || request.resource.data.priceCents is int);

    allow update: if isMember(gid)
      && uid() != wishRecipient(gid, wishId)
      // el precio no se reescribe nunca, ni por el comprador ni por un tercero (B4)
      && request.resource.data.priceCents == resource.data.priceCents
      && changedKeys().hasOnly(['status','buyerCount','paidCount','openForMoreCollaborators',
                                'maxCollaborators','reservedByLabel','boughtAt','boughtByLabel','updatedAt'])
      && request.resource.data.paidCount >= 0
      && request.resource.data.paidCount <= request.resource.data.buyerCount
      && (
           // mismo estado: unirse (con la fila propia detrás) o marcar pagado
           (request.resource.data.status == resource.data.status
            && request.resource.data.reservedByLabel == resource.data.get('reservedByLabel', null)
            && request.resource.data.boughtByLabel == resource.data.get('boughtByLabel', null)
            && (request.resource.data.buyerCount == resource.data.buyerCount
                || (request.resource.data.buyerCount == resource.data.buyerCount + 1
                    && existsAfter(buyerRef(gid, wishId, uid())))))
        // reservar: solo desde available, un comprador, y la fila creada en el mismo batch
        || (resource.data.status == 'available' && request.resource.data.status == 'reserved'
            && request.resource.data.buyerCount == 1
            && existsAfter(buyerRef(gid, wishId, uid()))
            && request.resource.data.reservedByLabel == (isVisual(gid) ? ownName(gid) : null))
        // cerrar: cualquier comprador del regalo
        || (resource.data.status == 'reserved' && request.resource.data.status == 'bought'
            && isBuyer(gid, wishId)
            && request.resource.data.boughtByLabel == (isVisual(gid) ? ownName(gid) : null))
        // liberar: quien reservó (o un admin)
        || (resource.data.status == 'reserved' && request.resource.data.status == 'available'
            && (isAdmin(gid) || (isBuyer(gid, wishId)
                                 && get(buyerRef(gid, wishId, uid())).data.role == 'reserver')))
        // revertir un comprado: quien lo marcó, o un admin (PRODUCT-SPEC §6)
        || (resource.data.status == 'bought' && request.resource.data.status == 'reserved'
            && (isAdmin(gid) || uid() == resource.data.get('boughtByUid', null)))
        // pasar a `hidden` borra las etiquetas ya escritas: un admin, y solo a null
        || (changedKeys().hasOnly(['reservedByLabel','boughtByLabel','updatedAt'])
            && request.resource.data.reservedByLabel == null
            && request.resource.data.boughtByLabel == null
            && isAdmin(gid))
      );
  }

  // Quién puso cuánto: los co-compradores y el admin. Nadie más, y cada uno su fila.
  match /buyers/{buyerUid} {
    allow get, list: if isBuyer(gid, wishId) || isAdmin(gid);

    allow create: if uid() == buyerUid
      && isMember(gid) && uid() != wishRecipient(gid, wishId)
      && request.resource.data.keys().hasOnly(['alias','role','amountCents','paid','joinedAt'])
      && request.resource.data.alias is string && request.resource.data.alias.size() <= 8
      && request.resource.data.role in ['reserver','collaborator']
      && request.resource.data.paid == false
      && (request.resource.data.amountCents == null || request.resource.data.amountCents is int)
      && getAfter(stateRef(gid, wishId)).data.status == 'reserved'
      && (request.resource.data.role == 'reserver'
          ? getAfter(stateRef(gid, wishId)).data.buyerCount == 1
          : getAfter(stateRef(gid, wishId)).data.buyerCount > 1);

    // Solo mi fila, y solo importe y pago: el agujero de B4 se cierra por forma.
    allow update: if uid() == buyerUid && changedKeys().hasOnly(['amountCents','paid']);
    allow update: if isAdmin(gid) && changedKeys().hasOnly(['paid']);

    // Liberar borra todas las filas en el mismo batch que devuelve el estado a `available`.
    allow delete: if (isAdmin(gid)
        || (isBuyer(gid, wishId) && get(buyerRef(gid, wishId, uid())).data.role == 'reserver'))
      && (!existsAfter(stateRef(gid, wishId))
          || getAfter(stateRef(gid, wishId)).data.status == 'available');
  }
}

// Sorpresas: `rid` es constante en la ruta, así que la regla se demuestra en una consulta y el
// destinatario no puede ni listar. Guardas de transición idénticas a `wishes`, con `uid() != rid`.
match /groups/{gid}/recipientWishes/{rid}/surprises/{wishId} {
  allow read: if isMember(gid) && uid() != rid;

  allow create: if isMember(gid)
    && uid() != rid
    && exists(memberRef(gid, rid))                      // el destinatario de la ruta es del grupo
    && request.resource.data.recipientUid == rid
    && request.resource.data.createdByUid == uid()
    && groupData(gid).settings.get('wishlistMode', 'flexible') != 'strict_list'
    && request.resource.data.status == 'available'
    && request.resource.data.buyerCount == 0
    && request.resource.data.title is string
    && request.resource.data.title.size() > 0
    && request.resource.data.title.size() <= 200;

  allow update: if isMember(gid) && uid() != rid
    && request.resource.data.recipientUid == rid
    && request.resource.data.priceCents == resource.data.priceCents
    && changedKeys().hasOnly(['title','description','category','url','imageUrl','storeName',
                              'status','buyerCount','paidCount','openForMoreCollaborators',
                              'maxCollaborators','reservedByLabel','boughtAt','boughtByLabel','updatedAt']);

  allow delete: if isMember(gid) && uid() != rid
    && (uid() == resource.data.createdByUid || isAdmin(gid));

  match /buyers/{buyerUid} { /* igual que wishes/{wishId}/buyers */ }
}

// Ledger: eventos inmutables, uno por comprador y revisión.
match /groups/{gid}/ledger/{buyerUid}/events/{eventId} {
  allow read: if isMember(gid) && uid() == buyerUid;
  allow create: if isMember(gid) && isMemberUid(gid, buyerUid)
    && validLedgerEvent(gid, buyerUid, request.resource.data);
}

// El reparto: una fila por giver. El destinatario no lee la de quien le regala — esa es la
// sorpresa — y las invariantes del sorteo que sí son locales se comprueban aquí.
match /groups/{gid}/assignments/{giverUid} {
  allow get: if signedIn() && (uid() == giverUid || isAdmin(gid));
  allow list: if isOwner(gid);
  allow create, update: if isOwner(gid)
    && request.resource.data.recipientUids is list
    && request.resource.data.recipientUids.size() >= 1
    && groupData(gid).memberUids.hasAll(request.resource.data.recipientUids)
    && !request.resource.data.recipientUids.hasAny([giverUid])      // nadie se regala a sí mismo
    && request.resource.data.drawnAt is timestamp;
  allow update: if signedIn() && uid() == giverUid
    && changedKeys().hasOnly(['seenAt'])
    && resource.data.get('seenAt', null) == null;
  allow delete: if isOwner(gid);
}
```

Presupuesto de `get()`: la petición más cara es el `update` de `state` —`isMember` (2) +
`wishRecipient` (1) + `ownName` (1) + `buyerRef` (1) = 5 de los 10 permitidos. Ninguna ruta nueva
añade un `get` por documento leído.

> Las reglas no pueden validar "presupuesto" ni "límite de regalos" porque requieren
> agregados. Esas invariantes se comprueban en `runTransaction` (cliente) y se
> documentan como **no garantizadas por el servidor** (§5). Mitigación aceptada: el daño
> máximo es un grupo desordenado entre amigos, no una brecha de datos.

### 4.4 Negociación anónima

```
match /groups/{gid}/wishes/{wishId}/threads/{threadId} {
  allow read: if isMember(gid) && uid() != giftRecipient(gid, wishId);
  allow write: if false;   // se crea como efecto de la primera reserva (batch)

  match /messages/{msgId} {
    allow read: if isMember(gid) && uid() != giftRecipient(gid, wishId);

    allow create: if isMember(gid)
                  && uid() != giftRecipient(gid, wishId)
                  && request.resource.data.keys().hasOnly(['slot','alias','text','offerUrl','createdAt'])
                  && request.resource.data.text.size() <= 1000;

    allow update, delete: if false;   // mensajes inmutables

    match /private/{docId} {
      allow read: if isMember(gid) && (docId != 'meta'
                   || get(/databases/$(db)/documents/…/private/meta).data.authorUid == uid()
                   || isAdmin(gid));
      allow create: if isMember(gid)
                    && docId == 'meta'
                    && request.resource.data.authorUid == uid();
      allow update, delete: if false;
    }
  }
}
```

`giftRecipient(gid, wishId)` = `get(wishes/$(wishId)).data.recipientUid`. Ese `get` es
el que permite cerrar el hilo al destinatario sin duplicar el campo.

### 4.5 Chat por destinatario

```
match /groups/{gid}/recipientChats/{recipientUid} {
  allow read, write: if isMember(gid) && uid() != recipientUid;

  match /messages/{msgId} {
    allow read: if isMember(gid) && uid() != recipientUid;
    allow create: if isMember(gid) && uid() != recipientUid
                  && request.resource.data.senderUid == uid()
                  && request.resource.data.text.size() <= 1000;
    allow update, delete: if isAdmin(gid);   // moderación
  }
}
```

### 4.6 Grupos, miembros e invitaciones

Del `firestore.rules` real (las tres rutas que gobiernan la pertenencia), **con las decisiones
B1 y M3 ya aplicadas**: el fichero desplegado todavía lleva `assignments` y `adminUids` en el
grupo, y este bloque es el destino. El listado de campos de cada `allow update` es la parte que
importa: Firestore autoriza por documento, así que el `hasOnly` es lo que impide que un miembro
cambie de paso cualquier otra cosa.

```
match /invites/{code} {
  allow get:    if signedIn();                                  // resolver el código, con sesión
  allow list:   if false;                                       // nada de enumerar invitaciones
  allow create: if signedIn() && request.resource.data.createdByUid == uid()
                && request.resource.data.revoked == false && request.resource.data.uses == 0;
  allow update: if signedIn() && changedKeys().hasOnly(['uses'])
                && request.resource.data.uses == resource.data.uses + 1;
  // El nombre que anuncia la tarjeta del enlace es una copia: renombrar el grupo la actualiza
  // en el mismo batch (quien la lee antes de unirse no puede leer `groups`).
  allow update: if isAdmin(resource.data.groupId)
                && changedKeys().hasOnly(['groupName'])
                && request.resource.data.groupName is string
                && request.resource.data.groupName.size() > 0
                && request.resource.data.groupName.size() <= 80;
  allow delete: if isOwner(resource.data.groupId);               // retirar el código
}

match /groups/{gid} {
  // `uid() in resource.data.memberUids` y no `isMember(gid)`: un exists()/get() no se puede
  // evaluar para una *consulta de colección*, y la lista "mis grupos" del dashboard se
  // respondía entera con permission-denied. Una condición sobre los campos del propio
  // documento sí es demostrable desde la query.
  allow read: if signedIn() && uid() in resource.data.memberUids;
  allow create: if signedIn() && request.resource.data.ownerUid == uid()
                && request.resource.data.memberUids == [uid()]
                && request.resource.data.memberCount == 1
                && request.resource.data.name is string
                && request.resource.data.name.size() > 0
                && request.resource.data.name.size() <= 80;

  // Ajustes, exclusiones y nombre: owner y admins. `assignments` y `adminUids` ya no existen
  // (B1, M3): el reparto vive en `assignments/{giverUid}` y el rol en `members/{uid}.role`.
  allow update: if isAdmin(gid)
                && changedKeys().hasOnly(['settings','exclusions','name','inviteCode','updatedAt']);

  // El sorteo marca la fecha. Solo el owner lo ejecuta (PRODUCT-SPEC F3.1), así que el metadato
  // se escribe en la misma rama que el reparto, no en la de ajustes.
  allow update: if isOwner(gid)
                && changedKeys().hasOnly(['assignmentsDrawnAt','updatedAt'])
                && request.resource.data.assignmentsDrawnAt is timestamp;

  // Unirse: exactamente uno más, y la ficha de miembro tiene que citar el código vivo del
  // grupo. `getAfter` lo lee tal y como quedará *después* del batch, así que el orden de las
  // escrituras no importa y no hace falta leer el grupo (un no-miembro no puede leerlo).
  allow update: if signedIn()
                && changedKeys().hasOnly(['memberUids','memberCount','updatedAt'])
                && request.resource.data.memberUids.hasAll(resource.data.memberUids)
                && !resource.data.memberUids.hasAll([uid()])
                && request.resource.data.memberUids.hasAll([uid()])
                && request.resource.data.memberUids.size() == resource.data.memberUids.size() + 1
                && request.resource.data.memberCount == resource.data.memberCount + 1
                && getAfter(memberRef(gid, uid())).data.inviteCode == resource.data.inviteCode
                && groupData(gid).memberCount < 100;

  // Salir: solo a uno mismo, y el dueño no puede (un `ownerUid` y sin sucesión = un grupo sin
  // dueño no es un estado del modelo). `removeAll` obliga a que todos los demás sobrevivan al
  // batch, y `!existsAfter` impide bajar el contador dejándose la ficha de miembro dentro.
  allow update: if signedIn()
                && changedKeys().hasOnly(['memberUids','memberCount','adminUids','updatedAt'])
                && exists(memberRef(gid, uid()))
                && resource.data.ownerUid != uid()
                && resource.data.memberUids.hasAll([uid()])
                && !request.resource.data.memberUids.hasAll([uid()])
                && request.resource.data.memberUids.hasAll(resource.data.memberUids.removeAll([uid()]))
                && request.resource.data.memberUids.size() == resource.data.memberUids.size() - 1
                && request.resource.data.memberCount == resource.data.memberCount - 1
                && !existsAfter(memberRef(gid, uid()))
                // El puesto de admin: se va con quien se va, y como mucho entra un sustituto que
                // ya sea miembro (así un miembro normal, que no pierde nada, no puede repartir).
                && request.resource.data.memberUids.hasAll(request.resource.data.adminUids)
                && request.resource.data.adminUids.hasAll(resource.data.adminUids.removeAll([uid()]))
                && request.resource.data.adminUids.size() <= resource.data.adminUids.size();

  // Expulsión por un admin (el dueño cuenta como admin). La regla no puede nombrar a la
  // víctima, así que fija la forma: sale exactamente un uid, quien escribe y el dueño se
  // quedan y el contador baja uno. Su rol se va con su ficha de miembro, que el batch borra;
  // `adminUids` no existe ya, y con él desaparece el agujero de reescribir la lista entera.
  allow update: if isAdmin(gid)
                && changedKeys().hasOnly(['memberUids','memberCount','updatedAt'])
                && resource.data.memberUids.size() == request.resource.data.memberUids.size() + 1
                && resource.data.memberUids.removeAll(request.resource.data.memberUids).size() == 1
                && request.resource.data.memberUids.hasAll([uid()])
                && request.resource.data.memberUids.hasAll([resource.data.ownerUid])
                && request.resource.data.memberCount == resource.data.memberCount - 1;

  allow delete: if isOwner(gid);
}

// La pertenencia es la intersección de las dos mitades: la ficha y el uid en `memberUids`.
// Así un batch a medias (uid fuera y ficha dentro, o al revés) no concede nada, que es lo que
// hace segura una regla de expulsión que solo conoce la forma del batch.
function isMember(gid) {
  return signedIn() && exists(memberRef(gid, uid())) && uid() in groupData(gid).memberUids;
}

match /groups/{gid}/members/{memberUid} {
  allow read: if isMember(gid);
  // Dos altas legítimas: el fundador (el grupo aún no existe en este batch) y quien se une
  // citando el código vivo del grupo.
  allow create: if signedIn() && uid() == memberUid
                && request.resource.data.uid == memberUid
                && request.resource.data.role in ['owner','member']
                && (!exists(groupRef(gid))
                    || request.resource.data.inviteCode == groupData(gid).inviteCode);
  allow update: if isOwner(gid) && changedKeys().hasOnly(['role'])
                && request.resource.data.role in ['admin','member'];

  // El relevo: un admin que se está yendo (su ficha desaparece en este write set) puede nombrar
  // admin a otro miembro del grupo — ni a sí mismo, ni al creador, y nunca degradar a nadie.
  allow update: if signedIn() && exists(memberRef(gid, uid()))
                && get(memberRef(gid, uid())).data.role == 'admin'
                && !existsAfter(memberRef(gid, uid()))
                && memberUid != uid() && memberUid != groupData(gid).ownerUid
                && changedKeys().hasOnly(['role'])
                && request.resource.data.role == 'admin';
  // Cada persona mantiene al día su propio nombre y foto en los grupos a los que pertenece.
  // Nada más de la ficha de miembro es suyo: el rol lo cambia el dueño (o, al irse, el admin que
  // nombra a su relevo).
  allow update: if signedIn()
                && uid() == memberUid
                && changedKeys().hasOnly(['displayName','photoURL'])
                && request.resource.data.displayName is string
                && request.resource.data.displayName.size() > 0
                && request.resource.data.displayName.size() <= 60
                && request.resource.data.photoURL is string
                && request.resource.data.photoURL.size() <= 500;
  allow delete: if signedIn() && (uid() == memberUid || isOwner(gid));
}
```

> **Nota:** una transferencia de propiedad (`ownerUid`) no está implementada: el modelo tiene un
> único `ownerUid` sin sucesión, y de ahí que el dueño no pueda salir (T22) y tenga que borrar el
> grupo. Si algún día hace falta, esta es la sección que cambia.

> **Límite conocido:** `memberCount` se mueve en el mismo batch que la pertenencia
> (`increment(±1)`, sin lectura previa), así que dos altas simultáneas no se pisan — cada una
> suma uno — pero el contador es un agregado y el cliente no puede garantizarlo al 100 %; se
> comprueba contra 100 en la regla de alta.

## 5. Qué NO garantizan las reglas (y hay que asumir)

| Invariante | Dónde se cumple | Consecuencia si se salta |
|---|---|---|
| Presupuesto máximo por persona | Cliente (`runTransaction` + `rules-engine`) | Un miembro podría excederse; solo afecta a su grupo |
| Límite de regalos por persona | Cliente | Igual |
| `maxCollaboratorsPerGift` | Cliente | Igual |
| `buyerCount` / `paidCount` del `state` | Cliente (la regla solo acota `0 ≤ paidCount ≤ buyerCount`) | Un comprador puede falsear el contador: la insignia "2 de 3 pagados" miente a los demás. La fila de cada comprador sí es autoritativa |
| Agregados de presupuesto | Cliente (`calculateFinancialBalances`) | El ledger de eventos ayuda a auditar y reconstruir, pero los balances se calculan desde el estado autorizado; Firestore no suma la colección ni obliga a todo cliente antiguo a emitir evento |
| Unicidad del `alias` (`#1`, `#2`…) | Cliente | Dos altas simultáneas pueden repetir etiqueta; es cosmético y se corrige al recargar |
| Unicidad de `inviteCode` | Cliente + `invites/{code}` como doc ID (colisión = fallo de create) | Ninguna: el doc ID garantiza unicidad |
| Asignación válida del sorteo | **Reglas** (forma) + cliente (`validateAssignments`) | Un owner puede sortear mal (exclusiones, ciclo completo); lo local —que no te toques y que todos sean miembros— lo impide la regla |
| Ceguera del destinatario | **Reglas** (documento distinto y ruta fija) | Ninguna: garantizada |
| Integridad de las filas de `buyers[]` | Cliente (la regla fija el número de filas, que no entre ni salga nadie y que `buyerUids` sea el mismo; no el contenido de cada fila) | Un comprador puede reescribir el importe o el `paid` de **otro** comprador del mismo regalo. Se cierra con `buyers/{uid}` (§6.3), que es un cambio de forma |
| Anonimato en `hidden` | **Reglas** (ni un uid en el documento público; las etiquetas exigen `visual`) | Ninguna para el grupo; los co-compradores de un mismo regalo sí se conocen entre sí (`buyers/{uid}`), que es lo que hace posible repartir cuotas |
| **Que las partes sumen el total real** | Cliente (`rescaleShares`) al cerrar la compra | Rules v2 no sabe sumar una lista de mapas, así que al pasar a `bought` la regla comprueba *quiénes* son (mismo número de filas y el mismo `buyerUids`), que el precio sea un entero dentro del techo y que nada sea negativo — pero no que Σ partes == precio. Un cliente que mienta descuadra su propio reparto; el ticket y el precio quedan en el documento para que el grupo lo vea |
| **El número de deseos ocultos** | Cliente (`increment(±1)` en el mismo batch) y reglas que solo dejan moverse **de uno en uno** | Un miembro decidido puede inflar el contador de otro sin añadir ningún deseo (`hidden/{uid}` es cosmético, y así se declara). No revela nada de lo escondido y se puede volver a dejar en su sitio |

Cerrar las filas "cliente" exigiría Cloud Functions, es decir backend. Queda fuera del
alcance por restricción del proyecto y se documenta como decisión consciente.

## 6. Migraciones y compatibilidad

- `settings` gana campos con default en cliente (`applyDefaults(settings)`), nunca con
  migración masiva.
- Renombrar un campo = escribir el nuevo, leer ambos durante un release, borrar el viejo.
- `_schemaVersion` en `groups` para futuros cambios estructurales.

### 6.1 `assignments` → `assignments/{giverUid}` (B1)

**Decisión: migrar, no re-sortear.** Un re-sorteo cambia la asignación de todo el mundo y deja
sin sentido lo que cada uno ya vio en su tarjeta (`PRODUCT-SPEC F3.3`), y encima puede violar
exclusiones o el reparto si la lista de miembros cambió; una copia mecánica no rompe nada.

`scripts/migrate-assignments.mjs`, con la credencial de servicio que ya usa `verify-rules.mjs`
(el Admin SDK **ignora las reglas**, así que no hace falta una rama de compatibilidad en
`firestore.rules`):

1. `list groups` y, por cada uno con `assignments` no vacío, un batch con un documento por giver
   (`{recipientUids, drawnAt: group.assignmentsDrawnAt, seenAt: null}`) + un `update` que borra
   `assignments`. Idempotente: si el campo no está, el grupo se salta; se puede re-ejecutar.
2. Pre-flight: imprime cuántos grupos tienen reparto y cuántos ya migraron. Si sale 0, el script
   es un no-op y el campo muere solo.
3. Coste: N+1 escrituras por grupo legacy, **una vez**. No hay lecturas extra para la app.

**Orden obligatorio:** script → `firebase deploy --only firestore:rules` → deploy del sitio.
Al revés, el primer cliente con las reglas nuevas deja de poder sortear mientras el viejo sigue
publicando `assignments`; y si se despliega el sitio antes que las reglas, el dueño recibe
`permission-denied` al sortear. La ventana de un cliente viejo con reglas nuevas es de minutos y
solo afecta a "sortear", que es una acción del owner.

### 6.2 `adminUids` (M3)

No hay migración: `setMemberRole` ya escribía siempre las dos mitades, así que
`members/{uid}.role` está al día en todos los grupos existentes. El campo se deja de escribir y
de leer; el script de §6.1 lo borra de paso (`adminUids` vacío o no) porque es el mismo recorrido.

### 6.3 `private/state` sin uids y `buyers/{uid}` (B3) y sorpresas (B5)

Hoy no hay datos que conservar de compras ni de sorpresas: `audience:'buyers'` es inalcanzable
(`createWish` escribe siempre `'group'`) y `private/state.buyers` solo tiene lo que hayan dejado
las pruebas. **Decisión: no se migra.** Los grupos con deseos reservados pierden la reserva y el
deseo vuelve a `available` (lo que la propia app hace al liberar), y se anota aquí para que nadie
lo descubra en producción. Si en el momento del despliegue hubiera reservas reales, el guion es el
mismo que §6.1: un script que lea `state.buyers`, escriba `buyers/{uid}` y selle el `state` nuevo.

## 7. Coste por acción (decidido; contar lecturas, no opiniones)

Grupo de referencia: 6 miembros, 12 deseos, `visibilityMode: hidden`, `enableMoneyTracking`.

| Acción | Hoy | Con B1+B3 | Nota |
|---|---|---|---|
| Abrir el grupo (`GroupView`) | 1 grupo + 6 miembros + 12 caras + 12 estados = **31** | +1 (`assignments/{uid}`) +1 (`ledger/{uid}`) = **33** | Las 24 de deseos son el problema de m1, no de este cambio |
| Sortear (owner, 6 miembros) | **1** escritura | **7** (6 filas + 1 metadato) | 101 en un grupo de 100, bajo el tope de 500 |
| Panel del sorteo (owner) | 0 (venía en el grupo) | **6** lecturas, y solo al abrirlo | 1 consulta |
| Reservar | 1 lectura de `state` + **1** escritura | 2 lecturas (`state` + `ledger`) + **3** escrituras (`state`, `buyers/{uid}`, `ledger`) | El destinatario sigue a 0 |
| Unirse a un regalo | igual que reservar | igual que reservar | |
| Marcar pagado | 1 escritura (reescribe el array entero de todos) | **2** (mi fila + `paidCount`) | Ya no puede tocar la fila de otro |
| Cambiar mi importe | 1 escritura (array entero) | **1** (mi fila) | |
| Abrir la hoja como comprador | 1 lectura | 1 + *k* (`k` = compradores, ≤ 20) | |
| Abrir la hoja como no comprador | 1 lectura (con uids dentro) | 1 lectura, **0** de `buyers` (denegado) | |
| Liberar un regalo | 1 escritura | *k*+2 (borrar filas + `state` + `ledger`) | |
| Lista de propuestas de un destinatario | — (la promesa no existe) | **1** consulta (*n* documentos), perezosa y de una en una | |

**Qué rompe primero con 50 miembros:** no es este cambio, es el modelo de lectura de deseos. 50
personas × 5 deseos = 250 deseos → 250 caras + 250 `state` = **500 lecturas por apertura de
pestaña**; 100 aperturas al día agotan los 50 000 de Spark. m1 (suscripción perezosa por tarjeta
montada) es lo que lo arregla. El sorteo, en cambio, aguanta: 51 escrituras por sorteo son 392
sorteos diarios de cuota. Y el tope de 1 MiB por documento no se acerca: el grupo más grande
posible (~100 uids de 28 caracteres) son ~3 KB.

## 8. Configuración y un solo sorteo por ámbito (notas)

- `GroupSettings` es la fuente de la dinámica: `mode` es un preset; `topology`, `maxGifts/
  minGifts`, `participantUnit`, `enableAssociations`, `allowCollaborations/
  maxCollaboratorsPerGift` y `exclusions` determinan si hay sorteo, entre quién y en qué formato.
- Un solo sorteo por configuración: la acción vive en la superficie de configuración/draw del
  grupo; con unidades/asociaciones se escribe el reparto entre unidades, sin ellas entre
  miembros. No deben existir dos documentos/estados de sorteo para el mismo grupo.
- `drawVersion` por ámbito (grupo o unidad), no global; `drawSeen/{uid}` por ámbito; las
  filas de `assignments` llevan el ámbito que les corresponde. El re-sorteo de una unidad no
  debe invalidar la versión del grupo ni de otra unidad.
- La tarjeta "Tu sorteo" de Miembros es una lectura del resultado y un atajo a la acción; no
  escribe una segunda copia del reparto.
- Pendiente: decidir si la pestaña `associations` se integra en `draw` o el draw pasa a vivir en
  `associations`; y si el botón de Miembros se queda como atajo o se elimina.
