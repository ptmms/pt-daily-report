// 인수인계 엑셀(.xlsx). 일일보고 「업무시작 전 보고」의 인수인계와 같은 환자·치료·장비·메모를 한 줄씩 담는다. 올리면 그 보고에 그대로 들어간다.
import { type Config, MAIN_TX, MEMO_MAX, PARTS, type Patient, type StartReport, addDays, dateKo, emptyStart, makeSlots, normalizeStart } from "../domain";
import { api } from "./api";
import { type Cell, addSheet, cellDate, newBook } from "./excel";
import { type Line, type Plan, type Source, cellTime, dayName, marked, readBook, readRows, str } from "./excelPlan";
import { handRows } from "./handover";
import { type DayData, dayStart, placed } from "./schedule";
import type { Sheet } from "./xl/book";

export const HAND_SHEET = "인수인계", HAND_DAYS = 31;
const HEAD = ["날짜", "요일", "치료실", "치료사", "시간", "환자명", "외래/입원", ...MAIN_TX, "장비", "미실시", "메모"], WIDTHS = [13, 7, 14, 12, 9, 16, 10, ...MAIN_TX.map(() => 7), 12, 9, 60];
const EXAMPLE = "예시";
type Day = DayData & { /** 내지도 적지도 않은 사람이 일일 보고를 열면 보게 될 내용(마지막에 낸 스케줄) */ bases?: Map<number, StartReport> };
/** 그날 그 사람의 보고. 아직 안 냈으면 적던 것(draft)을, 적은 것도 없으면 마지막에 낸 스케줄을 쓴다. 지난 날은 바로 보고가 된다. */
function open(d: Day, id: number, date: string): { start: StartReport; base: string; draft: boolean; any: boolean } {
  const { report, start } = dayStart(d, id, date), left = d.drafts.find(x => x.member_id === id), first = d.bases?.get(id);
  if (report) return { start, base: report.updated_at, draft: false, any: true };
  return { start: left ? left.data : first ? { ...first, halfAm: start.halfAm, halfPm: start.halfPm } : start, base: left?.updated_at ?? "", draft: !!left || !!d.bases, any: !!left };
}
async function readDay(date: string, today: string): Promise<Day> {
  const [d, b] = await Promise.all([api<DayData>(`/api/schedule?date=${date}`), date >= today ? api<{ bases: { member_id: number; data: StartReport | null }[] }>(`/api/schedule/bases?date=${date}`) : null]);
  return { ...d, ...(b ? { bases: new Map(b.bases.map(x => [x.member_id, x.data ? normalizeStart(x.data) : emptyStart()])) } : {}) };
}
const GUIDE = (cfg: Config): Cell[][] => [
  ["칸", "적는 법"], ["날짜, 치료사, 시간, 환자명", "꼭 적어요. 같은 날 같은 시간의 같은 이름을 찾아 바꾸고, 없으면 그 시간에 새로 넣어요"], ["외래/입원", "외래 또는 입원"], [MAIN_TX.join(", "), "받는 치료 칸에 O 를 적어요. 치료 칸을 모두 비우면 지금 것을 그대로 둬요"],
  ["장비", cfg.equipment.length ? `${cfg.equipment.map(e => e.name).join(", ")} 가운데 하나` : "설정에 장비가 없어요"], ["메모", "인수인계에 보이는 메모"], ["요일, 치료실, 미실시", "보기 쉽게 적어 둔 칸이라 올릴 때 읽지 않아요"], [],
  ["주의", "빈 칸은 지금 내용을 그대로 두고, 파일에서 지운 줄의 환자도 지워지지 않아요. 빼는 것은 일일 보고에서 해 주세요."], ["", "팀원은 오늘과 앞날의 자기 환자만 바꿀 수 있어요. 아직 안 낸 보고에 넣어도 제출한 것으로 치지 않아요."],
];
/** all 이 아니면 내 환자만 담는다. */
export function handSheets(days: { date: string; d: DayData }[], me: number, cfg: Config): Sheet[] {
  const wb = newBook(), rows: Cell[][] = [HEAD];
  for (const { date, d } of days) for (const m of [...PARTS, "관리"].flatMap(p => d.members.filter(x => x.part === p))) {
    if (!d.all && m.id !== me) continue;
    const x = open(d, m.id, date);
    if (x.any) for (const { t, p, equip } of handRows(x.start, cfg)) rows.push([date, dayName(date), m.part, m.name, t, p.name.trim(), p.type, ...MAIN_TX.map(k => (p.tx.includes(k) ? "O" : "")), equip, p.missed ? "미실시" : "", p.memo ?? ""]);
  }
  addSheet(wb, HAND_SHEET, rows, WIDTHS); addSheet(wb, "작성법", GUIDE(cfg), [26, 100]);
  return wb;
}
export const handBlank = (cfg: Config, date: string, me: { name: string; part: string }): Sheet[] => {
  const wb = newBook();
  addSheet(wb, HAND_SHEET, [HEAD, [date, dayName(date), me.part, me.name, "08:30", EXAMPLE, "외래", ...MAIN_TX.map((_, i) => (i ? "" : "O")), cfg.equipment[0]?.name ?? "", "", "메모 예시"]], WIDTHS);
  addSheet(wb, "작성법", [...GUIDE(cfg), ["예시", `환자명이 「${EXAMPLE}」인 줄은 읽지 않아요. 고쳐 적거나 지워 주세요.`]], [26, 100]);
  return wb;
};

