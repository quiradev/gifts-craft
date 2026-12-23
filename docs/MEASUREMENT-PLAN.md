# Plan de medición de Firestore — base actual antes de la caché

Objetivo: tener una **base limpia y repetible** de lecturas, escrituras y borrados con el build actual, antes de activar `persistentLocalCache`. El plan no cambia el código ni los datos: se mide primero, se documenta y solo después se prueba la caché con el mismo protocolo.

Los grupos de prueba y las cuentas `@example.com` se **dejan como están** para el modo de pruebas futuro. Para que la base sea limpia, no deben usarse durante la ventana de medición (o, si se usan, hay que anotarlo: la consola no separa el consumo por grupo).

## 1. Qué es una base limpia

- Mismo build/commit y misma configuración desplegada durante toda la ventana.
- **Cero tags `v*` (releases) durante la ventana.** Con el modelo de despliegue por tags, un push a `main` o a una rama de feature solo ejecuta CI: no publica hosting, Pages ni reglas. La ventana se invalida si se crea/pushea un tag `v*`; los commits normales no cuentan como deploy.
- Sin cambios de código, despliegues, publicación de reglas, migraciones ni operaciones masivas.
- Sin ejecuciones de prueba que creen/borren datos, sin logins de cuentas de prueba y sin limpiezas. Si ocurre una, la ventana queda invalidada o se parte en tramos.
- Uso normal de la app permitido. Las cuentas de prueba y los grupos de prueba se quedan inertes; si alguien los usa, se anota la hora.
- Misma zona horaria registrada (la consola puede estar en UTC). Normaliza antes de comparar.

Ventana recomendada: **72 horas mínimo, 7 días si es posible**, cubriendo un día laborable y uno de fin de semana y el pico de la tarde/noche. Si el tráfico es muy bajo, 7 días o más, y complementa con la prueba controlada; un par de días puede no tener suficiente variedad.

## 2. Qué medir

Fuente principal: consola de Firebase → Firestore → Usage (o Cloud Monitoring/Metrics Explorer si hay acceso). Métricas:

- **lecturas de documentos**, **escrituras de documentos** y **borrados de documentos**, por hora y por día;
- desglose por operación si la consola lo ofrece;
- hora en UTC y hora local;
- si hay exportación o gráfico descargable, guardarlo tal cual; si no, captura horaria/diaria con fecha y hora.

Nota: la consola indica que incluye el uso de Firebase Console y excluye importaciones, exportaciones y consultas de agregación. Los conteos de la sala secreta (`getCountFromServer`) no deben aparecer en estas cifras; no los sumes a mano.

Complementos, sin escribir en Firestore:

- **escenario controlado** con grupos/cuentas conocidas (sección 3);
- si hace falta, un contador **local** de la app (localStorage/console) de aperturas, pestañas, listeners activos y documentos recibidos; no escribe nada y no sustituye al uso del servidor. Si se añade código, va en una build de medición aparte o después de la ventana base, para no tocar el build que se está midiendo;
- `enableLogging` de Firestore solo en desarrollo, si hace falta ver registros/listeners; no va en producción.

## 3. Prueba controlada (para poder atribuir por funcionalidad)

Prepara un grupo de medición con tamaño conocido y documentos estables. Si no quieres tocar los grupos de prueba, crea uno temporal y bórralo después; si usas uno de los de prueba, documenta su contenido y no lo modifiques durante la comparación. Configura, por ejemplo: 6 miembros, 12 deseos (unos 3 sorpresas y 2 ideas), 2 salas con ~10 mensajes cada una, y deseos disponibles/reservados/comprados conocidos. **No cuentes las escrituras de configuración**; mide solo la escenario, con los datos ya creados.

Escenarios, cada uno repetido 5–10 veces con dos cuentas (observador y comprador) y, si puedes, dos dispositivos/pestañas:

