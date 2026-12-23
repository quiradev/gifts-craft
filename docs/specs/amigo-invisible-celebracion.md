# Sorteo de Amigo Invisible y Entrega de Regalos en Vivo — Prompt de Implementación

**Estado:** fase 1 y parte de la fase 2 construidas y commiteadas en `main` (2026-12-23, T105/T106), pendientes de revisión del dueño y despliegue; la bitácora y lo pendiente están abajo y en TASKS T105/T106. **Material de referencia:**

* Preview interactiva del diseño y de la lógica: `labs/giftscraft-preview-interactiva.html` (archivo estático, datos ficticios, sin Firebase).
* Antes de codificar, leer en el repo: `DESIGN.md` (paleta y tipografía), `docs/MODES-AND-VISIBILITY.md`, `docs/DATA-MODEL.md`, `docs/GIFT-REVEAL-MODE.md` (el modo «abrir regalos» ya especificado para T65–T67) y `firestore.rules`.

**Lo que cubre:** el sorteo de Amigo Invisible con animación y persistencia por usuario, y la ceremonia de entrega en vivo, en los modos **Regalo de Reyes / Todos a todos** y **Amigo Invisible**.

---

## 0. Bitácora de implementación (2026-12-23)

Hecho en `main` (T105/T106):
- [x] Documento único `groups/{gid}/state/ceremony` con un listener y reglas propias; subdocs privados `private/{giftId}` (autor/título, `revealed`).
- [x] Tarjeta en Miembros para iniciar (cualquier miembro, gestor = quien inicia, elige abridor); en AI fija el número de regalos.
- [x] Pestaña Entrega siempre disponible: en directo con punto verde y tarjetas «Abriendo regalos» en Tus grupos; en reposo con fecha/hora y «Todavía no está iniciada».
- [x] Vistas gestor / abridor / espectador; abrir/desmarcar, añadir regalo, cambiar abridor, pasar gestión, finalizar, barra de progreso a ancho completo y contador centrado.
- [x] Siguiente turno: elegir a mano o ruleta al azar; `playedUids` persistido, marca «Ya ha abierto» y ruleta excluye a los ya abiertos; confeti desde el botón al elegir a mano o acertar.
- [x] Reyes: autor/título privados, veredicto Acertado/Fallado con nombre real. AI: sin títulos ni autores, contador, apuesta final y veredicto del regalante.
- [x] Al cerrar: «Regalos revelados» en Deseos; archivo de grupo base (flag, badge, botón, bloqueo de ceremonia activa).
- [x] Modo de entrega explícito en Configuración con confirmación que cierra la ceremonia activa; fecha de apertura en Configuración y recordatorio compacto en Deseos (≤2 días) con «Ver más información».
- [x] Mensajes de error sin jerga de Firebase/Firestore; 402 tests, `tsc` y build verdes.

Pendiente según la planificación:
- [x] Congelar escrituras de un grupo archivado en `firestore.rules` (`writableGroup(gid)` en las ramas de creación/actualización de todas las colecciones del grupo; solo el owner/admin puede desarchivar y borrar el grupo).
- [x] Endurecer reglas: apuestas y veredictos viven en mapas `guesses`/`verdicts`; un miembro que solo mira solo puede tocar esos mapas y la apuesta final, nunca regalos, turno, gestor ni modo; el abridor puede abrir y pasar turno pero no cerrar ni cambiar gestor/modo.
- [x] Casos nuevos en `scripts/verify-rules.mjs` (ceremonia, `private/{giftId}`, `playedUids`, `drawSeen`, archivado) y suite completa pasada en el emulador: **306/306**.
- [x] Fidelidad a la preview: tarjeta «Tocar para abrir» con confeti al pulsar, `drawSeen/{uid}` en Firestore (con respaldo local) y tarjeta «Tu sorteo» en Miembros con badge de versión; icono de la app siempre el cubo final con lazo (cabecera, carga, PWA y favicon).
- [x] Fase 3 parcial: en amigo invisible con dos personas el gestor entra como siguiente abridor cuando no queda nadie más.
- [x] Fase 3: borrado definitivo de grupos archivados con el flujo de borrar grupo del owner/admin (las ramas de borrado no se congelan para que el borrado funcione).
- [ ] Despliegue de reglas y app (cuando lo pida el dueño); notificaciones push descartadas de momento por el dueño.

