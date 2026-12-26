import { useMemo, useState } from "react";
import PeriodPicker, { usePeriod } from "../../components/PeriodPicker";
import { inputCls } from "../../components/fields";
import ExcelTools from "../../components/ExcelTools";
import { PARTS } from "../../domain";
import { useRange } from "../../lib/adminData";
import { DIMS } from "../../lib/breakdown";
import { EXTRA_STATS, isRate } from "../../lib/extraStats";
import { useScreens } from "../../components/Screens";
import Tip from "../../components/Tip";
import { tab } from "../../components/tab";
import { useSession } from "../../lib/session";
import { ALL, ALL_ITEMS, type Mode, StatBody, type Unit, chooseItem, seg, statMembers, statScreens, statView } from "./StatsView";

const TABS: [Unit, string, string][] = [["all", "물리치료팀 통계", "치료실끼리 견줘요"], ["part", "치료실별 통계", "고른 치료실의 팀원끼리 견줘요"], ["person", "개인별 통계", "팀원끼리 견주거나 한 명만 봐요"]];

export default function Stats() {
  const { admin, can, ui, saveUi } = useSession();
  const [unit, setUnit] = useState<Unit>("all");
  const [part, setPart] = useState<string>(ALL);
  const [person, setPerson] = useState<number>(-1);
  const [item, setItem] = useState("extra");
  const withLeader = ui.statsLeader !== false;
  const toggleLeader = () => {
    const on = !withLeader;
    if (!on && data?.members.some(m => m.id === person && m.role === "leader")) setPerson(-1);
    saveUi({ statsLeader: on });
  };
  const [mode, setMode] = useState<Mode>("sum");
  const [dimSel, setDimSel] = useState("");
  const [more, setMore] = useState(false);
  const span = usePeriod("month", 14), { from, to } = span;
  const { data, error, reload, stale } = useRange(from, to);

  const view = useMemo(() => (data ? statView(data, from, to, { unit, part, person, withLeader }) : null), [data, unit, part, person, from, to, withLeader]);
  const allItems = item === ALL_ITEMS, chosen = useMemo(() => chooseItem(view, item), [view, item]), rate = !!chosen && isRate(chosen.key);
  const allMembers = data ? statMembers(data, withLeader) : [];

  const { draw, holder } = useScreens();
  // 엑셀: 지금 고른 화면, 치료실·개인 비교, 모든 항목의 그래프와 표, 그리고 올릴 때 읽는 자료 시트
  const make = async () => {
    if (!data || !chosen) return;
    const about = [unit === "all" ? "전체" : unit === "part" ? (part === ALL ? "전체 파트" : part) : person === -1 ? "전체 팀원" : allMembers.find(m => m.id === person)?.name, chosen.label, mode === "sum" ? "합계" : "평균"].join(" · ");
    const x = await import("../../lib/excel"), sheets = await draw(statScreens(data, from, to, withLeader, { pick: { unit, part, person, withLeader }, item, mode, about }));
    x.download([...sheets, ...x.buildWorkbook(data, from, to)], `물리치료팀_통계_${from}_${to}.xlsx`);
  };

  return (
    <main className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <h1 className="text-[26px] font-bold tracking-[-0.02em]"><Tip text="보고 항목을 골라 전체, 파트별, 개인별로 합계와 평균을 비교해요. 제목이나 항목 이름에 마우스를 대면 설명이 나와요.">통계</Tip></h1>
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2"><PeriodPicker p={span} /></div>
      </div>
      <nav aria-label="통계 종류" className="mt-4 flex gap-1 overflow-x-auto border-b border-[#DCE5EA]">
        {TABS.map(([k, l, about]) => <button key={k} type="button" aria-current={unit === k ? "page" : undefined} title={about} onClick={() => setUnit(k)} className={tab({ isActive: unit === k })}>{l}</button>)}
      </nav>
      {can("excel") && <div className="mt-3"><ExcelTools from={from} to={to} canUpload={admin} onImported={reload} make={make} disabled={!data || stale} /></div>}

      <div className="mt-5 flex flex-wrap items-start gap-x-6 gap-y-3 rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA]">
        <div className="grid content-start gap-2">
          <span className="text-sm font-medium text-[#5B7180]"><Tip text="전체는 치료실끼리, 파트별은 고른 치료실의 팀원끼리, 개인별은 팀원끼리 비교해요.">비교할 사람</Tip></span>
          <div className="flex flex-wrap gap-2">
          {unit === "part" && <select aria-label="파트" value={part} onChange={e => setPart(e.target.value)} className={inputCls}><option value={ALL}>전체 파트</option>{PARTS.map(p => <option key={p}>{p}</option>)}</select>}
          {unit === "person" && (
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
              <option value={ALL_ITEMS}>전체 항목</option>
              <optgroup label="보고 항목">
                {view?.items.map(i => <option key={i.key} value={i.key}>{i.label}{DIMS[i.key] ? " (내용별)" : ""}</option>)}
              </optgroup>
              {[...new Set(EXTRA_STATS.map(x => x.group))].map(gr => (
                <optgroup key={gr} label={`더보기 · ${gr}`}>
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
        <div className="mt-5"><StatBody {...{ view, chosen, mode, dimSel, more }} onDim={setDimSel} onItem={setItem} onMore={() => setMore(v => !v)} /></div>
      )}
      {holder}
    </main>
  );
}