1. **Apertura en frío** de la app → tablero → esperar a que cargue. Anota si fue primera vez en el dispositivo o recarga.
2. **Cambio de pestaña/segundo plano** 30–60 s → volver.
3. **Recarga (F5)** con caché fría y luego con caché caliente (para el antes/después de la caché).
4. **Scroll** hasta el fondo del tablero (para medir la carga lazy de estados; si el grupo tiene techo/presupuesto, haz una versión con y sin límite).
5. **Fichas**: abrir 5 deseos, 2 con comentarios, 2 salas; cerrar sin acciones.
6. **Acciones financieras**, cada una en un deseo separado: reservar, unirse, cambiar importe, marcar pago, marcar comprado, deshacer. Si no se pueden separar, haz bloques y anota el orden.
7. **Crear/editar/mover/borrar** un deseo con comentarios y mensaje de sala, para medir borrados en cadena y escrituras de movimiento.

Para cada escenario anota: ventana de inicio/fin, antes/después de las métricas, commit/build, grupo y número de miembros/deseos, cuentas/dispositivos, red y si hubo otras actividades. Si la consola solo da datos horarios, agrupa 10 repeticiones en una hora tranquila y resta la línea base; no intentes leer una acción aislada si el grano es horario.

## 4. Registro

Una tabla por día/escenario:

| Fecha/hora (UTC) | Lecturas | Escrituras | Borrados | Escenario/acción | Build | Notas (deploy, prueba, login, bulk) |
|---|---:|---:|---:|---|---|---|

Guarda las capturas/exportaciones originales y no edites los totales. Separa siempre:

- uso normal de la app;
- ventana con eventos masivos o pruebas;
- primera carga vs reapertura caliente;
- una pestaña vs varias.

## 5. Cómo interpretar

- La fuente de verdad para facturación es el uso de Firestore; los contadores cliente son indicadores para entender por qué.
- La caché persistente debería bajar sobre todo las **reaperturas/recargas** de datos ya vistos. No esperarías que baje la primera carga en frío ni las escrituras/borrados.
- Si las lecturas no bajan, revisa: caché no servida (primer acceso, navegador sin IndexedDB, listeners que vuelven a pedir datos), que el build no se desplegó, que el consumo dominante es otra función, o que los eventos masivos ensucian la ventana.
- Compara siempre el mismo escenario y el mismo tamaño de grupo; un grupo 50×250 no es comparable con uno de 6×12.
- Criterio razonable para pasar a la siguiente fase: mejora clara y repetida en reaperturas calientes, sin más escrituras/borrados, sin errores de permisos/offline y con el flujo de logout probado. No hace falta que baje todo.

## 6. Siguiente paso: caché persistente (después de la base)

Cuando la base esté hecha, el cambio es:

1. `initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })` en `src/firebase.ts`.
2. En logout: `signOut` → `terminate(db)` → `clearIndexedDbPersistence(db)` → **recarga completa de página** (no navegación soft), para que la pestaña no mantenga la instancia antigua.
3. Cuidados: `clearIndexedDbPersistence` debe llamarse con la instancia parada (después de `terminate`), no con ella corriendo; si falla, no simules que se borró. Con varias pestañas, la caché es compartida: decide y prueba cómo se recargan las demás (o avisa de que deben recargarse). La caché no es un cajón seguro ni cifrada por Firestore; por eso el borrado en logout es parte del cambio, no un extra.
4. Pruebas: frío/caliente, una pestaña y varias, logout/login con otra cuenta, dispositivo compartido, offline y navegador sin soporte (fallback sin caché). Repite la misma tabla de escenarios y compara.

Estado: plan preparado; no hay cambios de código ni de reglas. T88 pasa a “medición en curso”; T89 será la implementación de la caché con terminate/clear/recarga, después de la base.

## 8. Base registrada (primer corte)

**Ventana:** últimas 24 h, 17–18 dic (captura del 18 dic a las 14:17, hora local; anotar UTC cuando se sepa).