---

## 1. Sistema de Diseño y Estética (Obligatorio)

Mantén total fidelidad visual con la interfaz actual de GiftsCraft:

* **Paleta de colores:**
  * Fondo general (`gcBg`): `#F9F6F0`
  * Tarjetas (`gcCard`): `#FFFFFF` con borde `1px solid #E8E2D8` y `border-radius: 16px`
  * Primario / Acción (`gcPrimary`): `#C13A1F` (soft: `#FCEEEB`)
  * Oscuro / Contraste (`gcDark`): `#111B21`
  * Éxito / En directo (`gcSuccess`): `#1E7F5C` (soft: `#EAF5F0`)
  * Texto secundario (`gcMuted`): `#6B655D`
  * Etiquetas / Tags (`gcTag`): `#F3EFEA`
* **Tipografía:** `Inter` para interfaz y `JetBrains Mono` para códigos de invitación, versiones, contadores y precios.
* **Iconografía:** Iconos SVG minimalistas de trazo fino (`stroke-width="1.8"`, `stroke-linecap="round"`, `stroke-linejoin="round"`). Sin emojis en la UI principal.

---

## 2. Arquitectura de Datos en Firebase Firestore (Optimización Capa Gratuita)

**REGLA DE ORO:** No uses `onSnapshot` escuchando subcolecciones completas de regalos o miembros para la entrega en vivo. El estado en tiempo real de la ceremonia se escucha con **1 único listener** sobre el documento público.

### A. Sorteo (Una sola fuente de verdad + subcolección `drawSeen`)

* **NO dupliques el reparto** en `state/draw.matches`. La única fuente de verdad es el reparto existente del ámbito (grupo o unidad): `groups/{gid}.assignments` como `Record<giverUid, string[]>` con `assignmentsDrawnAt` como timestamp y `drawVersion` como número de versión, o la futura migración B1 `groups/{gid}/assignments/{giverUid}` = `{recipientUids, drawnAt, seenAt}`.
* **Versión:** `drawVersion` es un entero en el documento del ámbito, incrementado en el mismo batch que escribe el reparto. La badge (`v1`, `v2`...) y `drawSeen.version` usan ese entero; `assignmentsDrawnAt` es solo la fecha. Sin un contador, la badge no tiene origen.
* **Motor existente (`src/lib/draw.ts`):** No uses Fisher-Yates. Mantén el motor actual de ciclo hamiltoniano con exclusiones (`drawAssignments`, `analyzeFeasibility`, `validateAssignments`), que produce 1:1.
* **Persistencia del «una vez» por usuario (cross-device):**
  * **NO uses un mapa `seenBy` dentro del documento del sorteo** (las reglas no pueden pinar claves internas de un mapa con `diff().affectedKeys()` y genera contención de escrituras).
  * Si se exige que otro dispositivo **no repita** el modal tras verlo, usa la subcolección:

    ```ts
    // groups/{gid}/drawSeen/{uid}
    {
      version: number; // = drawVersion del ámbito (entero); no el timestamp
      seenAt: Timestamp;
    }
    ```
  * Reglas: lectura por el propio `uid` (y owner para estadísticas); escritura solo *self* validando `version` actual.
  * *Alternativa más barata:* si no se exige cruzar dispositivos, mantener `localStorage` por `(grupo, assignmentsDrawnAt)` como hace `GroupView.tsx:291-305`.

### B. Entrega en Vivo / Ceremonia (1 solo listener + privacidad real)

Firestore no oculta campos: si `fromId` viaja en el documento público, cualquiera con el listener lo ve. Por eso se separa en **doc público** (escuchado con 1 `onSnapshot`) + **subdocs privados**:

