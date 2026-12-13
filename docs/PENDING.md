# Pendiente de aplicar en tu máquina

Este fichero existe para que no haya que recordar nada de memoria: **lo que está en `main` y todavía
no está aplicado en Firebase**, en orden, con los comandos listos para pegar. Se tacha al hacerlo y
se borra cuando esté todo.

Última actualización: **2026-12-13**.

## Por qué hay algo pendiente

Una parte del código escribe documentos que **solo las reglas de Firestore** pueden proteger:
la sorpresa de una lista (`recipientWishes/{rid}/surprises`, T12) y el cambio de precio (T53). El
sitio se despliega solo en cada push; **las reglas no**. Mientras el ruleset desplegado sea más viejo
que el bundle, esas escrituras se rechazan con `permission-denied` y la app lo dice tal cual.

## 1. Publicar las reglas (obligatorio, antes de nada)

Elige una. La primera no necesita terminal.

**a) Consola** — <https://console.firebase.google.com/project/giftscraft-c7c9e/firestore/rules>
→ pestaña *Reglas* → pega el contenido de `firestore.rules` de este repo → **Publicar**.

**b) CLI**, desde la raíz del repo:

```bash
firebase deploy --only firestore:rules
```

**Qué desbloquea:** añadir un deseo a la lista de otra persona (y que esa persona no lo vea, ni sepa
que existe), borrar una sorpresa propia, y editar el precio de un deseo.

**Cómo se nota:** al abrir la hoja de añadir vuelve a aparecer el selector **«Para quién»**. Con las
reglas viejas aparece en su lugar un aviso y el deseo solo puede ir a tu lista.

## 2. Verificar las reglas contra el proyecto real

```bash
npm run verify:rules
```

- Necesita `.env` con la config del proyecto y el proveedor **Email/Password activo** en Firebase
  (el script crea dos cuentas de usar y tirar y las borra al final).
- El árbol tiene **121 casos**. Los **7 nuevos de T37** son los de la salida: el creador sale y deja
  el puesto a otro; no puede salir dejando el grupo sin nadie al mando; el grupo queda ilegible y no
  borrable para quien se fue; el relevo gobierna y cierra el grupo; la ficha sobrevive marcada; una
  ficha no se puede marcar sin salir de `memberUids`; quien se fue vuelve con el código. Los **6 de la
  sorpresa** siguen ahí: el autor la crea con su estado, el destinatario **no** puede leerla, ni
  listar su bucket, ni leer el estado; cualquier otro miembro sí lee y lista; el autor edita y borra.
- Si uno falla, el script dice **cuál**. Ese es el resultado que hay que leer: no hace falta
  interpretarlo.

## 3. El deseo que ya se publicó

Los deseos creados **antes** de T12 se escribieron en `wishes`, con las reglas viejas, así que el
destinatario los sigue viendo. Se arreglan a mano y son dos clics:

1. Abre el deseo y bórralo (su autor, o un admin).
2. Vuelve a añadirlo. Ahora nace en la ruta privada.

No hay script de migración a propósito: mover documentos de producción con un script que no se puede
probar en el contenedor del agente es peor que dos clics.

## 4. Opcional pero recomendado: que las reglas se desplieguen solas

El job `firestore` de `.github/workflows/deploy.yml` ya publica `firestore.rules` en cada push, pero
la cuenta de servicio **no tiene permiso todavía** y el job lo dice con una anotación:

> Firestore rules NOT deployed — The service account needs `roles/firebaserules.admin`.

Para cerrarlo: IAM → `firebase-adminsdk-…@giftscraft-c7c9e.iam.gserviceaccount.com` → añadir el rol
**Firebase Rules Admin** (`roles/firebaserules.admin`) → guardar. Después, relanzar el workflow
(Actions → Deploy → *Re-run all jobs*) y comprobar que la anotación desaparece. Desde ahí, un push
con reglas nuevas las publica sin que nadie tenga que acordarse.

## Cómo saber que está todo bien (en la app)

1. **Sorpresa**: en un grupo de dos, añade un deseo a la lista del otro. Debe guardarse, y **la otra
   persona no debe verlo** (ni el título). Tú sí, y cualquier tercer miembro también.
2. **Precio**: abre un deseo tuyo y cámbialo. Debe guardarse sin avisos.
3. **Aviso de versión**: con todo desplegado y sin pushes nuevos, pulsa «Recargar»; el aviso **no**
   debe volver. Si vuelve sin que nadie haya desplegado, es un fallo real: dímelo y se persigue con
   el banco local de dos builds.

## Lo que NO hay que hacer

- No editar `firestore.rules` en la consola y dejarlo solo ahí: el repo es la fuente, y el job lo
  volvería a pisar.
- No desplegar reglas con un ruleset que no haya pasado `npm run verify:rules` **si** el cambio toca
  la máquina de estados o la ceguera.