| Ventana | Lecturas | Escrituras | Borrados | Notas |
|---|---:|---:|---:|---|
| 16–17 dic (con pasadas de prueba) | 9.400 | 2.500 | 415 | No es base limpia; los picos de 18:00 y 10:00 incluyen las pruebas/limpieza |
| 17–18 dic (primer corte, no válido como base) | 5.900 | 110 | 0 | Se confirmó un despliegue menor de bugs dentro de la ventana, además de commits de app: no es un build único. Sirve como orientación, no como base |

Cambios frente al día anterior: lecturas −37,2 %, escrituras −95,6 %, borrados −100 %. La relación escrituras/lecturas pasa de 26,6 % a 1,9 %: desaparecen las escrituras y los borrados masivos y queda un tráfico de lectura con acciones aisladas.

Lectura orientativa: 5.900 lecturas/día son ~11,8 % de las 50.000 lecturas gratuitas diarias. Con el coste de ~31 lecturas por apertura de un grupo de 6 miembros/12 deseos, equivalen a ~190 aperturas diarias; con grupos más grandes son menos aperturas. Es una estimación, no una atribución.

Pendiente para cerrar la base: repetir el corte al menos 2–3 días más (ideal 7), conseguir el desglose horario si la consola lo permite y confirmar que en la ventana no hubo deploy, pruebas, login de cuentas `@example.com` ni operaciones masivas. Si T87 se desplegó dentro de la ventana, anotar la hora: sus agregaciones no cuentan en esta consola, pero el cambio de build sí parte la ventana.

**Corte del primer tag `v2026.12.18` (18 dic, ~13:33 UTC):** `verify` verde, `hosting` verde,
`firestore` verde (reglas publicadas por el CI), `pages` rechazado por la protección del entorno
`github-pages` (no permitía tags `v*`). El dueño ya añadió el patrón `v*` al entorno; **no se ha
relanzado** el tag. La validación de `pages` queda para el próximo tag (un bug menor lo desplegará
otra sesión). La **ventana base empieza cuando termine ese próximo tag**; no crear tags durante la
ventana.

**Este primer corte no vale como base:** se confirmó un despliegue menor de bugs dentro de la ventana, además de los commits de app (`f1d9d40`, `89e937a`, `993bfce` el 17 dic y `607f0ce` T90 el 18 dic a las 11:37 UTC). Además, con el modelo anterior los propios commits de documentación de este plan disparaban `deploy.yml` (cada push a `main` desplegaba). La ventana mezcla builds. Con el modelo nuevo (deploy por tag `v*`) la base definitiva se toma **entre dos releases**: los pushes a `main`/ramas no publican; solo un tag invalida o parte la ventana. Contar 24–48 h, idealmente 72 h, sin crear ningún tag, sin cambios de reglas ni pruebas.

## 9. Corte final de la base — ventana limpia 19–23 dic (cierre T88)

**Ventana:** 18 dic 13:45 UTC (fin del deploy `v2026.12.18.1`) → 23 dic 14:00 UTC (captura).
**Build:** `v2026.12.18.1` (tag sobre `bdcd584`), único desplegado en toda la ventana.

Comprobado con datos del repo y de producción, no supuesto:

- Run `Deploy` `50307729048` (18 dic 13:44–13:45 UTC): `verify`, `pages`, `hosting` y `firestore` verdes. Ambos hosts sirven el mismo bundle `assets/index-vSKsQ-NQ.js` (lleva `paidByUid` de T86; no lleva las features del 20 dic).
- **Cero tags `v*` y cero deploys después** del 18 dic: los runs del 19 y 20 dic son solo `CI` sobre `main`. Reglas sin republicar desde el 18.
- El trabajo de T94–T100 (21 dic) está sin commitear en el árbol local: no está en producción ni afecta a la medición.

