import { Fragment, useMemo, useState } from "react";
import type { ChartConfiguration } from "chart.js";
import Chart from "../../components/Chart";
import PeriodPicker, { usePeriod } from "../../components/PeriodPicker";
import { inputCls } from "../../components/fields";
import ExcelTools from "../../components/ExcelTools";
import { type Config, addDays, ITEM_KEYS, ITEM_UNIT, isHidden, itemLabel, type Member, PARTS, PART_COLOR, PERSON_COLORS, fee, metrics, num, personColors, score, won } from "../../domain";
import { dayIndex, useRange } from "../../lib/adminData";
import { DIMS, breakdown, orderLabels } from "../../lib/breakdown";
import { EXTRA_STATS, addBase, baseCounts, extraValue, fmtExtra, isExtra, isRate } from "../../lib/extraStats";
import Tip from "../../components/Tip";
import { itemHelp } from "../../lib/help";
import { useSession } from "../../lib/session";

type Unit = "all" | "part" | "person";
const LEADER_KEY = "pt.stats.leader";
/** 통계에 나오는 사람. 팀장은 「팀장 포함」을 켰을 때만 넣는다. */
const statMembers = (members: Member[], withLeader: boolean) => members.filter(m => m.active !== 0 && (withLeader || m.role !== "leader"));

export function itemList(cfg: Config) {
  return [
    ...ITEM_KEYS.map(k => ({ key: k as string, label: itemLabel(cfg, k), unit: ITEM_UNIT[k] })),
    ...cfg.items.map(i => ({ key: `custom:${i.id}`, label: i.label, unit: i.type === "number" ? "건" : i.type === "ox" ? "회" : "건" })),
  ].filter(r => !isHidden(cfg, r.key)).concat([
    { key: "fee", label: "환산 수가", unit: "원" },
    { key: "score", label: "평가 점수", unit: "점" },
  ]);
}

const ALL = "__all";
const ALL_ITEMS = "__items";
const PALETTE = PERSON_COLORS;

