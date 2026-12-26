// 휴가 엑셀(.xlsx). 앞은 화면 같은 달력, 뒤는 목록과 사람별 합계. 올릴 때는 「휴가」 시트에서 아직 없는 일정만 더한다(고치기·지우기는 하지 않는다).
import type { WorkBook } from "xlsx";
import { type Half, type Member, addDays, datesBetween, isSaturday, periodRange } from "../domain";
import { COMP_LABEL, COMP_MAX, hoursText, leftOf } from "../comp";
import { LUNAR_YEARS, birthText, monthDays, solarToLunar } from "../lunar";
import { api } from "./api";
import { type Cell, addSheet, cellDate, download, newBook } from "./excel";
import { type Line, type Plan, type Source, dayName, each, marked, monthsOf, readBook, readRows, realDay } from "./excelPlan";
import { type Kind, KIND_LABEL, NOTE_COLOR, type Row, inCell, loadLeaves, noteOf, workday } from "./leaveRows";
import type { Book, Sheet } from "./xl/book";
import { type Chip, calendarSheet } from "./xl/month";

export const LEAVE_SHEET = "휴가";
const HEAD = ["구분", "이름", "치료실", "시작일", "종료일", "요일", "일수", "내용", "시간", "범위", "비고"], WIDTHS = [16, 12, 14, 13, 13, 8, 8, 34, 14, 12, 26];
const kindText = (l: Row) => (l.comp ? `대체휴가 ${COMP_LABEL[l.comp.kind]}` : KIND_LABEL[l.kind]);
/** 휴가 소진율처럼 주말과 공휴일은 세지 않는다. */
const daysOf = (l: Row, from = l.start_date, to = l.end_date) => {
  const a = l.start_date > from ? l.start_date : from, b = l.end_date < to ? l.end_date : to;
  return a > b ? 0 : datesBetween(a, b).filter(workday).length * (l.type === "half" ? 0.5 : 1);
};

export type LeaveBook = {
  rows: Row[]; /** 달력에 보일 것(화면에서 고른 조건). 없으면 모두 */ seen?: (l: Row) => boolean; from: string; to: string; members: Member[]; colorOf: (l: Row) => string; me: number; about?: string;
  /** 「휴가 합계」에 넣을 사람. 팀원은 자기 것만 */ people: Pick<Member, "id" | "name" | "part">[]; totals: Record<string, number>; sums: Record<string, { earn: number; use: number }>; duty: Record<string, number>;
};
export function leaveSheets(b: LeaveBook): Sheet[] {
  const { from, to } = b, rows = b.rows.filter(l => l.start_date <= to && l.end_date >= from && (b.seen?.(l) ?? true)), byDay = new Map<string, Row[]>();
  for (const l of rows) for (const d of datesBetween(l.start_date < from ? from : l.start_date, l.end_date > to ? to : l.end_date)) { const x = byDay.get(d); if (x) x.push(l); else byDay.set(d, [l]); }
  const by = inCell(new Set(b.members.filter(m => m.role === "leader").map(m => m.id)), new Map(b.members.map((m, i) => [m.id, i])));
  for (const l of byDay.values()) l.sort(by);
  const chip = (l: Row): Chip => {
    const note = noteOf(l), color = note ? NOTE_COLOR[note] : b.colorOf(l), own = !note && l.member_id === b.me;
    if (note) return { head: KIND_LABEL[l.kind], text: `${l.text}${l.bday?.cal === "lunar" ? " (음)" : ""}${(note === "memo" && !l.shared) || l.bday?.hidden ? " · 나만" : ""}`, color };
    return { text: l.type === "duty" ? `근무 ${l.name}` : l.type === "leave" ? l.name : `${l.name} ${l.comp ? `${l.comp.kind === "earn" ? "+" : "−"}${hoursText(l.comp.minutes)}` : l.kind === "am" ? "오전" : "오후"}`, color, own };
  };
  const book: Book = [calendarSheet("휴가 달력", { title: "휴가", note: `${b.about ? `${b.about} · ` : ""}이름만 있으면 휴가, 「오전·오후」는 반차, 「근무」는 토요근무, 시간이 붙은 것은 대체휴가예요. 내 일정은 주황 테두리예요.`, months: monthsOf(from, to), chips: d => (byDay.get(d) ?? []).map(chip) })];

  // 해마다 돌아오는 생일은 한 줄만 적는다.
  const born = new Set<number>(), list: Cell[][] = [...rows].sort((x, y) => x.start_date.localeCompare(y.start_date) || x.key - y.key).flatMap(l => {
    if (l.bday) { if (born.has(l.id)) return []; born.add(l.id); }
    const note = noteOf(l);
    return [[kindText(l), l.name, l.part, l.start_date, l.end_date, l.start_date === l.end_date ? dayName(l.start_date) : `${dayName(l.start_date)}~${dayName(l.end_date)}`, l.type === "leave" || l.type === "half" ? daysOf(l) : "", l.text, l.comp ? hoursText(l.comp.minutes) : "",
      l.type === "memo" ? (l.shared ? "전체보기" : "나만 보기") : l.bday ? (l.bday.hidden ? "나만 보기" : "전체보기") : "", l.bday ? `${birthText(l.bday)}${l.bday.yearly ? ", 매년" : ""}` : note ? "이름은 넣은 사람" : ""]];
  });
  addSheet(book, LEAVE_SHEET, [HEAD, ...list], WIDTHS);

  const year = to.slice(0, 4), used = (id: number, a: string, z: string, half?: boolean) => b.rows.reduce((n, l) => n + (l.member_id === id && (half === undefined ? l.type === "leave" || l.type === "half" : l.type === (half ? "half" : "leave")) ? daysOf(l, a, z) : 0), 0);
  addSheet(book, "휴가 합계", [
    ["이름", "치료실", "이 기간 휴가(일)", "이 기간 반차(일)", "이 기간 합계(일)", `${year}년 사용·예정(일)`, `${year}년 총 휴가(일)`, "소진율(%)", "대체휴가 발생", "대체휴가 소요", "대체휴가 잔여", `${year}년 토요근무(회)`],
    ...b.people.map(m => {
      const y = used(m.id, `${year}-01-01`, `${year}-12-31`), total = b.totals[m.id], s = b.sums[m.id];
      return [m.name, m.part, used(m.id, from, to, false), used(m.id, from, to, true), used(m.id, from, to), y, total ?? "", total ? Math.round((y / total) * 100) : "", s ? hoursText(s.earn) : "", s ? hoursText(s.use) : "", s ? hoursText(leftOf(s)) : "", b.duty[m.id] ?? 0] as Cell[];
    }),
    [], ["세는 법", "반차는 0.5일로 세고, 주말과 공휴일은 세지 않아요. 총 휴가는 설정에서 팀장이 정한 것이에요."],
  ], [12, 14, ...Array.from({ length: 10 }, () => 15)]);
  return book;
}
export const downloadLeave = (b: LeaveBook) => download(leaveSheets(b), `휴가_${b.from.slice(0, 7)}${b.from.slice(0, 7) === b.to.slice(0, 7) ? "" : `_${b.to.slice(0, 7)}`}.xlsx`);

