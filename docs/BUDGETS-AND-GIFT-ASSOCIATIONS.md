# Desglose: presupuestos, estados financieros y asociaciones

Estado: especificación priorizada; no implica implementación ni migración ejecutada.

## Decisiones de diseño

1. El dinero se almacena como céntimos enteros. Los agregados se derivan de regalos y aportaciones; nunca se usa `float`.
2. Solo `bought` es gasto real. `reserved` es compromiso proyectado, no consumo definitivo.
3. Un regalo colaborativo se imputa una sola vez al ámbito económico que corresponda. Si el ámbito es por emisor, se suma la aportación del emisor (`amountCents`), no el precio completo duplicado por cada comprador.
4. Cada regalo lleva un `accountingKey` determinista derivado de evento + ámbito + emisor/receptor/relación. El motor calcula saldos desde los estados/filas autorizadas y no confía en un total editable del cliente.
5. En alcance `gift`, cada ítem se valida individualmente contra el límite por regalo; el freno global se evalúa además acumulando el gasto comprado y el compromiso reservado del emisor. En los demás alcances se acumula por clave de ámbito.
6. Repartos exactos usan céntimos residuales distribuidos de forma determinista; la suma de cuotas siempre es exactamente el bote objetivo. Para cuotas iguales con bote objetivo, se usa `splitEvenly` y se muestra quién recibe el céntimo residual. No se redondea cada cuota al alza creando dinero.
7. Los ajustes incompatibles con la topología se excluyen del formulario y se rechazan por `validateSettings`; la topología no se infiere de los importes.

## Modelo objetivo

`groups/{gid}.settings` conserva los ajustes del juego y añade:

```ts
{
  mode: 'birthday_pot'|'secret_santa'|'all_to_all'|'blind_bag'|'custom',
  topology: 'one_to_one'|'all_to_all'|'many_to_one'|'directed'|'unassigned',
  participantUnit: 'individual'|'subgroup',
  budgetScope: 'per_gift'|'per_relation'|'per_giver'|'per_recipient'|'per_relation_fixed',
  amountMode: 'range'|'fixed'|'equal_pot'|'open',
  minBudgetCents: number|null, maxBudgetCents: number|null,
  giftCountMode: 'exact'|'range'|'unlimited', minGifts: number|null, maxGifts: number|null,
  giftCountUnit: 'per_subgroup'|'per_recipient_member'|null,
  secondaryCapCents: number|null,
  subgroupMultiplier: 'per_emitter_member'|'per_recipient_member'|null,
  splitMode: 'even'|'wallet'|'custom',
  potTargetCents: number|null, activeParticipantCount: number|null
}
```

No introducir la lista completa de relaciones o participantes en el documento `groups`: Firestore autoriza por documento, tiene límite de 1 MiB y las listas cambian independientemente. Subcolecciones propuestas:

- `groups/{gid}/teams/{teamId}`: `{name, memberUids, spendMode:'even'|'wallet', createdAt, updatedAt}`. Las membresías deben ser únicas y pertenecer al grupo.
- `groups/{gid}/associations/{associationId}`: `{fromUnitId, toUnitId, mode:'manual'|'draw'|'mixed', active, createdAt, updatedAt}`. Índices para `fromUnitId` y `toUnitId`; no guardar una matriz duplicada en settings.
- `groups/{gid}/budgets/{budgetId}`: `{scopeKey, scope, assignedCents, currency:'EUR', source:'settings'|'pot'|'manual', updatedAt}`. Sirve de presupuesto base auditable, no de saldo fuente de verdad.
- `wishes/{wishId}/private/state` mantiene estado/precio; la fila `buyers/{uid}` mantiene la aportación individual. Añadir `accountingKey` al documento privado o una ruta financiera propia únicamente tras resolver qué compradores pueden leerla: nunca exponer uid/importe a un destinatario ciego.
- `groups/{gid}/ledger/{uid}` se mantiene como índice/cache propio, reconstruible desde fuentes; incluir importes separados `boughtCents` y `reservedCents`, junto a conteos, con actualización transaccional.

Migración: `budgetScope` antiguo (`gift|person|recipient`) y `maxSpendPerGiverCents` se normalizan a los nuevos enums preservando valores y significado; grupos antiguos sin campos siguen siendo válidos. No convertir reservas existentes en compras. Antes de migrar datos reales, exportar, medir tamaños/estados y probar script idempotente sobre copia.

## Fórmulas normativas

Para ámbito acumulativo `s`:

`committedBought(s) = Σ importe imputable(g), g.status='bought' y key(g)=s`

`reserved(s) = Σ importe imputable(g), g.status='reserved' y key(g)=s`

`availableReal(s) = assigned(s) - committedBought(s)`

`availableProjected(s) = assigned(s) - committedBought(s) - reserved(s)`

`importe imputable` es la suma de `amountCents` del emisor en alcance por emisor; para por receptor/relación/bote es el total del regalo, contado una vez. Los límites acumulativos usan `availableProjected` para permitir bloquear compromisos que harían imposible confirmar después; la UI presenta por separado disponible real y proyectado. La decisión de permitir sobrepasar un mínimo/rango depende de `budgetMode`; un freno secundario es siempre bloqueante.

Para `per_gift`: `itemFits = itemCents <= maxBudgetCents` (si existe); además, si hay freno por emisor, comprobar `Σ(bought + reserved del emisor) + itemCents <= secondaryCapCents`.

Escalado entre subgrupos: presupuesto relación = importe base × M para `per_member_recipient`, o × N para `per_member_emitter`; cuota por miembro emisor en reparto equitativo = `floor(total/N)` más un céntimo para los primeros `total mod N` miembros con orden estable por uid. Una relación entre carteras únicas no multiplica.

