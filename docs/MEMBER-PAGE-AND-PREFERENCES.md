# Lista negra, ficha de miembro y quién ve cada idea

Versión 0.2 · 2026-12-13 (decisiones) · 2026-12-14 (estado) · **Construido.** T59 (lista negra, `avoid`), T60 (prioridad 1–5) y T61 (ficha de miembro) están en `main` con sus reglas desplegadas; T62 quedó **reemplazada por T74**, que es lo que el dueño pidió de verdad: al añadir un deseo a la lista de otra persona se elige quién lo ve (público al grupo · solo yo · solo estos), se puede cambiar después y el autor se conserva. Lo que sigue sin hacer no es código: el paseo de dos cuentas que confirma la pantalla en un dispositivo real.

Lo que pidió, en sus palabras, son cuatro cosas que se tocan entre sí:

1. que cada miembro pueda tener una **lista negra** («cremas, camisetas…») que el resto pueda ver;
2. una **ficha por miembro** a la que se entra desde la pestaña de deseos, con botón de atrás, que
   enseñe su lista negra y sus deseos (también los que han añadido otros), **con filtros y órdenes**;
3. **prioridad 1–5** al añadir un deseo, y poder filtrar/ordenar por categoría, precio, prioridad o
   reservados;
4. al añadir un deseo a la lista de otra persona, poder marcarlo como **privado para el resto de
   compradores** de esa persona.

## Lo que hay hoy (medido en el árbol, no de memoria)

| Hecho | Dónde |
|---|---|
| La pestaña de deseos enseña dos bloques: «mi lista» y una tarjeta por miembro con lo que hay para esa persona | `src/views/group/WishesTab.tsx:48` (`mine`), `:49` (`others`), `:99` (`list` por miembro) |
| No existe ninguna pantalla de miembro: no hay ruta para ella | `src/app/router.ts:7-11` (`Route` solo tiene `home`, `login`, `create`, `join`, `group`) |
| Un deseo no tiene prioridad ni visibilidad: la cara es título, notas, categoría, enlace, tienda, imágenes | `src/lib/wishes.ts:26-38` (`WishPublic`), `src/data/wishes.ts:49-59` (`WishDraft`) |
| Un deseo escrito por otra persona vive en `recipientWishes/{rid}/surprises`, y **lo lee todo el grupo menos el destinatario** | `src/data/wishes.ts:207-215`; `firestore.rules:575` (`allow read: if isMember(gid) && uid() != rid`) |
| La ficha de miembro (`groups/{gid}/members/{uid}`) ya la lee **cualquier miembro**, y el nombre/avatar los edita su dueño | `firestore.rules:286` (read), `:317-324` (update propio), `:374` (whitelist `displayName`/`photoURL`) |
| El destinatario no puede leer su `private/state`: ni precio, ni compradores, ni estado | `firestore.rules:415-416`, `:456` |
| Los ajustes del grupo ya saben de listas y de presupuesto, no de preferencias personales | `src/lib/settings.ts` |

La consecuencia de la primera fila es que **hoy ya existe una ficha de facto** —la tarjeta de cada
miembro en la pestaña—, pero está partida: no tiene URL, no tiene lista negra, no ordena y no filtra.

## A. Lista negra: un campo del miembro, no una colección

**Decisión propuesta (y recomendada):** `groups/{gid}/members/{uid}.avoid: string[]`.

Por qué ahí y no en una colección nueva:

- la ficha de miembro ya es legible por todo el grupo (`firestore.rules:286`), que es exactamente la
  audiencia que se quiere («que la gente pueda verlo»); una colección nueva necesitaría su propia
  regla de lectura para el mismo resultado;
- la escribe **solo su dueño**, como el nombre y el avatar, así que la rama de escritura es gemela de
  `firestore.rules:317` y no abre nada nuevo;