```ts
// 1. Doc público (1 único listener por cliente SOLO cuando active === true)
// groups/{gid}/state/ceremony
{
  active: boolean;
  mode: 'reyes' | 'amigo_invisible';
  openerId: string;   // UID de quien abre regalos ahora
  managerId: string;  // UID de quien gestiona el turno en físico
  gifts: Array<{
    id: string;
    recipientId?: string;
    title?: string;          // En Amigo Invisible NO incluir title aquí
    opened: boolean;
    guessedById: string | null;
    correct?: boolean;       // Validado contra el subdoc privado
  }>;
  aiFinalGuessId: string | null;
  aiFinalRevealed: boolean;
  updatedAt: Timestamp;
}

// 2. Subdoc privado (legible por el autor y owner; el abridor no lo lee hoy: en AI no se muestran
//    títulos. Si se decidió mostrarlos, el abridor se suma a los lectores; la regla valida apuestas)
// groups/{gid}/state/ceremony/private/{giftId}
{
  fromId: string;
  title?: string; // En AI vive aquí para que ni gestor ni espectador lo vean
}
```

* **Optimización:**
  * Para saber si hay ceremonia sin suscribirse: una lectura inicial del doc (o un listener mínimo de un campo `active`); el cliente no puede adivinarlo.
  * Solo suscribirse con `onSnapshot` a `groups/{gid}/state/ceremony` cuando `active === true`.
  * Cuando `active === false`, **0 listeners activos** (después de esa lectura inicial).
  * Los nombres se resuelven desde caché/lectura puntual, **sin** otro listener sobre `wishes` o `members`.

---

## 3. Dónde se Ubican las Nuevas Funcionalidades

### 3.1. Pestaña **Miembros** (`members`)

No añadir una pestaña fija nueva para el sorteo. Todo se integra en la subpestaña **Miembros**:

1. **Tarjeta "Tu sorteo" (solo visible en modo `amigo_invisible`):**
   * Muestra el badge `v{drawVersion}` (entero incrementado con cada sorteo; `assignmentsDrawnAt` es la fecha).
   * Muestra el destinatario con **copy coherente**: `Te ha tocado regalar a [Nombre]` (o `Regalas a: A, B` si hubiera `N` destinatarios).
   * Botón **"Ver animación"** para volver a abrir el modal de revelación.
   * **Solo si el usuario es `CREADOR` o `ADMIN`:** atajo a la acción de sorteo. La acción vive en la superficie de configuración/draw del grupo (pestaña de draw y asociaciones), donde se calcula según la configuración: unidades/asociaciones si están activas, miembros si no. El botón de Miembros no implementa un segundo sorteo: debe llamar al mismo handler y validar la misma configuración; duplicar la casa es aceptable como atajo, no como segunda lógica. Ejecuta el motor correspondiente (`drawAssignments` para miembros, `drawAssociations` para unidades), actualiza `drawVersion`/timestamp y registra en el log. Si hay una ceremonia activa, **primero cierra la ceremonia** y advierte que todos volverán a ver la animación.
2. **Tarjeta "Entrega de regalos" (visible en `reyes` y `amigo_invisible`):**
   * Si está inactiva: botón **"Iniciar entrega de regalos"** (abre el modal para elegir libremente **¿Quién abre regalos primero?** y **¿Quién gestiona el turno?**).
   * Si está activa: fondo `bg-gcSuccessSoft/40`, borde verde suave, punto verde pulsante (`animate-live-dot`) y botón **"Entrar a la entrega en vivo"**.

### 3.2. Barra de Navegación Inferior (`bottom-nav`)

La barra ya existe en el repo (T67). Solo añadir la **4ª pestaña dinámica: "Entrega"** (icono `sparkles`):

* **Solo aparece** cuando `ceremony.active === true`.
* Muestra una **bolita verde pulsante** (`#1E7F5C`, `ring-2 ring-white`, `animate-live-dot`) en la esquina superior derecha del icono.

---

## 4. Comportamiento y Reglas por Modalidad

### 4.1. Modal Animado de Sorteo (Solo `amigo_invisible`)

Mantén la nueva UI de dos pasos de la preview e **incorpora la accesibilidad y controles de `RevealOverlay`**:

