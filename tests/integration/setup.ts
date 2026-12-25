/** Todo corre contra los emuladores. Nunca se usan credenciales reales. */
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
process.env.GCLOUD_PROJECT = 'demo-kodialabs';
process.env.FIREBASE_SERVICE_ACCOUNT = '';
process.env.ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
process.env.CRON_SECRET = 'cron-de-pruebas';
process.env.META_APP_SECRET = 'secreto-de-pruebas';
process.env.META_VERIFY_TOKEN = 'verificacion-de-pruebas';
process.env.NEXT_PUBLIC_DEMO_MODE = 'true';
process.env.NEXT_PUBLIC_META_EMBEDDED_SIGNUP = 'false';
// El simulador responde al instante.
process.env.SIM_SPEED = '0';

// FIRESTORE_PREFER_REST=true prueba por REST, como en producción. La librería
// exige una credencial aunque hable con el emulador: "owner" es la de mentira.
if (process.env.FIRESTORE_PREFER_REST === 'true') {
  const { GoogleAuth, OAuth2Client } = await import('google-auth-library');
  const client = new OAuth2Client();
  client.setCredentials({ access_token: 'owner' });
  GoogleAuth.prototype.getClient = async () => client;
}

export {};
