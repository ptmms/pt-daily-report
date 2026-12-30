import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import type { Chart as ChartInstance, ChartConfiguration } from "chart.js";
import Chart from "../../components/Chart";
import { inputCls } from "../../components/fields";
import { useScreens } from "../../components/Screens";
import type { Member } from "../../domain";
import { api } from "../../lib/api";
import { type ExtItem, type Table, averaged, bare, flip, fmtX, inOrder, joinTables, linesOf, mean, peopleTable, sameScale, tableInsights, toTable, total } from "../../lib/ext";
import { useExt } from "../../lib/extData";
import type { Draft } from "../../lib/extRead";
import { useSession } from "../../lib/session";
import { useCap } from "../../lib/xl/cap";
import { Card, Insights } from "../analysis/ui";

/** 색각 이상에도 갈라 보이는지 확인한 차례(8개까지만 쓴다) */
const COLORS = ["#007D9C", "#B7791F", "#2D5596", "#2F855A", "#6A4C9C", "#C0352B", "#3182CE", "#D53F8C"];
const MOST = 40, short = (s: string, n = 14) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** 가로행(t.rows)끼리 견주는 그래프. pick: "" 모두, "sum" 합계·평균, 숫자는 그 열. index 면 줄마다 평균을 100 으로 놓는다. */
function chartOf(t: Table, pick: string, index: boolean, avg: boolean): { config: ChartConfiguration; height: number; cut: number } {
  const seq = inOrder(t.rows.map(r => r.label)), base = t.rows.map(r => mean(r.v)), val = (i: number, c: number) => { const x = t.rows[i].v[c]; return x === null ? null : index ? (base[i] ? (x / base[i]!) * 100 : null) : x; };
  let series = pick === "sum" ? [{ label: avg ? "평균" : "합계", v: t.rows.map(r => (avg ? mean(r.v) : total(r.v))) }] : (pick === "" ? t.cols.map((_, i) => i) : [Number(pick)]).slice(0, COLORS.length).map(c => ({ label: t.cols[c], v: t.rows.map((_, i) => val(i, c)) }));
  let labels = t.rows.map(r => r.label), cut = 0;
  if (labels.length > MOST) {
    // 너무 길면 큰 것부터(차례가 있으면 마지막부터) 보여 준다.
    const keep = seq ? labels.map((_, i) => i).slice(-MOST) : labels.map((_, i) => i).sort((a, b) => (series[0].v[b] ?? -Infinity) - (series[0].v[a] ?? -Infinity)).slice(0, MOST);
    cut = labels.length - MOST; labels = keep.map(i => labels[i]); series = series.map(s => ({ ...s, v: keep.map(i => s.v[i]) }));
  }
  const across = !seq && (labels.length > 8 || labels.some(l => l.length > 7)), one = series.length === 1, axis = { beginAtZero: true, grid: { color: "#E9EFF2" }, border: { display: false } };
  return {
    cut, height: across ? Math.max(240, labels.length * (one ? 26 : 12 + series.length * 11) + 60) : 300,
    config: {
      type: seq ? "line" : "bar",
      data: { labels, datasets: series.map((s, i) => (seq ? { label: s.label, data: s.v, borderColor: COLORS[i], backgroundColor: COLORS[i], borderWidth: 2, pointRadius: 4, spanGaps: true, tension: 0 } : { label: s.label, data: s.v, backgroundColor: COLORS[i], borderRadius: 4, borderColor: "#fff", borderWidth: one ? 0 : 1, maxBarThickness: 26 })) },
      options: {
        indexAxis: across ? "y" : "x", interaction: seq ? { mode: "index", intersect: false } : undefined,
        plugins: { legend: { display: !one, position: "bottom", labels: { boxWidth: 12, generateLabels: (c: ChartInstance) => c.data.datasets.map((d, i) => ({ text: short(d.label ?? "", 24), fillStyle: d.backgroundColor as string, strokeStyle: d.backgroundColor as string, datasetIndex: i, hidden: !c.isDatasetVisible(i) })) } }, tooltip: { callbacks: { label: x => ` ${x.dataset.label}: ${fmtX(across ? x.parsed.x : x.parsed.y)}${index ? " (평균 100)" : ""}` } } },
        scales: across ? { x: axis, y: { grid: { display: false }, ticks: { autoSkip: false, callback(v) { return short(this.getLabelForValue(Number(v))); } } } } : { x: { grid: { display: false }, ticks: { callback(v) { return short(this.getLabelForValue(Number(v))); } } }, y: axis },
      },
    },
  };
}

