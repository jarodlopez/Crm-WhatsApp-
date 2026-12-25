# Puesta en marcha

Seguí los pasos en orden. Con la parte A la demo queda en internet, gratis y sin tocar Meta. La parte B conecta tu primer número real. La parte C es la lista antes de cobrarle a alguien.

| Parte | Qué lográs | Pasos |
|---|---|---|
| A | La demo funcionando en tu dirección de Vercel | 1 a 5 |
| B | Un negocio atendiendo por WhatsApp real | 6 a 9 |
| C | Todo listo para clientes que pagan | 10 |

Las consolas cambian sus menús seguido. Entre paréntesis va el nombre en inglés. Si no coincide, buscá el más parecido.

> **Las claves marcadas como SECRETA van solo en Vercel.** Nunca en GitHub, en un chat ni en un correo.

---

## Parte A. La demo en internet

### 1. GitHub: la rama `main`

Vercel publica lo que haya en la rama `main` de `github.com/jarodlopez/Crm-WhatsApp-`.

1. Entrá al repositorio y abrí el selector de ramas. Si `main` ya existe, pasá al punto 3.
2. Si no existe, escribí `main` en ese mismo selector y elegí **Create branch main from claude/affectionate-tesla-24m292**.
3. En **Settings → General → Default branch**, dejá `main`.

El repositorio es público: cualquiera puede leer el código. No contiene claves. Si lo preferís privado, está en **Settings → General → Danger Zone → Change visibility**.

### 2. Vercel: primer despliegue

