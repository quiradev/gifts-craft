# RevealOverlay: la promesa de `aria-modal` ahora se cumple

Origen: hallazgo `m4` de `docs/reviews/2026-12-12-security.md` (el hermano del que cerró
`Sheet` en `t_4e0dc0d0`).
Alcance: `src/components/RevealOverlay.tsx`, `src/lib/useFocusTrap.ts` (nuevo) y un cambio
mecánico en `src/components/Sheet.tsx`. Sin dependencias nuevas, sin claves i18n nuevas, sin
tocar `src/styles/app.css`.

## Qué cambió

### 1. La trampa sale de `Sheet` a un sitio compartido (`src/lib/useFocusTrap.ts`)

`Sheet` sigue siendo **la** implementación de la trampa: el efecto que ya estaba verificado en
`10bc367` se movió tal cual (mismo `TABBABLE`, mismos manejadores, misma decisión de a quién
enfoca) a un hook que consumen los dos:

| Fichero | Cambio |
| --- | --- |
| `src/lib/useFocusTrap.ts` | nuevo: el efecto de `10bc367`, comentado, sin cambios de lógica |
| `src/components/Sheet.tsx` | −64/+2: fuera el `FOCUSABLE` y el efecto, dentro `useFocusTrap(panel, open, onClose)` |
| `src/components/RevealOverlay.tsx` | `useFocusTrap(panel, open, onClose)`; panel con `ref`, `tabIndex={-1}` y `aria-labelledby` |

No se ha copiado el efecto: **hay una sola trampa y la comparten los cuatro diálogos**
(`AddWishSheet`, `ReserveSheet`, `GroupRules`, `ProfilePanel` entran por `Sheet`; el reveal
entra por el hook).

### 2. Por qué no se mete el reveal dentro de `<Sheet>` (decisión de diseño)

La tarjeta proponía reutilizar `Sheet` y, si el velo no encajaba, extenderlo con
`backdropClassName` / `zIndex`. El velo era la parte fácil; lo que no encaja es el resto de la
anatomía del panel:

- `DESIGN.md` define `Sheet` como la hoja de **acciones de configuración o destructivas**
  (100 % de ancho en móvil, 420 px en escritorio, cabecera con `h2` + ✕). `F3.4` de
  `PRODUCT-SPEC.md` pide para el reparto, en cambio, «animación … tarjeta con confeti», sin
  botón de cerrar y con dos acciones al pie.
- El `Sheet` real lleva `max-h-[92dvh] overflow-y-auto rounded-t-3xl` (hoja pegada abajo en
  móvil) y su cabecera `h2` + ✕ siempre presentes. En la fase `reel` no puede haber ningún
  control (requisito 3), y un `h2` con el texto del reel envejece mal cuando llega la tarjeta.
- Un `panelClassName` que aterrice sobre las clases base choca con ellas (`rounded-t-3xl` vs
  `rounded-3xl`, `p-5` vs `p-6`): en Tailwind v4 el ganador lo decide el orden del CSS generado,
  no el orden en el atributo. Sería un componente con una trampilla por cada diferencia visual.

Así que lo compartido es la trampa, no el marco. El velo, el confeti y el centrado se quedan
donde estaban: **el diseño de la pantalla no cambia**.

### 3. Lo que sí se arregla dentro del reveal

1. **El foco entra al abrir.** El panel lleva `tabIndex={-1}` y lo recibe él (fase `reel`: no hay
   ningún tabulable), o el primer tabulable (fase `tarjeta`).
2. **El foco no sale.** `Tab`/`Shift+Tab` envuelven por los bordes y un `focusin` que aterrice
   fuera vuelve dentro.
3. **El foco vuelve al disparador** al cerrar (Escape, «Entendido», «Abrir su lista»). El
   reveal no se cierra tocando el velo —no tiene ese gesto— así que no hay una tercera puerta.
4. **La noticia se anuncia.** Cuando la tarjeta se asienta, el foco pasa al titular («Le regalas
   a Luis»). Sin esto el foco se quedaba en un panel que ya no decía lo que decía y, como el
   texto nace junto con su región `aria-live`, un lector de pantalla podía no leerlo.
