import { type ReactNode, useMemo, useRef, useState } from "react";
import ExcelTools from "../../components/ExcelTools";
import PeriodPicker, { usePeriod } from "../../components/PeriodPicker";
import { type Member, PARTS, PART_COLOR, addDays, dateKo, num, offPoints, round1, score, shiftYear } from "../../domain";
import { type RangeData, dayIndex, refreshingCls, reportingMembers, useRange } from "../../lib/adminData";
import { prevRange } from "../../lib/period";
import { useSession } from "../../lib/session";

type Sum = { total: number; /** 보고(시작 전이나 마감)나 근태 점수가 있는 날 수 */ days: number };

/** 팀원마다 총 평가 점수를 기간만큼 더한다. 앞날의 보고는 더하지 않는다. */
function sums(data: RangeData, from: string, to: string, members: Member[]): Map<number, Sum> {
  const idx = dayIndex(data, false), dates: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  return new Map(members.map(m => {
    const all = dates.map(d => idx.get(d, m.id));
    // 업무자동화와 점심시간 치료는 휴가인 날을 본인의 하루 평균으로 채운다.
    let total = offPoints(all, data.config), days = 0;
    for (const day of all) {
      total += score(day, data.config);
      if (day.start || day.end || day.attendance != null) days++;
    }
    return [m.id, { total: round1(total), days }];
  }));
}

const th = "px-3 py-2 text-right text-sm font-medium text-white whitespace-nowrap";
const td = "px-3 py-2 text-right tabular-nums whitespace-nowrap";
const signed = (n: number) => (n > 0 ? `+${num(n)}` : num(n));
const Change = ({ now, was }: { now: number; was: number }) => {
  const d = round1(now - was);
  return <span className={d > 0 ? "text-[#0B5862]" : d < 0 ? "text-[#B3261E]" : "text-[#8A9BA6]"}>{d ? `${signed(d)}점` : "변화 없음"}{d !== 0 && was > 0 && <span className="ml-1 text-[13px] font-normal">({signed((d / was) * 100)}%)</span>}</span>;
};