export default function Stats() {
  const { admin, can } = useSession();
  const [unit, setUnit] = useState<Unit>("all");
  const [part, setPart] = useState<string>(ALL);
  const [person, setPerson] = useState<number>(-1);
  const [item, setItem] = useState("extra");
  const [withLeader, setWithLeader] = useState(() => { try { return localStorage.getItem(LEADER_KEY) !== "0"; } catch { return true; } });
  const toggleLeader = () => {
    const on = !withLeader;
    setWithLeader(on);
    if (!on && data?.members.some(m => m.id === person && m.role === "leader")) setPerson(-1);
    try { localStorage.setItem(LEADER_KEY, on ? "1" : "0"); } catch { /* 막힌 저장소 */ }
  };
  const [mode, setMode] = useState<"sum" | "avg">("sum");
  const [dimSel, setDimSel] = useState("");
  const [more, setMore] = useState(false);
  const span = usePeriod("month", 14), { from, to } = span;
  const { data, error, reload } = useRange(from, to);

  const view = useMemo(() => {
    if (!data) return null;
    const cfg = data.config, idx = dayIndex(data, from === to);
    const members = statMembers(data.members, withLeader), colors = personColors(data.members, data.config.personColors), colorOf = (m: Member) => colors.get(m.id) ?? PART_COLOR[m.part];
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
    const val = (day: ReturnType<typeof idx.get>, key: string) => key === "fee" ? fee(day, cfg) : key === "score" ? score(day, cfg) : metrics(day, cfg)[key] ?? 0;
    const hasData = (day: ReturnType<typeof idx.get>) => !!(day.start || day.end || day.attendance != null);
    const baseMemo = new Map<string, Record<string, number>>();
    const baseOf = (d: string, id: number) => { const k = `${d}|${id}`; let b = baseMemo.get(k); if (!b) { b = baseCounts(idx.get(d, id), cfg); baseMemo.set(k, b); } return b; };
    // group × date × item
    const cell = (g: (typeof groups)[number], key: string, onlyDate?: string) => {
      if (isExtra(key)) {
        const acc: Record<string, number> = {};
        let days = 0;
        for (const d of onlyDate ? [onlyDate] : dates) for (const m of g.members) { if (!hasData(idx.get(d, m.id))) continue; addBase(acc, baseOf(d, m.id)); days++; }
        const v = extraValue(key, acc);
        return { sum: v, avg: isRate(key) ? v : days ? v / days : 0, days };
      }
      let sum = 0, days = 0;
      for (const d of onlyDate ? [onlyDate] : dates) for (const m of g.members) { const day = idx.get(d, m.id); if (!hasData(day)) { if (key === "score") sum += score(day, cfg); continue; } sum += val(day, key); days++; }
      return { sum, avg: days ? sum / days : 0, days };
    };
    const total = { label: unit === "part" && part !== ALL ? `${part} 전체` : "전체", color: "#10263A", members: groups.flatMap(g => g.members) };
    return { cfg, items, groups, dates, cell, total, idx, hasData };
  }, [data, unit, part, person, from, to, withLeader]);

  const allItems = item === ALL_ITEMS;
  const chosen = allItems ? { key: ALL_ITEMS, label: "전체 항목", unit: "" } : EXTRA_STATS.find(i => i.key === item) ?? view?.items.find(i => i.key === item) ?? view?.items[0];
  const rate = !!chosen && isRate(chosen.key);
  const about = chosen ? itemHelp(chosen.key, chosen.label) : "";
  const dims = chosen ? DIMS[chosen.key] ?? [] : [];
  const dim = dims.find(d => d.key === dimSel) ?? dims[0];

  // 내용별: 그룹 × 내용 → 건수
  const parts = useMemo(() => {
    if (!view || !chosen || !dim) return null;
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
  }, [view, chosen, dim]);
  const fmt = (n: number, key: string) => (key === "fee" ? won(n) : isExtra(key) ? fmtExtra(key, n) : num(n));

  const charts = useMemo(() => {
    if (!view || !chosen) return null;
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
  }, [view, chosen, mode]);

  const allMembers = data ? statMembers(data.members, withLeader) : [];
  const seg = (on: boolean) => `border-l border-[#C9D6DE] px-3.5 py-2 text-[15px] font-medium first:border-l-0 ${on ? "bg-[#10263A] text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`;

  return (
    <main className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6">
      <h1 className="text-[26px] font-bold tracking-[-0.02em]"><Tip text="보고 항목을 골라 전체, 파트별, 개인별로 합계와 평균을 비교해요. 제목이나 항목 이름에 마우스를 대면 설명이 나와요.">통계 및 분석</Tip></h1>
      <div className="mt-1 flex flex-wrap items-center gap-3">
        {can("excel") && <div className="ml-auto"><ExcelTools from={from} to={to} canUpload={admin} onImported={reload} /></div>}
      </div>

      <div className="mt-5 grid gap-4 rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA] lg:grid-cols-[auto_auto_1fr]">
        <div className="grid gap-2">
          <span className="text-sm font-medium text-[#5B7180]"><Tip text="당일부터 년간까지 버튼으로 고르거나 「기간별」에서 날짜를 직접 정해요.">기간</Tip></span>
          <PeriodPicker p={span} />
        </div>
        <div className="grid content-start gap-2">
          <span className="text-sm font-medium text-[#5B7180]"><Tip text="전체는 치료실끼리, 파트별은 고른 치료실의 팀원끼리, 개인별은 팀원끼리 비교해요.">단위</Tip></span>
          <div className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
            {([["all", "전체"], ["part", "파트별"], ["person", "개인별"]] as const).map(([k, l]) => <button key={k} onClick={() => setUnit(k)} className={seg(unit === k)}>{l}</button>)}
          </div>
          <button type="button" aria-pressed={withLeader} onClick={toggleLeader} title={withLeader ? "누르면 팀장을 빼고 계산해요" : "누르면 팀장도 넣어 계산해요"}
            className={`justify-self-start rounded-md border px-3 py-1.5 text-[15px] font-medium ${withLeader ? "border-[#0E6B78] bg-[#E3F0F2] text-[#0B5862]" : "border-[#C9D6DE] bg-white text-[#5B7180] hover:border-[#0E6B78]"}`}>{withLeader ? "✓ 팀장 포함" : "팀장 포함"}</button>
          {unit === "part" && <select aria-label="파트" value={part} onChange={e => setPart(e.target.value)} className={inputCls}><option value={ALL}>전체 파트</option>{PARTS.map(p => <option key={p}>{p}</option>)}</select>}
          {unit === "person" && (
            <select aria-label="팀원" value={person} onChange={e => setPerson(Number(e.target.value))} className={inputCls}>
              <option value={-1}>전체 팀원</option>
              {allMembers.map(m => <option key={m.id} value={m.id}>{m.name} ({m.part})</option>)}
            </select>
          )}
        </div>
        <div className="grid content-start gap-2">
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
          <span className="text-sm text-[#7C93A2]">평균은 보고가 있는 날 한 사람당 값이에요.{allItems ? " 전체 항목 그래프에서 환산 수가는 단위가 달라 빼요." : ""}{rate ? " 비율 항목은 합계·평균이 같아요." : ""}{chosen && "note" in chosen && chosen.note ? ` ${chosen.label}: ${chosen.note}` : ""}</span>
        </div>
      </div>

      {error && <p className="mt-4 text-[#A42A22]">{error}</p>}
      {!view || !charts || !chosen ? <div className="mt-5 h-[420px] animate-pulse rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]" /> : (
        <>
          <div className="mt-5 grid gap-4 lg:grid-cols-3">
            <figure className={`rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA] ${allItems ? "lg:col-span-3" : ""}`}>
              <figcaption className="mb-3 font-semibold"><Tip text={`${about}\n${mode === "sum" ? "기간 동안 더한 값이에요." : "보고가 있는 날 한 사람의 하루 평균이에요."}`}>{chosen.label} {mode === "sum" ? "합계" : "평균"}</Tip></figcaption>
              <Chart config={charts.bar} label={`${chosen.label} 막대 그래프`} height={allItems ? 360 : 280} />
            </figure>
            <figure className={`rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA] ${allItems ? "lg:col-span-3" : "lg:col-span-2"}`}>
              <figcaption className="mb-3 font-semibold"><Tip text={`${about}\n날마다 더한 값을 선으로 이었어요. 아래 이름을 누르면 숨기거나 보여요.`}>{chosen.label} 날짜별 추이</Tip></figcaption>
              <Chart config={charts.line} label={`${chosen.label} 꺾은선 그래프`} height={allItems ? 340 : 280} />
            </figure>
          </div>
          {dim && parts && (
            <section aria-label="내용별 통계" className="mt-4 rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA]">
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <h2 className="font-semibold"><Tip text={`${about}\n보고에서 고른 내용(${dim.label})마다 몇 건인지 나누었어요.`}>{chosen.label} 내용별</Tip></h2>
                {dims.length > 1 && (
                  <div role="radiogroup" aria-label="나눔 기준" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
                    {dims.map(d => <button key={d.key} role="radio" aria-checked={d.key === dim.key} onClick={() => setDimSel(d.key)} className={seg(d.key === dim.key)}>{d.label}</button>)}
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
          )}
          <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_2fr]">
            <figure className="rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA]">
              <figcaption className="mb-3 font-semibold"><Tip text={`${about}\n${allItems ? "항목마다" : "비교하는 치료실이나 팀원마다"} 차지하는 비중이에요.`}>{chosen.label} 비중</Tip></figcaption>
              {rate ? <p className="grid h-[280px] place-items-center px-6 text-center text-[15px] text-[#7C93A2] [word-break:keep-all]">비율 항목은 서로 더할 수 없어서 비중 그래프를 그리지 않아요.</p>
                : <Chart config={charts.doughnut} label={`${chosen.label} 도넛 그래프`} />}
            </figure>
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
                  {[...view.items, ...(more ? EXTRA_STATS : [])].map((i, n) => (
                    <Fragment key={i.key}>
                    {n === view.items.length && <tr className="border-t-2 border-[#C9D6DE] bg-[#F5F8FA]"><th colSpan={view.groups.length + 2} className="px-4 py-1.5 text-left text-sm font-semibold text-[#5B7180]">더보기 · 보고 내용으로 계산한 통계</th></tr>}
                    <tr onClick={() => setItem(i.key)} className={`cursor-pointer border-t border-[#E6ECF0] ${i.key === chosen.key ? "bg-[#E3F0F2]" : "hover:bg-[#F7FAFB]"}`}>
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
              <button type="button" aria-expanded={more} onClick={() => setMore(v => !v)}
                className="block w-full border-t border-[#E6ECF0] px-4 py-2.5 text-center text-[15px] font-semibold text-[#0E6B78] hover:bg-[#EEF6F7]">
                {more ? "접기 ▲" : `더보기 ▼ 계산한 통계 ${EXTRA_STATS.length}개`}
              </button>
            </div>
          </div>
        </>
      )}
    </main>
  );
}
