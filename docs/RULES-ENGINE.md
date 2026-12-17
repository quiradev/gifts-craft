# GiftsCraft — Motor de reglas, sorteo y dinero

Versión 0.1 · Fase 0 · Todo lo de este documento es **lógica pura**, sin Firebase.

## 1. Presets

```js
export const PRESETS = {
  secret_santa: {
    mode: 'secret_santa',
    maxGifts: 1, minGifts: 1,
    maxBudgetCents: null, minBudgetCents: null,
    budgetScope: 'person',
    budgetMode: 'flexible', maxSpendPerGiverCents: null,
    enableMoneyTracking: true,
    allowCollaborations: false, maxCollaboratorsPerGift: 1,
    visibilityMode: 'hidden',
    wishlistMode: 'flexible'
  },
  all_to_all: {
    mode: 'all_to_all',
    maxGifts: null, minGifts: null,
    maxBudgetCents: null, minBudgetCents: null,
    budgetScope: 'gift',
    budgetMode: 'flexible', maxSpendPerGiverCents: null,
    enableMoneyTracking: true,
    allowCollaborations: true, maxCollaboratorsPerGift: null,
    visibilityMode: 'visual',
    wishlistMode: 'flexible'
  },
  custom: {
    mode: 'custom',
    maxGifts: null, minGifts: null,
    maxBudgetCents: null, minBudgetCents: null,
    budgetScope: 'gift',
    budgetMode: 'flexible', maxSpendPerGiverCents: null,
    enableMoneyTracking: false,
    allowCollaborations: true, maxCollaboratorsPerGift: 2,
    visibilityMode: 'visual',
    wishlistMode: 'flexible'
  }
};
```

`maxCollaboratorsPerGift: null` = ilimitado. `enabled: false` en cualquier regla
opcional = `null`.

## 1.1 Las tres anclas y el multiplicador

El importe (`maxBudgetCents`) no significa nada sin decir **a qué se ancla**, y el número
de regalos lo multiplica. Son tres anclas posibles, y ninguna equivale a otra en cuanto
hay más de un regalo por persona:

| Ancla (`budgetScope`) | Qué fija el importe | Plantilla donde nace | Ejemplo |
|---|---|---|---|
| `person` (pagador) | lo que gasta **cada persona que compra**, en total | Amigo invisible | 15 € por persona → un regalo de 15 € |
| `recipient` | lo que recibe **cada persona homenajeada** (el bote) | Cumpleaños, homenaje | bote de 60 € entre 6 = 10 € por persona |
| `gift` | lo que cuesta **cada regalo** | Reyes, todos-a-todos | 5 € por regalo |

El tercer factor es la cantidad: `maxGifts` es **cuántos regalos compra cada persona**, y
por eso se edita junto al ancla y no en otra pantalla. Con `gift` y 3 regalos, un tope de
5 € son **15 € de cada bolsillo**; la interfaz lo dice con `estimateBudget()` mientras se
escribe (`src/lib/settings.ts`), no después de guardar.

```js
estimateBudget(settings)
// { scope, giftsPerGiver, perGiftCents, perRecipientCents, perGiverCents,
//   capCents, effectivePerGiverCents, capped }
```

- `gift` → `perGift = maxBudgetCents ?? minBudgetCents`, `perGiver = perGift × regalos`.
- `recipient` → `perRecipient = importe`, `perGiver = importe × regalos`.
- `person` → `perGiver = importe`, `perGift = floor(importe / regalos)`.

**El freno (`maxSpendPerGiverCents`)** es un cuarto número, opcional, y no compite con el
ancla: es un techo de gasto total por persona que se aplica *encima* de la regla
principal. Solo tiene sentido con el ancla en `gift` o `recipient`; con `person` repetiría
la regla y se normaliza a `null`. A diferencia del importe flexible, **el freno bloquea
siempre** (es un tope que el grupo enciende a propósito). Dos combinaciones imposibles se
avisan en la pantalla y se quedan en aviso rojo, no guardadas como si fuesen válidas:
`cap_below_minimum` (el freno no da para los regalos mínimos) y `cap_below_gift` (el freno
está por debajo del precio de un solo regalo).

