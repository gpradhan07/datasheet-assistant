const SHAPE = "M6.5 9l3-6.2c1.2 0 2 .9 2 2V8h3.7a1.5 1.5 0 0 1 1.5 1.8l-1.1 5.5a1.5 1.5 0 0 1-1.5 1.2H6.5M6.5 9v7.5H3.5V9z";

export const Thumb = ({ up }: { up: boolean }) => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><path d={SHAPE} transform={up ? undefined : "rotate(180 10 10)"} /></svg>
);

export const Thumbs = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" className="both">
    <path d={SHAPE} transform="translate(-1.6 -1.2) scale(.68)" />
    <path d={SHAPE} transform="translate(21.6 21.2) rotate(180) scale(.68)" />
  </svg>
);
