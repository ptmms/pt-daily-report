// 토요근무표: 1월 1일부터 12월 31일까지 횟수, 연휴·샌드위치 근무, 짝이 고르게 가도록 근무자를 고른다. 화면과 서버가 같이 쓴다.
import { type Member, addDays, datesBetween, isSaturday } from "./domain";
import { holidayOf } from "./holidays";

export type Duty = { id: number; day: string; member_id: number };
/** phys: 물리치료실(운동·통증) 인원, ot: 작업치료실 인원, holiday: 공휴일인 토요일에도 넣는가 */
export type SaturdaySetting = { phys: number; ot: number; holiday: boolean };
export const cleanSaturday = (v: unknown): SaturdaySetting => {
  const r = (v ?? {}) as Record<string, unknown>, n = (x: unknown, d: number) => { const k = Math.floor(Number(x)); return x !== null && x !== "" && k >= 0 && k <= 20 ? k : d; };
  return { phys: n(r.phys, 2), ot: n(r.ot, 1), holiday: r.holiday === true };
};
export const LEADER_MAX = 2;
/** 팀장의 한 달 근무 횟수. 근무하는 토요일(공휴일을 뺀 것)이 세 번 이하인 달은 1번, 네 번 이상인 달은 2번이다. */
export const leaderTimes = (saturdays: number) => (saturdays >= 4 ? 2 : 1);
/** 횟수가 같은데 더 서야 할 때 먼저 서는 순서. 목록에 없는 사람은 후임(명단 아래쪽)부터, 팀장은 맨 나중이다. */
const EXTRA_FIRST = ["서예준", "지용헌", "김민규", "고유진", "양은숙", "이영민", "최성창"];
/** 팀장과 이 사람이 함께 서는 것은 한 달에 0.3번(1년에 3~4번)으로 맞춘다. */
export const RARE_PAIR = { name: "이영민", perMonth: 0.3 };
/** 총 횟수가 1회 넘게 벌어지는 것을 막는 무게. 짝, 연휴, 이어서 서기보다 훨씬 크다. */
const EVEN = 20000;
const OT = "작업치료실";

export const saturdaysOf = (from: string, to: string) => { const first = datesBetween(from, addDays(from, 6)).find(isSaturday)!, out: string[] = []; for (let d = first; d <= to; d = addDays(d, 7)) out.push(d); return out; };
/** 남들보다 힘든 토요일. 연휴: 앞뒤 금·월이 공휴일이거나 그날이 공휴일. 샌드위치: 목요일이나 화요일이 공휴일이라 하루만 더 쉬면 이어지는 주말. */
export function hardSaturday(d: string): "" | "연휴" | "샌드위치" {
  if (holidayOf(d) || holidayOf(addDays(d, -1)) || holidayOf(addDays(d, 2))) return "연휴";
  return holidayOf(addDays(d, -2)) || holidayOf(addDays(d, 3)) ? "샌드위치" : "";
}

type Who = Pick<Member, "id" | "name" | "part" | "role" | "created_at">;
type Off = { member_id: number; start_date: string; end_date: string };

function combos(n: number, k: number): number[][] {
  const out: number[][] = [], pick: number[] = [];
  const go = (i: number) => { if (pick.length === k) { out.push([...pick]); return; } for (let j = i; j <= n - (k - pick.length); j++) { pick.push(j); go(j + 1); pick.pop(); } };
  go(0);
  return out;
}

/**
 * days 의 토요일마다 근무자를 정한다. duties 는 그해에 이미 있는 근무(다시 정하는 날은 뺀 것), members 는 명단 순서(선임이 먼저).
 * 운동치료실과 통증물리실은 한 묶음이고 팀장도 여기에 든다. 작업치료실은 따로 센다.
 */
