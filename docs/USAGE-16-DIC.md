# Uso estimado de Firestore — 16–17 de diciembre

Documento de trabajo para tener presente el patrón de la gráfica. **No es una medición por colección:** son estimaciones a partir del total y el desglose por hora que se pasó en texto, combinados con el coste por operación del código actual. Sirve para formar hipótesis y decidir qué medir después, no para auditar el consumo real.

## 1. Fuente y alcance

- Totales de la gráfica (últimas 24 h, 16–17 dic): **9.400 lecturas**, **2.500 escrituras**, **415 borrados**.
- El desglose por hora de la gráfica suma aproximadamente:
  - lecturas: 9.290 (diferencia ~110 por redondeo/estimación del eje);
  - escrituras: 2.450 (diferencia ~50);
  - borrados: 410 (diferencia ~5).
  Es decir, los totales y las horas se cierran dentro del error de lectura de la gráfica.
- La consola indica que el conteo **incluye el uso de Firebase Console** y **excluye importaciones, exportaciones y consultas de agregación**. Consecuencia importante: los conteos nuevos de la sala secreta (`getCountFromServer`) no aparecen en estas cifras; si el gráfico llega hasta después de publicarlos, no los pinta.
- No hay desglose por colección ni por operación en los datos. Por eso cualquier reparto por funcionalidad es una estimación, no una medición.

## 2. Lo que la gráfica sí confirma

1. **Las lecturas dominan el volumen:** 9.400 de ~12.315 operaciones (≈76 %). Escrituras ≈20 % y borrados ≈3,4 %. El sistema no es “escritura-heavy”.
2. **Hay dos horas con escrituras y borrados masivos:** 18:00 (≈1.280 escrituras y ≈240 borrados) y 10:00 (≈900 escrituras y ≈130 borrados). Juntas son ~2.180 escrituras (≈87 % de las escrituras) y ~370 borrados (≈89 % de los borrados).
3. **El resto del día es lectura con escrituras casi nulas:** 19:00, 21:00 y 23:00–01:00 tienen varias centenas de lecturas y ~0–10 escrituras. Eso es el perfil típico de abrir la app y escuchar listeners, no de hacer muchas operaciones financieras.
4. **Hay un pico de lecturas sin escrituras:** 14:00 (≈1.280 lecturas y ~20 escrituras). Un pico de lecturas aislado apunta a muchas aperturas/re-suscripciones o a una pasada de lectura, no a reservas/compras.
5. **Los borrados están concentrados, no repartidos:** 240 a las 18:00 y 130 a las 10:00. Un borrado individual de un deseo puede arrastrar sus comentarios, su estado, su foto y su cara (varios borrados por deseo), pero 240 en una hora no parece un uso normal de usuarios borrando uno a uno.

Patrón global: **uso normal = lecturas; dos eventos masivos = escrituras + borrados**. Eso es lo que hace sospechosa la causa de prueba/limpieza/migración más que la complejidad del modelo.

## 3. Reparto estimado por funcionalidad

Supuestos: los dos eventos masivos (18:00 y 10:00) son una pasada de prueba/limpieza/migración; el resto es uso normal de la app. Si esos eventos no son eso, el reparto se desplaza y habría que medir.

| Funcionalidad / tráfico | Lecturas | Escrituras | Borrados | Base de la estimación |
|---|---:|---:|---:|---|
| **Masivo 18:00** (prueba/limpieza/migración) | ~1.160 | ~1.280 | — (incluidos los 240 abajo) | La propia hora; sin lectura adicional atribuible a features normales |
| **Masivo 10:00** (prueba/limpieza/migración) | ~680 | ~900 | — (incluidos los 130 abajo) | Idem |
| **Abrir tablero / lista de miembros / lista de deseos** | ~4.500 | — | — | ~60 % de las lecturas normales; 1 grupo + N miembros + caras de M deseos + sorpresas de cada destinatario + estados visibles |
| **Ficha de deseo y comentarios** | ~1.100 | — | — | ~15 %; 1 estado por apertura y comentarios solo si se abren |
| **Sala secreta (mensajes)** | ~1.100 | — | — | ~15 %; se leen los mensajes de la sala y se escuchan en vivo |
| **Libro mayor / presupuestos / resumen** | ~600 | — | — | ~8 %; vistas de deudas y agregados |
| **Consola / depuración / consultas manuales** | ~200 | — | — | ~3 %; la consola ya está incluida en el total |
| **Crear / editar / mover un deseo** | — | ~70 | — | Crear arrastra cara + estado (+ contador si es sorpresa/idea); mover lee 2 y escribe/cambia varios |
| **Reservar / unirse / cambiar importe / deshacer** | — | ~160 | — | 1 lectura de estado + 1 escritura de estado + 1 escritura de libro por comprador que cambia |
| **Marcar comprado / reabrir** | — | ~60 | — | 1 lectura + 1 estado + una escritura de libro por comprador |
| **Comentarios / mensajes / contadores** | — | ~30 | — | Una escritura por operación; los contadores van en la misma operación |
| **Borrado normal de un deseo/comentario/mensaje** | — | — | ~45 | Cada deseo borrado lee comentarios y estado y borra comentarios + estado + foto + cara; el total de borrados puede ser mayor que el de deseos |
| **Limpieza/prueba masiva (los 370 borrados de 18:00 y 10:00)** | — | — | ~370 | Grupos de prueba, miembros, invitaciones, deseos y subdocumentos; puede incluir borrados por subcolección |
| **TOTAL ESTIMADO** | **~9.400** | **~2.500** | **~415** | Redondeo y error de estimación |

