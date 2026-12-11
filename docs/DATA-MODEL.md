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

```
match /groups/{gid} {
  allow read: if isMember(gid);
  allow create: if signedIn()
                && request.resource.data.ownerUid == uid()
                && request.resource.data.name is string
                && request.resource.data.name.size() <= 80
                && request.resource.data.memberCount == 1;
  allow update: if isAdmin(gid) && isSettingsOnlyChange();
  // transferencia de propiedad: owner actual → nuevo
  allow update: if isOwner(gid)
                && request.resource.data.diff(resource.data).affectedKeys()
                     .hasOnly(['ownerUid','adminUids','updatedAt'])
                && request.resource.data.ownerUid
                   in get(memberDoc(gid)).data.get('uid','') ;  // ver nota
  allow delete: if isOwner(gid);
}

match /groups/{gid}/members/{memberUid} {
  allow read: if isMember(gid);
  allow create: if (signedIn() && uid() == memberUid
                   && groupData(gid).memberCount < 100)
                || isAdmin(gid);
  allow update: if (isOwner(gid) && request.resource.data.role in ['admin','member'])
                || (isAdmin(gid) && uid() != request.resource.data.uid
                    && resource.data.role == 'member');
  allow delete: if isMember(gid) && (uid() == userId || isOwner(gid));
}
```

> **Límite conocido:** `memberCount` se incrementa en el mismo batch que crea el
> miembro; si dos personas se unen a la vez, ambos batches pueden leer `n` y escribir
> `n+1`. Se corrige con `runTransaction` sobre `groups/{gid}` o aceptando un
> desbordamiento de 1–2 miembros. Decisión: transacción.

```
match /invites/{code} {
  allow get:    if signedIn();                 // resolver código antes de unirse
  allow list:   if false;                      // nada de enumerar invitaciones
  allow create: if isAdmin(request.resource.data.groupId)
                && request.resource.data.createdByUid == uid();
  allow update: if isAdmin(resource.resource.data.groupId);   // revocar/usar
  allow delete: if isAdmin(resource.data.groupId);
}
```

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
