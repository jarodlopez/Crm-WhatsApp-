import 'server-only';
import { getSecurityRules } from 'firebase-admin/security-rules';
import { parseFirebaseConfig } from '@/shared/firebase-config';
import { chatsByStatus, leadList, waitingChats } from '@/shared/queries';
import type { Member, UserProfile } from '@/shared/types';
import { parseKey } from '../crypto';
import { ensureDemo, removeDemo } from '../demo/seed';
import { env } from '../env';
import { conflict, invalid } from '../errors';
import { auth, db, firebaseApp, passwordLink } from '../firebase';
import { buildQuery } from '../query';
import { ensurePlans } from './platform';
import { localRules } from './publish';

/** Revisión de la instalación y primeros pasos. Se protege con SETUP_KEY. */

export type CheckState = 'ok' | 'falta' | 'aviso' | 'opcional';
export interface Check {
  id: string;
  label: string;
  state: CheckState;
  detail: string;
}

const clientConfig = () => parseFirebaseConfig(process.env.NEXT_PUBLIC_FIREBASE_CONFIG ?? '');
const why = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Lo único que se dice sin clave: qué falta para poder empezar. */
export function publicStatus() {
  return {
    client: env.useEmulators || clientConfig() !== null,
    server: env.useEmulators || env.serviceAccount !== null,
    demo: env.demo,
    open: env.setupKey.length > 0,
  };
}

async function attempt(
  id: string,
  label: string,
  fix: string,
  task: () => Promise<string>,
): Promise<Check> {
  try {
    return { id, label, state: 'ok', detail: await task() };
  } catch (error) {
    console.error('Instalación:', id, why(error));
    return { id, label, state: 'falta', detail: `${fix} (${why(error).slice(0, 200)})` };
  }
}

/** Las consultas reales del CRM: si a una le falta su índice, Firestore la rechaza. */
async function checkIndexes(): Promise<Check> {
  const base = { id: 'indices', label: 'Índices de Firestore' };
  const actor = { id: 'revision', role: 'asesor', teamIds: ['revision'] } as unknown as Member;
  const specs = [
    chatsByStatus(actor, 'abierta', 1),
    waitingChats(actor, 1),
    leadList(actor, { sort: 'recientes' }, 1),
    leadList(actor, { sort: 'valor' }, 1),
  ];
  try {
    await Promise.all(specs.map((s) => s && buildQuery('revision', s).get()));
    return { ...base, state: 'ok', detail: 'Creados y listos' };
  } catch (error) {
    if (why(error).includes('building')) {
      return { ...base, state: 'aviso', detail: 'Se están creando. Volvé a revisar en unos minutos' };
    }
    console.error('Instalación: índices', why(error));
    return { ...base, state: 'falta', detail: 'Publicalos abajo. Tardan unos minutos en crearse' };
  }
}

async function checkRules(): Promise<Check> {
  const base = { id: 'reglas', label: 'Reglas de seguridad de Firestore' };
  if (env.useEmulators) return { ...base, state: 'ok', detail: 'Las carga el emulador' };
  try {
    const [{ source }, local] = await Promise.all([
      getSecurityRules(firebaseApp()).getFirestoreRuleset(),
      localRules(),
    ]);
    if (source.some((f) => f.content.trim() === local.trim())) {
      return { ...base, state: 'ok', detail: 'Publicadas y al día' };
    }
    return source.some((f) => f.content.includes('Kodialabs CRM'))
      ? { ...base, state: 'aviso', detail: 'Son de una versión anterior. Publicalas de nuevo abajo' }
      : { ...base, state: 'falta', detail: 'Hay otras reglas. Publicá las del CRM abajo' };
  } catch (error) {
    console.error('Instalación: reglas', why(error));
    return { ...base, state: 'aviso', detail: 'No pudimos comprobarlas. Publicalas abajo o revisá en Firebase, Firestore, Reglas, que empiecen con “Kodialabs CRM”' };
  }
}

/** ¿Quedan negocios de ejemplo después de apagar la demo? */
async function demoLeft(): Promise<boolean> {
  if (env.demo || !(env.useEmulators || env.serviceAccount)) return false;
  try {
    return !(await db().collection('tenants').where('demo', '==', true).limit(1).get()).empty;
  } catch {
    return false;
  }
}

