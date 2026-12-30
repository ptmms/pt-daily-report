/** 자리를 정할 네모 하나. cells 는 차지하는 칸들(작은 것부터 이어진 번호), home 은 이름이 있는 칸 */
export type LaneItem = { cells: number[]; home: number };
/** 칸을 n 으로 나눈 것 중 lane 번째부터 span 만큼 */
export type Lane = { lane: number; span: number; n: number };

const hit = (a: LaneItem, b: LaneItem) => a.cells[0] <= b.cells[b.cells.length - 1] && b.cells[0] <= a.cells[a.cells.length - 1];

/**
 * 여러 칸에 걸친 네모와 거기에 닿는 네모들의 좌우 자리. 한 네모는 차지하는 모든 칸에서 자리와 너비가 같아 꺾이지 않는다.
 * 걸친 네모가 없는 무리는 자리를 정하지 않는다(undefined, 원래 놓던 대로). 답은 items 와 같은 차례다.
 */
export function lanesOf(items: LaneItem[]): (Lane | undefined)[] {
  const out: (Lane | undefined)[] = items.map(() => undefined);
  if (!items.some(x => x.cells.length > 1)) return out;
  const byStart = items.map((_, k) => k).sort((a, b) => items[a].cells[0] - items[b].cells[0] || items[a].home - items[b].home || a - b);
  const fill = (order: number[]) => {
    const lanes: number[][] = [], at = new Map<number, number>();
    for (const k of order) {
      let l = lanes.findIndex(x => !x.some(o => hit(items[o], items[k])));
      if (l < 0) l = lanes.push([]) - 1;
      lanes[l].push(k); at.set(k, l);
    }
    return { lanes, at };
  };
  for (let a = 0; a < byStart.length;) {
    // 서로 닿는 네모끼리 한 무리로 묶는다.
    let end = -Infinity, b = a;
    for (; b < byStart.length && (b === a || items[byStart[b]].cells[0] <= end); b++) end = Math.max(end, items[byStart[b]].cells[items[byStart[b]].cells.length - 1]);
    const group = byStart.slice(a, b);
    a = b;
    if (!group.some(k => items[k].cells.length > 1)) continue;
    // 이름이 있는 시간이 이른 사람이 왼쪽이다. 그렇게 해서 자리가 더 필요해지면 시작하는 차례로 채운다.
    const least = fill(group), named = fill([...group].sort((x, y) => items[x].home - items[y].home || x - y)), { lanes, at } = named.lanes.length > least.lanes.length ? least : named;
    for (const k of group) {
      const lane = at.get(k)!;
      let span = 1;
      while (lane + span < lanes.length && !lanes[lane + span].some(o => hit(items[o], items[k]))) span++;
      out[k] = { lane, span, n: lanes.length };
    }
  }
  return out;
}
