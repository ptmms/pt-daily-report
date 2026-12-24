import { Fragment, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Calendar from "../components/Calendar";
import GoogleSync from "../components/GoogleSync";
import MonthGoals from "../components/MonthGoals";
import { inputCls } from "../components/fields";
import { type DateRange, type Goal, type JournalEntry, type JournalItem, type JournalRepeat, dateKo, datesBetween, journalOn, rangeDates, shiftJournal } from "../domain";
import { api } from "../lib/api";
import { type IcsEvent, buildIcs, download, googleAddUrl, rruleFor } from "../lib/ics";
import { useDragOrder, useListOrder } from "../lib/dragOrder";
import { useSession } from "../lib/session";

const btn = "rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1 text-[13px] hover:border-[#0E6B78]";
const mini = "rounded border border-[#C9D6DE] bg-white px-1.5 text-[12px] leading-5 hover:border-[#0E6B78]";
export const REPEAT_LABEL: Record<JournalRepeat, string> = { "": "반복 안 함", week: "매주", month: "매월", year: "매년" };
const GONE = "#7C93A2";
/** 항목 색을 옅게 깐 표시. 글자는 늘 짙은 색이라 어떤 색을 골라도 읽힌다. */
const tint = (color: string, strong = false) => ({ background: `color-mix(in srgb, ${color} ${strong ? 26 : 13}%, white)`, borderColor: color });
const CHANGED_NOTE = "새로 전달된 팀장일지를 다시 불러와 적용했어요";
/** 「새로 적기」에서 추가로 넣는 행. 한 번에 최대 10행까지 쓴다. */
type Extra = { k: number; item: string; text: string };

/** 팀장일지. 팀장이 날짜를 고르고 항목을 골라 내용을 적는다. 보기 권한을 받은 사람은 읽기만 한다. */
export default function Journal() {
  const { leader, can, today, config, setConfig } = useSession();
  const allowed = can("journal");
  const items = config.journalItems;
  const [month, setMonth] = useState(today.slice(0, 7));
  const [ranges, setRanges] = useState<DateRange[]>([{ start: today, end: today }]);
  const [span, setSpan] = useState<DateRange | null>(null);
  const onRange = useCallback((start: string, end: string) => setSpan({ start, end }), []);
  const dates = useMemo(() => rangeDates(ranges), [ranges]);
  const date = dates[0];
  const blank = { id: 0, item: "", text: "", repeat: "" as JournalRepeat, until: "", start: "" };
  const [form, setForm] = useState(blank);
  const [extra, setExtra] = useState<Extra[]>([]);
  const seq = useRef(0);
  const [grouped, setGrouped] = useState(false);
  const [entries, setEntries] = useState<JournalEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [notice, setNotice] = useState("");
  const [goalsKey, setGoalsKey] = useState(0);
  const [exportMsg, setExportMsg] = useState("");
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
    const order = new Map(items.map((x, i) => [x.id, i]));
    // 끌어서 정한 순서(sort)가 있는 일지는 앞에, 나머지는 항목 순서와 입력 순서대로.
    const sorted = [...(entries ?? [])].sort((a, b) => (a.sort ?? 1e9) - (b.sort ?? 1e9) || (order.get(a.item) ?? 999) - (order.get(b.item) ?? 999) || a.id - b.id);
    return new Map(span ? datesBetween(span.start, span.end).map(d => [d, sorted.filter(e => journalOn(e, d))]) : []);
  }, [entries, items, span]);

  // 「새로 적기」 항목을 끌어서 옮기면 설정의 항목 순서도 같이 바뀐다.
  const chips = useDragOrder(items.map(x => x.id), ids => {
    const before = config;
    setConfig({ ...config, journalItems: ids.map(id => items.find(x => x.id === id)!) });
    setMsg({});
    api<{ config: typeof config }>("/api/admin/journal-order", { method: "PUT", json: { ids } }).then(r => setConfig(r.config))
      .catch(e => { setConfig(before); setMsg({ error: (e as Error).message }); });
  });

  const look = (e: JournalEntry): JournalItem => items.find(x => x.id === e.item) ?? { id: e.item, name: e.item_name, color: GONE, repeat: "" };
  const on = (d: string) => byDay.get(d) ?? [];
  // 여러 날을 골랐으면 날짜 순서로 보이고, 반복 일지는 처음 나오는 날에 한 번만 보인다.
  const many = dates.length > 1, title = many ? `${dates.length}일 고름` : dateKo(date);
  const had = new Set<number>();
  const list = dates.flatMap(d => on(d).filter(e => !had.has(e.id) && had.add(e.id)).map(e => ({ e, d })));
  const byId = new Map(list.map(x => [x.e.id, x]));
  const rank = new Map(items.map((x, i) => [x.id, i]));
  // 끌어서 바꾼 순서는 화면에 보이는 일지끼리 저장한다. 항목별 모아보기에서는 끌지 않는다.
  const reorder = (ids: number[]) => {
    setMsg({});
    setEntries(prev => prev?.map(x => { const i = ids.indexOf(x.id); return i >= 0 ? { ...x, sort: i + 1 } : x }) ?? null);
    api("/api/journal/sort", { method: "POST", json: { ids } }).then(() => load()).then(e => { setEntries(e); syncStamp(); })
      .catch(e => setMsg({ error: (e as Error).message }));
  };
  const drag = useListOrder(list.map(x => x.e.id), reorder);
  const shown = grouped
    ? [...list].sort((a, b) => (rank.get(a.e.item) ?? 999) - (rank.get(b.e.item) ?? 999) || a.d.localeCompare(b.d))
    : drag.order.flatMap(id => byId.get(id) ?? []);

  const was = entries?.find(e => e.id === form.id);
  const changed = !!was && (form.text !== was.text || form.item !== was.item || form.repeat !== was.repeat || form.start !== was.work_date || form.until !== (was.repeat_until ?? ""));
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
    const it = items.find(x => x.id === form.item), old = entries?.find(e => e.id === form.id);
    if (form.id) {
      const json = { date: form.start, item: form.item, itemName: it?.name ?? old?.item_name ?? "", text: form.text, repeat: form.repeat, until: form.until || null };
      return run(() => api(`/api/journal/${form.id}`, { method: "PUT", json }), "고친 내용을 저장했어요");
    }
    if (extra.some(r => !r.item && r.text.trim())) { setMsg({ error: "추가한 행은 항목을 골라 주세요" }); return; }
    // 고른 날마다, 행마다 한 건씩 넣는다.
    const rows = [{ item: form.item, text: form.text }, ...extra.filter(r => r.item).map(r => ({ item: r.item, text: r.text }))];
    return run(async () => {
      for (const r of rows) {
        const name = items.find(x => x.id === r.item)?.name ?? "";
        await api("/api/journal", { method: "POST", json: { dates, item: r.item, itemName: name, text: r.text, repeat: form.repeat, until: form.until || null } });
      }
      setExtra([]);
    }, dates.length > 1 ? `${dates.length}일에 넣었어요` : rows.length > 1 ? `${rows.length}건을 넣었어요` : "일지에 넣었어요");
  };
  const edit = (e: JournalEntry) => { setForm({ id: e.id, item: e.item, text: e.text, repeat: e.repeat, until: e.repeat_until ?? "", start: e.work_date }); setMsg({}); };
  const remove = (e: JournalEntry) => {
    if (confirm(e.repeat ? `「${look(e).name}」 일지는 ${REPEAT_LABEL[e.repeat]} 반복이에요. 반복되는 날 모두에서 지울까요?` : `「${look(e).name}」 일지를 지울까요?`))
      run(() => api(`/api/journal/${e.id}`, { method: "DELETE" }), "일지를 지웠어요");
  };
  function move(id: number, from: string, to: string, copy: boolean) {
    const e = entries?.find(x => x.id === id);
    if (!e || busy) return;
    const base = { item: e.item, itemName: look(e).name, text: e.text }, day = dateKo(to);
    // 반복 일지를 복사하면 놓은 날에 한 번짜리로 넣는다.
    if (copy) { run(() => api("/api/journal", { method: "POST", json: { ...base, date: to, repeat: "", until: null } }), `${day}에 복사했어요`, true); return; }
    if (form.id === id && changed && !confirm("고치던 내용은 저장되지 않아요. 옮길까요?")) return;
    if (e.repeat && !confirm(`「${look(e).name}」 일지는 ${REPEAT_LABEL[e.repeat]} 반복이에요. 반복되는 날이 모두 함께 옮겨져요. 옮길까요?`)) return;
    run(() => api(`/api/journal/${id}`, { method: "PUT", json: { ...base, ...shiftJournal(e, from, to), repeat: e.repeat } }), `${day}로 옮겼어요`, form.id !== id);
  }
  /** 날짜별 실행 체크. 반복 일지는 그날만 바뀐다. */
  async function toggleDone(e: JournalEntry, d: string) {
    const done = !(e.checked ?? []).includes(d);
    setEntries(prev => prev?.map(x => x.id === e.id ? { ...x, checked: done ? [...(x.checked ?? []), d] : (x.checked ?? []).filter(y => y !== d) } : x) ?? null);
    try { await api(`/api/journal/${e.id}/done`, { method: "PUT", json: { day: d, done } }); await syncStamp(); }
    catch (err) { setMsg({ error: (err as Error).message }); setEntries(await load()); }
  }

  const addRows = (n: number) => setExtra(x => [...x, ...Array.from({ length: Math.max(0, Math.min(n, 9 - x.length)) }, () => ({ k: ++seq.current, item: "", text: "" }))]);
  // 「아래로 끌면 행 추가」: 28px 내려갈 때마다 한 행씩 늘린다.
  const grew = useRef(false);
  function growDown(e: ReactPointerEvent) {
    if (e.button !== 0) return;
    grew.current = false;
    let y0 = e.clientY;
    const move = (ev: PointerEvent) => {
      const steps = Math.floor((ev.clientY - y0) / 28);
      if (steps > 0) { grew.current = true; y0 += steps * 28; addRows(steps); }
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }

  const toEvent = (e: JournalEntry): IcsEvent => {
    const name = look(e).name, first = e.text.split("\n")[0].slice(0, 100);
    return { uid: `journal-${e.id}`, date: e.work_date, summary: `${name}${first ? ` · ${first}` : ""}`, description: e.text || undefined, rrule: rruleFor(e.repeat, e.work_date, e.repeat_until) };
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

  if (!allowed) return null;

  return (
    <main className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6">
      <h1 className="text-[26px] font-bold tracking-[-0.02em]">팀장일지</h1>
      <p className="mt-1 text-[15px] text-[#5B7180]">{leader ? "날짜를 누르거나 끌고(떨어진 날은 Ctrl) 항목을 골라 적어요. 팀장과 보기 권한을 준 사람만 볼 수 있어요. 항목과 색은 설정에서 바꿔요." : "날짜를 누르면 그날 일지가 보여요. 읽기만 할 수 있어요."}</p>
      {notice && <p role="status" className="mt-2 rounded-md bg-[#E3F0F2] px-3 py-1.5 text-[14px] text-[#0B4F59]">{notice}</p>}

      <div className="mt-4">
        <MonthGoals month={month} canEdit={leader} reloadKey={goalsKey} onSaved={syncStamp} />
      </div>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_36rem]">
        <Calendar month={month} onMonth={setMonth} today={today} ranges={ranges} onSelect={pick} onRange={onRange} onMove={leader ? move : undefined}>
          {d => {
            const l = on(d);
            return (
              <ul className="grid gap-0.5">
                {l.slice(0, 6).map(e => {
                  const it = look(e);
                  return (
                    <li key={e.id} data-entry={e.id} title={`${it.name}${e.text ? ` · ${e.text}` : ""}`} className={`truncate rounded-r border-l-[3px] px-1.5 py-px text-[13px] leading-[1.45] ${(e.checked ?? []).includes(d) ? "line-through opacity-60" : ""}`} style={tint(it.color)}>
                      <b className="font-semibold">{it.name}</b>{e.repeat && <span aria-label="반복"> ↻</span>}{e.text && <span className="text-[#3B5566]"> {e.text}</span>}
                    </li>
                  );
                })}
                {l.length > 6 && <li className="px-1 text-[12px] text-[#5B7180]">외 {l.length - 6}개</li>}
              </ul>
            );
          }}
        </Calendar>

        <section aria-label={`${title} 일지`} className="grid gap-2.5 rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA] xl:sticky xl:top-20">
          <div>
            <h2 className="text-[18px] font-bold tracking-[-0.01em]">{title}</h2>
            {many && <p className="mt-1 max-h-24 overflow-y-auto text-[14px] text-[#4C6373]">{ranges.map(r => (r.start === r.end ? dateKo(r.start) : `${dateKo(r.start)} ~ ${dateKo(r.end)}`)).join(", ")}</p>}
          </div>
          {entries === null ? <p className="text-[15px] text-[#5B7180]">{msg.error ? "일지를 불러오지 못했어요." : "불러오는 중…"}</p>
            : !list.length ? <p className="text-[15px] text-[#7C93A2]">적어 둔 일지가 없어요.</p> : (
              <ul ref={drag.box.ref} className={`grid gap-1 ${many ? "max-h-48 overflow-y-auto" : ""}`}>
                {shown.map(({ e, d }, i) => {
                  const it = look(e), doneDay = (e.checked ?? []).includes(d);
                  const headerHere = grouped && (i === 0 || shown[i - 1].e.item !== e.item);
                  return (
                    <Fragment key={e.id}>
                      {headerHere && <li className="px-1 pt-1.5 text-[13px] font-bold text-[#4C6373]">{it.name}</li>}
                      <li {...drag.row(e.id)} className={`flex items-start gap-2 rounded-r-md border-l-4 px-2.5 py-1 text-[14px] leading-[1.45] ${form.id === e.id ? "outline-2 outline-[#0E6B78]" : ""} ${drag.movingKey === e.id ? "opacity-60 outline-2 outline-dashed outline-[#0E6B78]" : ""}`} style={tint(it.color)}>
                        {leader && !grouped && <span {...drag.handle(e.id)} role="button" tabIndex={-1} aria-label={`${it.name} 순서 바꾸기`} title="끌어서 위아래로 순서 바꾸기" className="mt-0.5 cursor-grab touch-none select-none text-[14px] leading-none text-[#9AACB8]">⋮⋮</span>}
                        <input type="checkbox" checked={doneDay} disabled={!leader || busy} onChange={() => toggleDone(e, d)} aria-label={`${it.name} 실행`} title="실행했으면 체크" className="mt-1 h-4 w-4 shrink-0 accent-[#0E6B78] disabled:opacity-60" />
                        <p {...(leader && !grouped ? drag.handle(e.id) : {})} title={leader && !grouped ? "끌어서 위아래로 순서 바꾸기" : undefined}
                          className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${leader && !grouped ? "cursor-grab select-none" : ""} ${doneDay ? "text-[#9AACB8] line-through" : ""}`}>
                          <b className="mr-1.5">{it.name}</b>
                          {many && <span className="mr-1.5 text-[13px] text-[#4C6373]">{Number(d.slice(5, 7))}월 {Number(d.slice(8))}일</span>}
                          {e.repeat && <span className="mr-1.5 text-[13px] text-[#4C6373]">↻ {REPEAT_LABEL[e.repeat]}{e.repeat_until && ` (${e.repeat_until}까지)`}</span>}
                          {e.text}
                        </p>
                        {leader && <span className="flex shrink-0 gap-1">
                          <button type="button" disabled={busy} className={mini} onClick={() => edit(e)}>고치기</button>
                          <button type="button" disabled={busy} className={`${mini} text-[#A42A22]`} onClick={() => remove(e)}>지우기</button>
                        </span>}
                      </li>
                    </Fragment>
                  );
                })}
              </ul>
            )}

          {leader && <form onSubmit={e => { e.preventDefault(); save(); }} className="grid gap-2 border-t border-[#E3EAEE] pt-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[15px] font-semibold">{form.id ? "일지 고치기" : many ? `새로 적기 (고른 ${dates.length}일에 모두)` : "새로 적기"} <span className="text-[13px] font-normal text-[#7C93A2]">항목을 끌면 순서가 바뀌어요</span></p>
              <button type="button" aria-pressed={grouped} onClick={() => setGrouped(g => !g)} className={`${btn} ${grouped ? "border-[#0E6B78] bg-[#E3F0F2] font-semibold" : ""}`}>{grouped ? "날짜순으로 보기" : "항목별로 모아보기"}</button>
            </div>
            <div {...chips.box} role="radiogroup" aria-label="항목" className="flex flex-wrap gap-1">
              {chips.order.flatMap(id => items.find(x => x.id === id) ?? []).map(it => {
                const sel = form.item === it.id;
                return (
                  <button key={it.id} {...chips.bind(it.id)} type="button" role="radio" aria-checked={sel} onClick={() => setForm(f => ({ ...f, item: it.id, repeat: it.repeat, until: it.repeat ? f.until : "" }))}
                    style={tint(it.color, sel)} className={`touch-none select-none rounded-md border-l-[3px] px-1.5 py-0.5 text-[13px] ${chips.movingKey === it.id ? "cursor-grabbing opacity-60 outline-2 outline-dashed outline-[#0E6B78]" : sel ? "font-bold outline-2 outline-[#10263A]" : "hover:outline-1 hover:outline-[#9AACB8]"}`}>{it.name}</button>
                );
              })}
              {!items.length && <p className="text-sm text-[#7C93A2]">설정에서 항목을 먼저 만들어 주세요.</p>}
            </div>
            <textarea aria-label="내용" placeholder="내용을 적어 주세요" rows={2} value={form.text} onChange={e => setForm({ ...form, text: e.target.value })} className={`${inputCls} resize-y`} />

            {!form.id && extra.map(r => (
              <div key={r.k} className="flex flex-wrap items-center gap-1.5">
                <select aria-label="추가 행 항목" value={r.item} onChange={e => setExtra(x => x.map(y => (y.k === r.k ? { ...y, item: e.target.value } : y)))} className={`${inputCls} w-auto py-1 text-[14px]`}>
                  <option value="">항목 고르기</option>
                  {items.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
                <input aria-label="추가 행 내용" placeholder="내용을 적어 주세요" value={r.text} onChange={e => setExtra(x => x.map(y => (y.k === r.k ? { ...y, text: e.target.value } : y)))}
                  className={`${inputCls} min-w-0 flex-1 py-1 text-[14px]`} />
                <button type="button" aria-label="이 행 지우기" onClick={() => setExtra(x => x.filter(y => y.k !== r.k))} className={`${mini} text-[#A42A22]`}>×</button>
              </div>
            ))}
            {!form.id && extra.length < 9 && <div role="button" tabIndex={0} aria-label="행 추가. 아래로 끌면 행이 늘고, 누르면 한 행 추가"
              onPointerDown={growDown} onClick={() => { if (!grew.current) addRows(1); }}
              onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); addRows(1); } }}
              className="touch-none select-none cursor-ns-resize rounded-md border border-dashed border-[#9AACB8] py-1 text-center text-[13px] text-[#5B7180] hover:border-[#0E6B78]">
              ↓ 아래로 끌면 행이 늘어요 (누르면 한 행 추가)
            </div>}

            <div className="flex flex-wrap items-center gap-2 text-[14px]">
              {form.id > 0 && <label className="inline-flex items-center gap-1.5">{form.repeat ? "시작일" : "날짜"}<input type="date" required value={form.start} onChange={e => setForm({ ...form, start: e.target.value })} className={`${inputCls} py-1 text-[14px]`} /></label>}
              <select aria-label="반복" value={form.repeat} onChange={e => setForm({ ...form, repeat: e.target.value as JournalRepeat })} className={`${inputCls} py-1 text-[14px]`}>
                {Object.entries(REPEAT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              {form.repeat && <label className="inline-flex items-center gap-1.5">끝나는 날<input type="date" value={form.until} min={form.start || dates[dates.length - 1]} onChange={e => setForm({ ...form, until: e.target.value })} className={`${inputCls} py-1 text-[14px]`} /><span className="text-[13px] text-[#7C93A2]">(비우면 계속)</span></label>}
            </div>
            <div className="flex items-center gap-2">
              <button disabled={busy || !form.item} className="rounded-md bg-[#0E6B78] px-4 py-1.5 text-[15px] font-semibold text-white disabled:opacity-50">{form.id ? "고친 내용 저장" : "일지에 넣기"}</button>
              {form.id > 0 && <button type="button" onClick={() => setForm(blank)} className={btn}>취소</button>}
              <span aria-live="polite" className={`text-[14px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok ?? (form.item ? "" : "항목을 골라 주세요")}</span>
            </div>
          </form>}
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