### 1.2 Esquema financiero v2: dimensiones ortogonales

El esquema canónico añade `topology`, `participantUnit`, `accountingScope`, `amountMode`,
`giftCountMode`, `giftCountUnit`, `subgroupMultiplier`, `splitMode`, `potTargetCents` y
`activeParticipantCount` a `GroupSettings`. `budgetScope` se conserva como alias legacy para
que las pantallas y validadores existentes no cambien de semántica durante P0-A; las lecturas
normalizadas derivan `accountingScope` de `gift → per_gift`, `person → per_giver` y
`recipient → per_recipient` cuando el campo canónico no existe.

Presets explícitos: Amigo invisible = `one_to_one`; Reyes = `all_to_all`; bote de cumpleaños =
`many_to_one` + `per_recipient` + `equal_pot`/`even`; bolsa ciega = `unassigned` + `open`; y
`custom` = `directed`. Participar como subgrupo requiere declarar `participantUnit: 'subgroup'`.
Las incompatibilidades se rechazan con `validateSettings` y `firestore.rules.settingsValid`:
`unassigned` no admite presupuestos de relación/receptor; `many_to_one` no admite `per_relation`;
`per_relation_fixed` requiere subgrupos. Estos campos aún no se exponen en la configuración UI;
se habilitarán cuando el motor y sus transacciones estén listos.

Los imports y las salidas monetarias permanecen en céntimos enteros. El objeto completo y sus
rutas Firestore están en `docs/BUDGETS-AND-GIFT-ASSOCIATIONS.md`.

## 2. Normalización de settings

Toda escritura pasa por `normalizeSettings()` antes de llegar a Firestore. Evita el
estado imposible (dinero desactivado con presupuesto, colaboración desactivada con
límite 3, `secret_santa` con 2 regalos por persona).

```js
export function normalizeSettings(input) {
  const s = { ...PRESETS.custom, ...PRESETS[input.mode ?? 'custom'], ...input };

  if (s.budgetMode !== 'strict' && s.budgetMode !== 'flexible') {
    s.budgetMode = 'flexible';       // groups stored before the field existed never blocked
  }
  if (!input.enableMoneyTracking) {
    s.maxBudgetCents = null;
    s.minBudgetCents = null;
  }
  if (!s.allowCollaborations) s.maxCollaboratorsPerGift = 1;
  if (s.maxCollaboratorsPerGift !== null) {
    s.maxCollaboratorsPerGift = clamp(Number(s.maxCollaboratorsPerGift), 1, 20);
  }
  if (s.mode === 'secret_santa') s.maxGifts = 1;

  if (s.maxBudgetCents !== null && s.minBudgetCents !== null
      && s.minBudgetCents > s.maxBudgetCents) {
    [s.minBudgetCents, s.maxBudgetCents] = [s.maxBudgetCents, s.minBudgetCents];
  }
  if (s.maxGifts !== null && s.minGifts !== null && s.minGifts > s.maxGifts) {
    s.minGifts = s.maxGifts;
  }
  return s;
}
```

## 3. Validación (bloquea el guardado, no avisa)

```js
export function validateSettings(settings, memberCount) {
  const errors = [];
  const s = normalizeSettings(settings);

  if (s.mode === 'secret_santa' && memberCount < 3)
    errors.push({ code: 'too_few_members', min: 3 });

  if (s.maxCollaboratorsPerGift !== null && s.maxCollaboratorsPerGift > memberCount - 1)
    errors.push({ code: 'collaborators_exceed_members', max: memberCount - 1 });

  if (s.budgetScope === 'person' && s.maxBudgetCents !== null
      && s.maxBudgetCents < (s.minBudgetCents ?? 0))
    errors.push({ code: 'budget_range_inverted' });

  if (s.wishlistMode === 'strict_list' && s.mode === 'all_to_all'
      && s.minGifts !== null && s.minGifts > 0)
    errors.push({ code: 'strict_list_needs_wishes' });

  return { ok: errors.length === 0, errors, settings: s };
}
```