5. **La etiqueta del diálogo deja de mentir.** Antes `aria-label` era siempre
   «Repartiendo las tarjetas…», también con la tarjeta en pantalla. Ahora `aria-labelledby`
   apunta a la línea visible de cada fase («Repartiendo las tarjetas…» / «Esta tarjeta es solo
   tuya.»).
6. **La reapertura no parpadea.** Fallo encontrado durante el recorrido: como `GroupView` no
   desmonta el componente, al reabrir (un re-sorteo) se pintaba un fotograma de la tarjeta
   anterior —el foco entraba ahí y se perdía con ella—. La fase se reinicia ahora durante el
   render (`if (reeledFor !== open) { … setPhase('reel') }`), no en un efecto.

## Cómo se verificó

Chrome real por CDP, **teclado real** (`Input.dispatchKeyEvent` de `Tab`, `Shift+Tab`, `Escape`,
`Enter`), nunca `dispatchEvent` sintético. Montaje: `hx-reveal.html` + `src/hx-reveal-probe.tsx`
en el proyecto (servidos con `vite --port 5177 --strictPort`), sobre un fondo con un enlace, tres
botones, un campo y —para re-verificar `Sheet` tras el refactor— una hoja con un campo y tres
botones. La sonda se ha retirado del árbol de trabajo; su código queda copiado, entero y
verificado, en el apéndice de este informe y en el espacio de la tarea.

### RevealOverlay · tarjeta con lista (dos controles)

| Momento | Foco |
| --- | --- |
| `Enter` en «Ver mi tarjeta» | el panel (`role=dialog`, `tabIndex={-1}`); mutaciones del DOM medidas dentro de la página: reel a los 9 ms, **tarjeta a los 2622 ms** |
| 3 `Tab` + `Shift+Tab` durante el reel (sin controles) | sigue el panel, `dentro=true` en los cuatro |
| La tarjeta se asienta | el titular «Le regalas a Luis» |
| `Tab` ×3 | «Abrir su lista» → «Entendido» → **vuelve a «Abrir su lista»** |
| `Shift+Tab` desde el primero | «Entendido» (último del panel) |
| 30 `Tab` | 30 `focusin`, **0 fuera del panel**; ciclo de 2 paradas |
| `focus()` sobre `#bg-field` y sobre `#bg-tail` | neutralizado: el foco se queda en «Abrir su lista» |
| `Escape` | cierra; foco en `#open-reveal` («Ver mi tarjeta») |
| `Tab` tras cerrar | alcanza `#open-empty`: **la trampa se libera** |
| Reapertura con `Enter` (caso re-sorteo) | primer fotograma ya el reel: ni parpadeo de la tarjeta vieja ni foco perdido |
| Clic de ratón en «Entendido» | cierra; foco en el disparador |
| Clic de ratón en «Abrir su lista» | `onOpenList` disparado (contador 1); foco en el disparador |

### RevealOverlay · los dos estados de lista

| Escenario | Foco al abrir | Controles | 5 `Tab` + `Shift+Tab` | `Escape` |
| --- | --- | --- | --- | --- |
| Sin deseos (`wishes=[]`) | titular «Le regalas a Luis» | sólo «Entendido» | 0 fuera del panel | foco en «Abrir sin lista» |
| Sin sorteo (`recipient=null`) | «Todavía no se ha hecho el sorteo.» | sólo «Entendido» | 0 fuera del panel | foco en «Abrir sin sorteo» |

### Árbol de accesibilidad (CDP `Accessibility.getFullAXTree`)

| Fase | `role` | `name` | `modal` |
| --- | --- | --- | --- |
| reel | `dialog` | «REPARTIENDO LAS TARJETAS…» | `true` |
| tarjeta | `dialog` | «ESTA TARJETA ES SOLO TUYA.» | `true` |

