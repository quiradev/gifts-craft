---
version: alpha
name: GiftsCraft
description: Cremas de papel de regalo, azul tinta y el rojo del lazo; la paleta de los iconos de la app. Cálido y adulto, nunca infantil.
colors:
  primary: "#D7262E"
  primary-hover: "#AE1A20"
  primary-soft: "#FBE5E1"
  secondary: "#2D3854"
  tertiary: "#D4A85A"
  neutral: "#FAF4E8"
  surface: "#FFFDF8"
  border: "#E6D9C4"
  muted: "#6B6355"
  success: "#2F7D5A"
  warning: "#8F5600"
  danger: "#B3324B"
typography:
  display:
    fontFamily: Bricolage Grotesque
    fontSize: 1.75rem
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  h1:
    fontFamily: Bricolage Grotesque
    fontSize: 1.5rem
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  h2:
    fontFamily: Inter
    fontSize: 1.125rem
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  h3:
    fontFamily: Inter
    fontSize: 1rem
    fontWeight: 600
    lineHeight: 1.4
  body-md:
    fontFamily: Inter
    fontSize: 1rem
    fontWeight: 400
    lineHeight: 1.55
  body-sm:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: Inter
    fontSize: 0.75rem
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.06em"
  numeric:
    fontFamily: JetBrains Mono
    fontSize: 0.875rem
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "-0.01em"
rounded:
  sm: 8px
  md: 12px
  lg: 20px
  pill: 999px
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    typography: "{typography.h3}"
    rounded: "{rounded.md}"
    padding: 12px
    height: 48px
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.surface}"
    typography: "{typography.h3}"
    rounded: "{rounded.md}"
    padding: 12px
    height: 48px
  button-secondary:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.secondary}"
    typography: "{typography.h3}"
    rounded: "{rounded.md}"
    padding: 12px
    height: 44px
  button-ghost:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: 8px
    height: 36px
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.surface}"
    typography: "{typography.h3}"
    rounded: "{rounded.md}"
    padding: 12px
    height: 44px
  input-field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.secondary}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: 12px
    height: 48px
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.secondary}"
    typography: "{typography.body-md}"
    rounded: "{rounded.lg}"
    padding: 16px
  card-wish:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.secondary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.lg}"
    padding: 12px
  badge-available:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: 4px
    height: 24px
  badge-reserved:
    backgroundColor: "{colors.tertiary}"
    textColor: "{colors.secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: 4px
    height: 24px
  badge-bought:
    backgroundColor: "{colors.success}"
    textColor: "{colors.surface}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: 4px
    height: 24px
  badge-warning:
    backgroundColor: "{colors.primary-soft}"
    textColor: "{colors.primary-hover}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: 4px
    height: 24px
  badge-budget:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.warning}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: 4px
    height: 24px
  divider-horizontal:
    backgroundColor: "{colors.border}"
    height: 1px
    width: 100%
  tab-active:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.neutral}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.pill}"
    padding: 8px
    height: 36px
  tab-idle:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.pill}"
    padding: 8px
    height: 36px
  amount-pill:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.secondary}"
    typography: "{typography.numeric}"
    rounded: "{rounded.sm}"
    padding: 6px
    height: 32px
  sheet-modal:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.secondary}"
    typography: "{typography.body-md}"
    rounded: "{rounded.lg}"
    padding: 20px
  chat-bubble-them:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.secondary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: 10px
  chat-bubble-me:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: 10px
---

## Overview

GiftsCraft organiza regalos entre amigos, familias y equipos. La interfaz tiene que
transmitir **"esto es un regalo, no un formulario"** sin caer en el infantilismo de
confeti y globos: la referencia emocional es el papel de estraza, el cordel y una
tarjeta escrita a mano, no una fiesta de cumpleaños de dibujos animados.

Tres principios rectores:

1. **Cálido, adulto, legible.** Fondo crema (papel), tinta casi negra (texto),
   terracota (acción) y un único dorado (celebración). El dorado nunca se usa para
   texto pequeño ni para acciones: solo para estados festivos y el lazo visual de
   "esto es un regalo".
2. **El secreto es una decisión de diseño, no un candado.** Todo lo que el
   destinatario no debe ver se representa *ausente*, no difuminado ni con candado:
   no hay huecos grises ni "contenido oculto". Si el diseño necesita un candado,
   la regla de ceguera ya está mal implementada.
3. **Móvil primero, una mano.** Todo lo relevante cae en el pulgar: acciones
   primarias en la mitad inferior de la pantalla, hojas modales que suben desde
   abajo, tablas de presupuesto que se apilan en tarjetas.

