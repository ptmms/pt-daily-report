// 팀장일지 엑셀(.xlsx). 앞은 화면 같은 달력, 뒤의 「팀장일지」와 「월별중점사항」은 고쳐서 다시 올릴 수 있는 표다.
import { type Config, EMOJI, type Goal, JOURNAL_RETIRED, type JournalEntry, type JournalRepeat, byJournalTime, emojiOf, journalOn, periodRange } from "../domain";
import { api } from "./api";
import { type Cell, addSheet, cellDate, download, newBook } from "./excel";
import { type Line, type Plan, type Source, cellTime, dayName, marked, monthsOf, readBook, readRows, realDay } from "./excelPlan";
import type { Sheet } from "./xl/book";
import { calendarSheet } from "./xl/month";

export const JOURNAL_SHEET = "팀장일지", GOAL_SHEET = "월별중점사항";
const HEAD = ["번호", "날짜", "요일", "시간", "항목", "내용", "반복", "반복 끝", "실행한 날"], WIDTHS = [9, 13, 8, 9, 14, 60, 14, 13, 30];
const GOALS = ["번호", "달", "내용", "매년", "상태"], GOAL_W = [9, 12, 70, 8, 16];
const REPEAT: Record<JournalRepeat, string> = { "": "", week: "매주", month: "매월(날짜)", monthw: "매월(요일)", year: "매년(날짜)", yearw: "매년(요일)" };
const repeatOf = (v: string): JournalRepeat | undefined => { const t = v.replace(/\s/g, ""); return !t || t === "반복안함" ? "" : t === "매월" ? "month" : t === "매년" ? "year" : (Object.keys(REPEAT) as JournalRepeat[]).find(k => k && REPEAT[k] === t); };
const STATE = { done: "실행", carried: "다음 달로 넘김" } as const;

/** 일지를 기간의 달을 통째로 읽는다. */
export async function loadJournal(from: string, to: string) {
  const a = `${from.slice(0, 7)}-01`, z = periodRange("month", to, "", "")[1], months = monthsOf(a, z);
  const [e, ...g] = await Promise.all([api<{ entries: JournalEntry[] }>(`/api/journal?from=${a}&to=${z}`), ...months.map(m => api<{ goals: Goal[] }>(`/api/journal/goals?month=${m}`))]);
  return { entries: e.entries, goals: new Map(months.map((m, i) => [m, g[i].goals])), from: a, to: z };
}
export function journalSheets(d: Awaited<ReturnType<typeof loadJournal>>, cfg: Config): Sheet[] {
  const items = new Map(cfg.journalItems.map(x => [x.id, x])), look = (e: JournalEntry) => ({ name: emojiOf(e.item) || (items.get(e.item)?.name ?? e.item_name), color: emojiOf(e.item) ? "#F0B429" : items.get(e.item)?.color ?? JOURNAL_RETIRED[e.item]?.[1] ?? "#7C93A2" });
  const sorted = [...d.entries].sort(byJournalTime), wb = newBook();
  wb.push(calendarSheet("팀장일지 달력", {
    title: "팀장일지", note: "줄이 그어진 것은 실행한 일지예요.", months: [...d.goals.keys()],
    chips: day => sorted.filter(e => journalOn(e, day)).map(e => ({ head: look(e).name, text: e.time ? `${e.time} ${e.text}`.trim() : e.text, color: look(e).color, strike: (e.checked ?? []).includes(day) })),
    above: m => { const l = d.goals.get(m) ?? []; return l.length ? [`월별 중점사항: ${l.map(g => `${g.state === "done" ? "✓ " : ""}${g.text}${g.state === "carried" ? "(넘김)" : ""}`).join("  ·  ")}`] : []; },
  }));
  addSheet(wb, JOURNAL_SHEET, [HEAD, ...[...d.entries].sort((a, b) => a.work_date.localeCompare(b.work_date) || byJournalTime(a, b)).map(e => [e.id, e.work_date, dayName(e.work_date), e.time ?? "", look(e).name, e.text, REPEAT[e.repeat], e.repeat_until ?? "", (e.checked ?? []).join(", ")] as Cell[])], WIDTHS);
  // 해마다 반복하는 것은 처음 적은 달에 한 줄만 적는다.
  const had = new Set<number>();
  addSheet(wb, GOAL_SHEET, [GOALS, ...[...d.goals].flatMap(([m, l]) => l.flatMap(g => (had.has(g.id) ? [] : (had.add(g.id), [[g.id, g.month, g.text, g.yearly ? "O" : "", g.state ? `${STATE[g.state]}${m === g.month ? "" : `(${m})`}` : ""] as Cell[]]))))], GOAL_W);
  addSheet(wb, "작성법", guide(cfg), [16, 100]);
  return wb;
}
const guide = (cfg: Config): Cell[][] => [
  ["칸", "적는 법"], ["번호", "내려받은 일지의 번호예요. 번호를 두고 고치면 그 일지가 바뀌고, 새로 넣을 때는 비워요"], ["날짜", "2026-12-24 처럼 적어요. 반복 일지는 시작하는 날이에요"],
  ["시간", "09:30 처럼 적어요. 비워도 돼요. 적은 것은 시간순으로 먼저 보여요"], ["항목", `${cfg.journalItems.map(x => x.name).join(", ")} 가운데 하나, 또는 이모티콘 하나`], ["내용", "비워도 돼요"], ["반복", `${Object.values(REPEAT).filter(Boolean).join(", ")} 또는 빈 칸(반복 안 함)`], ["반복 끝", "반복이 끝나는 날. 계속하려면 비워요"], ["요일·실행한 날·상태", "보기 쉽게 적어 둔 칸이라 올릴 때 읽지 않아요"], [],
  ["월별중점사항", "달은 2026-12 처럼, 해마다 반복하면 매년 칸에 O 를 적어요"], [],
  ["주의", "올리면 달라진 줄만 고치고, 번호가 빈 줄을 새로 넣어요. 파일에서 지운 줄은 지워지지 않아요. 지우는 것은 팀장일지에서 해 주세요."], ["", "팀장만 올릴 수 있어요."],
];
export const downloadJournal = async (from: string, to: string, cfg: Config) => download(journalSheets(await loadJournal(from, to), cfg), `팀장일지_${from.slice(0, 7)}${from.slice(0, 7) === to.slice(0, 7) ? "" : `_${to.slice(0, 7)}`}.xlsx`);
export const journalBlank = (cfg: Config): Sheet[] => {
  const wb = newBook();
  addSheet(wb, JOURNAL_SHEET, [HEAD], WIDTHS); addSheet(wb, GOAL_SHEET, [GOALS], GOAL_W); addSheet(wb, "작성법", guide(cfg), [16, 100]);
  return wb;
};

