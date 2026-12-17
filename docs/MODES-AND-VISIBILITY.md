# GiftsCraft — Reparto, colaboración y visibilidad

Versión 0.3 · 2026-12-12 · **Decisiones cerradas en §11** (B1, B3, B5, M3); nada de esto está
implementado todavía. El resto de §6 sigue siendo propuesta.
Sustituye a `PRODUCT-SPEC.md §4` en todo lo que toca a modos de juego.

## 0. Las tres frases que resumen el problema

1. **`mode` no es un modo: es una etiqueta de preset.** Hoy solo decide dos cosas en
   `normalizeSettings` (`maxGifts = 1` y la validación de tamaño). Ninguna pantalla cambia
   de comportamiento según el modo, así que *Amigo invisible* y *Regalo de Reyes* se usan
   igual (ver §4).
2. **"Regalo conjunto" no es lo mismo que "todos a todos".** Lo primero es una propiedad
   del **regalo** (varios compradores, un destinatario). Lo segundo es una propiedad del
   **reparto** (quién regala a quién). Se pueden combinar de cuatro maneras y el producto
   hoy solo ofrece dos de las cuatro.
3. **"Sorteo" hoy no oculta nada: solo reparte.** Todo miembro sigue viendo la lista de
   todo el mundo, con estados y compradores. La ceguera que pide el producto no existe
   fuera de la lista propia.

## 1. Los ejes, separados

| Eje | Pregunta | Campos de hoy | Lo que falta |
|---|---|---|---|
| **Reparto** | ¿Quién regala a quién? | `assignments`, `mode = secret_santa` | `topology: 'cycle' \| 'free'` (futuro: `'matrix'`) |
| **Compra** | ¿Cuántos compradores tiene un regalo? | `allowCollaborations`, `maxCollaboratorsPerGift` | `purchase: 'single' \| 'shared'` (el tope es un detalle de `shared`) |
| **Alcance** | ¿Qué listas y qué estados puedo ver? | **no existe** | `scope: 'cycle' \| 'all'` |
| **Identidad** | ¿Se sabe quién compró? | `visibilityMode` | `buyersVisibility: 'named' \| 'anonymous'` (renombrar: hoy no es lo que promete) |

`mode` pasa a ser **azúcar**: un preset rellena estos cuatro ejes y la pantalla de ajustes
los muestra agrupados. Un grupo puede ser `cycle + shared + anonymous` (pareja que compra
junta en un amigo invisible) o `free + single + named` (Reyes donde cada uno compra lo suyo),
combinaciones que hoy no se pueden expresar sin pelear con los presets.

## 2. Qué cambia un regalo conjunto (compra compartida)

| Aspecto | Individual | Conjunto |
|---|---|---|
| Documento | `state.buyers` con un comprador | `state.buyers` con varios |
| Dinero | un importe | cuotas por comprador (`splitEvenly` / personalizado) |
| "Pagado" | un booleano | un estado **por comprador** |
| Cerrar como comprado | el comprador | cualquiera de los compradores (cierra para todos) |
| Presupuesto | por regalo | por persona, repartido entre los regalos en los que participa |
| Chat | ninguno o de 2 | sala del equipo que regala a esa persona |
| Ceguera del destinatario | igual | **igual** (no cambia nada) |

Lo que **no** cambia: el destinatario sigue sin ver estado, compradores, importes ni chat.
La compra compartida es ortogonal al reparto, y por eso no debe ser un `mode`.

### 2.1 El presupuesto, con números

Con `budgetScope: 'person'` y techo de 30 € por persona:

- Reyes conjunto, 6 miembros: cada uno participa en 5 regalos → **6 € por regalo**.
  El acumulado (`committedCentsFor`) ya suma los compromisos, así que la regla existe;
  lo que no existe es que la interfaz **diga** el reparto. Debe mostrar
  "te quedan 18 € de 30 € · 2 € por regalo pendiente".
- Reyes individual, 6 miembros: 30 € por regalo, 5 regalos → 150 € por persona. El techo
  por persona no protege de nada si no se explica; el resumen de ajustes tiene que decir
  el total que implica la combinación elegida.

## 3. Por qué "Compradores por regalo" no expresa "todos a todos"

`maxCollaboratorsPerGift` es un **tope**, no una composición. `null` significa "sin tope:
cualquiera puede apuntarse, en cualquier número", no "todos los miembros están dentro".
Y el número de compradores por regalo es solo **un** grado de la matriz N:M; el otro es
`maxGifts` (regalos por persona). La pantalla los presenta como dos campos sueltos, y de
ahí la confusión: son el grado de entrada y el grado de salida de la misma matriz.

| Economía | Compradores/regalo | Regalos/persona | Aportaciones (regalos × compradores) |
|---|---|---|---|
| Sorteo individual | 1 | 1 | 6 |
| Sorteo en pareja | 2 | 1 | 12 |
| Reyes individual | 1 | n−1 | 6 |
| **Reyes conjunto** | **n-1** | **n-1** | **30** |
| Reyes "quien se apunte" | 1…n-1 | 0…n-1 | 6…30 |

