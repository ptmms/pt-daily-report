import { Fragment, useMemo } from "react";
import type { ChartConfiguration } from "chart.js";
import Chart from "../../components/Chart";
import type { Screen } from "../../components/Screens";
import Tip from "../../components/Tip";
import { type Config, addDays, boardKey, ITEM_KEYS, ITEM_UNIT, dateKo, isHidden, itemLabel, type Member, PARTS, PART_COLOR, PERSON_COLORS, fee, metrics, num, offPoints, personColors, score, won } from "../../domain";
import { type RangeData, dayIndex } from "../../lib/adminData";
import { DIMS, breakdown, orderLabels } from "../../lib/breakdown";
import { EXTRA_STATS, addBase, baseCounts, extraValue, fmtExtra, isExtra, isRate } from "../../lib/extraStats";
import { itemHelp } from "../../lib/help";
import { useCap } from "../../lib/xl/cap";

export type Unit = "all" | "part" | "person";
/** 통계에 나오는 사람. 팀장은 설정에서 보이기로 했고 「팀장 포함」을 켰을 때만 넣는다. */
export const statMembers = (d: RangeData, withLeader: boolean) => d.members.filter(m => m.active !== 0 && ((withLeader && d.config.leaderOn.stats) || m.role !== "leader"));

export function itemList(cfg: Config) {
  return [
    ...ITEM_KEYS.map(k => ({ key: k as string, label: itemLabel(cfg, k), unit: ITEM_UNIT[k] })),
    ...cfg.items.map(i => ({ key: `custom:${i.id}`, label: i.label, unit: i.type === "number" ? "건" : i.type === "ox" ? "회" : "건" })),
    ...cfg.boardItems.map(i => ({ key: boardKey(i.id), label: i.label, unit: "점" })),
  ].filter(r => !isHidden(cfg, r.key)).concat([
    { key: "fee", label: "환산 수가", unit: "원" },
    { key: "score", label: "평가 점수", unit: "점" },
  ]);
}

export const ALL = "__all";
export const ALL_ITEMS = "__items";
const PALETTE = PERSON_COLORS;
/** 통계더보기의 표: 같은 갈래끼리 이어 놓은 계산한 통계 */
const EXTRA_ROWS = [...new Set(EXTRA_STATS.map(x => x.group))].flatMap(g => EXTRA_STATS.filter(x => x.group === g));

export type StatPick = { unit: Unit; part: string; person: number; withLeader: boolean };
type Dim = (typeof DIMS)[string][number];
export type Chosen = { key: string; label: string; unit: string; note?: string };
export type Mode = "sum" | "avg";

