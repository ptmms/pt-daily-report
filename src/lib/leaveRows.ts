// 휴가 메뉴에 나오는 모든 일정을 한 가지 모양으로 다룬다. 화면과 엑셀이 같이 쓴다.
import { HALF_LABEL, type Half, type HalfLeave, type Leave, type LeaveMemo, type TeamEvent } from "../domain";
import type { CompData, CompRow } from "../comp";
import type { DutyData } from "../components/SaturdayPanel";
import { holidayOf } from "../holidays";
import { type Birthday, birthdaysIn } from "../lunar";
import { api } from "./api";

export type Kind = "leave" | Half | "comp" | "event" | "memo" | "duty" | "birthday";
export type Type = "leave" | "half" | "event" | "memo" | "duty" | "birthday" | "comp";
/** 휴가·반차·대체휴가·행사·메모·토요근무(duty)를 달력과 목록에서 같은 모양으로 다룬다. key 는 달력에서 끌 때 쓰는 번호다. */
export type Row = { key: number; type: Type; id: number; kind: Kind; member_id: number; name: string; part: string; start_date: string; end_date: string; text: string; /** 메모: 0 이면 나만 본다 */ shared?: number; bday?: Birthday; comp?: CompRow };
export const KIND_LABEL: Record<Kind, string> = { leave: "휴가", am: HALF_LABEL.am, pm: HALF_LABEL.pm, comp: "대체휴가", event: "행사", memo: "메모", duty: "토요근무", birthday: "생일" };
export const TYPES: Type[] = ["leave", "half", "event", "memo", "duty", "birthday", "comp"];
export const NOTE_COLOR = { event: "#5B3FA0", memo: "#8A6A00", birthday: "#B4236B" } as const;
export const noteOf = (l: Pick<Row, "type">) => (l.type === "event" || l.type === "memo" || l.type === "birthday" ? l.type : undefined);
export const toRow = (type: Type, x: Pick<Row, "id" | "member_id" | "name" | "part" | "start_date" | "end_date"> & { kind: Kind; text?: string; shared?: number; bday?: Birthday; comp?: CompRow }): Row => ({ ...x, text: x.text ?? "", type, key: x.id * TYPES.length + TYPES.indexOf(type) });

/** 휴가로 세는 날인가. 주말과 공휴일은 쉬는 날이라 세지 않는다. */
export const workday = (d: string) => { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); return w > 0 && w < 6 && !holidayOf(d); };

type Who = { name: string; part: string };
export type LeaveData = { leaves: (Leave & Who)[]; halves: (HalfLeave & Who)[]; events: TeamEvent[]; memos: LeaveMemo[]; birthdays: Birthday[]; memoEditor: boolean };
export const leaveRows = (r: LeaveData): Row[] => [
  ...r.memos.map(e => toRow("memo", { ...e, kind: "memo", part: "" })),
  ...r.events.map(e => toRow("event", { ...e, kind: "event", part: "" })), ...r.leaves.map(l => toRow("leave", { ...l, kind: "leave" })),
  ...r.halves.map(h => toRow("half", { ...h, kind: h.half, start_date: h.day, end_date: h.day })),
];
export const birthRowsOf = (list: Birthday[], from: string, to: string): Row[] => list.flatMap(b => birthdaysIn(b, from, to).map(d => toRow("birthday", { id: b.id, member_id: b.member_id, name: b.by, part: "", text: b.name, kind: "birthday", start_date: d, end_date: d, bday: b })));
export const dutyRows = (d: DutyData | null): Row[] => (d?.duties ?? []).map(x => toRow("duty", { ...x, kind: "duty", start_date: x.day, end_date: x.day }));
export const compRows = (d: CompData | null): Row[] => (d?.entries ?? []).map(x => toRow("comp", { ...x, kind: "comp", text: x.reason, start_date: x.day, end_date: x.day, comp: x }));

/** 달력 칸 안의 순서: 행사, 생일, 메모, 토요근무(명단 순서), 팀장, 먼저 넣은 휴가(번호 순), 대체휴가, 반차. 고친 휴가도 처음 넣은 번호를 이어받는다. */
export function inCell(leads: Set<number>, order: Map<number, number>) {
  const rank = (l: Row) => (l.type === "event" ? 0 : l.type === "birthday" ? 0.2 : l.type === "memo" ? 0.5 : l.type === "duty" ? 0.7 : leads.has(l.member_id) ? 1 : l.type === "leave" ? 2 : l.type === "comp" ? 2.5 : 3);
  return (a: Row, b: Row) => rank(a) - rank(b) || (a.type === "duty" ? (order.get(a.member_id) ?? 999) - (order.get(b.member_id) ?? 999) : 0) || a.id - b.id;
}

/** 기간의 모든 일정과 권한. 보내 주는 것만 담기므로(남의 「나만 보기」 등은 서버가 뺀다) 그대로 써도 된다. */
export async function loadLeaves(from: string, to: string) {
  const [r, duty, comp] = await Promise.all([api<LeaveData>(`/api/leaves?from=${from}&to=${to}`), api<DutyData>(`/api/saturday?from=${from}&to=${to}&year=${to.slice(0, 4)}`), api<CompData>(`/api/comp?from=${from}&to=${to}`)]);
  return { data: r, duty, comp, rows: [...leaveRows(r), ...birthRowsOf(r.birthdays, from, to), ...dutyRows(duty), ...compRows(comp)] };
}
