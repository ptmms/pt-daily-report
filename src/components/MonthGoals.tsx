import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { Goal } from "../domain";
import { api } from "../lib/api";
import { useDraft } from "../lib/draft";
import { useDragOrder } from "../lib/dragOrder";
import { inputCls } from "./fields";

const btn = "rounded border border-[#C9D6DE] bg-white px-1.5 text-[12px] leading-5 hover:border-[#0E6B78] disabled:opacity-50";
const GONE = "#7C93A2";

/**
 * 월별 중점사항. 적고, 실행하면 체크하고, 못 한 것은 다음 달로 넘긴다. 매년 반복은 같은 달이 돌아올 때마다 보인다.
 * 칸 크기는 늘 같고, 넘치는 글은 가리키면 모두 보인다. 끌면 자리를, 두 번 누르면 글을 바꾼다. 매년 반복은 「매년」 버튼 색이 다르다.
 * month 는 보고 있는 달(YYYY-MM). canEdit 이 아니면 읽기만 한다.
 * reloadKey 가 바뀌면 다시 읽고, 바꿀 때마다 onSaved 를 부른다(부모가 변경 표식을 맞춘다).
 */
export default function MonthGoals({ month, canEdit, reloadKey = 0, onSaved }: {
  month: string; canEdit: boolean; reloadKey?: number; onSaved?: () => void;
}) {
  const [goals, setGoals] = useState<Goal[] | null>(null);
  const [text, setText] = useDraft("goal", "");
  const [yearly, setYearly] = useDraft("goal-yearly", false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});

  const load = useCallback(async () => {
    const r = await api<{ goals: Goal[] }>(`/api/journal/goals?month=${month}`);
    setGoals(r.goals);
  }, [month]);
  useEffect(() => {
    setMsg({});
    load().catch(e => setMsg({ error: (e as Error).message }));
  }, [load, reloadKey]);

  /** 바꾸고 다시 읽는다. */
  async function change(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true); setMsg({});
    try {
      await fn();
      if (ok) setMsg({ ok });
      await load();
      onSaved?.();
    } catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(false); }
  }
  const add = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) { setMsg({ error: "내용을 적어 주세요" }); return; }
    change(async () => { await api("/api/journal/goals", { method: "POST", json: { month, text: t, yearly } }); setText(""); setYearly(false); }, "중점사항을 넣었어요");
  };
  const toggleDone = (g: Goal) => change(() => api(`/api/journal/goals/${g.id}/state`, { method: "PUT", json: { period: month, state: g.state === "done" ? "open" : "done" } }));
  const carry = (g: Goal) => change(async () => {
    const r = await api<{ next: string }>(`/api/journal/goals/${g.id}/carry`, { method: "POST", json: { period: month } });
    setMsg({ ok: `${Number(r.next.slice(5))}월로 넘겼어요` });
  });
  const toggleYearly = (g: Goal) => change(() => api(`/api/journal/goals/${g.id}`, { method: "PUT", json: { yearly: !g.yearly } }), g.yearly ? "매년 반복을 껐어요" : "매년 반복으로 켰어요");
  const remove = (g: Goal) => { if (confirm(`「${g.text}」 중점사항을 지울까요?`)) change(() => api(`/api/journal/goals/${g.id}`, { method: "DELETE" }), "지웠어요"); };

  // --- 끌어서 자리 바꾸기, 두 번 눌러 고치기, 긴 글 모두 보기 ---
  const drag = useDragOrder((goals ?? []).map(g => String(g.id)), order => {
    setGoals(l => l && order.flatMap(k => l.find(g => String(g.id) === k) ?? []));
    change(() => api("/api/journal/goals/sort", { method: "POST", json: { ids: order.map(Number) } }));
  });
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);
  const skip = useRef(false);
  const startEdit = (g: Goal) => { skip.current = false; setTip(null); setEditing({ id: g.id, text: g.text }); };
  function rename(g: Goal) {
    if (skip.current || !editing) return;
    skip.current = true; // Enter 뒤에 오는 blur 로 두 번 저장하지 않게
    const text = editing.text.trim();
    setEditing(null);
    if (text && text !== g.text) change(() => api(`/api/journal/goals/${g.id}`, { method: "PUT", json: { text } }), "고쳤어요");
  }
  const [tip, setTip] = useState<{ text: string; left: number; top: number } | null>(null);
  function peek(li: Element, text: string) {
    const span = li.querySelector("[data-goal]"), r = li.getBoundingClientRect();
    if (span && span.scrollWidth > span.clientWidth) setTip({ text, left: Math.max(8, Math.min(r.left, window.innerWidth - 392)), top: r.bottom + 4 });
  }

  const label = `${Number(month.slice(5))}월`;
  return (
    <section aria-label={`${label} 중점사항`} className="@container grid grid-cols-[minmax(0,1fr)] gap-2 rounded-lg bg-white px-3 py-2.5 shadow-[0_0_0_1px_#DCE5EA]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-[17px] font-bold tracking-[-0.01em]">월별 중점사항 <span className="ml-1 text-[15px] font-normal text-[#4C6373]">{label}</span></h2>
        {canEdit && <form onSubmit={add} className="flex w-full min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 @2xl:contents">
          <input aria-label="중점사항 내용" placeholder="중점사항을 적어 주세요" value={text} onChange={e => setText(e.target.value)} maxLength={200}
            className={`${inputCls} min-w-40 flex-1 py-1 text-[15px] @2xl:w-[30%] @2xl:flex-none`} />
          <label className="inline-flex shrink-0 items-center gap-1.5 text-[14px] text-[#3B5566]">
            <input type="checkbox" checked={yearly} onChange={e => setYearly(e.target.checked)} className="h-4 w-4 accent-[#0E6B78]" />매년 반복
          </label>
          <button disabled={busy} className="shrink-0 rounded-md bg-[#0E6B78] px-4 py-1 text-[15px] font-semibold text-white disabled:opacity-50">확인</button>
        </form>}
        {msg.error ? <span role="alert" className="text-[14px] text-[#A42A22]">{msg.error}</span> : msg.ok ? <span role="status" className="text-[14px] text-[#0B6B4F]">{msg.ok}</span> : null}
      </div>

      {goals === null ? <p className="text-[14px] text-[#5B7180]">{msg.error ? "불러오지 못했어요." : "불러오는 중…"}</p>
        : !goals.length ? <p className="text-[14px] text-[#7C93A2]">이 달에 적은 중점사항이 없어요.</p>
        : (
          <ul ref={drag.box.ref} onClickCapture={drag.box.onClickCapture} className="grid max-h-[14.25rem] grid-cols-[minmax(0,1fr)] gap-1.5 overflow-y-auto @2xl:max-h-[4.875rem] @2xl:grid-cols-3 @5xl:grid-cols-4">
            {drag.order.flatMap(k => goals.find(g => String(g.id) === k) ?? []).map(g => {
              const done = g.state === "done", carried = g.state === "carried", key = String(g.id);
              if (editing?.id === g.id) return (
                <li key={g.id} className="flex h-9 min-w-0 items-center rounded-md border border-[#0E6B78] bg-white px-1">
                  <input autoFocus aria-label="중점사항 고치기" title="Enter 저장, Esc 취소" value={editing.text} maxLength={200} onChange={e => setEditing({ ...editing, text: e.target.value })}
                    onBlur={() => rename(g)} onKeyDown={e => { if (e.key === "Escape") { skip.current = true; setEditing(null); } else if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); rename(g); } }}
                    className="h-7 w-full min-w-0 rounded px-1.5 text-[14px] outline-none" />
                </li>
              );
              return (
                <li key={g.id} {...(canEdit ? drag.bind(key) : {})} onMouseEnter={e => peek(e.currentTarget, g.text)} onMouseLeave={() => setTip(null)}
                  className={`flex h-9 min-w-0 items-center gap-1.5 rounded-md border px-2 border-[#C5DDE8] bg-[#EAF5FA] ${canEdit ? "cursor-grab select-none" : ""} ${drag.movingKey === key ? "opacity-60 outline-2 outline-dashed outline-[#0E6B78]" : ""}`}>
                  <input type="checkbox" checked={done} disabled={!canEdit || busy || carried} onChange={() => toggleDone(g)} aria-label={`${g.text} 실행`} className="h-4 w-4 shrink-0 accent-[#0E6B78]" />
                  <span data-goal tabIndex={canEdit ? 0 : undefined} onDoubleClick={() => { if (canEdit) startEdit(g); }} onKeyDown={e => { if (canEdit && (e.key === "F2" || e.key === "Enter")) { e.preventDefault(); startEdit(g); } }}
                    onFocus={e => peek(e.currentTarget.closest("li")!, g.text)} onBlur={() => setTip(null)}
                    className={`min-w-0 flex-1 truncate text-[14px] ${done || carried ? "line-through" : ""}`} style={done || carried ? { color: GONE } : undefined}>{g.text}</span>
                  {!canEdit && g.yearly === 1 && <span className="shrink-0 text-[12px] text-[#7A5200]">매년</span>}
                  {canEdit && <span className="flex shrink-0 gap-0.5">
                    {carried ? <button type="button" disabled={busy} title="다음 달로 넘긴 표시 되돌리기" className={btn} onClick={() => change(() => api(`/api/journal/goals/${g.id}/state`, { method: "PUT", json: { period: month, state: "open" } }))}>되돌리기</button>
                      : !done && <button type="button" disabled={busy} title="못 한 것을 다음 달로 넘기기" className={btn} onClick={() => carry(g)}>내달</button>}
                    <button type="button" disabled={busy} aria-pressed={!!g.yearly} title={g.yearly ? "매년 반복 끄기" : "매년 반복 켜기"} className={g.yearly ? btn.replace("border-[#C9D6DE] bg-white", "border-[#C98A1B] bg-[#F3C56B] font-semibold text-[#5E3D00]") : btn} onClick={() => toggleYearly(g)}>매년</button>
                    <button type="button" disabled={busy} aria-label={`${g.text} 지우기`} title="지우기" className={`${btn} text-[#A42A22]`} onClick={() => remove(g)}>×</button>
                  </span>}
                </li>
              );
            })}
          </ul>
        )}
      {tip && !drag.movingKey && <p role="tooltip" className="pointer-events-none fixed z-50 w-max max-w-sm break-words rounded-md bg-[#10263A] px-3 py-2 text-[14px] leading-snug text-white shadow-lg" style={{ left: tip.left, top: tip.top }}>{tip.text}</p>}
    </section>
  );
}
