# Presets, sistema de regalo y amigo invisible por equipos

Propuesta de diseño · **2026-12-20** · estado: **parcialmente construida** (la configuración de
preset y sistema de regalo ya está; el amigo invisible por equipos y «uno a todos» quedan
pendientes de confirmar).

## 1. El problema

Hasta ahora `settings.mode` mezclaba dos cosas:

- el **preset** (Amigo invisible, Reyes, Bote de cumpleaños, Bolsa ciega, Personalizado), que es
  un punto de partida con unos valores por defecto; y
- el **sistema de regalo** (`settings.topology`: quién regala a quién), que no se veía en la
  pantalla de reglas y solo se deducía del preset.

Eso dejaba tres incoherencias visibles:

1. Un Amigo invisible (uno a uno) permitía activar «Regalos conjuntos» y «Compradores por
   regalo», pero en uno a uno solo la persona asignada puede ver la lista del destinatario y
   comprarla: nadie más puede unirse. Era un interruptor muerto que además ofrecía «comprar en
   conjunto» en la ficha.
2. La pantalla de **Subgrupos y asociaciones** solo aparecía en `directed`, así que un Amigo
   invisible no podía agrupar personas (parejas, tríos) ni coordinar una compra entre ellas.
3. Faltaba un sistema «uno a todos» explícito.

## 2. Qué se ha construido ya

- **Preset**: chips con los cinco presets (Amigo invisible, Regalo de Reyes, Bote de
  cumpleaños, Bolsa ciega, Personalizado). Elegir uno carga su estructura (sistema de regalo,
  regalos por persona, equipos, coordinación, modo de lista) y **conserva los importes** que el
  grupo ya había escrito.
- **Sistema de regalo** (`settings.topology`) visible y editable: Uno a uno, Todos a todos,
  Todos a uno, Personalizado (dirigido) y Sin reparto (bolsa ciega). El preset fija el sistema
  y lo explica en pantalla; **si se elige otro sistema, el preset pasa a Personalizado**
  (`applyPreset` / `changeGiftSystem` en `src/lib/settings.ts`).
- **Uno a uno coherente**: en `topology === 'one_to_one'` el cliente fuerza
  `allowCollaborations = false`, `maxCollaboratorsPerGift = 1`, `enableCoordination = false`
  y `allowSecretAliases = false` (también al leer reglas guardadas). En la pantalla, «Regalos
  conjuntos» y la sala de coordinación salen desactivados con el motivo, y desaparece la
  tarjeta de compradores por regalo. La ficha del deseo deja de ofrecer «comprar con más
  gente»; reservar/comprado sigue sirviendo a la persona asignada para llevar su propia cuenta
  (con `maxGifts = 1`, ya no puede coger dos regalos).

## 3. Amigo invisible por equipos (propuesta, pendiente de confirmar)

**Idea.** Si el grupo activa «regalos en conjunto» dentro de un Amigo invisible, el sorteo
pasa a ser **por equipos**: el admin reparte a las personas en parejas/tríos (o del tamaño que
quiera) y el sorteo empareja equipos, no individuos. Cada equipo coordina su regalo en su sala
común.

**Reglas propuestas** (las respuestas recomendadas que quedaron sin contestar):

| Punto | Propuesta |
|---|---|
| Tamaño de equipo | Libre; un equipo no puede quedar vacío. Los miembros sin equipo bloquean el sorteo con aviso. |
| Unidades del sorteo | Equipos. El sorteo es un ciclo entre equipos (cada equipo regala a otro y recibe de otro). |
| Mínimo de equipos | **3**. Con 2 el intercambio es A↔B y todos saben a quién dan y de quién reciben: se avisa y se pide otro reparto. |
| Qué regala un equipo | Un regalo para **cada miembro** del equipo que le toca; el coste se reparte entre los miembros del equipo que regala (modo cartera o equitativo, como en `spendMode`). |
| Listas | Cada persona mantiene su lista. Todos los miembros de un equipo ven las listas de todos los miembros del equipo asignado (y solo las de ellos). |
| Compra | La ficha del deseo se comporta como en Reyes: reserva compartida entre los miembros del equipo, comentarios y sala común del equipo. |
| Exclusiones | Vetos **entre equipos** (se traducen a todos los pares de uids de ambos equipos), con la misma regla de «cada equipo necesita al menos dos equipos posibles». |
| Sorteo / reparto | Se reutiliza el motor de asociaciones (`src/lib/associations.ts`, `drawAssociations` con `targetsPerGiver = 1`, ciclo cerrado) sobre los ids de equipo; el resultado se guarda como `assignments` uid→uids (cada miembro del equipo emisor apunta a todos los del receptor) para que las reglas de deseos y precios actuales sigan valiendo sin tocarlas. |

**Datos nuevos necesarios:** `groups/{gid}/teams` ya existe
(`{name, memberUids, spendMode}`), y `assignments` ya es un mapa uid → lista de uids. Falta un
campo de reglas/ajustes que distinga «sorteo por equipos» (por ejemplo
`settings.participantUnit = 'subgroup'` con un `teams` unido a `enableAssociations`), la
pantalla de equipos fuera de `directed`, y la adaptación de `drawGate`/`audience` para que el
destinatario sea todo el equipo cuando toca. Antes de las reglas hay que comprobar el techo de
1.000 expresiones del documento `groups/{gid}` (ver `docs/TASKS.md`, T83).

## 4. «Uno a todos» (propuesta, pendiente de confirmar)

Se interpreta como **una persona (la elige el admin) regala a todas las demás**. No existe hoy
en el modelo: `Topology` solo tiene `one_to_one`, `all_to_all`, `many_to_one`, `directed` y
`unassigned`. Opciones:

- añadir `one_to_many` a `Topology` y a `settingsValid` de `firestore.rules`, con el emisor
  guardado en `assignments` (él → todos los demás) y sin sorteo; o
- dejarlo como caso de **Personalizado (dirigido)** con relaciones manuales, sin topology
  nuevo.

Recomendación: la segunda mientras «uno a todos» no se use en la práctica; si se quiere como
sistema de primera clase, hacer la primera y cubrir lectura de listas, precios y gastos en
`audience.ts`, `expenses.ts` y `visibleTabs`.

## 5. Preguntas abiertas para el dueño

1. ¿El amigo invisible por equipos entra cuando se activa «regalos en conjunto» en Amigo
   invisible (propuesta), o como preset/sistema aparte?
2. ¿Equipo regala un regalo a cada miembro del equipo asignado (propuesta) o un único regalo
   colectivo por equipo?
3. ¿Vale con 2 equipos o mínimo 3?
4. ¿«Uno a todos» es una persona elegida por el admin regalando a todas (propuesta) o se cubre
   con Personalizado?
5. En uno a uno, ¿se deja reservar/comprado como seguimiento personal (propuesta) o se quita
   del todo el estado reservado?
