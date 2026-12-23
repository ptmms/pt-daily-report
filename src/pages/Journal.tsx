import { useCallback, useEffect, useMemo, useState } from "react";
import Calendar from "../components/Calendar";
import { inputCls } from "../components/fields";
import { type DateRange, type JournalEntry, type JournalItem, type JournalRepeat, dateKo, datesBetween, journalOn, rangeDates, shiftJournal } from "../domain";
import { api } from "../lib/api";
import { useDragOrder } from "../lib/dragOrder";
import { useSession } from "../lib/session";

const btn = "rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1 text-[13px] hover:border-[#0E6B78]";
const mini = "rounded border border-[#C9D6DE] bg-white px-1.5 text-[12px] leading-5 hover:border-[#0E6B78]";
export const REPEAT_LABEL: Record<JournalRepeat, string> = { "": "반복 안 함", week: "매주", month: "매월", year: "매년" };
const GONE = "#7C93A2";
/** 항목 색을 옅게 깐 표시. 글자는 늘 짙은 색이라 어떤 색을 골라도 읽힌다. */
const tint = (color: string, strong = false) => ({ background: `color-mix(in srgb, ${color} ${strong ? 26 : 13}%, white)`, borderColor: color });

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
  const [entries, setEntries] = useState<JournalEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});

  const load = useCallback(async () => {
    const r = await api<{ entries: JournalEntry[] }>(`/api/journal?from=${span!.start}&to=${span!.end}`);
    return r.entries;
  }, [span]);
  useEffect(() => {
    if (!allowed || !span) return;
    let live = true;
    load().then(e => live && setEntries(e)).catch(e => live && setMsg({ error: (e as Error).message }));
    return () => { live = false; };
  }, [load, allowed, span]);

  const byDay = useMemo(() => {
    const order = new Map(items.map((x, i) => [x.id, i]));
    const sorted = [...(entries ?? [])].sort((a, b) => (order.get(a.item) ?? 999) - (order.get(b.item) ?? 999) || a.id - b.id);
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

  if (!allowed) return null;
  const look = (e: JournalEntry): JournalItem => items.find(x => x.id === e.item) ?? { id: e.item, name: e.item_name, color: GONE, repeat: "" };
  const on = (d: string) => byDay.get(d) ?? [];

  const was = entries?.find(e => e.id === form.id);
  const changed = !!was && (form.text !== was.text || form.item !== was.item || form.repeat !== was.repeat || form.start !== was.work_date || form.until !== (was.repeat_until ?? ""));
  function pick(next: DateRange[]) {
    // 적어도 하루는 골라 둔다.
    if (!next.length || JSON.stringify(next) === JSON.stringify(ranges)) return;
    // 새로 적던 내용은 날짜만 바꿔 그대로 두고, 고치던 일지는 놓는다.
    if (form.id) { if (changed && !confirm("고치던 내용을 저장하지 않고 다른 날짜로 갈까요?")) return; setForm(blank); }
    setRanges(next); setMsg({});
  }
  /** keep: 적던 내용을 그대로 둔다 */
  async function run(fn: () => Promise<unknown>, ok: string, keep = false) {
    setBusy(true); setMsg({});
    try { await fn(); setMsg({ ok }); if (!keep) setForm(blank); setEntries(await load()); }
    catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(false); }
  }
  const save = () => {
    const it = items.find(x => x.id === form.item), old = entries?.find(e => e.id === form.id);
    const json = { ...(form.id ? { date: form.start } : { dates }), item: form.item, itemName: it?.name ?? old?.item_name ?? "", text: form.text, repeat: form.repeat, until: form.until || null };
    return run(() => api(form.id ? `/api/journal/${form.id}` : "/api/journal", { method: form.id ? "PUT" : "POST", json }), form.id ? "고친 내용을 저장했어요" : dates.length > 1 ? `${dates.length}일에 넣었어요` : "일지에 넣었어요");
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
  // 여러 날을 골랐으면 날짜 순서로 보이고, 반복 일지는 처음 나오는 날에 한 번만 보인다.
  const many = dates.length > 1, title = many ? `${dates.length}일 고름` : dateKo(date);
  const had = new Set<number>();
  const list = dates.flatMap(d => on(d).filter(e => !had.has(e.id) && had.add(e.id)).map(e => ({ e, d })));

  return (
    <main className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6">
      <h1 className="text-[26px] font-bold tracking-[-0.02em]">팀장일지</h1>
      <p className="mt-1 text-[15px] text-[#5B7180]">{leader ? "날짜를 누르거나 끌고(떨어진 날은 Ctrl) 항목을 골라 적어요. 팀장과 보기 권한을 준 사람만 볼 수 있어요. 항목과 색은 설정에서 바꿔요." : "날짜를 누르면 그날 일지가 보여요. 읽기만 할 수 있어요."}</p>
      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Calendar month={month} onMonth={setMonth} today={today} ranges={ranges} onSelect={pick} onRange={onRange} onMove={leader ? move : undefined}>
          {d => {
            const l = on(d);
            return (
              <ul className="grid gap-0.5">
                {l.slice(0, 6).map(e => {
                  const it = look(e);
                  return (
                    <li key={e.id} data-entry={e.id} title={`${it.name}${e.text ? ` · ${e.text}` : ""}`} className="truncate rounded-r border-l-[3px] px-1.5 py-px text-[13px] leading-[1.45]" style={tint(it.color)}>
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
              <ul className={`grid gap-1 ${many ? "max-h-48 overflow-y-auto" : ""}`}>
                {list.map(({ e, d }) => {
                  const it = look(e);
                  return (
                    <li key={e.id} className={`rounded-r-md border-l-4 px-2.5 py-1 ${form.id === e.id ? "outline-2 outline-[#0E6B78]" : ""}`} style={tint(it.color)}>
                      <div className="flex items-start gap-2 text-[14px] leading-[1.45]">
                        <p className="min-w-0 flex-1 whitespace-pre-wrap break-words">
                          <b className="mr-1.5">{it.name}</b>
                          {many && <span className="mr-1.5 text-[13px] text-[#4C6373]">{Number(d.slice(5, 7))}월 {Number(d.slice(8))}일</span>}
                          {e.repeat && <span className="mr-1.5 text-[13px] text-[#4C6373]">↻ {REPEAT_LABEL[e.repeat]}{e.repeat_until && ` (${e.repeat_until}까지)`}</span>}
                          {e.text}
                        </p>
                        {leader && <span className="flex shrink-0 gap-1">
                          <button type="button" disabled={busy} className={mini} onClick={() => edit(e)}>고치기</button>
                          <button type="button" disabled={busy} className={`${mini} text-[#A42A22]`} onClick={() => remove(e)}>지우기</button>
                        </span>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

          {leader && <form onSubmit={e => { e.preventDefault(); save(); }} className="grid gap-2 border-t border-[#E3EAEE] pt-2.5">
            <p className="text-[15px] font-semibold">{form.id ? "일지 고치기" : many ? `새로 적기 (고른 ${dates.length}일에 모두)` : "새로 적기"} <span className="text-[13px] font-normal text-[#7C93A2]">항목을 끌면 순서가 바뀌어요</span></p>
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
    </main>
  );
}
