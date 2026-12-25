import 'server-only';

/** Carga todos los endpoints por negocio en el registro. */
import './admin';
import './chats';
import './leads';
import './work';

export { handle } from '../router';
