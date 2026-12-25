# Costos y límites

Precios en dólares, consultados el 25 de diciembre de 2026 por buscador, porque el entorno donde se construyó no abre los sitios de Vercel, Firebase ni Meta. **Confirmalos en la página oficial antes de comprometer un precio con un cliente.**

## En resumen

| Etapa | Fijo al mes | Variable |
|---|---|---|
| Demo | $0 | $0 |
| Con clientes que pagan | Vercel Pro, $20 | Mensajes de WhatsApp: el gasto principal. Firebase suma centavos o pocos dólares |

El dominio se paga por año y depende de la extensión y de quién lo venda.

## WhatsApp: el costo que manda

Meta cobra por mensaje **entregado**. El precio depende del país de quien lo recibe.

| Tipo | Resto de Latinoamérica* | Cuándo se cobra |
|---|---|---|
| Marketing (campañas) | $0.0740 | Siempre |
| Utilidad (avisos de algo que pidió) | $0.0113 | Siempre, también dentro de las 24 horas |
| Autenticación | $0.0113 | Siempre |
| Servicio (respuestas normales en el chat) | $0.0113 | Desde el 1 de octubre de 2026. Los primeros 1,000 al mes de cada número son gratis |
| Lo que escribe el cliente | $0 | Nunca |

\* Incluye a Nicaragua y a los países sin tarifa propia. Brasil, México, Colombia, Argentina, Chile y Perú tienen la suya. Varias fuentes de terceros coinciden en estas cifras, y no pude confirmarlas en la lista oficial de Meta. Son las que trae el CRM para estimar, y se cambian en **Ajustes → Bajas y tarifas**.

**Gratis por anuncio.** Si el cliente llega desde un anuncio de clic a WhatsApp y le respondés dentro de las 24 horas, los mensajes de servicio y utilidad no se cobran durante 72 horas.

**Ejemplo.** Un negocio con 1,500 chats al mes y 4 respuestas por chat manda 6,000 mensajes de servicio: paga 5,000, unos **$56**. Una campaña a 1,000 personas suma **$74**. El CRM muestra el consumo del mes por número en **Ajustes → Números**.

**Quién paga.** El método de pago de la cuenta de WhatsApp. Si el número está en tu portafolio, pagás vos y tenés que trasladarlo a tu precio. Con Embedded Signup paga cada cliente directo.

| Límite de Meta | Valor |
|---|---|
| Personas distintas a las que podés iniciarles chat en 24 h | 250 al empezar. Sube a 2,000, 10,000, 100,000 y sin límite según verificación, volumen y calidad. Es uno solo para todos los números del portafolio |
| Velocidad por número | 80 mensajes por segundo |
| A una misma persona | 1 mensaje cada 6 segundos |
| Texto | 4,096 caracteres |
| Archivos | Imagen 5 MB, audio y video 16 MB, documento 100 MB |
| Clientes nuevos con Embedded Signup | 10 cada 7 días al empezar |

## Vercel

| | Hobby | Pro |
|---|---|---|
| Precio | $0 | $20 al mes, con $20 de uso incluidos |
| Uso comercial | **No permitido** | Sí |
| Tareas programadas | 1 vez al día | Cada minuto |
| Duración de una función | 300 s | 800 s |
| Tamaño de cada petición | 4.5 MB | 4.5 MB |

Con unos pocos negocios, el uso debería caber en el crédito incluido. Es una estimación, no una medición: mirá **Usage** el primer mes y poné un límite de gasto en **Settings → Billing → Spend Management**.

## Firebase

| | Spark (gratis) | Blaze (por uso, con lo gratis incluido) |
|---|---|---|
| Lecturas | 50,000 al día | $0.03 cada 100,000 |
| Escrituras | 20,000 al día | $0.09 cada 100,000 |
| Borrados | 20,000 al día | $0.01 cada 100,000 |
| Datos guardados | 1 GiB | Desde $0.15 por GiB al mes |
| Usuarios | 50,000 activos al mes | Igual |
| Correos para cambiar la contraseña | 150 al día | 10,000 al día |
| Al llegar al tope | **Se detiene hasta el día siguiente** | Sigue y cobra |
| Copias de seguridad, Cloud Storage | No | Sí |

Los precios de Blaze son los de `us-east4`, la región que recomienda SETUP.md.

**Cuánto consume el CRM.** Medido en el emulador, sin contar lo que leen las pantallas abiertas:

| Evento | Escrituras | Lecturas |
|---|---|---|
| Primer mensaje de una persona nueva, con reparto | 15 | 4 |
| Cada mensaje siguiente del cliente | 4 | 2 |
| Cada respuesta, con enviado, entregado y leído | 13 | 10 |
| Recarga diaria de la demo | 4,000, y otros tantos borrados | |

Con esos números, el plan gratis alcanza para unos 2,000 mensajes al día entre todos los negocios. El ejemplo de arriba, 12,000 mensajes al mes, cuesta menos de $1 en Blaze, aun sumando las lecturas de cinco personas con la bandeja abierta todo el día.

**Archivos.** Sin `FIREBASE_STORAGE_BUCKET` se guardan en Firestore, hasta 5 MB cada uno. Con un bucket, hasta 16 MB los audios, videos y documentos. Conviene desde que un negocio mueve muchas fotos o videos.

## GitHub

Repositorio y revisiones automáticas (Actions) gratis mientras sea público. Si lo hacés privado, el plan gratis incluye 2,000 minutos de Actions al mes.

## Límites del propio CRM

**Planes que podés vender.** Vienen de ejemplo. Los precios y topes se cambian en la consola de Kodialabs, y el CRM no cobra: solo aplica los topes.

| Plan | Precio de ejemplo | Personas | Números | Leads | Mensajes de campaña al mes |
|---|---|---|---|---|---|
| Inicio | $39 | 3 | 1 | 2,000 | 1,000 |
| Crecimiento | $99 | 12 | 3 | 20,000 | 10,000 |
| Empresa | $249 | 60 | 10 | 200,000 | 100,000 |

**Límites por minuto**, para frenar abusos y errores. Cada persona puede hacer, en cada función, hasta 120 consultas, 90 cambios, 60 envíos de mensajes o 10 operaciones pesadas (importar, exportar, lanzar campañas). En la demo se comparten entre quienes entran con el mismo rol.

## Fuentes

- Meta: [precios](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing), [cambios para mensajes sin plantilla](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages), [límites de envío](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits), [velocidad](https://developers.facebook.com/documentation/business-messaging/whatsapp/throughput/). Tarifas de Latinoamérica según terceros: [nerds.ai](https://www.nerds.ai/en/blog/whatsapp-business-platform-cambios-en-precios), [Voltade](https://voltade.com/resources/guides/whatsapp/whatsapp-business-api-pricing), [StartMessaging](https://startmessaging.com/whatsapp/meta-pricing). [Gallabox](https://docs.gallabox.com/pricing-and-billing/whatsapp-pricing/rate-card) publica cifras algo más altas.
- Vercel: [precios](https://vercel.com/docs/pricing), [plan Pro](https://vercel.com/docs/plans/pro-plan), [plan Hobby](https://vercel.com/docs/accounts/plans/hobby), [límites de funciones](https://vercel.com/docs/functions/limitations), [cron](https://vercel.com/docs/cron-jobs/manage-cron-jobs).
- Firebase: [precios](https://firebase.google.com/pricing), [Firestore por región](https://cloud.google.com/firestore/pricing), [cuotas de Firestore](https://firebase.google.com/docs/firestore/quotas), [límites de Authentication](https://firebase.google.com/docs/auth/limits).
- GitHub: [Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions).
