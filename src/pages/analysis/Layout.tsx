import { type ReactNode, createContext, useContext, useMemo, useState } from "react";
import { NavLink, Outlet } from "react-router";
import ExcelTools from "../../components/ExcelTools";
import { tab } from "../../components/tab";
import PeriodPicker, { type PeriodState, usePeriod } from "../../components/PeriodPicker";
import type { Config, Member } from "../../domain";
import { type RangeData, dayIndex, reportingMembers, useRange } from "../../lib/adminData";
import { datesOf } from "../../lib/analysis";
import { useScreens } from "../../components/Screens";
import Tip from "../../components/Tip";
import { prevRange } from "../../lib/period";
import { useSession } from "../../lib/session";
import type { ExtItem } from "../../lib/ext";
import { useExt } from "../../lib/extData";

export type Ctx = {
  ready: boolean; error: string; cfg: Config; members: Member[]; data: RangeData | null;
  cur: { idx: ReturnType<typeof dayIndex>; dates: string[]; from: string; to: string };
  /** 전년과 비교를 켰는가, 비교 기간을 부르는 말, 기간이 아직 안 끝났는가 */
  yearly: boolean; was: string; unfinished: boolean;
  /** 기타 활동 칸은 기간을 따로 고른다. */
  act: { span: PeriodState; data: RangeData | null; error: string; reload: () => void };
  prev: { idx: ReturnType<typeof dayIndex>; dates: string[]; from: string; to: string } | null;
  /** 총평에 반영하기로 한 외부데이터(통계의 「외부데이터」) */ ext: ExtItem[];
};
const Shared = createContext<Ctx | null>(null);
export const useAnalysis = () => useContext(Shared)!;


/** 분석 화면들이 함께 쓰는 계산. 엑셀 메뉴도 같은 것으로 화면을 그린다. */
export function analysisCtx(data: RangeData, prev: RangeData | null, d: { from: string; to: string; pf: string; pt: string; yearly: boolean; today: string; error?: string; ext?: ExtItem[] }): Omit<Ctx, "act"> {
  const { from, to, pf, pt, yearly, today } = d;
  return {
    ext: d.ext ?? [], yearly, was: yearly ? "작년 같은 기간" : "지난 기간", unfinished: to > today, ready: true, error: d.error ?? "", cfg: data.config, data,
    members: reportingMembers(data.members, data.reports).filter(m => m.role !== "leader" || data.config.leaderOn.analysis),
    cur: { idx: dayIndex(data, from === to), dates: datesOf(from, to), from, to },
    prev: prev ? { idx: dayIndex(prev, pf === pt), dates: datesOf(pf, pt), from: pf, to: pt } : null,
  };
}
/** 정해진 기간의 분석을 엑셀에 옮길 때 쓰는 틀. 기타 활동도 같은 기간으로 보인다. */
export function FixedAnalysis({ ctx, children }: { ctx: Omit<Ctx, "act">; children: ReactNode }) {
  const span = usePeriod("custom", 30, "", ctx.cur);
  return <Shared.Provider value={{ ...ctx, act: { span, data: ctx.data, error: "", reload: () => {} } }}>{children}</Shared.Provider>;
}

export default function AnalysisLayout() {
  const { today, admin, can } = useSession();
  const span = usePeriod("month", 30), { unit, from, to } = span;
  const [yearly, setYearly] = useState(false);
  const [pf, pt] = prevRange(unit, from, to, yearly);
  const cur = useRange(from, to);
  const prev = useRange(pf, pt);
  const actSpan = usePeriod("year", 30), act = useRange(actSpan.from, actSpan.to);

  const ext = useExt(true).items;
  const ctx = useMemo(() => (cur.data ? analysisCtx(cur.data, prev.data, { from, to, pf, pt, yearly, today, error: cur.error, ext: ext ?? [] }) : null), [ext, cur.data, cur.error, prev.data, from, to, pf, pt, yearly, today]);

  const { draw, holder } = useScreens();
  // 모든 분석 화면과 그래프, 계산한 표를 담은 엑셀. 비교 기간까지 다 읽은 뒤에만 만든다.
  const ready = !!ctx?.prev && !!ext && cur.data?.version !== undefined && !cur.stale && !prev.stale;
  const make = async () => {
    if (!ctx) return;
    const [x, s] = await Promise.all([import("../../lib/excelAnalysis"), import("./sheets")]);
    x.downloadAnalysis(ctx, today, await draw(s.analysisScreens(ctx)));
  };

  return (
    <main className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <h1 className="text-[26px] font-bold tracking-[-0.02em]"><Tip text="시작 전 보고와 마감 보고를 기간별로 모아 팀, 치료실, 개인으로 나누어 분석해요. 제목에 마우스를 대면 항목마다 설명이 나와요.">분석</Tip></h1>
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <PeriodPicker p={span} side={<button type="button" aria-pressed={yearly} onClick={() => setYearly(y => !y)} title={yearly ? "바로 앞 기간과 비교하기" : "작년 같은 기간과 비교하기"}
            className={`rounded-md border px-3.5 py-2 text-[15px] font-semibold ${yearly ? "border-[#B7791F] bg-[#B7791F] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#B7791F]"}`}>{yearly ? "✓ 전년과 비교" : "전년과 비교"}</button>} />
        </div>
      </div>
      <nav aria-label="분석 종류" className="mt-4 flex gap-1 overflow-x-auto border-b border-[#DCE5EA]">
        <NavLink to="/admin/analysis" end title="팀 전체의 지표, 추이, 치료항목" className={tab}>물리치료팀 분석</NavLink>
        <NavLink to="/admin/analysis/part" title="치료실끼리 견주고, 고른 치료실을 자세히" className={tab}>치료실별 분석</NavLink>
        <NavLink to="/admin/analysis/person" title="한 명, 치료실 전체, 팀원 전체를 골라서 보기" className={tab}>개인별 분석</NavLink>
        <NavLink to="/admin/analysis/more" title="붐비는 시간, 가동률, 재방문, 업무 균형처럼 보고 내용에서 더 찾아낸 분석" className={tab}>분석 더보기</NavLink>
      </nav>
      {can("excel") && ctx && <div className="mt-3"><ExcelTools from={from} to={to} canUpload={admin} make={make} disabled={!ready} onImported={() => { cur.reload(); prev.reload(); act.reload(); }} /></div>}
      {cur.error && !cur.data && <p className="mt-4 text-[#A42A22]">{cur.error}</p>}
      {!ctx ? <div className="mt-5 h-[480px] animate-pulse rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]" /> : <Shared.Provider value={{ ...ctx, act: { span: actSpan, data: act.data, error: act.error, reload: () => { act.reload(); cur.reload(); } } }}><div className="mt-5"><Outlet /></div>{holder}</Shared.Provider>}
    </main>
  );
}
