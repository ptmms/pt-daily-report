import { type ReactNode, useState } from "react";
import { type Period, SPAN_PERIODS, addDays, dateKo, periodRange, shiftSpan, spanOf } from "../domain";
import { useSession } from "../lib/session";
import { useCap } from "../lib/xl/cap";
import { inputCls } from "./fields";

const btn = "h-9 rounded-md border border-[#C9D6DE] bg-white px-3 text-[14px] font-medium hover:border-[#0E6B78]";

/**
 * 부도율관리·현황판·통계·분석이 같이 쓰는 기간.
 * 날짜를 고르지 않으면 오늘이 든 주(월~일)·달·분기·해이고, 날짜를 고르면 그날부터 7일·한 달·석 달·1년이다.
 * 「오늘까지」는 고른 날짜를 그대로 두고 끝만 오늘로 바꾼다.
 */
export function usePeriod(first: Period = "month", days = 30, date = "", /** 엑셀에 옮기려고 정해진 기간만 그릴 때 */ fixed?: { from: string; to: string }) {
  const { today } = useSession();
  const [period, setPeriod] = useState<Period>(first);
  // date: 날짜 칸, picked: 직접 고른 날짜인가(아니면 달력의 주·달·분기·해), open: 끝을 오늘로
  const [at, setAt] = useState({ date, picked: !!date, open: false });
  const [custom, setCustom] = useState({ from: addDays(today, 1 - days), to: today });
  const base = at.date || today, open = at.open && at.picked && base <= today && period !== "custom";
  const [from, to]: [string, string] = fixed ? [fixed.from, fixed.to] : open ? [base, today] : at.picked ? spanOf(period, base, custom.from, custom.to) : periodRange(period, base, custom.from, custom.to);
  return {
    period, base, picked: at.picked, open, custom, setCustom, from, to,
    /** 앞 기간을 셈할 때의 단위. 끝을 오늘로 바꾼 기간은 직접 정한 기간처럼 같은 길이로 견준다. */
    unit: open || fixed ? "custom" as const : period,
    /** 고른 날짜는 그대로 두고, 고르지 않았으면 오늘로 돌아온다. */
    choose: (k: Period) => { setPeriod(k); setAt(a => (a.picked ? { ...a, open: false } : { date: "", picked: false, open: false })); },
    pick: (d: string) => setAt({ date: d, picked: true, open: false }),
    move: (dir: 1 | -1) => setAt({ date: shiftSpan(period, base, dir), picked: at.picked, open: false }),
    toToday: () => setAt({ ...at, open: !open }),
    reset: () => setAt({ date: "", picked: false, open: false }),
  };
}
export type PeriodState = ReturnType<typeof usePeriod>;

export default function PeriodPicker({ p, periods = SPAN_PERIODS, onPeriod, small, side }: { /** 같은 줄 끝에 놓을 단추 */ side?: ReactNode; p: PeriodState; periods?: [Period, string][]; onPeriod?: () => void; small?: boolean }) {
  const { period, base, custom } = p, ok = (v: string) => /^20\d\d-/.test(v), today = useSession().today, cap = useCap();
  if (cap) return <p className="text-[15px] font-semibold text-[#10263A]">{dateKo(p.from)}{p.from !== p.to && ` ~ ${dateKo(p.to)}`}</p>;
  return (
    <div className="inline-grid min-w-0 max-w-full justify-items-start gap-1.5">
    <div data-xl="skip" className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <div role="radiogroup" aria-label="조회 기간" className="inline-flex max-w-full overflow-x-auto rounded-md border border-[#C9D6DE] [&>button]:whitespace-nowrap">
        {periods.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={period === k} onClick={() => { p.choose(k); onPeriod?.(); }}
          className={`border-l border-[#C9D6DE] first:border-l-0 ${small ? "px-3 py-1.5 text-[14px]" : "px-3.5 py-2 text-[15px]"} ${period === k ? "bg-[#10263A] font-semibold text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{l}</button>)}
      </div>
      {period === "custom" ? (
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <input type="date" aria-label="시작일" value={custom.from} onChange={e => ok(e.target.value) && p.setCustom({ ...custom, from: e.target.value })} className={inputCls} />~
          <input type="date" aria-label="종료일" value={custom.to} onChange={e => ok(e.target.value) && p.setCustom({ ...custom, to: e.target.value })} className={inputCls} />
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" aria-label="이전" onClick={() => p.move(-1)} className={btn}>‹</button>
          <input type="date" aria-label="기준 날짜" title="날짜를 고르면 그날부터 고른 기간만큼 보여요" value={base} onChange={e => ok(e.target.value) && p.pick(e.target.value)} className={inputCls} />
          <button type="button" aria-label="다음" onClick={() => p.move(1)} className={btn}>›</button>
          {p.picked && period !== "day" && base < today && <button type="button" aria-pressed={p.open} onClick={p.toToday} title={p.open ? "고른 기간만큼 다시 보여요" : "고른 날짜부터 오늘까지 보여요"} className={`${btn} ${p.open ? "!border-[#0E6B78] !bg-[#E3F0F2] text-[#0B5862]" : ""}`}>오늘까지</button>}
          {(p.picked || base !== today) && <button type="button" onClick={p.reset} title="오늘이 든 기간으로 돌아가요" className={btn}>오늘</button>}
        </div>
      )}
      {side}
    </div>
      <p aria-live="polite" aria-label="보고 있는 기간" className="pl-0.5 text-left text-[15px] font-semibold text-[#10263A] [word-break:keep-all]">{dateKo(p.from)}{p.from !== p.to && ` ~ ${dateKo(p.to)}`}</p>
    </div>
  );
}