export function planSaturdays({ days, duties, members, leaves, setting }: { days: string[]; duties: Pick<Duty, "day" | "member_id">[]; members: Who[]; leaves: Off[]; setting: SaturdaySetting }) {
  const out: { day: string; member_id: number }[] = [], short: string[] = [];
  if (!days.length) return { list: out, short };
  const year = days[0].slice(0, 4), had = duties.filter(d => d.day.startsWith(year));
  // 올해 근무표를 쓰는 토요일: 이미 근무가 있는 날과 이번에 정하는 날, 그 뒤 12월 31일까지. 여기서 한 해 몫을 나눈다.
  const all = [...new Set([...had.map(d => d.day), ...saturdaysOf(days[0], `${year}-12-31`).filter(d => days.includes(d) || setting.holiday || !holidayOf(d))])].sort();
  const old = members.map(m => m.created_at?.slice(0, 10) ?? "").filter(Boolean).sort()[0] ?? "";
  const groups = [{ list: members.filter(m => m.part !== OT && (m.role === "leader" || m.part !== "관리")), k: setting.phys, what: "물리치료실" }, { list: members.filter(m => m.part === OT), k: setting.ot, what: OT }];
  for (const { list, k: want, what } of groups) {
    const n = list.length, k = Math.min(want, n);
    if (want > n) short.push(`${what} 인원이 ${n}명뿐이에요`);
    if (!k) continue;
    const at = new Map(list.map((m, i) => [m.id, i])), count = list.map(() => 0), hard = list.map(() => 0), pairs = new Map<string, number>();
    const pair = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
    const by = new Map<string, number[]>();
    for (const d of had) { const i = at.get(d.member_id); if (i === undefined) continue; const l = by.get(d.day); if (l) l.push(i); else by.set(d.day, [i]); }
    const put = (day: string, l: number[]) => { by.set(day, l); for (const i of l) { count[i]++; if (hardSaturday(day)) hard[i]++; for (const j of l) if (j > i) pairs.set(pair(i, j), (pairs.get(pair(i, j)) ?? 0) + 1); } };
    for (const [day, l] of [...by]) put(day, l);

    // 해 중간에 들어온 사람은 들어온 뒤의 토요일만큼만 몫을 진다.
    const joined = list.map(m => { const c = m.created_at?.slice(0, 10) ?? ""; return c > addDays(old, 60) ? c : ""; });
    const open = joined.map(j => all.filter(d => d >= j).length);
    const extraRank = (i: number) => { const m = list[i], r = EXTRA_FIRST.indexOf(m.name); return m.role === "leader" ? 1000 : r >= 0 ? r : 100 - i; };
    const order = list.map((_, i) => i).sort((a, b) => extraRank(a) - extraRank(b)), rank = list.map((_, i) => order.indexOf(i));
    const slots = [...all].reduce((s, d) => s + (by.has(d) && !days.includes(d) ? by.get(d)!.length : k), 0);
    // 한 해 몫: 고르게 나누고, 남는 횟수는 정해 둔 순서대로 한 번씩 더 선다. 팀장의 몫은 달마다 정해져 있어(leaderTimes) 먼저 뗀다.
    const months = new Map<string, number>();
    for (const d of all) months.set(d.slice(0, 7), (months.get(d.slice(0, 7)) ?? 0) + 1);
    const cap = list.map((m, i) => (m.role === "leader" ? [...months.values()].reduce((s, c) => s + leaderTimes(c), 0) : open[i]));
    const share = list.map((m, i) => (m.role === "leader" ? Math.min(cap[i], slots) : 0));
    for (let left = slots - share.reduce((a, b) => a + b, 0); left > 0; left--) {
      const i = order.filter(j => list[j].role !== "leader" && share[j] < cap[j]).sort((a, b) => (share[a] + 1) / (open[a] || 1) - (share[b] + 1) / (open[b] || 1) || rank[a] - rank[b])[0];
      if (i === undefined) break;
      share[i]++;
    }
    // 두세 명뿐인 묶음은 이어서 서는 것을 피하기보다 연휴 근무를 고르게 나누는 쪽을 앞세운다.
    const nearCost = n >= 3 * k ? 260 : 60;
    // 가장 중요한 것은 총 횟수다. 팀장을 뺀 사람끼리 1회 안으로 맞춘다. 해 중간에 들어온 사람은 못 선 만큼을 채운 것으로 친다.
    const full = Math.max(0, ...list.map((m, i) => (m.role === "leader" ? 0 : share[i]))), level = (i: number) => count[i] + (joined[i] ? full - share[i] : 0);
    const boss = list.findIndex(m => m.role === "leader"), mate = list.findIndex(m => m.name === RARE_PAIR.name);
    const gapMax = Math.max(1, n - 1), choices = combos(n, k);
    let done = 0;
    for (const day of [...days].sort()) {
      const month = day.slice(0, 7), monthly = (i: number) => [...by].filter(([d, l]) => d.startsWith(month) && l.includes(i)).length;
      const off = (i: number, d: string) => leaves.some(l => l.member_id === list[i].id && l.start_date <= d && d <= l.end_date);
      const ok = list.map((m, i) => !off(i, day) && (m.role !== "leader" || monthly(i) < leaderTimes(months.get(month) ?? 0)) && day >= joined[i]);
      const near = [addDays(day, -7), addDays(day, 7)], isHard = !!hardSaturday(day), seen = all.filter(d => d <= day);
      const need = list.map((_, i) => share[i] * (seen.filter(d => d >= joined[i]).length / (open[i] || 1)) - count[i]);
      const lowHard = Math.min(...list.map((_, i) => (ok[i] ? hard[i] : Infinity)));
      const cost1 = list.map((_, i) => -500 * need[i] + (isHard ? 800 * (hard[i] - lowHard) : 0) + near.filter(d => by.get(d)?.includes(i)).length * nearCost
        // 휴가 앞뒤로 붙은 토요일은 피한다.
        + (off(i, addDays(day, -1)) || off(i, addDays(day, 2)) ? 260 : 0) + rank[i] * 2 + (count[i] >= share[i] ? 900 : 0));
      // 여러 달을 한꺼번에 짤 때 앞쪽에서는 한 번 더 벌어져도 두어, 연휴와 짝까지 고르게 할 자리를 남긴다. 끝에서는 반드시 1회 안이다.
      const slack = days.length - done++ > Math.ceil((3 * n) / k) ? 1 : 0;
      // 팀장은 그달 횟수를 꼭 채운다. 달 안에서 고르게 띄운 차례(네 번이면 둘째·넷째, 세 번이면 둘째 토요일)에 서고, 휴가로 밀리면 그다음 토요일에 선다.
      // 남은 토요일이 남은 횟수만큼뿐이면 차례와 상관없이 넣는다.
      if (boss >= 0) {
        const sats = all.filter(d => d.startsWith(month)), times = leaderTimes(sats.length), nth = sats.indexOf(day), owe = times - monthly(boss);
        const due = Array.from({ length: times }, (_, j) => Math.floor(((j + 0.5) * sats.length) / times)).filter(x => x <= nth).length > monthly(boss);
        cost1[boss] = due || owe >= sats.filter(d => d >= day && !off(boss, d) && (d === day || !by.has(d))).length ? -50000 : 6000;
      }
      let best: number[] | null = null, low = Infinity;
      for (const c of choices) {
        if (!c.every(i => ok[i])) continue;
        let cost = c.reduce((s, i) => s + cost1[i], 0), couples = 0;
        const after = list.map((m, i) => (m.role === "leader" || day < joined[i] ? Infinity : level(i) + (c.includes(i) ? 1 : 0))), least = Math.min(...after);
        for (const i of c) if (after[i] < Infinity) cost += EVEN * Math.max(0, after[i] - least - 1 - slack);
        for (const a of c) for (const b of c) if (b > a) {
          couples++;
          if ((a === boss && b === mate) || (a === mate && b === boss)) {
            // 그달까지 채워야 할 만큼은 짝짓고, 그보다 많으면 횟수를 한 번 늦춰서라도 피한다(값이 EVEN 보다 커야 한다).
            cost += (pairs.get(pair(a, b)) ?? 0) < Math.round(RARE_PAIR.perMonth * Number(month.slice(5))) ? -700 : 25000;
            continue;
          }
          // 선임과 후임이 멀수록, 아직 덜 만난 짝일수록 좋다.
          cost += (70 * (pairs.get(pair(a, b)) ?? 0) - 60 * ((b - a) / gapMax)) * (2 / k);
        }
        if (couples) {
          const rooms = c.filter(i => list[i].role !== "leader").map(i => list[i].part), one = rooms.filter(p => p === "운동치료실").length;
          cost += 90 * Math.max(0, Math.abs(rooms.length - 2 * one) - 1 + (k % 2 === 0 && rooms.length === k ? 1 : 0));
        }
        if (cost < low) { low = cost; best = c; }
      }
      // 휴가로 사람이 모자라면 있는 만큼만 넣는다.
      if (!best) { best = list.map((_, i) => i).filter(i => ok[i]).sort((a, b) => cost1[a] - cost1[b]).slice(0, k); short.push(`${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일 ${what} ${best.length}명만 넣었어요`); }
      put(day, best);
      for (const i of best) out.push({ day, member_id: list[i].id });
    }
  }
  return { list: out.sort((a, b) => a.day.localeCompare(b.day)), short };
}
