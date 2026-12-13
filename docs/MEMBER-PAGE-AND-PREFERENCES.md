# Lista negra, ficha de miembro y quién ve cada idea

Versión 0.1 · 2026-12-13 · **Decidido por el dueño en esta conversación, pendiente de construir.**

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

## D. «Solo yo»: una idea privada para el resto de compradores

Esto es lo que más toca el modelo, y por eso va aparte.

**El problema, con el axioma del proyecto delante:** Firestore autoriza **por documento** y rechaza
una *consulta* entera si un solo candidato no pasa la regla (`firestore.rules:374-379`, el comentario
que costó la separación de `wishes` y `recipientWishes`). Por eso **no vale** añadir
`audience: 'author'` a la colección actual: el listado de la pestaña incluiría esa idea, la regla la
negaría, y la lista entera se caería con `permission-denied` para todo el mundo.

**Propuesta:** una ruta propia, hermana de `surprises`:

```
groups/{gid}/recipientWishes/{rid}/ideas/{ideaId}
  { recipientUid: rid, createdByUid: uid, visibility: 'author', priority, ... }
```

- **lectura:** `isMember(gid) && uid() == resource.data.createdByUid` — el autor y nadie más. Ni el
  destinatario (que no debe saber qué le van a regalar), ni los otros compradores (que es el punto),
  ni un admin (moderaría a ciegas; se decide así, ver «Decisiones»).
- **escritura:** el autor crea su idea y la edita; borrarla también él.
- **su estado de compra** (`private/state`) hereda la misma regla: solo el autor.
- **listado:** el autor la pide con `where('createdByUid','==', uid())`, que es una condición que la
  regla puede probar; nadie más la pide, y nadie más la ve.
- **UI:** al añadir a la lista de otra persona, una casilla **«Solo yo (los demás compradores no la
  verán)»**, apagada por defecto, con una línea que explique qué significa. Una idea privada se pinta
  con un candado en la ficha del destinatario **para su autor**, y no existe para los demás.

Coste real: ruta nueva + dos ramas de reglas (cara y estado) + 6 casos en `verify-rules.mjs` +
la hoja de añadir con una casilla más. Es la tarjeta más grande de las cuatro, y la única que puede
dejar un grupo sin ver algo que ya existe si se despliega mal; va la última.

## Decisiones (recomendación, para que el dueño confirme o corrija)
| # | Pregunta | Recomendación |
|---|---|---|
| D1 | ¿La lista negra la ve el propio destinatario? | **Sí.** Es su ficha; ocultársela sería absurdo. La ve todo el grupo, incluido él. |
| D2 | ¿La prioridad la ve el destinatario? | **Sí**, es su deseo y le sirve para ordenar lo que quiere. |
| D3 | ¿Un admin puede ver las ideas «solo yo»? | **No.** Si hay que moderar una, se borra sin leerla; abrir la puerta a un admin rompe la promesa del modo privado. |
| D4 | ¿Se puede cambiar la visibilidad de una idea después de crearla? | **No** de momento: se elige al crearla. Cambiarla obligaría a mover el documento entre rutas (`wishes` ↔ `ideas`) y a reescribir su estado. |
| D5 | ¿La lista negra se puede editar desde Ajustes? | **No**, solo desde la propia ficha: Ajustes es del grupo. |
| D6 | ¿La pestaña de deseos mantiene sus dos bloques? | **Sí.** La ficha es el detalle; la pestaña sigue siendo el resumen del grupo. |
| D7 | ¿`strict_list` (lista cerrada) y la lista negra chocan? | **No.** La lista negra la escribe su dueño; `strict_list` solo impide que otros añadan deseos. |
| D8 | ¿Una idea privada cuenta para los topes y el presupuesto? | **Sí**, igual que cualquier otra: su `private/state` es el mismo y `projectBudget` la ve el autor. |

## Plan por fases (cada una con su tarjeta)

| Tarjeta | Alcance | Aceptación |
|---|---|---|
| **T59** lista negra | campo `avoid`, rama de regla, chips en la ficha, edición del dueño, 3 casos de reglas | un miembro guarda 3 términos; otro los lee; 21 términos y 41 caracteres se rechazan |
| **T60** prioridad 1–5 | campo, dos whitelists de reglas + rango, selector, marca en la tarjeta, casos | prioridad 5 se guarda y se pinta; 6 y `'alta'` se rechazan |
| **T61** ficha de miembro | ruta `#/g/<id>/m/<uid>`, icono y entrada desde la tarjeta, filtros y órdenes, botón atrás | con 8 deseos de 3 categorías, filtrar por una deja los suyos; ordenar por precio ordena; el destinatario no ve el filtro de estado |
| **T62** ideas «solo yo» | ruta nueva, ramas de cara y estado, casilla al añadir, candado en la ficha, 6 casos | el autor ve y edita su idea; el otro comprador y el destinatario no la leen ni la listan; el listado del grupo no se rompe |

Orden de construcción: T59 y T60 pueden ir en paralelo (no se tocan); T61 necesita las dos; T62 va
después de T61 porque la ficha es donde se ve el candado.

## Respuestas del dueño (2026-12-13, esta conversación)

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
  para lo que ve el grupo, `ideas` para lo que solo ve su autor) y el `type` es el discriminante
  dentro de cada una.
