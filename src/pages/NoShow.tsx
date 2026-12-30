import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PART_COLOR, dateKo, num } from "../domain";
import PeriodPicker, { usePeriod } from "../components/PeriodPicker";
import { SendKakao, SendSms, SmsHistory, SmsSetting } from "../components/SmsPanel";
import ExcelBar from "../components/ExcelBar";
import { inputCls } from "../components/fields";
import { NoShowDelta, type NoShowStat } from "../components/NoShowDelta";
import { prevRange } from "../lib/period";
import { api } from "../lib/api";
import type { NoShowData } from "../lib/excelNoShow";
import { useSession } from "../lib/session";
import { type Kind, type Limit, type NoShowRow, WATCH_LABEL, WATCH_SPANS, type WatchSpan, type Watch, byPatient, kindsText, limitText, phoneText } from "../noshow";

const excel = () => import("../lib/excelNoShow");
const btn = "h-9 rounded-md border border-[#C9D6DE] bg-white px-3 text-[14px] font-medium hover:border-[#0E6B78] disabled:opacity-50";

type SortKey = "name" | "kinds" | "count" | "booked" | "rate" | "parts" | "staff" | "reasons" | "watch" | "phone";
const COLS: { key: SortKey; label: string; right?: boolean; title?: string }[] = [
  { key: "name", label: "환자 이름" }, { key: "kinds", label: "입원·외래" }, { key: "count", label: "부도횟수", right: true, title: "BID 는 2회로 세요" }, { key: "booked", label: "스케줄", right: true, title: "이 기간 시작 전 보고의 명단에 오른 횟수" },
  { key: "rate", label: "부도율", right: true, title: "부도횟수 ÷ 스케줄 횟수" }, { key: "parts", label: "치료실" }, { key: "staff", label: "담당치료사" }, { key: "reasons", label: "부도사유" }, { key: "watch", label: "주시환자" }, { key: "phone", label: "전화번호" },
];
const valueOf = (r: NoShowRow, k: SortKey): string | number =>
  k === "count" || k === "booked" ? r[k] : k === "rate" ? r.rate : k === "kinds" ? kindsText(r) : k === "watch" ? Number(r.watch) : k === "parts" || k === "staff" ? r[k].join(", ") : k === "reasons" ? r.reasons.map(x => x[0]).join(", ") : r[k];
/** 숫자는 큰 것부터, 글자는 가나다부터 시작한다. */
const startsDown = (k: SortKey) => k === "count" || k === "booked" || k === "rate" || k === "watch";

const NoShowYear = lazy(() => import("../components/NoShowYear"));
type Totals = { patients: number; total: number; inn: number; out: number; rate: number; watched: number };
const STATS: { key: keyof Totals; label: string; unit: string }[] = [{ key: "patients", label: "부도 환자", unit: "명" }, { key: "total", label: "부도횟수", unit: "회" }, { key: "inn", label: "입원 부도", unit: "회" }, { key: "out", label: "외래 부도", unit: "회" }, { key: "rate", label: "전체 부도율", unit: "%" }, { key: "watched", label: "주시환자", unit: "명" }];
/** 위쪽 네 칸과 전년 비교에 쓰는 합계 */
function totals(d: NoShowData, rows: NoShowRow[], kind: Kind): Totals {
  const total = rows.reduce((n, r) => n + r.count, 0), of = (k: string) => d.list.reduce((n, x) => n + (x.type === k ? x.times : 0), 0);
  const booked = Object.values(d.booked).reduce((a, b) => a + b[kind === "입원" ? 1 : kind === "외래" ? 2 : 0], 0) + d.list.reduce((n, x) => n + (x.listed || (kind && x.type !== kind) ? 0 : x.times), 0);
  return { patients: rows.length, total, inn: of("입원"), out: of("외래"), rate: booked ? (total / booked) * 100 : 0, watched: rows.filter(r => r.watch).length };
}

