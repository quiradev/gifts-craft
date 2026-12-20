# GiftsCraft — Especificación de producto

Versión 0.1 · Fase 0 (documentación) · Idioma de UI: español

## 1. Problema y propuesta

Organizar un regalo en grupo se hace hoy en un chat de WhatsApp: se pierde el hilo,
dos personas compran lo mismo, nadie sabe quién ha pagado y el destinatario acaba
leyendo su propia sorpresa. **GiftsCraft** da estructura a ese desorden: listas de
deseos, reserva de regalos sin duplicados, colaboración con reparto de gastos y
mensajería anónima para coordinarse sin romper la sorpresa.

**Restricción de partida:** cero backend propio. Todo estático y desplegable en
GitHub Pages y Firebase Hosting; el estado y la autorización viven en Firebase.

## 2. Alcance

### Dentro

- Login con Google, identidad por `uid`.
- Ajustes de cuenta: nombre visible, avatar e idioma de la interfaz (el idioma se guarda en el
  dispositivo y en el perfil, y un dispositivo nuevo lo adopta si nunca eligió uno).
- Grupos con código/enlace de invitación y tres roles.
- Configuración de reglas por grupo (presets + granular).
- Listas de deseos por persona, con extracción de metadatos por URL.
- Buscador multi-tienda que genera enlaces de búsqueda directa.
- Ciclo de vida del regalo `available` / `reserved` / `bought`.
- Colaboración en un regalo con límite de participantes y reparto de cuotas.
- Chat de negociación por regalo + chat por destinatario.
- Sorteo de amigo invisible con exclusiones.

### Fuera (v1)

- Pagos reales (solo se registra "pagado" manualmente).
- Notificaciones push o email transaccional (sin backend).
- Scraping propio de tiendas; solo OpenGraph vía Microlink + fallback manual.
- App nativa, PWA offline-first, i18n más allá del español.
- Subida de imágenes de producto (solo URL).

## 3. Roles

| Rol | Poderes |
|---|---|
| `owner` | Todo. Único que puede borrar el grupo, transferir propiedad y nombrar/revocar admins. |
| `admin` | Editar reglas, gestionar miembros, **borrar** deseos ajenos (modera borrando, no reescribiendo: la lista es de su dueña), lanzar sorteos. No puede borrar el grupo ni cambiar de owner. |
| `member` | Crear y editar sus propios deseos, editar lo que ha escrito en la lista de otra persona, borrar los de su lista, reservar y colaborar en regalos ajenos, usar chats. |

Reglas de rol:
- Un grupo tiene **exactamente un** `owner`. Transferirlo es atómico (batch).
- `owner` es siempre `admin` por definición. El rol vive en `members/{uid}.role`, que es la única
  autoridad que consultan las reglas; el documento del grupo **no** lleva lista de admins
  (`adminUids` retirado, decisión M3 en `docs/MODES-AND-VISIBILITY.md §11.4`).
- El último admin no puede degradarse a sí mismo si es el owner en funciones
  (no aplica: el owner no puede degradarse, solo transferir).

## 4. Modos de juego

### 4.1 Presets (selección al crear el grupo, editable después)

| Preset | `mode` | Efecto |
|---|---|---|
| Regalo de amigo (Amigo invisible) | `secret_santa` | Cada persona regala a una, asignada por sorteo. `maxGifts = 1`. La regla de dinero nace anclada **al pagador** (`budgetScope: 'person'`): «pon 15-20 €». |
| Reyes conjuntos | `all_to_all` | Cualquiera regala o participa en regalos para cualquiera. Ancla **por regalo** (`budgetScope: 'gift'`): lo único justo cuando alguien compra varios. |
| Bolsa ciega | `blind_bag` | Regalos sin destinatario previo; sin presupuesto activado en el preset. |
| Bote de cumpleaños | `birthday_pot` | Many-to-one, presupuesto acumulado por destinatario y reparto equitativo si se fija un bote. |
| Personalizado | `custom` | Las dimensiones de participación, topología, alcance económico y cantidad se eligen por separado. |

