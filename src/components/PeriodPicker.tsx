import { useState } from "react";
import { type Period, SPAN_PERIODS, addDays, dateKo, shiftSpan, spanBase, spanOf } from "../domain";
import { useSession } from "../lib/session";
import { inputCls } from "./fields";

const btn = "h-9 rounded-md border border-[#C9D6DE] bg-white px-3 text-[14px] font-medium hover:border-[#0E6B78]";

/**
 * 부도율관리·통계·분석이 같이 쓰는 기간. 고른 날부터 1주일, 1개월, 3개월(년간은 1년)이다.
 * 날짜를 고르기 전에는 오늘 끝나는 기간을 보이고, 고른 날짜는 단위를 바꿔도 그대로 둔다.
 */
export function usePeriod(days = 30) {
  const { today } = useSession();
  const [period, setPeriod] = useState<Period>("month");
  const [picked, setPicked] = useState("");
  const [custom, setCustom] = useState({ from: addDays(today, 1 - days), to: today });
  // 현재까지는 늘 올해 1월 1일부터 오늘까지다.
  const base = period === "ytd" ? today : picked || spanBase(period, today);
  const [from, to] = spanOf(period, base, custom.from, custom.to);
  return { period, setPeriod, picked, setPicked, custom, setCustom, base, from, to };
}

export default function PeriodPicker({ p, periods = SPAN_PERIODS }: { p: ReturnType<typeof usePeriod>; periods?: [Period, string][] }) {
  const { period, base, custom } = p, ok = (v: string) => /^20\d\d-/.test(v);
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <div role="radiogroup" aria-label="조회 기간" className="inline-flex max-w-full overflow-x-auto rounded-md border border-[#C9D6DE] [&>button]:whitespace-nowrap">
        {periods.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={period === k} onClick={() => p.setPeriod(k)}
          className={`border-l border-[#C9D6DE] px-3.5 py-2 text-[15px] first:border-l-0 ${period === k ? "bg-[#10263A] font-semibold text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{l}</button>)}
      </div>
      {period === "ytd" ? null : period === "custom" ? (
        <div className="flex items-center gap-2">
          <input type="date" aria-label="시작일" value={custom.from} onChange={e => ok(e.target.value) && p.setCustom({ ...custom, from: e.target.value })} className={inputCls} />~
          <input type="date" aria-label="종료일" value={custom.to} onChange={e => ok(e.target.value) && p.setCustom({ ...custom, to: e.target.value })} className={inputCls} />
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" aria-label="이전" onClick={() => p.setPicked(shiftSpan(period, base, -1))} className={btn}>‹</button>
          <input type="date" aria-label="기준 날짜" title="이 날부터 고른 기간만큼 보여요" value={base} onChange={e => ok(e.target.value) && p.setPicked(e.target.value)} className={inputCls} />
          <button type="button" aria-label="다음" onClick={() => p.setPicked(shiftSpan(period, base, 1))} className={btn}>›</button>
          {period !== "day" && <span className="whitespace-nowrap text-[14px] text-[#5B7180]">부터 <b className="font-semibold text-[#10263A]">{dateKo(p.to)}</b>까지</span>}
          {p.picked && <button type="button" onClick={() => p.setPicked("")} title="날짜 고른 것을 풀고, 오늘까지의 기간을 보여요" className={btn}>오늘까지</button>}
        </div>
      )}
    </div>
  );
}