- es pequeña y acotada: máximo **20 entradas**, **40 caracteres** cada una, texto libre normalizado
  (recortado, sin vacíos, sin repetidos exactos). El tope se valida en cliente y en reglas, porque un
  documento de 1 MB lo puede llenar cualquiera con permiso de escritura sobre su propia ficha.

**Lo que no es:** no es una lista de deseos negativa que se pueda reservar, ni un veto del sorteo
(`exclusions` sigue siendo entre personas). Es una nota para quien vaya a comprar.

**Regla nueva** (rama en `groups/{gid}/members/{memberUid}`):

```
allow update: if signedIn() && uid() == memberUid
  && changedKeys().hasOnly(['avoid'])
  && request.resource.data.avoid is list
  && request.resource.data.avoid.size() <= 20
  && evitarEntradasValidas(request.resource.data.avoid);   // helper: cada una string 1..40
```

**UI:** en la ficha de miembro (B) y, para editarla, en el mismo sitio con un botón «Editar» visible
solo para su dueño; en Ajustes no, porque Ajustes es del grupo.

## B. La ficha de miembro: una ruta, no un modal

`#/g/<id>/m/<uid>` — botón de atrás del navegador y una flecha en la cabecera. Se entra desde:

- un icono junto al título de la pestaña de deseos (donde el dueño lo pidió), que abre **mi** ficha;
- tocar la tarjeta de cualquier miembro en la pestaña, que abre la suya.

Contenido, en este orden:

1. **cabecera**: nombre, rol, y el botón de editar si es tu ficha;
2. **lista negra**: chips; en la ficha ajena, solo lectura; vacía = «no ha apuntado nada»;
3. **sus deseos**: los suyos y los que otros han añadido para esa persona (hoy separados en dos
   bloques de la pestaña; en la ficha van juntos, que es lo que pidió el dueño), cada uno con su
   estado, su prioridad y quién lo añadió;
4. **filtros** y **orden**, en una fila que no ocupa media pantalla.

| Filtro | Valores | Nota |
|---|---|---|
| categoría | las que existan en esa lista | multi-selección |
| precio | rango mín–máx | solo si el dinero está activo |
| estado | disponible / reservado / comprado | **solo para quien puede leer el estado** (el destinatario no: `firestore.rules:415`) |
| prioridad | 1–5, multi-selección | nuevo campo (C) |
| quién lo añadió | todos / solo los de esa persona / solo los de otros | lectura directa de `createdByUid` |

| Orden | Por |
|---|---|
| precio | ascendente y descendente |
| prioridad | 5 → 1 por defecto |
| recientes | `createdAt` descendente |
| alfabético | título |

El filtro y el orden son **de la ficha**, no de la pestaña: la pestaña sigue siendo el resumen del
grupo y no debe recordar estado entre visitas. Se guardan en memoria de la vista, no en Firestore.

## C. Prioridad 1–5

Campo nuevo en la cara del deseo: `priority: number | null` (null = sin prioridad, que es distinto de
1). Se elige al crear y se puede cambiar al editar.

- **Quién la ve:** todo el que lee el deseo, el destinatario incluido. Es una declaración de la
  persona sobre lo que quiere, no información de la compra.
- **Reglas:** la creación no necesita cambios (la cara no tiene whitelist de campos); la **edición sí**:
  hay que añadir `priority` a los dos `changedKeys().hasOnly([...])` de la cara
  (`firestore.rules:429` y `:612`) y validar el rango (`priority == null || (priority is int &&
  priority >= 1 && priority <= 5)`). Un caso nuevo en `verify-rules.mjs` por cada puerta: 5 pasa, 6 y
  `'alta'` no.
- **UI:** un selector de cinco puntos en la hoja de añadir/editar, la prioridad en la tarjeta como
  cinco marcas, y el filtro/orden de B.

## D. Ideas con visibilidad elegida: pública al grupo, secreta o para quien su autor marque

