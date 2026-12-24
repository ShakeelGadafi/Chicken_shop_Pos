const SKIN = '#f2c79d';
const LEG = '#e6ac78';
const LIGHT = '#fae0c5';
const BONE = '#fffaf0';
const MEAT = '#efad97';
const MEAT_LIGHT = '#f8cfc0';
const DARK = '#9c463f';
const DARK_LIGHT = '#bd6a61';

const shine = { fill: 'none', strokeLinecap: 'round' };
const bone = (
  <>
    <path d="M458 84l24-22" stroke={BONE} strokeWidth="14" strokeLinecap="round" />
    <circle cx="480" cy="54" r="10" fill={BONE} />
    <circle cx="492" cy="67" r="10" fill={BONE} />
  </>
);
const leg = (
  <>
    <path d="M322 196c-22-34 8-76 56-76 32 0 52-24 74-44l20 19c-16 26-26 40-38 64-22 44-92 64-112 37z" fill={LEG} />
    <path d="M346 160c6-14 20-22 38-22" stroke="#f4cda6" strokeWidth="8" {...shine} />
  </>
);

/** On its side, on a line at y = 208. Also lies on the scale of the login page. */
export const WholeChicken = () => (
  <>
    <path d="M196 204c-26-34-4-96 56-114 66-20 150 2 168 58 8 26 0 52-18 60H214c-8 0-14 0-18-4z" fill={SKIN} />
    <path d="M212 140c10-24 34-40 66-44" stroke={LIGHT} strokeWidth="9" {...shine} />
    <path d="M232 160c12-20 46-22 62-2-8 18-34 18-44 34-18-2-26-18-18-32z" fill={LEG} />
    {bone}
    {leg}
  </>
);

// First match wins; [words in the name, viewBox, drawing]
const CUTS = [
  [/boneless|fillet|cube/i, '0 0 64 48', (
    <>
      {[[5, 21, -8], [24, 6, 6], [36, 24, -4]].map(([x, y, turn]) => (
        <g key={x} transform={`rotate(${turn} ${x + 11} ${y + 9})`}>
          <rect x={x} y={y} width="23" height="18" rx="5" fill={MEAT} />
          <path d={`M${x + 6} ${y + 6}h9`} stroke={MEAT_LIGHT} strokeWidth="2.500" {...shine} />
        </g>
      ))}
    </>
  )],
  [/breast/i, '0 0 64 48', (
    <>
      <path d="M57 9c5 7 0 19-10 26-11 8-27 11-36 7-7-3-8-10-2-16C16 18 25 18 33 12 41 5 52 2 57 9z" fill={MEAT} />
      <path d="M22 36c10-1 20-6 26-14M30 38c8-2 14-6 18-10" stroke="#de937d" strokeWidth="1.500" {...shine} />
      <path d="M15 27c5-5 13-6 20-11 4-3 8-6 12-6" stroke={MEAT_LIGHT} strokeWidth="3" {...shine} />
    </>
  )],
  [/leg|thigh|drum/i, '306 36 204 182', <>{bone}{leg}</>],
  [/wing/i, '0 0 64 48', (
    <>
      <path d="M55 7c5 2 4 9-1 13L41 31 31 22 45 9c3-3 7-4 10-2z" fill={SKIN} />
      <path d="M43 30c-5 5-10 3-14 7-6 6-20 7-23-2C3 25 11 15 22 15c9 0 11 6 17 8 5 2 7 4 4 7z" fill={LEG} />
      <path d="M13 28c1-4 4-6 9-6" stroke="#f4cda6" strokeWidth="3" {...shine} />
    </>
  )],
  [/liver/i, '0 0 64 48', (
    <>
      <path d="M8 27C6 14 18 6 29 9c6 1 8 6 14 5 8-2 15 4 14 13-1 10-12 14-19 10-5-2-8 3-14 3-9 0-15-5-16-13z" fill={DARK} />
      <path d="M15 24c1-6 5-9 11-9" stroke={DARK_LIGHT} strokeWidth="3" {...shine} />
    </>
  )],
  [/gizzard/i, '0 0 64 48', (
    <>
      <ellipse cx="23" cy="27" rx="16" ry="14" fill={DARK_LIGHT} />
      <ellipse cx="43" cy="22" rx="15" ry="13" fill={DARK} />
      <path d="M37 17c4-3 9-3 12 0M37 25c4 3 9 3 12 0" stroke={DARK_LIGHT} strokeWidth="2.500" {...shine} />
    </>
  )],
  [/^/, '180 40 326 176', <WholeChicken />],
];

/** A drawing of the cut, so the chicken items do not all look the same until they have photos. */
export function ChickenPicture({ name }) {
  const [, viewBox, drawing] = CUTS.find(([words]) => words.test(name));
  return (
    <svg viewBox={viewBox} aria-hidden className="h-[74%] w-[74%]">
      {drawing}
    </svg>
  );
}
