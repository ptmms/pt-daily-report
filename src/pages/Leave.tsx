import { useCallback, useEffect, useState } from "react";
import Calendar from "../components/Calendar";
import { inputCls } from "../components/fields";
import { type DateRange, type Leave, type Member, PART_COLOR, WEEKDAYS, addDays, datesBetween, shiftRange } from "../domain";
import { api } from "../lib/api";
import { useSession } from "../lib/session";

type Row = Leave & { name: string; part: string; edited_by: string };
const btn = "rounded-md border border-[#C9D6DE] bg-white px-3 py-1 text-[14px] hover:border-[#0E6B78]";
const short = (d: string) => `${Number(d.slice(0, 4))}.${Number(d.slice(5, 7))}.${Number(d.slice(8))} (${WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;

/** 휴가 일정. 모두가 전체를 보고 자기 것을 넣고 고치고 지운다. 관리자는 모두의 것을 다룬다. */
export default function LeavePage() {
  const { me, admin, today } = useSession();
  const blank = { id: 0, memberId: me?.id ?? 0, ranges: [] as DateRange[] };
  const [form, setForm] = useState(blank);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [past, setPast] = useState(false);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [span, setSpan] = useState({ from: addDays(today, -365), to: addDays(today, 730) });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});

  const load = useCallback(async () => {
    const r = await api<{ leaves: Row[] }>(`/api/leaves?from=${span.from}&to=${span.to}`);
    setRows(r.leaves);
  }, [span]);
  // 달력을 멀리까지 넘기면 그만큼 더 읽는다.
  const onRange = useCallback((from: string, to: string) => setSpan(s => (from >= s.from && to <= s.to ? s : { from: from < s.from ? addDays(from, -180) : s.from, to: to > s.to ? addDays(to, 180) : s.to })), []);
  useEffect(() => { load().catch(e => setMsg({ error: (e as Error).message })); }, [load]);
  // 팀원이 휴가를 새로 넣으면 입력하던 내용은 두고 목록만 다시 읽는다.
  useEffect(() => {
    const again = () => { load().catch(() => { /* 다음 소식 때 다시 */ }); };
    window.addEventListener("pt:news", again);
    return () => window.removeEventListener("pt:news", again);
  }, [load]);
  useEffect(() => { if (admin) api<{ members: Member[] }>("/api/members").then(r => setMembers(r.members)).catch(() => {}); }, [admin]);

  if (!me) return null;

  const reset = () => setForm({ ...blank, memberId: form.memberId });
  const edit = (l: Row) => { setForm({ id: l.id, memberId: l.member_id, ranges: [{ start: l.start_date, end: l.end_date }] }); setMsg({}); };
  // 이어진 날이면 시작일·종료일 칸으로, 떨어진 날이면 묶음 목록으로 보인다.
  const one = form.ranges.length < 2 ? form.ranges[0] ?? { start: "", end: "" } : null;
  const setOne = (r: DateRange) => setForm({ ...form, ranges: r.start || r.end ? [r] : [] });
  const ready = form.ranges.length > 0 && form.ranges.every(r => r.start && r.end);
  /** keep: 입력하던 날짜를 그대로 둔다 */
  async function run(fn: () => Promise<unknown>, ok: string, keep = false) {
    setBusy(true); setMsg({});
    try { await fn(); setMsg({ ok }); if (!keep) reset(); await load(); }
    catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(false); }
  }
  const save = () => run(
    () => api(form.id ? `/api/leaves/${form.id}` : "/api/leaves", { method: form.id ? "PUT" : "POST", json: { memberId: form.memberId, ranges: form.ranges } }),
    form.id ? "휴가를 고쳤어요" : "휴가를 넣었어요",
  );
  const remove = (l: Row) => { if (confirm(`${l.name}님의 휴가(${short(l.start_date)} ~ ${short(l.end_date)})를 지울까요?`)) run(() => api(`/api/leaves/${l.id}`, { method: "DELETE" }), "휴가를 지웠어요"); };

  const moved = (l: Row, from: string, to: string) => shiftRange({ start: l.start_date, end: l.end_date }, from, to);
  function move(id: number, from: string, to: string, copy: boolean) {
    const l = rows?.find(x => x.id === id);
    if (!l || busy) return;
    const r = moved(l, from, to), when = r.start === r.end ? short(r.start) : `${short(r.start)} ~ ${short(r.end)}`;
    run(() => api(copy ? "/api/leaves" : `/api/leaves/${id}`, { method: copy ? "POST" : "PUT", json: { memberId: l.member_id, ranges: [r] } }), `${l.name}님 휴가를 ${when}로 ${copy ? "복사했어요" : "옮겼어요"}`, form.id !== id);
  }

  const list = (rows ?? []).filter(l => (past ? l.end_date < today : l.end_date >= today));
  if (past) list.reverse();

  return (
    <main className="mx-auto grid max-w-6xl gap-2.5 px-4 py-3 sm:px-6">
      <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em]">휴가</h1>

      <form onSubmit={e => { e.preventDefault(); save(); }} className="flex flex-wrap items-end gap-x-3 gap-y-2 rounded-lg bg-white px-4 py-2.5 shadow-[0_0_0_1px_#DCE5EA]">
        <label className="grid gap-1 text-sm font-medium">이름
          {admin ? (
            <select value={form.memberId} onChange={e => setForm({ ...form, memberId: Number(e.target.value) })} className={`${inputCls} w-44`}>
              {!members.some(m => m.id === me.id) && <option value={me.id}>{me.name}</option>}
              {members.map(m => <option key={m.id} value={m.id}>{m.name}{m.part === "관리" ? "" : ` (${m.part})`}</option>)}
            </select>
          ) : <span className="py-1.5 text-[15px] font-semibold">{me.name}</span>}
        </label>
        {one ? <>
          <label className="grid gap-1 text-sm font-medium">시작일
            <input type="date" required value={one.start} onChange={e => { const start = e.target.value; setOne({ start, end: one.end < start ? start : one.end }); }} className={inputCls} /></label>
          <label className="grid gap-1 text-sm font-medium">종료일
            <input type="date" required value={one.end} min={one.start} onChange={e => setOne({ ...one, end: e.target.value })} className={inputCls} /></label>
        </> : (
          <div className="grid max-w-xl gap-1 text-sm font-medium">고른 날짜 (모두 {form.ranges.reduce((n, r) => n + datesBetween(r.start, r.end).length, 0)}일)
            <ul className="flex flex-wrap gap-1 py-1">
              {form.ranges.map(r => <li key={r.start} className="rounded bg-[#E3F3F5] px-2 py-0.5 text-[14px] tabular-nums">{short(r.start)}{r.end !== r.start && ` ~ ${short(r.end)}`}</li>)}
            </ul>
          </div>
        )}
        <button disabled={busy || !ready} className="rounded-md bg-[#0E6B78] px-5 py-2 font-semibold text-white disabled:opacity-50">{form.id ? "고친 내용 저장" : "휴가 넣기"}</button>
        {form.id > 0 && <button type="button" disabled={busy} className="rounded-md border border-[#E3C3C0] bg-white px-3 py-2 text-[#A42A22] hover:bg-[#FDECEA]" onClick={() => { const l = rows?.find(x => x.id === form.id); if (l) remove(l); }}>지우기</button>}
        {(form.id > 0 || form.ranges.length > 0) && <button type="button" onClick={reset} className={`${btn} py-2`}>취소</button>}
        <span aria-live="polite" className={`text-[15px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok ?? ""}</span>
      </form>

      <Calendar month={month} onMonth={setMonth} today={today} ranges={form.ranges} onSelect={ranges => { setMsg({}); setForm(f => ({ ...f, ranges })); }} onRange={onRange}
        onMove={move} preview={(id, from, to) => { const l = rows?.find(x => x.id === id); return l ? [moved(l, from, to)] : []; }}
        extra={<><span className="inline-flex items-center gap-1.5"><span className="h-3.5 w-6 rounded border border-[#F2BE86] bg-[#FFE4C7]" />내 휴가</span>{admin && <span>이름을 누르면 고칠 수 있어요</span>}</>}>
        {d => (
          <div className="flex flex-wrap gap-1">
            {(rows ?? []).filter(l => l.start_date <= d && d <= l.end_date).map(l => {
              const own = l.member_id === me.id, can = admin || own;
              const cls = `inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[14px] leading-tight ${own ? "border-[#F2BE86] bg-[#FFE4C7] font-bold text-[#7A3E00]" : "border-[#E3EAEE] bg-[#F5F8FA] text-[#22394A]"}`;
              const inside = <><span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: PART_COLOR[l.part] }} />{l.name}</>;
              return can
                ? <button key={l.id} type="button" data-entry={l.id} title="누르면 고치기, 끌면 옮기기, Ctrl+끌면 복사" aria-label={`${l.name} 휴가 고치기`} onClick={e => { e.stopPropagation(); edit(l); }} className={`${cls} hover:border-[#0E6B78]`}>{inside}</button>
                : <span key={l.id} className={cls}>{inside}</span>;
            })}
          </div>
        )}
      </Calendar>
      <div>
        <p className="mt-1 text-[15px] text-[#5B7180]">휴가인 날은 시작 전·마감 보고를 안 내도 평가 점수에 반영하지 않아요. {admin ? "모든 팀원의 휴가를 넣고 고칠 수 있어요." : "내 휴가를 넣고, 고치고, 지울 수 있어요."}</p>
        <p className="mt-1 text-[15px] text-[#5B7180]">달력에서 날짜를 누르거나 끌면 위 칸에 자동으로 들어가요. 떨어진 날은 Ctrl 을 누른 채 누르세요. 다른 사람 휴가는 {admin ? "이름을 고른 뒤 넣어요." : "팀장만 고칠 수 있어요."}</p>
      </div>

      <section className="rounded-lg bg-white p-5 shadow-[0_0_0_1px_#DCE5EA]">
        <div className="mb-3 inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
          {[false, true].map(p => <button key={String(p)} type="button" aria-pressed={past === p} onClick={() => setPast(p)} className={`border-l border-[#C9D6DE] px-3 py-1.5 text-[14px] font-medium first:border-l-0 ${past === p ? "bg-[#10263A] text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{p ? "지난 휴가" : "지금·앞으로"}</button>)}
        </div>
        {rows === null ? <p className="text-[15px] text-[#5B7180]">{msg.error ? "휴가를 불러오지 못했어요." : "불러오는 중…"}</p> : !list.length ? <p className="py-4 text-[15px] text-[#7C93A2]">{past ? "지난 휴가가 없어요." : "넣어 둔 휴가가 없어요."}</p> : (
          <ul className="grid">
            {list.map(l => {
              const now = l.start_date <= today && today <= l.end_date, mine = admin || l.member_id === me.id;
              return (
                <li key={l.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#EEF2F4] px-2 py-2 text-[15px] first:border-t-0 ${form.id === l.id ? "bg-[#E3F0F2]" : now ? "bg-[#FCE8EF]" : ""}`}>
                  <span className="h-2 w-2 rounded-full" style={{ background: PART_COLOR[l.part] }} />
                  <b className="w-20">{l.name}</b>
                  <span className="tabular-nums">{short(l.start_date)}{l.end_date !== l.start_date && ` ~ ${short(l.end_date)}`}</span>
                  <span className="text-sm text-[#5B7180]">{datesBetween(l.start_date, l.end_date).length}일</span>
                  {now && <span className="rounded-full bg-[#C2476F] px-2 text-[13px] font-semibold text-white">휴가 중</span>}
                  {mine && <span className="ml-auto flex gap-1.5">
                    <button type="button" disabled={busy} className={btn} onClick={() => { edit(l); setMonth(l.start_date.slice(0, 7)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>고치기</button>
                    <button type="button" disabled={busy} className="rounded-md border border-[#E3C3C0] bg-white px-3 py-1 text-[14px] text-[#A42A22] hover:bg-[#FDECEA]" onClick={() => remove(l)}>지우기</button>
                  </span>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
