import { useCallback, useEffect, useRef, useState } from "react";
import { WEEKDAYS, addDays, dateKo } from "../domain";
import { NTH, type Todo, type TodoRepeat, SPAN_MAX, repeatText, ruleOf, spanRule } from "../todo";
import { api } from "../lib/api";
import { useDraft } from "../lib/draft";
import { useSession } from "../lib/session";
import { inputCls } from "./fields";

/** 넣는 칸. on 은 반복할 날: now 는 보고 있는 날(현재일), pick 은 특정요일 */
type Draft = { text: string; repeat: "" | "day" | "span" | "week" | "month"; /** 기간의 처음과 끝. 비면 보고 있는 날 */ from?: string; to?: string; on: "now" | "pick"; days: number[]; nth: number; dow: number };
const BLANK: Draft = { text: "", repeat: "", on: "now", days: [], nth: 1, dow: 1 };
const pill = (on: boolean) => `rounded-md border px-2.5 py-1 text-[14px] font-semibold ${on ? "border-[#0E6B78] bg-[#0E6B78] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]"}`;
const mini = "whitespace-nowrap rounded border border-[#C9D6DE] bg-white px-1.5 py-0.5 text-[13px] text-[#3B5566] hover:border-[#0E6B78] disabled:opacity-50";

/** 오늘할일. 서버도 본인에게만 보내므로 팀장도 볼 수 없다. */
export default function TodoPanel() {
  const { today } = useSession();
  const [date, setDate] = useState(today);
  const [data, setData] = useState<{ date: string; todos: Todo[]; late: Todo[] } | null>(null);
  const [f, setF] = useDraft<Draft>("todo", BLANK);
  const [edit, setEdit] = useState<{ id: number; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const now = useRef(date);
  now.current = date;
  // 자정을 넘기면 오늘을 보던 화면은 새 오늘로 넘어간다.
  const was = useRef(today);
  useEffect(() => { const old = was.current; was.current = today; if (old !== today) setDate(d => (d === old ? today : d)); }, [today]);
  const load = useCallback(async () => { const r = await api<{ todos: Todo[]; late: Todo[] }>(`/api/todos?date=${date}`); if (now.current === date) setData({ ...r, date }); }, [date]);
  useEffect(() => { setEdit(null); load().catch(e => setMsg({ error: (e as Error).message })); }, [load]);

  async function run(fn: () => Promise<unknown>, ok = "", done?: () => void) {
    if (busy) return;
    setBusy(true); setMsg({});
    try { await fn(); done?.(); setMsg({ ok }); await load(); } catch (e) { setMsg({ error: (e as Error).message }); load().catch(() => { /* 위의 알림으로 충분하다 */ }); } finally { setBusy(false); }
  }
  const span = f.repeat === "span", from = f.from || date, to = f.to || from, spanOk = from >= "2000-01-01" && to >= from && to <= addDays(from, SPAN_MAX);
  const pick = f.on === "pick", repeat: TodoRepeat = f.repeat === "month" && pick ? "monthw" : f.repeat;
  const rules = !repeat ? [] : repeat === "day" ? [0] : span ? (spanOk ? [spanRule(to)] : []) : !pick ? [ruleOf(repeat, date)] : repeat === "week" ? f.days : [f.nth * 10 + f.dow];
  const ready = !!f.text.trim() && (!repeat || rules.length > 0);
  const add = () => { if (ready) run(() => api("/api/todos", { method: "POST", json: { text: f.text, day: span ? from : date, repeat, rules } }), repeat === "day" ? `${dateKo(date)}부터 매일 나와요` : span ? `${dateKo(from)}부터 ${dateKo(to)}까지 날마다 나와요` : repeat ? `${rules.map(r => repeatText({ repeat, rule: r })).join(", ")}마다 나와요` : "", () => setF({ ...f, text: "", from: "", to: "" })); };
  const move = (t: Todo, from: string, to: string) => run(() => api(`/api/todos/${t.id}/move`, { method: "POST", json: { from, to } }), `「${t.text.slice(0, 20)}」을 ${dateKo(to)}로 연장했어요`);
  const check = (t: Todo, day: string, done: boolean) => {
    // 누르자마자 바뀐 것처럼 보이고, 저장하지 못하면 다시 읽어 되돌린다.
    setData(d => d && { ...d, todos: d.todos.map(x => (x.id === t.id ? { ...x, state: done ? "done" : null } : x)) });
    run(() => api(`/api/todos/${t.id}/state`, { method: "PUT", json: { day, done } }));
  };
  const saveEdit = () => { if (edit?.text.trim()) run(() => api(`/api/todos/${edit.id}`, { method: "PUT", json: { text: edit.text } }), "", () => setEdit(null)); };
  const del = (t: Todo) => { if (confirm(t.repeat ? `「${t.text}」을 지울까요? ${t.repeat === "span" ? `기간(${repeatText(t)})의 모든 날에서` : `${repeatText(t)} 반복도 모두`} 없어져요.` : `「${t.text}」을 지울까요?`)) run(() => api(`/api/todos/${t.id}`, { method: "DELETE" })); };
  const list = data?.date === date ? data.todos : null, late = data?.date === date ? data.late : [], left = list?.filter(t => t.state !== "done").length ?? 0;
  const next = addDays(date, 1), isToday = date === today, nextName = isToday ? "내일로" : "다음 날로";

  const row = (t: Todo, day: string, isLate = false) => {
    const done = t.state === "done", on = edit?.id === t.id;
    return (
      <li key={t.id} className="border-t border-[#EEF2F4] py-2 first:border-t-0">
        <div className="flex items-start gap-2.5">
          <input type="checkbox" checked={done} disabled={busy} aria-label={`${t.text} 했음`} onChange={e => check(t, day, e.target.checked)} className="mt-[3px] h-[18px] w-[18px] shrink-0 cursor-pointer accent-[#0E6B78]" />
          {on ? <input autoFocus aria-label="할 일 고치기" value={edit.text} maxLength={300} onChange={e => setEdit({ id: t.id, text: e.target.value })} onKeyDown={e => { if (e.key === "Escape") setEdit(null); if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); saveEdit(); } }} className={`${inputCls} flex-1 py-1`} />
            : <span className={`min-w-0 flex-1 text-[15px] leading-6 [overflow-wrap:anywhere] ${done ? "text-[#8FA2AE] line-through" : ""}`}>{t.text}</span>}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-7">
          {t.repeat && <span className="rounded bg-[#EAF0F8] px-1.5 py-0.5 text-[12px] font-semibold text-[#1D4E89]">{t.repeat === "span" ? "기간" : "↻"} {repeatText(t)}</span>}
          {isLate && <span className="text-[13px] text-[#A86A00]">{dateKo(t.day)}</span>}
          <span className="ml-auto flex flex-wrap gap-1">
            {on ? <><button type="button" onClick={() => setEdit(null)} className={mini}>취소</button><button type="button" disabled={busy} onClick={saveEdit} className={mini}>저장</button></> : <>
              {isLate && <button type="button" disabled={busy} onClick={() => move(t, day, today)} className={mini}>오늘로 옮기기</button>}
              {!done && t.repeat !== "day" && !(t.repeat === "span" && spanRule(day) < t.rule) && <button type="button" disabled={busy} title={t.repeat === "span" ? "기간의 마지막 날에 못 한 일을 다음 날로 넘겨요" : t.repeat ? "이날 것만 넘기고 반복은 그대로 둬요" : undefined} onClick={() => move(t, day, next)} className={`${mini} !border-[#D9B36A] !bg-[#FFF7E3] font-semibold !text-[#7A5200]`}>{nextName} 연장하기</button>}
              <button type="button" onClick={() => setEdit({ id: t.id, text: t.text })} className={mini}>수정</button>
              <button type="button" disabled={busy} onClick={() => del(t)} className={`${mini} !text-[#A42A22]`}>삭제</button></>}
          </span>
        </div>
      </li>
    );
  };

  return (
    <section aria-label="오늘할일" className="rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA]">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[18px] font-bold">오늘할일</h2>
        {list && list.length > 0 && <span className="text-[14px] text-[#5B7180]">남은 일 <b className="tabular-nums text-[#10263A]">{left}</b> / {list.length}</span>}
      </div>
      <p className="mt-1.5 rounded-md bg-[#FFF7E3] px-3 py-1.5 text-[14px] font-medium text-[#6B4A00] [word-break:keep-all]">🔒 팀장도 볼 수 없고, 본인만 볼 수 있습니다.</p>
      <div className="mt-3 flex items-center gap-1.5">
        <button type="button" aria-label="하루 앞" onClick={() => setDate(addDays(date, -1))} className={pill(false)}>‹</button>
        <input type="date" aria-label="날짜" value={date} onChange={e => /^20\d\d-/.test(e.target.value) && setDate(e.target.value)} className={`${inputCls} flex-1 py-1`} />
        <button type="button" aria-label="하루 뒤" onClick={() => setDate(next)} className={pill(false)}>›</button>
        <button type="button" onClick={() => setDate(today)} aria-pressed={isToday} className={pill(isToday)}>오늘</button>
      </div>

      <form onSubmit={e => { e.preventDefault(); add(); }} className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2 rounded-md border border-[#DCE5EA] bg-[#F8FAFB] p-2.5">
        <div className="flex gap-1.5">
          <input aria-label="할 일" value={f.text} maxLength={300} placeholder={`${isToday ? "오늘" : dateKo(date)} 할 일`} onChange={e => setF({ ...f, text: e.target.value })} className={`${inputCls} flex-1`} />
          <button disabled={busy || !ready} className="shrink-0 rounded-md bg-[#0E6B78] px-3.5 text-[15px] font-semibold text-white disabled:opacity-40">추가</button>
        </div>
        <div role="radiogroup" aria-label="반복" className="flex flex-wrap gap-1.5">
          {([["", "반복 안 함"], ["day", "매일반복"], ["week", "주간반복"], ["month", "월간반복"], ["span", "기간선택"]] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={f.repeat === k} onClick={() => setF({ ...f, repeat: k })} className={pill(f.repeat === k)}>{l}</button>)}
        </div>
        {span && <div role="group" aria-label="기간" className="grid gap-1.5 border-t border-[#E6ECF0] pt-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[15px]">
            <input type="date" aria-label="시작일" value={from} max="2099-12-31" onChange={e => { const v = e.target.value; setF({ ...f, from: v, to: v && to < v ? v : f.to || to }); }} className={`${inputCls} min-w-[130px] flex-1 py-1`} />
            <span aria-hidden="true">~</span>
            <input type="date" aria-label="종료일" value={to} min={from} max={addDays(from, SPAN_MAX)} onChange={e => setF({ ...f, from, to: e.target.value })} className={`${inputCls} min-w-[130px] flex-1 py-1`} />
          </div>
          <p className={`text-[13px] ${spanOk ? "text-[#5B7180]" : "text-[#A42A22]"}`}>{spanOk ? "이 기간 동안 날마다 나와요." : "종료일은 시작일부터 1년 안으로 골라 주세요."}</p>
        </div>}
        {f.repeat && f.repeat !== "day" && !span && <>
          <div role="radiogroup" aria-label="반복할 날" className="flex flex-wrap items-center gap-1.5 border-t border-[#E6ECF0] pt-2">
            <button type="button" role="radio" aria-checked={!pick} onClick={() => setF({ ...f, on: "now" })} className={pill(!pick)}>현재일 ({repeatText({ repeat: f.repeat, rule: ruleOf(f.repeat, date) })})</button>
            <button type="button" role="radio" aria-checked={pick} onClick={() => setF({ ...f, on: "pick" })} className={pill(pick)}>특정요일</button>
          </div>
          {pick && f.repeat === "week" && <div role="group" aria-label="요일" className="flex gap-1">
            {[1, 2, 3, 4, 5, 6, 0].map(d => { const on = f.days.includes(d); return <button key={d} type="button" aria-pressed={on} onClick={() => setF({ ...f, days: on ? f.days.filter(x => x !== d) : [...f.days, d] })} className={`${pill(on)} flex-1 !px-0`}>{WEEKDAYS[d]}</button>; })}
          </div>}
          {pick && f.repeat === "month" && <div className="flex items-center gap-1.5 text-[15px]">매월
            <select aria-label="몇째" value={f.nth} onChange={e => setF({ ...f, nth: Number(e.target.value) })} className={`${inputCls} py-1`}>{NTH.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
            <select aria-label="요일" value={f.dow} onChange={e => setF({ ...f, dow: Number(e.target.value) })} className={`${inputCls} py-1`}>{[1, 2, 3, 4, 5, 6, 0].map(d => <option key={d} value={d}>{WEEKDAYS[d]}요일</option>)}</select>
          </div>}
        </>}
      </form>
      <p aria-live="polite" className={`min-h-[20px] pt-1 text-[14px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok ?? ""}</p>

      {!list ? <p className="py-2 text-[15px] text-[#5B7180]">{msg.error ? "" : "불러오는 중…"}</p> : list.length ? <ul>{list.map(t => row(t, date))}</ul> : <p className="py-3 text-center text-[15px] text-[#7C93A2]">{isToday ? "오늘" : dateKo(date)} 할 일이 없어요.</p>}
      {late.length > 0 && <div className="mt-2 border-t-2 border-[#E9D9B0] pt-2">
        <h3 className="text-[14px] font-semibold text-[#8A5A12]">지난 날 마치지 못한 일 {late.length}</h3>
        <ul>{late.map(t => row(t, t.day, true))}</ul>
      </div>}
    </section>
  );
}
