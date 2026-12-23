import type { CSSProperties, ReactNode } from 'react';

/** The two textures that make type look like graphite and like a rubber stamp. Rendered once, near the top of the stage. */
export function InkFilters() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      <filter id="tw-pencil" x="-6%" y="-30%" width="112%" height="160%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.85 0.95" numOctaves="2" seed="4" result="n" />
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2.6 1.2 0 0 -0.96" result="m" />
        <feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="2" seed="9" result="w" />
        <feDisplacementMap in="SourceGraphic" in2="w" scale="2.2" xChannelSelector="R" yChannelSelector="G" result="h" />
        <feComposite in="h" in2="m" operator="in" result="g" />
        <feGaussianBlur in="h" stdDeviation=".6" result="s" />
        <feColorMatrix in="s" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 .5 0" result="s2" />
        <feMerge>
          <feMergeNode in="s2" />
          <feMergeNode in="g" />
        </feMerge>
      </filter>
      <filter id="tw-rubber" x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency=".16" numOctaves="3" seed="21" result="n" />
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  4 2 0 0 -1.95" result="m" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="1.6" result="d" />
        <feComposite in="d" in2="m" operator="in" />
      </filter>
    </svg>
  );
}

/** Pencil handwriting. `pen` names the spot on the paper, so only what changed gets written again. */
export function Pen({ pen, size, children }: { pen: string; size?: number | undefined; children: ReactNode }) {
  return (
    <span className="tw-pen" data-pen={pen} style={size ? { fontSize: size } : undefined}>
      {children}
    </span>
  );
}

export function Ornament() {
  return (
    <svg className="tw-orn" viewBox="0 0 220 12" fill="none" stroke="currentColor" aria-hidden="true">
      <path d="M0 6h88M132 6h88" />
      <path d="M94 6c3-6 9-5 10 0 1 5 7 6 10 0M126 6c-3 6-9 5-10 0-1-5-7-6-10 0" strokeWidth="1.2" />
    </svg>
  );
}

/** Plus and minus drawn in pencil, each inside a loose loop. */
export function PencilButton({ sign, label, onClick }: { sign: 'plus' | 'minus'; label: string; onClick: () => void }) {
  const plus = sign === 'plus';
  return (
    <button type="button" aria-label={label} onClick={onClick}>
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <path
          className="tw-o"
          pathLength={100}
          d={
            plus
              ? 'M8.3 5.3C13.2 1.7 21.8 2.4 26.2 7.6 30.6 12.9 30 21.9 24.7 26.4 19.3 30.8 10.1 30.1 5.7 24.6 1.6 19.2 2.6 10.4 8.2 6 10.4 4.3 13 3.4 16 3.3'
              : 'M24.6 6.4C19.8 2.3 10.9 2.6 6.3 8 1.9 13.3 2.6 22.3 8.2 26.7 13.9 31 23 29.7 27.1 23.8 30.9 18.2 29.6 9.7 23.8 5.9 21.3 4.2 18.2 3.5 15 3.8'
          }
        />
        <path
          d={
            plus
              ? 'M10.2 16.8C13.9 16.1 18.3 16.3 22.1 15.6M16.4 10.1C15.9 13.9 16.4 18.1 15.9 22.3'
              : 'M10.6 16.9C13.8 16.1 18 16.3 21.7 15.7'
          }
        />
      </svg>
    </button>
  );
}

/** A printed box that gets a pencil tick. */
export function TickBox({
  kind,
  name,
  checked,
  onChange,
  children,
}: {
  kind: 'radio' | 'checkbox';
  name: string;
  checked: boolean;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <label>
      <input type={kind} name={name} checked={checked} onChange={onChange} />
      <svg viewBox="0 0 26 26" fill="none" aria-hidden="true">
        <rect x="3.5" y="4.5" width="18" height="18" stroke="currentColor" strokeWidth="1.4" />
        <path className="tw-tk1" d="M7 13.5c2 2 3 4 4 6.500 2.500-7 6.500-13 12.500-17.500" pathLength={100} />
      </svg>
      <span>{children}</span>
    </label>
  );
}

/** A slider with the wide green handle. `fill` is 0 to 1. */
export const filled = (fill: number) =>
  ({ '--f': `calc(27px + (100% - 54px) * ${Math.min(1, Math.max(0, fill)).toFixed(4)})` }) as CSSProperties;
