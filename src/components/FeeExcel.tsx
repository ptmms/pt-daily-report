import { useState } from "react";
import { type Config, type Fee, feeKey, won } from "../domain";
import type { FeePlan } from "../lib/excelFees";

const excel = () => import("../lib/excelFees");
const btn = "h-9 rounded-md border border-[#C9D6DE] bg-white px-3 text-[14px] font-medium hover:border-[#0E6B78] disabled:opacity-50";

/** 치료항목 수가 엑셀 내보내기·불러오기. 불러오면 달라지는 것을 먼저 보여 주고, 확인하면 화면의 목록에 넣는다(저장은 「설정 저장」). */
const label = (f: Fee) => `${f.group ? `${f.group} ` : ""}${f.name}`;
const rest = (f: Fee) => [f.full, f.code].filter(Boolean).join(" · ");
export default function FeeExcel({ cfg, onApply }: { cfg: Config; onApply: (fees: Fee[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [plan, setPlan] = useState<FeePlan | null>(null);
  const [drop, setDrop] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setMsg({});
    try { await fn(); } catch (e) { setMsg({ error: (e as Error).message }); } finally { setBusy(false); }
  };
  const pick = (file?: File) => { if (file) run(async () => { setPlan(null); setDrop(false); setPlan(await (await excel()).planFees(file, cfg)); }); };
  const n = plan ? plan.added.length + plan.changed.length + (drop ? plan.missing.length : 0) : 0;
  const apply = () => {
    if (!plan) return;
    const gone = new Set(drop ? plan.missing.map(f => feeKey(f.group, f.name)) : []);
    onApply(plan.fees.filter(f => !gone.has(feeKey(f.group, f.name))));
    setPlan(null); setMsg({ ok: `${n}건을 아래 목록에 넣었어요. 「설정 저장」을 눌러야 저장돼요` });
  };
  return (
    <div className="mt-3 grid gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" disabled={busy} onClick={() => run(async () => { (await excel()).downloadFees(cfg); setMsg({ ok: "엑셀 파일을 내려받았어요" }); })} className={`${btn} border-[#0E6B78] text-[#0B5862]`}>엑셀 내보내기</button>
        <label className={`${btn} inline-flex cursor-pointer items-center focus-within:outline-2 focus-within:outline-[#0E6B78]`}>{busy ? "읽는 중…" : "엑셀 불러오기"}
          <input type="file" accept=".xlsx" disabled={busy} className="sr-only" onChange={e => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <span role="status" className={`text-[14px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok}</span>
      </div>
      {plan && (
        <section aria-label="불러올 수가 확인" className="rounded-md border border-[#C9D6DE] bg-[#FAFCFD] p-3 text-[14px]">
          <p className="font-semibold">{n ? `지금 목록과 다른 ${n}건을 바꿔요` : "바꿀 내용이 없어요"}{plan.same > 0 && <span className="ml-2 font-normal text-[#5B7180]">같은 항목 {plan.same}개</span>}</p>
          {(plan.added.length > 0 || plan.changed.length > 0) && (
            <ul className="mt-1.5 grid max-h-60 gap-x-4 overflow-y-auto rounded border border-[#DCE5EA] bg-white p-2 tabular-nums sm:grid-cols-2">
              {plan.changed.map(c => <li key={label(c.to)}><b className="text-[#A86A00]">수정</b> {label(c.to)} {c.from.price === c.to.price ? won(c.to.price) : <>{won(c.from.price)} → <b>{won(c.to.price)}</b></>} <span className="text-[#5B7180]">{rest(c.to)}</span></li>)}
              {plan.added.map(f => <li key={label(f)}><b className="text-[#0B6B4F]">추가</b> {label(f)} <b>{won(f.price)}</b> <span className="text-[#5B7180]">{rest(f)}</span></li>)}
            </ul>
          )}
          {plan.missing.length > 0 && (
            <label className="mt-2 flex items-start gap-2"><input type="checkbox" checked={drop} onChange={e => setDrop(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#A42A22]" />
              <span>파일에 없는 {plan.missing.length}개는 지우기 <span className="text-[#5B7180]">({plan.missing.slice(0, 20).map(label).join(", ")}{plan.missing.length > 20 && " 등"}) 체크하지 않으면 그대로 둬요.</span></span></label>
          )}
          {plan.problems.length > 0 && <div className="mt-2 text-[#A42A22]"><p className="font-semibold">읽지 못한 줄이 있어요</p><ul className="list-disc pl-5">{plan.problems.slice(0, 30).map(p => <li key={p}>{p}</li>)}</ul></div>}
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => setPlan(null)} className={btn}>취소</button>
            <button type="button" onClick={apply} disabled={!n} className="h-9 rounded-md bg-[#0E6B78] px-4 font-semibold text-white disabled:opacity-50">이대로 반영하기</button>
          </div>
        </section>
      )}
    </div>
  );
}