Cambiar de preset **no borra** datos: `assignments` se conserva pero deja de
aplicarse si el modo nuevo no lo usa. Se avisa antes de cambiar.

En `all_to_all` la norma del producto es que **todos regalen a todos**, pero no se
impone: alguien puede quedarse fuera del regalo de una persona, y lo que se compre fuera
de la app simplemente no se marca. Por eso el preset no fija mínimos de participación;
lo que sí hace es dejar los topes en `null` para que nadie tenga que pedir permiso para
apuntarse a un regalo. Todos los presets nacen con `budgetMode: 'flexible'`: el
presupuesto es una guía y el exceso se muestra como saldo negativo, porque hasta ahora
nada bloqueaba una reserva y endurecerlo por defecto cambiaría el comportamiento de los
grupos existentes.

### 4.2 Matriz de reglas granulares

```js
settings: {
  mode: 'secret_santa' | 'all_to_all' | 'custom',
  maxGifts: null,                  // cuántos regalos compra cada persona (el multiplicador)
  minGifts: null,
  maxBudgetCents: null,            // el importe, anclado según budgetScope
  minBudgetCents: null,
  budgetScope: 'gift' | 'person' | 'recipient',  // por regalo / por pagador / por receptor
  budgetMode: 'flexible' | 'strict', // flexible: the range is a guide, never a block
  maxSpendPerGiverCents: null,     // freno opcional: gasto total por persona; solo con gift/recipient
  enableMoneyTracking: false,      // activa precios, cuotas y "pagado"
  allowCollaborations: true,
  maxCollaboratorsPerGift: 1,      // 1 = individual estricto; null = ilimitado
  visibilityMode: 'visual' | 'hidden',
  wishlistMode: 'strict_list' | 'flexible' | 'free_ideas'
}
```

**Interacciones obligatorias entre reglas** (validar al guardar, no al usar):

| Si… | entonces |
|---|---|
| `enableMoneyTracking === false` | `maxBudgetCents`, `minBudgetCents`, `maxSpendPerGiverCents` y las cuotas se ocultan y se ignoran; `priceCents` de los deseos se guarda pero no se muestra. |
| `budgetScope === 'gift'` | El importe es el precio de **un** regalo; el gasto por persona es el importe × `maxGifts`. La pantalla lo simula mientras se escribe. |
| `budgetScope === 'recipient'` | El importe es el **bote de una persona**; cada regalo de su lista no puede pasar de ahí en estricto. |
| `budgetScope === 'person'` | El importe es el gasto total de quien compra; con `maxGifts = 3` el precio por regalo es el importe entre 3. `maxSpendPerGiverCents` se normaliza a `null` (repetiría la regla). |
| `maxSpendPerGiverCents !== null` | Techo de gasto total por persona **encima** del ancla. Bloquea al reservar aunque `budgetMode` sea flexible. |
| `maxSpendPerGiverCents < minBudgetCents × maxGifts` | Aviso rojo `cap_below_minimum`: el freno no da para los regalos mínimos que el grupo exige. |
| `maxSpendPerGiverCents < maxBudgetCents` con ancla `gift` | Aviso rojo `cap_below_gift`: el tope está por debajo del precio de un solo regalo. |
| `budgetMode === 'flexible'` | El rango es orientativo: pasarse avisa y deja saldo negativo, pero **nunca** bloquea; por debajo del mínimo solo se avisa. La única excepción es el freno `maxSpendPerGiverCents`, que el grupo enciende a propósito y bloquea siempre. Es el valor de todos los presets, porque antes de existir este campo nada bloqueaba. |
| `budgetMode === 'strict'` | Superar el máximo bloquea la reserva con el importe que sobra; por debajo del mínimo solo avisa. |
| `allowCollaborations === false` | `maxCollaboratorsPerGift` se fuerza a `1`; el botón de colaborar no se renderiza. |
| `maxCollaboratorsPerGift === 1` | El flujo de reserva no ofrece reparto: solo "Comprar yo solo". |
| `wishlistMode === 'strict_list'` | No se puede añadir un deseo a otra persona; solo el dueño de la lista crea items. |
| `wishlistMode === 'free_ideas'` | El destinatario puede no tener lista; los demás crean regalos "sorpresa" directamente. |
| `mode === 'secret_santa'` | `maxGifts` se limita a 1; si el admin lo sube, se avisa de que el sorteo ya no es 1:1. |
| `visibilityMode === 'hidden'` | El canal de negociación usa alias; el nombre real nunca se serializa al cliente de terceros. |

