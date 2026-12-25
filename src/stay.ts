// 입원환자 평균 치료일수. 시작 전 보고의 스케줄로 계산한다(서버가 하루에 한 번).
import { type Config, addDays, nameKey, normalizeStart, schedulePatients } from "./domain";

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
