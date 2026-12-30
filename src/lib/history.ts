// 내 이력의 하루하루. 화면과 엑셀이 같이 쓴다.
import { shiftOf, type ActivityMark, type Config, type DayInput, type EndReport, type Fills, type Half, type HalfLeave, type Leave, type StartReport, activityPoints, datesBetween, fee, fillOf, fixFill, halfOf, isLate, metrics, onLeave, reportExpected, score, withHalf } from "../domain";
import type { Me } from "./session";

export type HistoryRow = { work_date: string; kind: "start" | "end"; data: unknown; submitted_at: string; updated_at: string; edited_by: string };
export type HistoryData = { reports: HistoryRow[]; attendance: { work_date: string; score: number }[]; board: { work_date: string; item_id: string; value: number }[]; leaves: Leave[]; halves: HalfLeave[]; worked: string[]; activities: ActivityMark[]; fills?: Fills; created_at?: string };
export type HistoryDay = { date: string; s?: HistoryRow; e?: HistoryRow; day: DayInput; half?: Half; m: Record<string, number>; fee: number; score: number };

/** 보고한 날에, 휴가·반차인 날(앞날 포함)과 보고를 안 낸 날(오늘까지)도 같이. 최근 날이 앞에 온다. */
export function historyDays(r: HistoryData, from: string, to: string, me: Pick<Me, "id" | "role" | "part">, today: string, cfg: Config): HistoryDay[] {
  const at = new Map(r.reports.map(x => [`${x.work_date}|${x.kind}`, x])), worked = new Set(r.worked), att = new Map(r.attendance.map(a => [a.work_date, a.score])), marks = new Map(r.activities.map(a => [a.work_date, a])), board = new Map<string, Record<string, number>>();
  for (const b of r.board) board.set(b.work_date, { ...board.get(b.work_date), [b.item_id]: b.value });
  return datesBetween(from, to).flatMap(d => {
    const s = at.get(`${d}|start`), e = at.get(`${d}|end`), half = halfOf(r.halves, me.id, d), leave = onLeave(r.leaves, me.id, d), who = { ...me, created_at: r.created_at }, shift = shiftOf(d, who, { worked, leave, ended: !!e }), expected = withHalf(reportExpected(d, { role: me.role, created_at: r.created_at }, worked), half), fill = fixFill(fillOf(r.fills, d, who, e?.data, shift, cfg), board.get(d));
    if (!s && !e && !leave && !half && !fill && !(d <= today && expected && (expected.start || expected.end))) return [];
    const day: DayInput = { start: s?.data as StartReport, end: e?.data as EndReport, attendance: att.get(d), board: board.get(d), activity: activityPoints(marks.get(d), e?.data), part: me.part, fill, shift, leave, expected, late: { start: !!s && isLate(s), end: !!e && isLate(e) } };
    return [{ date: d, s, e, day, half, m: metrics(day, cfg), fee: fee(day, cfg), score: score(day, cfg) }];
  }).reverse();
}
