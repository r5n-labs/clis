import type { UnitRecord } from "./reference-graph";

type Range = Readonly<{ start: number; end: number }>;
export type Coverage = Readonly<{ covers(range: Range): boolean; add(range: Range): void }>;

const DEPTH_STRIDE = 2 ** 32;
const POSITION_STRIDE = 2 ** 21;
const NOTHING_COVERED = -1;

export function renderOrder(selected: readonly UnitRecord[]): readonly (readonly UnitRecord[])[] {
  const groups = new Map<number, UnitRecord[]>();
  for (const record of selected) {
    const key = record.depth * DEPTH_STRIDE + record.module.rank;
    const group = groups.get(key);
    if (group) group.push(record);
    else groups.set(key, [record]);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([, group]) => byStart(group));
}

export function renderedCoverage(): (path: string) => Coverage {
  const paths = new Map<string, Range[]>();
  return (path) => {
    const ranges = paths.get(path) ?? [];
    paths.set(path, ranges);
    const earlier = [...ranges].sort((a, b) => a.start - b.start);
    let next = 0;
    let end = NOTHING_COVERED;
    return {
      covers(range) {
        for (let known = earlier[next]; known && known.start <= range.start; known = earlier[next]) {
          end = Math.max(end, known.end);
          next++;
        }
        return end >= range.end;
      },
      add(range) {
        ranges.push(range);
        end = Math.max(end, range.end);
      },
    };
  };
}

function byStart(records: readonly UnitRecord[]): readonly UnitRecord[] {
  if (records.length >= POSITION_STRIDE) return [...records].sort((a, b) => a.unit.start - b.unit.start);
  const keys = new Float64Array(records.length);
  for (let index = 0; index < records.length; index++)
    keys[index] = (records[index]?.unit.start ?? 0) * POSITION_STRIDE + index;
  keys.sort();
  const ordered: UnitRecord[] = [];
  for (const key of keys) {
    const record = records[key % POSITION_STRIDE];
    if (record) ordered.push(record);
  }
  return ordered;
}