/** 엑셀 메뉴에서: 자료를 읽어 만든다. 달력이 잘리지 않게 달을 통째로 읽고, 소진율을 세려고 그 해를 함께 읽는다. */
export async function leaveBook(from: string, to: string, who: { me: Pick<Member, "id" | "name" | "part">; admin: boolean; members: Member[]; colorOf: (id: number) => string }): Promise<Sheet[]> {
  const a = `${from.slice(0, 7)}-01`, z = periodRange("month", to, "", "")[1], y0 = `${to.slice(0, 4)}-01-01`, y1 = `${to.slice(0, 4)}-12-31`;
  const [{ rows, duty, comp }, { totals }] = await Promise.all([loadLeaves(a < y0 ? a : y0, z > y1 ? z : y1), api<{ totals: Record<string, number> }>("/api/leaves/totals")]);
  return leaveSheets({ rows, from: a, to: z, members: who.members, me: who.me.id, colorOf: l => who.colorOf(l.member_id), people: who.admin ? who.members : [who.me], totals, sums: comp.sums, duty: duty.counts });
}

const GUIDE: Cell[][] = [
  ["칸", "적는 법"],
  ["구분", "휴가, 오전반차, 오후반차, 대체휴가 발생, 대체휴가 소요, 행사, 메모, 생일, 토요근무 가운데 하나"],
  ["이름", "명단에 있는 이름 그대로. 행사·메모·생일은 비워도 돼요(올리는 사람이 넣은 것이 돼요)"],
  ["시작일·종료일", "2026-12-24 처럼 적어요. 하루면 종료일을 비워도 돼요"],
  ["내용", "행사와 메모의 내용, 생일인 사람의 이름, 대체휴가 사유. 휴가와 반차는 비워요"],
  ["시간", "대체휴가만: 3시간, 3시간 30분, 또는 3.5"], ["범위", "메모와 생일만: 나만 보기 또는 전체보기"],
  ["비고", "생일만: 「음력 3월 5일, 매년」 또는 「양력 12월 24일」. 비우면 시작일의 양력 생일이고 해마다 보여요"],
  ["요일·일수·치료실", "보기 쉽게 적어 둔 칸이라 올릴 때 읽지 않아요"], [],
  ["주의", "올리면 아직 없는 일정만 더해요. 이미 있는 일정은 넘기고, 고치거나 지우지 않아요. 고치고 지우는 것은 휴가 메뉴에서 해 주세요."],
  ["", "내 휴가만 넣을 수 있어요. 다른 사람의 휴가, 대체휴가, 토요근무는 권한이 있는 사람이 올릴 때만 들어가요."],
];
export const leaveBlank = (day: string, name: string): Sheet[] => {
  const wb = newBook();
  addSheet(wb, LEAVE_SHEET, [HEAD, [KIND_LABEL.leave, name, "", day, addDays(day, 1), "", "", "", "", "", "예시 줄이에요. 지우고 적어 주세요"]], WIDTHS);
  addSheet(wb, "작성법", GUIDE, [18, 100]);
  return wb;
};