### 4.3 Exclusiones ("vetos")

- Matriz simétrica `exclusions: [{ uidA, uidB }]`. Se guarda siempre con
  `uidA < uidB` (orden lexicográfico) para evitar duplicados `(A,B)` y `(B,A)`.
- Puede proponerlas el `owner`/`admin` (obligatorias) o cada usuario sobre sí mismo
  (`proposedBy`, requiere aprobación de admin si `exclusionApproval = 'admin'`).
- Caso de uso típico: parejas, hermanos, convivientes.
- **Cada persona conserva al menos dos parejas posibles** (con 2 miembros, el otro es la
  única pareja y no se puede vetar nada). Con una sola pareja posible el sorteo deja de ser
  aleatorio: sería elegirle pareja. La regla vive en `src/lib/exclusions.ts` y la comparten la
  interfaz (deshabilita la opción y explica por qué) y el motor (`analyzeFeasibility` devuelve
  `too_few_options` y se niega a sortear). En la interfaz se edita por persona: se toca a
  alguien y se marcan sus vetos, no se eligen parejas a ciegas.
- Validación previa al sorteo: si el grafo permitido no admite solución, se dice
  **qué** exclusiones la bloquean, no solo "imposible".

## 5. Deseos y regalos

### 5.1 Anatomía de un deseo

Obligatorio: destinatario, título. Opcional: descripción, categoría, URL, imagen,
tienda, precio y **prioridad (1–5)**.

La prioridad la declara quien tiene la lista y la ve cualquier miembro (también el
homenajeado, es suya): 1 es «me gustaría», 5 es «lo quiero». Sin valor significa «sin
prioridad», que no es lo mismo que 1. Las reglas la limitan al rango: un 0, un 6 o un texto
se rechazan al guardar (`settingsValid` no interviene: es el campo `priority` del deseo).

- `isSurprise: true` → creado por alguien **distinto** del destinatario (solo
  permitido en `flexible` o `free_ideas`). El destinatario **no recibe el documento**: no es un
  campo oculto, es que vive en otra ruta (`recipientWishes/{rid}/surprises`) y su consulta no lo
  devuelve. **Hoy lo ve todo el grupo menos él, en los dos modos**; acotarlo en `secret_santa` a
  «solo quien tiene que regalarle» (decisión del dueño, 2026-12-13) necesita el reparto en su
  propio documento (T33) y está pendiente. El precio viaja en ese mismo documento, así que tampoco
  lo ve nadie más.
  Y al destinatario no le llega ni el deseo ni **cuánto se ha gastado el resto**: ni precio, ni
  importes, ni quién la compró (2026-12-12). Aunque haya escrito su lista, los demás pueden
  regalarle algo que no está en ella.
- `createdByUid` distinto de `recipientUid` implica sorpresa; no se permiten deseos
  "normales" en nombre de otro.

### 5.2 Extracción de metadatos

1. El usuario pega URL → se llama a `https://api.microlink.io/?url=<enc>&meta=true`.
2. Se mapean `title`, `image.url`, `logo.url`, `publisher`, `price` (si existe).
3. Si falla (403/429/timeout/bloqueo), se abre el formulario manual con la URL ya
   rellenada y un aviso discreto: "No hemos podido leer esta tienda, rellena el
   título a mano".
4. Timeout duro de 8s. Nunca bloquear el guardado del deseo por el scraping.
5. La URL se normaliza (quitar tracking `utm_*`, `tag`, `ref`) antes de guardar.