1. Entrá a [vercel.com](https://vercel.com) con tu cuenta de GitHub.
2. **Add New → Project**, buscá `Crm-WhatsApp-` y tocá **Import**. Si no aparece, tocá **Adjust GitHub App Permissions** y dale acceso a ese repositorio.
3. El nombre del proyecto define tu dirección, por ejemplo `kodialabs-crm.vercel.app`. No cambiés nada más y tocá **Deploy**.
4. Al terminar, abrí la dirección. Vas a ver la página **Instalación** con un cuadro llamado **Claves para Vercel**.
5. Tocá **Copiar todas** y guardalas en un lugar seguro. Las pegás en el paso 4. Se crean en tu navegador y cambian si recargás la página.
6. En **Settings → Environments → Production**, confirmá que la rama sea `main`.

Desde ahora, cada cambio en `main` se publica solo, y cada otra rama recibe su propia dirección de prueba.

### 3. Firebase: base de datos y acceso

1. Entrá a [console.firebase.google.com](https://console.firebase.google.com) y creá un proyecto. Google Analytics no hace falta.
2. **Base de datos.** En **Bases de datos y almacenamiento (Databases & Storage) → Firestore**, tocá **Crear base de datos** y elegí:
   - Edición: **Standard**.
   - ID: vacío, o `(default)`.
   - Ubicación: **us-east4 (Virginia del Norte)**, al lado de los servidores de Vercel. No se puede cambiar después.
   - **Modo de producción**.
3. **Acceso.** En **Seguridad (Security) → Authentication**, tocá **Comenzar**. En **Método de acceso (Sign-in method)** elegí **Correo electrónico/contraseña**, activá solo la primera opción y guardá.
4. **Configuración web.** En el engranaje, **Configuración del proyecto → General → Tus apps**, tocá el ícono `</>`. Ponele un nombre y registrala, sin Hosting. Copiá el bloque `const firebaseConfig = { … };` completo.
5. **Cuenta de servicio.** En **Configuración del proyecto → Cuentas de servicio**, tocá **Generar nueva clave privada**. Baja un archivo `.json`. Es SECRETA: da control total de la base de datos.

### 4. Vercel: pegar las claves

1. En tu proyecto, abrí **Settings → Environment Variables**.
2. Pegá las cinco líneas del paso 2 juntas en el campo **Key**. Vercel las separa solas.
3. Agregá estas dos. El valor va en el campo **Value**:

   | Key | Value |
   |---|---|
   | `NEXT_PUBLIC_FIREBASE_CONFIG` | El bloque `firebaseConfig` del paso 3, tal como lo copiaste |
   | `FIREBASE_SERVICE_ACCOUNT` | Todo el contenido del archivo `.json`. Abrilo con el Bloc de notas, seleccioná todo y copiá. SECRETA |

4. Guardá. En **Deployments**, abrí el menú `⋯` del último y tocá **Redeploy**, sin usar la caché del build anterior.

Cada vez que cambiés una variable hay que volver a desplegar.

### 5. Instalación: reglas, tu cuenta y la demo

1. Abrí `https://TU-PROYECTO.vercel.app/instalacion`, escribí el valor de `SETUP_KEY` y tocá **Revisar**.
2. En **Reglas e índices**, tocá **Publicar en Firebase**. Los índices tardan unos minutos en crearse: tocá **Revisar** cada tanto hasta que digan **Listo**. Si falla, mirá [Problemas frecuentes](#problemas-frecuentes).
3. En **Tu cuenta de superadmin**, poné tu nombre y correo. Copiá el enlace que aparece, abrilo y creá tu contraseña.
4. En **Datos de demostración**, tocá **Cargar demo**.
5. Tocá **Ir a la pantalla de acceso** y entrá con cualquier rol.

**Usuarios de prueba.** Se entra con un clic, sin contraseña:

| Rol | Persona | Qué ve |
|---|---|---|
| Superadmin | Equipo Kodialabs | Negocios, planes y límites. No lee chats de los clientes |
| Admin | Lucía Fernández | Todo en los tres negocios de ejemplo |
| Supervisor | Diego Castillo | Sus equipos, monitoreo de SLA y analítica |
| Asesor | Marcela Ruiz | Sus chats y la cola de su equipo |
| Solo lectura | Roberto Solís | Reportes y campañas, sin chats |

**Un recorrido para mostrarla.** Entrá como Admin en una ventana y como Asesor en otra privada.

1. Admin, **Simulador**: escribí como cliente y elegí que llegó desde un anuncio.
2. Asesor, **Bandeja**: el chat aparece al instante, con el anuncio de origen. Respondé con `/` para usar una respuesta rápida.
3. Admin, **Monitoreo**: mirá el semáforo de SLA. Con **Varios clientes a la vez** en el simulador se ve el reparto.
4. Admin, **Campañas** y **Analítica**: hay 60 días de datos.

La demo se renueva sola cada día. Cualquiera con la dirección puede entrar: si no querés eso, agregá en Vercel la variable `DEMO_ACCESS_CODE` con un código.

---

## Parte B. Un negocio con WhatsApp real

### 6. Crear el negocio

1. Entrá con tu correo de superadmin, en **Entrar con correo y contraseña**.
2. Tocá **Nuevo negocio**. Elegí rubro y plan, y poné nombre y correo de quien lo va a administrar. Puede ser tu mismo correo: en ese caso entrás con tu contraseña de siempre.
3. Si es otra persona, mandale por un medio seguro el enlace que aparece. Con él crea su contraseña.
4. Esa persona entra y completa **Ajustes**: negocio, horario y feriados, personas, equipos y SLA.

El negocio nace con un número simulado, así el equipo practica antes de conectar el real.

### 7. Meta: la app

Se hace una sola vez. **Todos los números de todos tus clientes usan esta misma app**, porque los mensajes llegan firmados con su clave.

1. Necesitás un **portafolio comercial** en [business.facebook.com](https://business.facebook.com). Verificá el negocio en **Configuración → Centro de seguridad**: sin eso, Meta limita cuánto podés enviar.
2. En [developers.facebook.com](https://developers.facebook.com), **Mis apps → Crear app**. Elegí el caso de uso **Conectarte con los clientes a través de WhatsApp (Connect with customers through WhatsApp)** y tu portafolio.
3. En **Configuración de la app → Básica**, copiá el identificador y la clave secreta. Completá la dirección de tu política de privacidad: la pide para publicar la app.
4. En Vercel, agregá estas variables y volvé a desplegar:

   | Key | Value |
   |---|---|
   | `NEXT_PUBLIC_META_APP_ID` | Identificador de la app |
   | `META_APP_SECRET` | Clave secreta de la app. SECRETA |

   `META_VERIFY_TOKEN` ya la pegaste en el paso 4.
5. En la app, **WhatsApp → Configuración → Webhook → Editar**:
   - URL de devolución de llamada: `https://TU-DIRECCION/api/webhooks/whatsapp`
   - Token de verificación: el valor de `META_VERIFY_TOKEN`
   - Tocá **Verificar y guardar**. Después, en **Administrar**, suscribí `messages`, `message_template_status_update` y `user_preferences`.
6. **Publicá la app** (modo activo). Mientras esté en desarrollo, Meta no entrega algunos avisos.

### 8. El número

1. En la app, **WhatsApp → Configuración de la API**. Para la primera prueba podés usar el **número de prueba** que da Meta, gratis y sin arriesgar el tuyo. Escribe solo a los destinatarios que registrés ahí.
2. Para tu número: agregalo y verificalo por SMS o llamada. **Deja de funcionar en la app de WhatsApp del teléfono.** Si está en WhatsApp común, primero hay que borrar esa cuenta. Guardá antes los chats que quieras conservar.
3. Copiá el **ID del número de teléfono** y el **ID de la cuenta de WhatsApp Business**.
4. **Token permanente.** El que muestra esa pantalla vence. En **business.facebook.com → Configuración → Usuarios → Usuarios del sistema**:
   - Agregá uno con rol de administrador.
   - En **Asignar activos**, dale control total de la app y de la cuenta de WhatsApp.
   - **Generar token**: elegí la app, vencimiento **Nunca** y los permisos `whatsapp_business_messaging` y `whatsapp_business_management`. Copialo: se muestra una sola vez. SECRETA.
5. En el CRM, como admin del negocio, **Ajustes → Números → Agregar número → WhatsApp Cloud API**. Pegá los dos ID y el token, y tocá **Guardar y probar**. El token se guarda cifrado y no se vuelve a mostrar.
6. En el menú `⋮` del número, tocá **Registrar en Meta** y elegí un PIN de 6 dígitos. Se hace una vez. Guardá ese PIN.
7. Agregá un método de pago en **WhatsApp Manager**. Sin él no salen plantillas.
8. **Probá**: escribí desde tu teléfono al número. Tiene que aparecer en la Bandeja. Respondé y mirá que pase a entregado y leído.

**Plantillas.** En **Campañas → Plantillas** se crean y se mandan a revisión de Meta. Las que ya tenías se cargan con **Traer de Meta**. Meta puede tardar en aprobarlas.

**Tarifas.** En **Ajustes → Bajas y tarifas** poné el precio que te cobra Meta en tu país. Sirve para estimar el costo de las campañas.

### 9. Dominio

1. En Vercel, **Settings → Domains → Add**, escribí por ejemplo `crm.tudominio.com`.
2. Vercel muestra un registro DNS. Copialo en el sitio donde compraste el dominio y esperá a que Vercel lo marque como válido.
3. Cambiá la dirección del webhook en Meta (paso 7, punto 5) por la del dominio nuevo.
4. En Firebase, **Authentication → Configuración → Dominios autorizados**, agregá el dominio.

---

## Parte C. Antes de cobrar

### 10. Lista

- [ ] **Vercel Pro.** El plan gratis es solo para uso personal, no comercial.
- [ ] **Revisión cada minuto.** El plan gratis permite una tarea programada al día. Mientras alguien tenga el CRM abierto, el SLA, las campañas y los recordatorios se revisan cada minuto. Para que pase también con todo cerrado, ya con Pro, reemplazá la línea `"crons"` de `vercel.json` por:

  ```json
  "crons": [
    { "path": "/api/cron/tick?diario=1", "schedule": "20 9 * * *" },
    { "path": "/api/cron/tick", "schedule": "* * * * *" }
  ]
  ```

  Con el plan gratis ese cambio hace fallar el despliegue.
- [ ] **Firebase Blaze** (pago por uso) con una **alerta de presupuesto** en Google Cloud, Facturación. El plan gratis se detiene al llegar a su tope diario: el CRM dejaría de funcionar hasta el día siguiente.
- [ ] **Copias de seguridad.** En Firestore, pestaña **Recuperación ante desastres (Disaster Recovery)**, programá una copia diaria. Requiere Blaze.
- [ ] **Archivos de hasta 16 MB (opcional).** Sin este paso el tope es 5 MB. Requiere Blaze. En Firebase, abrí **Storage**, tocá **Comenzar** y elegí **modo de producción**. Copiá el nombre del depósito, sin `gs://`, en la variable `FIREBASE_STORAGE_BUCKET` de Vercel y volvé a desplegar.
- [ ] **Apagar la demo.** Poné `NEXT_PUBLIC_DEMO_MODE=false` y volvé a desplegar. En `/instalacion` aparece **Borrar datos de demostración**. Si la querés conservar para vender, hacé otro proyecto de Vercel y otro de Firebase con el mismo repositorio.
- [ ] **Cerrar la instalación.** Borrá `SETUP_KEY` de Vercel y volvé a desplegar.
- [ ] **Guardar `ENCRYPTION_KEY`** en un gestor de contraseñas. Si se pierde, hay que volver a pegar el token de cada número.
- [ ] **Separar las pruebas.** Las ramas de prueba usan la misma base de datos que producción. Cuando haya clientes reales, creá otro proyecto de Firebase y cargá sus claves en Vercel solo para **Preview**.

---

## Más adelante: que cada cliente conecte su número solo

Se llama Embedded Signup y está programado, pero apagado. Encendelo cuando Meta te apruebe:

1. Registrate como **proveedor de tecnología (Tech Provider)** en tu app. Pide negocio verificado y revisión de la app para `whatsapp_business_messaging` y `whatsapp_business_management`.
2. En **Inicio de sesión con Facebook para empresas**, creá una configuración de tipo **WhatsApp Embedded Signup** y copiá su ID. Agregá tu dominio entre los permitidos para el SDK de JavaScript.
3. En Vercel: `NEXT_PUBLIC_META_CONFIG_ID` con ese ID y `NEXT_PUBLIC_META_EMBEDDED_SIGNUP=true`. Volvé a desplegar.
4. En **Ajustes → Números** aparece **Conectar con Facebook**.

Meta permite sumar 10 clientes nuevos cada 7 días al empezar. Cada cliente pone su propio método de pago.

## Actualizar el sistema

Todo cambio que llegue a `main` se publica solo. Si cambian las reglas o los índices, `/instalacion` lo avisa: volvé a poner una `SETUP_KEY`, desplegá y tocá **Publicar en Firebase**.

Para que también eso sea automático, en GitHub, **Settings → Secrets and variables → Actions**, creá el secreto `FIREBASE_SERVICE_ACCOUNT` con el mismo JSON.

## Problemas frecuentes

| Qué pasa | Qué hacer |
|---|---|
| La página dice **Falta conectar Firebase** después de pegar las claves | Falta volver a desplegar, o las variables no están marcadas para Production |
| `FIREBASE_SERVICE_ACCOUNT` es de otro proyecto | El archivo y el bloque `firebaseConfig` tienen que salir del mismo proyecto de Firebase |
| **Publicar en Firebase** dice que no puede crear índices | En [console.cloud.google.com](https://console.cloud.google.com), **IAM**, editá la cuenta `firebase-adminsdk-…` y sumale el rol **Administrador de índices de Cloud Datastore**. Esperá un par de minutos y probá otra vez |
| Sigue sin publicar | Abrí **Cloud Shell** en Google Cloud y corré los comandos de abajo |
| Una pantalla dice que falta un índice o que se está creando | Tardan unos minutos después de publicarlos. Revisá en `/instalacion` y recargá |
| Meta no verifica el webhook | El token tiene que ser idéntico a `META_VERIFY_TOKEN`, y hay que haber desplegado después de cargarlo. Usá la dirección de producción: las de prueba piden iniciar sesión |
| El número quedó **Con error** | El mensaje de Meta aparece debajo del número. Casi siempre es el token: vencido, o sin acceso a esa cuenta de WhatsApp |
| Conecta, pero no llegan mensajes | Revisá que la app esté publicada, que `messages` esté suscrito y que `META_APP_SECRET` sea de esa misma app |
| No deja responder | Pasaron 24 horas desde el último mensaje del cliente. WhatsApp solo permite una plantilla aprobada |
| Una campaña se pausó sola | Meta frenó los envíos: falta de pago, calidad baja o límite. El motivo aparece en la campaña |

Publicar desde Cloud Shell, cambiando `TU_PROYECTO` por el ID de tu proyecto de Firebase:

```bash
git clone https://github.com/jarodlopez/Crm-WhatsApp-.git && cd Crm-WhatsApp-
npx --yes firebase-tools@16.0.1 login --no-localhost
npx --yes firebase-tools@16.0.1 deploy --only firestore --project TU_PROYECTO
```

## Qué no se probó todavía

Todo se probó con emuladores y con respuestas simuladas de Meta. Falta comprobar con cuentas reales: el despliegue en Vercel, la publicación de reglas e índices con un clic, el envío y la recepción por WhatsApp, los archivos en Cloud Storage y Embedded Signup. Si algo de esta guía no coincide con lo que ves, el mensaje de error es la mejor pista.

Los costos y límites de cada servicio están en [COSTOS.md](COSTOS.md).