La app es 100% estática (GitHub Pages): el diseño no puede depender de un servidor
para renderizar. Sin estados de carga de plantilla completa, sin SSR.

## Colors

- **Primary `#D7262E` (rojo del lazo):** tomado del icono de la app. Única acción de
  alta prioridad por pantalla y color de marca. No mezclar con Danger (`#B3324B`):
  primary es rojo vivo de marca; danger es burdeos para destruir o salir.
- **Primary-soft `#FBE5E1`:** fondo de avisos suaves y de la insignia "faltan
  datos". Nunca como fondo de texto largo.
- **Secondary `#2D3854` (azul tinta del bloque C):** texto principal y cabeceras. Es
  el "negro" del sistema; no usar `#000`.
- **Tertiary `#D4A85A` (oro tostado de la caja):** reservado a tres cosas — estado
  `reserved`, celebración de sorteo completado y el borde del regalo "sorpresa".
  Texto encima siempre `secondary`, nunca blanco.
- **Neutral `#FAF4E8` (crema):** fondo de la app. Las tarjetas son `surface`.
- **Border `#E6D9C4`:** separadores de 1px y contornos de tarjeta. Nunca sombras
  duras para delimitar: el sistema usa borde + elevación suave.
- **Muted `#6B6355`:** texto secundario, metadatos (tienda, fecha), placeholders.
- **Success `#2F7D5A`:** estado `bought`, aporte pagado, sorteo válido.
- **Warning `#8F5600`:** presupuesto excedido, sorteo imposible por exclusiones.
  Este tono y no un naranja brillante: el aviso no debe confundirse con el primary.
- **Danger `#B3324B`:** destruir grupo, salir del grupo, revocar admin.

Regla de saturación: en una vista solo puede haber **un** color de la familia
cálida (primary) y como máximo una insignia dorada. Dos dorados en pantalla rompen
la jerarquía.

## Typography

- **Bricolage Grotesque** (`display`, `h1`): títulos de pantalla y nombre del grupo.
  Su irregularidad aporta el "hecho a mano" sin coste de legibilidad. Solo pesos
  600–700, solo tamaños ≥ 1.5rem.
- **Inter** (`h2`, `h3`, `body-md`, `body-sm`, `label`): todo lo demás. `label` es
  versalita de 0.75rem con tracking 0.06em para cabeceras de sección de tarjeta.
- **JetBrains Mono** (`numeric`): **todo** importe monetario, cuota, código de
  invitación y contador de plazas. Los números tabulares son obligatorios: dos
  cuotas de 12,50 € tienen que alinearse verticalmente en la calculadora de reparto.
  Aplicar `font-variant-numeric: tabular-nums`.

Escala: 1.75 / 1.5 / 1.125 / 1 / 0.875 / 0.75 rem. Nada por debajo de 0.75rem salvo
texto legal. En móvil el `body-md` nunca baja de 16px (evita el zoom automático de
iOS en inputs).

## Layout

- Rejilla de 4px, con Tailwind como única fuente de utilidades numéricas (`p-4`, `gap-3`).
  Los tokens `spacing.gutter-*` nombran los cinco pasos con significado (4/8/16/24/32px)
  para especificaciones y para `gap-[var(--spacing-gutter-md)]` cuando hace falta el nombre.
- **No renombrar `spacing.gutter-*` a `spacing.sm|md|lg`**: el export a Tailwind produce
  `--spacing-md`, y Tailwind resuelve `max-w-md` contra esa variable antes que contra su
  propia escala de contenedores, con lo que `max-w-md` pasa de 28rem a 16px. Costó un bug
  real de layout; el nombre `gutter-*` lo evita.
- Contenedor máximo 1120px, con 16px de margen lateral en móvil y 24px desde 768px.
- **Una columna hasta 640px**, dos columnas de tarjetas de deseo desde 640px, tres
  desde 1024px. La tarjeta de deseo nunca cambia de anatomía entre breakpoints:
  solo su ancho.
- Barra inferior fija (no superior) con 3 destinos como máximo: **Grupo**, **Listas**,
  **Chat**. Altura 56px + `env(safe-area-inset-bottom)`.
- Todas las acciones destructivas o de configuración viven en un panel lateral
  (`Sheet`) que ocupa 100% del ancho en móvil y 420px en escritorio.
- Las tablas de reparto de dinero se apilan en tarjetas por debajo de 640px y se
  convierten en tabla de 3 columnas (persona / importe / pagado) por encima.