### 5.3 Buscador multi-tienda

Al teclear ≥ 3 caracteres, se generan tarjetas de búsqueda directa para:
Amazon.es, AliExpress, El Corte Inglés, PcComponentes, MediaMarkt, Google Shopping.
Plantillas de URL en `docs/ARCHITECTURE.md §7`. Cada tarjeta abre en pestaña nueva
con `rel="noopener"` y ofrece "Usar este enlace" para guardarlo como deseo.

### 5.4 Editar y borrar un deseo (T48)

Editar es **la misma hoja** que crear, abierta desde el lápiz de la tarjeta. Quién puede lo dice
la regla desplegada (`groups/{gid}/wishes/{wishId}` → `allow update`): **el destinatario de la
lista y quien escribió el deseo**. Un admin **no**: modera borrando, nunca reescribiendo, porque
la lista es de su dueña y una sorpresa es de quien la escribió (decisión del dueño, 2026-12-13,
T49). Tampoco un miembro cualquiera, que no cambia el enlace del regalo que el resto del grupo está
a punto de comprar.

- **Campos**: título, notas, categoría, enlace, imagen y tienda — exactamente la whitelist de la
  regla. El destinatario se **muestra, no se elige**: `recipientUid` no está en esa whitelist, así
  que mover un deseo a otra lista es crear otro.
- **Precio: se puede editar cuando quieras** (decisión del dueño, 2026-12-13: «el precio siempre se
  puede editar»), y lo cambia quien puede editar el deseo — su dueño o su autor, no un admin (T49).
  Vive en `private/state` y se escribe con su propia rama de regla (`priceCents` y nada más). Un
  campo vacío significa «sin precio» cuando el valor llegó relleno, y «no lo toques» en la **lista
  propia**, donde el destinatario es ciego a su parte privada y el campo no puede venir relleno
  (`priceEdit`, `src/lib/money.ts`).
- **Borrar**: el destinatario de la lista o un admin — **nunca el autor de una sorpresa**: el deseo
  vive en la lista de otra persona y quitarlo es decisión de su dueña. La confirmación nombra el
  deseo y avisa cuando ya hay alguien dentro, porque la reserva se va con él.
- **El estado no estorba**: un deseo reservado o comprado se puede corregir. Lo que no se mueve es
  el precio.

✅ Editar no rompe la ceguera: la tarjeta del destinatario sigue sin estado, sin precio y sin
compradores, y aun así se puede editar, porque la ceguera esconde la compra y no el renglón que
esa persona escribió.

## 6. Ciclo de vida del regalo

```
available ──reserve──▶ reserved ──confirm──▶ bought
    ▲                     │
    └──────release────────┘
```

| Transición | Quién | Efectos |
|---|---|---|
| `available → reserved` | Cualquier miembro ≠ destinatario | Crea `reservedBy`, `buyers[]` con el actor, abre hueco si colabora, `openForMoreCollaborators`. |
| `reserved → bought` | Cualquier comprador del regalo | `boughtAt`, `boughtBy`; cierra colaboraciones pendientes. |
| `reserved → available` | Quien reservó, o admin | Borra `buyers`, cierra hilos de negociación activos (quedan en histórico). |
| `bought → reserved` | Quien marcó el comprado, o `owner`/`admin` | Vuelve a `reserved` con los mismos compradores e importes; se borra `boughtAt`/`boughtBy`. |

Reglas duras:
- Un miembro no puede reservar un regalo cuyo `recipientUid` sea el suyo.
- Un miembro no puede ser comprador de dos regalos que superen `maxGifts` si está
  activo, ni superar `maxBudgetCents` con la suma de sus aportes.
- `bought` no es terminal: quien marcó el comprado puede deshacerlo (vuelve a `reserved`, con
  los mismos compradores e importes), y un admin puede corregir el de cualquiera. Deshacer
  nunca vacía la reserva: para eso está `reserved → available`.

### 6.1 Colaboración y cuotas (solo con `enableMoneyTracking`)

