import { useCallback, useEffect, useState } from "react";
import { inputCls } from "../components/fields";
import { type Leave, type Member, PART_COLOR, WEEKDAYS, addDays, datesBetween } from "../domain";
import { api } from "../lib/api";
import { useSession } from "../lib/session";

type Row = Leave & { name: string; part: string; edited_by: string };
const btn = "rounded-md border border-[#C9D6DE] bg-white px-3 py-1 text-[14px] hover:border-[#0E6B78]";
const short = (d: string) => `${Number(d.slice(0, 4))}.${Number(d.slice(5, 7))}.${Number(d.slice(8))} (${WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;

/** 휴가 일정. 모두가 전체를 보고 자기 것을 넣고 고치고 지운다. 관리자는 모두의 것을 다룬다. */
export default function LeavePage() {
  const { me, admin, today } = useSession();
  const blank = { id: 0, memberId: me?.id ?? 0, start: today, end: today };
  const [form, setForm] = useState(blank);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [past, setPast] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});

  const load = useCallback(async () => {
    const r = await api<{ leaves: Row[] }>(`/api/leaves?from=${addDays(today, -365)}&to=${addDays(today, 730)}`);
    setRows(r.leaves);
  }, [today]);
  useEffect(() => { load().catch(e => setMsg({ error: (e as Error).message })); }, [load]);
  useEffect(() => { if (admin) api<{ members: Member[] }>("/api/members").then(r => setMembers(r.members)).catch(() => {}); }, [admin]);

  if (!me) return null;

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setMsg({});
    try { await fn(); setMsg({ ok }); setForm(blank); await load(); }
    catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(false); }
  }
  const save = () => run(
    () => api(form.id ? `/api/leaves/${form.id}` : "/api/leaves", { method: form.id ? "PUT" : "POST", json: { memberId: form.memberId, start: form.start, end: form.end } }),
    form.id ? "휴가를 고쳤어요" : "휴가를 넣었어요",
  );
  const remove = (l: Row) => { if (confirm(`${l.name}님의 휴가(${short(l.start_date)} ~ ${short(l.end_date)})를 지울까요?`)) run(() => api(`/api/leaves/${l.id}`, { method: "DELETE" }), "휴가를 지웠어요"); };

  const list = (rows ?? []).filter(l => (past ? l.end_date < today : l.end_date >= today));
  if (past) list.reverse();

  return (
    <main className="mx-auto grid max-w-4xl gap-5 px-4 py-6 sm:px-6">
      <div>
        <h1 className="text-[26px] font-bold tracking-[-0.02em]">휴가</h1>
        <p className="mt-1 text-[15px] text-[#5B7180]">휴가인 날은 시작 전·마감 보고를 안 내도 평가 점수에 반영하지 않아요. {admin ? "모든 팀원의 휴가를 넣고 고칠 수 있어요." : "내 휴가를 넣고, 고치고, 지울 수 있어요."}</p>
      </div>

      <form onSubmit={e => { e.preventDefault(); save(); }} className="flex flex-wrap items-end gap-3 rounded-lg bg-white p-5 shadow-[0_0_0_1px_#DCE5EA]">
        <label className="grid gap-1 text-sm font-medium">이름
          {admin ? (
            <select value={form.memberId} onChange={e => setForm({ ...form, memberId: Number(e.target.value) })} className={`${inputCls} w-44`}>
              {!members.some(m => m.id === me.id) && <option value={me.id}>{me.name}</option>}
              {members.map(m => <option key={m.id} value={m.id}>{m.name}{m.part === "관리" ? "" : ` (${m.part})`}</option>)}
            </select>
          ) : <span className="py-1.5 text-[15px] font-semibold">{me.name}</span>}
        </label>
        <label className="grid gap-1 text-sm font-medium">시작일
          <input type="date" required value={form.start} onChange={e => { const start = e.target.value; setForm({ ...form, start, end: form.end < start ? start : form.end }); }} className={inputCls} /></label>
        <label className="grid gap-1 text-sm font-medium">종료일
          <input type="date" required value={form.end} min={form.start} onChange={e => setForm({ ...form, end: e.target.value })} className={inputCls} /></label>
        <button disabled={busy || !form.start || !form.end} className="rounded-md bg-[#0E6B78] px-5 py-2 font-semibold text-white disabled:opacity-50">{form.id ? "고친 내용 저장" : "휴가 넣기"}</button>
        {form.id > 0 && <button type="button" onClick={() => setForm(blank)} className={btn}>취소</button>}
        <span aria-live="polite" className={`text-[15px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok ?? ""}</span>
      </form>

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
                    <button type="button" disabled={busy} className={btn} onClick={() => { setForm({ id: l.id, memberId: l.member_id, start: l.start_date, end: l.end_date }); setMsg({}); window.scrollTo({ top: 0, behavior: "smooth" }); }}>고치기</button>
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
