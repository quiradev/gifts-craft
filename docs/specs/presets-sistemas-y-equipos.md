# Presets, sistema de regalo y amigo invisible por colectivos

Especificación y estado · **2026-12-20** · **construido** (salvo «uno a todos» como sistema de
primera clase, que se cubre con Personalizado dirigido).

## 1. Vocabulario (el mismo en toda la app)

| Término | Qué es |
|---|---|
| **Preset** | Punto de partida con nombre: Amigo invisible, Regalo de Reyes, Bote de cumpleaños, Bolsa ciega, Personalizado. Fija la estructura. |
| **Sistema de regalo** | Quién regala a quién (`settings.topology`): Uno a uno, Todos a todos, Todos a uno, Personalizado (dirigido), Sin reparto (bolsa ciega). |
| **Colectivo** | Grupo de personas que actúan como una unidad en el sorteo (`groups/{gid}/teams`). Es el antiguo «subgrupo/equipo»; en la interfaz se llama **colectivo** en todas partes (sustituido también en las claves de textos de «subgrupo»). |
| **Asociación** | Enlace dirigido entre colectivos (solo en Personalizado dirigido). |
| **Regalos colectivos** | Interruptor de la configuración. En Amigo invisible (uno a uno) activa el **amigo invisible por colectivos**. En otros sistemas permite compartir el coste de un regalo. |

## 2. Preset y sistema de regalo (construido)

- El preset fija el sistema de regalo y el resto de la estructura; **conserva los importes** que
  el grupo ya escribió (`applyPreset`).
- El **sistema de regalo** se ve y se elige en la pantalla de reglas. Si el preset no es
  Personalizado, se muestra como fijado por el preset; **elegir otro sistema convierte el preset
  en Personalizado** (`changeGiftSystem`).
- En uno a uno sin regalos colectivos: `allowCollaborations=false`, `maxCollaboratorsPerGift=1`,
  sin sala de coordinación ni alias, `maxGifts=1` (forzado también al leer configuraciones
  antiguas guardadas).
- **«Uno a todos»** (una persona regala a todas las demás) **no** es un sistema aparte: hoy se
  cubre con **Personalizado (dirigido)** y relaciones manuales. «Todos a uno» sí es un sistema
  (bote común, preset Bote de cumpleaños). Si se quiere «uno a todos» como sistema de primera
  clase haría falta un `topology` nuevo con emisor fijo.

## 3. Amigo invisible por colectivos (construido)

Se activa con **Regalos colectivos** en un grupo uno a uno (`settings.participantUnit = 'subgroup'`).
En la pantalla de reglas aparece **«Qué regala cada colectivo»** con dos opciones:

1. **Uno a uno entre colectivos** (`teamGiftMode = 'per_member'`, por defecto): primero se
   emparejan los colectivos; dentro de cada pareja cada persona regala a una persona concreta del
   colectivo asignado y ve solo su lista. Si el emisor tiene más gente que el destino, varias
   personas regalan a la misma; si tiene menos, alguna persona cubre a más de una para que todos
   reciban. La sala del colectivo (solo sus miembros) sirve para coordinarse.
2. **Un regalo para todo el colectivo** (`teamGiftMode = 'collective'`, bolsa ciega): un solo
   regalo para todo el colectivo asignado; sus listas sirven de ideas y el coste se reparte entre
   los miembros del colectivo emisor. Todos los miembros del emisor ven todas las listas del
   destino.

**Reglas del reparto** (en `DrawTab` y `lib/draw.ts`):

- El admin crea los colectivos (parejas, tríos…) y reparte a **todos** los miembros: cada uno en
  exactamente un colectivo; ningún colectivo vacío.
- **Mínimo 3 colectivos**: con 2, cada colectivo tendría una única pareja posible (A↔B) y el
  sorteo dejaría de ser aleatorio: sería elegir la pareja. La interfaz lo explica en la tarjeta
  y deshabilita el botón hasta que haya 3.
- El sorteo empareja **colectivos** en un ciclo (`drawTeamAssignments`); las exclusiones entre
  personas se traducen a exclusiones entre sus colectivos.
- La asignación de cada miembro apunta a todos los miembros del colectivo que le tocó a su
  colectivo; así las reglas de visibilidad de listas y de compra siguen valiendo tal cual.
- La revelación, la tarjeta «Tu asignación» y la lista de deseos hablan de colectivos: la pestaña Deseos abre con una tarjeta «Tu colectivo → Regaláis a …» en los dos modos, agrupa las listas del colectivo asignado bajo su nombre y etiqueta a cada persona con su colectivo; la revelación dice «Tu colectivo regala a …» y si toca un regalo por miembro o un present.

## 4. El sorteo es secreto también para el creador y los admins (construido)

- Las asignaciones **no viven en el documento del grupo** (que lee cualquier miembro), sino en
  `groups/{gid}/assignments/{giverUid}`.
- Reglas: **solo el destinatario (el que regala) lee su documento**; crear/actualizar/borrar es
  de admins/creador (quien sortea), pero **leer las de otros no**. Ni el creador ni un admin
  pueden leer la asignación de otro. Verificado en `verify-rules` (incluye que un admin no
  puede leer la de otro miembro y que el dueño no puede leer la de nadie más que la suya).
- La tabla «Tabla completa (solo admins)» desaparece de la interfaz.
- `assignmentsId` en el grupo ata las asignaciones al sorteo vigente: un sorteo nuevo o la
  salida de un miembro lo vacía y las asignaciones viejas quedan invalidadas sin tocarlas.
- Límite honesto: sin backend, el navegador de quien pulsa «Hacer el sorteo» calcula el
  emparejamiento; lo que garantizan el diseño y las reglas es que después **no** se puede
  consultar quién regala a quién desde la app ni por la API (cada uno ve solo lo suyo).

## 5. Pendiente de decisión

Nada bloqueante. Si algún grupo quiere un sistema «uno a todos» con emisor fijo, se decide si se
añade `one_to_many` a `Topology` o se sigue cubriendo con Personalizado dirigido.