* `role="dialog"`, `aria-modal="true"`, `useFocusTrap`, cierre con tecla `Esc`, soporte para `prefers-reduced-motion`.
* **No lanzar dos diálogos a la vez:** el aviso de reglas debe esperar a que se cierre el reveal.
* **Fondo (`draw-overlay`):** `rgba(17, 27, 33, 0.72)` con `backdrop-filter: blur(6px)`.
* **Tarjeta (`draw-card`):** Fondo blanco sólido `#FFFFFF`, `border-radius: 24px`, `max-width: 300px`, sombra profunda y `overflow: visible`.
* **Paso 1 (Cerrado):**
  * Badge `SORTEO REALIZADO · V{version}`.
  * Título *"¡Ya tienes pareja!"* y subtítulo con el nombre del grupo.
  * Botón de regalo cuadrado (`112px × 112px`, fondo `#C13A1F`, icono SVG de regalo blanco) con animación `giftWiggle`.
  * Botón *"Tocar para abrir"*.
  * **IMPORTANTE:** No debe caer confeti en este paso.
* **Paso 2 (Revelado):**
  * Al pulsar el regalo o el botón, ocultar Paso 1, mostrar Paso 2 con `animate-pop-in`.
  * Disparar **una única ráfaga radial de confeti** (28 partículas) originada **desde el centro de `.draw-card`** con colores `#C13A1F`, `#1E7F5C`, `#E8A838`, `#111B21`, `#FCEEEB`. Limpiar del DOM a los `950ms`.
  * **Copy correcto (NO invertido):** Badge **`Le regalas a`** (o **`Regalas a:`** si son `N` destinatarios), avatar con iniciales y nombre. *(Nunca usar "Tu Amigo Invisible es X" si X es el destinatario).*
  * La lista de deseos **no va inline**: incluir botón **"Ver su lista"** que navega a la pestaña de deseos.
  * Botón **"Entendido"** (persiste `groups/{gid}/drawSeen/{uid}` con `{version, seenAt}`, o `localStorage` si se opta por por-dispositivo). El «una vez» se cuenta por regalador y sorteo, no por destinatario.

### 4.2. Iniciar la ceremonia

* Cualquier miembro puede iniciar una ceremonia. Solo hay **una activa por grupo**: si ya
  existe, la acción se bloquea y se muestra quién la gestiona; para empezar otra hay que cerrarla.
* El que inicia queda **gestor** de esa ceremonia y elige a quién toca abrir. El gestor no es
  el abridor (con dos personas, uno gestiona y el otro abre). El gestor registra aperturas y
  apuestas; no significa que abra todos los regalos.
* Bottom sheet con un `<select>`: **¿Quién abre regalos primero?** (cualquier miembro menos el
  gestor, sin orden forzado). Texto fijo: «Gestionarás tú el turno». Botón **"Comenzar entrega
  en vivo"** → `ceremony.active = true`, `managerId = iniciador`, `openerId = seleccionado`, y
  redirige a la pestaña **Entrega**.
* **"Cambiar turno"** lo usa el gestor (y el owner/admin) para cambiar el abridor o entregar la
  gestión a otro miembro, sin crear una segunda ceremonia. Cerrar la actual e iniciar otra es
  una acción distinta y también la puede hacer el gestor o el owner/admin.

### 4.3. Pestaña **Entrega** — Modo **Regalo de Reyes / Todos a todos**

1. **Vista del GESTOR (`user.id === ceremony.managerId`):**
   * Cabecera con estado *En directo*, botón *"Cambiar turno"* y título *"Gestionando la apertura de \[Opener\]"*.
   * Lista de regalos del receptor (`X / Y`). El gestor **sí ve los títulos**; lo que no ve es el autor.
     * **REGLA DE PRIVACIDAD (NO SPOILERS):** El gestor **NO debe ver de quién es cada regalo** mientras se abre. Mostrar *"Regalo sorpresa (autor oculto)"* (o *"Apuesta registrada: \[Nombre\]"* si ya se votó).
     * Botón toggle **"Ya lo ha abierto"** / **"Abierto"** por regalo.
     * **Registro opcional de respuesta:** Cuando un regalo está marcado como `opened === true` y aún no tiene `guessedById`, mostrar debajo una cuadrícula de candidatos (`Opcional: registrar respuesta de [Opener]`).
   * Botón **"+ Añadir regalo sorpresa no listado"** (bottom sheet para regalos físicos no apuntados en la lista de deseos).
   * Botón **"Finalizar turno de entrega"**.