export async function fullStatus(): Promise<Check[]> {
  const config = clientConfig();
  const account = env.serviceAccount;
  const checks: Check[] = [
    {
      id: 'cliente',
      label: 'NEXT_PUBLIC_FIREBASE_CONFIG',
      state: env.useEmulators || config ? 'ok' : 'falta',
      detail: env.useEmulators ? 'Usa los emuladores locales' : config ? `Proyecto ${config.projectId}` : 'Copiá el objeto firebaseConfig desde Firebase y volvé a desplegar',
    },
    {
      id: 'servidor',
      label: 'FIREBASE_SERVICE_ACCOUNT',
      state: env.useEmulators || (account && (!config || config.projectId === account.projectId)) ? 'ok' : 'falta',
      detail: env.useEmulators
        ? 'Usa los emuladores locales'
        : !account
          ? 'Pegá el archivo JSON completo de la cuenta de servicio'
          : config && config.projectId !== account.projectId
            ? `Es de otro proyecto (${account.projectId}). Debe ser ${config.projectId}`
            : `Proyecto ${account.projectId}`,
    },
  ];
  if (env.useEmulators || account) {
    checks.push(
      ...(await Promise.all([
        attempt('firestore', 'Base de datos', 'Creá la base de datos en Firebase, Firestore', async () => {
          await db().collection('locks').limit(1).get();
          return 'Responde bien';
        }),
        checkIndexes(),
        checkRules(),
        attempt('acceso', 'Acceso con correo', 'Activá Authentication y el proveedor Correo/contraseña', async () => {
          await auth().listUsers(1);
          return 'Authentication responde. Confirmá que Correo/contraseña esté activado';
        }),
        attempt('superadmin', 'Cuenta de superadmin', 'Creala abajo', async () => {
          const snap = await db().collection('users').where('superadmin', '==', true).limit(5).get();
          const real = snap.docs.filter((d) => d.data().demo !== true).length;
          if (real === 0) throw new Error('todavía no hay ninguna');
          return real === 1 ? 'Hay una' : `Hay ${real}`;
        }),
      ])),
    );
  }
  const has = (id: string, label: string, ok: boolean, good: string, bad: string, missing: CheckState = 'falta'): void => {
    checks.push({ id, label, state: ok ? 'ok' : missing, detail: ok ? good : bad });
  };
  has('cifrado', 'ENCRYPTION_KEY', parseKey(env.encryptionKey) !== null, 'Válida. No la cambiés: los tokens guardados dependen de ella', 'Hacen falta 32 bytes. Generala con: openssl rand -base64 32');
  has('cron', 'CRON_SECRET', env.cronSecret.length >= 16, 'Lista', 'Poné un texto largo al azar: protege las tareas automáticas');
  const left = await demoLeft();
  has(
    'demo',
    'Modo demo',
    !env.demo && !left,
    'Apagado',
    left
      ? 'Apagado, pero sus negocios de ejemplo siguen guardados. Podés borrarlos abajo'
      : 'Encendido: cualquiera con la dirección entra a los negocios de ejemplo. Apagalo al empezar con clientes reales',
    'aviso',
  );
  has('meta_clave', 'META_APP_SECRET', env.meta.appSecret !== '', 'Lista: se valida la firma de cada mensaje', 'Hace falta para recibir mensajes reales de WhatsApp', 'opcional');
  has('meta_token', 'META_VERIFY_TOKEN', env.meta.verifyToken !== '', 'Listo', 'Hace falta para conectar el webhook en Meta', 'opcional');
  has('registro', 'Conexión con un clic (Embedded Signup)', env.meta.embeddedSignup && env.meta.appId !== '', 'Encendida', 'Apagada. Se activa con NEXT_PUBLIC_META_EMBEDDED_SIGNUP=true cuando Meta apruebe tu app', 'opcional');
  has('archivos', 'Almacenamiento de archivos', env.mediaBucket !== '', `Usa el bucket ${env.mediaBucket}`, 'Los archivos se guardan en Firestore. Conectá un bucket si vas a mover muchas fotos o videos', 'opcional');
  return checks;
}

/** Crea la cuenta o le suma el permiso si el correo ya existe. */
export async function createSuperadmin(input: { name: string; email: string }): Promise<{ link: string }> {
  let user = await auth()
    .getUserByEmail(input.email)
    .catch((error: { code?: string }) => {
      if (error.code === 'auth/user-not-found') return null;
      throw error;
    });
  if (user?.customClaims?.demo) throw invalid('Ese correo es de una cuenta de demostración');
  user ??= await auth().createUser({ email: input.email, displayName: input.name });
  await auth().setCustomUserClaims(user.uid, { ...user.customClaims, superadmin: true, demo: false });
  const ref = db().collection('users').doc(user.uid);
  const profile = (await ref.get()).data() as UserProfile | undefined;
  await ref.set(
    {
      uid: user.uid,
      email: input.email,
      name: profile?.name || input.name,
      superadmin: true,
      demo: false,
      tenants: profile?.tenants ?? {},
      tenantNames: profile?.tenantNames ?? {},
      createdAt: profile?.createdAt ?? Date.now(),
    } satisfies UserProfile,
    { merge: true },
  );
  await ensurePlans();
  return { link: await passwordLink(input.email) };
}

export async function loadDemo(): Promise<void> {
  if (!env.demo) throw conflict('demo_apagada', 'Primero poné NEXT_PUBLIC_DEMO_MODE=true y volvé a desplegar');
  await ensureDemo(true);
}

/** Con la demo encendida se volvería a cargar sola: por eso se exige apagarla antes. */
export async function deleteDemo(): Promise<void> {
  if (env.demo) throw conflict('demo_encendida', 'Primero poné NEXT_PUBLIC_DEMO_MODE=false y volvé a desplegar');
  await removeDemo();
}
