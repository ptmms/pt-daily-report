import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Calendar from "../components/Calendar";
import GoogleSync from "../components/GoogleSync";
import EmojiPicker from "../components/EmojiPicker";
import JournalItemEditor from "../components/JournalItemEditor";
import MonthGoals from "../components/MonthGoals";
import ExcelBar from "../components/ExcelBar";
import { inputCls } from "../components/fields";
import { EMOJI, JOURNAL_RETIRED, JOURNAL_ROWS, type DateRange, type Goal, type JournalEntry, type JournalItem, type JournalRepeat, byJournalTime, dateKo, datesBetween, emojiOf, journalOn, rangeDates, shiftJournal, weekdayText } from "../domain";
import { holidayOf } from "../holidays";
import { api } from "../lib/api";
import { readKeep, useDraft } from "../lib/draft";
import { type IcsEvent, buildIcs, download, googleAddUrl, rruleFor } from "../lib/ics";
import { useListOrder, useRowDrag } from "../lib/dragOrder";
import { newId } from "../lib/id";
import { useSession } from "../lib/session";

const btn = "rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1 text-[13px] hover:border-[#0E6B78]";
const mini = "rounded border border-[#C9D6DE] bg-white px-1.5 text-[12px] leading-5 hover:border-[#0E6B78]";
export const REPEAT_LABEL: Record<JournalRepeat, string> = { "": "반복 안 함", week: "매주", month: "매월", monthw: "매월", year: "매년", yearw: "매년" };
/** 처음 고를 때 보이는 반복. 요일로 반복하기(monthw, yearw)는 옆의 단추로 고른다. */
const REPEAT_MAIN: JournalRepeat[] = ["", "week", "month", "year"];
const repeatText = (r: JournalRepeat, d: string) => r === "month" ? `매월 ${Number(d.slice(8))}일` : r === "year" ? `매년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일` : r === "monthw" ? `매월 ${weekdayText(d)}` : r === "yearw" ? `매년 ${Number(d.slice(5, 7))}월 ${weekdayText(d)}` : REPEAT_LABEL[r];
const GONE = "#7C93A2";
const graphemes = new Intl.Segmenter("ko", { granularity: "grapheme" });
/** 글에 들어 있는 이모티콘 */
const facesIn = (text: string) => (/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(text) ? [...graphemes.segment(text)].map(s => s.segment).filter(s => /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(s)) : []);
/** 항목 색을 옅게 깐 표시. 글자는 늘 짙은 색이라 어떤 색을 골라도 읽힌다. */
const tint = (color: string, strong = false) => ({ background: `color-mix(in srgb, ${color} ${strong ? 26 : 13}%, white)`, borderColor: color });
/** 달력 칸에서 항목 이름이 놓이는 자리. 내용보다 아주 약간 진하고, 내용이 있으면 사이에 세로줄을 긋는다. */
const tag = (color: string, line: boolean) => ({ background: `color-mix(in srgb, ${color} 21%, white)`, borderRight: line ? `1px solid color-mix(in srgb, ${color} 45%, white)` : undefined });
/** 달력 칸의 항목 자리 너비(px). 두 글자, 세 글자, 이모티콘이 모두 같다. */
const TAG_WIDTH = 28;
/** 네 글자 항목을 달력에서만 줄여 쓰는 두 글자. 여기에 없는 네 글자 이름은 앞 두 글자를 쓴다(휴일근무 → 휴일). */
const SHORT = new Map(Object.entries({ 장비수리: "수리", 장비입고: "입고", 장비폐기: "폐기", 업무개선: "개선", 부서지원: "지원", 실적분석: "분석" }));
/** 달력 칸의 항목 이름. 네 글자는 두 글자로 줄이고, 다섯 글자부터는 두 줄로 나눈다. 정해진 너비에 들어가게 글자 크기를 맞춘다. */
function CellName({ name }: { name: string }) {
  const full = [...graphemes.segment(name)].map(s => s.segment), g = full.length !== 4 ? full : SHORT.has(name) ? [...SHORT.get(name)!] : full.slice(0, 2);
  const two = g.length > 3, row = two ? Math.ceil(g.length / 2) : g.length;
  const size = Math.min(two ? 9.5 : 12, Math.floor((TAG_WIDTH - 2) / (Math.max(row, 1) * 0.95) * 10) / 10);
  return <span aria-label={name} className="text-center tracking-[-0.05em]" style={{ fontSize: size, lineHeight: two ? "9.5px" : undefined }}>{two ? <>{g.slice(0, row).join("")}<br />{g.slice(row).join("")}</> : g.join("")}</span>;
}
/** 저장할 항목과 글. */
function written(f: { item: string; face: string[]; text: string }) {
  const rest = f.item ? f.face : f.face.slice(1);
  return { item: f.item || (f.face.length ? EMOJI + f.face[0] : ""), text: rest.length ? [rest.join(""), f.text].filter(Boolean).join(" ") : f.text };
}
const CHANGED_NOTE = "새로 전달된 팀장일지를 다시 불러와 적용했어요";


