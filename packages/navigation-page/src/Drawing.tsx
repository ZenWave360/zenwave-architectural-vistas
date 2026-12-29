/* The drawing of an archetype (spec:flows/navigation-map#nav-r10): the same one for all the cards of a kind, and nothing of what is in them. */
import type { Archetype, Block } from './archetype.ts';

interface Area { x: number; y: number; w: number; h: number }

/** The most blocks that are drawn for a screen of several views. */
const MOST_BLOCKS = 4;

const Line = ({ x, y, w, h = 8, strong = false }: { x: number; y: number; w: number; h?: number; strong?: boolean }) => <rect className={strong ? 'nm-strong' : 'nm-soft'} x={x} y={y} width={w} height={h} rx={Math.min(3, h / 2)} />;
const Frame = ({ x, y, w, h, isDashed = false }: Area & { isDashed?: boolean }) => <rect className="nm-line" x={x} y={y} width={w} height={h} rx="7" strokeDasharray={isDashed ? '9 7' : undefined} />;

function BlockDrawing({ block, x, y, w, h }: Area & { block: Block }) {
  if (block === 'unknown') return <Frame x={x} y={y} w={w} h={h} isDashed />;
  const rows = h > 60 ? 4 : 3;
  const pad = w > 100 ? 12 : 8;
  const step = (h - 8) / rows;
  const bar = Math.min(8, step * 0.45);
  const wide = w - 2 * pad;
  const at = (row: number) => y + 4 + step * row + (step - bar) / 2;
  return (
    <>
      <Frame x={x} y={y} w={w} h={h} />
      {block === 'list'
        ? (
          <>
            <path className="nm-strong" d={`M${x + 7} ${y}H${x + w - 7}Q${x + w} ${y} ${x + w} ${y + 7}V${y + step + 2}H${x}V${y + 7}Q${x} ${y} ${x + 7} ${y}Z`} />
            {Array.from({ length: rows - 1 }, (_, index) => index + 1).map((row) => (
              <g key={row}>
                {row > 1 && <path className="nm-hair" d={`M${x} ${y + 4 + step * row}H${x + w}`} />}
                <Line x={x + pad} y={at(row)} w={wide * 0.4} h={bar} /><Line x={x + pad + wide * 0.5} y={at(row)} w={wide * 0.2} h={bar} /><Line x={x + pad + wide * 0.8} y={at(row)} w={wide * 0.2} h={bar} />
              </g>
            ))}
          </>
        )
        : Array.from({ length: rows }, (_, row) => (
          <g key={row}><Line x={x + pad} y={at(row)} w={wide * 0.28} h={bar} strong /><Line x={x + pad + wide * 0.38} y={at(row)} w={wide * [0.62, 0.4, 0.52, 0.3][row]!} h={bar} /></g>
        ))}
    </>
  );
}

function areasOf(count: number): Area[] {
  const isGrid = count === 4;
  const [columns, h] = isGrid ? [2, 46] : [count, 98];
  const w = (286 - (columns - 1) * 6) / columns;
  return Array.from({ length: count }, (_, index) => ({ x: 1 + (index % columns) * (w + 6), y: 1 + Math.floor(index / columns) * 52, w, h }));
}

function shapesOf(archetype: Archetype, blocks: Block[]) {
  switch (archetype) {
    case 'several': {
      const shown = blocks.slice(0, MOST_BLOCKS);
      return areasOf(shown.length).map((area, index) => <BlockDrawing key={index} block={shown[index]!} {...area} />);
    }
    case 'form': return (
      <>
        <Line x={1} y={1} w={66} strong /><Frame x={1} y={14} w={286} h={20} />
        <Line x={1} y={41} w={92} strong /><Frame x={1} y={54} w={286} h={20} />
        <rect className="nm-strong" x="211" y="81" width="76" height="18" rx="6" />
      </>
    );
    case 'confirmation': return (
      <>
        <Line x={54} y={14} w={180} h={10} strong /><Line x={94} y={32} w={100} h={10} strong />
        <Frame x={55} y={61} w={82} h={28} /><rect className="nm-strong" x="151" y="60" width="82" height="30" rx="7" />
      </>
    );
    case 'service': return [0, 1, 2].map((row) => (
      <g key={row}><Frame x={1} y={1 + row * 35} w={286} h={27} /><circle className="nm-strong" cx="17" cy={14.5 + row * 35} r="5" /><Line x={32} y={11 + row * 35} w={[160, 104, 196][row]!} /></g>
    ));
    default: return <BlockDrawing block={archetype} x={1} y={1} w={286} h={98} />;
  }
}

export const Drawing = ({ archetype, blocks }: { archetype: Archetype; blocks: Block[] }) => (
  <svg className="nm-drawing" data-archetype={archetype} viewBox="0 0 288 100" width="324" height="112" aria-hidden="true">{shapesOf(archetype, blocks)}</svg>
);
