# Escape con la lista nativa del `<select>` abierta: ¿cierra también el diálogo?

- Fecha: 2026-12-12
- Autor: perfil `researcher` (tarjeta `t_c41e480a`), a petición de la revisión de `t_4e0dc0d0`
- Objeto: el MENOR marcado `unverified` en el handoff de la revisión de `t_4e0dc0d0`
  («un solo Escape podría cerrar a la vez la lista nativa del select y el sheet»), recogido como
  tarjeta de plataforma `t_c41e480a`.
- Código bajo análisis: `src/components/Sheet.tsx:52-57` — `document.addEventListener('keydown', …)`
  → `if (event.key === 'Escape') { event.preventDefault(); close.current(); }`.

## Veredicto

| Caso | Chrome 158.0.8127.108 (Win 11) | Firefox 123.0.1 (Win 11) | Safari escritorio |
|---|---|---|---|
| **1.** Lista nativa ABIERTA: ¿llega el `keydown` de Escape al `document`? ¿se cierra el diálogo? | No / No | No / No | no verificable |
| **2.** Lista cerrada, `<select>` enfocado: ¿llega el `keydown`? ¿cierra el diálogo (criterio de cierre)? | Sí / Sí | Sí / Sí | no verificable |

- **El riesgo del MENOR no se reproduce con el código actual**: mientras la lista nativa está abierta,
  el `keydown` de Escape **no llega al `document`** (lo consume el popup del navegador) y el `Sheet`
  **permanece abierto**; hacen falta **dos** pulsaciones (la primera cierra la lista, la segunda el diálogo).