El nombre sale de la línea visible de cada fase (`aria-labelledby`), no de una etiqueta fija.
El `name` llega en mayúsculas porque el `tracking-wide uppercase` de la clase es lo que resuelve
Chrome; el texto del catálogo es «Repartiendo las tarjetas…».

### `Sheet`, re-verificado tras sacar el efecto al hook

| Momento | Foco |
| --- | --- |
| `Enter` en «Abrir hoja» | `#sheet-name` (primer campo) |
| 24 `Tab` | **0 fuera del panel** (ciclo: campo → «Cancelar» → «Guardar» → ✕) |
| `Shift+Tab` desde el primero | ✕ «Cerrar» (`aria-label` traducido, clave `common.close`) |
| `focus()` al input del fondo | neutralizado: se queda en el ✕ |
| `Escape` | cierra; foco en `#open-sheet` |
| `Tab` tras cerrar | sale al fondo: la trampa se libera |

### Sondas

- `npx tsc --noEmit`: **0 errores** (árbol completo, con la sonda archivada dentro y fuera).
- `npx vitest run`: **74/74** en 12 ficheros.
- La app real (`/`) arranca sin errores de consola con los cambios dentro (pantalla de entrada).
- No hay prueba unitaria para el hook: el proyecto corre vitest sin entorno DOM y añadir `jsdom`
  sería una dependencia nueva, que la tarjeta excluye. La evidencia es el recorrido de teclado.

## Capturas (adjuntas a la tarjeta)

`evidencia-reveal-reel.png` (fase reel, foco en el panel, sin anillo alrededor de la tarjeta:
el contenedor es destino de foco, no un control), `evidencia-reveal-tarjeta.png` (anillo
`:focus-visible` sobre «Abrir su lista» tras tabular), `evidencia-reveal-sin-lista.png`,
`evidencia-reveal-sin-sorteo.png`, `evidencia-sheet-refactor.png`. Las capturas ilustran; lo que
demuestra la contención es el registro de teclado de arriba.

## Notas para quien siga

- **Al cerrar desde «Abrir su lista»** el flujo real navega (`GroupView` → `#/g/:id/wishes`), así
  que el disparador puede estar ya desmontado y `trigger.focus()` es un no-op. Es el mismo
  comportamiento que tenía antes de esta tarjeta y afecta a toda la app (una navegación por hash
  no mueve el foco). No lo he tocado: cambiar el foco tras navegar es una decisión de producto.
- **El reveal se abre solo** (`GroupView` lo lanza al detectar el sorteo, no hay botón), así que
  en producción el disparador suele ser `body`: el foco vuelve al principio del documento y el
  primer `Tab` empieza por la cabecera. Los disparadores de las tablas de arriba son los de la
  sonda. Ofrecer «Ver mi tarjeta otra vez» desde la pestaña del sorteo es una pieza de producto
  que no existe y que no me invento aquí.
- **No se ha tocado** `src/styles/app.css` (44 px y `:focus-visible` siguen como estaban) ni
  ninguna clave de `src/i18n/*`.

## Apéndice: la sonda, tal cual se ejecutó

`hx-reveal.html`

```html
<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>Sonda · RevealOverlay</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/hx-reveal-probe.tsx"></script>
  </body>
</html>
```

`src/hx-reveal-probe.tsx` (compiló con `tsc --noEmit` y reprodujo el recorrido al re-ejecutarla
desde esta copia)

