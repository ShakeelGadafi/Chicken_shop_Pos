import { useEffect, useState } from 'react';
import { WholeChicken } from '@/components/ChickenPicture';
import { formatTime } from '@/lib/utils';

/** The shop counter. The scale's display is the clock. */
export function ShopScale({ className }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 5_000);
    return () => clearInterval(timer);
  }, []);
  const [time, half] = formatTime(now).split(' ');

  return (
    <svg viewBox="0 0 640 500" preserveAspectRatio="xMidYMax meet" aria-hidden className={className}>
      {/* Counter */}
      <rect x="-2000" y="456" width="4640" height="60" fill="#123b73" />
      <rect x="-2000" y="456" width="4640" height="6" fill="#2f6cbf" />

      {/* Eggs */}
      {[52, 86, 120].map((x) => (
        <ellipse key={x} cx={x} cy="420" rx="15" ry="20" fill="#f4e3cf" />
      ))}
      <path d="M28 420h116l-6 31a6 6 0 0 1-6 5H40a6 6 0 0 1-6-5z" fill="#c4b49c" />
      <path d="M28 420h116l-1.500 8H29.500z" fill="#d6c8b2" />

      {/* Rice sack */}
      <path d="M520 344h72c-3 10 14 34 14 66 0 26-5 46-12 46h-76c-7 0-12-20-12-46 0-32 17-56 14-66z" fill="#efe6d6" />
      <path d="M518 330h76l-5 16h-66z" fill="#ddd0b9" />
      <path d="M556 384v44M556 396c-9 0-13-5-13-12 8 0 13 4 13 12zm0 14c-9 0-13-5-13-12 8 0 13 4 13 12zm0-14c9 0 13-5 13-12-8 0-13 4-13 12zm0 14c9 0 13-5 13-12-8 0-13 4-13 12z" fill="#b98f3e" stroke="#b98f3e" strokeWidth="2" strokeLinejoin="round" />

      {/* Scale */}
      <rect x="294" y="236" width="52" height="40" fill="#b9c5d6" />
      <path d="M206 270h228a14 14 0 0 1 13.700 11.200L476 442a12 12 0 0 1-12 14H176a12 12 0 0 1-12-14l28.300-160.800A14 14 0 0 1 206 270z" fill="#f3f6fa" />
      <path d="M166 436h308l1.500 8a11 11 0 0 1-11 12H176a11 11 0 0 1-11-12z" fill="#d5deea" />
      <rect x="216" y="288" width="208" height="84" rx="10" fill="#17191c" />
      <text x="230" y="352" fill="#bfe6cf" fontFamily="var(--font-mono)" fontSize="56" letterSpacing="-2">
        {time}
      </text>
      <text x="410" y="352" textAnchor="end" fill="#bfe6cf" fontFamily="var(--font-mono)" fontSize="20">
        {half}
      </text>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <rect key={i} x={216 + i * 36} y="390" width="28" height="18" rx="5" fill={i === 5 ? '#1d56a5' : '#cbd6e4'} />
      ))}

      {/* Tray */}
      <path d="M112 212h416c4 0 6 3 5 7l-5 13a14 14 0 0 1-13 9H125a14 14 0 0 1-13-9l-5-13c-1-4 1-7 5-7z" fill="#c9d4e2" />
      <rect x="106" y="208" width="428" height="9" rx="4.500" fill="#eef2f7" />

      <WholeChicken />
    </svg>
  );
}