Bote equitativo: distribuir `potTargetCents` sobre participantes activos con `splitEvenly(potTargetCents, N)`. Si N cambia, recalcular proyección; no reescribir importes ya comprados y presentar aviso si alguna cuota sube frente a la cuota inicial. La suma permanece igual al bote; las cuotas pueden diferir un céntimo.

Imposibilidad: bloquear guardado si `minGifts * minPerGiftCents > secondaryCapCents`, o si mínimos obligatorios no caben en el presupuesto asignado de cualquier ámbito. Calcular con enteros y validar también estados `undefined` de documentos legacy mediante normalización al leer.

## Transiciones financieras

| Desde → hacia | Actor | Efecto contable | Restricciones |
|---|---|---|---|
| `available → reserved` | miembro elegible | aumenta pendiente, no gasto comprado | transacción; validar presupuesto proyectado y límite de cantidad |
| `reserved → bought` | comprador del regalo | resta pendiente y suma gasto real por el mismo importe | transacción; registrar `boughtAt`; no duplicar imputación |
| `reserved → available` | reservador o admin | libera compromiso | eliminar/desactivar filas de comprador de forma atómica; no gasto |
| `bought → reserved` | admin | revierte gasto a compromiso | registrar actor/motivo/auditoría, restituir filas; no borrar historial |
| `bought → available` | no permitido en primera versión | — | si hace falta, flujo admin explícito con auditoría y política de reembolso |

Al cambiar precio o aportación: recalcular cuotas propuestas; no mutar `paid=true` silenciosamente. Mostrar advertencia y saldo nuevo antes de confirmar. Al salir del grupo, reservas no compradas se liberan; compras compradas permanecen como hechos históricos.

## Tareas priorizadas y aceptación

| Orden | Tarea | Bloquea |
|---|---|---|
| P0 | Alinear dominios/enums, presets y validación de topología/alcance; migración compatible y normalización legacy | Todo lo demás |
| P0 | Motor de saldo acumulativo y escalado por subgrupos; pruebas de propiedad/invariantes | Estados, gastos |
| P0 | Transacciones de estado reversibles y agregados bought/reserved reconstruibles | Gastos |
| P1 | Pantalla Gastos con desglose por ámbito y lista de regalos | — |
| P2 | Subgrupos, asociaciones manuales/sorteo/mixto y sorteos dirigidos | Modelo P0 |

### P0-A — Esquema y compatibilidad

Actualizar `docs/DATA-MODEL.md`, `RULES-ENGINE.md`, `PRODUCT-SPEC.md`, tipos, `normalizeSettings` y `validateSettings`. Presets explícitos: cumpleaños/bote = many-to-one + per-recipient/equal-pot; amigo invisible = one-to-one + per-giver; Reyes = all-to-all descompuesto a relaciones individuales; bolsa ciega = unassigned; custom habilita ejes compatibles. Pruebas de legacy con campos realmente ausentes y tablas de compatibilidad; no persistir combinaciones inválidas.

### P0-B — Cálculo y saldo

Una función pura recibe settings, relaciones, participantes, regalos y aportaciones; devuelve asignado, comprado, reservado, disponible real/proyectado, validez y motivos. Casos: dos regalos de 5 € contra relación de 10 € dejan 0 proyectado; dos compradores no duplican el precio en el bote; alcance por regalo independiente; freno emisor agregado; N/M con ambos multiplicadores; redondeo exacto y recalculo de altas/bajas. Transacción vuelve a leer los documentos implicados; documentar límite de reglas sin backend (agregados no pueden ser garantizados contra clientes manipulados).

### P0-C — Estado y ledger

Implementar transiciones anteriores en funciones de datos y reglas, manteniendo atomicidad entre estado, buyers y ledger. Ledger es cache reconstruible; tests de fallos parciales y concurrencia. `reserved` no incrementa gasto real; `bought` sí; reversión devuelve el importe al saldo real/proyectado correctamente. Auditoría de reversión administrativa.

### P1 — Gastos

Nueva pestaña al nivel de Deseos/Miembros, solo si `enableMoneyTracking`. Agrupar por emisor, receptor, relación o bote según `budgetScope`; tarjeta/resumen muestra presupuesto asignado, comprado, reservado, disponible real y proyectado; listar regalos con estado/importe; destinatario mantiene ceguera; modo sin dinero no muestra pestaña ni valores. Estados cargando/vacío/error/sin permiso y copia en en/es.

### P2 — Subgrupos y asociaciones

Pantalla solo en topologías que necesitan destinos dirigidos; oculta en all-to-all, many-to-one y unassigned. Crear/editar subgrupos, asignar integrantes sin duplicados, elegir cartera compartida o gasto equitativo. Manual admite varios destinos por emisor; sorteo admite k destinos, ciclos cerrados/libres y exclusiones de pareja/repetición histórica; mixto conserva aristas fijas y sortea el resto. Validador detecta grafos imposibles antes de escribir; sorteo determinista bajo RNG inyectable y persistencia de relaciones con permisos de admin. UI confirma impacto presupuestario y miembros actuales.

## Verificación transversal

Pruebas unitarias de fórmulas y máquina de estados; tests de normalización legacy; `npm run lint`, `npm test`, `npm run build`; casos positivos y negativos de Firestore en `verify:rules` para cada ruta/transición; paseo navegador con dos cuentas para confirmar gasto, reserva, compra y reversión. No afirmar garantía financiera de servidor mientras el proyecto permanezca solo cliente: las reglas de Firestore no suman colecciones.
