import {
  Activity,
  ChartColumn,
  FlaskConical,
  Inbox,
  ListTodo,
  Megaphone,
  ScrollText,
  Settings,
  SquareKanban,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { Permission } from '@/shared/permissions';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  permission: Permission;
}

export const NAV: NavItem[] = [
  { href: '/bandeja', label: 'Bandeja', icon: Inbox, permission: 'chat.ver' },
  { href: '/leads', label: 'Leads', icon: Users, permission: 'lead.ver' },
  { href: '/pipeline', label: 'Pipeline', icon: SquareKanban, permission: 'lead.ver' },
  { href: '/tareas', label: 'Tareas', icon: ListTodo, permission: 'tarea.usar' },
  { href: '/respuestas', label: 'Respuestas', icon: Zap, permission: 'respuesta.usar' },
  { href: '/campanas', label: 'Campañas', icon: Megaphone, permission: 'campana.ver' },
  { href: '/monitoreo', label: 'Monitoreo', icon: Activity, permission: 'monitoreo.ver' },
  { href: '/analitica', label: 'Analítica', icon: ChartColumn, permission: 'analitica.ver' },
  { href: '/auditoria', label: 'Auditoría', icon: ScrollText, permission: 'auditoria.ver' },
  { href: '/ajustes', label: 'Ajustes', icon: Settings, permission: 'ajustes.gestionar' },
];

export const SIMULATOR: NavItem = {
  href: '/simulador',
  label: 'Simulador',
  icon: FlaskConical,
  permission: 'simulador.usar',
};