- Reparto **equitativo**: `base = floor(total / n)`, el resto en céntimos se reparte
  uno a uno entre los primeros participantes hasta agotarlo. Nunca se pierde un céntimo.
- Reparto **personalizado**: cada participante fija su importe; la suma debe igualar
  el total (tolerancia 0) o se marca "reparto incompleto" sin bloquear la reserva.
- Estado `paid` por participante, editable solo por el propio participante o el admin.
- Si el precio cambia después de reservar, se recalcula la propuesta equitativa pero
  **no** se sobrescriben importes personalizados ya confirmados.

## 7. Ceguera y mensajería

### 7.1 Regla de oro

Para todo deseo con `recipientUid === currentUser.uid`, el destinatario **no recibe**:
`status`, `buyers`, importes, `isSurprise`, `openForMoreCollaborators`, hilos de
negociación ni mensajes del chat de destinatario. Se cumple por reglas de Firestore,
no por ocultación en UI. Ver `docs/DATA-MODEL.md §4`.

Para una **sorpresa** la promesa es más fuerte (T12): el destinatario no recibe el documento —su
consulta no lo devuelve— en vez de recibirlo con campos vacíos. Hoy lo lee todo el grupo menos él,
en los dos modos; acotarlo al que regala en `secret_santa` espera a T33 (`MODES §11.3`).

### 7.2 Canal de negociación (`reserved`)

- Disponible mientras el regalo está `reserved` y para miembros ≠ destinatario.
- Acción: "Contactar con quien lo tiene reservado". Casos: precio mejor en otra
  tienda, pedir unirse, coordinar modelo/color.
- Un hilo por `wishId` (no por par de usuarios): todos los interesados comparten sala.
- `visibilityMode: 'hidden'` → alias deterministas por hilo: `Comprador #1` (quien
  reservó), `Interesado #2`, `Interesado #3`… El alias se asigna al entrar y no
  cambia. El cliente nunca recibe el `displayName` real.
- `visibilityMode: 'visual'` → nombres reales y avatares en el hilo.
- Al pasar a `bought`, el hilo pasa a solo lectura.

### 7.3 Chat por destinatario

