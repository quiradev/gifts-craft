# Flujo de trabajo: probar en demo (local) y después desplegar

Proceso para una funcionalidad nueva o un arreglo: **primero se prueba en el modo demo local**
(emuladores de Firebase en la máquina del desarrollador, sin tocar producción ni contar en las
estadísticas) y **solo cuando está verde se libera** con un tag `v*` según `docs/DEPLOYMENT.md`.

## 1. Qué es «la demo» y qué no toca

| | Producción | Demo local |
|---|---|---|
| Proyecto Firebase | `giftscraft-c7c9e` | `demo-giftscraft` (sin credenciales) |
| Auth | Google real | Emulador Auth `:9099`, Email/Password de prueba |
| Firestore | Nube, reglas desplegadas | Emulador `:8080`, **mismo `firestore.rules`** |
| App Check | Activado | No existe en el emulador |
| Datos | Los de los usuarios reales | En memoria; se borran al parar el emulador |
| Estadísticas (T88/T89) | Cuentan | **Cero** |
| Cómo arranca | Tag `v*` → `deploy.yml` | `npm run demo:emulators` + `npm run dev` |

La app solo entra en modo demo si la build lleva `VITE_USE_EMULATORS=1`, y esa bandera vive en
`.env.local` (ignorado por git). El CI y el bundle publicado nunca la llevan: sin la bandera, la app
sigue mostrando «Entrar con Google» y habla con el proyecto real. **Nada de lo que se hace en la
demo escribe en `giftscraft-c7c9e`.**

La URL `*.trycloudflare.com` que a veces se comparte es solo **una puerta temporal** al servidor
local de la demo: un túnel saliente de `cloudflared` (plan gratuito de Cloudflare) que reenvía al
puerto local. No aloja la app ni sus datos, no se despliega nada, caduca al parar el proceso y es
pública mientras esté encendida: úsala solo para enseñar la demo a un móvil y ciérrala al terminar.

## 2. Preparar la máquina (una vez)

- Node 24 y Java 21+ (`firebase-tools` 15 exige JDK 21 o superior para los emuladores).
- En la raíz del repo, `.env.local` con una sola línea:
  ```bash
  VITE_USE_EMULATORS=1
  ```
  No hace falta el `.env` real para la demo (el modo emulador usa el proyecto `demo-giftscraft`),
  aunque tenerlo no molesta. `.env.local` está en `.gitignore`: no se sube.

## 3. El ciclo: probar en demo

1. `git pull` en `main` (o trabaja en tu rama; los commits van a `main` según el flujo del repo).
2. Levanta los emuladores en una terminal:
   ```bash
   npm run demo:emulators
   ```
   Quedan Auth en `:9099`, Firestore en `:8080` y la UI de administración en
   `http://localhost:4000` (ver usuarios, editar datos).
3. Levanta la app en otra terminal:
   ```bash
   npm run dev -- --host
   ```
   - En el ordenador: `http://localhost:5173`.
   - En el móvil, **misma Wi-Fi**: `http://<IP-de-ULTRON>:5173`. La app coge el host de la página
     y conecta con los emuladores en `:9099` y `:8080` de esa misma máquina (escuchan en `0.0.0.0`
     desde `firebase.json`).
4. Entra con el login local Email/Password (el emulador de Auth no soporta el popup de Google):
   - «Necesito una cuenta de prueba nueva» crea una cuenta y la recuerda en ese dispositivo; al
     cerrar sesión aparece como botón «Entrar como …».
   - Los enlaces de invitación `#/join/CODE` muestran el mismo login local.
   - Crea tantos usuarios y grupos como quieras: cada uno ve lo que ve la app real porque las
     **reglas se evalúan igual**.
5. Si tocas `firestore.rules`, reinicia los emuladores y corre la suite contra ellos:
   ```bash
   RULES_EMULATOR=1 npm run verify:rules   # dentro de emulators:exec o con los emuladores levantados
   ```
   Referencia: `docs/TASKS.md` T14 y `docs/DEPLOYMENT.md §7`.
6. Comprueba lo que pida el cambio con `npm test`, `npm run lint` y `npm run build`.
7. Al terminar, para los emuladores (Ctrl+C). Los datos de demo desaparecen; si quieres conservar
   un grupo entre sesiones: `firebase emulators:start ... --import ./demo-data --export-on-exit=./demo-data`
   (carpeta fuera de git).

### Demo en el móvil fuera de casa (opcional, temporal)

Solo si hace falta enseñarla sin Wi-Fi compartida. Se sirve la build de demo a través de un proxy
inverso que pone app, Auth y Firestore en el mismo origen HTTPS, y se abre un túnel rápido:

```bash
# 1. build de demo (no toca dist/ si se saca a otra carpeta)
VITE_USE_EMULATORS=1 VITE_EMULATOR_ORIGIN=auto npx vite build --outDir /tmp/demo-dist
# 2. proxy local que sirve esa build y enruta:
#    /identitytoolkit.googleapis.com + /securetoken.googleapis.com -> 127.0.0.1:9099
#    /google.firestore.v1.Firestore (y /v1/projects)               -> 127.0.0.1:8080
# 3. túnel (necesita cloudflared)
npx cloudflared tunnel --url http://127.0.0.1:<puerto-del-proxy>
```

Reglas de seguridad al usar el túnel: es una **URL pública** mientras viva; la demo solo contiene
cuentas de usar y tirar y el proyecto `demo-*`; no pongas en ella datos reales ni config de
producción; páralo y cierra el túnel al acabar. `VITE_EMULATOR_ORIGIN=auto` solo va en esa build de
demo, nunca en `.env.local` ni en producción.

## 4. El ciclo: desplegar cuando la demo está bien

1. Asegúrate de que el árbol está limpio y `.env.local` no aparece en `git status` (está ignorado).
2. En `main`: `npm run release -- AAAA.MM.DD` (o `.1` para un parche). El script corre
   `npm test` + `npm run lint`, empuja `main` si va por delante, crea el tag anotado `v…` y lo
   empuja. El tag dispara `deploy.yml` (verify → Pages, Hosting y reglas de Firestore).
3. Verifica el despliegue según `docs/DEPLOYMENT.md §4` (cabeceras de caché, reglas, aviso de
   versión). Si algo falla, rollback re-ejecutando el workflow sobre el tag anterior.
4. Nada del emulador viaja al despliegue: el CI construye sin `VITE_USE_EMULATORS`, así que el
   bundle publicado usa el proyecto real y Google. Los datos de demo no existen en producción y no
   hay nada que migrar.

## 5. Chuleta

| Quiero… | Comando |
|---|---|
| Probar en demo (PC) | `npm run demo:emulators` + `npm run dev -- --host` → `http://localhost:5173` |
| Probar en demo (móvil, misma Wi-Fi) | `http://<IP-del-PC>:5173` |
| Ver/editar datos de demo | `http://localhost:4000` |
| Reglas en el emulador | `RULES_EMULATOR=1 npm run verify:rules` |
| Tests / tipos / build | `npm test` · `npm run lint` · `npm run build` |
| Desplegar a producción | `npm run release -- AAAA.MM.DD` (tag `v*` en `main` limpio) |
| Volver a una versión anterior | re-ejecutar `deploy.yml` sobre el tag anterior |

Si algo de la app sorprende en la demo, es un fallo real de la app: la demo usa las mismas reglas y
el mismo código que producción. Lo único que no cubre es App Check, el login real de Google y el
comportamiento de los hosts (service worker, caché, latencia); eso se mira en el móvil con la URL
publicada después de desplegar.
