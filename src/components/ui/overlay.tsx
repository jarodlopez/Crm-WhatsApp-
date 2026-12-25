'use client';

import clsx from 'clsx';
import { X, type LucideIcon } from 'lucide-react';
import { Dialog as RadixDialog, DropdownMenu, Popover as RadixPopover, Tabs as RadixTabs } from 'radix-ui';
import { useState, type ReactNode } from 'react';
import { Button, IconButton } from './button';

/** Ventana centrada en escritorio y hoja inferior en móvil. */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 animate-veil bg-veil" />
        <RadixDialog.Content
          aria-describedby={description ? undefined : undefined}
          className={clsx(
            'fixed z-50 flex flex-col bg-panel shadow-pop',
            'inset-x-0 bottom-0 max-h-[92dvh] animate-rise rounded-t-2xl border-t border-line-strong',
            'sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-h-[86dvh] sm:w-[calc(100vw-3rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:animate-in sm:rounded-2xl sm:border',
            { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' }[size],
          )}
        >
          <header className="flex items-start gap-4 px-5 pt-5 pb-3">
            <div className="min-w-0 flex-1">
              <RadixDialog.Title className="text-lg font-semibold tracking-tight">
                {title}
              </RadixDialog.Title>
              {description ? (
                <RadixDialog.Description className="mt-1 text-sm text-ink-2">
                  {description}
                </RadixDialog.Description>
              ) : (
                <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
              )}
            </div>
            <RadixDialog.Close asChild>
              <IconButton label="Cerrar" icon={X} size="sm" className="-mt-1 -mr-1.5" />
            </RadixDialog.Close>
          </header>
          {children && (
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
          )}
          {footer && (
            <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {footer}
            </footer>
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/** Panel lateral a pantalla completa en móvil */
export function Sheet({
  open,
  onClose,
  title,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 animate-veil bg-veil" />
        <RadixDialog.Content
          className={clsx(
            'fixed inset-y-0 right-0 z-50 flex w-full animate-slide flex-col border-l border-line-strong bg-panel shadow-pop',
            wide ? 'sm:max-w-2xl' : 'sm:max-w-md',
          )}
        >
          <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
            <RadixDialog.Title className="min-w-0 flex-1 truncate text-base font-semibold">
              {title}
            </RadixDialog.Title>
            <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
            <RadixDialog.Close asChild>
              <IconButton label="Cerrar" icon={X} />
            </RadixDialog.Close>
          </header>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">{children}</div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/** Pide confirmación antes de algo difícil de deshacer */
export function Confirm({
  open,
  onClose,
  title,
  description,
  action,
  danger = false,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: ReactNode;
  action: string;
  danger?: boolean;
  onConfirm: () => Promise<boolean | void> | void;
}) {
  const [pending, setPending] = useState(false);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={pending}
            onClick={async () => {
              setPending(true);
              try {
                const done = await onConfirm();
                if (done !== false) onClose();
              } finally {
                setPending(false);
              }
            }}
          >
            {action}
          </Button>
        </>
      }
    />
  );
}

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  onSelect?: () => void;
  href?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Marca la opción actual */
  checked?: boolean;
  hint?: string;
}

export type MenuEntry = MenuItem | 'separador' | { heading: string };

export function Menu({
  trigger,
  items,
  align = 'end',
  side,
}: {
  trigger: ReactNode;
  items: (MenuEntry | false | null)[];
  align?: 'start' | 'end';
  side?: 'top' | 'right' | 'bottom' | 'left';
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="scroll-thin z-60 max-h-[min(28rem,var(--radix-dropdown-menu-content-available-height))] min-w-52 max-w-80 animate-in overflow-y-auto rounded-xl border border-line-strong bg-raised p-1 shadow-pop"
        >
          {items.map((item, i) => {
            if (!item) return null;
            if (item === 'separador') {
              return <DropdownMenu.Separator key={i} className="my-1 h-px bg-line" />;
            }
            if ('heading' in item) {
              return (
                <DropdownMenu.Label key={i} className="px-2.5 pt-2 pb-1 text-xs text-ink-3">
                  {item.heading}
                </DropdownMenu.Label>
              );
            }
            const Icon = item.icon;
            return (
              <DropdownMenu.Item
                key={i}
                disabled={item.disabled}
                onSelect={item.onSelect}
                className={clsx(
                  'flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-45 data-[highlighted]:bg-hover',
                  item.danger ? 'text-bad' : item.checked ? 'text-lime-text' : 'text-ink',
                )}
              >
                {Icon && <Icon aria-hidden className="size-4 shrink-0 opacity-80" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{item.label}</span>
                  {item.hint && <span className="block text-xs text-ink-3">{item.hint}</span>}
                </span>
                {item.checked && <span className="size-1.5 rounded-full bg-lime" aria-label="Actual" />}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function Popover({
  trigger,
  children,
  align = 'end',
  side,
  open,
  onOpenChange,
  className,
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'right' | 'bottom' | 'left';
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}) {
  return (
    <RadixPopover.Root open={open} onOpenChange={onOpenChange}>
      <RadixPopover.Trigger asChild>{trigger}</RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          align={align}
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className={clsx(
            'scroll-thin z-60 max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1rem)] animate-in overflow-y-auto rounded-xl border border-line-strong bg-raised shadow-pop outline-none',
            className,
          )}
        >
          {children}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  children,
  className,
}: {
  tabs: { value: T; label: string; count?: number | null }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <RadixTabs.Root
      value={value}
      onValueChange={(v) => onChange(v as T)}
      className={className}
    >
      <RadixTabs.List
        aria-label={label}
        className="scroll-none flex gap-1 overflow-x-auto border-b border-line px-3"
      >
        {tabs.map((t) => (
          <RadixTabs.Trigger
            key={t.value}
            value={t.value}
            className="group relative flex h-11 shrink-0 items-center gap-1.5 px-2 text-[0.8125rem] font-medium text-ink-3 transition-colors hover:text-ink data-[state=active]:text-ink"
          >
            {t.label}
            {t.count ? (
              <span className="num rounded-full bg-hover px-1.5 text-2xs text-ink-2 group-data-[state=active]:bg-lime-soft group-data-[state=active]:text-lime-text">
                {t.count}
              </span>
            ) : null}
            <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-lime opacity-0 group-data-[state=active]:opacity-100" />
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {children}
    </RadixTabs.Root>
  );
}

export function TabPanel({ value, children }: { value: string; children: ReactNode }) {
  return (
    <RadixTabs.Content value={value} className="outline-none">
      {children}
    </RadixTabs.Content>
  );
}
