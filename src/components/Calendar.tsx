import type { ReactNode } from "react";
import { WEEKDAYS, monthGrid, shiftBase } from "../domain";

const nav = "grid h-9 min-w-9 place-items-center rounded-md border border-[#C9D6DE] bg-white px-2.5 text-[15px] text-[#3B5566] hover:border-[#0E6B78]";
const dayColor = (i: number) => (i === 0 ? "text-[#C0392B]" : i === 6 ? "text-[#2D5596]" : "text-[#3B5566]");

/** 한 달 달력(휴가, 팀장일지). 날짜 칸을 누르면 onPick, 칸 안의 내용은 children 이 그린다. */
export default function Calendar({ month, onMonth, today, from, to, onPick, children, extra }: {
  month: string; onMonth: (m: string) => void; today: string;
  /** 고른 날짜(하루면 from = to) */
  from?: string; to?: string;
  onPick: (date: string) => void; children: (date: string) => ReactNode; extra?: ReactNode;
}) {
  const days = monthGrid(month), go = (n: 1 | -1) => onMonth(shiftBase("month", `${month}-01`, n).slice(0, 7));
  return (
    <section aria-label="달력" className="rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA] sm:p-5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" aria-label="이전 달" onClick={() => go(-1)} className={nav}>‹</button>
        <h2 aria-live="polite" className="min-w-36 text-center text-[21px] font-bold tabular-nums tracking-[-0.02em]">{Number(month.slice(0, 4))}년 {Number(month.slice(5))}월</h2>
        <button type="button" aria-label="다음 달" onClick={() => go(1)} className={nav}>›</button>
        <button type="button" onClick={() => onMonth(today.slice(0, 7))} disabled={month === today.slice(0, 7)} className={`${nav} disabled:opacity-40`}>이번 달</button>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-[14px] text-[#5B7180]">{extra}</div>
      </div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[42rem] grid-cols-7 border-l border-t border-[#E3EAEE]">
          {WEEKDAYS.map((w, i) => <div key={w} className={`border-b border-r border-[#E3EAEE] bg-[#F7FAFB] py-1.5 text-center text-[14px] font-semibold ${dayColor(i)}`}>{w}</div>)}
          {days.map((d, i) => {
            const inMonth = d.startsWith(month), on = !!from && from <= d && d <= (to || from), now = d === today;
            return (
              // 칸 전체를 눌러도 되고, 키보드로는 날짜 숫자 버튼을 쓴다.
              <div key={d} data-date={d} onClick={() => onPick(d)}
                className={`flex min-h-[6.5rem] cursor-pointer flex-col gap-1 border-b border-r border-[#E3EAEE] p-1.5 transition-colors ${on ? "bg-[#E3F3F5] shadow-[inset_0_0_0_2px_#0E6B78]" : inMonth ? "bg-white hover:bg-[#F4F9FA]" : "bg-[#FAFBFC] hover:bg-[#F4F9FA]"}`}>
                <button type="button" aria-label={`${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 (${WEEKDAYS[i % 7]}) 고르기`} aria-pressed={on} aria-current={now ? "date" : undefined}
                  onClick={e => { e.stopPropagation(); onPick(d); }}
                  className={`grid h-7 min-w-7 place-items-center self-start rounded-full px-1 text-[15px] font-semibold tabular-nums ${now ? "bg-[#0E6B78] text-white" : dayColor(i % 7)} ${inMonth ? "" : "opacity-45"}`}>{Number(d.slice(8))}</button>
                <div className={inMonth ? "" : "opacity-55"}>{children(d)}</div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