Códigos → mensajes en español viven en `js/ui/toast.js`, no aquí (dominio sin copy de UI).

## 4. Permisos derivados

Funciones puras que usan las vistas **y** el formulario; nunca condicionales sueltos en
el DOM.

```js
export function canReserve({ settings, wish, viewerUid, activeGiftsByViewer, wishes }) {
  if (!wish) return deny('missing_wish');
  if (wish.recipientUid === viewerUid) return deny('own_gift');
  if (wish.state?.status !== 'available') return deny('not_available');
  if (settings.maxGifts !== null && activeGiftsByViewer >= settings.maxGifts) {
    return deny('gift_limit_reached');
  }
  if (settings.enableMoneyTracking && settings.maxBudgetCents !== null) {
    const projection = projectBudget({ settings, viewerUid, wishes, priceCents: wish.state.priceCents });
    if (projection.exceeds && projection.strict) return deny('budget_exceeded');
  }
  return { ok: true };
}

export function canJoin({ settings, wish, viewerUid }) {
  if (!settings.allowCollaborations) return deny('collaborations_disabled');
  if (wish.recipientUid === viewerUid) return deny('own_gift');
  if (wish.status !== 'reserved') return deny('not_reserved');
  if (!wish.openForMoreCollaborators) return deny('closed');
  if (wish.buyers.some(b => b.uid === viewerUid)) return deny('already_in');
  const max = wish.maxCollaborators ?? settings.maxCollaboratorsPerGift;
  if (max !== null && wish.buyers.length >= max) return deny('full');
  return { ok: true };
}

export function canSeeBuyers({ settings, wish, viewerUid }) {
  return settings.visibilityMode === 'visual' && wish.recipientUid !== viewerUid;
}
```

`deny(code)` devuelve `{ ok: false, code }`. La vista traduce el código; el dominio no
sabe qué decir en pantalla.

### 4.1 Presupuesto flexible

`projectBudget()` es la única cuenta que decide si una compra cabe. Devuelve
`{ limitCents, scope, committedCents, projectedCents, remainingCents, exceeds, strict }`,
donde `remainingCents` **puede ser negativo** y eso es el producto, no un error: con
precios flexibles el exceso queda como saldo a favor del grupo y no bloquea nada. La
cuota que se consume es **la parte del comprador**, nunca el total del regalo, que es lo
que permite juntarse varios para un regalo caro y seguir teniendo cuota para otro.

- `budgetScope: 'person'` → `projected = lo ya comprometido + mi parte`.
- `budgetScope: 'gift'` → `projected = precio del regalo`.
- Solo `budgetMode: 'strict'` convierte `exceeds` en un bloqueo (`budget_exceeded`).
  Por debajo del mínimo se avisa, nunca se bloquea.
- La reserva y el "apuntarme" comprueban la proyección **antes** de escribir; el diálogo
  deshabilita el botón en modo estricto y muestra el saldo negativo en el flexible.


## 5. Sorteo con exclusiones

### 5.1 Planteamiento

