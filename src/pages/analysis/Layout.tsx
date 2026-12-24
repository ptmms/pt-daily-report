import { useMemo, useState } from "react";
import { NavLink, Outlet, useOutletContext } from "react-router";
import ExcelTools from "../../components/ExcelTools";
import { inputCls } from "../../components/fields";
import { type Config, type Member, ANALYSIS_PERIODS, type Period, addDays, dateKo, periodRange, shiftBase } from "../../domain";
import { type RangeData, dayIndex, reportingMembers, useRange } from "../../lib/adminData";
import { datesOf, prevRange } from "../../lib/analysis";
import { useSession } from "../../lib/session";

export type Ctx = {
  ready: boolean; error: string; cfg: Config; members: Member[]; data: RangeData | null;
  cur: { idx: ReturnType<typeof dayIndex>; dates: string[]; from: string; to: string };
  /** 전년과 비교를 켰는가, 비교 기간을 부르는 말, 기간이 아직 안 끝났는가 */
  yearly: boolean; was: string; unfinished: boolean;
  prev: { idx: ReturnType<typeof dayIndex>; dates: string[]; from: string; to: string } | null;
};
export const useAnalysis = () => useOutletContext<Ctx>();

const seg = (on: boolean) => `border-l border-[#C9D6DE] px-3.5 py-2 text-[15px] font-medium first:border-l-0 ${on ? "bg-[#10263A] text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`;
const tab = ({ isActive }: { isActive: boolean }) =>
  `-mb-px shrink-0 whitespace-nowrap border-b-[3px] px-4 py-2.5 text-[16px] font-semibold ${isActive ? "border-[#0E6B78] text-[#10263A]" : "border-transparent text-[#6B8392] hover:text-[#10263A]"}`;

export default function AnalysisLayout() {
  const { today, admin, can } = useSession();
  const [period, setPeriod] = useState<Period>("month");
  const [picked, setBase] = useState(today);
  const [yearly, setYearly] = useState(false);
  // 현재까지는 늘 올해 1월 1일부터 오늘까지다.
  const base = period === "ytd" ? today : picked;
  const [custom, setCustom] = useState({ from: addDays(today, -29), to: today });
  const [from, to] = periodRange(period, base, custom.from, custom.to);
  const [pf, pt] = prevRange(period, base, from, to, yearly);
  const cur = useRange(from, to);
  const prev = useRange(pf, pt);

  const ctx = useMemo<Ctx | null>(() => {
    if (!cur.data) return null;
    const members = reportingMembers(cur.data.members, cur.data.reports);
    return {
      yearly, was: yearly || period === "ytd" ? "작년 같은 기간" : "지난 기간", unfinished: to > today,
      ready: true, error: cur.error, cfg: cur.data.config, members, data: cur.data,
      cur: { idx: dayIndex(cur.data, from === to), dates: datesOf(from, to), from, to },
      prev: prev.data ? { idx: dayIndex(prev.data, pf === pt), dates: datesOf(pf, pt), from: pf, to: pt } : null,
    };
  }, [cur.data, cur.error, prev.data, from, to, pf, pt, yearly, period, today]);

  // 세 가지 분석을 모두 담은 엑셀. 비교 기간까지 다 읽은 뒤에만 만든다.
  const ready = !!ctx?.prev && cur.data?.version !== undefined && !cur.stale && !prev.stale;
  const make = async () => {
    if (!ctx) return;
    const x = await import("../../lib/excelAnalysis");
    x.downloadAnalysis(ctx, today);
  };

  return (
    <main className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div>
          <h1 className="text-[26px] font-bold tracking-[-0.02em]">분석</h1>
          <p className="mt-0.5 text-[15px] text-[#5B7180]">
            {dateKo(from)}{from !== to && ` ~ ${dateKo(to)}`} <span className="text-[#8A9BA6]">· 비교: {dateKo(pf)}{pf !== pt && ` ~ ${dateKo(pt)}`}</span>
          </p>
        </div>
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <div className="inline-flex max-w-full overflow-x-auto rounded-md border border-[#C9D6DE] [&>button]:whitespace-nowrap">
            {ANALYSIS_PERIODS.map(([k, l]) => <button key={k} onClick={() => setPeriod(k)} className={seg(period === k)}>{l}</button>)}
          </div>
          <button type="button" aria-pressed={yearly} onClick={() => setYearly(y => !y)} title={yearly ? "바로 앞 기간과 비교하기" : "작년 같은 기간과 비교하기"}
            className={`rounded-md border px-3.5 py-2 text-[15px] font-semibold ${yearly ? "border-[#B7791F] bg-[#B7791F] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#B7791F]"}`}>{yearly ? "✓ 전년과 비교" : "전년과 비교"}</button>
          {period === "ytd" ? null : period === "custom" ? (
            <div className="flex items-center gap-2">
              <input type="date" aria-label="시작일" value={custom.from} onChange={e => e.target.value && setCustom({ ...custom, from: e.target.value })} className={inputCls} />~
              <input type="date" aria-label="종료일" value={custom.to} onChange={e => e.target.value && setCustom({ ...custom, to: e.target.value })} className={inputCls} />
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button onClick={() => setBase(shiftBase(period, base, -1))} className="rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1.5" aria-label="이전">‹</button>
              <input type="date" aria-label="기준 날짜" value={base} onChange={e => e.target.value && setBase(e.target.value)} className={inputCls} />
              <button onClick={() => setBase(shiftBase(period, base, 1))} className="rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1.5" aria-label="다음">›</button>
            </div>
          )}
        </div>
      </div>
      <nav aria-label="분석 종류" className="mt-4 flex gap-1 overflow-x-auto border-b border-[#DCE5EA]">
        <NavLink to="/admin/analysis" end className={tab}>물리치료팀 분석</NavLink>
        <NavLink to="/admin/analysis/part" className={tab}>치료실별 분석</NavLink>
        <NavLink to="/admin/analysis/person" className={tab}>개인별 분석</NavLink>
      </nav>
      {can("excel") && ctx && <div className="mt-3"><ExcelTools from={from} to={to} canUpload={admin} make={make} disabled={!ready} onImported={() => { cur.reload(); prev.reload(); }} /></div>}
      {cur.error && !cur.data && <p className="mt-4 text-[#A42A22]">{cur.error}</p>}
      {!ctx ? <div className="mt-5 h-[480px] animate-pulse rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]" /> : <div className="mt-5"><Outlet context={ctx} /></div>}
    </main>
  );
}