2. **Vista de QUIEN ABRE (`user.id === ceremony.openerId`):**
   * Sus regalos se ven, pero **el título solo aparece cuando el regalo está `opened`**. Los
     cerrados se muestran como "Regalo aún no abierto" (sin título ni autor) con un botón
     **"Abrir"**; el abridor lo marca y el gestor también, para coordinar lo físico. Al abrir
     aparece el título y la cuadrícula *"¿Quién crees que te lo ha regalado?"*.
   * La vista del abridor cuenta **regalos abiertos** («X abiertos»), no el total; el gestor
     sigue viendo `X / Y` con el total.
   * Si no tiene apuesta: cuadrícula; al apostar (él mismo o el gestor por él) badge `Acertado` /
     `Fallado`, su apuesta y el nombre real.
3. **Vista de ESPECTADOR (resto de miembros):**
   * Muestra quién abre, quién gestiona y barra de progreso `X / Y`.
   * Lista numerada: si `opened === false` muestra *"Regalo aún sin abrir"* (`Pendiente`); si `opened === true` muestra el título (`Abierto`). Sin spoilers de comprador.

### 4.4. Pestaña **Entrega** — Modo **Amigo Invisible**

**PRIVACIDAD TOTAL:** Ni el gestor, ni el creador, ni los espectadores ven nombres de remitentes ni títulos de regalos hasta que termine la apertura y se revele.

1. **Vista del GESTOR:**
   * Contador grande `X / Y` y barra de progreso.
   * Botón **"Marcar regalo abierto en físico"** (marca el siguiente paquete pendiente como abierto).
   * Botón **"+ Añadir regalo extra en físico"**.
   * Botón **"Finalizar turno de entrega"**.
2. **Vista de QUIEN ABRE:**
   * Mientras `opened < total`: *"Sigue abriendo tus regalos"*, barra de progreso y botón secundario *"¿Ya abriste todos tus regalos? Pasar a adivinar"*.
   * Cuando `opened === total`: **Fase final** (*"¿Quién crees que ha sido tu Amigo Invisible?"*). Aquí sí es correcto "tu Amigo Invisible" porque se adivina **quién te regala a ti**.
3. **Vista de ESPECTADOR:**
   * Progreso `X / Y` en vivo con aviso de que en Amigo Invisible no se muestran regalos ni autores hasta la revelación final.

---

## 5. Criterios de Aceptación

* \[ \] El cambio entre modo `reyes` y `amigo_invisible` es una acción explícita del owner/admin con confirmación que cierra la ceremonia en curso.
* \[ \] El sorteo reutiliza `src/lib/draw.ts` y la fuente única `assignments`; no se duplica el reparto en `state/draw.matches`.
* \[ \] El modal de sorteo incluye `role="dialog"`, `aria-modal`, `useFocusTrap`, cierre con `Esc`, `prefers-reduced-motion`, copy corregido (*"Le regalas a X"*) y botón *"Ver su lista"*.
* \[ \] El confeti del sorteo **solo** estalla al pulsar *"Tocar para abrir"*, una sola vez y desde el centro de la tarjeta.
* \[ \] En `reyes`, el gestor no ve quién regaló cada objeto y puede registrar opcionalmente la apuesta de quien abre.
* \[ \] En `amigo_invisible`, ningún autor ni título viaja en el doc público de ceremonia.
* \[ \] La bolita verde pulsante aparece en la 4ª pestaña **Entrega** únicamente cuando `ceremony.active === true`.
* \[ \] Todo el tiempo real de la entrega funciona con **1 único listener** (`onSnapshot`) a `groups/{gid}/state/ceremony`.
* \[ \] Cualquier miembro puede iniciar una ceremonia; solo hay una activa por grupo; quien inicia es gestor y elige el abridor (gestor ≠ abridor).
* \[ \] Solo creador o admin ejecutan el sorteo; las exclusiones se aplican en el ámbito correspondiente.
* \[ \] El sorteo es uno por configuración: la tarjeta de Miembros y la superficie de draw/asociaciones comparten el mismo handler y no crean un segundo sorteo.
* \[ \] En Reyes, el abridor solo ve el título tras marcar un regalo abierto y su contador cuenta abiertos; el gestor ve títulos sin autores.
* \[ \] Al cerrarse la ceremonia, los regalos revelados se leen para todos (fase 2, con `revealed` en el subdoc privado o equivalente).
* \[ \] Owner/admin pueden archivar el grupo (escrituras bloqueadas, lecturas mantenidas) y solo ellos desarchivar; el borrado es fase posterior.
* \[ \] Reglas actualizadas en `firestore.rules` (ramas nuevas antes de la cadena larga) y verificadas con `scripts/verify-rules.mjs`.

