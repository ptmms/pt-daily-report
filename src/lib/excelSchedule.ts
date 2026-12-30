// 전체스케줄 엑셀(.xlsx). 올릴 때는 「스케줄」 시트만 읽는다.
import { type Config, MAIN_TX, PARTS, type Patient, type StartReport, addDays, makeSlots, schedulePatients, slotPatients, stretchOf } from "../domain";
import { type Cell, addSheet, cellDate, download, newBook } from "./excel";
import { type Plan as Common, type Source, cellTime, readBook, readRows, str } from "./excelPlan";
import { api } from "./api";
import { type DayData, dayStart, placed } from "./schedule";
import type { Sheet } from "./xl/book";

const SHEET = "스케줄";
const HEAD = ["날짜", "치료실", "치료사", "시간", "환자명", "외래/입원", "치료", "간격(분)"];
const EXAMPLE = "예시";
const text = (p: Patient) => `${p.name}${p.type ? `(${p.type})` : ""}${p.tx.length ? ` ${p.tx.join("·")}` : ""}${p.long || p.up ? " (확장)" : ""}`;

const WIDTHS = [12, 12, 10, 8, 14, 10, 20, 9];
const GUIDE: Cell[][] = [
  ["칸", "적는 법"], ["날짜", "2026-12-24 처럼 적어요"], ["치료사", "명단에 있는 이름 그대로 적어요. 치료실은 비워도 돼요"], ["시간", `08:30 부터 17:00 까지, 간격(30분 또는 20분)에 맞는 시각만 돼요`],
  ["외래/입원", "외래, 입원 또는 빈 칸"], ["치료", `${MAIN_TX.join(", ")} 가운데 여러 개는 쉼표로 나눠요`], [],
  ["주의", `올리면 「${SHEET}」 시트에 이름이 있는 치료사의 그날 스케줄이 파일 내용으로 바뀌어요. 줄을 지운 환자는 빠져요.`],
  ["", "이름이 하나도 없는 치료사는 그대로 둬요. 한 사람의 환자를 모두 빼려면 환자명만 비운 줄을 하나 남겨요."],
  ["", "팀원은 자기 스케줄만 바뀌고, 다른 치료사의 줄은 건너뛰어요."],
];
/** days: 날마다의 자료. screen: 보고 있는 화면을 옮긴 시트. 맨 앞에 두고, 올릴 때는 읽지 않는다. */
export function scheduleSheets(days: { date: string; d: DayData }[], cfg: Config, screen?: Sheet): Sheet[] {
  const wb = screen ? [screen] : newBook(), rows: Cell[][] = [HEAD], table: Cell[][] = [];
  let wide = 0;
  for (const { d, date } of days) {
    const list = [...PARTS, "관리"].flatMap(p => d.members.filter(m => m.part === p)).map(m => ({ m, ...dayStart(d, m.id, date) })).filter(x => x.m.role !== "leader" || x.report);
    for (const { m, start } of list) for (const p of schedulePatients(start, cfg.lunch)) rows.push([date, m.part, m.name, p.time, p.name, p.type, p.tx.join(","), start.interval]);
    // 여러 날이면 보고가 있는 날만 표로 놓는다.
    if (days.length > 1 && !list.some(x => x.report)) continue;
    const cells = list.map(({ start }) => new Map(makeSlots(start.interval, cfg.lunch).map(s => [s.time, slotPatients(start, s).map(text).join(", ")])));
    const times = [...new Set(cells.flatMap(c => [...c.keys()]))].sort();
    if (table.length) table.push([]);
    table.push([date, ...list.map(x => x.m.part)], ["시간", ...list.map(x => x.m.name)], ...times.map(t => [t, ...cells.map(c => c.get(t) ?? "")]));
    wide = Math.max(wide, list.length);
  }
  addSheet(wb, SHEET, rows, WIDTHS);
  // 보기 좋은 표. 올릴 때는 읽지 않는다.
  if (table.length) addSheet(wb, "표로 보기", table, [12, ...Array.from({ length: wide }, () => 22)]);
  addSheet(wb, "작성법", GUIDE, [12, 90]);
  return wb;
}
export const downloadSchedule = (d: DayData, date: string, cfg: Config, screen?: Sheet) => download(scheduleSheets([{ date, d }], cfg, screen), `전체스케줄_${date}.xlsx`);
/** 빈양식. 예시 두 줄은 환자명이 「예시」라 올려도 읽지 않는다. */
export const scheduleBlank = (date: string, me: { name: string; part: string }): Sheet[] => {
  const wb = newBook();
  addSheet(wb, SHEET, [HEAD, [date, me.part, me.name, "08:30", EXAMPLE, "외래", MAIN_TX[0], 30], [date, me.part, me.name, "09:00", EXAMPLE, "입원", MAIN_TX.slice(0, 2).join(","), 30]], WIDTHS);
  addSheet(wb, "작성법", [...GUIDE, ["예시", `환자명이 「${EXAMPLE}」인 줄은 읽지 않아요. 그 위에 고쳐 적어 주세요.`]], [12, 90]);
  return wb;
};