/** 팀장일지. 팀장이 날짜를 고르고 항목을 골라 내용을 적는다. 보기 권한을 받은 사람은 읽기만 한다. */
export default function Journal() {
  const { me, leader, can, today, config, setConfig, journalWidth, saveJournalWidth } = useSession();
  const split = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState<number | null>(null), width = wide ?? journalWidth;
  const allowed = can("journal");
  const items = config.journalItems, emojis = config.journalEmojis;
  const [month, setMonth] = useState(() => { const f = readKeep<{ id: number; start: string }>(me?.id ?? 0, "journal"); return (f?.id ? f.start : today).slice(0, 7); });
  const [ranges, setRanges] = useState<DateRange[]>(() => { const f = readKeep<{ id: number; start: string }>(me?.id ?? 0, "journal"), d = f?.id ? f.start : today; return [{ start: d, end: d }]; });
  const [span, setSpan] = useState<DateRange | null>(null);
  const onRange = useCallback((start: string, end: string) => setSpan({ start, end }), []);
  const dates = useMemo(() => rangeDates(ranges), [ranges]);
  const date = dates[0];
  // face: 항목과 함께 고른 이모티콘. 항목이 있으면 글 앞에 붙고, 이모티콘만 골랐으면 그것이 항목이 된다.
  const blank = { id: 0, item: "", face: [] as string[], text: "", time: "", repeat: "" as JournalRepeat, until: "", start: "" };
  const [form, setForm] = useDraft("journal", blank);
  // 항목별로 모아보기: 켜면 고른 항목만 달력과 목록에 보인다. 아무것도 안 골랐으면 모두 보인다.
  const [filtering, setFiltering] = useState(false);
  const [only, setOnly] = useState<string[]>([]);
  // 두 번 누른 항목의 이름·색 고치기. 새 항목은 id 가 비어 있다.
  const [editing, setEditing] = useState<JournalItem | null>(null);
  const [picking, setPicking] = useState(false);
  const [entries, setEntries] = useState<JournalEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [notice, setNotice] = useState("");
  const [goalsKey, setGoalsKey] = useState(0);
  const [exportMsg, setExportMsg] = useState("");
  /** 엑셀에 담을 기간 */
  const [xlSpan, setXlSpan] = useState<"month" | "year">("month");
  // 마지막으로 읽은 변경 표식. 다른 곳에서 바뀌었는지 알 때 쓴다.
  const stampRef = useRef<string | null>(null);
  const [stamp, setStamp] = useState("");

  const load = useCallback(async () => {
    const r = await api<{ entries: JournalEntry[] }>(`/api/journal?from=${span!.start}&to=${span!.end}`);
    return r.entries;
  }, [span]);
  const syncStamp = useCallback(() => api<{ stamp: string }>("/api/journal/stamp").then(r => { stampRef.current = r.stamp; setStamp(r.stamp); }).catch(() => { /* 다음 번에 다시 */ }), []);
  useEffect(() => {
    if (!allowed || !span) return;
    let live = true;
    load().then(e => { if (live) { setEntries(e); syncStamp(); } }).catch(e => live && setMsg({ error: (e as Error).message }));
    return () => { live = false; };
  }, [load, allowed, span, syncStamp]);

  // 다른 곳에서 새 내용이 들어오면 20초 안에 알아채고, 바뀌었을 때만 다시 읽는다.
  useEffect(() => {
    if (!allowed || !span) return;
    let live = true;
    const tick = async () => {
      if (document.hidden) return;
      try {
        const r = await api<{ stamp: string }>("/api/journal/stamp");
        if (!live) return;
        const changed = stampRef.current !== null && r.stamp !== stampRef.current;
        stampRef.current = r.stamp; setStamp(r.stamp);
        if (!changed) return;
        const e = await load();
        if (!live) return;
        setEntries(e); setGoalsKey(k => k + 1); setNotice(CHANGED_NOTE);
      } catch { /* 연결이 잠시 끊겨도 다음 번에 다시 본다 */ }
    };
    const id = window.setInterval(tick, 20000);
    return () => { live = false; window.clearInterval(id); };
  }, [allowed, span, load]);

  const byDay = useMemo(() => {
    // 시각을 적은 것은 시간순으로 맨 위, 나머지는 먼저 입력한 것이 위로 온다. 끌어서 정한 순서(sort)가 있으면 그 순서를 따른다.
    const sorted = [...(entries ?? [])].sort(byJournalTime);
    return new Map(span ? datesBetween(span.start, span.end).map(d => [d, sorted.filter(e => journalOn(e, d))]) : []);
  }, [entries, span]);

  // 항목(이름·색·줄·순서)을 바꾸면 바로 저장한다. 실패하면 되돌린다.
  const saveItems = (next: JournalItem[]) => saveSet({ journalItems: next }, { items: next });
  const saveEmojis = (next: string[]) => saveSet({ journalEmojis: next }, { emojis: next });
  function saveSet(patch: Partial<typeof config>, json: object) {
    const before = config;
    setConfig({ ...config, ...patch });
    setMsg({});
    api<{ config: typeof config }>("/api/admin/journal-items", { method: "PUT", json }).then(r => setConfig(r.config))
      .catch(e => { setConfig(before); setMsg({ error: (e as Error).message }); });
  }
  const rows = useMemo(() => {
    const out: string[][] = [];
    for (const x of items) (out[x.row] ??= []).push(x.id);
    return Array.from(out, r => r ?? []).filter(r => r.length);
  }, [items]);
  const chips = useRowDrag(rows, next => saveItems(next.flatMap((ids, row) => ids.flatMap(id => { const x = items.find(i => i.id === id); return x ? [{ ...x, row }] : []; }))), JOURNAL_ROWS);
  // 이모티콘이나 줄바꿈을 「새로 적기」 내용의 커서 자리에 넣는다.
  const noteRef = useRef<HTMLTextAreaElement>(null);
  function insertFace(e: string) {
    const el = noteRef.current;
    if (!el) return;
    const a = el.selectionStart, b = el.selectionEnd;
    setForm(f => ({ ...f, text: f.text.slice(0, a) + e + f.text.slice(b) }));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + e.length, a + e.length); });
  }
  // 이모티콘은 맨 아래 한 묶음. 끌면 순서가 바뀌고, 내용 칸에 놓으면 글에, 달력의 날짜에 놓으면 그날 일지로 들어간다.
  const faces = useRowDrag([emojis], next => saveEmojis(next.flat()), 1, (e, el) => {
    if (el.closest("[data-note]")) { insertFace(e); return; }
    const d = el.closest<HTMLElement>("[data-date]")?.dataset.date;
    if (d) run(() => api("/api/journal", { method: "POST", json: { dates: [d], item: EMOJI + e, itemName: e, text: "", repeat: "", until: null } }), `${dateKo(d)}에 ${e} 을(를) 넣었어요`, true);
  });
  // 일지마다 들어 있는 이모티콘(항목으로 넣은 것과 글에 적은 것)
  const faceMap = useMemo(() => new Map((entries ?? []).map(e => [e.id, [emojiOf(e.item), ...facesIn(e.text)].filter(Boolean)])), [entries]);
  // 모아보기에는 지금 놓인 것과, 뺐지만 일지에 남아 있는 이모티콘이 모두 나온다.
  const allFaces = useMemo(() => [...new Set([...emojis, ...faceMap.values()].flat())], [emojis, faceMap]);
  const shownOnly = filtering ? only.filter(id => emojiOf(id) || items.some(x => x.id === id)) : [];
  const nameOf = (id: string) => emojiOf(id) || (items.find(x => x.id === id)?.name ?? "");

  const look = (e: JournalEntry): JournalItem => emojiOf(e.item) ? { id: e.item, name: emojiOf(e.item), color: "#F0B429", repeat: "", row: 0 } : items.find(x => x.id === e.item) ?? { id: e.item, name: e.item_name, color: JOURNAL_RETIRED[e.item]?.[1] ?? GONE, repeat: "", row: 0 };
  const on = (d: string) => { const l = byDay.get(d) ?? []; return shownOnly.length ? l.filter(e => shownOnly.includes(e.item) || faceMap.get(e.id)?.some(x => shownOnly.includes(EMOJI + x))) : l; };
  // 여러 날을 골랐으면 날짜 순서로 보이고, 반복 일지는 처음 나오는 날에 한 번만 보인다.
  const many = dates.length > 1, title = many ? `${dates.length}일 고름` : dateKo(date);
  const had = new Set<number>();
  const list = dates.flatMap(d => on(d).filter(e => !had.has(e.id) && had.add(e.id)).map(e => ({ e, d })));
  const byId = new Map(list.map(x => [x.e.id, x]));
  // 끌어서 바꾼 순서는 화면에 보이는 일지끼리 저장한다. 모아보기로 일부만 보일 때는 끌지 않는다.
  const reorder = (ids: number[]) => {
    setMsg({});
    setEntries(prev => prev?.map(x => { const i = ids.indexOf(x.id); return i >= 0 ? { ...x, sort: i + 1 } : x }) ?? null);
    api("/api/journal/sort", { method: "POST", json: { ids } }).then(() => load()).then(e => { setEntries(e); syncStamp(); })
      .catch(e => setMsg({ error: (e as Error).message }));
  };
  const drag = useListOrder(list.map(x => x.e.id), reorder);
  const shown = drag.order.flatMap(id => byId.get(id) ?? []), sortable = leader && !shownOnly.length;

  const was = entries?.find(e => e.id === form.id);
  const out = written(form);
  const changed = !!was && (out.text !== was.text || out.item !== was.item || (form.time ?? "") !== (was.time ?? "") || form.repeat !== was.repeat || form.start !== was.work_date || form.until !== (was.repeat_until ?? ""));
  function pick(next: DateRange[]) {
    // 적어도 하루는 골라 둔다.
    if (!next.length || JSON.stringify(next) === JSON.stringify(ranges)) return;
    // 새로 적던 내용은 날짜만 바꿔 그대로 두고, 고치던 일지는 놓는다.
    if (form.id) { if (changed && !confirm("고치던 내용을 저장하지 않고 다른 날짜로 갈까요?")) return; setForm(blank); }
    setRanges(next); setMsg({}); setNotice("");
  }
  /** keep: 적던 내용을 그대로 둔다 */
  async function run(fn: () => Promise<unknown>, ok: string, keep = false) {
    setBusy(true); setMsg({}); setNotice("");
    try { await fn(); setMsg({ ok }); if (!keep) setForm(blank); setEntries(await load()); await syncStamp(); }
    catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(false); }
  }
  const save = () => {
    const old = entries?.find(e => e.id === form.id);
    if (form.id) {
      const json = { date: form.start, item: out.item, itemName: nameOf(out.item) || old?.item_name || "", time: form.time ?? "", text: out.text, repeat: form.repeat, until: form.until || null };
      return run(() => api(`/api/journal/${form.id}`, { method: "PUT", json }), "고친 내용을 저장했어요");
    }
    // 고른 날마다 한 건씩 넣는다.
    return run(() => api("/api/journal", { method: "POST", json: { dates, item: out.item, itemName: nameOf(out.item), time: form.time ?? "", text: out.text, repeat: form.repeat, until: form.until || null } }),
      dates.length > 1 ? `${dates.length}일에 넣었어요` : "일지에 넣었어요");
  };
  const submit = () => {
    if (busy) return;
    if (!out.item) { setMsg({ error: "항목이나 이모티콘을 먼저 골라 주세요" }); return; }
    save();
  };
  /** Enter 는 일지에 넣기, Ctrl+Enter 는 줄바꿈. 한글을 조합하는 중의 Enter 는 글자를 끝맺는 것이라 넣지 않는다. */
  function noteKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) insertFace("\n");
    else if (!e.repeat) submit();
  }
  const edit = (e: JournalEntry) => { setFiltering(false); setEditing(null); setPicking(false); setForm({ id: e.id, item: emojiOf(e.item) ? "" : e.item, face: emojiOf(e.item) ? [emojiOf(e.item)] : [], text: e.text, time: e.time ?? "", repeat: e.repeat, until: e.repeat_until ?? "", start: e.work_date }); setMsg({}); };
  const remove = (e: JournalEntry) => {
    if (confirm(e.repeat ? `「${look(e).name}」 일지는 ${repeatText(e.repeat, e.work_date)} 반복이에요. 반복되는 날 모두에서 지울까요?` : `「${look(e).name}」 일지를 지울까요?`))
      run(() => api(`/api/journal/${e.id}`, { method: "DELETE" }), "일지를 지웠어요");
  };
  function move(id: number, from: string, to: string, copy: boolean) {
    const e = entries?.find(x => x.id === id);
    if (!e || busy) return;
    const base = { item: e.item, itemName: look(e).name, time: e.time ?? "", text: e.text }, day = dateKo(to);
    // 반복 일지를 복사하면 놓은 날에 한 번짜리로 넣는다.
    if (copy) { run(() => api("/api/journal", { method: "POST", json: { ...base, date: to, repeat: "", until: null } }), `${day}에 복사했어요`, true); return; }
    if (form.id === id && changed && !confirm("고치던 내용은 저장되지 않아요. 옮길까요?")) return;
    if (e.repeat && !confirm(`「${look(e).name}」 일지는 ${repeatText(e.repeat, e.work_date)} 반복이에요. 반복되는 날이 모두 함께 옮겨져요. 옮길까요?`)) return;
    run(() => api(`/api/journal/${id}`, { method: "PUT", json: { ...base, ...shiftJournal(e, from, to), repeat: e.repeat } }), `${day}로 옮겼어요`, form.id !== id);
  }
  /** 날짜별 실행 체크. 반복 일지는 그날만 바뀐다. */
  async function toggleDone(e: JournalEntry, d: string) {
    const done = !(e.checked ?? []).includes(d);
    setEntries(prev => prev?.map(x => x.id === e.id ? { ...x, checked: done ? [...(x.checked ?? []), d] : (x.checked ?? []).filter(y => y !== d) } : x) ?? null);
    try { await api(`/api/journal/${e.id}/done`, { method: "PUT", json: { day: d, done } }); await syncStamp(); }
    catch (err) { setMsg({ error: (err as Error).message }); setEntries(await load()); }
  }

  const toEvent = (e: JournalEntry): IcsEvent => {
    const name = look(e).name, first = e.text.split("\n")[0].slice(0, 100);
    return { uid: `journal-${e.id}`, date: e.work_date, summary: `${e.time ? `${e.time} ` : ""}${name}${first ? ` · ${first}` : ""}`, description: e.text || undefined, rrule: rruleFor(e.repeat, e.work_date, e.repeat_until) };
  };
  async function exportMonth() {
    setExportMsg("");
    try {
      const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
      const [r, g] = await Promise.all([
        api<{ entries: JournalEntry[] }>(`/api/journal?from=${month}-01&to=${month}-${String(last).padStart(2, "0")}`),
        api<{ goals: Goal[] }>(`/api/journal/goals?month=${month}`),
      ]);
      const events: IcsEvent[] = [
        ...r.entries.map(toEvent),
        // 월별 중점사항은 그 달 첫날에 종일 일정으로 넣는다.
        ...g.goals.map(x => ({ uid: `goal-${x.id}-${month}`, date: `${month}-01`, summary: `[중점] ${x.text}`, description: x.state === "done" ? "실행함" : x.state === "carried" ? "다음 달로 넘김" : undefined })),
      ];
      download(`팀장일지-${month}.ics`, buildIcs(events));
      setExportMsg(`${events.length}건을 내려받았어요. 구글 캘린더 설정의 「가져오기」에서 넣어 주세요.`);
    } catch (err) { setExportMsg((err as Error).message); }
  }

  // 달력 오른쪽 끝을 끌어 너비를 바꾼다. 놓으면 이 사람의 너비로 저장해 다음 로그인에도 이어진다.
  function resize(e: React.PointerEvent<HTMLElement>) {
    const box = split.current?.getBoundingClientRect(), bar = e.currentTarget;
    if (!box || e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX, from = bar.parentElement!.getBoundingClientRect().width;
    let at = 0;
    const move = (m: PointerEvent) => { if (at || Math.abs(m.clientX - x0) > 3) { at = Math.min(75, Math.max(30, ((from + m.clientX - x0) / box.width) * 100)); setWide(at); } };
    const end = () => { bar.removeEventListener("pointermove", move); bar.removeEventListener("lostpointercapture", end); if (at) saveJournalWidth(at); setWide(null); };
    bar.setPointerCapture(e.pointerId);
    bar.addEventListener("pointermove", move); bar.addEventListener("lostpointercapture", end);
  }

  if (!allowed) return null;

  const excel = () => import("../lib/excelJournal"), year = month.slice(0, 4);
  const down = async () => (await excel()).downloadJournal(xlSpan === "year" ? `${year}-01-01` : `${month}-01`, xlSpan === "year" ? `${year}-12-31` : `${month}-01`, config);
  const up = async (file: File) => { const p = await (await excel()).planJournal(file, config); if (!p) throw new Error("「팀장일지」나 「월별중점사항」 시트가 없어요. 엑셀을 내려받거나 빈양식을 받아 그 모양대로 적어 주세요"); return p; };
  const blankFile = async () => { const [x, b] = await Promise.all([excel(), import("../lib/excel")]); b.download(x.journalBlank(config), "팀장일지_빈양식.xlsx"); };
  const saved = async () => { setGoalsKey(k => k + 1); try { setEntries(await load()); await syncStamp(); } catch (e) { setMsg({ error: (e as Error).message }); } };

  return (
    <main className="mx-auto max-w-[1600px] px-4 py-3 sm:px-6">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
      <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em]">팀장일지</h1>
      <p className="text-[14px] text-[#5B7180]">{leader ? "날짜를 누르거나 끌고(떨어진 날은 Ctrl) 항목을 골라 적어요. 팀장과 보기 권한을 준 사람만 볼 수 있어요. 항목을 두 번 누르면 이름과 색을 바꿔요." : "날짜를 누르면 그날 일지가 보여요. 읽기만 할 수 있어요."}</p>
      <ExcelBar className="ml-auto self-center" down={down} up={leader ? up : undefined} blank={leader ? blankFile : undefined} onSaved={saved} side={<select aria-label="엑셀에 담을 기간" value={xlSpan} onChange={e => setXlSpan(e.target.value as "month" | "year")} className={`${inputCls} h-9 py-1 text-[14px]`}><option value="month">{Number(month.slice(5))}월</option><option value="year">{year}년 전체</option></select>} />
      </div>
      {notice && <p role="status" className="mt-2 rounded-md bg-[#E3F0F2] px-3 py-1.5 text-[14px] text-[#0B4F59]">{notice}</p>}

      <div ref={split} style={{ "--cal": `${width}%` } as React.CSSProperties} className={`mt-2.5 grid items-start gap-4 xl:grid-rows-[auto_1fr] ${width ? "xl:grid-cols-[minmax(28rem,var(--cal))_minmax(24rem,1fr)]" : "xl:grid-cols-[minmax(0,1fr)_36rem]"}`}>
        {/* 넓은 화면에서는 오른쪽 위, 좁은 화면에서는 달력 위에 놓인다. */}
        <div className="min-w-0 xl:col-start-2 xl:row-start-1"><MonthGoals month={month} canEdit={leader} reloadKey={goalsKey} onSaved={syncStamp} /></div>
        <div className="relative min-w-0 xl:col-start-1 xl:row-span-2 xl:row-start-1">
        <div role="separator" aria-orientation="vertical" aria-label="달력 너비" aria-valuemin={30} aria-valuemax={75} aria-valuenow={width || 62} tabIndex={0} title="끌어서 달력 너비를 바꿔요. 두 번 누르면 처음 너비로 돌아가요"
          onPointerDown={resize} onDoubleClick={() => { setWide(null); saveJournalWidth(0); }}
          onKeyDown={e => { const d = e.key === "ArrowLeft" ? -2 : e.key === "ArrowRight" ? 2 : 0; if (d) { e.preventDefault(); saveJournalWidth(Math.min(75, Math.max(30, (width || 62) + d))); } }}
          className="group absolute inset-y-0 -right-4 z-10 hidden w-4 cursor-col-resize touch-none place-items-center xl:grid"><span className={`h-16 w-1.5 rounded-full ${wide ? "bg-[#0E6B78]" : "bg-[#B4C4CE] group-hover:bg-[#0E6B78]"}`} /></div>
        <Calendar month={month} onMonth={setMonth} today={today} ranges={ranges} onSelect={pick} onRange={onRange} onMove={leader ? move : undefined} holiday={holidayOf}
          extra={shownOnly.length ? <span className="font-semibold text-[#0B4F59]">{shownOnly.map(nameOf).join(", ")}만 보는 중</span> : null}>
          {d => {
            const l = on(d);
            return (
              <ul className="grid gap-0.5">
                {l.map(e => {
                  const it = look(e);
                  return (
                    <li key={e.id} data-entry={e.id} title={`${e.time ? `${e.time} ` : ""}${it.name}${e.text ? ` · ${e.text}` : ""}`} className={`flex overflow-hidden rounded-r border-l-[3px] text-[13px] leading-[1.45] ${(e.checked ?? []).includes(d) ? "line-through opacity-60" : ""}`} style={tint(it.color)}>
                      <span className="flex shrink-0 items-center justify-center overflow-hidden whitespace-nowrap py-px" style={{ ...tag(it.color, !!(e.text || e.time)), width: TAG_WIDTH }}>{emojiOf(e.item) ? <b className="emoji text-[14px] leading-[19px]">{it.name}</b> : <CellName name={it.name} />}</span>
                      {(e.text || e.time) && <span className="min-w-0 flex-1 truncate px-1 py-px text-[#3B5566]">{e.time && <b className="mr-1 tabular-nums text-[#10263A]">{e.time}</b>}{e.text}</span>}
                    </li>
                  );
                })}
              </ul>
            );
          }}
        </Calendar>
        </div>

        <section aria-label={`${title} 일지`} className="grid gap-2.5 rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA] xl:sticky xl:top-20 xl:col-start-2 xl:row-start-2">
          <div>
            <h2 className="text-[18px] font-bold tracking-[-0.01em]">{title}</h2>
            {many && <p className="mt-1 max-h-24 overflow-y-auto text-[14px] text-[#4C6373]">{ranges.map(r => (r.start === r.end ? dateKo(r.start) : `${dateKo(r.start)} ~ ${dateKo(r.end)}`)).join(", ")}</p>}
          </div>
          {entries === null ? <p className="text-[15px] text-[#5B7180]">{msg.error ? "일지를 불러오지 못했어요." : "불러오는 중…"}</p>
            : !list.length ? <p className="text-[15px] text-[#7C93A2]">{shownOnly.length ? "고른 항목의 일지가 없어요." : "적어 둔 일지가 없어요."}</p> : (
              <ul ref={drag.box.ref} className={`grid gap-1 ${many ? "max-h-48 overflow-y-auto" : ""}`}>
                {shown.map(({ e, d }) => {
                  const it = look(e), doneDay = (e.checked ?? []).includes(d);
                  return (
                      <li key={e.id} {...drag.row(e.id)} className={`flex items-start gap-2 rounded-r-md border-l-4 px-2.5 py-1 text-[14px] leading-[1.45] ${form.id === e.id ? "outline-2 outline-[#0E6B78]" : ""} ${drag.movingKey === e.id ? "opacity-60 outline-2 outline-dashed outline-[#0E6B78]" : ""}`} style={tint(it.color)}>
                        {sortable && !e.time && <span {...drag.handle(e.id)} role="button" tabIndex={-1} aria-label={`${it.name} 순서 바꾸기`} title="끌어서 위아래로 순서 바꾸기" className="mt-0.5 cursor-grab touch-none select-none text-[14px] leading-none text-[#9AACB8]">⋮⋮</span>}
                        <input type="checkbox" checked={doneDay} disabled={!leader || busy} onChange={() => toggleDone(e, d)} aria-label={`${it.name} 실행`} title="실행했으면 체크" className="mt-1 h-4 w-4 shrink-0 accent-[#0E6B78] disabled:opacity-60" />
                        <p {...(sortable && !e.time ? drag.handle(e.id) : {})} title={sortable && !e.time ? "끌어서 위아래로 순서 바꾸기" : undefined}
                          className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${sortable && !e.time ? "cursor-grab select-none" : ""} ${doneDay ? "text-[#9AACB8] line-through" : ""}`}>
                          {e.time && <b className="mr-1.5 tabular-nums text-[#0B5862]">{e.time}</b>}
                          <b className={`mr-1.5 ${emojiOf(e.item) ? "emoji text-[18px]" : ""}`}>{it.name}</b>
                          {many && <span className="mr-1.5 text-[13px] text-[#4C6373]">{Number(d.slice(5, 7))}월 {Number(d.slice(8))}일</span>}
                          {e.text}
                        </p>
                        {leader && <span className="flex shrink-0 gap-1">
                          <button type="button" disabled={busy} className={mini} onClick={() => edit(e)}>고치기</button>
                          <button type="button" disabled={busy} className={`${mini} text-[#A42A22]`} onClick={() => remove(e)}>지우기</button>
                        </span>}
                      </li>
                  );
                })}
              </ul>
            )}

          <div className="grid gap-2 border-t border-[#E3EAEE] pt-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[15px] font-semibold">{filtering ? "항목별로 모아보기" : !leader ? "항목" : form.id ? "일지 고치기" : many ? `새로 적기 (고른 ${dates.length}일에 모두)` : "새로 적기"} <span className="text-[13px] font-normal text-[#7C93A2]">{filtering ? "항목과 아래 이모티콘을 함께 여러 개 고를 수 있어요" : leader ? "끌면 자리 바꾸기, 두 번 누르면 이름·색 고치기" : ""}</span></p>
              <span className="flex gap-1.5">
                {filtering && only.length > 0 && <button type="button" onClick={() => setOnly([])} className={btn}>모두 풀기</button>}
                <button type="button" aria-pressed={filtering} onClick={() => { setFiltering(f => !f); setOnly([]); setEditing(null); setPicking(false); }} className={`${btn} ${filtering ? "border-[#0E6B78] bg-[#E3F0F2] font-semibold" : ""}`}>{filtering ? "모아보기 끝내기" : "항목별로 모아보기"}</button>
              </span>
            </div>
            {(leader || filtering) && <div {...chips.box} role={filtering ? "group" : "radiogroup"} aria-label={filtering ? "모아볼 항목" : "항목"} className="grid gap-1">
              {chips.rows.map((ids, line) => (
                <div key={line} {...chips.row(line)} className={`flex min-h-6 flex-wrap gap-1 ${ids.length ? "" : "rounded-md border border-dashed border-[#0E6B78] bg-[#F1F8F9]"}`}>
                  {!ids.length && <span className="px-2 text-[13px] leading-6 text-[#5B7180]">여기에 놓으면 {line + 1}번째 줄이 생겨요</span>}
                  {ids.flatMap(id => items.find(x => x.id === id) ?? []).map(it => {
                    const sel = filtering ? only.includes(it.id) : form.item === it.id;
                    const press = () => (filtering ? setOnly(o => (o.includes(it.id) ? o.filter(x => x !== it.id) : [...o, it.id])) : setForm(f => ({ ...f, item: it.id, repeat: it.repeat, until: it.repeat ? f.until : "" })));
                    return (
                      <button key={it.id} {...(filtering ? {} : chips.bind(it.id))} type="button" role={filtering ? "checkbox" : "radio"} aria-checked={sel} onClick={press}
                        onDoubleClick={() => { if (!filtering) setEditing(it); }} onKeyDown={e => { if (e.key === "F2" && !filtering) setEditing(it); }}
                        style={tint(it.color, sel)} className={`select-none rounded-md border-l-[3px] px-1.5 py-0.5 text-[13px] ${filtering ? "" : "touch-none"} ${chips.movingKey === it.id ? "cursor-grabbing opacity-60 outline-2 outline-dashed outline-[#0E6B78]" : sel ? "font-bold outline-2 outline-[#10263A]" : "hover:outline-1 hover:outline-[#9AACB8]"}`}>{filtering && sel && "✓ "}{it.name}</button>
                    );
                  })}
                  {!filtering && line === rows.length - 1 && !chips.movingKey && <button type="button" onClick={() => setEditing({ id: "", name: "", color: "#0E6B78", repeat: "", row: line })} className="rounded-md border border-dashed border-[#9AACB8] px-1.5 py-0.5 text-[13px] text-[#5B7180] hover:border-[#0E6B78]">+ 항목</button>}
                </div>
              ))}
              {!items.length && !filtering && <button type="button" onClick={() => setEditing({ id: "", name: "", color: "#0E6B78", repeat: "", row: 0 })} className={`${btn} justify-self-start border-dashed`}>+ 항목 만들기</button>}
            </div>}
            {editing && !filtering && <JournalItemEditor key={editing.id || "new"} item={editing} names={items.filter(x => x.id !== editing.id).map(x => x.name)} onClose={() => setEditing(null)}
              onSave={it => { saveItems(it.id ? items.map(x => (x.id === it.id ? it : x)) : [...items, { ...it, id: newId() }]); setEditing(null); }}
              onRemove={() => { saveItems(items.filter(x => x.id !== editing.id)); setForm(f => (f.item === editing.id ? { ...f, item: "" } : f)); setEditing(null); }} />}
          </div>
          {leader && !filtering && <form data-note onSubmit={e => { e.preventDefault(); submit(); }} className={`grid gap-2 rounded-md ${faces.movingKey ? "outline-2 outline-dashed outline-offset-4 outline-[#0E6B78]" : ""}`}>
            <textarea ref={noteRef} aria-label="내용" placeholder="내용을 적어주세요 / 줄바꿈 control+enter" rows={2} value={form.text} onKeyDown={noteKey} onChange={e => setForm({ ...form, text: e.target.value })} className={`${inputCls} resize-y`} />
            <div className="flex flex-wrap items-center gap-2 text-[14px]">
              {form.id > 0 && <label className="inline-flex items-center gap-1.5">{form.repeat ? "시작일" : "날짜"}<input type="date" required value={form.start} onChange={e => setForm({ ...form, start: e.target.value })} className={`${inputCls} py-1 text-[14px]`} /></label>}
              <label className="inline-flex items-center gap-1.5" title="적은 일지는 시간순으로 위에서부터 보여요. 비워도 돼요">시간<input type="time" value={form.time ?? ""} onChange={e => setForm({ ...form, time: e.target.value })} className={`${inputCls} py-1 text-[14px]`} />
                {form.time && <button type="button" aria-label="시간 지우기" title="시간 지우기" onClick={() => setForm({ ...form, time: "" })} className={`${mini} text-[#A42A22]`}>×</button>}</label>
              <select aria-label="반복" value={form.repeat.replace(/w$/, "")} onChange={e => setForm({ ...form, repeat: e.target.value as JournalRepeat })} className={`${inputCls} py-1 text-[14px]`}>
                {REPEAT_MAIN.map(k => <option key={k} value={k}>{REPEAT_LABEL[k]}</option>)}
              </select>
              {/^(month|year)/.test(form.repeat) && (() => {
                // 해당날짜(매월 7일)와 해당요일(매월 첫째 월요일). 여러 날을 골랐으면 날마다 그날의 날짜나 요일을 따른다.
                const main = form.repeat.replace(/w$/, "") as "month" | "year", base = form.start || date;
                return (
                  <span role="radiogroup" aria-label="반복 기준" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
                    {([[`${main}w`, "해당요일"], [main, "해당날짜"]] as [JournalRepeat, string][]).map(([k, l]) => (
                      <button key={k} type="button" role="radio" aria-checked={form.repeat === k} onClick={() => setForm({ ...form, repeat: k })}
                        className={`border-l border-[#C9D6DE] px-2 py-1 text-[13px] first:border-l-0 ${form.repeat === k ? "bg-[#0E6B78] font-semibold text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{l}{!form.id && many ? "" : ` (${repeatText(k, base).replace(/^매[월년] /, "")})`}</button>
                    ))}
                  </span>
                );
              })()}
              {form.repeat && <label className="inline-flex items-center gap-1.5">끝나는 날<input type="date" value={form.until} min={form.start || dates[dates.length - 1]} onChange={e => setForm({ ...form, until: e.target.value })} className={`${inputCls} py-1 text-[14px]`} /><span className="text-[13px] text-[#7C93A2]">(비우면 계속)</span></label>}
            </div>
            <div className="flex items-center gap-2">
              <button disabled={busy || !out.item} className="rounded-md bg-[#0E6B78] px-4 py-1.5 text-[15px] font-semibold text-white disabled:opacity-50">{form.id ? "고친 내용 저장" : "일지에 넣기"}</button>
              {form.id > 0 && <button type="button" onClick={() => setForm(blank)} className={btn}>취소</button>}
              <span aria-live="polite" className={`text-[14px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok ?? (form.face.length > 0 ? `${form.face.join(" ")} 이모티콘${form.item ? `과 「${nameOf(form.item)}」 항목이 함께 들어가요` : "으로 넣어요"}` : form.item ? "" : "항목을 골라 주세요")}</span>
            </div>
          </form>}
          {(leader || (filtering && allFaces.length > 0)) && <div className="grid gap-1.5 border-t border-[#E3EAEE] pt-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[14px] font-semibold">이모티콘 <span className="text-[13px] font-normal text-[#7C93A2]">{filtering ? "항목과 함께 고를 수 있어요. 글에 넣은 것도 찾아요" : "항목과 함께 고르거나, 두 번 눌러(끌어서) 글 속에 넣어요"}</span></p>
              {!filtering && <button type="button" aria-expanded={picking} onClick={() => setPicking(p => !p)} className={`${btn} shrink-0`}>{picking ? "닫기" : "더하기·빼기"}</button>}
            </div>
            <div {...faces.box} role="group" aria-label={filtering ? "모아볼 이모티콘" : "이모티콘"}>
              <div {...faces.row(0)} className="flex min-h-8 flex-wrap gap-0.5">
                {(filtering ? allFaces : faces.rows[0]).map(e => {
                  const id = EMOJI + e, sel = filtering ? only.includes(id) : form.face.includes(e);
                  // 고른 항목은 그대로 두고 이모티콘만 켜고 끈다. 두 번 누르면 켰다 꺼지므로 글에만 들어간다.
                  const press = () => (filtering ? setOnly(o => (o.includes(id) ? o.filter(x => x !== id) : [...o, id])) : setForm(f => ({ ...f, face: f.face.includes(e) ? f.face.filter(x => x !== e) : [...f.face, e] })));
                  return <button key={e} {...(filtering ? {} : faces.bind(e))} type="button" role="checkbox" aria-checked={sel} aria-label={`이모티콘 ${e}`} onClick={press} onDoubleClick={() => { if (!filtering) insertFace(e); }}
                    className={`emoji grid h-8 w-8 select-none place-items-center rounded-md text-[19px] leading-none ${filtering ? "" : "touch-none"} ${faces.movingKey === e ? "cursor-grabbing opacity-60 outline-2 outline-dashed outline-[#0E6B78]" : sel ? "bg-[#FFE9B8] outline-2 outline-[#10263A]" : "hover:bg-[#EEF3F6]"}`}>{e}</button>;
                })}
              </div>
            </div>
            {picking && !filtering && <EmojiPicker picked={emojis} onClose={() => setPicking(false)} onToggle={e => { saveEmojis(emojis.includes(e) ? emojis.filter(x => x !== e) : [...emojis, e]); setForm(f => ({ ...f, face: f.face.filter(x => x !== e) })); }} />}
          </div>}
        </section>
      </div>

      <section aria-label="구글 캘린더 연동" className="mt-4 grid gap-2.5 rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA]">
        <h2 className="text-[18px] font-bold tracking-[-0.01em]">구글 캘린더 연동</h2>
        {leader && <GoogleSync stamp={stamp} items={items} />}
        <div className={leader ? "border-t border-[#E3EAEE] pt-2.5" : ""}>
          <p className="text-[14px] font-semibold">{title} 일지 바로 넣기</p>
          <p className="text-[14px] text-[#4C6373]">누르면 내용이 채워진 구글 캘린더 화면이 열려요. 거기서 「저장」만 누르면 돼요.</p>
          {shown.length ? <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {shown.map(({ e, d }) => (
              <li key={e.id}><a href={googleAddUrl(toEvent(e))} target="_blank" rel="noopener noreferrer" title={e.text || look(e).name} className={`${btn} inline-block max-w-72 truncate align-bottom`}>
                + {many && `${Number(d.slice(5, 7))}.${Number(d.slice(8))} `}<b>{look(e).name}</b> {e.text}
              </a></li>
            ))}
          </ul> : <p className="mt-1 text-[14px] text-[#7C93A2]">고른 날에 적어 둔 일지가 없어요.</p>}
        </div>
        <p className="border-t border-[#E3EAEE] pt-2.5 text-[14px] font-semibold">한 달치 한꺼번에 넣기</p>
        <p className="text-[14px] text-[#4C6373]">{Number(month.slice(5))}월 팀장일지와 월별 중점사항을 구글 캘린더가 읽는 파일(.ics)로 내려받아요. 구글 캘린더 설정의 「가져오기」에서 이 파일을 넣으면 달력에 나와요. 반복 일지는 반복 일정으로 들어가요.</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={exportMonth} className={btn}>{Number(month.slice(5))}월 일지 파일(.ics) 내려받기</button>
          <a href="https://calendar.google.com/" target="_blank" rel="noopener noreferrer" className={btn}>구글 캘린더 열기</a>
          {exportMsg && <span role="status" className="text-[14px] text-[#0B6B4F]">{exportMsg}</span>}
        </div>
        <p className="text-[13px] text-[#7C93A2]">이 방법은 파일을 가져가는 방식이라, 고친 내용은 다시 내려받아 넣어야 해요. 자동 연동을 쓰면 하지 않아도 돼요.</p>
      </section>
    </main>
  );
}