---

## 6. Referencia del Estado Real en el Repo

### 6.1. Sorteo actual (no el diseño escrito B1)

* El reparto vive en `groups/{gid}.assignments` (`Record<giverUid, string[]>`) con `assignmentsDrawnAt` (`src/data/groups.ts:35-37`). Cualquier miembro lee el doc del grupo; solo owner/admin pueden reescribirlo (`firestore.rules:448, 465-470`).
* Si alguien sale o es expulsado, la regla fuerza `assignments = {}` (`:505-531, 533-552`).
* El motor plano `src/lib/draw.ts` es un ciclo hamiltoniano con exclusiones (1:1) y lo usa `DrawTab`;
  `GroupView.tsx:275` toma `assignments[viewerUid][0]`. Para unidades/multidestino existe otro
  motor, `src/lib/associations.ts` (`drawAssociations`, `targetsPerGiver`, `closed|open`,
  `matching`, edges fijos), usado por `AssociationsPanel` entre unidades. El 1:1 de esta línea es
  el caso plano, no el único.
* **Ojo B1:** `docs/DATA-MODEL.md §6.1` y `docs/MODES-AND-VISIBILITY.md §11.1` describen `groups/{gid}/assignments/{giverUid}`, pero **no está en el código ni en `firestore.rules` de este repo**. Confirmar qué hay desplegado antes de montar encima.

### 6.2. Solapamiento y reconciliación antes de codear

1. `docs/GIFT-REVEAL-MODE.md` (T65–T67) usa `groups/{gid}/reveal/state`; este prompt usa `groups/{gid}/state/ceremony`. Decidir qué ruta gana antes de implementar ambos.
2. Las ramas nuevas en `firestore.rules` (`state/ceremony`, `private/{giftId}`, `drawSeen/{uid}`) deben colocarse **antes de las cadenas largas** (techo de 1.000 expresiones) y pasar `scripts/verify-rules.mjs`.
3. La preview (`labs/giftscraft-preview-interactiva.html`) usa datos ficticios (`MEMBERS`, `WISHES`, `state`): es solo guía visual y de flujo.

## 7. Decisiones de producto confirmadas (2026-12-17)

Estas decisiones son normativas para esta especificación. Donde hay fases, la fase 1 es lo que
se implementa ahora; las fases 2-3 quedan diseñadas para no reescribir los datos.

### 7.1 Inicio, gestión y apertura

- Cualquier miembro puede iniciar una ceremonia. Solo puede haber **una activa por grupo**; si ya
  hay una, el inicio se bloquea y se muestra quién la gestiona. Para empezar otra hay que cerrarla.
- El iniciador es el **gestor** de esa ceremonia y elige al abridor. El gestor no es el abridor
  (con dos personas, uno gestiona y el otro abre). El gestor registra aperturas y apuestas; no
  significa que abra todos los regalos.
- El modal de inicio pide solo el abridor; la gestión es del iniciar. **"Cambiar turno"** lo usa
  el gestor (y el owner/admin) para cambiar el abridor o entregar la gestión a otro miembro, sin
  crear una segunda ceremonia. Cerrar la actual e iniciar otra es una acción distinta.
- Cerrar, entregar o cambiar la gestión: gestor, owner o admin. Un miembro sin rol no cierra la
  ceremonia de otro.

### 7.2 Sorteo, exclusiones y subgrupos

