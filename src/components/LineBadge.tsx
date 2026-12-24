// Line colours from the Transport for NSW colour chart.
const LINE_COLOURS: Record<string, string> = {
  T1: '#F99D1C', T2: '#0098CD', T3: '#F37021', T4: '#005AA3', T5: '#C4258F',
  T6: '#7C3E21', T7: '#6F818E', T8: '#00954C', T9: '#D11F2F', M1: '#168388',
};
const BUS = '#00B5EF';
const DARK_INK = '#0d1114';

export const lineColour = (name: string, bus = false) => (bus ? BUS : LINE_COLOURS[/^(T\d+|M\d+)/.exec(name)?.[1] ?? ''] ?? '#6F818E');

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
// Whichever of white or near-black has the better contrast on the badge colour.
const inkFor = (bg: string) => (1.05 / (luminance(bg) + 0.05) >= (luminance(bg) + 0.05) / (luminance(DARK_INK) + 0.05) ? '#ffffff' : DARK_INK);

export function LineBadge({ name, bus = false }: { name: string; bus?: boolean }) {
  const bg = lineColour(name, bus);
  return <span className="badge" style={{ background: bg, color: inkFor(bg) }}>{bus ? `Bus ${name}` : name}</span>;
}

/** T2 › T9 for a trip with a change. */
export function LineChain({ names }: { names: { name: string; bus: boolean }[] }) {
  return (
    <>
      {names.map((l, i) => (
        <span key={i} className="chain">
          {i > 0 && <span className="chev" aria-label="then">›</span>}
          <LineBadge name={l.name} bus={l.bus} />
        </span>
      ))}
    </>
  );
}