```tsx
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from './i18n';
import { RevealOverlay } from './components/RevealOverlay';
import { Sheet, inputClass } from './components/Sheet';
import type { Member } from './data/groups';
import type { Wish } from './lib/wishes';
import './styles/app.css';

const members: Member[] = [
  { uid: 'm1', displayName: 'Marta', photoURL: '', role: 'owner', joinedAt: null },
  { uid: 'm2', displayName: 'Luis', photoURL: '', role: 'admin', joinedAt: null },
  { uid: 'm3', displayName: 'Nuria', photoURL: '', role: 'member', joinedAt: null },
];

const wish = (id: string, title: string): Wish => ({
  id, recipientUid: 'm2', createdByUid: 'm2', audience: 'group', title, description: null,
  category: null, url: null, imageUrl: null, storeName: null, state: null,
});

const wishes = [wish('w1', 'Una tetera de hierro'), wish('w2', 'Zapatillas de trail'), wish('w3', 'Un libro de cocina')];

declare global {
  interface Window {
    __focusLog?: { seq: number; where: string; id: string; text: string; inside: boolean }[];
    __probe?: { openList: number };
  }
}

type Scenario = 'full' | 'noList' | 'undrawn';

function Probe() {
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    window.__focusLog = [];
    window.__probe = { openList: 0 };
    let seq = 0;
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const panel = document.querySelector('[role="dialog"]');
      seq += 1;
      window.__focusLog?.push({
        seq,
        where: target.tagName.toLowerCase(),
        id: target.id,
        text: (target.getAttribute('aria-label') ?? target.textContent ?? '').trim().slice(0, 60),
        inside: panel ? panel.contains(target) || target === panel : false,
      });
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);

  const open = (next: Scenario) => () => setScenario(next);

  return (
    <div className="mx-auto max-w-md space-y-4 p-5">
      <header className="space-y-2">
        <p className="text-sm font-semibold uppercase tracking-wide text-muted">Fondo del grupo</p>
        <a id="bg-link" href="#/g/demo/wishes" className="block text-sm underline">Lista del grupo</a>
        <button id="open-reveal" type="button" className="touch-target rounded-xl bg-primary px-4 text-sm font-semibold text-surface" onClick={open('full')}>Ver mi tarjeta</button>
        <button id="open-empty" type="button" className="touch-target rounded-xl border border-border px-4 text-sm font-semibold" onClick={open('noList')}>Abrir sin lista</button>
        <button id="open-undrawn" type="button" className="touch-target rounded-xl border border-border px-4 text-sm font-semibold" onClick={open('undrawn')}>Abrir sin sorteo</button>
        <label className="block text-sm">
          Buscar
          <input id="bg-field" type="text" className="mt-1 w-full rounded-lg border border-border px-3" />
        </label>
        <button id="bg-tail" type="button" className="touch-target rounded-xl border border-border px-4 text-sm">Acción del fondo</button>
        <button id="open-sheet" type="button" className="touch-target rounded-xl border border-border px-4 text-sm font-semibold" onClick={() => setSheetOpen(true)}>Abrir hoja</button>
      </header>

      <Sheet
        open={sheetOpen}
        title="Ajustes de la sonda"
        onClose={() => setSheetOpen(false)}
        footer={
          <>
            <button id="sheet-cancel" type="button" className="touch-target flex-1 rounded-xl border border-border px-4 text-sm" onClick={() => setSheetOpen(false)}>Cancelar</button>
            <button id="sheet-save" type="button" className="touch-target flex-1 rounded-xl bg-primary px-4 text-sm font-semibold text-surface" onClick={() => setSheetOpen(false)}>Guardar</button>
          </>
        }
      >
        <label className="block text-sm">
          Nombre del grupo
          <input id="sheet-name" type="text" className={`mt-1 ${inputClass}`} />
        </label>
      </Sheet>

      <RevealOverlay
        open={scenario !== null}
        members={members}
        recipient={scenario === 'undrawn' ? null : members[1]!}
        wishes={scenario === 'noList' || scenario === 'undrawn' ? [] : wishes}
        onClose={() => setScenario(null)}
        onOpenList={() => {
          if (window.__probe) window.__probe.openList += 1;
          setScenario(null);
        }}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <I18nProvider>
    <Probe />
  </I18nProvider>,
);
```

La copia íntegra (con los comentarios de cabecera) está en el espacio de la tarea como
`hx-reveal-probe.tsx`. Para repetir el recorrido: copiar los dos ficheros al proyecto, levantar
`vite --port 5177 --strictPort`, abrir `http://localhost:5177/hx-reveal.html` con
`localStorage.setItem('giftscraft.locale','es')` y emitir `Input.dispatchKeyEvent` reales.
