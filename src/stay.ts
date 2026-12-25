// 입원환자 평균 치료일수. 시작 전 보고의 스케줄로 계산한다(서버가 하루에 한 번).
import { type Config, addDays, nameKey, normalizeEnd, normalizeStart, schedulePatients } from "./domain";

export type StayStat = { /** 평균 치료일수. 0 이면 입원 기록이 없다 */ days: number; /** 센 환자 수 */ patients: number; from: string; to: string; /** 지난해를 통째로 썼는가 */ whole: boolean };
/** 이만큼 넘게 스케줄에 없다가 다시 나오면 새로 입원한 것으로 본다. */
const GAP = 14;

/** 지난해 1월 1일부터 12월 31일까지. 그 앞(1월 첫 주까지)부터 쓴 기록이 없으면 최초 기록일부터 최근 기록일까지를 쓴다. first 와 last 는 오늘까지의 기록에서. */
export function stayWindow(first: string, last: string, today: string): { from: string; to: string; whole: boolean } {
  const y = Number(today.slice(0, 4)) - 1, whole = first <= `${y}-01-07` && last >= `${y}-12-24`;
  return whole ? { from: `${y}-01-01`, to: `${y}-12-31`, whole } : { from: first, to: last, whole };
}

/** 입원환자가 치료받은 날(같은 날 여러 번은 하루, 미실시로 체크한 것은 뺌)을 입원 한 번마다 세어 평균을 낸다. */
export function stayStats(reports: Iterable<{ work_date: string; data: unknown }>, lunch: Config["lunch"]) {
  const days = new Map<string, Set<string>>();
  for (const r of reports) for (const p of schedulePatients(normalizeStart(r.data), lunch)) {
    if (p.type !== "입원" || p.missed) continue;
    const k = nameKey(p.name), s = days.get(k);
    if (s) s.add(r.work_date); else days.set(k, new Set([r.work_date]));
  }
  let total = 0, patients = 0;
  for (const s of days.values()) {
    let was = "";
    for (const d of [...s].sort()) { if (!was || d > addDays(was, GAP)) patients++; was = d; total++; }
  }
  return { days: patients ? Math.round((total / patients) * 10) / 10 : 0, patients };
}

export type DischargeStat = { /** 추가처방 후 퇴원일까지의 평균. 0 이면 아직 퇴원한 환자가 없다 */ days: number; /** 센 환자 수 */ patients: number; /** 아직 입원 중이라 세지 않은 환자 수 */ open: number };
type Row = { work_date: string; member_id: number; data: unknown };

/**
 * 마감 보고의 추가처방에 나온 입원환자가 그날부터 시작 전 보고에서 없어지기 전날까지 며칠이었는지 세어 평균을 낸다.
 * 시작 전 보고가 있는 날만 센다(주말·공휴일은 빠진다). 담당 치료사가 스케줄을 내지 않은 날은 없어진 것으로 보지 않는다.
 */
export function dischargeStats(starts: Iterable<Row>, ends: Iterable<Row>, lunch: Config["lunch"]): DischargeStat {
  const byDay = new Map<string, { who: Map<string, number>; wrote: Set<number> }>(), rx = new Map<string, { day: string; by: number }[]>();
  for (const r of starts) {
    const list = schedulePatients(normalizeStart(r.data), lunch);
    if (!list.length) continue;
    let d = byDay.get(r.work_date);
    if (!d) byDay.set(r.work_date, d = { who: new Map(), wrote: new Set() });
    d.wrote.add(r.member_id);
    for (const p of list) if (p.type !== "외래") d.who.set(nameKey(p.name), r.member_id);
  }
  for (const r of ends) for (const x of normalizeEnd(r.data as never).extra) {
    const k = nameKey(x.name);
    if (!k || x.type === "외래") continue;
    const l = rx.get(k), one = { day: r.work_date, by: r.member_id };
    if (l) l.push(one); else rx.set(k, [one]);
  }
  const days = [...byDay.keys()].sort();
  let total = 0, patients = 0, open = 0;
  for (const [k, list] of rx) {
    let until = "";
    for (const { day, by } of list.sort((a, b) => a.day.localeCompare(b.day))) {
      // 같은 입원 안에서 또 받은 처방은 처음 처방부터 이미 세었다.
      if (day < until) continue;
      let n = 1, owner = by, last = day, gone = "";
      for (const d of days) {
        if (d <= day) continue;
        const x = byDay.get(d)!, now = x.who.get(k);
        if (now !== undefined) { n++; owner = now; last = d; } else if (x.wrote.has(owner) || d > addDays(last, GAP)) { gone = d; break; }
      }
      if (!gone) { open++; break; }
      until = gone; total += n; patients++;
    }
  }
  return { days: patients ? Math.round((total / patients) * 10) / 10 : 0, patients, open };
}
