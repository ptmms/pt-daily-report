import { type ReactNode, useState } from "react";
import type { Plan } from "../lib/excelPlan";

export const excelBtn = "h-9 rounded-md border border-[#C9D6DE] bg-white px-3 text-[14px] font-medium hover:border-[#0E6B78] disabled:opacity-50";
const TONE = { 추가: "text-[#0B6B4F]", 수정: "text-[#A86A00]", 삭제: "text-[#A42A22]" } as const;
const some = (l: string[], n: number) => `${l.slice(0, n).join(", ")}${l.length > n ? ` 외 ${l.length - n}건` : ""}`;

/** 올리기 전에 달라지는 것을 보여 준다. 여러 메뉴를 한꺼번에 올리면 메뉴마다 뺄 수 있다. */
export function PlanView({ plans, busy, onCancel, onApply }: { plans: Plan[]; busy: boolean; onCancel: () => void; onApply: (chosen: Plan[]) => void }) {
  const [off, setOff] = useState<string[]>(() => plans.filter(p => p.off).map(p => p.title)), many = plans.length > 1;
  const chosen = plans.filter(p => p.lines.length && !off.includes(p.title)), total = chosen.reduce((n, p) => n + p.lines.length, 0);
  return (
    <section data-xl="skip" aria-label="올릴 내용 확인" className="grid w-full gap-2.5 rounded-md border border-[#C9D6DE] bg-white p-3 text-[14px]">
      {plans.map(p => (
        <div key={p.title} className={many ? "border-b border-[#EEF2F4] pb-2.5" : ""}>
          <div className="flex flex-wrap items-baseline gap-x-3">
            {many && p.lines.length > 0 ? <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={!off.includes(p.title)} onChange={() => setOff(o => (o.includes(p.title) ? o.filter(x => x !== p.title) : [...o, p.title]))} className="h-4 w-4 accent-[#0E6B78]" />{p.title}</label> : <b className="font-semibold">{p.title}</b>}
            <span>{p.lines.length ? `지금과 다른 ${p.lines.length}건을 바꿔요 (${(["추가", "수정", "삭제"] as const).flatMap(k => { const n = p.lines.filter(l => l.kind === k).length; return n ? [`${k} ${n}건`] : []; }).join(", ")})` : "바꿀 내용이 없어요"}</span>
            {p.same > 0 && <span className="text-[#5B7180]">똑같은 {p.same}건은 그대로 둬요</span>}
          </div>
          {p.note && p.lines.length > 0 && <p className="mt-0.5 text-[#5B7180] [word-break:keep-all]">{p.note}</p>}
          {p.lines.length > 0 && (
            <ul className="mt-1.5 grid max-h-52 gap-x-4 overflow-y-auto rounded border border-[#DCE5EA] p-2 sm:grid-cols-2">
              {p.lines.slice(0, 300).map((l, i) => <li key={i} className="[overflow-wrap:anywhere]"><b className={TONE[l.kind]}>{l.kind}</b> {l.text}</li>)}
              {p.lines.length > 300 && <li className="text-[#5B7180]">외 {p.lines.length - 300}건</li>}
            </ul>
          )}
          {p.skipped.length > 0 && <p className="mt-1.5 text-[#A86A00]">고칠 권한이 없어 건너뛰어요: {some(p.skipped, 20)}</p>}
          {p.problems.length > 0 && <div className="mt-1.5 text-[#A42A22]"><p className="font-semibold">반영하지 못하는 내용이 있어요</p><ul className="list-disc pl-5">{p.problems.slice(0, 30).map((x, i) => <li key={i}>{x}</li>)}{p.problems.length > 30 && <li>외 {p.problems.length - 30}건</li>}</ul></div>}
        </div>
      ))}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} disabled={busy} className={excelBtn}>취소</button>
        <button type="button" onClick={() => onApply(chosen)} disabled={busy || !total} className="h-9 rounded-md bg-[#0E6B78] px-4 font-semibold text-white disabled:opacity-50">{busy ? "반영하는 중…" : "이대로 반영하기"}</button>
      </div>
    </section>
  );
}

/** 고른 메뉴를 차례로 저장한다. 한 메뉴가 막혀도 나머지는 이어서 하고, 막힌 까닭을 모아 돌려준다. */
export async function applyPlans(plans: Plan[]) {
  const ok: string[] = [], failed: string[] = [];
  for (const p of plans) { try { ok.push(await p.save()); } catch (e) { failed.push(plans.length > 1 ? `${p.title}: ${(e as Error).message}` : (e as Error).message); } }
  return { ok: ok.join(". "), error: failed.join(" / ") };
}

/** 메뉴마다의 「엑셀 내려받기·엑셀 올리기·빈양식」 단추. up 과 blank 는 없으면 단추를 빼고, 올리면 달라지는 것을 먼저 보여 준다. */
export default function ExcelBar({ down, up, blank, onSaved, side, disabled, className = "", wait = "" }: {
  down: () => Promise<void>; up?: (file: File) => Promise<Plan | Plan[]>; blank?: () => Promise<void>; onSaved?: () => void; /** 단추 앞에 놓을 것 */ side?: ReactNode; disabled?: boolean; className?: string; /** 내려받는 동안의 안내 */ wait?: string;
}) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [plan, setPlan] = useState<Plan[] | null>(null);
  const run = async (what: string, fn: () => Promise<string | void>) => {
    setBusy(what); setMsg({});
    try { const ok = await fn(); if (ok) setMsg({ ok }); } catch (e) { setMsg({ error: (e as Error).message }); } finally { setBusy(""); }
  };
  const pick = (file?: File) => { if (file && up) run("read", async () => { setPlan(null); setPlan([await up(file)].flat()); }); };
  const apply = (chosen: Plan[]) => run("up", async () => { const r = await applyPlans(chosen); setPlan(null); onSaved?.(); if (r.error) throw new Error(r.error); return r.ok; });
  return (<>
    <div data-xl="skip" className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {busy === "down" && wait ? <span role="status" className="text-[14px] text-[#5B7180]">{wait}</span> : (msg.ok || msg.error) && <span role={msg.error ? "alert" : "status"} className={`text-[14px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok}</span>}
      {side}
      <button type="button" onClick={() => run("down", async () => { await down(); return "엑셀 파일을 내려받았어요"; })} disabled={!!busy || disabled} className={`${excelBtn} border-[#0E6B78] text-[#0B5862]`}>{busy === "down" ? "만드는 중…" : "엑셀 내려받기"}</button>
      {up && <label className={`${excelBtn} inline-flex cursor-pointer items-center focus-within:outline-2 focus-within:outline-[#0E6B78]`}>
        {busy === "read" ? "읽는 중…" : "엑셀 올리기"}
        <input type="file" accept=".xlsx" disabled={!!busy} className="sr-only" onChange={e => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      </label>}
      {blank && <button type="button" onClick={() => run("blank", async () => { await blank(); return "빈양식을 내려받았어요"; })} disabled={!!busy} title="칸 이름과 적는 법만 든 파일이에요. 채워서 「엑셀 올리기」로 올려요" className={excelBtn}>빈양식</button>}
    </div>
    {plan && <PlanView plans={plan} busy={busy === "up"} onCancel={() => setPlan(null)} onApply={apply} />}
  </>);
}