export type Change = { date: string; name: string; kind: "추가" | "수정" | "삭제"; what: string };
export type Plan = { days: { date: string; changes: { memberId: number; data: StartReport; base: string }[] }[]; changes: Change[]; problems: string[]; denied: string[]; same: number };

/** 두 목록을 견주어 새로 넣기·고치기·빼기로 나눈다. 이름이 같으면 고친 것으로 본다. */
function compare(was: (Patient & { time: string })[], now: (Patient & { time: string })[]): Omit<Change, "date" | "name">[] {
  const key = (p: Patient & { time: string }) => [p.time, p.name, p.type, [...p.tx].sort().join()].join("|"), say = (p: Patient & { time: string }) => `${p.time} ${text(p)}`;
  const left = [...was], fresh: typeof now = [];
  for (const p of now) { const i = left.findIndex(x => key(x) === key(p)); if (i >= 0) left.splice(i, 1); else fresh.push(p); }
  const out = fresh.map(p => {
    const i = left.findIndex(x => x.name === p.name);
    return i < 0 ? { kind: "추가" as const, what: say(p) } : { kind: "수정" as const, what: `${say(left.splice(i, 1)[0])} → ${say(p)}` };
  });
  return [...out, ...left.map(p => ({ kind: "삭제" as const, what: say(p) }))];
}