type Entry = { id?: number; date: string; item: string; itemName: string; /** 「시간」 칸이 없는 예전 파일이면 없다 */ time?: string; text: string; repeat: JournalRepeat; until: string | null };
type GoalIn = { id?: number; month: string; text: string; yearly: boolean };
const cut = (s: string) => (s.length > 40 ? `${s.slice(0, 40)}…` : s);
const EMOJI_ONLY = /^(\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]\uFE0F?\u20E3)/u;
const monthOf = (v: unknown) => { const d = cellDate(v); if (d) return d.slice(0, 7); const m = String(v ?? "").match(/^\s*(\d{4})\s*[-./년]\s*(\d{1,2})/); return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `${m[1]}-${m[2].padStart(2, "0")}` : ""; };

export async function planJournal(src: Source, cfg: Config): Promise<Plan | null> {
  const wb = await readBook(src), rows = readRows(wb, JOURNAL_SHEET, ["날짜", "항목", "내용"]), goals = readRows(wb, GOAL_SHEET, ["달", "내용"]);
  if (!rows && !goals) return null;
  const problems: string[] = [], lines: Line[] = [], entries: Entry[] = [], puts: GoalIn[] = [];
  let same = 0;
  if (rows?.length) {
    const now = (await api<{ entries: JournalEntry[] }>("/api/journal?from=1900-01-01&to=2999-12-31")).entries, byId = new Map(now.map(e => [e.id, e])), byName = new Map(cfg.journalItems.map(x => [x.name.trim(), x.id]));
    const nameOf = (e: JournalEntry) => emojiOf(e.item) || (cfg.journalItems.find(x => x.id === e.item)?.name ?? e.item_name), keyOf = (x: Entry) => JSON.stringify([x.date, x.item, x.time ?? "", x.text, x.repeat, x.until]);
    const of = (e: JournalEntry): Entry => ({ date: e.work_date, item: e.item, itemName: nameOf(e), time: e.time ?? "", text: e.text.trim(), repeat: e.repeat, until: e.repeat_until }), have = new Set(now.map(e => keyOf(of(e)))), seen = new Set<number>();
    for (const r of rows) {
      const no = `${JOURNAL_SHEET} ${r.no}행`, id = Number(r.get("번호")) || 0, date = cellDate(r.raw("날짜")), name = r.get("항목"), text = r.get("내용").replace(/\r\n/g, "\n").slice(0, 4000), repeat = repeatOf(r.get("반복")), end = r.get("반복 끝"), until = end ? cellDate(r.raw("반복 끝")) : null, old = byId.get(id);
      if (id && !old) { problems.push(`${no}: 번호 ${id} 일지는 지워졌거나 없어요. 새로 넣으려면 번호를 비워 주세요`); continue; }
      if (id && seen.has(id)) { problems.push(`${no}: 번호 ${id} 이(가) 두 줄이에요. 새로 넣는 줄은 번호를 비워 주세요`); continue; }
      if (id) seen.add(id);
      if (!realDay(date)) { problems.push(`${no}: 날짜 「${r.get("날짜")}」를 읽을 수 없어요`); continue; }
      const item = old && nameOf(old) === name ? old.item : byName.get(name) ?? (EMOJI_ONLY.test(name) && name.length <= 24 ? EMOJI + name : "");
      if (!item) { problems.push(`${no}: 항목 「${name}」이 없어요. 팀장일지에서 항목을 먼저 만들어 주세요`); continue; }
      if (repeat === undefined) { problems.push(`${no}: 반복 「${r.get("반복")}」을 알 수 없어요`); continue; }
      if (until !== null && (!realDay(until) || until < date)) { problems.push(`${no}: 반복이 끝나는 날을 확인해 주세요`); continue; }
      const timed = r.get("시간"), time = r.has("시간") ? (timed ? cellTime(r.raw("시간")) : "") : old?.time ?? "";
      if ((timed && !time) || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) { problems.push(`${no}: 시간 「${timed}」를 읽을 수 없어요. 09:30 처럼 적어 주세요`); continue; }
      const x: Entry = { ...(id ? { id } : {}), date, item, itemName: name, time, text, repeat, until: repeat ? until : null };
      if (id ? keyOf(x) === keyOf(of(old!)) : have.has(keyOf(x))) { same++; continue; }
      have.add(keyOf(x)); entries.push(x);
      lines.push({ kind: id ? "수정" : "추가", text: `${date} ${time ? `${time} ` : ""}${name} ${cut(text)}${id ? ` (전: ${old!.work_date} ${old!.time ? `${old!.time} ` : ""}${nameOf(old!)} ${cut(old!.text)})` : ""}` });
    }
  }
  if (goals?.length) {
    const months = [...new Set(goals.map(r => monthOf(r.raw("달"))).filter(Boolean))], ids = new Set(goals.map(r => Number(r.get("번호")) || 0).filter(Boolean));
    const now = new Map((await Promise.all(months.map(m => api<{ goals: Goal[] }>(`/api/journal/goals?month=${m}`)))).flatMap(r => r.goals.map(g => [g.id, g] as const))), have = new Set([...now.values()].map(g => `${g.month}|${g.text.trim()}`));
    for (const r of goals) {
      const no = `${GOAL_SHEET} ${r.no}행`, id = Number(r.get("번호")) || 0, month = monthOf(r.raw("달")), text = r.get("내용").slice(0, 200), yearly = marked(r.get("매년")), old = now.get(id);
      if (!month || !text) { problems.push(`${no}: ${month ? "내용이 비어 있어요" : `달 「${r.get("달")}」을 읽을 수 없어요`}`); continue; }
      if (id && !old) { problems.push(`${no}: 번호 ${id} 중점사항을 그 달에서 찾지 못했어요. 달은 바꿀 수 없고, 새로 넣으려면 번호를 비워 주세요`); continue; }
      if (id && !ids.delete(id)) { problems.push(`${no}: 번호 ${id} 이(가) 두 줄이에요`); continue; }
      if (old ? old.text.trim() === text && !!old.yearly === yearly : have.has(`${month}|${text}`)) { same++; continue; }
      have.add(`${month}|${text}`); puts.push({ ...(id ? { id } : {}), month, text, yearly });
      lines.push({ kind: id ? "수정" : "추가", text: `중점사항 ${month} ${cut(text)}${yearly ? " (매년)" : ""}${old ? ` (전: ${cut(old.text)})` : ""}` });
    }
  }
  return {
    title: "팀장일지", lines, problems, skipped: [], same, note: "번호가 있는 줄은 고치고, 번호가 빈 줄은 새로 넣어요. 파일에 없는 일지는 그대로 둬요.",
    save: async () => {
      const SIZE = 400;
      for (let i = 0; i < Math.max(entries.length, puts.length); i += SIZE) await api("/api/journal/import", { method: "POST", json: { entries: entries.slice(i, i + SIZE), goals: puts.slice(i, i + SIZE) } });
      return `팀장일지 ${entries.length + puts.length}건을 반영했어요`;
    },
  };
}
