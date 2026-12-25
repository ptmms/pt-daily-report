import { useMemo, useState } from "react";
import { NavLink, Outlet, useOutletContext } from "react-router";
import ExcelTools from "../../components/ExcelTools";
import PeriodPicker, { type PeriodState, usePeriod } from "../../components/PeriodPicker";
import { type Config, type Member, dateKo } from "../../domain";
import { type RangeData, dayIndex, reportingMembers, useRange } from "../../lib/adminData";
import { datesOf, prevRange } from "../../lib/analysis";
import { useSession } from "../../lib/session";

export type Ctx = {
  ready: boolean; error: string; cfg: Config; members: Member[]; data: RangeData | null;
  cur: { idx: ReturnType<typeof dayIndex>; dates: string[]; from: string; to: string };
  /** 전년과 비교를 켰는가, 비교 기간을 부르는 말, 기간이 아직 안 끝났는가 */
  yearly: boolean; was: string; unfinished: boolean;
  /** 기타 활동 칸은 기간을 따로 고른다. */
  act: { span: PeriodState; data: RangeData | null; error: string };
  prev: { idx: ReturnType<typeof dayIndex>; dates: string[]; from: string; to: string } | null;
};
export const useAnalysis = () => useOutletContext<Ctx>();

const tab = ({ isActive }: { isActive: boolean }) =>
  `-mb-px shrink-0 whitespace-nowrap border-b-[3px] px-4 py-2.5 text-[16px] font-semibold ${isActive ? "border-[#0E6B78] text-[#10263A]" : "border-transparent text-[#6B8392] hover:text-[#10263A]"}`;

export default function AnalysisLayout() {
  const { today, admin, can } = useSession();
  const span = usePeriod("month", 30), { unit, from, to } = span;
  const [yearly, setYearly] = useState(false);
  const [pf, pt] = prevRange(unit, from, to, yearly);
  const cur = useRange(from, to);
  const prev = useRange(pf, pt);
  const actSpan = usePeriod("month", 30), act = useRange(actSpan.from, actSpan.to);

  const ctx = useMemo<Omit<Ctx, "act"> | null>(() => {
    if (!cur.data) return null;
    const members = reportingMembers(cur.data.members, cur.data.reports);
    return {
      yearly, was: yearly ? "작년 같은 기간" : "지난 기간", unfinished: to > today,
      ready: true, error: cur.error, cfg: cur.data.config, members, data: cur.data,
      cur: { idx: dayIndex(cur.data, from === to), dates: datesOf(from, to), from, to },
      prev: prev.data ? { idx: dayIndex(prev.data, pf === pt), dates: datesOf(pf, pt), from: pf, to: pt } : null,
    };
  }, [cur.data, cur.error, prev.data, from, to, pf, pt, yearly, today]);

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
            비교하는 기간: {dateKo(pf)}{pf !== pt && ` ~ ${dateKo(pt)}`}
          </p>
        </div>
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <PeriodPicker p={span} />
          <button type="button" aria-pressed={yearly} onClick={() => setYearly(y => !y)} title={yearly ? "바로 앞 기간과 비교하기" : "작년 같은 기간과 비교하기"}
            className={`rounded-md border px-3.5 py-2 text-[15px] font-semibold ${yearly ? "border-[#B7791F] bg-[#B7791F] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#B7791F]"}`}>{yearly ? "✓ 전년과 비교" : "전년과 비교"}</button>
        </div>
      </div>
      <nav aria-label="분석 종류" className="mt-4 flex gap-1 overflow-x-auto border-b border-[#DCE5EA]">
        <NavLink to="/admin/analysis" end className={tab}>물리치료팀 분석</NavLink>
        <NavLink to="/admin/analysis/part" className={tab}>치료실별 분석</NavLink>
        <NavLink to="/admin/analysis/person" className={tab}>개인별 분석</NavLink>
      </nav>
      {can("excel") && ctx && <div className="mt-3"><ExcelTools from={from} to={to} canUpload={admin} make={make} disabled={!ready} onImported={() => { cur.reload(); prev.reload(); act.reload(); }} /></div>}
      {cur.error && !cur.data && <p className="mt-4 text-[#A42A22]">{cur.error}</p>}
      {!ctx ? <div className="mt-5 h-[480px] animate-pulse rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]" /> : <div className="mt-5"><Outlet context={{ ...ctx, act: { span: actSpan, data: act.data, error: act.error } } satisfies Ctx} /></div>}
    </main>
  );
}