**El problema, con el axioma del proyecto delante:** Firestore autoriza **por documento** y rechaza
una *consulta* entera si un solo candidato no pasa la regla (`firestore.rules:374-379`, el comentario
que costó la separación de `wishes` y `recipientWishes`). Un listado sin filtro de visibilidad no
puede contener, por tanto, documentos que uno de los que listan no puede leer.

**Lo que pidió el dueño (2026-12-13, esta conversación):** que una idea añadida a la lista de otra
persona pueda ser **pública** para el grupo (como hoy), **secreta** —solo su autor— o visible para
**los miembros que su autor marque**; que se elija al crearla, que se pueda **cambiar después** y que
se conserve quién la creó. Y todo «de la misma lista, con un `type`».

**Qué parte de eso puede ser un campo, comprobado:**

| Lo que pide | ¿Campo en la misma colección? | Por qué |
|---|---|---|
| que el **destinatario** no la vea | **no** | ese eje ya está en la ruta: `recipientWishes/{rid}/surprises` existe porque un documento que el destinatario no puede leer rompe su listado entero (`src/lib/wishes.ts:339-346`) |
| que **otros compradores** no la vean | **sí** | una lista de uids sí es demostrable desde la consulta —`where('viewerUids','array-contains', uid())`— igual que `uid() in resource.data.memberUids` en la regla de `groups/{gid}`, que ya funciona en producción |
| cambiar la visibilidad después | **sí, con un lote** | se crea en la ruta de destino y se borra de la de origen en el mismo `writeBatch`; `createdByUid` se copia, así que el autor no se pierde |

**Decisión:** la **clase** de visibilidad sigue siendo la ruta —`surprises` para lo que ve todo el
grupo, `ideas` para lo restringido— y la **lista de quién** es un campo `viewerUids` del documento
restringido. «Solo yo» deja de ser un caso aparte: es la lista con un único uid. El documento lleva
además `type: 'idea'`, que es el discriminante del contenido (lo pidió el dueño y evita inventar una
colección por cada idea nueva), pero **no** la visibilidad: un campo de visibilidad no puede decidir
quién lee un documento; solo la consulta puede.

```
groups/{gid}/recipientWishes/{rid}/ideas/{ideaId}
  { recipientUid: rid, createdByUid: uid, type: 'idea',
    viewerUids: [uid, ...],                 // autor + quien elija; nunca el destinatario
    title, description, category, url, imageUrl, storeName, priority, createdAt }
```

- **lectura:** `isMember(gid) && uid() != rid && uid() in resource.data.viewerUids`. La primera parte
  es redundante con la lista (el destinatario no está en ella) y se queda: una condición de más no
  cuesta nada, y una lista mal escrita no debe abrir la caja.
- **escritura:** la crea, la edita y la borra su autor, `viewerUids` incluido. Un admin puede
  **borrarla sin leerla** (la regla le da `delete`, no `read`): D3 sigue en pie.
- **listado:** `where('viewerUids','array-contains', uid())` sobre cada bucket ajeno, junto al de
  `surprises` que ya existe (`src/data/wishes.ts:183-191`). Es la forma que la regla del grupo usa, y
  por eso Firestore la puede demostrar.
- **cambio de visibilidad:** un selector de tres posiciones, al crear y al editar; cambiar de clase
  es un `writeBatch` que crea en la ruta de destino y borra en la de origen **con el mismo id**.
- **UI:** al añadir un deseo a la lista de otra persona, «¿Quién puede verlo?» con tres opciones
  (público al grupo · solo yo · solo estas personas, con la lista de miembros). Una idea restringida
  se pinta con un candado, y en la ficha del destinatario solo la ve quien puede leerla.
- **`strict_list` + sorpresas:** hoy el modo cierra las sorpresas del todo
  (`firestore.rules:691-694`). Se abre **solo para lo restringido** (`type: 'idea'`): una idea
  restringida no aparece nunca en la lista del destinatario, así que «no me toques la lista, pero
  sorpréndeme» es coherente con lo que el modo promete.