/** 고른 단위로 묶은 기간 자료. cell 이 묶음·항목·날짜마다의 합계와 평균을 낸다. */
export function statView(data: RangeData, from: string, to: string, { unit, part, person, withLeader }: StatPick) {
  const cfg = data.config, idx = dayIndex(data, from === to);
  const members = statMembers(data, withLeader), colors = personColors(data.members, data.config.personColors), colorOf = (m: Member) => colors.get(m.id) ?? PART_COLOR[m.part];
  const allParts = [...PARTS, "관리"];
  const items = itemList(cfg);
  const groups: { label: string; color: string; members: Member[] }[] =
    unit === "all" ? allParts.map(p => ({ label: p, color: PART_COLOR[p], members: members.filter(m => m.part === p) })).filter(g => g.members.length)
    : unit === "part" ? (part === ALL
      ? allParts.map(p => ({ label: p, color: PART_COLOR[p], members: members.filter(m => m.part === p) })).filter(g => g.members.length)
      : members.filter(m => m.part === part).map(m => ({ label: m.name, color: colorOf(m), members: [m] })))
    : (person === -1 ? members : members.filter(m => m.id === person)).map(m => ({ label: m.name, color: colorOf(m), members: [m] }));
  const dates: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  // 항목마다 같은 날을 다시 세지 않게, 하루 값은 한 번만 셈해 둔다.
  const metricMemo = new Map<object, Record<string, number>>();
  const metricOf = (day: ReturnType<typeof idx.get>) => { let m = metricMemo.get(day); if (!m) { m = metrics(day, cfg); metricMemo.set(day, m); } return m; };
  const val = (day: ReturnType<typeof idx.get>, key: string) => key === "fee" ? fee(day, cfg) : key === "score" ? score(day, cfg) : metricOf(day)[key] ?? 0;
  const hasData = (day: ReturnType<typeof idx.get>) => !!(day.start || day.end || day.attendance != null);
  const baseMemo = new Map<string, Record<string, number>>();
  const baseOf = (d: string, id: number) => { const k = `${d}|${id}`; let b = baseMemo.get(k); if (!b) { b = baseCounts(idx.get(d, id), cfg); baseMemo.set(k, b); } return b; };
  // group × date × item. only 를 주면 그 날(들)만 더한다.
  const cell = (g: (typeof groups)[number], key: string, only?: string | string[]) => {
    const span = only === undefined ? dates : typeof only === "string" ? [only] : only;
    if (isExtra(key)) {
      const acc: Record<string, number> = {};
      let days = 0;
      for (const d of span) for (const m of g.members) { if (!hasData(idx.get(d, m.id))) continue; addBase(acc, baseOf(d, m.id)); days++; }
      const v = extraValue(key, acc);
      return { sum: v, avg: isRate(key) ? v : days ? v / days : 0, days };
    }
    let sum = 0, days = 0;
    for (const d of span) for (const m of g.members) { const day = idx.get(d, m.id); if (!hasData(day)) { if (key === "score" || key.startsWith("board:")) sum += val(day, key); continue; } sum += val(day, key); days++; }
    // 기간 합계의 평가 점수는 현황판과 같게 휴가인 날을 채운다. 하루 평균은 보고한 날로만 낸다.
    const rest = key === "score" && span.length > 1 ? g.members.reduce((n, m) => n + offPoints(span.map(d => idx.get(d, m.id)), cfg), 0) : 0;
    return { sum: sum + rest, avg: days ? sum / days : 0, days };
  };
  const total = { label: unit === "part" && part !== ALL ? `${part} 전체` : "전체", color: "#10263A", members: groups.flatMap(g => g.members) };
  return { cfg, items, groups, dates, cell, total, idx, hasData };
}
export type View = ReturnType<typeof statView>;

export const chooseItem = (view: View | null, item: string): Chosen | undefined =>
  item === ALL_ITEMS ? { key: ALL_ITEMS, label: "전체 항목", unit: "" } : EXTRA_STATS.find(i => i.key === item) ?? view?.items.find(i => i.key === item) ?? view?.items[0];
export const dimsOf = (key: string): Dim[] => DIMS[key] ?? [];

export const fmt = (n: number, key: string) => (key === "fee" ? won(n) : isExtra(key) ? fmtExtra(key, n) : num(n));
export const seg = (on: boolean) => `border-l border-[#C9D6DE] px-3.5 py-2 text-[15px] font-medium first:border-l-0 ${on ? "bg-[#10263A] text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`;

/** 내용별: 묶음 × 내용 → 건수 */
function partsOf(view: View, chosen: Chosen, dim: Dim) {
  const per = view.groups.map(g => {
    const m = new Map<string, number>();
    for (const d of view.dates) for (const mem of g.members) {
      const day = view.idx.get(d, mem.id);
      if (!view.hasData(day)) continue;
      for (const [k, n] of breakdown(day, view.cfg, chosen.key, dim.key)) m.set(k, (m.get(k) ?? 0) + n);
    }
    return m;
  });
  const totals = new Map<string, number>();
  for (const m of per) for (const [k, n] of m) totals.set(k, (totals.get(k) ?? 0) + n);
  const labels = orderLabels([...totals.keys()], totals, view.cfg, chosen.key, dim.key);
  const grand = [...totals.values()].reduce((a, b) => a + b, 0);
  const chart: ChartConfiguration = {
    type: "bar",
    data: { labels, datasets: view.groups.map((g, i) => ({ label: g.label, data: labels.map(l => per[i].get(l) ?? 0), backgroundColor: g.color, borderRadius: 3 })) },
    options: { indexAxis: "y", plugins: { legend: { display: view.groups.length > 1, position: "bottom" } }, scales: { x: { stacked: true, beginAtZero: true, ticks: { precision: 0 } }, y: { stacked: true } } },
  };
  return { per, totals, labels, grand, chart };
}

