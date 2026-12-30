import { useMemo, useState } from "react";
import PeriodPicker, { usePeriod } from "../../components/PeriodPicker";
import { inputCls } from "../../components/fields";
import ExcelTools from "../../components/ExcelTools";
import { PARTS } from "../../domain";
import { fetchRange, useRange } from "../../lib/adminData";
import { DIMS } from "../../lib/breakdown";
import { EXTRA_STATS, isRate } from "../../lib/extraStats";
import { prevRange } from "../../lib/period";
import { useScreens } from "../../components/Screens";
import Tip from "../../components/Tip";
import { tab } from "../../components/tab";
import { useSession } from "../../lib/session";
import { ALL, ALL_ITEMS, type Mode, StatBody, type StatPick, type Unit, chooseItem, seg, statMembers, statScreens, statView } from "./StatsView";
import External from "./External";
import StatsYear, { YearCard } from "./StatsYear";

/** 통계더보기에서 견줄 사람: all 치료실끼리, people 팀원끼리, part:치료실 그 치료실의 팀원끼리, p:번호 한 사람 */
type Who = string;
const TABS: [Unit | "more" | "ext", string, string][] = [["all", "물리치료팀 통계", "치료실끼리 견줘요"], ["part", "치료실별 통계", "고른 치료실의 팀원끼리 견줘요"], ["person", "개인별 통계", "팀원끼리 견주거나 한 명만 봐요"], ["more", "통계더보기", `보고 내용으로 계산한 통계 ${EXTRA_STATS.length}개를 봐요`], ["ext", "외부데이터", "엑셀 파일을 올려 가로행과 세로열로 분석하고 총평에 반영해요"]];

