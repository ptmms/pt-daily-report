import { useState } from "react";
import { type ActivityMark, activityBasis, activityProposal, normalizeEnd, num } from "../domain";
import { api } from "../lib/api";
import { activityDecided } from "./ActivityGate";

/** 현황판에서 기타 활동 점수를 최종 수락하는 칸. 긍정 +1점, 부정 −1점을 제안하고 점수는 고칠 수 있다. */
export default function ActivityDecision({ end, mark, memberId, date, leader, unsaved, onSaved }: { end: unknown; mark?: ActivityMark; memberId: number; date: string; leader: boolean; /** 저장하지 않은 내용이 있다 */ unsaved: boolean; onSaved: () => void }) {
  const basis = activityBasis(end), same = !!mark && mark.basis === basis, plan = activityProposal(normalizeEnd(end as never).activities);
  const [points, setPoints] = useState(String(same ? mark!.points : plan));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!basis) return null;
  const n = Number(points), good = points.trim() !== "" && Number.isFinite(n) && Math.abs(n) <= 100;
  const put = async (state: "ok" | "no" | null) => {
    setBusy(true); setError("");
    try { await api(`/api/admin/activity/${memberId}/${date}`, { method: "PUT", json: { state, points: state === "ok" ? n : 0, basis } }); activityDecided(); onSaved(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const sign = (x: number) => `${x > 0 ? "+" : ""}${num(x)}점`;
  const state = same ? (mark!.state === "ok" ? `${mark!.decided_by}님이 수락해서 근태확인에 ${sign(mark!.points)} 반영했어요` : `${mark!.decided_by}님이 반영하지 않기로 했어요`)
    : mark ? "수락한 뒤에 보고 내용이 바뀌어 지금은 반영하지 않아요. 다시 확인해 주세요" : `아직 수락 전이라 반영하지 않아요. 제안 점수: ${sign(plan)}`;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-[#E8C86A] bg-[#FFF8E1] px-3 py-2 text-[15px]">
      <b className="text-[#5E4500]">근태확인 점수</b><span className={same && mark!.state === "ok" ? "text-[#0B6B4F]" : "text-[#7A5E12]"}>{state}</span>
      {leader && <span className="ml-auto flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1"><input type="number" step={0.5} min={-100} max={100} aria-label="기타 활동 점수" value={points} onChange={e => setPoints(e.target.value)} className="h-9 w-20 rounded-md border border-[#C9A646] bg-white px-2 text-right font-semibold tabular-nums outline-none focus:border-[#0E6B78]" />점</label>
        <button type="button" disabled={busy || !good || unsaved || (same && mark!.state === "ok" && mark!.points === n)} title={unsaved ? "고친 내용을 먼저 저장해 주세요" : undefined} onClick={() => put("ok")} className="rounded-md bg-[#0E6B78] px-4 py-1.5 text-[14px] font-semibold text-white hover:bg-[#0B5862] disabled:opacity-40">{same && mark!.state === "ok" ? "점수 고치기" : "수락"}</button>
        {!(same && mark!.state === "no") && <button type="button" disabled={busy || unsaved} onClick={() => put("no")} className="rounded-md border border-[#C9A646] bg-white px-3 py-1.5 text-[14px] text-[#5E4500] hover:border-[#5E4500] disabled:opacity-40">반영 안 함</button>}
        {same && <button type="button" disabled={busy} onClick={() => put(null)} className="text-[14px] text-[#5B7180] underline underline-offset-2">수락 전으로</button>}
      </span>}
      {error && <span role="alert" className="basis-full text-[14px] text-[#A42A22]">{error}</span>}
    </div>
  );
}