## Elevation & Depth

Solo tres niveles, todos con tinte cálido (nunca negro puro):

- **Nivel 0:** plano, `border` de 1px. Tarjetas en reposo.
- **Nivel 1:** `0 1px 2px rgba(27,42,47,.06), 0 4px 12px rgba(27,42,47,.04)`.
  Tarjeta en hover o con foco de teclado.
- **Nivel 2:** `0 12px 32px rgba(27,42,47,.12)`. Hojas modales y `Sheet`.

Prohibido: sombras de color, sombras interiores para "hundir" botones, más de un
nivel de elevación en la misma tarjeta. La profundidad nunca comunica estado —
para eso están las insignias.

## Shapes

- Radio `sm` 8px: inputs compactos, pills de importe, avatares cuadrados.
- Radio `md` 12px: botones, inputs, burbujas de chat.
- Radio `lg` 20px: tarjetas de deseo, hojas modales.
- Radio `pill` 999px: insignias de estado, pestañas de filtro, chips.
- Avatares siempre círculo perfecto (36px lista, 28px en burbuja de chat).
- La tarjeta de un regalo **sorpresa** añade un borde de 2px `tertiary` y un
  patrón de guiones; no cambia su radio. El destinatario nunca ve ese borde porque
  nunca ve la tarjeta.
- La matriz de exclusiones es la única superficie con esquinas rectas (`0`): es
  una herramienta de administración, debe parecer un plano, no una tarjeta.

## Components

- `button-primary` es el único elemento con `primary` como fondo. Máximo uno por
  vista visible sin scroll.
- `button-secondary` (papel con texto tinta) para la segunda acción del mismo
  bloque: "Reservar" + "Compartir", "Guardar" + "Cancelar".
- `button-ghost` para acciones terciarias en cabeceras (filtros, ordenar).
- `input-field` con borde `border` en reposo, `secondary` al enfocar, `danger` con
  mensaje solo si hay error de validación *tras* intento de envío.
- `card-wish` es la unidad atómica del producto: imagen 1:1 (con fallback a inicial
  de la tienda sobre `primary-soft`), título a 2 líneas máximo, precio en `numeric`,
  insignia de estado arriba a la derecha.
- Las insignias de estado son **excluyentes y mutuas**: `available`, `reserved`,
  `bought`. Nunca se muestran dos. `badge-warning` no es un estado de regalo: es un
  aviso de sistema (presupuesto, sorteo imposible).
- `chat-bubble-me` / `chat-bubble-them` con el alias del remitente encima cuando el
  modo es oculto (`Comprador #1`, `Interesado #2`) y el nombre real en modo visual.
- La `sheet-modal` de reserva debe mostrar en este orden: destinatario, estado,
  quién participa (según `visibilityMode`), importe total, calculadora de cuotas y
  botón primario. Nunca al revés.

## Do's and Don'ts

**Do**

- Mostrar siempre el destinatario con avatar + nombre: es el ancla de la pantalla.
- Usar `numeric` para cualquier cifra con € o con unidades, incluidos contadores.
- Representar la ausencia de información con ausencia de elemento. En modo oculto
  la tarjeta dice "Guardado" si soy el único comprador, "Ocupado" si otra persona
  es la única compradora o "Compartido" si hay varios; el borde dashed va en las
  reservas ajenas (donde no estoy como comprador), solo visual. Nada más: ni avatar,
  ni inicial, ni "alguien".
- Anunciar el resultado del sorteo con una transición de 400ms y el dorado una sola
  vez, y luego volver a `secondary`.
- Escribir los estados en español y en minúscula de frase: "Disponible", "Guardado",
  "Ocupado", "Compartido", "Comprado". En inglés: "Available", "Claimed", "Reserved",
  "Shared", "Purchased"; "Claimed" para Guardado y "Reserved" para Ocupado.

**Don't**

- No usar rojo `danger` para "reservado" o para errores de red recuperables.
- No usar dorado como fondo de botones ni para texto sobre blanco (contraste
  insuficiente en tamaños pequeños).
- No mostrar al destinatario ningún control deshabilitado que insinúe secreto
  ("no puedes ver esto"). Simplemente no existe en su vista.
- No usar modales apilados más de dos niveles. Si hace falta un tercero, la
  interacción está mal diseñada.
- No inventar imágenes: si OpenGraph falla, el fallback es la inicial de la tienda
  sobre `primary-soft`, nunca una foto de stock.
- No usar emojis como iconografía de estado (🎁 ✅ 🔒). Iconos de línea de 20px,
  color heredado del texto.
