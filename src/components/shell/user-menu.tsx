'use client';

import {
  Bell,
  Building2,
  CircleDot,
  LogOut,
  Moon,
  Shield,
  Sun,
  UserCog,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAction } from '@/client/action';
import { enterDemo } from '@/client/demo';
import { DEMO } from '@/client/firebase';
import { useAccount, useWorkspace } from '@/client/session';
import { setTheme, useTheme } from '@/client/theme';
import { toast } from '@/client/toast';
import { AVAILABILITY_LABEL, ROLE_LABEL } from '@/shared/labels';
import { AVAILABILITY, ROLES } from '@/shared/types';
import { Avatar } from '../ui/avatar';
import { Menu, type MenuEntry } from '../ui/overlay';

export function UserMenu({ side = 'right' }: { side?: 'right' | 'bottom' | 'top' }) {
  const { me, tenant, allowed, api } = useWorkspace();
  const { profile, superadmin, switchTenant, logout } = useAccount();
  const { run } = useAction();
  const theme = useTheme();
  const router = useRouter();
  const tenants = Object.keys(profile?.tenants ?? {});

  const askPermission = async () => {
    if (!('Notification' in window)) {
      toast.warn('Este navegador no admite notificaciones');
      return;
    }
    const answer = await Notification.requestPermission();
    if (answer === 'granted') toast.ok('Te avisaremos aunque tengás otra pestaña abierta');
    else toast.warn('El navegador bloqueó las notificaciones. Activalas en el candado de la dirección');
  };

  const items: (MenuEntry | false)[] = [
    { heading: `${me.name} · ${ROLE_LABEL[me.role]} en ${tenant.name}` },
    ...(allowed('miembro.propio')
      ? AVAILABILITY.map((a) => ({
          label: AVAILABILITY_LABEL[a],
          icon: CircleDot,
          checked: me.availability === a,
          onSelect: () =>
            void run(
              () => api.send('POST', 'yo/disponibilidad', { availability: a }),
              a === 'disponible' ? 'Ya podés recibir chats' : 'No recibirás chats nuevos',
            ),
        }))
      : []),
    'separador',
    {
      label: theme === 'claro' ? 'Usar modo oscuro' : 'Usar modo claro',
      icon: theme === 'claro' ? Moon : Sun,
      onSelect: () => setTheme(theme === 'claro' ? 'oscuro' : 'claro'),
    },
    {
      label: 'Activar notificaciones',
      icon: Bell,
      onSelect: () => void askPermission(),
    },
    ...(tenants.length > 1
      ? ([
          'separador',
          { heading: 'Cambiar de negocio' },
          ...tenants.map((id) => ({
            label: profile?.tenantNames?.[id] ?? id,
            icon: Building2,
            checked: id === tenant.id,
            onSelect: () => switchTenant(id),
          })),
        ] as MenuEntry[])
      : []),
    ...(DEMO && me.demo
      ? ([
          'separador',
          { heading: 'Probar la demo como' },
          ...ROLES.map((role) => ({
            label: ROLE_LABEL[role],
            icon: UserCog,
            checked: role === me.role,
            onSelect: () =>
              void run(async () => {
                await enterDemo(role);
                router.push('/');
              }),
          })),
          {
            label: 'Superadmin (Kodialabs)',
            icon: Shield,
            onSelect: () =>
              void run(async () => {
                await enterDemo('superadmin');
                router.push('/kodialabs');
              }),
          },
        ] as MenuEntry[])
      : []),
    'separador',
    superadmin && {
      label: 'Panel de Kodialabs',
      icon: Shield,
      onSelect: () => router.push('/kodialabs'),
    },
    {
      label: 'Cerrar sesión',
      icon: LogOut,
      onSelect: () => void run(async () => {
        await logout();
        router.push('/login');
      }),
    },
  ];

  return (
    <Menu
      side={side}
      items={items}
      trigger={
        <button
          type="button"
          aria-label={`Tu cuenta: ${me.name}, ${AVAILABILITY_LABEL[me.availability]}`}
          className="tap rounded-full"
        >
          <Avatar
            name={me.name}
            seed={me.id}
            size={34}
            status={allowed('miembro.propio') ? me.availability : undefined}
          />
        </button>
      }
    />
  );
}