- Participantes: los `memberUids` del grupo (n ≥ 3).
- Restricciones: `uidA != uidB` (nadie se regala a sí mismo) y cada par excluido.
- Objetivo: un **ciclo hamiltoniano** sobre el grafo permitido, es decir una
  permutación sin puntos fijos donde todos forman una única cadena A→B→C→…→A.
  Un ciclo único es más bonito de contar ("le regalas a quien te regala a ti no:
  la cadena no se rompe"), y es lo que la spec pide.

### 5.2 Prechequeo (diagnóstico barato)

```js
export function analyzeFeasibility(members, exclusions) {
  const blocked = new Set(exclusions.map(e => `${e.uidA}|${e.uidB}`).concat(
                            exclusions.map(e => `${e.uidB}|${e.uidA}`)));
  const noOut = members.filter(u =>
    !members.some(v => v !== u && !blocked.has(`${u}|${v}`)));
  const noIn = members.filter(u =>
    !members.some(v => v !== u && !blocked.has(`${v}|${u}`)));
  return {
    ok: noOut.length === 0 && noIn.length === 0 && members.length >= 3,
    isolated: [...new Set([...noOut, ...noIn])],
    reason: members.length < 3 ? 'too_few_members'
          : (noOut.length ? 'no_outgoing_edge' : 'no_incoming_edge')
  };
}
```

Si hay aislamiento, se dice **qué persona** está bloqueada y **por qué exclusión**, no
"sorteo imposible".

### 5.3 Backtracking con orden aleatorio y presupuesto de nodos

```js
export function drawAssignments(members, exclusions, { attempts = 40, nodeBudget = 200000, rng = Math.random } = {}) {
  const pre = analyzeFeasibility(members, exclusions);
  if (!pre.ok) return { ok: false, ...pre };

  const blocked = new Set();
  for (const { uidA, uidB } of exclusions) {
    blocked.add(`${uidA}|${uidB}`);
    blocked.add(`${uidB}|${uidA}`);
  }

  const outDegree = (u, left) => left.filter(v => v !== u && !blocked.has(`${u}|${v}`)).length;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const order = shuffle(members, rng);
    let nodes = 0;
    const path = [order[0]];
    const used = new Set(path);

    const dfs = () => {
      if (++nodes > nodeBudget) return null;
      if (path.length === members.length) {
        return blocked.has(`${path.at(-1)}|${path[0]}`) ? null : [...path];
      }
      const last = path.at(-1);
      const left = order.filter(u => !used.has(u));
      const candidates = left
        .filter(u => !blocked.has(`${last}|${u}`))
        .sort((a, b) => outDegree(a, left) - outDegree(b, left));  // Warnsdorff
      for (const c of candidates) {
        path.push(c); used.add(c);
        const found = dfs();
        if (found) return found;
        path.pop(); used.delete(c);
      }
      return null;
    };

    const cycle = dfs();
    if (cycle) {
      return { ok: true, assignments: cycleToAssignments(cycle), attempts: attempt + 1, nodes };
    }
  }
  return { ok: false, reason: 'unsatisfiable_or_budget', isolated: [] };
}

function toAssignments(cycle) {           // ciclo [A,B,C] → A regala a B, B a C, C a A
  const out = {};
  cycle.forEach((giver, i) => { out[giver] = [cycle[(i + 1) % cycle.length]]; });
  return out;
}
```

Notas de implementación:
- `shuffle` usa Fisher–Yates con `rng` inyectable (tests deterministas).
- El orden de candidatos por salidas restantes (heurística Warnsdorff) es lo que hace
  que con 20–40 miembros y pocas exclusiones el primer intento acierte casi siempre.
- Coste real medido objetivo: < 5 ms para 30 miembros sin exclusiones. Se mide en
  `tests/draw-algorithm.test.js`.

### 5.4 Fallback documentado

Si tras `attempts` no hay **ciclo único**, antes de rendirse se intenta un
**emparejamiento perfecto** (varias cadenas cortas en lugar de una única cadena):

```js
export function drawMatching(members, exclusions) {
  // Kuhn / Hopcroft-Karp sobre el grafo permitido → asignación biyectiva sin puntos fijos
}
```

Se devuelve `{ ok: true, mode: 'matching', warnings: ['multiple_cycles'] }` y la UI
avisa: "La cadena se divide en 2 grupos porque las exclusiones no permiten un círculo
único". Nunca se devuelve un sorteo que viole una exclusión: si no hay emparejamiento,
la respuesta es un error con la lista de exclusiones culpables (búsqueda incremental:
quitar una exclusión del conjunto mínimo que restaura la solución).

### 5.5 Escritura y deshacer

1. **Solo el `owner` ejecuta el sorteo** (`saveAssignments` escribe `assignments` y
   `assignmentsDrawnAt` en un `updateDoc`). Un `admin` no puede escribir esa ruta: la UI oculta el
   botón y el aviso dice por qué.
2. Re-sortear **siempre** es posible — es como un grupo corrige un error — pero pide confirmación
   explícita y avisa de que cambia la asignación de todos.
3. La animación de revelación es **una por miembro y por sorteo**. La marca "ya visto" es local
   (`localStorage`, clave `giftscraft.revealed.<groupId>.<assignmentsDrawnAt>`), no una escritura:
   un miembro no puede escribir en el documento del grupo, y no merece la pena una regla nueva
   para un detalle de presentación. Efecto secundario asumido: en un dispositivo nuevo la
   animación se ve otra vez.
4. La tabla completa de asignaciones solo se renderiza para el `owner`. El resto de miembros
   recibe únicamente `assignments[uidPropio]` en su cliente.

Con `maxGifts > 1` (solo `custom`): se ejecuta el sorteo `k` veces exigiendo que ninguna
arista se repita, y se fusionan los resultados. Si una pasada falla, se devuelve el
resultado parcial con aviso, nunca un ciclo incompleto silencioso.

## 6. Dinero

### 6.1 Representación

Céntimos enteros, siempre. `priceCents`, `amountCents`. Sin `parseFloat` fuera de la
capa de entrada (`parsePriceToCents('12,50 €') → 1250`).

```js
export function parsePriceToCents(raw) {
  if (raw == null) return null;
  const cleaned = String(raw).replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}\b)/g, '');
  const normalized = cleaned.replace(',', '.');
  const value = Number(normalized);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}
```

### 6.2 Reparto equitativo exacto

```js
export function splitEvenly(totalCents, n) {
  if (n <= 0) return [];
  const base = Math.floor(totalCents / n);
  const rest = totalCents - base * n;          // 0 <= rest < n
  return Array.from({ length: n }, (_, i) => base + (i < rest ? 1 : 0));
}
```

Invariante testeada: `sum(splitEvenly(t, n)) === t` para todo `t ≥ 0`, `1 ≤ n ≤ 20`.
El céntimo sobrante va a los primeros; es una decisión, no un accidente, y se documenta
en la UI ("reparto ajustado al céntimo").

### 6.3 Reparto personalizado

```js
export function validateCustomSplit(totalCents, amounts) {
  const sum = amounts.reduce((a, b) => a + b, 0);
  return { ok: sum === totalCents, sum, missingCents: totalCents - sum };
}
```

- `ok: false` **no bloquea** la reserva: se guarda como "reparto incompleto" y la UI
  muestra cuánto falta. Bloquear la reserva por 3 céntimos es peor UX que señalarlo.
- Si el precio cambia después, se recalcula la **propuesta** equitativa; los importes
  personalizados ya marcados como `paid: true` no se tocan.
- `paid` se escribe desde `wishes/{id}/private/state` en transacción; solo el propio
  participante o un admin.

### 6.4 Qué decide el servidor y qué no

`firestore.rules` comprueba lo que cabe en un documento:

- la **forma** del mapa `settings` (`settingsValid()`): los enums (`mode`, las tres anclas,
  `budgetMode`, `visibilityMode`, `wishlistMode`), los booleanos, los enteros de céntimos y
  los límites de regalos y colaboradores. Un valor que el cliente no conoce no se guarda;
- el **techo de un solo deseo** (`priceWithinCeiling()`): con `budgetMode: 'strict'` y
  ancla `gift` o `recipient`, un deseo no puede nacer ni repreciarse por encima de
  `maxBudgetCents`. Con precios flexibles el importe es una guía y no se aplica.

Lo que no puede decidir: **el total por pagador** (ancla `person` y el freno
`maxSpendPerGiverCents`), porque es una suma sobre la colección de deseos y las reglas no
suman documentos. Esa mitad vive en las transacciones de cliente (`projectBudget`,
`canReserve`) y es una garantía blanda, igual que el resto de agregados
(DATA-MODEL §5).

## 7. Máquina de estados

```js
const TRANSITIONS = {
  available: { reserve: 'reserved' },
  reserved:  { confirm: 'bought', release: 'available' },
  bought:    { reopen: 'reserved' }        // quien lo marcó, o owner/admin
};

export function canTransition(from, action, actorRole, actorUid, boughtByUid) {
  const to = TRANSITIONS[from]?.[action];
  if (!to) return { ok: false, code: 'invalid_transition' };
  if (action === 'reopen' && !['owner', 'admin'].includes(actorRole) && actorUid !== boughtByUid)
    return { ok: false, code: 'not_your_purchase' };
  return { ok: true, to };
}
```

Toda transición se persiste con `status` en `private/state` **y** un evento en el libro
(`ledger/{uid}/events/{wishId}_{revision}`), que es inmutable. El destinatario nunca recibe ninguno
de los dos.

**Revisión del 2026-12-17 (T83).** El esquema de arriba se queda corto en cuatro cosas que el dueño
pidió al usarlo, y las cuatro están ya en las reglas y en el cliente:

- **`release` ya no vacía la reserva.** El botón es `leaveGift`: quita **tu fila** y, si eras la
  última, devuelve el regalo a la lista. Un admin no tiene una puerta aparte, y su propia salida
  tampoco echa a nadie.
- **`openForMoreCollaborators` se cambia después**, en las dos direcciones, y solo por quien hizo la
  reserva. Cerrarlo no echa a nadie: eso es `leaveGift`, y son dos intenciones distintas.
- **`confirm` lo firma el pagador, que es un comprador** (no cualquier miembro), y **pregunta el
  importe real**: `rescaleShares` reparte el total de la factura entre las filas, en proporción a
  lo que cada una había previsto, con el céntimo del resto repartido de forma determinista. Es lo
  que hace que un regalo más barato de lo previsto devuelva cuota. Un admin puede deshacer la
  compra, pero no cerrarla si no es comprador: no podría escribir un precio que no ve.
- **`reopen` lo puede hacer cualquier comprador o admin y sin motivo escrito.** El actor queda en
  el evento.

Las cinco ramas nuevas de las reglas van **antes** de la cadena larga de la máquina de estados, y no
es estilo: el presupuesto de 1.000 expresiones es por documento y cuenta todas las reglas juntas, y
al añadirlas detrás dejaron de evaluarse las reglas de **miembros** (volver con un código, el relevo
de admin, salir del grupo). Ver `TASKS.md` T83 y `DATA-MODEL §4.3`.

## 8. Checklist de pruebas (lo que el critique revisará)

1. `drawAssignments` con n=3 y `(A,B)` excluido → asignación válida o error con motivo.
2. n=2 → `too_few_members`.
3. Grafo bipartito sin emparejamiento (n=4, A excluido de B y C, D excluido de A) →
   error con `isolated` no vacío.
4. 60 miembros, 0 exclusiones → < 20 ms, sin bucles infinitos.
5. `splitEvenly(1000, 3)` → `[334, 333, 333]`; suma 1000.
6. `parsePriceToCents('1.299,00 €')` → `129900`; `'12,5'` → `1250`.
7. `normalizeSettings` con dinero apagado y presupuesto 5000 → presupuesto `null`.
8. `canJoin` con `maxCollaborators = 1` → `full`.
9. `canReserve` sobre el propio deseo → `own_gift`.
10. Ningún resultado de `drawAssignments` contiene `giver === recipient`.