Los porcentajes son orientativos (±20–30 %): sin desglose por colección no se puede cerrar. Lo que sí es robusto es que **las dos horas masivas explican la mayor parte de escrituras y borrados**, y que el tráfico normal es mayoritariamente lectura.

## 4. Coste por operación que usa el código

| Operación | Lecturas | Escrituras / borrados |
|---|---:|---|
| Abrir el tablero (grupo pequeño, sin presupuesto/techo) | 1 grupo + N miembros + M caras + S sorpresas + 1 contador ocultos + estados de las tarjetas visibles | — |
| Abrir el tablero con presupuesto o techo activado | lo anterior + M estados (eager) | — |
| Abrir la ficha de un deseo | 1 estado (+ comentarios si se abren) | — |
| Abrir la sala secreta | todos los mensajes de esa sala (+ el contador, que no cuenta como agregación) | — |
| Reservar o unirse | 1 lectura de estado | 1 estado + 1 libro (el comprador nuevo o el que cambia) |
| Cambiar mi importe | 1 lectura de estado | 1 estado + 1 libro |
| Marcar como comprado | 1 lectura de estado | 1 estado + una escritura de libro por comprador |
| Desmarcar pago / cambiar importe después de comprado | 1 lectura de estado | 1 estado (no hay libro si el importe no cambia) |
| Deshacer la compra | 1 lectura de estado | 1 estado + una escritura de libro por comprador |
| Crear un deseo | — | cara + estado (+ contador ocultos si es sorpresa/idea) |
| Borrar un deseo | 1 lectura de comentarios + 1 del contador ocultos | comentarios + estado + foto + cara (y contador si aplica) |
| Mover entre sorpresas/ideas | 2 lecturas (cara y estado) | varios documentos en el destino y fuente |

Esto explica por qué el modelo no es “caro por leer un documento”: es caro por **combinación de listeners y por abrir todo el tablero con estados eager**. Un grupo de 50 miembros y 250 deseos con presupuesto activo puede pasar de cientos a ~500+ lecturas en una sola apertura; con 6 miembros y 12 deseos, la referencia del proyecto es ~31.

## 5. Las dos horas masivas: dos hipótesis

- **A. Prueba/limpieza/migración (más probable por el patrón):** las escrituras y borrados vienen de crear/borrar grupos y datos de prueba, no de uso normal. Encaja con el 16 dic, cuando la primera pasada de reglas T79 se corrió contra el proyecto real y quedaron grupos/cuentas de prueba, y con la limpieza posterior. También encaja que los borrados se concentren en dos horas en lugar de repartirse.
- **B. Uso intensivo normal:** ~2.180 escrituras en dos horas serían ~700–1.000 acciones financieras (a ~2 escrituras por acción), y 370 borrados serían muchas eliminaciones. Es posible con muchos usuarios, pero sería raro ver 240 borrados en la misma hora que las compras/reservas. Si A no cuadra, hay que revisar si hay una acción en bucle, una importación o una limpieza automática.

Para decidir entre A y B hace falta el desglose por colección/operación y, si se puede, la hora en UTC. La consola de uso no dice qué colección se leyó ni qué usuario escribió.

## 6. Qué NO demuestra esta gráfica

- No demuestra que el modelo de datos sea demasiado complejo: con grupos pequeños el coste por apertura es bajo; el coste escala con tamaño de grupo, número de deseos y presupuesto/techo activado.
- No demuestra que el badge de sala secreta sea la causa: sus conteos son agregaciones y la consola las excluye; además se añadió después del 16 dic.
- No demuestra que las 415 eliminaciones sean 415 deseos: un borrado de deseo puede generar varios borrados (comentarios, estado, foto, cara) y un grupo de prueba muchos más.
- No distingue lecturas de la app de lecturas de la consola de Firebase, que el propio conteo incluye.
- No dice si los picos coinciden con deploys, runs de CI o sesiones manuales de prueba.

## 7. Siguiente paso (T88)

1. Exportar/consultar el uso por **operación y colección** (y la hora en UTC) para 15–17 dic; confirmar si las horas masivas coinciden con una pasada de prueba/limpieza.
2. Medir una apertura de tablero y una acción financiera con dos cuentas y grupos de tamaño conocido; comparar con los costes de la tabla.
3. Si el patrón se confirma: caché persistente de Firestore para lecturas de reapertura, listeners limitados a la topología del grupo (en un-a-un no suscribir a todos los destinatarios) y tope de estados eager/listeners. Medir antes/después; no cambiar el libro mayor a ciegas.
4. Revisar los grupos de prueba y subdocumentos huérfanos del 16 dic; no afectan a la app pero ensucian el consumo y los datos.

Estado: estimación para tener en mente; no hay cambios de código ni de reglas en este documento. El plan para tomar la base limpia y luego medir la caché está en [`MEASUREMENT-PLAN.md`](MEASUREMENT-PLAN.md).