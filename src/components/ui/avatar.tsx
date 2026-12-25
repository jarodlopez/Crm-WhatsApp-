import clsx from 'clsx';
import type { Light } from '@/shared/sla';
import { colorFor, colorVar } from '@/shared/colors';
import { initials } from '@/shared/text';

const RING: Record<Light, string> = {
  verde: 'stroke-ok',
  amarillo: 'stroke-warn',
  rojo: 'stroke-bad',
  al_dia: 'stroke-transparent',
};

export interface Ring {
  light: Light;
  /** 0 a 1: porción de tiempo consumida */
  progress: number;
}

/**
 * Avatar con el reloj de SLA alrededor: se vacía mientras el cliente espera y
 * queda completo en rojo al vencer. El texto equivalente va en la lista.
 */
export function Avatar({
  name,
  seed,
  size = 40,
  ring,
  status,
  className,
}: {
  name: string;
  seed?: string;
  size?: number;
  ring?: Ring;
  /** Punto de disponibilidad */
  status?: 'disponible' | 'ocupado' | 'ausente';
  className?: string;
}) {
  const color = colorVar(colorFor(seed ?? name));
  const showRing = ring && ring.light !== 'al_dia';
  const stroke = Math.max(2, size * 0.065);
  const radius = (size - stroke) / 2;
  const length = 2 * Math.PI * radius;
  const left = ring ? (ring.light === 'rojo' ? 1 : 1 - ring.progress) : 0;
  const inset = showRing ? stroke + 2 : 0;

  return (
    <span
      aria-hidden
      className={clsx('relative inline-grid shrink-0 place-items-center', className)}
      style={{ width: size, height: size }}
    >
      {showRing && (
        <svg width={size} height={size} className="absolute inset-0 -rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={stroke}
            className="stroke-line"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={length}
            strokeDashoffset={length * (1 - left)}
            className={clsx('transition-[stroke-dashoffset] duration-700', RING[ring.light])}
          />
        </svg>
      )}
      <span
        className="grid place-items-center rounded-full font-semibold"
        style={{
          width: size - inset * 2,
          height: size - inset * 2,
          fontSize: Math.max(9, (size - inset * 2) * 0.36),
          color,
          background: `color-mix(in oklab, ${color} var(--tint), var(--raised))`,
        }}
      >
        {initials(name)}
      </span>
      {status && (
        <span
          className={clsx(
            'absolute right-0 bottom-0 size-2.5 rounded-full ring-2 ring-panel',
            { disponible: 'bg-ok', ocupado: 'bg-warn', ausente: 'bg-ink-3' }[status],
          )}
        />
      )}
    </span>
  );
}
