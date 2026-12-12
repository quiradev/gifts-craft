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
  createdAt: Timestamp,
  lastSeenAt: Timestamp
}
```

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
  adminUids: string[],
  settings: {                       // ver RULES-ENGINE.md §2
    mode: 'secret_santa' | 'all_to_all' | 'custom',
    maxGifts: number | null,
    minGifts: number | null,
    maxBudgetCents: number | null,
    minBudgetCents: number | null,
    budgetScope: 'gift' | 'person',
    enableMoneyTracking: boolean,
    allowCollaborations: boolean,
    maxCollaboratorsPerGift: number | null,
    visibilityMode: 'visual' | 'hidden',
    wishlistMode: 'strict_list' | 'flexible' | 'free_ideas'
  },
  exclusions: [{ uidA: string, uidB: string, proposedBy: string, approved: boolean }],
  assignments: { [giverUid]: string[] },   // vacío en all_to_all
  assignmentsDrawnAt: Timestamp | null,
  assignmentsRevealedAt: Timestamp | null, // null = nadie ha mirado aún → se puede resortear
  currency: 'EUR',
  createdAt: Timestamp,
  updatedAt: Timestamp,
  memberCount: number               // denormalizado para validar límites en reglas
}
```

### `groups/{groupId}/members/{uid}`

```js
{ uid, displayName, photoURL, role: 'owner'|'admin'|'member', joinedAt: Timestamp }
```

Denormalización deliberada: el nombre y la foto se copian para poder pintar la lista de
miembros sin leer `users/{uid}` de cada uno (N lecturas → 1).

### `groups/{groupId}/wishes/{wishId}` — cara pública

> **Corrección (2026-12-11), importante:** la versión original de este documento proponía un
> campo `audience` para separar los deseos visibles al destinatario de las sorpresas. **No
> funciona**: Firestore rechaza la consulta *completa* de una colección si algún documento
> candidato falla la regla, así que una colección con documentos de legibilidad mixta rompe el
> listado para todo el mundo. La colección `wishes` lleva por tanto **una única regla uniforme**
> (`isMember`) y las sorpresas necesitan **su propio camino por destinatario**
> (`groups/{gid}/recipientWishes/{recipientUid}/items/{wishId}`, con la regla
> `allow read: if isMember(gid) && uid() != recipientUid`, que sí es uniforme y demostrable
> desde la ruta). Pendiente de implementar: T12.

Solo campos que el **destinatario puede leer**.

```js
{
  recipientUid: string,
  createdByUid: string,
  audience: 'group' | 'buyers',    // 'buyers' = regalo sorpresa: el destinatario no lo lee
  title: string,
  description: string | null,
  category: string | null,
  url: string | null,
  imageUrl: string | null,
  storeName: string | null,
  createdAt: Timestamp,
  updatedAt: Timestamp
}
```

Prohibido aquí: `status`, `buyers`, `priceCents`, `isSurprise`, contadores, cualquier
referencia a hilos. Si aparece uno de esos campos en este documento, es un fallo de
diseño que rompe la regla de oro.

> `priceCents` va en el documento secreto. Aunque el precio de su propia lista no es
> información crítica, sí lo es cuando un tercero lo añade como sorpresa, y mantener
> una sola regla es más seguro que dos excepciones.

### `groups/{groupId}/wishes/{wishId}/private/state` — cara secreta

```js
{
  recipientUid: string,            // duplicado para que las reglas puedan filtrar sin get()
  status: 'available' | 'reserved' | 'bought',
  isSurprise: boolean,
  priceCents: number | null,
  reservedByUid: string | null,
  buyers: [{ uid, alias, amountCents: number | null, paid: boolean }],
  openForMoreCollaborators: boolean,
  maxCollaborators: number | null,
  boughtAt: Timestamp | null,
  boughtByUid: string | null,
  reservedAt: Timestamp | null,
  updatedAt: Timestamp
}
```