/** 파일을 읽어 지금 스케줄과 달라지는 것만 고른다. 저장은 하지 않는다. */
export async function planSchedule(src: Source, cfg: Config, today: string, read: (date: string) => Promise<DayData>, can: (memberId: number, date: string, d: DayData) => boolean): Promise<Plan | null> {
  const table = readRows(await readBook(src), SHEET, HEAD.filter(h => h !== "치료실" && h !== "간격(분)"));
  if (!table) return null;
  type Line = { no: number; time: unknown; name: string; type: string; tx: string[]; interval: number };
  const byDay = new Map<string, Map<string, Line[]>>(), problems: string[] = [];
  for (const r of table) {
    const [d, , who, time, name, type, tx, iv] = HEAD.map(h => r.raw(h));
    if (![d, who, time, name].some(str) || str(name) === EXAMPLE) continue;
    const date = cellDate(d), no = r.no;
    if (!date || !str(who)) { problems.push(`${no}행: ${date ? "치료사 이름" : "날짜"}을 읽을 수 없어요`); continue; }
    const day = byDay.get(date) ?? new Map<string, Line[]>();
    byDay.set(date, day);
    const list = day.get(str(who)) ?? [];
    day.set(str(who), list);
    list.push({ no, time, name: str(name).slice(0, 40), type: str(type), tx: str(tx).split(/[,，·/\s]+/).filter(Boolean), interval: Number(iv) });
  }
  if (byDay.size > 31) throw new Error("한 번에 31일까지만 올릴 수 있어요");

  const plan: Plan = { days: [], changes: [], problems, denied: [], same: 0 };
  for (const [date, people] of [...byDay].sort(([a], [b]) => a.localeCompare(b))) {
    if (date > addDays(today, 366)) { problems.push(`${date}: 1년 뒤까지만 넣을 수 있어요`); continue; }
    const d = await read(date), day: Plan["days"][number] = { date, changes: [] };
    for (const [name, lines] of people) {
      const m = d.members.filter(x => x.name.trim() === name);
      if (m.length !== 1) { problems.push(`${lines[0].no}행: ${m.length ? `「${name}」이(가) 두 명이에요` : `이름 「${name}」을 명단에서 찾지 못했어요`}`); continue; }
      const { report, start: old } = dayStart(d, m[0].id, date), iv = lines.find(l => l.interval === 20 || l.interval === 30)?.interval;
      const next: StartReport = { ...old, interval: iv === 20 || iv === 30 ? iv : old.interval, slots: {} };
      const slots = makeSlots(next.interval, cfg.lunch), wrong: string[] = [];
      for (const l of lines) {
        if (!l.name) continue;
        const time = cellTime(l.time), slot = slots.find(s => s.time === time), type = l.type === "외래" || l.type === "입원" ? l.type : "";
        const tx = l.tx.map(t => MAIN_TX.find(x => x.toLowerCase() === t.toLowerCase()) ?? ""), bad = l.tx.filter((_, i) => !tx[i]);
        if (!slot) wrong.push(`${l.no}행: 시간 「${str(l.time)}」이(가) ${next.interval}분 간격 시간표에 없어요`);
        else if (l.type && !type) wrong.push(`${l.no}행: 외래/입원 칸의 「${l.type}」을 알 수 없어요`);
        else if (bad.length) wrong.push(`${l.no}행: 치료 「${bad.join(", ")}」을 알 수 없어요`);
        else {
          if (slot.part === "lunch") next.lunchOn = true;
          // 파일에 없는 확장한 길이, 장비 표시, 인수인계 메모, 미실시 체크는 같은 이름의 환자에게 있던 것을 이어 준다.
          const equip = Object.values(old.slots).flat().find(p => p.name.trim() === l.name && p.equip)?.equip;
          const had = [...(old.slots[time] ?? []), ...Object.values(old.slots).flat()].filter(p => p.name.trim() === l.name), memo = had.find(p => p.memo)?.memo, missed = (old.slots[time] ?? []).find(p => p.name.trim() === l.name)?.missed ?? had.find(p => p.missed)?.missed, home = had.find(p => p.home)?.home, wide = stretchOf((old.slots[time] ?? []).find(p => p.name.trim() === l.name));
          (next.slots[time] ??= []).push(placed(next, time, { name: l.name, type, tx: MAIN_TX.filter(x => tx.includes(x)), ...(memo ? { memo } : {}), ...(missed ? { missed } : {}), ...(equip ? { equip } : {}), ...(home ? { home } : {}), ...wide }, cfg.lunch));
        }
      }
      // 한 줄이라도 못 읽으면 그 환자가 빠진 채 저장되지 않게, 그 치료사의 하루를 통째로 건너뛴다.
      if (wrong.length) { problems.push(...wrong, `${date} ${name}: 읽지 못한 줄이 있어 이 하루는 바꾸지 않아요`); continue; }
      const changes = compare(schedulePatients(old, cfg.lunch), schedulePatients(next, cfg.lunch));
      if (!changes.length) { plan.same++; continue; }
      if (!can(m[0].id, date, d)) { plan.denied.push(`${date} ${name}`); continue; }
      // 화면에 안 보이는 칸(반휴로 쉬는 칸, 닫은 점심)에 남아 있던 환자는 그대로 둔다.
      if (next.interval === old.interval) for (const s of slots) {
        const seen = new Set(slotPatients(old, s)), rest = (old.slots[s.time] ?? []).filter(p => p.name.trim() && !seen.has(p));
        if (rest.length && !(s.part === "lunch" && next.lunchOn)) next.slots[s.time] = [...(next.slots[s.time] ?? []), ...rest];
      }
      plan.changes.push(...changes.map(c => ({ ...c, date, name })));
      day.changes.push({ memberId: m[0].id, data: next, base: report?.updated_at ?? "" });
    }
    if (day.changes.length) plan.days.push(day);
  }
  return plan;
}

/** 전체스케줄과 엑셀 메뉴가 같이 쓰는 올리기 */
export async function schedulePlan(src: Source, cfg: Config, today: string, can: (memberId: number, date: string, d: DayData) => boolean): Promise<Common | null> {
  const seen = new Map<string, Promise<DayData>>(), read = (d: string) => seen.get(d) ?? seen.set(d, api<DayData>(`/api/schedule?date=${d}`)).get(d)!, p = await planSchedule(src, cfg, today, read, can);
  return p && {
    title: "전체스케줄", problems: p.problems, skipped: p.denied, same: p.same, note: "파일에 이름이 있는 치료사의 하루가 파일 내용으로 바뀌어요. 아래를 확인한 뒤 눌러 주세요.",
    lines: p.changes.map(c => ({ kind: c.kind, text: `${p.days.length > 1 ? `${c.date} ` : ""}${c.name} ${c.what}` })),
    save: async () => {
      let done = 0;
      // 날마다 한 번에 저장한다. 그 사이 누가 고친 날이면 서버가 받지 않는다.
      try { for (const day of p.days) { await api("/api/schedule", { method: "PUT", json: day }); done++; } }
      catch (e) { throw new Error(`${(e as Error).message}${done ? ` (앞의 ${done}일은 저장했어요. 파일을 다시 올리면 남은 것만 반영돼요)` : ". 파일을 다시 올려 주세요"}`); }
      return `전체스케줄 ${p.changes.length}건을 반영했어요`;
    },
  };
}