/** 부도율관리: 시작 전 보고의 명단과 마감 보고의 미실시 환자를 대조한 부도 환자 명단 */
export default function NoShow({ fixed }: { /** 엑셀에 옮기려고 정해진 기간만 그릴 때 */ fixed?: { from: string; to: string } }) {
  const { leader, today } = useSession();
  const span = usePeriod("month", 90, "", fixed), { from, to } = span;
  const [data, setData] = useState<NoShowData | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: "count", down: true });
  const [find, setFind] = useState("");
  const [only, setOnly] = useState(false);
  const [kind, setKind] = useState<Kind>("");
  const [open, setOpen] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [sending, setSending] = useState<"" | "sms" | "kakao">("");
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [yearly, setYearly] = useState(false);
  const [old, setOld] = useState<{ key: string; data: NoShowData } | null>(null);
  const [panel, setPanel] = useState<"" | "sms" | "log">("");
  const page = useRef<HTMLElement>(null);

  const load = useCallback((a: string, b: string) => api<NoShowData>(`/api/noshow?from=${a}&to=${b}`), []);
  useEffect(() => {
    let live = true;
    load(from, to).then(r => live && setData(r)).catch(e => live && setMsg({ error: e.message }));
    return () => { live = false; };
  }, [from, to, tick, load]);
  const [pf, pt] = prevRange(span.unit, from, to, true), oldKey = `${pf}|${pt}`;
  useEffect(() => {
    if (!yearly) return;
    let live = true;
    load(pf, pt).then(r => live && setOld({ key: `${pf}|${pt}`, data: r })).catch(e => live && setMsg({ error: e.message }));
    return () => { live = false; };
  }, [yearly, pf, pt, tick, load]);
  useEffect(() => { setPicked([]); setOpen(""); }, [from, to]);
  const reload = () => setTick(t => t + 1);
  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true); setMsg({});
    try { const ok = await fn(); if (ok) setMsg({ ok }); } catch (e) { setMsg({ error: (e as Error).message }); } finally { setBusy(false); }
  };

  const every = useMemo(() => (data ? byPatient(data.list, data.booked, data.patients, data.limit, "", data.watch.by) : []), [data]);
  const rows = useMemo(() => (data && kind ? byPatient(data.list, data.booked, data.patients, data.limit, kind, data.watch.by) : every), [data, kind, every]);
  const shown = useMemo(() => {
    const q = find.replace(/\s/g, ""), dir = sort.down ? -1 : 1;
    return rows.filter(r => (!only || r.watch) && (!q || [r.name, ...r.staff, ...r.parts, ...r.reasons.map(x => x[0])].some(x => x.replace(/\s/g, "").includes(q))))
      .sort((a, b) => {
        const x = valueOf(a, sort.key), y = valueOf(b, sort.key);
        // 빈 칸은 어느 쪽으로 정렬해도 아래에 둔다.
        if ((x === "") !== (y === "")) return x === "" ? 1 : -1;
        return (typeof x === "number" ? x - (y as number) : x.localeCompare(y as string, "ko")) * dir || b.count - a.count || a.name.localeCompare(b.name, "ko");
      });
  }, [rows, find, only, sort]);
  const chosen = every.filter(r => picked.includes(r.key)), now = useMemo(() => (data ? totals(data, rows, kind) : null), [data, rows, kind]);
  // 전년과 비교: 작년 같은 기간을 같은 기준(입원·외래, 주시 기준)으로 센다.
  const past = useMemo(() => (yearly && old?.key === oldKey ? totals(old.data, byPatient(old.data.list, old.data.booked, old.data.patients, old.data.limit, kind, old.data.watch.by), kind) : null), [yearly, old, oldKey, kind]);
  const stats: NoShowStat[] = now && past ? STATS.filter(s => !kind || (s.key !== "inn" && s.key !== "out")).map(s => ({ label: s.label, unit: s.unit, now: now[s.key], was: past[s.key] })) : [];
  const all = shown.length > 0 && shown.every(r => picked.includes(r.key));

  const sent = (m: { ok?: string; error?: string }) => { setSending(""); setMsg(m); setPicked([]); reload(); };
  const savePatient = (r: NoShowRow, p: { phone?: string; watch?: Watch }) => run(async () => {
    await api("/api/noshow/patient", { method: "PUT", json: { name: r.name, phone: r.phone, watch: r.mode, ...p } });
    reload();
    return `${r.name}님의 ${p.phone !== undefined ? "전화번호를" : "주시 설정을"} 저장했어요`;
  });
  const saveLimit = (key: "count" | "rate", v: string) => {
    const n = Number(v) || null;
    if (!data || n === data.limit[key]) return;
    putLimit({ ...data.limit, [key]: n });
  };
  const putLimit = (limit: Limit) => {
    if (limit.count === null && limit.rate === null) { setMsg({ error: "횟수나 비율 가운데 하나는 있어야 해요. 다른 칸을 먼저 적고 지워 주세요" }); reload(); return; }
    run(async () => { await api("/api/noshow/limit", { method: "PUT", json: { limit } }); reload(); return `주시환자 기준을 「${spanText(limit.span)} ${limitText(limit)}」으로 바꿨어요`; });
  };
  const spanText = (k: WatchSpan) => WATCH_SPANS.find(x => x[0] === k)![1];
  /** 기준 기간. 기간별을 처음 고르면 보고 있는 기간으로 시작한다. */
  const pickSpan = (k: WatchSpan) => { if (data && k !== data.limit.span) putLimit({ ...data.limit, span: k, ...(k === "custom" ? { from, to: to > today ? today : to } : {}) }); };
  const pickDay = (key: "from" | "to", v: string) => { if (data && /^20\d\d-/.test(v) && v !== data.limit[key]) putLimit({ ...data.limit, [key]: v }); };
  const w = data?.watch, wText = !data || !w ? "" : data.limit.span === "all" ? "환자의 모든 기록" : `${dateKo(w.from)} ~ ${dateKo(w.to)}`;
  /** 기준 기간이 보고 있는 기간과 다르면 줄마다 기준 기간의 셈도 적는다. */
  const apart = !!w && (w.from !== from || w.to !== to);
  const limitBox = (key: "count" | "rate", unit: string, name: string) => data && (
    data.canLimit ? <span className="inline-flex items-center gap-1"><input key={`${tick}${data.limit[key]}`} inputMode="numeric" defaultValue={data.limit[key] ?? ""} placeholder="–" maxLength={3} aria-label={`주시환자 기준 ${name}`} title="비우면 이 기준은 쓰지 않아요" onChange={e => { e.target.value = e.target.value.replace(/\D/g, ""); }} onBlur={e => saveLimit(key, e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} className={`${inputCls} w-14 py-1 text-center font-semibold`} />{unit}</span>
      : <span className={data.limit[key] === null ? "text-[#A3B3BD]" : ""}><b>{data.limit[key] ?? "–"}</b>{unit}</span>
  );
  const down = async () => { const [x, { copyScreen }] = await Promise.all([excel(), import("../lib/xl/frame")]); x.downloadNoShow(shown, from, to, page.current ? await copyScreen(page.current, "부도율관리 화면") : undefined); };
  const up = async (file: File) => { const p = await (await excel()).noShowPlan(file); if (!p) throw new Error("「부도환자」나 「부도기록」 시트가 있어야 해요. 엑셀을 내려받거나 빈양식을 받아 그 모양대로 적어 주세요"); return p; };
  const blank = async () => { const [x, { download }] = await Promise.all([excel(), import("../lib/excel")]); download(x.noShowBlank(), "부도율관리_빈양식.xlsx"); };

  return (
    <main ref={page} className="mx-auto max-w-[1320px] px-4 pb-16 pt-6 sm:px-6">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <h1 className="text-[24px] font-bold tracking-[-0.02em]">부도율관리</h1>
        {!data && !msg.error && <span className="animate-pulse text-[14px] text-[#7C93A2]">불러오는 중…</span>}
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <PeriodPicker p={span} side={<button type="button" aria-pressed={yearly} onClick={() => setYearly(v => !v)} title={yearly ? "비교를 끄기" : "작년 같은 기간과 비교하기"}
            className={`rounded-md border px-3.5 py-2 text-[15px] font-semibold ${yearly ? "border-[#B7791F] bg-[#B7791F] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#B7791F]"}`}>{yearly ? "✓ 전년과 비교" : "전년과 비교"}</button>} />
        </div>
      </div>

      <section aria-label="환자 찾기" className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-white px-4 py-3 shadow-[0_0_0_1px_#DCE5EA]">
        <input value={find} onChange={e => setFind(e.target.value)} placeholder="이름, 치료사, 사유 찾기" aria-label="찾기" className={`${inputCls} w-48`} />
        <div role="radiogroup" aria-label="입원·외래 구분" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
          {([["", "전체"], ["입원", "입원"], ["외래", "외래"]] as [Kind, string][]).map(([k, l]) => <button key={l} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={`border-l border-[#C9D6DE] px-3 py-1.5 text-[15px] first:border-l-0 ${kind === k ? "bg-[#A9446B] font-semibold text-white" : "bg-white text-[#3B5566] hover:bg-[#FDEDF3]"}`}>{l}</button>)}
        </div>
        <label className={`ml-2 inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-[17px] font-semibold ${only ? "border-[#B3261E] bg-[#FDF1EF] text-[#B3261E]" : "border-[#C9D6DE] hover:border-[#B3261E]"}`}><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} className="h-5 w-5 accent-[#B3261E]" />주시환자만 보기</label>
        <span className="inline-flex flex-wrap items-center gap-2 text-[15px] text-[#3B5566] sm:ml-6" title="고른 기간 동안의 횟수와 비율 가운데 하나만 해당돼도 주시환자로 봐요. 비운 칸은 쓰지 않아요"><b className="font-semibold">주시환자 기준</b>
          {data && (data.canLimit ? <span role="radiogroup" aria-label="주시환자 기준 기간" className="inline-flex max-w-full overflow-x-auto rounded-md border border-[#C9D6DE] [&>button]:whitespace-nowrap">
            {WATCH_SPANS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={data.limit.span === k} disabled={busy} title={k === "all" ? "그 환자의 처음부터 오늘까지 모든 기록으로 정해요" : k === "custom" ? "시작일과 종료일을 정해요" : undefined} onClick={() => pickSpan(k)} className={`border-l border-[#C9D6DE] px-2.5 py-1.5 text-[14px] first:border-l-0 ${data.limit.span === k ? "bg-[#B3261E] font-semibold text-white" : "bg-white text-[#3B5566] hover:bg-[#FDF1EF]"}`}>{l}</button>)}</span>
            : <b>{spanText(data.limit.span)}</b>)}
          {data?.canLimit && data.limit.span === "custom" ? <span className="inline-flex flex-wrap items-center gap-1.5">{(["from", "to"] as const).map((k, i) => <Fragment key={k}>{i > 0 && "~"}<input type="date" key={data.limit[k]} aria-label={`주시환자 기준 ${i ? "종료일" : "시작일"}`} defaultValue={data.limit[k]} max={today} onBlur={e => pickDay(k, e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} className={`${inputCls} py-1`} /></Fragment>)}</span>
            : wText && <span className="text-[13px] text-[#7C93A2]">({wText})</span>}
          {limitBox("count", "회", "부도횟수")}<span className="text-[#A3B3BD]">또는</span>{limitBox("rate", "%", "부도율")}이상</span>
      </section>
      <div className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-4">
        {([["부도 환자", `${now?.patients}명`], ["부도횟수", kind ? `${now?.total}회` : `${now?.total}회 (입원 ${now?.inn} · 외래 ${now?.out})`], ["전체 부도율", `${num(now?.rate ?? 0)}%`], ["주시환자", `${now?.watched}명`]] as const).map(([l, v], i) => { const s = stats.find(x => x.label === l), watched = !!now?.watched; return (
          <div key={l} className={`rounded-lg px-4 py-2.5 shadow-[0_0_0_1px_#DCE5EA] ${i === 3 && watched ? "bg-[#FDF1EF]" : "bg-white"}`}><p className="text-[13px] text-[#5B7180]">{l}</p><p className={`text-[22px] font-bold tabular-nums ${i === 3 && watched ? "text-[#B3261E]" : ""}`}>{data ? v : "–"}</p>{s && <p className="text-[13px] tabular-nums text-[#7C93A2]">작년 같은 기간 {num(s.was)}{s.unit} · <NoShowDelta s={s} /></p>}</div>
        ); })}
      </div>
      {yearly && data && old && old.key === oldKey && <Suspense fallback={<div className="mt-3 h-72 animate-pulse rounded-lg bg-white" />}><NoShowYear stats={stats} now={kind ? data.list.filter(x => x.type === kind) : data.list} was={kind ? old.data.list.filter(x => x.type === kind) : old.data.list} dates={[from, to]} wasDates={[pf, pt]} unfinished={to > today} /></Suspense>}

      <section className="mt-3 rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]">
        <div data-xl="skip" className="flex flex-wrap items-center gap-2 px-4 py-2.5">
          <span className="text-[14px] text-[#5B7180]">{chosen.length ? `환자 ${chosen.length}명을 골랐어요` : "보낼 환자를 표에서 골라 주세요"}</span>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <button type="button" disabled={!chosen.length} title={chosen.length ? undefined : "환자를 고르고 눌러 주세요"} onClick={() => setSending("kakao")} className="h-9 rounded-md bg-[#FEE500] px-3.5 text-[14px] font-semibold text-[#191600] hover:brightness-95 disabled:opacity-50">카카오톡으로 보내기</button>
            <button type="button" disabled={!chosen.length || !data?.smsReady} title={!data?.smsReady ? "팀장이 「자동 문자 설정」에서 문자 연결을 먼저 해야 해요" : chosen.length ? undefined : "환자를 고르고 눌러 주세요"} onClick={() => setSending("sms")} className="h-9 rounded-md bg-[#0E6B78] px-3.5 text-[14px] font-semibold text-white hover:bg-[#0B5862] disabled:opacity-45">문자 보내기</button>
            <ExcelBar down={down} up={up} blank={blank} disabled={busy || !data} onSaved={reload} />
            <button type="button" aria-expanded={panel === "log"} onClick={() => setPanel(p => (p === "log" ? "" : "log"))} className={`${btn} ${panel === "log" ? "border-[#0E6B78] bg-[#E3F0F2]" : ""}`}>보낸 문자</button>
            <button type="button" aria-expanded={panel === "sms"} onClick={() => setPanel(p => (p === "sms" ? "" : "sms"))} className={`${btn} ${panel === "sms" ? "border-[#0E6B78] bg-[#E3F0F2]" : ""}`}>자동 문자 설정</button>
          </div>
        </div>
        {(msg.ok || msg.error) && <p data-xl="skip" role="status" className={`px-4 pb-2 text-[14px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok}</p>}
        {panel && data && <div data-xl="skip" className="border-t border-[#E3EAEE] p-4">{panel === "sms" ? <SmsSetting limit={data.limit} onChanged={reload} /> : <SmsHistory tick={tick} />}</div>}
        <div className="overflow-x-auto border-t border-[#E3EAEE]">
          <table className="w-full min-w-[1120px] text-[15px]">
            <thead className="bg-[#F5F8FA] text-[14px] text-[#3B5566]"><tr>
              <th className="w-10 pl-4"><input type="checkbox" aria-label="모두 고르기" checked={all} onChange={() => setPicked(all ? [] : shown.map(r => r.key))} className="h-4 w-4 accent-[#0E6B78]" /></th>
              {COLS.map(c => { const on = sort.key === c.key; return (
                <th key={c.key} aria-sort={on ? (sort.down ? "descending" : "ascending") : "none"} className="p-0 font-medium">
                  <button type="button" title={`${c.title ? `${c.title}. ` : ""}눌러서 ${on && sort.down ? "오름차순" : on ? "내림차순" : "정렬"}`} onClick={() => setSort({ key: c.key, down: on ? !sort.down : startsDown(c.key) })}
                    className={`flex w-full items-center gap-1 whitespace-nowrap px-3 py-2.5 hover:bg-[#E9F1F4] ${c.right ? "justify-end" : ""} ${on ? "font-semibold text-[#0B5862]" : ""}`}>{c.label}<span aria-hidden className={`text-[11px] ${on ? "" : "text-[#B5C3CC]"}`}>{on ? (sort.down ? "▼" : "▲") : "↕"}</span></button>
                </th>
              ); })}
            </tr></thead>
            <tbody>
              {shown.map(r => (
                <Fragment key={r.key}>
                  <tr className={`border-t border-[#E6ECF0] ${r.watch ? "bg-[#FFF7F5]" : ""}`}>
                    <td className="pl-4"><input type="checkbox" aria-label={`${r.name} 고르기`} checked={picked.includes(r.key)} onChange={() => setPicked(p => (p.includes(r.key) ? p.filter(k => k !== r.key) : [...p, r.key]))} className="h-4 w-4 accent-[#0E6B78]" /></td>
                    <td className="px-3 py-2 font-semibold"><button type="button" aria-expanded={open === r.key} onClick={() => setOpen(o => (o === r.key ? "" : r.key))} title="눌러서 날짜별 기록 보기" className="text-left underline-offset-4 hover:underline">{r.name}<span aria-hidden className={`ml-1 inline-block text-[11px] text-[#8A9BA6] ${open === r.key ? "rotate-180" : ""}`}>▾</span></button></td>
                    <td className="whitespace-nowrap px-3 py-2 text-[14px]">{r.kinds.map(([k, n]) => <span key={k} className={`mr-1 rounded px-1.5 py-0.5 ${k === "입원" ? "bg-[#FCE8EF] text-[#8A1F44]" : k === "외래" ? "bg-[#E3F0F2] text-[#0B5862]" : "bg-[#EEF3F6] text-[#5B7180]"}`}>{k}{r.kinds.length > 1 && ` ${n}`}</span>)}</td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums">{r.count}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-[#5B7180]">{r.booked}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{num(r.rate)}%</td>
                    <td className="px-3 py-2">{r.parts.map(p => <span key={p} className="mr-2 inline-flex items-center gap-1 whitespace-nowrap"><span className="h-2 w-2 rounded-full" style={{ background: PART_COLOR[p] ?? "#8A9BA6" }} />{p}</span>)}</td>
                    <td className="px-3 py-2">{r.staff.join(", ") || "—"}</td>
                    <td className="px-3 py-2 text-[14px]">{r.reasons.map(([k, n]) => `${k} ${n}`).join(", ")}</td>
                    <td className="whitespace-nowrap px-3 py-2">{r.watch ? <span className="rounded-full bg-[#B3261E] px-2.5 py-0.5 text-[13px] font-semibold text-white">주시</span> : <span className="text-[#A3B3BD]">—</span>}
                      {r.mode && <span className="ml-1.5 text-[12px] text-[#7C93A2]">{WATCH_LABEL[r.mode]}</span>}
                      {apart && w && data && <span title={`${spanText(data.limit.span)} ${wText}`} className="block text-[12px] tabular-nums text-[#7C93A2]">{spanText(data.limit.span)} {w.by[r.key]?.count ?? 0}회 · {num(w.by[r.key]?.rate ?? 0)}%</span>}</td>
                    <td className="px-3 py-1.5"><input key={r.phone} inputMode="tel" defaultValue={r.phone && phoneText(r.phone)} placeholder="010-0000-0000" maxLength={20} aria-label={`${r.name} 전화번호`} onBlur={e => { const v = e.target.value.trim(); if (v !== (r.phone && phoneText(r.phone))) savePatient(r, { phone: v }); }} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} className={`${inputCls} w-40 py-1 tabular-nums`} /></td>
                  </tr>
                  {open === r.key && (
                    <tr className="bg-[#FAFCFD]"><td colSpan={COLS.length + 1} className="px-4 py-3">
                      <div role="radiogroup" aria-label={`${r.name} 주시 설정`} className="mb-2.5 flex flex-wrap items-center gap-1.5 text-[14px]"><span className="font-medium">주시 설정</span>
                        {(Object.keys(WATCH_LABEL) as Watch[]).map(k => <button key={k} type="button" role="radio" aria-checked={r.mode === k} onClick={() => r.mode !== k && savePatient(r, { watch: k })} className={`rounded-md border px-2.5 py-1 ${r.mode === k ? "border-[#0E6B78] bg-[#0E6B78] font-semibold text-white" : "border-[#C9D6DE] bg-white hover:border-[#0E6B78]"}`}>{WATCH_LABEL[k]}{!k && data && ` (${limitText(data.limit)})`}</button>)}</div>
                      <ul className="grid gap-1 text-[14px] sm:grid-cols-2 lg:grid-cols-3">
                        {r.items.map((x, i) => (
                          <li key={i} className="flex flex-wrap items-center gap-x-2 rounded border border-[#E3EAEE] bg-white px-2.5 py-1.5"><b className="tabular-nums">{dateKo(x.date)}</b><span>{x.type}{x.times > 1 && ` ${x.times}회`}</span><span className="text-[#5B7180]">{x.staff}</span><span>{x.reason || "사유 없음"}</span>
                            {x.id ? <><span className="rounded bg-[#EEF3F6] px-1.5 text-[12px] text-[#5B7180]">엑셀</span><button type="button" aria-label={`${dateKo(x.date)} 기록 지우기`} onClick={() => { if (confirm(`${dateKo(x.date)} ${x.name} 부도기록을 지울까요?`)) run(async () => { await api(`/api/noshow/record/${x.id}`, { method: "DELETE" }); reload(); return "기록을 지웠어요"; }); }} className="ml-auto text-[#A42A22] hover:underline">지우기</button></>
                              : !x.listed && <span className="rounded bg-[#FFF4DC] px-1.5 text-[12px] text-[#7A5200]" title="마감 보고의 미실시 환자에는 있지만 그날 시작 전 보고의 명단에는 없어요">명단에 없음</span>}</li>
                        ))}
                      </ul>
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          {data && !shown.length && <p className="p-8 text-center text-[#5B7180]">{rows.length ? "조건에 맞는 환자가 없어요." : "이 기간에는 부도 환자가 없어요."}</p>}
          {!data && !msg.error && <p className="p-8 text-center text-[#5B7180]">불러오는 중이에요…</p>}
        </div>
      </section>
      <p className="mt-3 text-[13px] leading-relaxed text-[#6B8392] [word-break:keep-all]">시작 전 보고의 명단과 마감 보고의 미실시 환자를 대조해서 만들어요. 마감 보고를 아직 안 냈으면 시작 전 보고의 미실시 체크를 써요. 이름이 같으면 같은 환자로 봐요.</p>
      {sending === "sms" && <SendSms rows={chosen} onClose={() => setSending("")} onSent={sent} />}
      {sending === "kakao" && <SendKakao rows={chosen} template={data?.kakao ?? null} leader={leader} onClose={() => setSending("")} onSent={sent} />}
    </main>
  );
}
