import { useEffect, useMemo, useState } from "react";
import { type Member, datesBetween, num } from "../domain";
import { holidayOf } from "../holidays";
import { api } from "../lib/api";

type Item = { type: string; member_id: number; start_date: string; end_date: string };
/** 휴가로 세는 날인가. 주말과 공휴일은 쉬는 날이라 세지 않는다. */
const workday = (d: string) => { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); return w > 0 && w < 6 && !holidayOf(d); };

/** 올해 휴가 소진율. 처음에는 오늘까지 쓴 것만, 「예정일 포함」을 누르면 올해 안에 넣어 둔 휴가까지 센다. */
export default function LeaveUsage({ rows, people, today, colorOf }: { rows: Item[]; people: Pick<Member, "id" | "name">[]; today: string; colorOf: (id: number) => string }) {
  const [totals, setTotals] = useState<Record<string, number> | null>(null);
  const [planned, setPlanned] = useState(false);
  useEffect(() => {
    let live = true;
    api<{ totals: Record<string, number> }>("/api/leaves/totals").then(r => live && setTotals(r.totals)).catch(() => live && setTotals({}));
    return () => { live = false; };
  }, []);
  const year = today.slice(0, 4), until = planned ? `${year}-12-31` : today;
  const used = useMemo(() => {
    const out = new Map<number, number>(), from = `${year}-01-01`;
    for (const r of rows) {
      if ((r.type !== "leave" && r.type !== "half") || r.start_date > until || r.end_date < from) continue;
      const days = datesBetween(r.start_date < from ? from : r.start_date, r.end_date > until ? until : r.end_date).filter(workday).length;
      out.set(r.member_id, (out.get(r.member_id) ?? 0) + days * (r.type === "half" ? 0.5 : 1));
    }
    return out;
  }, [rows, year, until]);
  if (!totals) return null;
  return (
    <section aria-label="휴가 소진율" className="rounded-lg bg-white p-3 shadow-[0_0_0_1px_#DCE5EA]">
      <h2 className="text-[15px] font-bold" title="반차는 0.5일로 세고, 주말과 공휴일은 세지 않아요">{Number(year)}년 휴가 소진율</h2>
      <button type="button" aria-pressed={planned} onClick={() => setPlanned(p => !p)} title={planned ? "오늘까지 쓴 휴가만 세요" : "올해 안에 넣어 둔 앞으로의 휴가까지 세요"}
        className={`mt-1.5 w-full rounded-md border px-2.5 py-1 text-[14px] font-semibold ${planned ? "border-[#0E6B78] bg-[#0E6B78] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]"}`}>{planned ? "✓ 예정일 포함" : "예정일 포함"}</button>
      <ul className="mt-1.5 grid sm:max-lg:grid-cols-3 sm:max-lg:gap-x-5">
        {people.map(m => {
          const n = used.get(m.id) ?? 0, total = totals[m.id], rate = total ? Math.round((n / total) * 100) : null, over = (rate ?? 0) > 100, color = colorOf(m.id);
          return (
            <li key={m.id} className="border-t border-[#EEF2F4] py-1.5 text-[13px] leading-snug tabular-nums first:border-t-0">
              <p className="flex items-baseline justify-between gap-2">
                <b className="truncate text-[14px]" style={{ color: `color-mix(in srgb, ${color} 82%, black)` }}>{m.name}</b>
                {rate === null ? <span className="text-[#7C93A2]">총 휴가 미입력</span> : <span>소진율 <b className={over ? "text-[#C0352B]" : "text-[#0B5862]"}>{rate}%</b></span>}
              </p>
              <p className="text-[#4C6373]">소진 <b className="text-[#10263A]">{num(n)}</b>{total ? <> / 총 <b className="text-[#10263A]">{num(total)}</b></> : "일"}</p>
              <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-[#EEF2F4]"><i className="block h-full" style={{ width: `${Math.min(100, rate ?? 0)}%`, background: over ? "#C0352B" : color }} /></span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