- Solo **creador o admin** del grupo ejecutan un sorteo.
- Hay **un solo sorteo por configuración**, no uno por modo. La superficie es la configuración/
  pestaña de draw y asociaciones del grupo: si hay unidades/asociaciones activas, el mismo
  sorteo se calcula entre unidades (N:M posible); si no, entre miembros (1:1 o libre). La
  etiqueta "Amigo Invisible" no crea un segundo sorteo: es un preset que de por defecto pone
  1:1 y sin asociaciones, pero la configuración puede activarlas y entonces el mismo draw pasa
  a unidades.
- Las **exclusiones** se aplican dentro del ámbito y, entre unidades, cuando el reparto es entre
  unidades.
- Ahí "un 1" puede ser dos personas: la unidad es la pareja asociada y el sorteo sigue siendo
  1:1 entre unidades. Es fase 2, por la pestaña de asociaciones ya configurada; no es un modo
  aparte ni un sorteo aparte.
- Sin unidades/asociaciones, el mismo sorteo se calcula entre miembros (1:1 o libre). El fallback
  no es otra función: es la misma superficie con `enableAssociations` off.

### 7.3 Reveal en Reyes

- El abridor **solo ve el título de un regalo cuando está `opened`**. Cerrado: "Regalo aún no
  abierto", sin título ni autor, con botón "Abrir". El abridor lo marca; el gestor también, para
  coordinar lo físico. Al abrir aparece el título y la apuesta.
- El contador de la vista del abridor cuenta **regalos abiertos**; el gestor ve `X / Y` con el
  total y los títulos, pero nunca los autores.
- En AI el doc público no lleva títulos (decisión ya adoptada): el abridor trabaja por contadores
  y la fase final. Mostrar el título al abrir en AI sería una decisión aparte, no parte de esta.

### 7.4 Después de la ceremonia (fase 2)

- Al cerrarse, la ceremonia pasa a `revealed`/`closedAt`. En cada subdoc privado se marca
  `revealed: true` (batch) y la regla abre la lectura a todos los miembros; los datos siguen en
  un solo sitio, sin duplicar el autor. Así los regalos revelados se leen para todos.
- La UI muestra una sección read-only **"Regalos revelados"** en la pestaña de Deseos (o en la
  home del grupo), con título, autor, destinatario y resultado de la apuesta. No se reescriben
  las listas de deseos: es una proyección de la ceremonia, no un hecho nuevo en las listas.
- El parámetro que propones (`isOpened`) es el `opened` físico de la ceremonia; la revelación
  global necesita otra marca (`revealed`), porque `opened` no basta para revelar autores no
  adivinados. `opened` y `revealed` no se reutilizan uno para otro. Si se prefiere una proyección
  pública nueva, es una decisión aparte; el flag por subdoc es la de menor duplicación.

### 7.5 Archivo del grupo (fase 2)

- Owner o admin **archivan** y **desarchivan**. Campos: `archived`, `archivedBy`, `archivedAt`
  en el documento del grupo.
- Archivado = **sin escrituras**, excepto la desarchiva por owner/admin. Las lecturas se mantienen
  (grupo, miembros, deseos y el último sorteo/ceremonia), así que se sigue viendo el contenido.
- Archivar con una ceremonia activa está bloqueado: primero se cierra. El grupo no puede quedar
  a medio archivo.
- El borrado es una fase posterior, para no eliminar antes de tiempo; el archivo conserva los
  datos y es reversible por owner/admin.
- Reglas: rama de archive/unarchive y bloqueo general de escritura cuando `archived` es `true`,
  con la excepción de volver a `false`. Hay que probarlo en `scripts/verify-rules.mjs` en las dos
  direcciones.

### 7.6 Fases y pendientes

- **Fase 1 (ahora):** motor y fuente única, ceremonia con iniciador=gestor, una a la vez,
  exclusiones, reveal progresivo en Reyes, reglas y verificación.
- **Fase 2:** revelación tras la ceremonia y archivo.
- **Fase 3:** borrado de archivados; y, si se quiere, la unidad de dos personas en AI (asociación
  de dos, 1:1 entre unidades). AI puede tener unidades/asociaciones si la configuración lo
  permite desde antes; lo que es fase 3 es esa unidad concreta, no el mecanismo.