/** 한 줄에서 바꾸려는 것만. nth: 같은 시간에 같은 이름이 여럿일 때 몇 번째인가 */
type Edit = { date: string; id: number; who: string; time: string; name: string; nth: number; set: Partial<Pick<Patient, "type" | "tx" | "equip" | "memo">> };
/** 같은 자리의 환자를 찾아 바꾼 목록을 돌려준다. 없으면 새로 넣는다. */
function put(s: StartReport, e: Edit, draft: boolean, cfg: Config) {
  const list = s.slots[e.time] ?? [], at = list.map((p, i) => [p, i] as const).filter(([p]) => p.name.trim() === e.name)[e.nth]?.[1];
  if (at !== undefined) { s.slots[e.time] = list.map((p, i) => (i === at ? { ...p, ...e.set } : p)); return; }
  if (makeSlots(s.interval, cfg.lunch).find(x => x.time === e.time)?.part === "lunch") s.lunchOn = true;
  s.slots[e.time] = [...list.filter(p => p.name.trim()), placed(s, e.time, { name: e.name, type: "", tx: [], ...e.set, ...(draft ? { moved: true as const } : {}) }, cfg.lunch)];
}

export async function planHand(src: Source, cfg: Config, today: string, can: (memberId: number, date: string, d: DayData) => boolean): Promise<Plan | null> {
  const table = readRows(await readBook(src), HAND_SHEET, ["날짜", "치료사", "시간", "환자명"]);
  if (!table) return null;
  const problems: string[] = [], lines: Line[] = [], edits: Edit[] = [], denied = new Map<string, number>(), days = new Map<string, Day>(), nth = new Map<string, number>();
  let same = 0;
  for (const r of table) {
    const no = `${HAND_SHEET} ${r.no}행`, date = cellDate(r.raw("날짜")), who = r.get("치료사"), time = cellTime(r.raw("시간")), name = r.get("환자명").slice(0, 40);
    if (!name || name === EXAMPLE) continue;
    if (!date || !who || !time) { problems.push(`${no}: ${!date ? "날짜" : !who ? "치료사 이름" : "시간"}을 읽을 수 없어요`); continue; }
    if (date > addDays(today, 366)) { problems.push(`${no}: 1년 뒤까지만 넣을 수 있어요`); continue; }
    if (!days.has(date)) { if (days.size >= HAND_DAYS) { problems.push(`${no}: 한 번에 ${HAND_DAYS}일까지만 올릴 수 있어요`); continue; } days.set(date, await readDay(date, today)); }
    const d = days.get(date)!, found = d.members.filter(m => m.name.trim() === who);
    if (found.length !== 1) { problems.push(`${no}: ${found.length ? `「${who}」이(가) 두 명이에요` : `이름 「${who}」을 명단에서 찾지 못했어요`}`); continue; }
    const id = found[0].id, { start } = open(d, id, date), key = `${date}|${id}|${time}|${name}`, n = nth.get(key) ?? 0;
    nth.set(key, n + 1);
    if (!makeSlots(start.interval, cfg.lunch).some(s => s.time === time)) { problems.push(`${no}: 시간 「${time}」이 ${start.interval}분 간격 시간표에 없어요`); continue; }
    const type = r.get("외래/입원"), tx = MAIN_TX.filter(t => { const v = r.get(t); return marked(v) || v.toUpperCase() === t.toUpperCase(); }), gear = r.get("장비"), equip = gear && cfg.equipment.find(e => e.name.trim() === gear)?.id, memo = str(r.raw("메모")).slice(0, MEMO_MAX);
    if (type && type !== "외래" && type !== "입원") { problems.push(`${no}: 외래/입원 칸의 「${type}」을 알 수 없어요`); continue; }
    if (gear && !equip) { problems.push(`${no}: 장비 「${gear}」이(가) 설정에 없어요`); continue; }
    const was = (start.slots[time] ?? []).filter(p => p.name.trim() === name)[n], set: Edit["set"] = {
      ...(type && type !== was?.type ? { type: type as Patient["type"] } : {}), ...(tx.length && [...tx].join() !== MAIN_TX.filter(t => was?.tx.includes(t)).join() ? { tx: [...tx] } : {}),
      ...(equip && equip !== was?.equip ? { equip } : {}), ...(memo && memo !== (was?.memo ?? "").trim() ? { memo } : {}),
    };
    if (was && !Object.keys(set).length) { same++; continue; }
    if (!can(id, date, d)) { const k = `${date} ${who}`; denied.set(k, (denied.get(k) ?? 0) + 1); continue; }
    edits.push({ date, id, who, time, name, nth: n, set });
    lines.push({ kind: was ? "수정" : "추가", text: `${date} ${who} ${time} ${name}${[set.type, set.tx?.join("·"), equip && set.equip && `장비 ${gear}`, set.memo && `메모 「${set.memo.slice(0, 30)}」`].filter(Boolean).map(x => ` ${x}`).join("")}` });
  }
  return {
    title: "인수인계", lines, problems, same, skipped: [...denied].map(([k, n]) => `${k} ${n}명`), note: "일일 보고의 시작 전 보고에 들어가요. 빈 칸과 파일에 없는 환자는 그대로 둬요.",
    save: async () => {
      const dates = [...new Set(edits.map(e => e.date))].sort();
      let done = 0;
      for (const date of dates) {
        // 그 사이 바뀐 것(같은 파일의 전체스케줄 포함)을 지우지 않게, 저장하기 바로 전에 다시 읽고 바꾼 칸만 얹는다.
        try {
          const d = await readDay(date, today), list = edits.filter(e => e.date === date);
          await api("/api/schedule", { method: "PUT", json: { date, changes: [...new Set(list.map(e => e.id))].map(id => {
            const { start, base, draft } = open(d, id, date), next = structuredClone(start);
            for (const e of list) if (e.id === id) put(next, e, draft, cfg);
            return { memberId: id, data: next, base, ...(draft ? { draft } : {}) };
          }) } });
          done++;
        } catch (e) { throw new Error(`${dateKo(date)}: ${(e as Error).message}${done ? ` (앞의 ${done}일은 저장했어요)` : ""}`); }
      }
      return `인수인계 ${edits.length}건을 반영했어요`;
    },
  };
}