function chartsOf(view: View, chosen: Chosen, mode: Mode) {
  if (chosen.key === ALL_ITEMS) {
    // 단위가 다른 환산 수가는 빼고, 나머지 항목을 한 번에 본다.
    const its = view.items.filter(i => i.key !== "fee");
    const pickAll = (g: (typeof view.groups)[number], key: string) => { const c = view.cell(g, key); return mode === "sum" ? c.sum : c.avg; };
    const bar: ChartConfiguration = {
      type: "bar",
      data: { labels: its.map(i => i.label), datasets: view.groups.map(g => ({ label: g.label, data: its.map(i => pickAll(g, i.key)), backgroundColor: g.color, borderRadius: 3 })) },
      options: { plugins: { legend: { position: "bottom" } }, scales: { y: { beginAtZero: true } } },
    };
    const line: ChartConfiguration = {
      type: "line",
      data: {
        labels: view.dates.map(d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`),
        datasets: its.map((i, n) => ({ label: i.label, data: view.dates.map(d => view.cell(view.total, i.key, d).sum), borderColor: PALETTE[n % PALETTE.length], backgroundColor: PALETTE[n % PALETTE.length], tension: 0, pointRadius: 2 })),
      },
      options: { scales: { y: { beginAtZero: true } }, plugins: { legend: { position: "bottom" } } },
    };
    const cnt = its.filter(i => i.key !== "score" && i.key !== "attendance");
    const doughnut: ChartConfiguration = {
      type: "doughnut",
      data: { labels: cnt.map(i => i.label), datasets: [{ data: cnt.map(i => Math.max(0, view.cell(view.total, i.key).sum)), backgroundColor: cnt.map((_, n) => PALETTE[n % PALETTE.length]) }] },
      options: { plugins: { legend: { position: "bottom" } } },
    };
    return { bar, line, doughnut };
  }
  const k = chosen.key;
  const pick = (g: (typeof view.groups)[number], d?: string) => { const c = view.cell(g, k, d); return mode === "sum" ? c.sum : c.avg; };
  const bar: ChartConfiguration = {
    type: "bar",
    data: { labels: view.groups.map(g => g.label), datasets: [{ label: chosen.label, data: view.groups.map(g => pick(g)), backgroundColor: view.groups.map(g => g.color), borderRadius: 4 }] },
    options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } },
  };
  const line: ChartConfiguration = {
    type: "line",
    data: {
      labels: view.dates.map(d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`),
      datasets: view.groups.map(g => ({ label: g.label, data: view.dates.map(d => view.cell(g, k, d).sum), borderColor: g.color, backgroundColor: g.color, tension: 0, pointRadius: 2 })),
    },
    options: { scales: { y: { beginAtZero: true } }, plugins: { legend: { position: "bottom" } } },
  };
  const doughnut: ChartConfiguration = {
    type: "doughnut",
    data: { labels: view.groups.map(g => g.label), datasets: [{ data: view.groups.map(g => Math.max(0, view.cell(g, k).sum)), backgroundColor: view.groups.map(g => g.color) }] },
    options: { plugins: { legend: { position: "bottom" } } },
  };
  return { bar, line, doughnut };
}

/** 막대와 날짜별 추이 */
function Lines({ chosen, mode, charts }: { chosen: Chosen; mode: Mode; charts: ReturnType<typeof chartsOf> }) {
  const allItems = chosen.key === ALL_ITEMS, about = itemHelp(chosen.key, chosen.label);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-3">
      <figure className={`rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA] ${allItems ? "lg:col-span-3" : ""}`}>
        <figcaption className="mb-3 font-semibold"><Tip text={`${about}\n${mode === "sum" ? "기간 동안 더한 값이에요." : "보고가 있는 날 한 사람의 하루 평균이에요."}`}>{chosen.label} {mode === "sum" ? "합계" : "평균"}</Tip></figcaption>
        <Chart config={charts.bar} label={`${chosen.label} 막대 그래프`} height={allItems ? 360 : 280} />
      </figure>
      <figure className={`rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA] ${allItems ? "lg:col-span-3" : "lg:col-span-2"}`}>
        <figcaption className="mb-3 font-semibold"><Tip text={`${about}\n날마다 더한 값을 선으로 이었어요. 아래 이름을 누르면 숨기거나 보여요.`}>{chosen.label} 날짜별 추이</Tip></figcaption>
        <Chart config={charts.line} label={`${chosen.label} 꺾은선 그래프`} height={allItems ? 340 : 280} />
      </figure>
    </div>
  );
}

