import { useEffect, useRef, useState } from "react";
import { type Member, isSaturday, shiftMonth } from "../domain";
import { api } from "../lib/api";
import { useDraft } from "../lib/draft";
import type { SaturdaySetting } from "../saturday";
import { inputCls } from "./fields";

export type DutyRow = { id: number; day: string; member_id: number; name: string; part: string };
export type DutyData = { duties: DutyRow[]; /** 그해 횟수. 팀장에게는 모두의 것, 팀원에게는 자기 것만 온다 */ counts: Record<string, number>; canEdit: boolean; /** 팀장에게만 온다 */ setting: SaturdaySetting | null };
const step = "h-8 rounded-md border border-[#C9D6DE] bg-white px-3 hover:border-[#1D4E89]";
const days = (l: string[]) => l.map(d => `${Number(d.slice(8))}일`).join(", ");

/** 토요근무 횟수. 팀장은 모두의 한 해 횟수를, 팀원은 자기 날짜와 횟수만 본다. */
export function DutyCount({ data, month, members, me, leader, colorOf }: { data: DutyData; month: string; members: Pick<Member, "id" | "name">[]; me: { id: number; name: string }; leader: boolean; colorOf: (id: number) => string }) {
  const year = month.slice(0, 4), mo = Number(month.slice(5)), of = (id: number) => data.duties.filter(d => d.member_id === id && d.day.startsWith(month)).map(d => d.day);
  const mine = of(me.id), n = data.counts[me.id] ?? 0;
  return (
    <section aria-label="토요근무 횟수" className="rounded-lg bg-white p-3 shadow-[0_0_0_1px_#DCE5EA]">
      <h2 className="text-[15px] font-bold">{year}년 토요근무</h2>
      {!leader ? (
        <p className="mt-1.5 text-[14px] leading-relaxed text-[#3B5566] [word-break:keep-all]">{me.name}님의 {mo}월 토요근무는 {mine.length ? <b className="text-[#1D4E89]">{days(mine)}</b> : "없"}{mine.length ? "입니다." : "습니다."} 년 총 <b className="text-[#1D4E89]">{n}회</b>를 근무합니다.</p>
      ) : (
        <ul className="mt-1 grid sm:max-lg:grid-cols-3 sm:max-lg:gap-x-5">
          {members.map(m => {
            const l = of(m.id);
            return (
              <li key={m.id} className="flex items-baseline gap-2 border-t border-[#EEF2F4] py-1 text-[13px] tabular-nums first:border-t-0">
                <b className="text-[14px]" style={{ color: `color-mix(in srgb, ${colorOf(m.id)} 82%, black)` }}>{m.name}</b>
                <span className="min-w-0 flex-1 truncate text-[#7C93A2]" title={l.length ? `${mo}월 ${days(l)}` : undefined}>{l.length ? `${mo}월 ${l.map(d => Number(d.slice(8))).join("·")}일` : ""}</span>
                <span>총 <b className="text-[#1D4E89]">{data.counts[m.id] ?? 0}</b>회</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

type Until = "month" | "year" | "all";
/** 「토요근무표 작성하기」: 인원을 정하고 고른 달(또는 12월까지, 1년 전체)의 근무를 지우고 새로 채운다. 두 인원이 0이면 지우기만 한다. 팀장만. */
export function DutyMaker({ month: shown, data, onClose, onDone }: { month: string; data: DutyData; onClose: () => void; onDone: (ok: string, month: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [f, setF] = useDraft("saturday", data.setting ?? { phys: 2, ot: 1, holiday: false });
  const [month, setMonth] = useState(shown);
  const [chosen, setChosen] = useState<Until | "">("");
  const zero = !f.phys && !f.ot, y = month.slice(0, 4), mo = Number(month.slice(5));
  // 1월에는 1년 전체와, 12월에는 그달만과 같아서 가운데 단추가 없다.
  const until: Until = chosen === "year" && mo === 1 ? "all" : chosen === "year" && mo === 12 ? "month" : chosen || (zero ? "all" : "month");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { ref.current?.showModal(); }, []);
  const first = until === "all" ? `${y}-01` : month, last = until === "month" ? month : `${y}-12`;
  const where = until === "all" ? `${y}년 1월부터 12월까지` : until === "year" ? `${y}년 ${mo}월부터 12월까지` : `${y}년 ${mo}월`;
  const had = new Set(data.duties.filter(d => d.day.slice(0, 7) >= first && d.day.slice(0, 7) <= last && isSaturday(d.day)).map(d => d.day)).size;
  async function make() {
    setBusy(true); setError("");
    try {
      const r = await api<{ days: number; count: number; short: string[]; setting: SaturdaySetting }>("/api/saturday/plan", { method: "POST", json: { month, until, ...f } });
      setF(r.setting);
      onDone(zero ? `${where} 토요근무를 모두 지웠어요` : r.days ? `${where} 토요근무표를 작성했어요. 토요일 ${r.days}일${r.short.length ? ` (${r.short.slice(0, 4).join(", ")}${r.short.length > 4 ? ` 외 ${r.short.length - 4}건` : ""})` : ""}` : "새로 채울 토요일이 없어요", month);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  const box = (key: "phys" | "ot", label: string, note: string) => (
    <label className="grid gap-1 text-[15px] font-medium">{label}
      <span className="flex items-center gap-1.5"><input inputMode="numeric" value={f[key]} maxLength={2} onFocus={e => e.target.select()} onChange={e => setF({ ...f, [key]: Math.min(20, Number(e.target.value.replace(/\D/g, "")) || 0) })} className={`${inputCls} w-20 text-center font-semibold tabular-nums`} />명</span>
      <span className="text-[13px] font-normal text-[#7C93A2]">{note}</span>
    </label>
  );
  return (
    <dialog ref={ref} onClose={onClose} onCancel={e => { if (busy) e.preventDefault(); }} aria-labelledby="duty-title" className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl p-0 text-[#10263A] shadow-2xl backdrop:bg-[#10263A]/45">
      <form onSubmit={e => { e.preventDefault(); make(); }} className="grid gap-3.5 border-t-4 border-[#1D4E89] p-5">
        <h2 id="duty-title" className="text-[18px] font-bold">토요근무표 작성하기 </h2>
        <div className="flex items-center gap-2 text-[15px] font-semibold"><button type="button" aria-label="작성할 달 앞으로" onClick={() => setMonth(shiftMonth(month, -1))} className={step}>‹</button><span aria-live="polite" className="min-w-28 text-center tabular-nums">{y}년 {mo}월</span><button type="button" aria-label="작성할 달 뒤로" onClick={() => setMonth(shiftMonth(month, 1))} className={step}>›</button></div>
        <div className="grid grid-cols-2 gap-3">{box("phys", "물리치료실", "운동치료실 + 통증물리실 + 팀장")}{box("ot", "작업치료실", "작업치료실만 따로 계산")}</div>
        <div role="radiogroup" aria-label="작성할 기간" className="inline-flex justify-self-start overflow-hidden rounded-md border border-[#C9D6DE]">
          {([["month", `${mo}월만`], ...(mo > 1 && mo < 12 ? [["year", `${mo}월~12월`] as const] : []), ["all", "1년 전체(1월~12월)"]] as [Until, string][]).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={until === k} onClick={() => setChosen(k)} className={`border-l border-[#C9D6DE] px-3.5 py-1.5 text-[14px] font-semibold first:border-l-0 ${until === k ? "bg-[#1D4E89] text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{l}</button>)}
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-[15px]"><input type="checkbox" checked={f.holiday} onChange={e => setF({ ...f, holiday: e.target.checked })} className="h-4 w-4 accent-[#1D4E89]" />공휴일인 토요일에도 근무자를 넣기</label>
        <p className="rounded-md bg-[#F5F8FA] px-3 py-2 text-[14px] leading-relaxed text-[#3B5566] [word-break:keep-all]">1월 1일부터 12월 31일까지의 횟수가 고르게 가도록 정해요. 연휴와 샌드위치 토요일도 돌아가며 서고, 2주 이어서 서는 것과 휴가인 날, 휴가에 붙은 토요일은 피해요. 선임과 후임을 다양하게 짝짓고, 팀장은 한 달에 2번까지만 들어가요.</p>
        {(zero || had > 0) && <p className="rounded-md bg-[#FFF4DC] px-3 py-2 text-[14px] text-[#7A5200] [word-break:keep-all]">{zero ? `두 치료실이 0명이라 ${where}의 토요근무를 모두 지우기만 해요.` : `${where}에 이미 있는 근무는 지난 토요일과 직접 고친 것까지 모두 지우고 새로 만들어요.`} 지운 근무는 되돌릴 수 없어요.</p>}
        {error && <p role="alert" className="text-[14px] text-[#A42A22]">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="rounded-md border border-[#C9D6DE] bg-white px-4 py-2 text-[15px] hover:border-[#0E6B78]">취소</button>
          <button disabled={busy} className={`rounded-md ${zero ? "bg-[#A42A22]" : "bg-[#1D4E89]"} px-5 py-2 text-[15px] font-semibold text-white hover:brightness-110 disabled:opacity-50`}>{busy ? "처리하는 중…" : zero ? "모두 지우기" : had ? "새로 작성하기" : "작성하기"}</button>
        </div>
      </form>
    </dialog>
  );
}
