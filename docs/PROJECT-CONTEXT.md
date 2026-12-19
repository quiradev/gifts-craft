# GiftsCraft — contexto compartido para los agentes

> Este fichero cumple la función del `AGENTS.md` que no se pudo crear (ruta protegida).
> Todo agente que trabaje en `D:\workspace\gifts-craft` debe leerlo primero.

App web colaborativa y **100% estática** (Firebase Hosting y GitHub Pages, un solo build) para
gestionar intercambios y
compras conjuntas de regalos. Sin backend propio: Firebase Auth (Google) + Firestore
con listeners en tiempo real (`onSnapshot`).

## Documentos de referencia — leer antes de tocar código

| Documento | Para qué |
|---|---|
| `DESIGN.md` | Identidad visual, tokens, componentes, reglas de UI. **Normativo.** |
| `docs/PRODUCT-SPEC.md` | Requisitos, roles, modos de juego, estados, flujos, criterios de aceptación. |
| `docs/ARCHITECTURE.md` | Stack, mapa de módulos, árbol de ficheros, despliegue, fases. |
| `docs/DATA-MODEL.md` | Colecciones Firestore, índices, reglas de seguridad y reparto público/secreto. |
| `docs/RULES-ENGINE.md` | Presets, matriz de reglas, algoritmo de sorteo con exclusiones, calculadora de cuotas. |
| `docs/GIFT-REVEAL-MODE.md` | El modo «abrir regalos»: congelación del grupo, estado `reveal/state`, pantalla compartida, el juego de adivinar y la navegación del grupo (T65–T68, especificado, no construido). |
| `docs/DEMO-MODE.md` | Modo demo del desarrollador: panel para crear usuarios de prueba, meterlos en grupos y cambiar de sesión (T92, analizado, no construido). |
| `docs/WORKFLOW-DEMO-TO-DEPLOY.md` | Proceso para probar una funcionalidad en la demo local (emuladores, móvil por Wi-Fi o túnel temporal) y, cuando está verde, desplegarla con un tag `v*`. |

## Convenciones no negociables

1. **Idioma.** UI, copy y documentación en español. Identificadores de código
   (variables, funciones, colecciones Firestore, campos) en inglés.
2. **Sin build obligatorio.** El sitio funciona abriendo `index.html` servido por
   HTTP local; Firebase Auth exige origen autorizado. Nada de `require` de Node en
   runtime, nada de bundler como requisito.
3. **Ceguera del destinatario.** Ninguna vista, consulta ni listener entrega al
   destinatario el estado, compradores, importes, mensajes de coordinación ni regalos
   sorpresa de sus propios regalos. Se aplica en *dos* capas: reglas de Firestore y
   filtrado en cliente. Si solo está en cliente, está mal.
4. **Estados.** `available` → `reserved` → `bought`. No se añaden estados sin
   actualizar `docs/RULES-ENGINE.md`.
5. **Dinero.** Todo importe en **céntimos enteros** (`priceCents`, `amountCents`).
   Nunca floats. Formateo solo en UI con `Intl.NumberFormat('es-ES')`.
6. **Tokens de diseño.** Se consumen de `DESIGN.md`. Un hex nuevo en CSS es un bug:
   primero se añade el token y su razón.
7. **Accesibilidad.** Objetivos táctiles ≥ 44px, foco de teclado visible, contraste
   AA, estados con texto y no solo color.
8. **Secretos.** `js/firebase-config.js` solo lleva la config web pública de Firebase;
   la seguridad real vive en `firestore.rules`. Nunca commitear service accounts.

## Reparto de roles

- **architect** — arquitectura, modelo de datos, reglas de Firestore, límites del
  sistema. Decide y documenta. No pica UI.
- **fullstack-dev** — implementa todo el código según los docs aprobados.
- **critique** — revisa propuestas y código: contradicciones, agujeros de seguridad,
  deuda. No reescribe; señala y propone la alternativa mejor.
- **designer** — UX/UI: flujos, jerarquía, copy, accesibilidad, tokens.
- **researcher** — verificación externa: APIs, límites de Firestore, GitHub Pages,
  fuentes de metadatos de producto.

Cuando dos roles chocan, gana `docs/PRODUCT-SPEC.md`; si el conflicto es de
seguridad, gana `docs/DATA-MODEL.md` y la decisión se anota dentro del propio doc.

## Estado

Fase 0 completada: documentación base. Código pendiente.