- **Pendiente en implementación:** si el gestor puede cambiar el abridor a mitad de ceremonia sin
  entregar la gestión (se asume sí, con "Cambiar turno"), y si la marca "Abrir" del abridor es
  definitiva o el gestor puede corregirla (se asume que puede).

## 8. Un solo sorteo por configuración: presets como ejes

Notas de producto/arquitectura para no repetir el error de tener un "sorteo de AI" y otro "de
asociaciones". La idea: `mode` es una etiqueta de preset; la dinámica la deciden los parámetros.

### 8.1 Presets vs parámetros

- `mode` (`secret_santa`, `all_to_all`, `custom`, `birthday_pot`, `blind_bag`) es un preset:
  rellena un conjunto de parámetros, pero no es un motor ni un modo de ejecución.
- Los parámetros que mandan, como mínimo:
  - **¿Hay sorteo?** `topology` (`one_to_one`, `all_to_all`, `many_to_one`, `directed`,
    `unassigned`) y los conteos/exclusiones. `all_to_all` no tiene sorteo (todos a todos);
    `unassigned`/bolsa ciega tampoco; un `custom` sin conteos ni exclusiones no puede nombrar
    un reparto. Si la configuración no puede nombrar pares, no hay sorteo (o el botón está
    deshabilitado con explicación).
  - **Formato de regalos:** `maxGifts`/`minGifts` (regalos por persona),
    `allowCollaborations`/`maxCollaboratorsPerGift` (compradores por regalo),
    `participantUnit` (`individual` / `subgroup`).
  - **Unidades/asociaciones:** `enableAssociations` (solo con `directed`) y las edges/teams.
  - **Exclusiones:** la matriz `exclusions`, siempre.
- El preset es un punto de partida; la pantalla de ajustes debe mostrar los parámetros efectivos
  y un resumen en vivo del que resulta ("cada uno regala a una, sin unidades, sorteo 1:1" vs
  "unidades y asociaciones activas, el sorteo es entre unidades, N:M posible"), no solo el
  nombre del preset. Cambiar de preset no borra lo ya ajustado (copia existente), pero debe
  explicar qué parámetros hereda y cuáles deja libres.
- La pantalla de ajustes debe poder responder: ¿hay sorteo?, ¿entre quién?, ¿cuántos regalos por
  persona?, ¿cuántos compradores por regalo?, ¿hay unidades/asociaciones?, ¿exclusiones?.

### 8.2 Un sorteo, un sitio

- La acción de sorteo es una sola: se calcula en la superficie de configuración/draw del grupo
  (pestaña de draw y asociaciones). Con unidades/asociaciones activas, ese mismo sorteo es entre
  unidades; sin ellas, entre miembros. No hay un sorteo "de AI" y otro "de asociaciones".
- La tarjeta "Tu sorteo" de Miembros es una vista del resultado y un atajo a esa acción; si se
  duplica el botón, debe llamar al mismo handler, con la misma validación y el mismo motor. Un
  duplicado visual no es una segunda lógica.
- La pestaña `draw` y la pestaña `associations` no pueden ser dos flujos de sorteo: o el draw
  vive en una superficie única que incluye las configuraciones de unidades, o la de asociaciones
  es parte de ese mismo flujo. Lo que no vale es que el admin pueda ejecutar dos sorteos
  distintos sobre el mismo grupo sin que el segundo reemplace/elimine el primero de forma
  explícita.
- `drawVersion` es por ámbito (grupo o unidad), no global: un re-sorteo de unidades no debe
  reinventar la versión del grupo ni la de otra unidad.

### 8.3 Para la pantalla de ajustes

- Mostrar el preset como punto de partida y, debajo, los ejes: reparto, compra, alcance,
  identidad, unidades/asociaciones, exclusiones. Cada eje con su efecto en una frase.
- Un resumen vivo al pie, en lenguaje claro, con el caso límite: "Con esto no hay sorteo" o
  "El sorteo será entre unidades; cada unidad es un nodo".
- No mostrar campos irrelevantes para el preset, pero sí explicar por qué: el admin debe saber
  qué está bloqueado y por qué.