- Un canal por destinatario dentro del grupo: "¿qué le regalamos a Marta?".
- Bloqueado para Marta, siempre, en cualquier modo.
- Permitido en todos los modos; en `secret_santa` es el único lugar donde hablar de
  la persona que te ha tocado sin delatarte (por eso no muestra "quién es tu
  asignado").

## 8. Flujos principales (criterios de aceptación)

**F1 · Entrar en un grupo**
1. Login Google → dashboard con grupos del usuario.
2. "Unirse" acepta el código de 6 caracteres, un enlace compartido `#/join/CODE` (forma
   canónica; `?invite=CODE` sigue leyéndose al arrancar) o el enlace copiado desde el grupo.
3. Al abrir el enlace sin sesión: tarjeta de invitación con el código y el botón de Google.
   La invitación se recuerda en `sessionStorage`, así que la vuelta del login lleva otra vez
   a ella, y al entrar la tarjeta nombra el grupo (solo entonces: el índice de invitaciones
   solo lo pueden leer usuarios con sesión). Ese nombre se actualiza cuando el grupo se
   renombra, para que la tarjeta no anuncie el nombre viejo.
4. Confirmar crea `members/{uid}` con rol `member`, añade `groupId` a `users/{uid}` y
   **redirige al grupo**. "Ahora no" descarta la invitación y va al inicio.
5. Código inválido o caducado → error visible, sin crear nada. Si ya es miembro, el enlace
   lleva directamente al grupo.
6. **La invitación es anónima por diseño**: un único documento `invites/{code}` por grupo, que
   se puede reenviar a cualquiera y sirve todas las veces que haga falta (`uses` es solo un
   contador). No hay invitaciones dirigidas a un usuario ni caducidad, y que el enlace exponga
   el código de grupo es el precio de que se pueda compartir: quien lo tiene, entra. Retirar el
   código (borrar el documento) es la forma de cerrar la puerta.
✅ Un usuario nunca ve grupos a los que no pertenece (regla + query filtrada).

**F1b · Salir de un grupo**
1. Pestaña **Miembros** → "Salir del grupo" → confirmación que nombra el grupo.
2. La salida es un batch: la ficha se **marca** (`leftAt`, nunca se borra — es el registro de
   quién pasó por el grupo), quita **solo** ese uid de `memberUids`, resta uno a `memberCount`,
   limpia el `groupId` del propio perfil, libera sus reservas sin pagar y vacía el reparto que la
   nombraba. Vuelve al inicio y el grupo desaparece de la lista.
3. **El creador también sale**, y el puesto no camina con él: si no queda ningún admin, nombra a
   un sucesor en el mismo batch (el miembro más antiguo, o el que elija), y a partir de ahí
   gobiernan los admins. Su uid sigue en `ownerUid` — es el fundador histórico — pero fuera del
   grupo no lee, no gobierna y no borra. Lo único que no se puede es salir dejando el grupo **sin
   nadie** al mando: esa puerta es cerrar el grupo, y la pantalla lo dice.
4. **Si el que se va es un admin**, su puesto no se pierde: sale de `adminUids` con él y, si era
   el último admin nombrado, pasa al miembro más antiguo que no sea el creador (su ficha queda en
   `admin`). La confirmación lo dice antes de salir: "«Nombre» pasa a ser admin al salirte.".
5. Se puede volver cuando se quiera con el código o el enlace de invitación.
✅ Las reglas impiden sacar a nadie en el flujo de salida (`memberUids` solo puede perder al que
escribe, y su ficha tiene que quedar marcada) y, en el de expulsión, solo permiten que salga
**exactamente un uid** distinto del creador (mientras esté dentro) y de quien escribe: los
contadores no se pueden tocar sin marcar la ficha.

**F1c · Echar a alguien de un grupo**
1. Pestaña **Miembros** → en la fila de la persona, "Quitar del grupo" → confirmación que la
   nombra y dice el grupo. Solo lo ven el creador y los admins, y nunca en su propia fila ni en
   la del creador.
2. El batch va completo: ficha del expulsado, su uid fuera de `memberUids`, contador −1 y su
   entrada de admin fuera. Un batch a medias no concede acceso porque la pertenencia exige las
   dos mitades.
3. **Su terminal se queda como está**: lo que ya tenía en pantalla sigue ahí, no llega nada
   nuevo y la app le avisa de que ya no pertenece al grupo, con un botón para quitarlo de su
   lista (lo único que puede escribir: su propio perfil).
4. Puede volver con el código o el enlace de invitación. El creador no puede ser expulsado.

**F2 · Crear grupo con asistente**
1. Nombre + preset → pantalla de reglas con valores por defecto del preset.
2. Reglas inválidas bloquean "Crear" con el motivo concreto.
3. Al crear: `ownerUid`, `members` con owner, `inviteCode` único de 6 caracteres.
✅ El grupo nace con `settings` completo, sin campos indefinidos.

**F3 · Sorteo de amigo invisible**
1. **Solo el `owner`** abre el panel de sorteo y lo ejecuta; los `admin` ven su asignación, la
   matriz de exclusiones y (si el grupo lo permite) lo que les corresponde, pero no el botón.
2. Matriz de exclusiones → "Sortear".
3. Confirmar → `assignments` escrito en un batch; se avisa de que **repetir el sorteo cambia la
   asignación de todo el mundo**, incluida la gente que ya ha visto su tarjeta, y se pide
   confirmación explícita antes de re-sortear.
4. Primer acceso de cada miembro tras el sorteo: **animación de reparto** (tira de avatares de los
   miembros girando), tarjeta con confeti, "le regalas a X" y la lista de esa persona en la propia
   tarjeta, con acceso directo a su lista completa. Se muestra **una vez por miembro y por
   sorteo**: como la clave lleva el instante del sorteo, re-sortear la reproduce para todos.
5. La tabla completa de asignaciones **solo la ve el owner**. Nadie más puede ver a quién regala
   otro: la ceguera no depende de la configuración del grupo, la asignación nunca viaja a otro
   cliente. Lo que sí depende de la configuración es lo demás: `visibilityMode` decide si se ve
   quién ha reservado o comprado cada regalo, `allowCollaborations` si se puede colaborar, y
   `enableMoneyTracking` si se ven precios y cuotas.
✅ Ninguna asignación viola una exclusión ni asigna a sí mismo; ningún miembro recibe la
asignación de otro.

**F4 · Reservar con colaboración**
1. Tarjeta `available` → "Lo compro" → elige solo / con alguien.
2. Con alguien: invita por uid o abre hueco; se respeta `maxCollaboratorsPerGift`.
3. Con dinero activo: calculadora de reparto con equitativo por defecto.
4. "Guardar" → `reserved` en tiempo real para el resto del grupo.
✅ El destinatario no ve ningún cambio en su vista.

**F5 · Coordinar en modo oculto**
1. Miembro ve tarjeta `reserved` sin identidad → "Tengo una oferta mejor".
2. Escribe con alias; recibe respuesta. Nadie ve nombres.
3. Si el reservador libera el regalo, el hilo se cierra y avisa a los interesados.
✅ En ningún payload del cliente del interesado aparece el uid real del reservador.

**F6 · Añadir deseo desde URL**
1. Pegar URL → metadatos en ≤ 8s o fallback manual.
2. Guardar → tarjeta en la lista del destinatario con imagen o fallback de tienda.
✅ Nunca se guarda un deseo sin título; el precio es opcional salvo que el grupo
exija presupuesto.

## 9. Casos límite que deben funcionar

- Grupo de 2 personas en `secret_santa` → sorteo imposible, mensaje claro.
- Grupo de 3 con una exclusión `(A,B)` → solución existe solo si C puede cerrar el
  ciclo; el validador debe encontrarla.
- Regalo reservado por alguien que abandona el grupo → pasa a `available` y se avisa
  a los que habían pedido unirse.
- Admin degradado mientras tiene una hoja de configuración abierta → el guardado
  falla con "ya no eres admin", no con un error genérico.
- Presupuesto excedido al añadir un colaborador → se bloquea el guardado con el
  importe que sobra.
- Usuario en dos grupos con reglas distintas → los componentes leen siempre del
  grupo activo, nunca de un estado global.

## 10. Fuera de alcance pero anotado

- Historial de precios por producto.
- Sugerencias automáticas de regalo (requiere backend).
- Wishlist pública compartible fuera del grupo.

## 11. Notas: presets como ejes y un solo sorteo (para más adelante)

- `mode` es un preset, no un motor: rellena parámetros. La dinámica la deciden `topology`,
  `maxGifts`/`minGifts`, `participantUnit`, `enableAssociations`, `allowCollaborations`/
  `maxCollaboratorsPerGift` y `exclusions`.
- ¿Hay sorteo? `all_to_all` y `unassigned` no lo tienen; un `custom` sin conteos ni exclusiones
  tampoco puede nombrar pares. La pantalla de ajustes debe mostrar ese caso y explicarlo.
- Formato de regalos: regalos por persona (`maxGifts`/`minGifts`), compradores por regalo
  (`allowCollaborations`/`maxCollaboratorsPerGift`) y unidad (`participantUnit`).
- Un solo sorteo: la acción vive en la configuración/draw del grupo; con unidades/asociaciones
  se calcula entre unidades, sin ellas entre miembros. La tarjeta "Tu sorteo" de Miembros es
  vista/atajo; duplicar el botón es aceptable solo si llaman al mismo handler y validación.
- La pantalla de ajustes debe mostrar parámetros efectivos y un resumen vivo, no solo el nombre
  del preset; y explicar qué parámetros hereda cada preset sin borrar lo ajustado.
- Pendiente: decidir si `draw` y `associations` son una superficie única o una incluye a la otra.
