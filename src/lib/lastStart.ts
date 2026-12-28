// 「이전 제출 스케줄 불러오기」. 일일 보고에서 쓴다.
import { type Config, type StartReport, carryStart, normalizeStart } from "../domain";
import { type Fixed, applyFixed } from "../fixed";
import { api } from "./api";

export type LastStart = { work_date: string; saved_at: string; data: unknown };
/** 내가 로그인해서 마지막으로 제출한 시작 전 보고 */
export const readLast = (date: string) => api<{ report: LastStart | null }>(`/api/reports/last-start?date=${date}`);
/** 그날의 스케줄로 바꾼다. 같은 날에 낸 것이면 미실시와 메모까지 그대로 되돌리고, 다른 날의 것이면 고정한 환자를 이날 요일에 맞춘다. 아직 안 낸 날(sent 가 false)이면 전체스케줄에 점선으로 보이게 표시를 단다. */
export function fromLast(last: LastStart, date: string, now: Pick<StartReport, "halfAm" | "halfPm">, sent: boolean, fixed: Fixed[], lunch: Config["lunch"]): StartReport {
  const s = { ...(last.work_date === date ? normalizeStart(last.data) : applyFixed(carryStart(last.data), last.work_date, date, fixed, lunch)), halfAm: now.halfAm, halfPm: now.halfPm };
  return sent ? s : { ...s, slots: Object.fromEntries(Object.entries(s.slots).map(([t, l]) => [t, l.map(p => ({ ...p, moved: true as const }))])) };
}
