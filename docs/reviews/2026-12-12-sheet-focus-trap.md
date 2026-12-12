# Sheet: trampa de foco real y `aria-label` traducido

Origen: `m4` y `NIT 1` de `docs/reviews/2026-12-12-security.md`.
Alcance: `src/components/Sheet.tsx` (un solo componente, sin dependencias nuevas).

## Qué cambió

`src/components/Sheet.tsx`

1. **Trampa de foco (m4).** `aria-modal="true"` ya no es una promesa vacía. Mientras el panel
   está abierto:
   - `Tab` en el último tabulable del panel vuelve al primero, y `Shift+Tab` en el primero salta
     al último. Si el foco está fuera del panel (no debería), vuelve por el borde por el que
     estaba saliendo.
   - Un `focusin` que aterrice fuera del panel devuelve el foco dentro: nada puede aparcar el
     caret detrás del sheet por vía programática.
   - `Esc` sigue cerrando y, al cerrar, el foco vuelve al elemento que abrió el sheet.
   - El panel entra en el orden con `tabIndex={-1}` para el caso de un diálogo sin controles.
2. **El efecto ya no depende de `onClose`.** Se lee por `ref`: un re-render del padre (una
   suscripción que llega, un guardado) ya no desmonta y remonta la trampa ni roba el foco a
   media escritura.
3. **NIT 1.** El botón de cerrar usa `t('common.close')` (`es.ts`: «Cerrar», `en.ts`: «Close»).
   La clave ya existía; no se ha añadido ninguna.
4. El diálogo se anuncia con `aria-labelledby` al `<h2>` visible en lugar de repetir el título en
   `aria-label`.

No se han tocado los objetivos táctiles de 44 px (`src/styles/app.css:46-48`) ni el anillo de
foco global (`src/styles/app.css:33-36`).

## Cómo se verificó

Navegador real (Chrome por CDP), **teclado real**: `Input.dispatchKeyEvent` de `Tab`, `Shift+Tab`
y `Escape`, no `dispatchEvent` sintético desde JavaScript.

Montaje: página de sonda temporal en el proyecto con los componentes reales
(`AddWishSheet` y `ReserveSheet`) sobre un fondo con un enlace, un botón y un campo de texto
tabulables. La sonda se ha retirado del árbol de trabajo al terminar; queda copiada en el
espacio de la tarea del tablero. En la app no entra ni un fichero de prueba.

### `AddWishSheet`

| Momento | Foco |
| --- | --- |
| Al abrir | `SELECT` «Para quién» (primer campo del formulario) |
| `Tab` ×24 | `input[url]` → 4 campos → `textarea` → «Añadir a la lista» → «Cancelar» → ✕ → y **vuelve al `SELECT`** |
| `Shift+Tab` desde el primero | salta al ✕ (último del panel) |
| Intento de foco al fondo (`.focus()` sobre el enlace de detrás) | el foco se queda dentro, en el ✕ |
| `Esc` | el diálogo desaparece y el foco vuelve a `#open-add` («Abrir alta de deseo») |

En las 24 pulsaciones de `Tab` **ningún** elemento del fondo recibió el foco (`dentro=true` en
todas).

### `ReserveSheet`

| Momento | Foco |
| --- | --- |
| Al abrir | `input[radio]` (modo «Yo solo») |
| `Tab` ×4 | importe → «Reservar» → ✕ → y **vuelve al radio** |
| Intento de foco al fondo (`.focus()` sobre el enlace de detrás) | el foco se queda dentro, en el ✕ |
| `Esc` | el diálogo desaparece y el foco vuelve a `#open-reserve` («Abrir reserva») |

Capturas (adjuntas a la tarjeta `t_4e0dc0d0` del tablero): `evidencia-alta-deseo.png`,
`evidencia-reserva.png`. En ambas el fondo está tapado por el panel y atenuado por el velo
`bg-secondary/40`; en la de alta se ve el anillo de foco (`:focus-visible`) sobre el ✕ tras el
ciclo de tabulación.

### Sondas que no depende de esta tarea

- `npx tsc --noEmit`: **0 errores en `Sheet.tsx`**; el único error del proyecto es de otro
  trabajo en vuelo (`src/data/wishes.ts(3,3)`: `deleteDoc` declarado y sin usar).
- `npx vitest run`: 62 pruebas / 10 ficheros, todas en verde.

## Notas para quien siga

- **`RevealOverlay.tsx:108`** declara `role="dialog" aria-modal="true"` sin pasar por `Sheet` y
  sin trampa de foco: tiene el mismo m4. Queda fuera del alcance de esta tarjeta.
- **Hotspot:** `src/data/wishes.ts` estaba a media edición (mtime 13:47:10) mientras corría esta
  verificación, y su import sin usar rompía `tsc`. La sonda importa `ReserveSheet`, así que
  re-verificar contra un árbol limpio cuando ese trabajo cierre.

## Actualización (2026-12-12, perfil `researcher`, tarjeta `t_c41e480a`)

- El MENOR «un solo Escape podría cerrar a la vez la lista nativa del `<select>` y el `Sheet`» queda
  **descartado** por medición en Chrome 158 y Firefox 123 sobre Windows 11: con la lista nativa abierta,
  el `keydown` de Escape **no llega al `document`** (lo consume el popup del navegador) y el diálogo
  **permanece abierto**; el `keyup` sí llega, que es exactamente lo que reproduce el informe externo
  (su handler era `onkeyup`). `Sheet.tsx:52-57` escucha `keydown`: **ningún cambio necesario**, y en
  particular no debe aplicarse el `stopPropagation` que propone la respuesta de Stack Overflow.
- Detalle, salidas crudas y arnés reproducible: `docs/reviews/2026-12-12-escape-select-plataforma.md`.