Ruta `private` como **documento único**: `wishes/{wishId}/private/state`. Reglas:
`allow read, write: if isMember(gid) && request.auth.uid != recipientUid`.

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
             .hasOnly(['settings', 'exclusions', 'updatedAt', 'assignments',
                       'assignmentsDrawnAt', 'assignmentsRevealedAt']);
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
  allow update: if uid() == userId
                && request.resource.data.diff(resource.data).affectedKeys()
                     .hasOnly(['displayName','photoURL','groupIds','lastSeenAt']);
  allow delete: if false;
}
```

`isCoMember(target)` no se puede expresar sin leer ambos grupos (coste alto). Alternativa
adoptada: `users` legible solo por su dueño; los datos de otros miembros se leen de
`members/{uid}` (que ya está denormalizado). Simplifica y abarata.

### 4.3 Deseos — el núcleo de la ceguera

```
match /groups/{gid}/wishes/{wishId} {
  // Cara pública
  allow read: if isMember(gid)
              && (resource.data.audience == 'group'
                  || uid() != resource.data.recipientUid);

  allow create: if isMember(gid)
                && request.resource.data.recipientUid is string
                && isMemberUid(gid, request.resource.data.recipientUid)
                // sorpresa: solo si el creador no es el destinatario y el modo lo permite
                && (request.resource.data.createdByUid == uid())
                && (request.resource.data.recipientUid == uid()
                    || (groupData(gid).settings.wishlistMode in ['flexible','free_ideas']
                        && request.resource.data.audience == 'buyers'))
                && request.resource.data.title is string
                && request.resource.data.title.size() > 0
                && request.resource.data.title.size() <= 200;

  allow update: if isMember(gid)
                && uid() != resource.data.recipientUid
                && request.resource.data.diff(resource.data).affectedKeys()
                     .hasOnly(['title','description','category','url','imageUrl','storeName','updatedAt'])
                && resource.data.audience == 'group';

  allow delete: if isMember(gid)
                && (uid() == resource.data.recipientUid || isAdmin(gid));

  match /private/{docId} {
    // Cara secreta: NUNCA para el destinatario
    allow read: if isMember(gid) && uid() != resource.data.recipientUid;
    allow write: if false;   // solo vía transacciones de clientes con permisos de buyers
    // (detalle abajo: se permite update con validación de estado)
  }
}
```

`allow write: if false` en `private` no sirve porque el cliente crea la reserva desde el
navegador. Regla real:

```
match /private/{docId} {
  allow read: if isMember(gid) && uid() != resource.data.recipientUid;

  allow create: if isMember(gid)
                && docId == 'state'
                && request.resource.data.recipientUid != uid()
                && request.resource.data.status == 'available'
                && request.resource.data.buyers == [];

  allow update: if isMember(gid)
                && uid() != resource.data.recipientUid
                && (
                     // reservar: solo si estaba disponible
                     (resource.data.status == 'available'
                      && request.resource.data.status == 'reserved'
                      && request.resource.data.buyers[0].uid == uid())
                     // o mantener/cerrar una reserva propia o ajena ya abierta
                     || (resource.data.status == 'reserved'
                         && request.resource.data.status in ['reserved','bought','available'])
                   )
                // no puedes quitarte a ti mismo un regalo que otro reservó
                && !(
                     resource.data.status == 'reserved'
                     && request.resource.data.buyers.size()
                        < resource.data.buyers.size()
                     && !request.resource.data.buyers.hasAny([{ uid: uid() }])
                   );
}
```

> Las reglas no pueden validar "presupuesto" ni "límite de regalos" porque requieren
> agregados. Esas invariantes se comprueban en `runTransaction` (cliente) y se
> documentan como **no garantizadas por el servidor**. Mitigación aceptada: el daño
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

Del `firestore.rules` real (las tres rutas que gobiernan la pertenencia). El listado de campos
de cada `allow update` es la parte que importa: Firestore autoriza por documento, así que el
`hasOnly` es lo que impide que un miembro cambie de paso cualquier otra cosa.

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

  // Ajustes, exclusiones, sorteo, roles y nombre: owner y admins.
  allow update: if isAdmin(gid)
                && changedKeys().hasOnly(['settings','exclusions','assignments','adminUids',
                                          'name','inviteCode','updatedAt']);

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
  // quedan, el contador baja uno y `adminUids` solo puede perder nombres.
  allow update: if isAdmin(gid)
                && changedKeys().hasOnly(['memberUids','memberCount','adminUids','updatedAt'])
                && resource.data.memberUids.size() == request.resource.data.memberUids.size() + 1
                && resource.data.memberUids.removeAll(request.resource.data.memberUids).size() == 1
                && request.resource.data.memberUids.hasAll([uid()])
                && request.resource.data.memberUids.hasAll([resource.data.ownerUid])
                && request.resource.data.adminUids.size() <= resource.data.adminUids.size()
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
| Unicidad de `inviteCode` | Cliente + `invites/{code}` como doc ID (colisión = fallo de create) | Ninguna: el doc ID garantiza unicidad |
| Asignación válida del sorteo | Cliente (`draw-algorithm` + `validateAssignments`) | Un admin podría escribir un sorteo inválido; se detecta al leer |
| Ceguera del destinatario | **Reglas** (documento distinto) | Ninguna: garantizada |

Cerrar las filas "cliente" exigiría Cloud Functions, es decir backend. Queda fuera del
alcance por restricción del proyecto y se documenta como decisión consciente.

## 6. Migraciones y compatibilidad

- `settings` gana campos con default en cliente (`applyDefaults(settings)`), nunca con
  migración masiva.
- Renombrar un campo = escribir el nuevo, leer ambos durante un release, borrar el viejo.
- `_schemaVersion` en `groups` para futuros cambios estructurales.