**Lo que cuesta:** una ruta nueva con **una sola rama de reglas** (la cara), 6+ casos en
`verify-rules.mjs`, el selector en la hoja de añadir y un `writeBatch` para mover. **Sin migración de
datos**: la ruta nace vacía, así que ningún deseo existente puede desaparecer de un listado.

**Sin `private/state` en una idea, y es una decisión, no un olvido.** Una idea es una propuesta: no
se reserva, no se compra y no lleva precio, así que no tiene espacio de comprador. Lo que sí tiene es
un camino para dejar de ser idea: **moverla a `surprises`** (el selector, «todos menos esa persona»),
y ese movimiento es el que le crea el `private/state` con su precio y sus compradores. Copiar la
máquina de estados de una sorpresa (~150 líneas de reglas con su techo de expresiones) para un
documento que nadie puede reservar sería código muerto con permisos que hay que mantener.

**La alternativa que se descarta, con el número delante:** poner `visibility` en `surprises` y
filtrar. Cada bucket ajeno pasaría de **una** consulta a **dos** (`type == 'surprise'` +
`viewerUids array-contains uid()`) —el doble de listeners por miembro en un grupo de N— y exigiría
reescribir cada documento existente **antes** de desplegar el cliente, o todos se caerían de la
pantalla con un `where` que ya no los alcanza. No es imposible; es más caro y más frágil que una ruta
hermana, y el riesgo cae sobre datos que ya existen.

## Decisiones (recomendación, para que el dueño confirme o corrija)
| # | Pregunta | Recomendación |
|---|---|---|
| D1 | ¿La lista negra la ve el propio destinatario? | **Sí.** Es su ficha; ocultársela sería absurdo. La ve todo el grupo, incluido él. |
| D2 | ¿La prioridad la ve el destinatario? | **Sí**, es su deseo y le sirve para ordenar lo que quiere. |
| D3 | ¿Un admin puede ver una idea restringida? | **No.** Si hay que moderar una, se borra sin leerla; abrir la puerta a un admin rompe la promesa del modo privado. |
| D4 | ¿Se puede cambiar la visibilidad de una idea después de crearla? | **Sí** (dueño, 2026-12-13): el selector es editable y el cambio es un lote que crea en la ruta de destino y borra en la de origen. `createdByUid` se conserva. |
| D5 | ¿La lista negra se puede editar desde Ajustes? | **No**, solo desde la propia ficha: Ajustes es del grupo. |
| D6 | ¿La pestaña de deseos mantiene sus dos bloques? | **Sí.** La ficha es el detalle; la pestaña sigue siendo el resumen del grupo. |
| D7 | ¿`strict_list` (lista cerrada) y la lista negra chocan? | **No.** La lista negra la escribe su dueño; `strict_list` solo impide que otros añadan deseos. Y las ideas restringidas sí caben en `strict_list`: no aparecen nunca en la lista del destinatario (D9). |
| D8 | ¿Una idea restringida cuenta para los topes y el presupuesto? | **No**, y no puede: no tiene estado ni precio. Cuenta en cuanto su autor la publica al grupo, que es cuando pasa a `surprises` y nace su espacio de comprador. |
| D9 | ¿`strict_list` permite sorpresas? | **Solo restringidas.** Hoy el modo las cierra todas; se abre para `type: 'idea'` porque no tocan la lista de nadie. Una sorpresa «pública» sigue fuera. |

## Plan por fases (cada una con su tarjeta)