Con los valores de hoy, `all_to_all` deja `maxGifts = null` y `maxCollaboratorsPerGift = null`:
**libertad total, no "todos a todos"**. En un grupo de 6 es perfectamente posible que dos
personas compren a todos y las otras cuatro no compren nada. Si "Reyes conjunto" significa
que todos participan en el regalo de todos, el modelo necesita:

- `topology: 'free'` + `purchase: 'shared'`, **sin mínimo de participación**: la norma es
  que todos regalen a todos, pero nadie está obligado a entrar en cada regalo y lo que se
  compre fuera de la app no se marca (decisión del 2026-12-12), y
- que el tope por regalo se derive del tamaño del grupo (`n-1`) en vez de pedírselo al usuario,
- un aviso en ajustes del tipo: "6 personas → cada uno aporta a 5 regalos; 30 €/persona son
  6 € por regalo".

El tope por regalo solo tiene sentido como límite cuando la compra es **libre** (Reyes
"quien se apunte") o cuando el grupo quiere evitar que un regalo lo compre medio grupo.

## 4. Lo que hace hoy el código (verificado, no supuesto)

| # | Hecho | Dónde | Consecuencia |
|---|---|---|---|
| H1 | El modo solo se usa para `maxGifts = 1` y para validar el tamaño mínimo | `src/lib/settings.ts:82`, `:113` | Elegir *Amigo invisible* o *Reyes* no cambia **ninguna** pantalla |
| H2 | La pestaña de deseos pinta la lista de **todos** los miembros a cualquiera | `src/views/group/WishesTab.tsx:76` | En sorteo ves todas las listas, con estados |
| H3 | El documento del grupo lleva `assignments` y lo puede leer **cualquier miembro** | `firestore.rules:118`, `src/data/groups.ts:28` | La tabla completa del sorteo está en el payload de todos; `PRODUCT-SPEC` F3.5 dice lo contrario |
| H4 | `private/state` expone `buyers[].uid`, `reservedByUid` y `boughtByUid` a todo miembro no destinatario; `visibleBuyers` devuelve el uid incluso en modo oculto | `firestore.rules:232`, `src/lib/wishes.ts:158` | El modo oculto es una etiqueta: con la lista de miembros se recupera el nombre |
| H5 | El chat por destinatario está especificado como legible por **todos menos el destinatario** y no está construido | `docs/DATA-MODEL.md:165`, T13 | No es "el equipo que regala a X": es el grupo entero hablando |
| H6 | `wishes` tiene regla uniforme `isMember` a propósito | `firestore.rules:210` | Restringir por modo **no puede** hacerse con un campo `audience`; requiere otra ruta |