/** 비중 도넛 */
function Share({ chosen, charts }: { chosen: Chosen; charts: ReturnType<typeof chartsOf> }) {
  const allItems = chosen.key === ALL_ITEMS, about = itemHelp(chosen.key, chosen.label), rate = isRate(chosen.key);
  return (
    <figure className="rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA]">
      <figcaption className="mb-3 font-semibold"><Tip text={`${about}\n${allItems ? "항목마다" : "비교하는 치료실이나 팀원마다"} 차지하는 비중이에요.`}>{chosen.label} 비중</Tip></figcaption>
      {rate ? <p className="grid h-[280px] place-items-center px-6 text-center text-[15px] text-[#7C93A2] [word-break:keep-all]">비율 항목은 서로 더할 수 없어서 비중 그래프를 그리지 않아요.</p>
        : <Chart config={charts.doughnut} label={`${chosen.label} 도넛 그래프`} />}
    </figure>
  );
}

/** 보고에서 고른 내용별 그래프와 표 */
function Contents({ view, chosen, dim, onDim }: { view: View; chosen: Chosen; dim: Dim; onDim?: (k: string) => void }) {
  const parts = useMemo(() => partsOf(view, chosen, dim), [view, chosen, dim]), dims = dimsOf(chosen.key), cap = useCap(), about = itemHelp(chosen.key, chosen.label);
  return (
    <section aria-label="내용별 통계" className="rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA]">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="font-semibold"><Tip text={`${about}\n보고에서 고른 내용(${dim.label})마다 몇 건인지 나누었어요.`}>{chosen.label} 내용별{cap && dims.length > 1 && ` (${dim.label})`}</Tip></h2>
        {dims.length > 1 && !cap && (
          <div role="radiogroup" aria-label="나눔 기준" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
            {dims.map(d => <button key={d.key} role="radio" aria-checked={d.key === dim.key} onClick={() => onDim?.(d.key)} className={seg(d.key === dim.key)}>{d.label}</button>)}
          </div>
        )}
        <span className="text-sm text-[#7C93A2]">기간 합계 · BID는 2로 세요 · 여러 개 고른 줄은 고른 것마다 하나씩 세요</span>
      </div>
      {!parts.labels.length ? <p className="py-6 text-center text-[15px] text-[#7C93A2]">이 기간에는 적힌 내용이 없어요.</p> : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Chart config={parts.chart} label={`${chosen.label} 내용별 막대 그래프`} height={Math.max(200, parts.labels.length * 28 + 60)} />
          <div className="overflow-x-auto">
            <table className="w-full text-[15px]">
              <thead className="bg-[#F5F8FA] text-sm text-[#5B7180]">
                <tr>
                  <th className="px-3 py-2 text-left font-medium"><Tip text="보고에서 고른 내용이에요. 직접 적은 「기타」는 적은 글마다 따로 세요.">{dim.label}</Tip></th>
                  {view.groups.length > 1 && view.groups.map(g => <th key={g.label} className="px-2 py-2 text-right font-medium" style={{ color: g.color }}>{g.label}</th>)}
                  <th className="px-3 py-2 text-right font-semibold text-[#10263A]"><Tip text="비교하는 치료실이나 팀원을 모두 더한 수예요.">합계</Tip></th>
                  <th className="px-3 py-2 text-right font-medium"><Tip text="전체 합계에서 이 내용이 차지하는 비율이에요.">비율</Tip></th>
                </tr>
              </thead>
              <tbody>
                {parts.labels.map(l => (
                  <tr key={l} className="border-t border-[#E6ECF0]">
                    <th scope="row" className="px-3 py-1.5 text-left font-medium [word-break:keep-all]">{l}</th>
                    {view.groups.length > 1 && parts.per.map((m, i) => <td key={i} className="px-2 py-1.5 text-right tabular-nums">{m.get(l) ? num(m.get(l)!) : <span className="text-[#C2CFD7]">0</span>}</td>)}
                    <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{num(parts.totals.get(l) ?? 0)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-[#5B7180]">{parts.grand ? `${Math.round(((parts.totals.get(l) ?? 0) / parts.grand) * 1000) / 10}%` : "-"}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-[#10263A] font-semibold">
                  <th scope="row" className="px-3 py-1.5 text-left">합계</th>
                  {view.groups.length > 1 && parts.per.map((m, i) => <td key={i} className="px-2 py-1.5 text-right tabular-nums">{num([...m.values()].reduce((a, b) => a + b, 0))}</td>)}
                  <td className="px-3 py-1.5 text-right tabular-nums">{num(parts.grand)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">100%</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

/** 항목마다의 값을 견주는 표. extra 면 계산한 통계(통계더보기)만 갈래로 나누어 놓는다. 엑셀에는 보고 항목 아래에 계산한 통계도 잇는다. */
function Table({ view, chosen, mode, extra, onItem }: { view: View; chosen: string; mode: Mode; extra?: boolean; onItem?: (k: string) => void }) {
  const cap = useCap(), rows = extra ? EXTRA_ROWS : cap ? [...view.items, ...EXTRA_STATS] : view.items;
  const head = (n: number) => (extra ? (EXTRA_ROWS[n].group !== EXTRA_ROWS[n - 1]?.group ? EXTRA_ROWS[n].group : "") : n === view.items.length ? "통계더보기 · 보고 내용으로 계산한 통계" : "");
  return (
    <div className="overflow-x-auto rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]">
      <table className="w-full min-w-[560px] text-[15px]">
        <thead className="bg-[#F5F8FA] text-sm text-[#5B7180]">
          <tr>
            <th className="px-4 py-2.5 text-left font-medium"><Tip text="줄을 누르면 위의 그래프가 그 항목으로 바뀌어요. 항목 이름에 마우스를 대면 설명이 나와요.">항목</Tip></th>
            {view.groups.map(g => <th key={g.label} className="px-3 py-2.5 text-right font-medium" style={{ color: g.color }}>{g.label}</th>)}
            {view.groups.length > 1 && <th className="px-4 py-2.5 text-right font-semibold text-[#10263A]">{view.total.label}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((i, n) => (
            <Fragment key={i.key}>
            {head(n) && <tr className="border-t-2 border-[#C9D6DE] bg-[#F5F8FA]"><th colSpan={view.groups.length + 2} className="px-4 py-1.5 text-left text-sm font-semibold text-[#5B7180]">{head(n)}</th></tr>}
            <tr onClick={() => onItem?.(i.key)} className={`cursor-pointer border-t border-[#E6ECF0] ${i.key === chosen ? "bg-[#E3F0F2]" : "hover:bg-[#F7FAFB]"}`}>
              <th scope="row" className="px-4 py-2 text-left font-medium"><Tip text={itemHelp(i.key, i.label)}>{i.label}</Tip>{"note" in i && typeof i.note === "string" && i.note ? <span className="ml-1.5 text-[13px] font-normal text-[#7C93A2]">{i.note}</span> : null}</th>
              {[...view.groups, ...(view.groups.length > 1 ? [view.total] : [])].map(g => {
                const c = view.cell(g, i.key);
                return <td key={g.label} className="px-3 py-2 text-right tabular-nums">{fmt(mode === "sum" ? c.sum : c.avg, i.key)}</td>;
              })}
            </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 고른 항목의 그래프와 표. 화면과 엑셀이 같이 쓴다. */
export function StatBody({ view, chosen, mode, dimSel, extra, onDim, onItem }: {
  view: View; chosen: Chosen; mode: Mode; dimSel?: string; /** 통계더보기: 계산한 통계만 */ extra?: boolean; onDim?: (k: string) => void; onItem?: (k: string) => void;
}) {
  const charts = useMemo(() => chartsOf(view, chosen, mode), [view, chosen, mode]), dims = dimsOf(chosen.key), dim = dims.find(d => d.key === dimSel) ?? dims[0], cap = useCap();
  // 계산한 통계는 줄이 많아 표를 전체 너비로 놓고 비중은 그래프 옆에 둔다.
  if (extra) return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]"><Lines {...{ chosen, mode, charts }} /><Share {...{ chosen, charts }} /></div>
      <Table {...{ view, mode, onItem, extra }} chosen={chosen.key} />
    </div>
  );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Lines {...{ chosen, mode, charts }} />
      {cap ? dims.map(d => <Contents key={d.key} {...{ view, chosen }} dim={d} />) : dim && <Contents {...{ view, chosen, dim, onDim }} />}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[1fr_2fr]">
        <Share {...{ chosen, charts }} />
        <Table {...{ view, mode, onItem }} chosen={chosen.key} />
      </div>
    </div>
  );
}

/** 엑셀용: 항목 하나의 그래프를 한 줄에 놓고 내용별 표를 잇는다. */
function OneItem({ view, chosen }: { view: View; chosen: Chosen }) {
  const charts = useMemo(() => chartsOf(view, chosen, "sum"), [view, chosen]), none = !view.groups.some(g => view.cell(g, chosen.key).sum);
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <h2 className="border-l-4 border-[#0E6B78] pl-3 text-[19px] font-bold text-[#10263A]">{chosen.label}{chosen.note && <span className="ml-2 text-[14px] font-normal text-[#7C93A2]">{chosen.note}</span>}</h2>
      {none ? <p className="pl-4 text-[15px] text-[#7C93A2]">이 기간에는 적힌 내용이 없어요.</p> : <><div className={`grid gap-3 ${isRate(chosen.key) ? "" : "grid-cols-[minmax(0,3fr)_minmax(0,1fr)]"}`}><Lines {...{ chosen, charts }} mode="sum" />{!isRate(chosen.key) && <Share {...{ chosen, charts }} />}</div>
      {dimsOf(chosen.key).map(d => <Contents key={d.key} {...{ view, chosen }} dim={d} />)}</>}
    </section>
  );
}

/**
 * 엑셀에 담을 통계 화면. 고른 조건의 화면(now)이 있으면 맨 앞에 두고, 치료실끼리와 팀원끼리 견준 것을 모든 항목에 대해 잇는다.
 */
export function statScreens(data: RangeData, from: string, to: string, withLeader: boolean, now?: { pick: StatPick; item: string; mode: Mode; about: string; extra?: boolean; /** 전년과 비교를 켰을 때 맨 위에 놓을 것 */ top?: React.ReactNode }): Screen[] {
  const say = `${dateKo(from)}${from === to ? "" : ` ~ ${dateKo(to)}`}${withLeader && data.config.leaderOn.stats ? "" : " · 팀장 제외"}`;
  const page = (name: string, title: string, note: string, node: React.ReactNode): Screen => ({ name, node: (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div><h1 className="text-[24px] font-bold text-[#10263A]">{title}</h1><p className="text-[15px] text-[#5B7180]">{say}{note && ` · ${note}`}</p></div>
      {node}
    </div>
  ) });
  const parts = statView(data, from, to, { unit: "all", part: ALL, person: -1, withLeader }), people = statView(data, from, to, { unit: "person", part: ALL, person: -1, withLeader });
  const whole = chooseItem(null, ALL_ITEMS)!, each = [...parts.items, ...EXTRA_STATS] as Chosen[];
  const both = (v: View) => <><StatBody view={v} chosen={whole} mode="sum" /><h2 className="text-[19px] font-bold text-[#10263A]">하루 평균</h2><StatBody view={v} chosen={whole} mode="avg" /></>;
  const list = (v: View) => each.map(c => <OneItem key={c.key} view={v} chosen={c} />);
  const out: Screen[] = [];
  if (now) {
    const v = statView(data, from, to, now.pick), c = chooseItem(v, now.item);
    if (c) out.push(page("지금 화면", "통계", now.about, <>{now.top}<StatBody view={v} chosen={c} mode={now.mode} extra={now.extra} /></>));
  }
  return [...out,
    page("치료실 비교", "치료실 비교", "모든 항목의 합계와 평균", both(parts)), page("개인 비교", "개인 비교", "모든 항목의 합계와 평균", both(people)),
    page("항목별 치료실", "항목별 치료실 비교", "항목마다 합계, 날짜별 추이, 비중, 내용별", list(parts)), page("항목별 개인", "항목별 개인 비교", "항목마다 합계, 날짜별 추이, 비중, 내용별", list(people)),
  ];
}