export default function Stats() {
  const { admin, can, ui, saveUi, today } = useSession();
  const [tabKey, setTab] = useState<Unit | "more" | "ext">(() => (location.hash === "#ext" ? "ext" : "all")), extra = tabKey === "more", outer = tabKey === "ext";
  const [partSel, setPart] = useState<string>(ALL);
  const [personSel, setPerson] = useState<number>(-1);
  const [whoSel, setWho] = useState<Who>("all");
  const [baseItem, setBaseItem] = useState("extra"), [moreItem, setMoreItem] = useState(EXTRA_STATS[0].key);
  const item = extra ? moreItem : baseItem, setItem = extra ? setMoreItem : setBaseItem;
  const [yearly, setYearly] = useState(false), [loaded, setLoaded] = useState(0);
  const withLeader = ui.statsLeader !== false;
  const toggleLeader = () => {
    const on = !withLeader;
    if (!on && data?.members.some(m => m.id === personSel && m.role === "leader")) setPerson(-1);
    saveUi({ statsLeader: on });
  };
  const [mode, setMode] = useState<Mode>("sum");
  const [dimSel, setDimSel] = useState("");
  const span = usePeriod("month", 14), { from, to } = span;
  const { data, error, reload, stale } = useRange(from, to);

  const allMembers = useMemo(() => (data ? statMembers(data, withLeader) : []), [data, withLeader]);
  // 통계더보기에서 고른 한 사람이 목록에서 빠지면(팀장 포함을 끔) 치료실끼리로 돌아간다.
  const who = whoSel.startsWith("p:") && !allMembers.some(m => `p:${m.id}` === whoSel) ? "all" : whoSel;
  const pick = useMemo<StatPick>(() => !extra ? { unit: outer ? "all" : tabKey as Unit, part: partSel, person: personSel, withLeader }
    : { unit: who === "all" ? "all" : who.startsWith("part:") ? "part" : "person", part: who.startsWith("part:") ? who.slice(5) : ALL, person: who.startsWith("p:") ? Number(who.slice(2)) : -1, withLeader }, [extra, outer, tabKey, partSel, personSel, who, withLeader]);
  const { unit, part, person } = pick;
  const view = useMemo(() => (data ? statView(data, from, to, pick) : null), [data, from, to, pick]);
  const [pf, pt] = prevRange(span.unit, from, to, true), unfinished = to > today;
  const allItems = item === ALL_ITEMS, chosen = useMemo(() => chooseItem(view, item), [view, item]), rate = !!chosen && isRate(chosen.key);

  const { draw, holder } = useScreens();
  // 엑셀: 지금 고른 화면, 치료실·개인 비교, 모든 항목의 그래프와 표, 그리고 올릴 때 읽는 자료 시트
  const make = async () => {
    if (!data || !chosen) return;
    const about = [unit === "all" ? "전체" : unit === "part" ? (part === ALL ? "전체 파트" : part) : person === -1 ? "전체 팀원" : allMembers.find(m => m.id === person)?.name, chosen.label, mode === "sum" ? "합계" : "평균", yearly && "전년과 비교"].filter(Boolean).join(" · ");
    const [x, old] = await Promise.all([import("../../lib/excel"), yearly ? fetchRange(pf, pt) : null]);
    const top = old && view && <YearCard {...{ view, chosen, mode, extra, unfinished }} was={statView(old, pf, pt, pick)} />;
    const sheets = await draw(statScreens(data, from, to, withLeader, { pick, item, mode, about, extra, top }));
    x.download([...sheets, ...x.buildWorkbook(data, from, to)], `물리치료팀_통계_${from}_${to}.xlsx`);
  };

  return (
    <main className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <h1 className="text-[26px] font-bold tracking-[-0.02em]"><Tip text="보고 항목을 골라 전체, 파트별, 개인별로 합계와 평균을 비교해요. 제목이나 항목 이름에 마우스를 대면 설명이 나와요.">통계</Tip></h1>
        {!outer && <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2"><PeriodPicker p={span} side={<button type="button" aria-pressed={yearly} onClick={() => setYearly(y => !y)} title={yearly ? "비교를 끄고 이 기간만 보기" : "작년 같은 기간과 비교하기"}
          className={`rounded-md border px-3.5 py-2 text-[15px] font-semibold ${yearly ? "border-[#B7791F] bg-[#B7791F] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#B7791F]"}`}>{yearly ? "✓ 전년과 비교" : "전년과 비교"}</button>} /></div>}
      </div>
      <nav aria-label="통계 종류" className="mt-4 flex gap-1 overflow-x-auto border-b border-[#DCE5EA]">
        {TABS.map(([k, l, about]) => <button key={k} type="button" aria-current={tabKey === k ? "page" : undefined} title={about} onClick={() => setTab(k)} className={tab({ isActive: tabKey === k })}>{l}</button>)}
      </nav>
      {outer ? <External members={data?.members ?? null} /> : <>
      {can("excel") && <div className="mt-3"><ExcelTools from={from} to={to} canUpload={admin} onImported={() => { reload(); setLoaded(n => n + 1); }} make={make} disabled={!data || stale} /></div>}

      <div className="mt-5 flex flex-wrap items-start gap-x-6 gap-y-3 rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA]">
        <div className="grid content-start gap-2">
          <span className="text-sm font-medium text-[#5B7180]"><Tip text="전체는 치료실끼리, 파트별은 고른 치료실의 팀원끼리, 개인별은 팀원끼리 비교해요.">비교할 사람</Tip></span>
          <div className="flex flex-wrap gap-2">
          {extra && (
            <select aria-label="비교할 사람" value={who} onChange={e => setWho(e.target.value)} className={inputCls}>
              <option value="all">치료실끼리</option>
              <option value="people">전체 팀원끼리</option>
              <optgroup label="치료실 안에서">{PARTS.map(p => <option key={p} value={`part:${p}`}>{p} 팀원끼리</option>)}</optgroup>
              <optgroup label="한 사람만">{allMembers.map(m => <option key={m.id} value={`p:${m.id}`}>{m.name} ({m.part})</option>)}</optgroup>
            </select>
          )}
          {tabKey === "part" && <select aria-label="파트" value={part} onChange={e => setPart(e.target.value)} className={inputCls}><option value={ALL}>전체 파트</option>{PARTS.map(p => <option key={p}>{p}</option>)}</select>}
          {tabKey === "person" && (
            <select aria-label="팀원" value={person} onChange={e => setPerson(Number(e.target.value))} className={inputCls}>
              <option value={-1}>전체 팀원</option>
              {allMembers.map(m => <option key={m.id} value={m.id}>{m.name} ({m.part})</option>)}
            </select>
          )}
          {data?.config.leaderOn.stats !== false && <button type="button" aria-pressed={withLeader} onClick={toggleLeader} title={withLeader ? "누르면 팀장을 빼고 계산해요" : "누르면 팀장도 넣어 계산해요"}
            className={`rounded-md border px-3 py-1.5 text-[15px] font-medium ${withLeader ? "border-[#0E6B78] bg-[#E3F0F2] text-[#0B5862]" : "border-[#C9D6DE] bg-white text-[#5B7180] hover:border-[#0E6B78]"}`}>{withLeader ? "✓ 팀장 포함" : "팀장 포함"}</button>}
          </div>
        </div>
        <div className="grid min-w-0 content-start gap-2">
          <span className="text-sm font-medium text-[#5B7180]"><Tip text="그래프에 그릴 항목이에요. 아래 표의 줄을 눌러도 바뀌어요. 합계는 기간 전체, 평균은 보고가 있는 날 한 사람의 하루 값이에요.">그래프 항목</Tip></span>
          <div className="flex flex-wrap gap-2">
            <select aria-label="그래프 항목" value={item} onChange={e => setItem(e.target.value)} className={`${inputCls} max-w-xs`}>
              {!extra && <><option value={ALL_ITEMS}>전체 항목</option>
              <optgroup label="보고 항목">
                {view?.items.map(i => <option key={i.key} value={i.key}>{i.label}{DIMS[i.key] ? " (내용별)" : ""}</option>)}
              </optgroup></>}
              {[...new Set(EXTRA_STATS.map(x => x.group))].map(gr => (
                <optgroup key={gr} label={extra ? gr : `통계더보기 · ${gr}`}>
                  {EXTRA_STATS.filter(x => x.group === gr).map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
                </optgroup>
              ))}
            </select>
            <div className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
              <button onClick={() => setMode("sum")} className={seg(mode === "sum")}>합계</button>
              <button onClick={() => setMode("avg")} className={seg(mode === "avg")}>평균</button>
            </div>
          </div>
          <span className="text-sm text-[#7C93A2]">평균은 보고가 있는 날 한 사람당 값이에요.{allItems ? " 전체 항목 그래프에서 환산 수가는 단위가 달라 빼요." : ""}{rate ? " 비율 항목은 합계·평균이 같아요." : ""}{chosen?.note ? ` ${chosen.label}: ${chosen.note}` : ""}</span>
        </div>
      </div>

      {error && <p className="mt-4 text-[#A42A22]">{error}</p>}
      {!view || !chosen ? <div className="mt-5 h-[420px] animate-pulse rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]" /> : (
        <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-4">
          {yearly && <StatsYear key={loaded} {...{ view, chosen, mode, extra, unfinished, pick }} from={pf} to={pt} onItem={setItem} />}
          <StatBody {...{ view, chosen, mode, dimSel, extra }} onDim={setDimSel} onItem={setItem} />
        </div>
      )}
      </>}
      {holder}
    </main>
  );
}