/** 현황판의 「누적점수」: 팀원별 총 평가 점수의 기간 합계. 끝나지 않은 기간은 오늘까지, 작년도 같은 날짜까지 견준다. */
export default function CumScore({ tabs }: { tabs: ReactNode }) {
  const { today, can } = useSession();
  const span = usePeriod("month"), { from, to } = span;
  const [yearly, setYearly] = useState(false);
  const page = useRef<HTMLElement>(null);
  const [lo, hi] = from <= to ? [from, to] : [to, from], future = lo > today, unfinished = !future && hi > today, end = unfinished ? today : hi;
  const [pf, pFull] = prevRange(span.unit, lo, hi, true);
  const pt = unfinished ? (span.unit === "week" ? addDays(end, -364) : shiftYear(end, -1)) : pFull;
  const { data, error, busy, stale } = useRange(lo, end, 20);
  // 비교를 켰을 때만 작년을 읽는다(껐을 때는 이미 읽은 올해 기간을 그대로 가리킨다).
  const old = useRange(yearly ? pf : lo, yearly ? pt : end), oldData = yearly && !old.stale ? old.data : null;

  const view = useMemo(() => {
    if (!data || stale || future) return null;
    const members = reportingMembers(data.members, data.reports).filter(m => !data.config.boardHidden.includes(m.id));
    const now = sums(data, lo, end, members);
    return { members, now, groups: [...PARTS, "관리"].map(part => ({ part, list: members.filter(m => m.part === part) })).filter(g => g.list.length), max: Math.max(1, ...[...now.values()].map(x => Math.abs(x.total))) };
  }, [data, stale, future, lo, end]);
  const was = useMemo(() => (oldData && view ? sums(oldData, pf, pt, view.members) : null), [oldData, view, pf, pt]);

  const add = (m: Map<number, Sum>, list: Member[]) => round1(list.reduce((n, x) => n + m.get(x.id)!.total, 0));
  const hasWas = !!was && [...was.values()].some(x => x.days), cols = yearly ? 6 : 4;
  const make = async () => {
    if (!data || !page.current) return;
    const [x, { copyScreen }] = await Promise.all([import("../../lib/excel"), import("../../lib/xl/frame")]);
    x.download([await copyScreen(page.current, "누적점수"), ...x.buildWorkbook(data, lo, end)], `물리치료팀_누적점수_${lo}_${end}.xlsx`);
  };
  /** 여러 사람을 더한 줄 */
  const sumRow = (label: string, list: Member[], cls: string) => {
    const a = add(view!.now, list), b = was && add(was, list.filter(m => was.get(m.id)!.days));
    return (
      <tr className={`border-t border-[#C9D6DE] font-semibold ${cls}`}>
        <th scope="row" colSpan={2} className="px-3 py-2 text-left">{label}</th>
        <td className={td}>{num(a)}점</td><td />
        {yearly && <><td className={`${td} text-[#5B7180]`}>{b === null ? "" : hasWas ? `${num(b)}점` : "기록 없음"}</td><td className={td}>{b !== null && hasWas ? <Change now={a} was={b} /> : ""}</td></>}
      </tr>
    );
  };

  return (
    <main ref={page} className="mx-auto max-w-[1500px] px-4 py-4 sm:px-6">
      {busy && data && <span data-xl="skip" className={refreshingCls} aria-live="polite">새 보고 확인 중</span>}
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <h1 className="text-[22px] font-bold tracking-[-0.02em]">누적점수</h1>
        {tabs}
        <PeriodPicker p={span} small side={<button type="button" aria-pressed={yearly} onClick={() => setYearly(y => !y)} title={yearly ? "비교를 끄고 이 기간만 보기" : "작년 같은 기간과 비교하기"}
          className={`rounded-md border px-3 py-1.5 text-[14px] font-semibold ${yearly ? "border-[#B7791F] bg-[#B7791F] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#B7791F]"}`}>{yearly ? "✓ 전년과 비교" : "전년과 비교"}</button>} />
        {can("excel") && <div data-xl="skip" className="ml-auto"><ExcelTools from={lo} to={end} canUpload={false} make={make} disabled={!view || (yearly && !was)} /></div>}
      </div>
      <p className="mt-2.5 text-[15px] text-[#5B7180] [word-break:keep-all]">
        팀원마다 하루의 총 평가 점수를 더한 값이에요.{unfinished && <> 아직 끝나지 않은 기간이라 <b className="font-semibold text-[#10263A]">오늘 {dateKo(end)}까지</b> 더했어요.</>}
        {yearly && !future && <> 작년은 {dateKo(pf)}{pf !== pt && ` ~ ${dateKo(pt)}`}이에요.</>}
        {hasWas && view?.members.some(m => !was!.get(m.id)!.days) && " 작년 기록이 없는 팀원은 작년 합계에서 빼요."}
      </p>
      {error && !data && <p role="alert" className="mt-4 text-[#A42A22]">{error}</p>}
      {yearly && old.error && !oldData && <p role="alert" className="mt-2 text-[#A42A22]">작년 자료를 읽지 못했어요. {old.error}</p>}
      {was && !hasWas && <p className="mt-2 text-[15px] text-[#7A5200]">작년 같은 기간에는 보고가 없어요. 엑셀로 지난 보고를 올리면 비교할 수 있어요.</p>}
      {future ? <p className="mt-6 rounded-lg bg-white p-8 text-center text-[#5B7180] shadow-[0_0_0_1px_#DCE5EA]">아직 시작하지 않은 기간이에요.</p>
        : !view ? <div className="mt-3 h-[420px] animate-pulse rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]" /> : (
        <div className="mt-3 overflow-x-auto rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]">
          <table className="w-full border-collapse text-[15px]">
            <thead className="bg-[#10263A]">
              <tr><th className={`${th} text-left!`}>팀원</th><th className={th}>보고한 날</th><th className={th}>누적점수</th><th aria-hidden className="w-full min-w-24" />{yearly && <><th className={th}>작년</th><th className={th}>작년보다</th></>}</tr>
            </thead>
            {view.groups.map(g => (
              <tbody key={g.part}>
                <tr><th colSpan={cols} scope="rowgroup" className="px-3 py-1.5 text-left text-sm font-semibold text-white" style={{ background: PART_COLOR[g.part] }}>{g.part}</th></tr>
                {g.list.map(m => {
                  const a = view.now.get(m.id)!, b = was?.get(m.id);
                  return (
                    <tr key={m.id} className="border-t border-[#E6ECF0] hover:bg-[#F7FAFB]">
                      <th scope="row" className="px-3 py-2 text-left font-semibold whitespace-nowrap">{m.name}</th>
                      <td className={`${td} text-[#5B7180]`}>{a.days}일</td>
                      <td className={`${td} font-semibold ${a.total < 0 ? "text-[#B3261E]" : ""}`}>{num(a.total)}점</td>
                      <td className="px-3"><span aria-hidden className="block h-2.5 rounded-sm" style={{ width: `${(Math.abs(a.total) / view.max) * 100}%`, background: a.total < 0 ? "#E3A39E" : PART_COLOR[m.part] }} /></td>
                      {yearly && <><td className={`${td} text-[#5B7180]`}>{!b ? "" : b.days ? `${num(b.total)}점` : "기록 없음"}</td><td className={td}>{b?.days ? <Change now={a.total} was={b.total} /> : ""}</td></>}
                    </tr>
                  );
                })}
                {sumRow(`${g.part} 합계`, g.list, "bg-[#F5F8FA]")}
              </tbody>
            ))}
            <tfoot>{sumRow("물리치료팀 합계", view.members, "border-t-2 border-[#10263A]! bg-[#EEF4F7]")}</tfoot>
          </table>
        </div>
      )}
    </main>
  );
}
