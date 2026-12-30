import { useEffect, useRef, useState } from "react";
import { type Config, FILL_KEYS, type Member, isDoer, itemLabel, num } from "../domain";

const ROWS: [string, string, string, string][] = [
  ["가 선생님", "맡음", "5건", "5건 (평균보다 많아 그대로)"],
  ["나 선생님", "맡음", "3건", "3건"],
  ["다 선생님", "맡음", "1건", "3건 (평균까지 올림)"],
  ["라 선생님", "맡지 않음", "—", "3건 (평균을 받음)"],
  ["마 선생님", "맡음, 휴가", "—", "그날은 계산에서 뺌"],
];

/** 업무자동화·점심시간 치료의 점수 기준을 예로 풀어 쓴 설명. 설정과 현황판이 같이 쓴다. */
export default function FillRule({ config, members }: { config: Config; members?: Member[] }) {
  const items = FILL_KEYS.filter(k => !config.hidden.includes(k)), who = (k: (typeof FILL_KEYS)[number]) => (members ?? []).filter(m => m.active !== 0 && isDoer(config, k, m)).map(m => m.name).join(", ");
  return (
    <div className="grid gap-3 text-[15px] leading-relaxed [word-break:keep-all]">
      <ol className="grid list-decimal gap-1 pl-5">
        <li><b>그날의 평균</b> = 맡은 사람들이 한 건수의 합 ÷ 그날 일한 맡은 사람 수. 휴가인 사람은 빼고, 보고를 안 낸 사람은 0건으로 넣어요.</li>
        <li><b>맡은 사람</b>은 마감 보고를 내면 적은 건수대로 받아요. 평균보다 적으면 평균까지 올려 줘요.</li>
        <li><b>맡은 사람이 마감 보고를 안 내면</b> 0점이에요(업무자동화 3D·TETRAX).</li>
        <li><b>점심시간 치료</b>는 마감 보고에서 「당일근무」를 고른 사람만 그날 맡은 사람으로 세요. 환자를 적으면 저절로 골라져요. 고르지 않은 사람은 설정에서 맡은 사람이어도 근무하지 않은 날이라, 나누는 수에서 빼고 평균을 줘요.</li>
        <li><b>맡지 않은 사람</b>은 그날의 평균을 받아요. 휴가인 날은 받지 않아요.</li>
        <li>맡은 사람 가운데 <b>아무도 보고하지 않은 날</b>은 평균이 없어서 아무도 점수를 받지 않아요. 주말과 공휴일에도 평균을 내지 않아요.</li>
        <li><b>주간·월간·분기별·년간·기간별</b>은 하루 점수를 더해 일한 날로 나눈 하루 평균이에요. 총 평가 점수와 누적점수에는 휴가인 날도 본인의 하루 평균만큼 넣어서, 휴가를 써도 불리하지 않아요.</li>
      </ol>
      <div className="overflow-x-auto rounded-md border border-[#DCE5EA]">
        <table className="w-full min-w-[420px] border-collapse text-[14px]">
          <caption className="bg-[#F5F8FA] px-3 py-1.5 text-left font-semibold">예: 세 사람이 5건, 3건, 1건을 한 날의 평균은 9 ÷ 3 = 3건</caption>
          <thead><tr className="border-t border-[#DCE5EA] text-left text-[#5B7180]">{["누가", "구분", "적은 건수", "점수에 들어가는 건수"].map(t => <th key={t} className="px-3 py-1 font-medium">{t}</th>)}</tr></thead>
          <tbody>{ROWS.map(r => <tr key={r[0]} className="border-t border-[#EEF2F4]">{r.map((t, i) => <td key={i} className={`px-3 py-1 ${i === 3 ? "font-semibold" : ""}`}>{t}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p className="text-[14px] text-[#5B7180]">점수 = 위의 건수 × 항목 점수{items.length ? ` (지금 ${items.map(k => `${itemLabel(config, k)} ${num(config.weights[k])}점`).join(", ")})` : ""}. 통계의 건수에는 보고에 적은 값만 나오고, 평균은 점수에만 들어가요.</p>
      {members && <ul className="grid gap-0.5 text-[14px]">{items.map(k => <li key={k}><b>{itemLabel(config, k)}</b> 맡은 사람{k === "lunch" && "(평소)"}: {config.roomFill[k] ? who(k) || "고른 사람이 없어요" : "평균을 쓰지 않아요(미반영)"}</li>)}</ul>}
    </div>
  );
}

/** 현황판의 「점수 기준」 버튼과 창 */
export function FillRuleButton({ config, members, canSet }: { config: Config; members: Member[]; canSet?: boolean }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open) box.current?.showModal(); }, [open]);
  return (
    <>
      <button type="button" data-xl="skip" aria-haspopup="dialog" onClick={() => setOpen(true)} title="업무자동화와 점심시간 치료의 점수를 어떻게 매기는지 설명해요" className="rounded-md border border-[#C9BCE3] bg-white px-2.5 py-0.5 text-[14px] font-semibold text-[#5B3F8C] hover:border-[#5B3F8C]">점수 기준</button>
      {open && (
        <dialog ref={box} data-xl="skip" aria-label="점수 기준" onClose={() => setOpen(false)} onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
          className="m-auto max-h-[88vh] w-[min(680px,calc(100vw-24px))] rounded-xl bg-white p-0 text-[#10263A] shadow-2xl backdrop:bg-[#10263A]/45">
          <div className="p-5">
            <div className="mb-3 flex items-center gap-3"><h2 className="text-[19px] font-bold">업무자동화·점심시간 치료 점수 기준</h2>
              <button type="button" onClick={() => box.current?.close()} className="ml-auto rounded-md border border-[#C9D6DE] px-3 py-1 text-[14px]">닫기</button></div>
            <FillRule config={config} members={members} />
            {canSet && <p className="mt-3 text-[14px] text-[#5B7180]">맡은 사람은 설정의 「항목별 평가 점수」에서 골라요.</p>}
          </div>
        </dialog>
      )}
    </>
  );
}
