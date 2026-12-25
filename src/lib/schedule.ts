// 전체스케줄 화면과 엑셀이 같이 쓰는 계산.
import { type Config, type HalfLeave, type Leave, type Member, type Patient, type StartReport, emptyStart, halfOff, makeSlots, normalizeStart, offHalves } from "../domain";

export type Report = { member_id: number; data: StartReport; submitted_at: string; updated_at: string; edited_by: string };
export type DayData = { members: Member[]; /** 현황판에서 빼서 치료사 칸에는 없지만 장비사용에는 나오는 사람 */ away: Member[]; /** 장비를 고른, 아직 안 낸 시작 전 보고 */ drafts: { member_id: number; data: StartReport; updated_at: string }[]; reports: Report[]; leaves: Leave[]; halves: HalfLeave[]; events: { id: number; text: string }[]; /** 모두의 환자를 고칠 수 있는가(팀장, 위임, 설정에서 받은 권한) */ all: boolean };

/** 이 치료사의 그날 시작 전 보고. 아직 없으면 휴가·반차만 켠 빈 보고. */
export function dayStart(d: DayData, memberId: number, date: string): { report?: Report; start: StartReport } {
  const report = d.reports.find(r => r.member_id === memberId);
  if (report) return { report, start: normalizeStart(report.data) };
  const off = offHalves(d.leaves, d.halves, memberId, date);
  return { start: { ...emptyStart(), halfAm: off.am, halfPm: off.pm } };
}
/** 놓일 시간에 맞춰 「쉬는 시간에 넣은 환자」 표시를 달거나 뗀다. */
export function placed(s: StartReport, time: string, { inOff: _, ...p }: Patient, lunch: Config["lunch"]): Patient {
  const slot = makeSlots(s.interval, lunch).find(x => x.time === time);
  return slot && halfOff(s, slot.part) ? { ...p, inOff: true } : p;
}
/** all(관리자와 설정에서 권한을 받은 팀원)은 모두의 것을, 나머지 팀원은 자기 것만 오늘과 앞날에 고친다. 서버도 같은 것을 확인한다. */
export const canEditSchedule = (who: { all: boolean; canReport: boolean; me: number; today: string }, memberId: number, date: string) =>
  who.all || (who.canReport && memberId === who.me && date >= who.today);