| Tarjeta | Alcance | Aceptación |
|---|---|---|
| **T59** lista negra | campo `avoid`, rama de regla, chips en la ficha, edición del dueño, 3 casos de reglas | un miembro guarda 3 términos; otro los lee; 21 términos y 41 caracteres se rechazan |
| **T60** prioridad 1–5 | campo, dos whitelists de reglas + rango, selector, marca en la tarjeta, casos | prioridad 5 se guarda y se pinta; 6 y `'alta'` se rechazan |
| **T61** ficha de miembro | ruta `#/g/<id>/m/<uid>`, icono y entrada desde la tarjeta, filtros y órdenes, botón atrás | con 8 deseos de 3 categorías, filtrar por una deja los suyos; ordenar por precio ordena; el destinatario no ve el filtro de estado |
| **T74** ideas con visibilidad elegida | ruta `ideas` con `viewerUids` y `type`, una rama de reglas (lectura por lista, escritura del autor), selector de tres opciones al añadir y al editar, lote de cambio de visibilidad, candado, apertura de `strict_list` para lo restringido, 6+ casos | el autor y los que marcó leen y listan la idea; el destinatario y el resto no la leen ni la listan; cambiar de «solo yo» a «público» la mueve sin perder autor; el listado del grupo no se rompe |

Orden de construcción: T59 y T60 pueden ir en paralelo (no se tocan); T61 necesita las dos; T74 va
después de T61 porque la ficha es donde se ve el candado. T74 **sustituye a T62**: la ruta es la
misma, con `viewerUids` en vez de «solo el autor», así que «solo yo» pasa a ser la lista de un uid
en vez de una tarjeta aparte. (El registro llevó el número T74: T69–T73 son las finanzas.)

## Respuestas del dueño (2026-12-13, primera pasada)

- **D3 resuelta:** un admin **no** puede leer las ideas «solo yo». Su autoridad es la regla del grupo
  y sus miembros; sobre los deseos es un miembro más. La regla lo deja así sin ninguna excepción.
- **D4 cambia, y a mejor:** el autor **sí** puede convertir una idea privada en un deseo compartido
  (y al revés). No es un campo: es **mover el documento** — se crea en la ruta de destino y se borra
  de la de origen en el mismo lote. Eso es lo que impide que la visibilidad sea un dato que pueda
  mentir.
- **«Misma tabla con un `type`»: sí al `type`, no a una sola ruta.** El campo `type` entra en cada
  documento para no volver a inventar una colección cuando aparezca otro tipo de idea. La
  **visibilidad** no puede ser un campo de la misma colección, por dos razones medidas, no de
  estilo: (1) Firestore decide una *consulta* entera, no documento a documento, así que un listado
  sin filtro de visibilidad moriría con `permission-denied` en cuanto existiera una idea privada; y
  (2) los documentos escritos **antes** de ese campo no llevarían `visibility`, de modo que un
  `where('visibility','==','group')` los dejaría fuera del listado: desaparecerían de la pantalla
  sin que nadie los hubiera borrado. Por eso la clase de visibilidad es la **ruta** (`surprises`
  para lo que ve el grupo, `ideas` para lo restringido) y el `type` es el discriminante dentro de
  cada una. Actualizado el 2026-12-13: dentro de `ideas`, **quién** la lee es el campo `viewerUids`
  («solo yo» = una lista de un uid), y el selector se puede cambiar después — ver el final de §D.

## Respuestas del dueño (2026-12-13, segunda pasada)

- **La visibilidad se elige y se cambia.** Al añadir un deseo a la lista de otra persona: público al
  grupo, solo yo, o solo los miembros que marque. El autor siempre puede cambiarla después, y quién
  la creó se conserva.
- **«Misma lista, un `type`»: el `type` sí; la visibilidad como campo, no.** Una lista de uids sí se
  puede demostrar desde la consulta y por eso vive en el documento (`viewerUids`); lo que no puede
  ser un campo es lo que decide **quién lee** un documento, ni el eje del destinatario, que sigue
  siendo la ruta. Detalle y los dos números que lo sostienen, en §D.
- **`strict_list` + sorpresas restringidas: sí.** «No me toques la lista, pero sorpréndeme» es la
  combinación que pidió; la sorpresa restringida no aparece nunca en la lista del destinatario.
