// 시작 전 보고의 「고정」: 고른 요일마다(주간반복), 또는 날마다(매일반복) 그 환자를 스케줄에 저절로 넣는다. 화면과 서버가 같이 쓴다.
import { type Config, type Patient, type StartReport, makeSlots, nameKey } from "./domain";

/** 고정한 환자 한 명. dow 는 요일(0 = 일요일)이나 EVERY(매일), 사람마다 따로 둔다(fixed_patients). */
export type Fixed = { dow: number; time: string; name: string; type: Patient["type"]; tx: string[]; equip?: string };
/** 매일반복. 요일 자리에 이 값을 적는다 */
export const EVERY = 7;
/** 한 요일에 고정할 수 있는 환자 수 */
export const FIXED_MAX = 60;
export const dowOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/** 고정한 시간이 놓일 칸. 30분·20분 간격이 달라 그 시간이 없으면 그 시간이 든 칸이다. */
export function fixedSlot(time: string, interval: number, lunch: Config["lunch"]) {
  const slots = makeSlots(interval, lunch);
  return slots.find(s => s.time === time) ?? slots.find(s => min(s.time) <= min(time) && min(time) < min(s.time) + interval);
}
/** 그 요일의 스케줄에 들어가는 고정인가 */
export const isOn = (f: Fixed, dow: number) => f.dow === dow || f.dow === EVERY;
/** 이 칸의 이 환자를 고정한 것 모두(요일마다 하나, 매일이면 하나) */
export const fixedOf = (list: Fixed[], interval: number, lunch: Config["lunch"], time: string, name: string) =>
  name.trim() ? list.filter(f => nameKey(f.name) === nameKey(name) && fixedSlot(f.time, interval, lunch)?.time === time) : [];
/** 이 요일, 이 칸의 이 환자가 고정되어 있으면 그것 */
export const fixedAt = (list: Fixed[], dow: number, interval: number, lunch: Config["lunch"], time: string, name: string) =>
  fixedOf(list, interval, lunch, time, name).find(f => isOn(f, dow));

/**
 * from 날의 스케줄을 이어받은 s 를 date 의 요일에 맞춘다: from 요일에 고정한 환자는 빼고, date 요일에 고정한 환자를 넣는다.
 * 고정하지 않은 환자는 그대로 둔다. 다만 외래가 다른 시간에 이미 있으면 하루 두 번 나오지 않게 고정한 시간만 남긴다.
 */
export function applyFixed(s: StartReport, from: string | null, date: string, list: Fixed[], lunch: Config["lunch"]): StartReport {
  const old = from ? list.filter(f => isOn(f, dowOf(from))) : [], add = list.filter(f => isOn(f, dowOf(date)));
  if (!old.length && !add.length) return s;
  const at = (l: Fixed[]) => l.map(f => ({ key: nameKey(f.name), time: fixedSlot(f.time, s.interval, lunch)?.time, f })), gone = at(old);
  // 같은 칸에 요일로도 매일로도 고정되어 있으면 한 번만 넣는다.
  const now = at(add).filter((x, i, l) => l.findIndex(y => y.key === x.key && y.time === x.time) === i);
  const slots: StartReport["slots"] = {};
  for (const [t, l] of Object.entries(s.slots)) slots[t] = l.filter(p => {
    const key = nameKey(p.name);
    return key && ![...gone, ...now].some(g => g.key === key && (g.time === t || p.type === "외래"));
  });
  let lunchOn = s.lunchOn;
  for (const { time, f } of now) {
    const slot = time && fixedSlot(time, s.interval, lunch);
    if (!slot) continue;
    if (slot.part === "lunch") lunchOn = true;
    (slots[slot.time] ??= []).push({ name: f.name, type: f.type, tx: f.tx, ...(f.equip ? { equip: f.equip } : {}) });
  }
  return { ...s, lunchOn, slots };
}

/** 고정한 환자의 줄을 고치거나 끌어 옮겼으면, 고정한 내용도 따라 바꿀 것들. 지운 줄은 고정을 그대로 둔다. */
export function followFixed(list: Fixed[], dow: number, before: StartReport, after: StartReport, lunch: Config["lunch"]): { from: Fixed; to: Fixed }[] {
  if (before.interval !== after.interval) return [];
  const row = (s: StartReport, t: string, key: string) => s.slots[t]?.find(p => nameKey(p.name) === key);
  return list.filter(f => isOn(f, dow)).flatMap(f => {
    const key = nameKey(f.name), t = fixedSlot(f.time, before.interval, lunch)?.time, was = t && row(before, t, key);
    if (!t || !was) return [];
    const stay = row(after, t, key), n = (s: StartReport, x: string) => (s.slots[x] ?? []).filter(p => nameKey(p.name) === key).length;
    const moved = stay ? undefined : Object.keys(after.slots).find(x => n(after, x) > n(before, x)), p = stay ?? (moved && row(after, moved, key));
    if (!p) return [];
    const same = p.type === was.type && p.equip === was.equip && p.tx.join() === was.tx.join();
    return same && !moved ? [] : [{ from: f, to: { dow: f.dow, time: moved ?? f.time, name: f.name, type: p.type, tx: p.tx, ...(p.equip ? { equip: p.equip } : {}) } }];
  });
}
