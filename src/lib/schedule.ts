// 전체스케줄 화면과 엑셀이 같이 쓰는 계산.
import { type Config, coverOf, type HalfLeave, type Leave, type Member, type Patient, type StartReport, emptyStart, halfOff, makeSlots, normalizeStart, offHalves } from "../domain";

export type Report = { member_id: number; data: StartReport; submitted_at: string; updated_at: string; edited_by: string };
/** 불러온 이전 스케줄의 환자 한 명. member 는 지금 놓인 치료사(옮겼으면 주인과 다르다) */
export type LoadedItem = { member: number; time: string; p: Patient };
/** 「이전 스케줄 불러오기」로 불러온 한 사람(member_id)의 스케줄. 보고가 아니라 전체스케줄에만 보인다 */
export type Loaded = { member_id: number; updated_at: string; src_date: string; interval: 30 | 20; lunchOn: boolean; list: LoadedItem[] };
export const LOADED_MAX = 300;
/** 불러온 스케줄에는 이름, 구분, 치료, 확장한 길이만 남긴다. */
export function cleanLoaded(v: unknown): LoadedItem[] {
  return (Array.isArray(v) ? v : []).slice(0, LOADED_MAX).flatMap(x => {
    const member = Number(x?.member), time = String(x?.time ?? "");
    if (!Number.isInteger(member) || member <= 0 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return [];
    const p = normalizeStart({ slots: { [time]: [x.p] } }).slots[time]?.[0];
    return p?.name.trim() ? [{ member, time, p: { name: p.name.trim().slice(0, 60), type: p.type, tx: p.tx, ...(p.long ? { long: p.long } : {}), ...(p.up ? { up: p.up } : {}) } }] : [];
  });
}
export type DayData = { /** 불러온 이전 스케줄 */ loaded: Loaded[]; members: Member[]; /** 현황판에서 빼서 치료사 칸에는 없지만 장비사용에는 나오는 사람 */ away: Member[]; /** 장비를 고른, 아직 안 낸 시작 전 보고 */ drafts: { member_id: number; data: StartReport; updated_at: string }[]; reports: Report[]; leaves: (Leave & { updated_at?: string })[]; halves: (HalfLeave & { updated_at?: string })[]; events: { id: number; text: string }[]; /** 모두의 환자를 고칠 수 있는가(팀장, 위임, 설정에서 받은 권한) */ all: boolean };

/** 이 치료사의 그날 시작 전 보고. 아직 없으면 휴가·반차만 켠 빈 보고. */
export function dayStart(d: DayData, memberId: number, date: string): { report?: Report; start: StartReport } {
  const report = d.reports.find(r => r.member_id === memberId);
  if (report) return { report, start: normalizeStart(report.data) };
  const off = offHalves(d.leaves, d.halves, memberId, date);
  return { start: { ...emptyStart(), halfAm: off.am, halfPm: off.pm } };
}
/** 시작 전 보고를 낸 뒤에 그날 휴가나 반차를 넣었으면, 이미 보고한 환자를 전체스케줄에 그대로 보일 구간. 쉬는 표시는 그대로다. */
export function keptHalves(d: DayData, r: Report | undefined): { am: boolean; pm: boolean } {
  const later = (x: { member_id: number; updated_at?: string }) => x.member_id === r?.member_id && (x.updated_at ?? "") > r!.submitted_at;
  if (!r?.submitted_at) return { am: false, pm: false };
  const all = d.leaves.some(later), h = d.halves.find(later)?.half;
  return { am: all || h === "am", pm: all || h === "pm" };
}
/** 놓일 시간에 맞춰 「쉬는 시간에 넣은 환자」 표시를 달거나 뗀다. 확장한 환자는 그 자리에 들어가는 만큼만 남긴다. */
export function placed(s: StartReport, time: string, { inOff: _, long, up, gearLong, gearUp, ...rest }: Patient, lunch: Config["lunch"]): Patient {
  const slot = makeSlots(s.interval, lunch).find(x => x.time === time);
  const p: Patient = slot && halfOff(s, slot.part) ? { ...rest, inOff: true } : rest;
  if (!slot) return p;
  const at = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)), all = { ...p, long, up, gearLong, gearUp }, a = coverOf(s, lunch, time, all), b = coverOf(s, lunch, time, all, true);
  const fit = (c: typeof a, down: "long" | "gearLong", over: "up" | "gearUp") => ({ ...(c.to > at + s.interval ? { [down]: c.to - at } : {}), ...(c.from < at ? { [over]: at - c.from } : {}) });
  return { ...p, ...fit(a, "long", "up"), ...fit(b, "gearLong", "gearUp") };
}
/** 놓을 시간이 그 사람의 시간표에 없으면(간격이 다름) 그 시간이 든 칸으로 맞춘다. 닫힌 점심이면 연다. */
export function fitTime(s: StartReport, time: string, lunch: Config["lunch"]): string {
  const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), slots = makeSlots(s.interval, lunch);
  const slot = slots.find(x => x.time === time) ?? slots.find(x => min(x.time) <= min(time) && min(time) < min(x.time) + s.interval);
  if (slot?.part === "lunch") s.lunchOn = true;
  return slot?.time ?? time;
}
/** all(관리자와 설정에서 권한을 받은 팀원)은 모두의 것을, 나머지 팀원은 자기 것만 오늘과 앞날에 고친다. 서버도 같은 것을 확인한다. */
export const canEditSchedule = (who: { all: boolean; canReport: boolean; me: number; today: string }, memberId: number, date: string) =>
  who.all || (who.canReport && memberId === who.me && date >= who.today);