const minutesOf = (v: string) => { const m = v.replace(/\s/g, "").match(/^[-−]?(?:(\d+(?:\.\d+)?)(?:시간|h)?)?(?:(\d+)분)?$/); return m && (m[1] || m[2]) ? Math.round(Number(m[1] ?? 0) * 60) + Number(m[2] ?? 0) : 0; };
const KINDS: [RegExp, Kind | "earn" | "use"][] = [[/^오전반?차?$|^오전반휴$/, "am"], [/^오후반?차?$|^오후반휴$/, "pm"], [/^대체휴가발생$/, "earn"], [/^대체휴가소요$/, "use"], [/^휴가$|^연차$/, "leave"], [/^행사$/, "event"], [/^메모$/, "memo"], [/^생일$/, "birthday"], [/^토요근무$/, "duty"]];

/** 파일에서 아직 없는 일정만 고른다. */
export async function planLeave(src: Source, who: { me: Pick<Member, "id" | "name">; admin: boolean; members: Member[] }): Promise<Plan | null> {
  const wb: WorkBook = await readBook(src), table = readRows(wb, LEAVE_SHEET, ["구분", "이름", "시작일"]);
  if (!table) return null;
  const problems: string[] = [], skipped: string[] = [], lines: Line[] = [];
  type Add = { say: string; day: string; end: string; kind: Kind | "earn" | "use"; id: number; text: string; minutes: number; shared: boolean; birth?: { cal: "solar" | "lunar"; month: number; day: number; year: number; yearly: boolean } };
  const read: Add[] = [], me = who.me;
  for (const r of table) {
    const word = r.get("구분").replace(/\s/g, ""), kind = KINDS.find(([re]) => re.test(word))?.[1], name = r.get("이름"), day = cellDate(r.raw("시작일")), end = cellDate(r.raw("종료일")) || day, text = r.get("내용"), no = `${LEAVE_SHEET} ${r.no}행`;
    if (/^예시 줄/.test(r.get("비고"))) continue;
    if (!kind) { problems.push(`${no}: 구분 「${r.get("구분")}」을 알 수 없어요`); continue; }
    if (!realDay(day) || !realDay(end) || end < day) { problems.push(`${no}: 날짜를 읽을 수 없어요`); continue; }
    const note = kind === "event" || kind === "memo" || kind === "birthday", found = who.members.filter(m => m.name.trim() === name), id = note || (!name && kind === "leave") ? me.id : found[0]?.id ?? 0;
    if (!note && found.length !== 1) { problems.push(`${no}: ${found.length ? `「${name}」이(가) 두 명이에요` : `이름 「${name}」을 명단에서 찾지 못했어요`}`); continue; }
    if ((note || kind === "earn" || kind === "use") && !text) { problems.push(`${no}: 내용이 비어 있어요`); continue; }
    if (kind === "duty" && !isSaturday(day)) { problems.push(`${no}: 토요근무는 토요일에만 넣을 수 있어요`); continue; }
    const minutes = minutesOf(r.get("시간"));
    if ((kind === "earn" || kind === "use") && (minutes < 1 || minutes > COMP_MAX)) { problems.push(`${no}: 시간 「${r.get("시간")}」을 읽을 수 없어요`); continue; }
    const more = r.get("비고"), b = more.match(/(음력|양력)?\s*(\d{1,2})월\s*(\d{1,2})일/), cal = b?.[1] === "음력" ? "lunar" as const : "solar" as const, year = Number(day.slice(0, 4));
    const birth = kind !== "birthday" ? undefined : { cal, month: b ? Number(b[2]) : Number(day.slice(5, 7)), day: b ? Number(b[3]) : Number(day.slice(8)), year: cal === "lunar" ? solarToLunar(day)?.year ?? year : year, yearly: !b || /매년/.test(more) };
    if (birth && (!LUNAR_YEARS.includes(birth.year) || birth.month < 1 || birth.month > 12 || birth.day < 1 || birth.day > monthDays(birth.cal, birth.month))) { problems.push(`${no}: 생일 날짜를 확인해 주세요`); continue; }
    const say = birth ? `생일 ${text} (${birthText(birth)})` : note ? `${KIND_LABEL[kind as Kind]} 「${text}」 ${day}${end !== day ? ` ~ ${end}` : ""}` : `${name || me.name} ${kind === "earn" || kind === "use" ? `대체휴가 ${COMP_LABEL[kind]} ${hoursText(minutes)}` : KIND_LABEL[kind]} ${day}${end !== day ? ` ~ ${end}` : ""}`;
    read.push({ say, day, end, kind, id, text, minutes, shared: !(/나만/.test(r.get("범위")) || (kind === "memo" && !marked(r.get("범위")) && !/전체/.test(r.get("범위")))), birth });
  }
  let same = 0;
  const adds: Add[] = [];
  if (read.length) {
    const days = read.flatMap(x => [x.day, x.end]).sort(), now = await loadLeaves(days[0], days[days.length - 1]);
    const have = new Set(now.rows.map(l => l.comp ? `${l.comp.kind}|${l.member_id}|${l.start_date}|${l.comp.minutes}|${l.text}` : noteOf(l) && !l.bday ? `${l.kind}|${l.text.trim()}|${l.start_date}|${l.end_date}` : l.type === "half" || l.type === "duty" ? `${l.kind}|${l.member_id}|${l.start_date}` : ""));
    for (const b of now.data.birthdays) have.add(`birthday|${b.name}|${b.cal}|${b.month}|${b.day}`);
    // 휴가는 여러 날로 이어질 수 있어 날마다 견준다. 이미 넣은 날은 빼고, 하루라도 남으면 그날들만 넣는다.
    const off = new Set(now.rows.filter(l => l.type === "leave").flatMap(l => datesBetween(l.start_date, l.end_date).map(d => `${l.member_id}|${d}`))), half = new Set(now.rows.filter(l => l.type === "half").map(l => `${l.member_id}|${l.start_date}`));
    for (const x of read) {
      const key = x.kind === "earn" || x.kind === "use" ? `${x.kind}|${x.id}|${x.day}|${x.minutes}|${x.text}` : x.birth ? `birthday|${x.text}|${x.birth.cal}|${x.birth.month}|${x.birth.day}` : x.kind === "event" || x.kind === "memo" ? `${x.kind}|${x.text}|${x.day}|${x.end}` : `${x.kind}|${x.id}|${x.day}`;
      if (have.has(key)) { same++; continue; }
      if (x.kind === "leave" || x.kind === "am" || x.kind === "pm") {
        if (!who.admin && x.id !== me.id) { skipped.push(x.say); continue; }
        const span = x.kind === "leave" ? datesBetween(x.day, x.end) : [x.day], hit = span.filter(d => off.has(`${x.id}|${d}`));
        if (x.kind === "leave" && hit.length === span.length) { same++; continue; }
        if (hit.length || span.some(d => half.has(`${x.id}|${d}`))) { problems.push(`${x.say}: 이미 넣은 휴가나 반차와 겹쳐요. 휴가 메뉴에서 고쳐 주세요`); continue; }
        if (span.length > 366) { problems.push(`${x.say}: 한 번에 1년까지만 넣을 수 있어요`); continue; }
        for (const d of span) (x.kind === "leave" ? off : half).add(`${x.id}|${d}`);
      }
      if ((x.kind === "duty" && !now.duty.canEdit) || ((x.kind === "earn" || x.kind === "use") && !now.comp.canEdit)) { skipped.push(x.say); continue; }
      have.add(key); adds.push(x); lines.push({ kind: "추가", text: x.say });
    }
  }
  return {
    title: "휴가", lines, problems, skipped, same, note: "아직 없는 일정만 더해요. 있던 일정은 고치거나 지우지 않아요.",
    save: async () => {
      await each(adds, x => {
        if (x.birth) return api("/api/leaves/birthdays", { method: "POST", json: { ...x.birth, name: x.text, hidden: !x.shared } });
        if (x.kind === "earn" || x.kind === "use") return api("/api/comp", { method: "POST", json: { memberId: x.id, day: x.day, kind: x.kind, minutes: x.minutes, reason: x.text } });
        if (x.kind === "duty") return api("/api/saturday", { method: "POST", json: { day: x.day, memberId: x.id } });
        const note = x.kind === "event" || x.kind === "memo";
        return api("/api/leaves", { method: "POST", json: { kind: x.kind as Half, ranges: [{ start: x.day, end: x.kind === "am" || x.kind === "pm" ? x.day : x.end }], ...(note ? { text: x.text, shared: x.shared } : { memberId: x.id }) } });
      }, x => x.say);
      return `휴가 ${adds.length}건을 넣었어요`;
    },
  };
}
