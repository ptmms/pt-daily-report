import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { SAT_ALERT_ASK, SAT_GROUPS, type SatCounts, satLow, todayKst } from "../domain";
import { api } from "../lib/api";

type Count = { reports: number; n: SatCounts };
export type SatAsk = { show: true; day: string; sat: string; fri: Count; next: Count; duty: string[]; by: "fri" | "sat"; min: SatCounts };
const md = (d: string, w: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일(${w})`;

/** 금요일에 정한 시각이 되면 환자수를 물어, 적으면 팀장에게 토요일 근무자를 조정할지 묻는다. 답하면 그 금요일에는 다시 뜨지 않는다. */
export default function SaturdayAlert() {
  const [ask, setAsk] = useState<SatAsk | null>(null), go = useNavigate();
  const answered = useRef("");
  useEffect(() => {
    let live = true, asking = false;
    const check = async () => {
      // 금요일이 아니면 서버에 묻지 않는다.
      if (asking || document.hidden || new Date(`${todayKst()}T00:00:00Z`).getUTCDay() !== 5) { if (!asking && !document.hidden) setAsk(null); return; }
      asking = true;
      try { const r = await api<SatAsk | { show: false }>("/api/saturday/alert"); if (live) setAsk(r.show && r.day !== answered.current ? r : null); }
      catch { /* 다음 번에 다시 */ }
      finally { asking = false; }
    };
    check();
    const t = window.setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    return () => { live = false; window.clearInterval(t); document.removeEventListener("visibilitychange", check); };
  }, []);
  if (!ask) return null;
  const answer = (yes: boolean) => {
    answered.current = ask.day;
    api("/api/saturday/alert", { method: "POST", json: { day: ask.day } }).catch(() => { answered.current = ""; /* 저장하지 못했으면 다시 묻는다 */ });
    setAsk(null);
    if (yes) go(`/leave?duty=${ask.sat}`);
  };
  return <SaturdayAsk ask={ask} onYes={() => answer(true)} onNo={() => answer(false)} />;
}

/** 묻는 창. 설정의 「미리 보기」도 이것을 띄운다. */
export function SaturdayAsk({ ask: a, onYes, onNo }: { ask: SatAsk; onYes: () => void; onNo: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), yes = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.showModal(); yes.current?.focus(); }, []);
  const low = satLow(a.min, (a.by === "sat" ? a.next : a.fri).n).map(g => g.key as string);
  const days = [{ k: "fri", label: md(a.day, "금"), c: a.fri }, { k: "sat", label: md(a.sat, "토"), c: a.next }];
  return (
    <dialog ref={ref} onCancel={e => { e.preventDefault(); onNo(); }} aria-labelledby="sat-ask" onKeyDown={e => { if (e.key === "Enter" && e.repeat) e.preventDefault(); }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl p-0 text-[#10263A] shadow-2xl backdrop:bg-[#10263A]/45">
      <div className="border-t-4 border-[#1D4E89] p-6">
        <h2 id="sat-ask" className="text-[19px] font-bold leading-relaxed [word-break:keep-all]">{SAT_ALERT_ASK}</h2>
        <table className="mt-3 w-full border-separate border-spacing-0 overflow-hidden rounded-lg border border-[#DCE5EA] text-[15px]">
          <thead className="bg-[#EAF0F3] text-[13px] text-[#3B5566]"><tr>
            <th scope="col" className="px-3 py-1.5 text-left font-semibold">구분</th>
            {days.map(d => <th key={d.k} scope="col" className={`px-2 text-right font-semibold ${a.by === d.k ? "bg-[#DCE8F4] text-[#1D4E89]" : ""}`}>{d.label}<span className="block text-[12px] font-normal">스케줄 낸 사람 {d.c.reports}명</span></th>)}
            <th scope="col" className="px-3 text-right font-semibold">기준</th>
          </tr></thead>
          <tbody>{SAT_GROUPS.map(g => {
            const on = low.includes(g.key);
            return <tr key={g.key} className={on ? "bg-[#FFF4DC] text-[#7A5200]" : ""}>
              <th scope="row" className="border-t border-[#E6ECF0] px-3 py-2 text-left font-semibold">{g.name}{on && <span className="ml-1.5 rounded bg-[#C2410C] px-1.5 py-px text-[12px] text-white">부족</span>}</th>
              {days.map(d => <td key={d.k} className={`border-t border-[#E6ECF0] px-2 text-right tabular-nums ${a.by === d.k ? "text-[17px] font-bold" : "opacity-70"}`}>{d.c.n[g.key]}명</td>)}
              <td className="border-t border-[#E6ECF0] px-3 text-right text-[14px] tabular-nums">{a.min[g.key] ? `${a.min[g.key]}명 이하` : "안 봄"}</td>
            </tr>;
          })}</tbody>
        </table>
        <p className="mt-2.5 text-[14px] leading-relaxed text-[#4C6373] [word-break:keep-all]">{a.by === "fri" ? "금요일" : "토요일"} 환자로 정해요. 한 곳이라도 기준 이하면 알려요. 토요일 근무자: <b>{a.duty.join(", ") || "아직 없음"}</b></p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onNo} className="rounded-md border border-[#C9D6DE] px-6 py-2.5 text-[15px] hover:border-[#10263A]">아니오</button>
          <button ref={yes} type="button" onClick={onYes} className="rounded-md bg-[#1D4E89] px-9 py-2.5 text-[16px] font-semibold text-white outline-offset-2 hover:brightness-110 focus:outline-3 focus:outline-[#A9C4E4]">예</button>
        </div>
      </div>
    </dialog>
  );
}