H3 y H4 son los que más pesan: son exactamente la promesa que el producto vende ("nadie
sabe a quién regalas tú", "no se sabe quién compró") y hoy no la sostiene el servidor.
H1 y H2 son la razón de que la pestaña de reglas parezca decorativa: nada de lo que se
configura allí cambia lo que se ve.

## 5. La pantalla

### 5.1 Ajustes fuera de las pestañas

`#/g/:id/settings` ya existe como ruta (`src/app/router.ts:13`). Pasa a ser **pantalla
propia**, no pestaña:

- icono de engranaje arriba a la izquierda, junto al título, con `aria-label="Ajustes del grupo"`;
- en móvil, cabecera: `⚙  Nombre del grupo` … invitación;
- dentro, un `←` que vuelve a la portada del grupo;
- la barra de pestañas desaparece: lo que queda no son pestañas, es **la portada que
  corresponde al modo**.

### 5.2 La portada según el reparto

| | Sorteo 1:1 (`cycle`) | Reyes (`free`) |
|---|---|---|
| Bloque principal | tarjeta "Te toca regalar a **Marta**" + su lista | índice de miembros → cada uno abre su lista |
| Mi lista | sí, siempre editable | sí |
| Listas ajenas | **solo** la del asignado | todas |
| Estado de mi lista | nunca (ni "reservado" ni "comprado") | nunca |
| Propuestas sorpresa | no aplican (la lista del asignado ya es la sorpresa) | sí: las ven **todos los miembros menos quien la recibe** |
| Chat | solo si hay más de un comprador (pareja) | sala por destinatario |
| Sorteo | sí, y solo aquí | oculto |
| Miembros y ajustes | dentro de ajustes | dentro de ajustes |

Esto responde a tu frase "en modo sorteo no debería poder ver nada más que la lista de
quien te tocó": en `cycle`, la portada **no tiene** un listado general, así que no hay
nada que ocultar en la interfaz; y con §6 tampoco llega en los datos.

### 5.3 La pantalla de ajustes, por ejes

1. **Reparto** — Amigo invisible (ciclo 1:1) / Reyes (libre) / Personalizado. Debajo, en una
   frase: "cada persona regala a una; lo decide el sorteo".
2. **Compra** — individual / conjunta. Si es conjunta: tope de compradores por regalo
   ("sin tope" por defecto) y quién puede unirse (cualquiera / solo invitados).
3. **Visibilidad** — qué listas se ven (derivado del reparto, no editable), quién compró
   (con nombre / anónimo), ocultar o marcar los regalos ya comprados.
4. **Dinero** — activar, techo y ámbito, con el resumen calculado de §2.1.
5. **Avanzado** — modo lista estricta/flexible, exclusiones, borrar grupo.

Los campos que el modo hace irrelevantes **no se muestran**; hoy se muestran todos siempre,
que es la razón de que no se entienda qué cambia cada preset. Y un resumen en vivo al pie:
"Con esto, cada miembro verá su lista y la de la persona que le toque. Nadie verá quién compró."

### 5.4 Las reglas, a la vista

- Un icono **ⓘ junto al título** del grupo, visible para todos (no solo admins), abre el
  resumen en lenguaje claro: reparto, qué listas se ven, ceguera, presupuesto, compra
  compartida, topes, anonimato.
- Al entrar, el diálogo se abre solo **una vez por versión de reglas**. La marca es local y
  se guarda al cerrarlo; si el admin cambia una regla, la firma cambia y vuelve a aparecer
  para todos. Si en ese momento está corriendo la animación del sorteo, el diálogo espera:
  dos capas a la vez es cómo se descarta la importante.
- El mismo resumen se renderiza dentro de los ajustes mientras el admin edita, para ver el
  efecto de cada cambio antes de guardarlo.

## 6. Modelo de datos para que la ceguera sea real

Un solo cambio estructural resuelve tres cosas a la vez (sorteo, sorpresas y equipos):
**las listas y las asignaciones salen del documento que todos leen.**

### 6.1 `groups/{gid}/teams/{recipientUid}` — quién regala a quién

```js
{ recipientUid, giverUids: string[], drawnAt: Timestamp | null }
```

- En `cycle` la escribe **el sorteo** (owner). En `free` no existe: el equipo es
  "todos menos el destinatario", calculable sin documento.
- Regla: `read if uid() in giverUids || isOwner(gid)`; `write if isOwner(gid)`.
  El destinatario **no** la lee: saber quiénes son sus compradores es la sorpresa.
- Es la pieza que hoy falta para el chat secreto y para las propuestas.
- Si se permite compartir el regalo en sorteo (§10.1), el asignado tiene que poder meter a un
  comprador sin poder meter a cualquiera: el equipo lleva un `joinCode` y la regla acepta
  `arrayUnion([uid()])` solo si la escritura trae ese código. Sin código, cualquier miembro
  podría añadirse a cualquier equipo y leer la lista sin haber sido asignado; con él, el
  asignado comparte el código por el chat de la app o en persona, como la invitación del grupo.

### 6.2 Las listas, por destinatario — **decidido para las sorpresas** (B5)

```
groups/{gid}/wishes/{wishId}                                // lista propia (sin cambios en v1)
groups/{gid}/recipientWishes/{rid}/surprises/{wishId}       // propuesta de un tercero
```

- **v1 mueve solo la sorpresa.** `items` sigue dentro de `wishes` hasta T25: mover la lista
  entera es lo que hace falta para `scope: cycle`, y no hace falta para cerrar B5. La ruta de
  `surprises` ya tiene su forma definitiva, así que T25 no la vuelve a tocar.
- La sorpresa es **un** documento (cara y estado juntos): el único ciego es el destinatario, que
  no lee nada de la ruta; el lado de la compra lo ve todo el equipo. Separarlo en
  `private/state` duplicaría lecturas (2n en vez de n) y escrituras sin comprar privacidad.
- **Decisión del dueño (2026-12-12), explícita:** la sorpresa la ve **todo el grupo menos quien
  la recibe**, no solo quien le regala. Y lo que no le llega nunca es ni el deseo ni **cuánto se
  ha gastado el resto**: para el destinatario no hay sorpresa en la lista, ni precio, ni
  importes, ni quién la compró. Aunque él haya escrito su lista, los demás pueden regalarle algo
  que no está en ella, y solo ellos ven el presupuesto.
- Consecuencia en `cycle`: la sorpresa visible a todos **no delata el sorteo** (cualquiera puede
  haberla puesto), que es justo por lo que no se limita al equipo de quien regala.
- Regla uniforme y demostrable: `isMember(gid) && uid() != rid`, con `rid` constante en la ruta.
  El destinatario no puede ni listar, que es exactamente lo que `PRODUCT-SPEC.md:126-127` promete
  y hoy incumple `createWish` (`src/data/wishes.ts:126` escribe `audience:'group'` y la regla lo
  exige, así que `audience:'buyers'` es inalcanzable).
- Quién escribe: cualquier miembro ≠ destinatario, y solo si `wishlistMode != 'strict_list'`.
  En `cycle` la UI no lo ofrece (la lista del asignado ya es la sorpresa), pero la regla no
  distingue modo: no hay `teams` todavía, y "el equipo" en `free` es todos menos el destinatario.
- Coste: **1 consulta por destinatario abierto** (n documentos), perezosa y de una en una —
  nunca se suscriben las 99 listas de un grupo de 100. El destinatario paga 0.
- Esto es T12 en su versión mínima; no absorbe la reorganización completa de T25.

### 6.3 Las asignaciones, fuera del grupo — **decidido** (B1)

```
groups/{gid}/assignments/{giverUid}   // { recipientUids: string[], drawnAt, seenAt }
```

- `get if uid() == giverUid || isOwner(gid)`; `list if isOwner(gid)`; `write if isOwner(gid)`;
  el propio giver solo puede escribir `seenAt`, una vez. **El destinatario no lee la fila de quien
  le regala**: eso *es* la sorpresa, y hoy llega a todo el grupo en el documento del grupo (H3).
- El grupo conserva `assignmentsDrawnAt` y pierde `assignments` **y** `assignmentsRevealedAt`:
  nadie leía el segundo, y quien ha visto su tarjeta pasa a `seenAt` (es el número que el owner
  necesita antes de un re-sorteo que cambia la asignación de todos).
- El array `recipientUids` admite N:M sin migrar, y las invariantes locales del sorteo caben en
  la regla sin un solo `get` extra: `memberUids.hasAll(recipientUids)` y
  `!recipientUids.hasAny([giverUid])` — todos son miembros y nadie se regala a sí mismo.
- Coste: **+1 lectura por miembro al abrir el grupo** (su fila); el panel del owner pasa a una
  consulta de N lecturas, y solo cuando lo abre; el sorteo pasa de **1 escritura a N+1** (101 en
  un grupo de 100, bajo el tope de 500 por batch). El destinatario gana: hoy recibe el mapa
  completo en su propio cliente.
- Migración: `scripts/migrate-assignments.mjs`, **no** re-sorteo (`DATA-MODEL.md §6.1`).

### 6.4 Quién compró, sin filtrar uids — **decidido** (B3)

```
state:                    { status, priceCents, buyerCount, paidCount, openForMoreCollaborators,
                            maxCollaborators, reservedByLabel|null, boughtAt, boughtByLabel|null }
wishes/{id}/buyers/{uid}: { alias, role, amountCents, paid }      // read: co-comprador o admin
ledger/{uid}:             { wishIds, activeGifts, committedCents } // read: solo su dueño
```

- **Ni un uid en el documento que lee el grupo.** Un tercero ve cuántos compradores hay y cuántos
  han pagado; el precio sigue siendo público (lo paga el grupo, no una persona). Con la colección
  `members` a mano, un `buyers[].uid` era el mapa `uid → displayName` a una línea: por eso
  "oculto" era una etiqueta (H4).
- El importe y el `paid` de cada persona viven en `buyers/{uid}`, y **cada uno solo escribe su
  fila**. Eso cierra por forma el agujero de B4 (cualquier miembro reescribía importes y `paid`
  ajenos) y de paso un co-comprador sigue viendo lo que necesita para repartir.
- Frontera honesta: en `hidden`, un co-comprador **sí** conoce a sus co-compradores — sin eso no
  hay reparto de cuotas ni "he pagado". El anonimato es frente al resto del grupo y frente al
  destinatario, no dentro del equipo que compra junto.
- `reservedByUid` y `boughtByUid` desaparecen (no tenían consumidor). `role: 'reserver'` en la
  fila del comprador es lo que la regla usa para dejar liberar solo a quien reservó.
- `boughtByLabel` se escribe **una vez**, al confirmar, y solo si `visibilityMode == 'visual'`;
  en `hidden` la regla exige `null`. Cambiar a `hidden` **borra** las etiquetas ya escritas
  (batch del admin): el pasado no debe seguir contando quién compró.
- `ledger/{uid}` existe porque, al quitar los uids del `state`, el cliente ya no puede sumar "mis
  compromisos" sin abrir la hoja de cada regalo. Documento propio, 1 lectura, +1 escritura por
  acción de dinero, agregado del cliente (`DATA-MODEL.md §5`).
- Coste: abrir la hoja como comprador, 1 + *k* lecturas (*k* ≤ 20); como no comprador, 1 y
  **cero** de `buyers` (denegado). Marcar pagado pasa de 1 escritura que reescribía el array de
  todos a 2 (mi fila + `paidCount`).

### 6.5 Chat por equipo

```
groups/{gid}/teams/{rid}/messages/{msgId}   // read/write if isGifter(rid)
```

- En `cycle` con dos compradores, es el canal de la pareja. En `free`, coincide con el
  "chat por destinatario" de hoy. Con un solo comprador **no se muestra**: no hay con quién
  hablar, y una sala vacía no es una funcionalidad.
- El hilo por regalo (`threads/main`) se queda para negociar precio/tienda de un regalo
  concreto; el chat de equipo es para "¿qué le compramos a Marta?".

### 6.6 Los roles: `adminUids` no existe — **decidido** (M3)

- La autoridad **ya** era `members/{uid}.role` (`isAdmin`, `firestore.rules:56-59`). `adminUids`
  solo pintaba insignias, y la rama de expulsión comparaba **tamaños**: un admin podía sustituir
  la lista entera por otra igual de corta, quitar a otro admin o meter a quien quisiera.
- Se borra del documento del grupo, del `create` y de todos los `hasOnly`. `setMemberRole` pasa a
  **1 escritura** (la ficha) en vez de 2; `MembersTab` pinta la insignia desde `member.role`, que
  ya trae en la fila (0 lecturas nuevas), y `GroupView` deriva el rol del viewer de la lista de
  miembros que ya suscribe.
- No hay migración: las dos mitades se escribían siempre juntas (`src/data/groupAdmin.ts:99-122`),
  así que `members.role` está al día. El script de §6.1 limpia el campo de paso.
- Lo que se cierra: M3 entero. Lo que se pierde: nada — la insignia ya no puede mentir.

## 7. Los tres modos, en una tabla

| | Amigo invisible 1:1 | Reyes individual | Reyes conjunto |
|---|---|---|---|
| Sorteo | sí | no | no |
| Veo listas de | mi asignado | todos | todos |
| Veo estado de mi lista | nunca | nunca | nunca |
| Quién compró | anónimo (por defecto) | con nombre | con nombre |
| Propuestas de terceros | no | sí: todos menos quien la recibe | sí: todos menos quien la recibe |
| Chat | solo si hay 2 compradores | por destinatario | por destinatario |
| Presupuesto | por regalo | por persona (n−1 regalos) | por persona, repartido |
| Participación mínima | 1 regalo | 0 | 1 por persona |

Estos modos describen **el reparto** (quién da a quién y con qué reglas). El día de abrir los
regalos es un cuarto eje, ortogonal a los tres: **`docs/GIFT-REVEAL-MODE.md`** (T65–T68), donde el
grupo se congela y todos los móviles miran la misma pantalla. Solo el amigo invisible, que esconde
al regalante, admite la variante de adivinar quién regaló.

## 8. Lo que falta para que la lista sea útil

- **Guardar un deseo para luego.** Hoy "añadir" es crear en la lista de alguien. Guardar
  algo de otra lista para uno mismo (o marcarlo como "me lo pienso") es un doc privado:
  `users/{uid}/saved/{wishId}` con `{ groupId, createdAt }`, legible solo por su dueño.
  No toca reglas de grupo y no rompe ninguna ceguera.
- **Marcar como comprado lo que compró otro.** Ya existe por regalo (`confirmBought`),
  pero el botón solo aparece al comprador. En Reyes hace falta verlo en la lista del
  destinatario, con el nombre o sin él, y con la opción de **ocultarlo** cuando está
  comprado (`hideBoughtItems`) o dejarlo marcado.

## 9. N a M — anotado, no construido

Una persona puede regalar a dos o tres, y un regalo puede tener varios compradores que no
son el mismo conjunto para todos los destinatarios. La forma de los datos ya lo soporta:
`teams/{rid}.giverUids` (varios) y `assignments/{giver}.recipientUids` (varios). Lo que no
existe es el motor de sorteo ni la interfaz para una matriz. Se construyen ahora **solo**
los dos casos que el producto usa: ciclo 1:1 y libre. `topology: 'matrix'` queda declarado
para que el día que se aborde no haya que migrar nada.

## 10. Decisiones que hay que tomar antes de implementar

1. **¿Se puede compartir regalo en un sorteo?** Recomiendo **sí**: una pareja que compra
   junta es el caso real más común y la compra es ortogonal al reparto. Si se dice que no,
   `purchase` desaparece en `cycle` y hay que bloquear la reserva con dos personas. Decir que
   sí cuesta el `joinCode` de §6.1: el asignado invita a su co-comprador, no se apunta solo.
2. **¿Reyes conjunto exige participar en todos los regalos?** **Decidido: no.** La norma es
   que todos regalen a todos y la app debe ponerlo fácil (topes en `null`, nadie pide
   permiso para apuntarse), pero alguien puede quedarse fuera del regalo de una persona y lo
   que se compre fuera de la app se queda sin marcar. Nada de mínimos obligatorios.
3. **¿El anonimato es del grupo o del regalo?** Recomiendo del grupo (un ajuste), con
   `named` por defecto en Reyes y `anonymous` en sorteo.
4. **¿Los regalos comprados se ocultan o se marcan?** Recomiendo **marcar** por defecto y
   ofrecer ocultar: ocultar sin marcar hace que la lista parezca incompleta.

## 11. Decisiones cerradas (2026-12-12) — B1, B3, B5, M3

Salen de `docs/reviews/2026-12-12-security.md` (veredicto NO APTO). La forma exacta de cada
documento, sus reglas y el coste por acción están en `docs/DATA-MODEL.md §2, §4.3, §6 y §7`.
Nada de esto está implementado: esta sección es el contrato de implementación.

### 11.1 B1 · El reparto sale del documento del grupo

**Decisión:** `groups/{gid}/assignments/{giverUid}` = `{ recipientUids, drawnAt, seenAt }`; el
grupo se queda con `assignmentsDrawnAt` y pierde `assignments` y `assignmentsRevealedAt`.
`get` para el giver o un admin, `list` y `write` solo para el owner, `seenAt` una vez por el giver.

**Por qué**
- El documento del grupo lo lee **cualquier** miembro, así que hoy el destinatario recibe el mapa
  completo (`PRODUCT-SPEC F3.5` dice lo contrario: "la asignación nunca viaja a otro cliente").
  Firestore no oculta campos; la única salida es otro documento.
- Una fila por **giver** y no por destinatario: el cliente lee un único documento y la ruta fija
  el uid de la regla, sin consultas que puedan devolver otra fila.
- `recipientUids` es un array: N:M no necesita migración el día que se aborde (§9).
- Las invariantes locales del sorteo caben en la regla sin lecturas extra:
  `memberUids.hasAll(recipientUids)` y `!recipientUids.hasAny([giverUid])`.

**Coste:** +1 lectura por miembro al abrir el grupo; el panel del owner, N lecturas y solo cuando
lo abre; el sorteo, N+1 escrituras (101 en un grupo de 100, tope 500). **Migración, no
re-sorteo** (`DATA-MODEL.md §6.1`): script con la credencial de servicio, idempotente, antes de
desplegar las reglas.

**Alternativa descartada:** dejarlo en el grupo y ocultarlo en la interfaz — es exactamente el
fallo que la revisión demuestra con una línea de consola. También descartado `teams/{rid}` como
única fuente: obligaría a una consulta `array-contains` para leer la asignación propia y a
duplicar la autoridad el día que llegue el chat (T27).

### 11.2 B3 · El documento que lee el grupo no lleva ni un uid

**Decisión:** `private/state` pierde `recipientUid`, `buyers`, `reservedByUid`, `boughtByUid` e
`isSurprise`; conserva `status`, `priceCents`, `buyerCount`, `paidCount`,
`openForMoreCollaborators`, `maxCollaborators`, `reservedByLabel|null`, `boughtAt` y
`boughtByLabel|null`. Cada comprador tiene su fila en `wishes/{id}/buyers/{uid}` (`alias`, `role`,
`amountCents`, `paid`), legible por co-compradores y admin, escribible **solo por su dueño**. El
cliente suma sus propios compromisos en `ledger/{uid}`.

**Por qué**
- En `hidden`, cualquier miembro cruzaba `buyers[].uid` con `members/{uid}.displayName` y tenía
  el nombre; `visibleBuyers` solo cambiaba la etiqueta (`src/lib/wishes.ts:215-217`). La promesa
  de `PRODUCT-SPEC.md:105` y del resumen de reglas (`src/i18n/es.ts:267`) no la sostenía el
  servidor.
- La fila por comprador no es solo anonimato: **cierra B4 por forma**. Un array compartido no se
  puede autorizar por elemento (reglas v2 no tiene `map()`), así que hoy cualquiera reescribe el
  importe y el `paid` de otro. Con un documento por comprador la regla dice "tu fila" y ya está.
- `reservedByUid` y `boughtByUid` no tenían ningún consumidor en `src/`; `isSurprise` tampoco
  (B5 lo sustituye por la ruta). Quitarlos es quitar superficie.
- Los co-compradores siguen viendo importes y `paid`: la frontera es "el equipo que compra junto"
  (necesario para repartir) contra "el resto del grupo" (ciego), y se documenta tal cual.

**Coste:** abrir la hoja como comprador, 1 + k lecturas; como no comprador, 1 y ninguna de
`buyers`. Reservar/unirse: 2 lecturas y 3 escrituras (hoy 1 y 1). Pagar: 2 escrituras que solo
tocan lo propio. Liberar: k+2. `ledger` cuesta 1 lectura al abrir el grupo y 1 escritura por
acción de dinero.

**Alternativa descartada:** mantener `buyers` dentro del `state` y confiar en `visibilityMode`
para etiquetar; es lo que hay hoy y lo que la revisión rompe con un `onSnapshot` y una línea de
consola. También descartada una `collectionGroup('buyers')` para saber "en qué regalos estoy":
exige índice nuevo y una regla de collectionGroup cuya demostración en consulta no está
verificada.

### 11.3 B5 · La sorpresa se muda a su ruta (T12 mínimo)

**Decisión:** `groups/{gid}/recipientWishes/{rid}/surprises/{wishId}`, un solo documento
(cara + estado); escribe cualquier miembro ≠ destinatario si `wishlistMode != 'strict_list'`.
`createWish` deja de escribir `audience` e `isSurprise` desaparece. La lista propia sigue en
`wishes` (T25 la moverá si entra `scope: cycle`).

**Quién la lee — decidido por el dueño el 2026-12-13**, y sustituye al `read: isMember &&
uid() != rid` de la primera versión, que era idéntico en todos los modos:

| Modo | Regla de lectura | Quién ve la sorpresa |
|---|---|---|
| `all_to_all` (Regalo de Reyes) | `isMember(gid) && uid() != rid` | todo el grupo, menos el destinatario |
| `secret_santa` / ciclo | `exists(assignments/{uid}) && rid in assignments[uid].recipientUids` | **solo quien tiene que regalarle** |

**Dependencia de B1 (T33), por orden y no por imposibilidad.** El reparto vive hoy en el documento
del grupo, así que la regla del ciclo *se puede* escribir ya como
`groupData(gid).assignments[uid()]`; pero ese mapa es exactamente lo que B1 saca de ahí, y es la
fuga que deja a cualquier miembro el reparto entero. Construir B5 antes que B1 significa escribir la
regla dos veces y desplegar la primera sabiendo que se va a tirar. Orden: **B1 → B5**.

**El precio de una sorpresa no necesita regla propia.** Viaja en ese mismo documento, así que si
el documento solo lo leen los que regalan, nadie más ve el precio. Lo que no vale es dejarlo en
una colección que el resto lee y esconderlo en la interfaz — el fallo que B3 cierra.

**El destinatario no la ve ni sabe que existe:** no se le oculta un campo, es que su consulta no la
devuelve. Nada de esto es trabajo del cliente.

**Estado (2026-12-13): el mínimo está construido** — `recipientWishes/{rid}/surprises/{id}` con su
`private/state`, la regla `uid() != rid` y el feed abriendo un bucket por miembro (T12). Lo que
**no** está es la segunda fila de la tabla: en `secret_santa` la lee todo el grupo menos el
destinatario, no solo quien regala. Esa regla se escribe contra el reparto, así que va después de
B1/T33 — y no antes, para no escribirla y desplegarla dos veces.

**Por qué**
- Hoy `isSurprise` se calcula y se guarda, pero el deseo va a la colección que el destinatario
  lee: `PRODUCT-SPEC.md:126-127` promete lo contrario y no está marcado como pendiente.
- No se arregla con un campo `audience` en la misma colección: Firestore rechaza la consulta
  entera si un candidato falla la regla (`firestore.rules:250-254`, `DATA-MODEL.md`).
- La ruta con `rid` fijo hace la regla constante y demostrable, así que el destinatario no puede
  ni listar. Un solo documento basta: el único ciego es él.
- Retirar la promesa era más barato, pero deja `free_ideas` sin contenido propio y contradice la
  spec en un punto que no está marcado como propuesta.

**Coste:** 1 consulta por destinatario abierto (perezosa, una a la vez); crear una propuesta, 1
escritura (hoy 2: cara + estado). El destinatario paga 0.

**Alternativa descartada:** retirar `isSurprise` y `free_ideas`. Se descarta porque la spec es la
fuente de verdad y cumplirla cuesta una ruta nueva, no un rediseño.

### 11.4 M3 · `adminUids` desaparece

**Decisión:** fuera del grupo, del `create` y de todos los `hasOnly`; el rol se deriva de
`members/{uid}.role` en las reglas, en `MembersTab` y en `GroupView`.

**Por qué**
- `isAdmin` ya no lo mira: solo servía para pintar la insignia, y la rama de expulsión comparaba
  **tamaños**, así que un admin reescribía la lista entera (`firestore.rules:200`).
- Autoridad duplicada = dos verdades que se separan. Se escribían juntas; quedarse con la que las
  reglas usan es lo que impide que la insignia mienta.
- Cuesta menos: −1 escritura por cambio de rol, −1 campo en cada lectura del grupo, 0 lecturas
  nuevas en la UI (la fila de miembro ya trae `role`).

**Alternativa descartada:** endurecer la comparación para que `adminUids` solo pudiera perder
nombres. No es expresable sin nombrar a la víctima en la regla, que es justo lo que el modelo
evita.

### 11.5 Orden de implementación (para `fullstack-dev`)

| # | Paso | Ficheros | Por qué en este orden |
|---|---|---|---|
| 1 | **M3** (`adminUids` fuera) | `firestore.rules`, `src/data/groups.ts`, `src/data/groupAdmin.ts`, `src/views/group/MembersTab.tsx`, `src/views/GroupView.tsx`, `scripts/verify-rules.mjs` | El cambio más pequeño, y deja la regla del grupo lista para el resto: sin él, cada paso siguiente arrastra el campo |
| 2 | **B1** (reparto a subcolección + script) | `firestore.rules`, `src/data/groupAdmin.ts` (`saveAssignments` = batch N+1), `src/data/groups.ts` (`subscribeAssignment`), `src/views/group/DrawTab.tsx`, `src/views/GroupView.tsx`, `scripts/migrate-assignments.mjs` | Independiente de B3 y B5, y es el que hoy filtra **todo** con menos esfuerzo. Despliegue: script → reglas → sitio |
| 3 | **B3** (`state` sin uids + `buyers/{uid}` + `ledger/{uid}`) | `firestore.rules`, `src/data/wishes.ts` (todas las transacciones), `src/lib/wishes.ts` (`visibleBuyers`, `projectBudget`, `activeGiftsFor`), `src/components/WishCard.tsx`, `src/components/ReserveSheet.tsx` | El más grande; necesita el `ledger` para no perder el presupuesto y toca las mismas funciones que B5, así que va antes |
| 4 | **B5** (T12 mínimo) | `firestore.rules`, `src/data/wishes.ts` (`createWish` y la ruta), `src/components/WishSheet.tsx`, `src/views/group/WishesTab.tsx`, `src/data/groupAdmin.ts` (cascade), `src/lib/wishes.ts` (fuera `audience`/`isSurprise`) | Reutiliza el `state` y las transacciones que fija B3; **y desde el 2026-12-13 depende también de B1**, porque la visibilidad por reparto del ciclo se escribe con `assignments/{giverUid}` |
| 5 | **B2 y B4** | ya en `t_e407096a` | Las guardas de estado finales son las de `DATA-MODEL.md §4.3`; si esa tarjeta se implementó contra `buyers[]`/`reservedByUid`, el paso 3 la sustituye — no al revés |

**Aceptación conjunta:** `npm run verify:rules` con cinco casos negativos nuevos —B1: un miembro
lee `assignments/{otroUid}`; B3: un tercero lee `buyers/{uid}` y el `state` que ve un no comprador
no contiene ningún uid; B5: el destinatario intenta leer y listar `surprises`; **B5 en ciclo: un
miembro que no es el giver del destinatario intenta leer y listar `surprises` (2026-12-13)**— y el
caso positivo simétrico de cada uno. `tsc --noEmit` y `npm test` verdes.

**Lo que sigue sin garantizar el servidor:** presupuesto, límite de regalos, tope de
colaboradores y calidad del sorteo (exclusiones, ciclo completo) siguen siendo del cliente
(`DATA-MODEL.md §5`). Cerrarlos exige Cloud Functions: sigue fuera de alcance.

## 9. Quién ve el precio de un regalo

Decidido por el dueño el 2026-12-14 y construido en `src/lib/audience.ts` (T75).

| Modalidad (`topology`) | Quién ve el importe | Por qué |
|---|---|---|
| `one_to_one` (amigo invisible) | el comprador, quien marcó `boughtByUid`, el giver que el sorteo asignó y un admin | un solo comprador: verlo el resto solo revela el emparejamiento y lo que gasta cada uno |
| `many_to_one`, `all_to_all`, `directed` | todo el grupo, menos el destinatario | un bote se reparte: sin el total no se puede decidir la cuota |
| cualquiera | **nunca** el destinatario, ni siendo admin | su lista es una lista de deseos, no una factura |

La redacción pone a `null` los importes y **conserva el estado** (`available` / `reserved` / `bought`) y
quiénes están dentro: ocultar «reservado» haría que la tarjeta mintiera sobre un regalo ya cogido. En la
pestaña de gastos, en uno a uno cada miembro ve solo su propia línea y el admin el tablero entero.

Esto es lo que **pinta la interfaz**. A nivel de reglas el estado sigue siendo legible por el grupo
(`private/state`), así que repartirlo por topología es una tarjeta aparte: Firestore autoriza documentos,
no campos, y separar el importe exigiría una ruta propia (como `media/photo`).

## 12. Notas: un sorteo por configuración y presets como ejes (para más adelante)

Reflexiones para no repetir el error de tener un "sorteo de Amigo invisible" y otro "de
asociaciones". Complementan a §1 y §5.3, no los sustituyen.

### 12.1 `mode` es una etiqueta, no un motor

- `mode` (`secret_santa`, `all_to_all`, `custom`, `birthday_pot`, `blind_bag`) es un preset:
  rellena parámetros, pero la dinámica la deciden esos parámetros. Hoy H1 lo muestra: el modo
  solo afecta a `maxGifts = 1` y a la validación de tamaño; ninguna pantalla cambia de
  comportamiento según el modo.
- Ejes que mandan sobre el reparto:
  - `topology` (`one_to_one`, `all_to_all`, `many_to_one`, `directed`, `unassigned`) y los
    conteos (`maxGifts`/`minGifts`): determinan si hay sorteo y entre quién.
  - `participantUnit` (`individual`/`subgroup`) y `enableAssociations` (solo `directed`):
    determinan si el sorteo es entre personas o entre unidades.
  - `allowCollaborations`/`maxCollaboratorsPerGift`: formato de compra, no de reparto; ortogonal.
  - `exclusions`: siempre.
- `all_to_all` y `unassigned` no tienen sorteo; un `custom` sin conteos ni exclusiones tampoco
  puede nombrar pares. La pantalla de ajustes debe decir "no hay sorteo" y por qué, no mostrar
  un botón que solo explicará por qué está vacío.

### 12.2 Un sorteo, un sitio

- La acción de sorteo es una sola y vive en la superficie de configuración/draw del grupo
  (pestaña de draw y asociaciones). Con unidades/asociaciones activas, el mismo sorteo se
  calcula entre unidades; sin ellas, entre miembros. No hay un sorteo "de AI" y otro "de
  asociaciones": la etiqueta del preset no crea una segunda lógica.
- La tarjeta "Tu sorteo" de Miembros es una vista del resultado y un atajo a esa acción. Si se
  duplica el botón, debe llamar al mismo handler, con la misma validación y el mismo motor; un
  duplicado visual no es una segunda implementación.
- `draw` y `associations` no pueden ser dos flujos: o el draw vive en una superficie única que
  incluye las configuraciones de unidades, o la de asociaciones es parte de ese flujo. Lo que no
  vale es dos sorteos distintos sobre el mismo grupo sin que el segundo reemplace/elimine el
  primero de forma explícita.
- `drawVersion` por ámbito (grupo o unidad), no global.

### 12.3 La pantalla de ajustes

- Mostrar el preset como punto de partida y debajo los ejes (reparto, compra, alcance, identidad,
  unidades/asociaciones, exclusiones), cada uno con su efecto en una frase.
- Un resumen vivo: ¿hay sorteo?, ¿entre quién?, ¿cuántos regalos por persona?, ¿cuántos
  compradores por regalo?, ¿unidades?, ¿exclusiones?; con el caso límite "con esto no hay sorteo".
- No mostrar campos irrelevantes, pero explicar por qué qué están bloqueando.
- Esto es lo que hoy falta (H1): el preset no cambia la pantalla y el usuario no ve por qué.

### 12.4 Pendiente

- Decidir si `associations` se convierte en parte de `draw` o si el draw pasa a vivir en
  `associations`: es una decisión de estructura de pestañas, no de lógica. La lógica debe ser una.
- Definir si el botón de Miembros se queda como atajo o se elimina; si se queda, debe deep-link
  a la superficie única.