**Capturas originales:** `docs/measurements/2026-12-23/` (`firestore-7d.jpg`, `firestore-24h.jpg`, `rules-7d.jpg`, `listeners-7d.jpg`). Fuente: Firebase Console → Firestore → Usage, 23 dic ~14:00 UTC (etiquetas del gráfico en hora local; el 23 es día parcial hasta la captura). Cifras leídas de la gráfica: aproximadas (±5–10 %).

### 9.1 Firestore — operaciones por día

| Ventana / día | Lecturas | Escrituras | Borrados | Notas |
|---|---:|---:|---:|---|
| Total 7 días (17–23 dic) | 31.000 | 2.800 | 415 | **No es base:** incluye 17–18 (limpieza de pruebas + deploy del 18) |
| 17 dic (contaminado) | ~7.100 | ~1.600 | ~415 | Datos de prueba/limpieza del 16–17 |
| 18 dic (contaminado) | ~5.700 | ~1.100 | 0 | Deploy `v2026.12.18.1` a las 13:43 UTC |
| **19 dic** | **~5.750** | ~0 | 0 | Ventana limpia |
| **20 dic** | **~3.900** | ~0 | 0 | Ventana limpia |
| **21 dic** | **~2.600** | ~0 | 0 | Ventana limpia |
| **22 dic** | **~4.800** | ~14 | 0 | Ventana limpia |
| **23 dic** (hasta ~14:00 UTC) | **~1.400** | ~0 | 0 | Día parcial |
| **Ventana limpia (19–23, ~4,6 días)** | **≈18.500 (≈4.000/día)** | **≈decenas (≤100 en total)** | **0** | Media diaria ≈ 8 % de la cuota gratuita (50.000 lecturas/día); pico diario ~5.750 (≈11,5 %) |

Corte de 24 h (22 dic ~15:00 → 23 dic ~15:00): **2.300 lecturas, 14 escrituras, 0 borrados** (≈4,6 % de la cuota diaria de lecturas, <0,1 % de escrituras). Cuadra con el gráfico de 7 días: la cola del 22 + lo que va del 23.

Perfil horario del 24 h: tres ráfagas de lectura (≈360, ≈830 sobre las 12:00 y ≈470 al final) y el resto casi plano; escrituras y borrados pegados a cero. Con la referencia de ~31 lecturas por apertura de un grupo de 6 miembros/12 deseos, 4.000 lecturas/día son ~130 aperturas diarias (menos con grupos mayores).

### 9.2 Reglas y suscripciones

- **Evaluaciones de reglas (7 días):** 39.000 autorizaciones, 3.100 rechazos, 75 errores. Las autorizaciones siguen el perfil de las lecturas (~11.000 el 17 → ~1.800 el 23). Rechazos (~1.800 + ~800) y casi todos los errores se concentran el 17–18; desde el 19 quedan pegados a cero → sin errores de permisos en uso normal.
- **Suscripciones (7 días):** máximo 110 listeners instantáneos y 5 conexiones activas. Estable en 90–110 toda la semana, sin crecimiento entre días. Los listeners no se cobran por estar abiertos, solo por snapshot servido; encaja con ~20 listeners por sesión abierta. No hay señal de listeners duplicados o fugados.

### 9.3 Conclusión

**El consumo con el uso real actual es mínimo.** ~4.000 lecturas/día, ~14 escrituras/día y 0 borrados, sin picos anómalos desde que se limpió la contaminación del 16–18: ~8 % de la cuota gratuita diaria de lecturas y <1 % de escrituras/borrados. T88 queda cerrada con esta base; T89 (caché persistente) pasa a `ready` como optimización de reaperturas en caliente, no como urgencia.

Pendiente fuera de la base: la limpieza de los usuarios/grupos de prueba `prueba` que quedaron en producción el 16 dic sigue sin hacerse; si se hace, anotar el día (aparecerá un evento pequeño de borrados, mantenimiento, no uso normal).