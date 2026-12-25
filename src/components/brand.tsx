import clsx from 'clsx';

/** Marca: una burbuja de chat cuya muesca forma la "K" de Kodialabs. */
export function Logo({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={className}>
      <path
        d="M10 1h12a9 9 0 0 1 9 9v12a9 9 0 0 1-9 9H4a3 3 0 0 1-3-3V10a9 9 0 0 1 9-9Z"
        className="fill-lime"
      />
      <path
        d="M11 8.5v15M21.5 8.5 12 17.2m3.6-3.2 6 9.5"
        fill="none"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-lime-ink"
      />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={clsx('inline-flex items-center gap-2.5', className)}>
      <Logo size={30} />
      <span className="text-lg font-semibold tracking-tight">
        Kodialabs <span className="font-normal text-ink-2">CRM</span>
      </span>
    </span>
  );
}
