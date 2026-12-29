/** Thin circuit board lines on both sides of a box. Signals run along them into the box while the app works. */

// Seen from the middle of the box's edge. A line ends in a hole, or runs on to the edge of the screen.
const LINES: { d: string; hole?: [x: number, y: number] }[] = [
  { d: "M1200 -96H88L48 -56H0" },
  { d: "M168 -64H102L66 -28H0", hole: [168, -64] },
  { d: "M168 64H102L66 28H0", hole: [168, 64] },
  { d: "M1200 96H88L48 56H0" },
];

const Side = ({ name }: { name: string }) => (
  <svg width="1" height="1" className={name}>
    {LINES.map(({ d, hole }, i) => (
      <g key={d}>
        <path d={d} />
        <path d={d} className="signal" style={{ animationDelay: `${-((i * 0.47) % 2)}s` }} />
        {hole && <circle cx={hole[0]} cy={hole[1]} r="4" />}
      </g>
    ))}
  </svg>
);

export const Circuit = ({ live }: { live: boolean }) => (
  <div className={live ? "circuit live" : "circuit"} aria-hidden="true"><Side name="one" /><Side name="two" /></div>
);