/** 한 방향의 비교 그래프와 셈 표. what 은 견주는 쪽, other 는 고르는 쪽 */
function Way({ t, what, other, people, rowPct }: { t: Table; /** 줄마다 % 인지(세로열을 볼 때) */ rowPct?: boolean[]; what: "가로행" | "세로열"; other: string; people: string[] }) {
  // 고르는 쪽(열)끼리, 견주는 쪽(줄)끼리 잣대가 같은지
  const same = useMemo(() => sameScale(t, people), [t, people]), index = useMemo(() => !sameScale(flip(t), people), [t, people]);
  const avg = averaged(t.cols.join(" "), t.pct.every(Boolean), t.one), blend = avg || !!rowPct?.some((p, i) => averaged(t.rows[i].label, p, t.one)), many = t.cols.length > 1;
  const first = !many ? "0" : index ? (t.cols.length <= 4 ? "" : "0") : !same ? "0" : t.cols.length <= 4 ? "" : "sum";
  const [sel, setSel] = useState(first), known = sel === "" || sel === "sum" || Number(sel) < t.cols.length, pick = known ? sel : first;
  useEffect(() => { setSel(first); }, [first, t]);
  const { config, height, cut } = useMemo(() => chartOf(t, pick, index, blend), [t, pick, index, blend]);
  const rows = useMemo(() => linesOf(t), [t]), cap = useCap(), [all, setAll] = useState(false), shown = all || cap ? rows : rows.slice(0, 15), pct = t.pct.length > 0 && t.pct.every(Boolean);
  const cell = "px-2.5 py-1.5 text-right tabular-nums";
  return (
    <>
      <Card title={`${what} 비교`} sub={index ? "단위가 달라 항목마다 평균을 100으로 놓았어요" : pick === "sum" ? (blend ? "평균으로 견줘요" : "합계로 견줘요") : pick === "" ? "색마다 " + other : t.cols[Number(pick)]}>
        {many && <label data-xl="skip" className="mb-2 flex flex-wrap items-center gap-2 text-[14px] text-[#5B7180]">{other} 고르기
          <select value={pick} onChange={e => setSel(e.target.value)} className={`${inputCls} max-w-[260px]`}>
            {(same || index) && <option value="">{t.cols.length > COLORS.length ? `앞의 ${COLORS.length}개 나란히` : "모두 나란히"}</option>}
            {same && !index && <option value="sum">{blend ? "평균" : "합계"}</option>}
            {t.cols.map((c, i) => <option key={c} value={i}>{c}</option>)}
          </select></label>}
        <Chart config={config} label={`${what} 비교`} height={height} />
        {cut > 0 && <p className="mt-1 text-[13px] text-[#7C93A2]">그래프에는 {MOST}개만 그렸어요. 나머지 {cut}개는 표에서 볼 수 있어요.</p>}
      </Card>
      <Card title={`${what} 분석`} sub={`${rows.length}개`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-[14px]">
            <thead className="bg-[#F5F8FA] text-[13px] text-[#5B7180]"><tr><th className="px-2.5 py-1.5 text-left font-medium">{what === "가로행" ? t.head : "항목"}</th>{same && !avg && many && <th className={`${cell} font-medium`}>합계</th>}{same && <th className={`${cell} font-medium`}>평균</th>}<th className={`${cell} font-medium`}>{same ? "가장 높음" : "평균보다 높은 항목"}</th><th className={`${cell} font-medium`}>{same ? "가장 낮음" : "평균보다 낮은 항목"}</th></tr></thead>
            <tbody>{shown.map((l, i) => { const p = rowPct ? rowPct[i] : pct, hi = same ? { at: l.maxAt, v: fmtX(l.max, p) } : edge(t, i, 1), lo = same ? { at: l.minAt, v: fmtX(l.min, p) } : edge(t, i, -1); return (
              <tr key={l.name} className="border-t border-[#E6ECF0]">
                <th scope="row" className="px-2.5 py-1.5 text-left font-medium [word-break:keep-all]">{l.name}</th>
                {same && !avg && many && <td className={`${cell} font-semibold`}>{l.n && !averaged(l.name, p, t.one) ? fmtX(l.sum, p) : "-"}</td>}
                {same && <td className={cell}>{l.n ? fmtX(l.avg, p) : "-"}</td>}
                <td className={cell}>{l.n && hi ? <><b>{hi.v}</b> <span className="text-[#7C93A2]">{hi.at}</span></> : "-"}</td>
                <td className={cell}>{l.n && lo ? <>{lo.v} <span className="text-[#7C93A2]">{lo.at}</span></> : "-"}</td>
              </tr>
            ); })}</tbody>
          </table>
        </div>
        {!same && <p className="mt-2 text-[13px] text-[#7C93A2] [word-break:keep-all]">항목마다 단위가 달라 더하지 않고, 항목 평균과 견주어 가장 많이 높은 것과 낮은 것을 하나씩 골랐어요.</p>}
        {!cap && rows.length > 15 && <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="mt-2 w-full rounded-md border border-[#C9D6DE] py-1.5 text-[15px] font-medium text-[#0B5862] hover:border-[#0E6B78]">{all ? "접기 ▲" : `${rows.length - 15}개 더 보기 ▼`}</button>}
      </Card>
    </>
  );
}
/** 단위가 다른 항목들 중 평균과 견주어 가장 높거나(1) 낮은(-1) 항목 */
function edge(t: Table, row: number, dir: 1 | -1) {
  let best: { at: string; v: string; d: number } | null = null;
  t.cols.forEach((c, i) => { const x = t.rows[row].v[i], m = mean(t.rows.map(r => r.v[i])); if (x === null || !m) return; const d = ((x - m) / Math.abs(m)) * dir; if (d > 0 && (!best || d > best.d)) best = { at: `${c} (평균 ${fmtX(m, t.pct[i])})`, v: fmtX(x, t.pct[i]), d }; });
  return best as { at: string; v: string } | null;
}

/** 표 하나의 분석 전체 */
export function TableView({ table, people }: { table: Table; people: string[] }) {
  const t = useMemo(() => bare(table), [table]), f = useMemo(() => flip(t), [t]), ins = useMemo(() => tableInsights(table, people), [table, people]);
  const range = useMemo(() => t.cols.map((_, i) => { const v = t.rows.flatMap(r => (r.v[i] === null ? [] : [r.v[i] as number])); return [Math.min(...v), Math.max(...v)]; }), [t]);
  const cap = useCap(), [all, setAll] = useState(false), rows = all || cap ? t.rows : t.rows.slice(0, 30);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Card title="외부데이터 한눈에 보기"><Insights items={ins} /></Card>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-2">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4"><Way t={t} what="가로행" other="세로열" people={people} /></div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4"><Way t={f} what="세로열" other="가로행" people={people} rowPct={t.pct} /></div>
      </div>
      <Card title="전체 데이터" sub={`가로행 ${t.rows.length} · 세로열 ${t.cols.length}`}>
        <div className="max-h-[560px] overflow-auto">
          <table className="w-full text-[14px]">
            <thead className="sticky top-0 z-10 bg-[#F5F8FA] text-[13px] text-[#5B7180]"><tr><th className="sticky left-0 bg-[#F5F8FA] px-2.5 py-1.5 text-left font-medium">{t.head}</th>{t.cols.map(c => <th key={c} className="whitespace-nowrap px-2.5 py-1.5 text-right font-medium">{c}</th>)}</tr></thead>
            <tbody>{rows.map(r => (
              <tr key={r.label} className="border-t border-[#E6ECF0]"><th scope="row" className="sticky left-0 whitespace-nowrap bg-white px-2.5 py-1.5 text-left font-medium">{r.label}</th>
                {r.v.map((x, i) => { const [lo, hi] = range[i], k = x === null || hi === lo ? 0 : (x - lo) / (hi - lo); return <td key={i} className="px-2.5 py-1.5 text-right tabular-nums" style={{ background: x === null ? undefined : `rgba(0,125,156,${(k * 0.32).toFixed(2)})` }}>{fmtX(x, t.pct[i])}</td>; })}</tr>
            ))}</tbody>
          </table>
        </div>
        {!cap && t.rows.length > 30 && <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="mt-2 w-full rounded-md border border-[#C9D6DE] py-1.5 text-[15px] font-medium text-[#0B5862] hover:border-[#0E6B78]">{all ? "접기 ▲" : `${t.rows.length - 30}줄 더 보기 ▼`}</button>}
      </Card>
    </div>
  );
}