- **Causa de la alarma externa, localizada**: el informe reproducible de Stack Overflow
  ([q/74400670](https://stackoverflow.com/questions/74400670/how-to-close-a-native-select-element-within-a-modal-dialog-with-escape-without-cl))
  usa `window.onkeyup`, y el `keyup` de Escape **sí llega** al `document` con la lista abierta
  (medido en ambos navegadores). `Sheet.tsx` escucha `keydown`, así que no le afecta.
- **Guarda recomendada: ninguna.** No hay que tocar `Sheet.tsx`, y en particular **no** debe aplicarse el
  `stopPropagation` que propone la única respuesta de esa pregunta: la propia respuesta avisa de que rompe
  el punto 2 («the modal dialog will not close on Escape while the `<select>` element is in focus, even if
  the options list is not open»), que es criterio de cierre de la tarjeta anterior.
- **No se crea tarjeta para `designer`**: el punto 1 no se confirma en ningún navegador objetivo.

## Cómo se verificó que la lista estaba realmente abierta

No basta con «inyecté Escape y no pasó nada»; la lista abierta se comprobó con una señal independiente del DOM:

- **Chrome**: ventana Win32 propia del popup, `cls='Chrome_WidgetWin_1' popup=1 vis=1 owner=<hwnd del navegador>
  rect=(331,403,420,105) ex=0x8000080` (enumerada con `win_enum.py`); desaparece al cerrarse la lista.
- **Firefox**: ventana `MozillaDropShadowWindowClass popup=1 vis=1` y captura de pantalla con las cuatro
  opciones visibles (*Ana / Bruno / Carmen / Diego*) flotando por encima de las demás ventanas
  (`ff-dropdown-open.png`), es decir, un popup del sistema, no contenido del documento.

Y la sonda **distingue los dos estados**: la misma inyección, con la lista cerrada, sí llega al `document`
y cierra el `Sheet` (control).

## Evidencia (salida literal de las sondas)

Arnés: `probe.html` (hoja con `.veil`/`.panel`, `select#who` + inputs, relaya cada evento a `POST /log`).
Los eventos se leen desde `probe-log.jsonl` porque el log del DOM no es fiable con popups nativos.

### Chrome 158 / Windows 11 — matriz completa (`node matrix.mjs`, puerto CDP 9222)

(Salida literal; la matriz no limpia el log entre casos, así que los eventos «de sobra» al principio de un
caso son restos del caso anterior. Las claves: en **B3/B4** —lista abierta— no hay `sel:keydown:Escape`,
ni `doc:keydown:Escape`, ni `escape:hit-document-listener`, ni `sheet:closed`.)

```json
{
 "base": { "vis": "visible", "focus": true },
 "openedNow": true,
 "report": [
  { "label": "A0 popup cerrado (control)", "sheetBefore": true, "popup": false, "events": [] },
  { "label": "A1 ArrowDown (popup cerrado)", "sheetAfter": true, "popup": false, "selectValue": "b",
    "events": ["doc:keydown:ArrowDown","sel:input","sel:change","sel:keyup:ArrowDown","doc:keyup:ArrowDown"] },
  { "label": "A2 Escape (popup cerrado) [punto 2]", "sheetAfter": false, "popup": false,
    "events": ["sel:keydown:Escape","escape:hit-document-listener","doc:keydown:Escape","sheet:closed","doc:keyup:Escape"] },
  { "label": "B0 popup ABIERTO (control de tiempo, 1.5 s sin teclas)", "popupStillOpen": true, "focus": true,
    "popupWindows": ["pid=26268 hwnd=19663944 vis=1 popup=1 owner=17565820 rect=(331, 403, 420, 105) cls='Chrome_WidgetWin_1' title='' ex=0x8000080"],
    "selectValue": "a", "events": [] },
  { "label": "B1 ArrowDown (popup ABIERTO)", "opened": true, "popupBefore": true, "popup": true, "sheetAfter": true,
    "events": ["sel:keyup:Escape","doc:keyup:Escape","sel:keydown:ArrowDown","doc:keydown:ArrowDown"] },
  { "label": "B2 KeyA (popup ABIERTO)", "opened": true, "popupBefore": true, "popup": true, "sheetAfter": true,
    "events": ["sel:input","sel:change","sel:keyup:Escape","doc:keyup:Escape","sel:keydown:ArrowDown","doc:keydown:ArrowDown"] },
  { "label": "B3 Escape raw (popup ABIERTO) [punto 1]", "opened": true, "popupBefore": true, "popup": false, "sheetAfter": true,
    "events": ["…","sel:keyup:Escape","doc:keyup:Escape"] },
  { "label": "B4 Escape keyDown (popup ABIERTO)", "opened": true, "popupBefore": true, "popup": false, "sheetAfter": true,
    "events": ["…","sel:keyup:Escape","doc:keyup:Escape"] },
  { "label": "C Escape raw x2 (popup cerrado, hoja reabierta)", "closedFirst": true, "closedSecond": true, "popup": false,
    "events": ["sel:keydown:Escape","doc:keydown:Escape","escape:hit-document-listener","sheet:closed","doc:keyup:Escape",
               "sheet:opened","sel:keydown:Escape","doc:keydown:Escape","escape:hit-document-listener","sheet:closed","doc:keyup:Escape"] }
 ]
}
```

### Chrome — segunda vía de apertura (`select.showPicker()` desde un clic inyectado)

```json
{
 "pickerOpenBeforeClick": false,
 "clickAt": { "x": 493, "y": 277 },
 "pickerOpenAfterClick": true,
 "popupWindows": [
  "pid=26268 hwnd=23595512 vis=1 popup=1 owner=17565820 rect=(331, 403, 420, 105) cls='Chrome_WidgetWin_1' title='' ex=0x8000080"
 ],
 "sheetOpenWithPicker": true,
 "pickerAfterEscape": false,
 "sheetAfterEscape": true,
 "events": [ "sel:keyup:Escape", "doc:keyup:Escape" ]
}
```

### Firefox 123.0.1 / Windows 11 — lista abierta (Remote Agent, puerto 9223)

Paso 1: abrir la lista con un clic inyectado (el clic es de confianza → `showPicker()` no lanza
`NotAllowedError`, como sí pasa desde `Runtime.evaluate`), y comprobar que la lista existe:

```
{ "phase": "click-select", "m_mousePressed": {}, "m_mouseReleased": {}, "sheet": true,
  "events": [ "sel:click", "showPicker:called" ] }
== ventanas FF ==
pid=6396 hwnd=91031908 vis=1 popup=1 owner=0 rect=(434, 375, 428, 131) cls='MozillaDropShadowWindowClass' title='' ex=0x80088
pid=6396 hwnd=6229834 vis=1 popup=0 owner=0 rect=(3, 3, 1291, 747) cls='MozillaWindowClass' title='escape-select probe — Mozilla Firefox' ex=0x100
```

…y con la captura `ff-dropdown-open.png` (misma ejecución) en la que se ven las cuatro opciones
(*Ana / Bruno / Carmen / Diego*) flotando **por encima de las demás ventanas del escritorio**, es decir,
un popup del sistema operativo, no contenido del documento.

Paso 2: Escape con la lista abierta:

```json
{
 "phase": "escape",
 "keydown": { "TIMEOUT": "5000ms" },
 "sheetAfterKeydown": true,
 "keyup": {},
 "sheetAfter": true,
 "events": [ "sel:keyup:Escape", "doc:keyup:Escape" ]
}
== RAW LOG ==
{"recv": 1797081544.215, "raw": "{\"type\":\"sel:keyup\",\"seq\":5,\"at\":41488,\"sheetOpen\":true,\"active\":\"select#who\",\"key\":\"Escape\",\"phase\":2,\"def\":false,\"value\":\"a\",\"trusted\":true}"}
{"recv": 1797081544.223, "raw": "{\"type\":\"doc:keyup\",\"seq\":6,\"at\":41489,\"sheetOpen\":true,\"active\":\"select#who\",\"key\":\"Escape\"}"}
== ventanas FF ==
pid=6396 hwnd=6229834 vis=1 popup=0 owner=0 rect=(3, 3, 1291, 747) cls='MozillaWindowClass' title='escape-select probe — Mozilla Firefox' ex=0x100
```

Lectura: la orden `Input.dispatchKeyEvent` de `keydown` **no respondió en 5 s** (el proceso padre estaba
dentro del bucle del popup), el `keydown` **no aparece** en el log de la página (`seq` salta a 5 con el
`keyup`), la lista **se cerró** (en la enumeración de ventanas ya no está `hwnd=91031908`) y el `Sheet`
**siguió abierto** (`sheetAfterKeydown: true`); solo llegó el `keyup` (y llega al `document`, `trusted: true`).

### Control en Firefox (misma sonda, pero la lista NO se abrió)

Dos intentos posteriores con el mismo código dejaron `showPicker()` llamado sin lista abierta
(`"pickerBefore": []`); en ese estado el Escape **sí** llega al `document` y cierra la hoja — es decir,
la sonda distingue los dos casos y el «no llega el keydown» de arriba es un efecto de la lista abierta,
no de la inyección:

```json
{ "phase": "escproof",
  "eventsAfterClick": [ "…", "sheet:opened", "sel:click", "showPicker:called" ],
  "pickerBefore": [],
  "pickerAfterKeydown": [],
  "eventsAfterKeydown": [ "sel:keydown:Escape", "doc:keydown:Escape@select",
                          "escape:hit-document-listener", "sheet:closed" ],
  "sheetAfter": false }
```

### Fuente externa (la que disparó la tarjeta)

> «With the enclosed code added, pressing Escape while the `<select>` element is open will also close the modal.»
> `window.onkeyup = (event) => { if (modal.style.display === "block") { if (event.code === "Escape") { modal.style.display = "none" } } }`
> «Observed on Firefox 106.0.5 on Ubuntu (Gnome, X11).»
> — [Stack Overflow q/74400670](https://stackoverflow.com/questions/74400670/how-to-close-a-native-select-element-within-a-modal-dialog-with-escape-without-cl) (preguntado 2022-11-11; consultado 2026-12-12)

> «This will cause the `<select>` element to no longer incorrectly close the modal dialog if Escape is pressed
> while the options list is open; however, the modal dialog will not close on Escape while the `<select>`
> element is in focus, even if the options list is not open.»
> — respuesta de `banaanihillo`, 2022-11-11, 0 votos, sin aceptar (ibíd.)

## Cómo reproducirlo (arnés completo, adjunto a la tarjeta `t_c41e480a`)

- `server.py` — sirve el arnés en `http://127.0.0.1:5321/probe.html` y guarda cada evento en `probe-log.jsonl`
  (`GET /log/dump`, `GET /log/reset`). El relay por HTTP es lo que permite leer los eventos mientras hay un
  popup nativo abierto. `python server.py 5321` (background).
- `probe.html` — hoja con velo, `select#who` (Ana/Bruno/Carmen/Diego), inputs y botones; cada evento
  (`keydown`/`keyup`/`click`/`input`/`change` en el `select` y en `document`) se envía a `POST /log` con
  `seq`, `at`, `sheetOpen`, `active`, `key`, `phase`, `def`, `trusted`. Incluye `window.__autoShowPicker`
  para abrir la lista desde un clic de confianza vía `showPicker()`.
- `win_enum.py <pid>` — enumera ventanas Win32 (`hwnd, pid, cls, title, rect, visible, popup, owner`); es la
  señal independiente de «la lista está abierta».
- `cdp.mjs` — cliente CDP mínimo (Node `WebSocket`): `node cdp.mjs <match> "<expr>"`, `list`, `--raw <m> <json>`.
- `matrix.mjs <pid>` — matriz Chrome A0…C (la de arriba). `ctrl.mjs <pid>` — sondas de control de apertura
  (`Alt+↓` sin `isSystemKey` no abre; el clic sí).
- `chrome_showpick.mjs <pid>` — segunda vía en Chrome: `showPicker()` desde un clic inyectado.
- `ff_run.mjs <phase> [x y]` — fases para Firefox por Remote Agent (`state`, `setup`, `reload`, `autoshow`,
  `click-select`, `mdown`, `mup`, `showpicker`, `escape`, `escproof`, `close`). Requiere
  `node ff_run.mjs … 6396` con el PID del navegador y `Runtime.enable` al inicio de cada sesión.
- Arranque de los navegadores: Chrome con `--remote-debugging-port=9222 --disable-backgrounding-occluded-windows
  --disable-features=CalculateNativeWinOcclusion` (sin estos dos últimos `visibilityState` queda `hidden` y
  `Input.dispatchKeyEvent` no llega al renderer); Firefox con `-no-remote -profile ffprof
  --remote-debugging-port 9223`.


## Matiz y límites de esta verificación

1. Los eventos se inyectan por **CDP** (`Input.dispatchKeyEvent`); no son pulsaciones humanas. En Chrome la
   vía de entrada es la del navegador (el popup lo consume antes del renderer, igual que una tecla real) y en
   Firefox la orden de `keydown` se quedó bloqueada en el bucle del popup, lo que indica que el evento entró
   por donde entran los reales. Aun así, si se quiere certeza absoluta, la comprobación manual son 30 s:
   abrir hoja → abrir lista (clic o `Alt+↓`) → Escape → ¿sigue la hoja abierta? → Escape → ¿se cierra?
2. **Firefox: una sola muestra** con la lista confirmada abierta. `select.showPicker()` necesita activación
   de usuario y desde `Runtime.evaluate` lanza `NotAllowedError: … lack of user activation`; desde un clic
   inyectado abrió la lista una vez y en reintentos posteriores no la dejaba abierta. La medición de Firefox
   es sólida en lo que midió (lista verificada por ventana + captura), pero es n=1.
3. **`Alt+ArrowDown` por CDP**: en Chrome solo abre la lista si se envía como «tecla de sistema»
   (`isSystemKey`); sin eso, no abre (`t1_altArrowDown_noSystemKey=false`). El clic inyectado sí la abre
   (`t2_clickOpensPopup=true`). En Firefox, `Alt+↓` inyectado llegó al `document` como `keydown` pero no abrió
   la lista.
4. **`document.hasFocus()` no sirve como señal**: permanece `true` con la lista abierta (Chrome).
5. **Headless no comprobable**: en Chrome headless no se crea la ventana de popup, así que no hay lista nativa
   que abrir; este escenario exige navegador con ventana.
6. **No verificado**: Firefox 106 (versión del informe externo) y Linux/X11; Safari de escritorio (requiere
   macOS). No se probaron versiones móviles: ahí el `<select>` es una hoja del sistema y no aplica.
7. El mismo mecanismo no es selectivo de Escape: con la lista abierta en Chrome, `ArrowDown` y `KeyA` sí
   llegan al `document` y la lista sigue abierta; Escape es el que se consume. No afecta a esta decisión.

## Qué implica para GiftsCraft

- **Ningún cambio de código.** El `keydown` de `document` de `Sheet.tsx:52-57` es la elección correcta: es
  justo el evento que el popup nativo consume mientras la lista está abierta, y el que sigue funcionando
  cuando la lista está cerrada (criterio de cierre de `t_4e0dc0d0`).
- **Regla para el futuro**: el cierre por Escape del `Sheet` debe seguir en `keydown`. Si alguien lo migra a
  `keyup` (p. ej. buscando «más compatibilidad»), reaparece el fallo del informe externo: un solo Escape
  cerraría el diálogo con la lista abierta y se perdería lo escrito.
- **No adoptar** el `stopPropagation` en el `<select>`: rompe el punto 2 (documentado por su propio autor).
- Si algún día se añade un `<select>` fuera de un diálogo, nada de esto cambia: el navegador se queda la
  primera pulsación de Escape.
