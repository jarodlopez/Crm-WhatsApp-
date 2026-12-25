import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AccountProvider } from '@/client/session';
import { THEME_SCRIPT } from '@/client/theme-script';
import { Toaster } from '@/components/ui/feedback';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Kodialabs CRM', template: '%s · Kodialabs CRM' },
  description: 'CRM conversacional para WhatsApp: bandeja en equipo, SLA, leads y campañas.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0a0b09',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <AccountProvider>{children}</AccountProvider>
        <Toaster />
      </body>
    </html>
  );
}