const JOIN = "join", STATE = { 1: "총평에 반영함", 0: "반영 안 함", ask: "고르기 전" };
const chip = (on: boolean) => `min-w-0 rounded-md px-3 py-1.5 text-left text-[15px] font-medium ${on ? "bg-[#10263A] text-white" : "text-[#3B5566] hover:bg-[#EEF3F6]"}`;

/** 통계의 「외부데이터」: 엑셀을 여러 개 올려 하나씩, 또 모아서 분석하고, 총평에 반영할지 고른다. */
export default function External({ members }: { members: Member[] | null }) {
  const { admin, can } = useSession(), { items, error, load } = useExt(), { draw, holder } = useScreens();
  const [sel, setSel] = useState<number | typeof JOIN>(0), [part, setPart] = useState(0), [busy, setBusy] = useState(""), [msg, setMsg] = useState(""), [problems, setProblems] = useState<string[]>([]), [over, setOver] = useState(false), [asking, setAsking] = useState(0);
  /** 방금 올린 파일의 원래 칸들(이 화면을 떠나면 사라진다). 이름 줄과 이름 칸을 다시 고를 때 쓴다 */
  const [drafts, setDrafts] = useState<Record<number, Draft>>({}), file = useRef<HTMLInputElement>(null);
  const people = useMemo(() => (members ?? []).map(m => m.name), [members]);
  const list = items ?? [], joined = useMemo(() => joinTables(items ?? []), [items]), cur = sel === JOIN ? undefined : list.find(x => x.id === sel) ?? list[list.length - 1], join = sel === JOIN && joined.length > 0 ? joined[Math.min(part, joined.length - 1)] : null;
  const waiting = list.filter(x => x.applied === null), draft = cur && drafts[cur.id];
  const run = async (what: string, fn: () => Promise<string | void>) => { if (busy) return; setBusy(what); setMsg(""); try { setMsg((await fn()) ?? ""); } catch (e) { setMsg((e as Error).message); } finally { setBusy(""); } };

  const upload = (files: File[]) => files.length > 0 && run("올리는 중…", async () => {
    setProblems([]);
    const { readExternal } = await import("../../lib/extRead"), r = await readExternal(files.slice(0, 20), people);
    setProblems([...r.problems, ...(files.length > 20 ? ["한 번에 20개까지만 올릴 수 있어요. 나머지는 다시 올려 주세요"] : [])]);
    if (!r.drafts.length) return;
    await api("/api/external", { method: "POST", json: { items: r.drafts.map(d => ({ name: d.name, table: d.table })) } });
    const before = new Set(list.map(x => x.id)), fresh = (await api<{ items: ExtItem[] }>("/api/external")).items.filter(x => !before.has(x.id));
    setDrafts(d => { const n = { ...d }; for (const x of fresh) { const m = r.drafts.find(q => q.name === x.name); if (m) n[x.id] = m; } return n; });
    await load();
    setSel(fresh.length > 1 && joinTables(fresh).length ? JOIN : fresh[0]?.id ?? 0); setPart(0);
    return `자료 ${r.drafts.length}개를 읽었어요`;
  });
  const apply = (ids: number[], on: boolean) => run("저장하는 중…", async () => { await api("/api/external/applied", { method: "PUT", json: { ids, on } }); await load(); return on ? "총평에 반영했어요. 분석의 개인별 분석에서 팀원을 고르면 보여요" : "총평에 넣지 않아요. 분석은 여기서 계속 볼 수 있어요"; });
  const remove = (id: number) => run("지우는 중…", async () => { await api(`/api/external/${id}`, { method: "DELETE" }); setAsking(0); setSel(0); await load(); return "자료를 지웠어요"; });
  const again = (head: number, label: number) => cur && draft && run("다시 읽는 중…", async () => {
    const table = toTable(draft.grid, head, label);
    if (!table) throw new Error("그렇게 고르면 숫자가 있는 칸이 없어요. 다른 줄이나 칸을 골라 주세요");
    await api(`/api/external/${cur.id}`, { method: "PUT", json: { table } });
    setDrafts(d => ({ ...d, [cur.id]: { ...draft, head, label, table } })); await load();
  });
  const excel = () => run("엑셀 만드는 중…", async () => {
    const x = await import("../../lib/xl/book"), views = join ? joined.map(j => ({ name: `모아 보기 ${j.name}`, table: j.table })) : cur ? [{ name: cur.name, table: cur.table }] : [];
    const sheets = await draw(views.slice(0, 12).map((v, i) => ({ name: `${i + 1} ${v.name}`.replace(/[[\]:*?/\\]/g, " ").slice(0, 31), node: <div className="grid gap-4"><h1 className="text-[24px] font-bold text-[#10263A]">외부데이터: {v.name}</h1><TableView table={v.table} people={people} /></div> })));
    x.download(sheets, `외부데이터_${(join ? "모아보기" : cur!.name).replace(/[\\/:*?"<>|]/g, " ")}.xlsx`);
  });
  const matched = (x: ExtItem) => { const f = members && peopleTable(x.table, members); return f ? [...new Set(f.who.flatMap(w => (w ? [w.name] : [])))] : []; };
  const who = cur ? matched(cur) : [];

  return (
    <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4">
      {admin && (
        <div onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); upload([...e.dataTransfer.files]); }}
          className={`flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg border-2 border-dashed p-5 ${over ? "border-[#0E6B78] bg-[#E3F0F2]" : "border-[#C9D6DE] bg-white"}`}>
          <input ref={file} type="file" multiple accept=".xlsx" className="sr-only" aria-label="외부데이터 엑셀 파일" onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ""; upload(f); }} />
          <button type="button" disabled={!!busy} onClick={() => file.current?.click()} className="rounded-md bg-[#0E6B78] px-5 py-2.5 text-[16px] font-semibold text-white hover:bg-[#0B5862] disabled:opacity-50">엑셀 파일 올리기</button>
          <p className="min-w-0 flex-1 text-[15px] leading-relaxed text-[#5B7180] [word-break:keep-all]">.xlsx 파일을 여러 개 골라도 되고, 여기로 끌어다 놓아도 돼요. 첫 줄에 항목, 왼쪽에 이름이 있는 표를 읽어 이름과 숫자만 저장해요. 전화번호나 글로 된 칸은 저장하지 않아요.</p>
        </div>
      )}
      <div aria-live="polite" className="grid gap-1 empty:hidden">
        {(busy || msg) && <p className="text-[15px] font-medium text-[#0B5862]">{busy || msg}</p>}
        {[error, ...problems].filter(Boolean).map(p => <p key={p} className="text-[15px] text-[#A42A22]">{p}</p>)}
      </div>

      {admin && waiting.length > 0 && (
        <section aria-label="총평에 반영" className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg bg-[#10263A] px-5 py-4 text-white">
          <div className="min-w-0 flex-1"><p className="text-[18px] font-bold">총평에 반영하겠습니까?</p><p className="mt-0.5 text-[14px] text-white/75 [word-break:keep-all]">{waiting.map(x => { const n = matched(x).length; return `${x.name}(${n ? `팀원 ${n}명` : "팀원 이름 없음"})`; }).join(", ")}</p></div>
          <div className="flex gap-2">
            <button type="button" disabled={!!busy} onClick={() => apply(waiting.map(x => x.id), true)} className="rounded-md bg-white px-7 py-2 text-[16px] font-bold text-[#10263A] hover:bg-[#E3F0F2] disabled:opacity-50">예</button>
            <button type="button" disabled={!!busy} onClick={() => apply(waiting.map(x => x.id), false)} className="rounded-md border border-white/50 px-5 py-2 text-[16px] font-semibold hover:bg-white/10 disabled:opacity-50">아니오</button>
          </div>
        </section>
      )}

      {items === null ? <div className="h-[320px] animate-pulse rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]" /> : !list.length ? <p className="rounded-lg bg-white p-10 text-center text-[#7C93A2] shadow-[0_0_0_1px_#DCE5EA]">아직 올린 자료가 없어요.{admin ? "" : " 팀장이나 위임 관리자가 올리면 여기에 보여요."}</p> : <>
        <div role="group" aria-label="올린 자료" className="flex flex-wrap gap-1 rounded-lg bg-white p-2 shadow-[0_0_0_1px_#DCE5EA]">
          {joined.length > 0 && <button type="button" aria-pressed={!!join} onClick={() => { setSel(JOIN); setPart(0); }} className={chip(!!join)}>모아 보기</button>}
          {list.map(x => { const on = !join && cur?.id === x.id; return <button key={x.id} type="button" aria-pressed={on} onClick={() => { setSel(x.id); setAsking(0); }} className={chip(on)}><span className="[overflow-wrap:anywhere]">{x.name}</span> <span className={`text-[13px] font-normal ${on ? "text-white/70" : x.applied === 1 ? "text-[#1F7A45]" : "text-[#8A9BA6]"}`}>{STATE[x.applied ?? "ask"]}</span></button>; })}
        </div>
        {list.length > 1 && !joined.length && <p className="text-[14px] text-[#7C93A2]">올린 자료들에 같은 이름이 없어 하나씩 따로 분석했어요.</p>}

        {join ? (
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex flex-wrap items-center gap-2 text-[15px] font-medium text-[#5B7180]">모아 볼 항목
              <select value={Math.min(part, joined.length - 1)} onChange={e => setPart(Number(e.target.value))} className={`${inputCls} max-w-[320px]`}>{joined.map((j, i) => <option key={j.name} value={i}>{j.name}</option>)}</select></label>
            <span className="text-[14px] text-[#7C93A2]">{join.about}</span>
            {can("excel") && <button type="button" disabled={!!busy} onClick={excel} className="ml-auto rounded-md border border-[#C9D6DE] bg-white px-3.5 py-1.5 text-[15px] font-semibold text-[#3B5566] hover:border-[#0E6B78] disabled:opacity-50">엑셀로 받기</button>}
          </div>
        ) : cur && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="min-w-0 text-[14px] text-[#5B7180] [word-break:keep-all]">{who.length ? `팀원 ${who.length}명의 이름을 찾았어요: ${who.join(", ")}.` : "팀원 이름을 찾지 못해 총평에는 들어갈 내용이 없어요."}{cur.applied === 1 && who.length > 0 && <> <Link to="/admin/analysis/person" className="font-semibold text-[#0B5862] underline underline-offset-2">개인별 분석에서 총평 보기</Link></>}</p>
            {admin && draft && <div className="flex flex-wrap gap-2">
              <select aria-label="항목 이름이 있는 줄" title="항목 이름이 있는 줄" value={draft.head} disabled={!!busy} onChange={e => again(Number(e.target.value), draft.label)} className={`${inputCls} max-w-[220px]`}><option value={-1}>항목 이름 줄 없음</option>{draft.grid.cells.slice(0, 10).map((l, i) => <option key={i} value={i}>{`항목 줄: ${short(l.map(x => x?.t).filter(Boolean).slice(0, 3).join(", "), 22)}`}</option>)}</select>
              <select aria-label="이름이 있는 칸" title="이름이 있는 칸" value={draft.label} disabled={!!busy} onChange={e => again(draft.head, Number(e.target.value))} className={`${inputCls} max-w-[200px]`}>{Array.from({ length: Math.min(12, Math.max(...draft.grid.cells.map(l => l.length))) }, (_, i) => <option key={i} value={i}>{`이름 칸: ${short((draft.head >= 0 ? draft.grid.cells[draft.head][i]?.t : "") || `${i + 1}번째`, 16)}`}</option>)}</select>
            </div>}
            <div className="ml-auto flex flex-wrap gap-2">
              {admin && cur.applied !== null && <button type="button" disabled={!!busy} aria-pressed={cur.applied === 1} onClick={() => apply([cur.id], cur.applied !== 1)} className={`rounded-md border px-3.5 py-1.5 text-[15px] font-semibold disabled:opacity-50 ${cur.applied === 1 ? "border-[#0E6B78] bg-[#E3F0F2] text-[#0B5862]" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]"}`}>{cur.applied === 1 ? "✓ 총평에 반영" : "총평에 반영"}</button>}
              {can("excel") && <button type="button" disabled={!!busy} onClick={excel} className="rounded-md border border-[#C9D6DE] bg-white px-3.5 py-1.5 text-[15px] font-semibold text-[#3B5566] hover:border-[#0E6B78] disabled:opacity-50">엑셀로 받기</button>}
              {admin && (asking === cur.id ? <span className="flex items-center gap-2 text-[15px]"><b className="text-[#A42A22]">이 자료를 지울까요?</b><button type="button" disabled={!!busy} onClick={() => remove(cur.id)} className="rounded-md bg-[#B3261E] px-3 py-1.5 font-semibold text-white">지우기</button><button type="button" autoFocus onClick={() => setAsking(0)} className="rounded-md border border-[#C9D6DE] bg-white px-3 py-1.5">아니오</button></span>
                : <button type="button" onClick={() => setAsking(cur.id)} className="rounded-md border border-[#E3B7B2] bg-white px-3.5 py-1.5 text-[15px] font-semibold text-[#A42A22] hover:bg-[#FEF6F5]">지우기</button>)}
            </div>
          </div>
        )}
        {(join || cur) && <TableView key={join ? `j${part}` : cur!.id} table={join ? join.table : cur!.table} people={people} />}
      </>}
      {holder}
    </div>
  );
}
