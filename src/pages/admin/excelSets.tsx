// 「엑셀」 메뉴에 모아 둔 자료들. 메뉴마다의 내려받기·올리기와 같은 함수를 쓰므로 어디서 해도 같은 파일이고, 올리면 본 메뉴에 바로 들어간다.
import type { Screen } from "../../components/Screens";
import { type Config, type Member, type View, addDays, datesBetween, personColors } from "../../domain";
import { fetchRange } from "../../lib/adminData";
import { api } from "../../lib/api";
import type { Plan, Source } from "../../lib/excelPlan";
import type { HistoryData } from "../../lib/history";
import type { DayData } from "../../lib/schedule";
import type { Me } from "../../lib/session";
import type { Sheet } from "../../lib/xl/book";

export type Env = {
  from: string; to: string; today: string; me: Me; admin: boolean; leader: boolean; config: Config; can: (k: View) => boolean; withLeader: boolean; setConfig: (c: Config) => void;
  draw: (list: Screen[]) => Promise<Sheet[]>; /** 한 파일을 만드는 동안 같은 자료를 두 번 읽지 않는다 */ once: <T>(key: string, fn: () => Promise<T>) => Promise<T>;
};
export type XlSet = {
  key: string; label: string; about: string; /** 올릴 때 읽는 시트 */ reads: string[]; /** 같은 시트를 읽는 것끼리는 한 번만 올린다 */ same?: string;
  show: (e: Env) => boolean; down: (e: Env) => Promise<Sheet[]>; blank?: (e: Env) => Promise<Sheet[]>; up?: (s: Source, e: Env) => Promise<Plan | null>; /** 올릴 수 있는가 */ edit?: (e: Env) => boolean;
};
/** 하루씩 읽는 자료(인수인계, 전체스케줄)는 기간의 마지막 31일까지만 담는다. */
export const DAY_MAX = 31;
export const dayFrom = (from: string, to: string) => { const a = addDays(to, 1 - DAY_MAX); return a > from ? a : from; };

const days = (e: Env) => e.once("days", async () => {
  const list = datesBetween(dayFrom(e.from, e.to), e.to), out: { date: string; d: DayData }[] = [];
  // 서버가 밀리지 않게 여섯 날씩 읽는다.
  for (let i = 0; i < list.length; i += 6) out.push(...await Promise.all(list.slice(i, i + 6).map(async date => ({ date, d: await api<DayData>(`/api/schedule?date=${date}`) }))));
  return out;
});
const range = (e: Env) => e.once("range", () => fetchRange(e.from, e.to));
const members = (e: Env) => e.once("members", async () => (await api<{ members: Member[] }>("/api/members")).members);
/** 현황판·통계·분석이 같이 쓰는 자료 시트(일일집계, 상세내역, 수가및점수통계) */
const tables = (e: Env) => e.once("tables", async () => (await import("../../lib/excel")).buildWorkbook(await range(e), e.from, e.to));
const span = (e: Env) => ({ from: e.from, to: e.to });
const canPut = (e: Env) => async () => { const { canEditSchedule } = await import("../../lib/schedule"); return (id: number, date: string, d: DayData) => canEditSchedule({ all: d.all, canReport: e.can("report"), me: e.me.id, today: e.today }, id, date); };
const detail = { reads: ["상세내역"], same: "detail", edit: (e: Env) => e.admin, up: async (s: Source, e: Env) => (await import("../../lib/excelDetail")).detailPlan(s, e.today), blank: async (e: Env) => (await import("../../lib/excel")).templateWorkbook(e.config) } satisfies Partial<XlSet>;
const yes = () => true;

export const SETS: XlSet[] = [
  { key: "hand", label: "인수인계", about: "일일보고 > 업무시작 전 보고. 환자마다 치료, 장비, 메모", reads: ["인수인계"], show: e => e.can("schedule"), edit: yes,
    down: async e => { const [x, d] = await Promise.all([import("../../lib/excelHand"), days(e)]); return x.handSheets(d, e.me.id, e.config); },
    blank: async e => (await import("../../lib/excelHand")).handBlank(e.config, e.today, e.me),
    up: async (s, e) => (await import("../../lib/excelHand")).planHand(s, e.config, e.today, await canPut(e)()) },
  { key: "schedule", label: "전체스케줄", about: "치료사와 시간마다의 환자", reads: ["스케줄"], show: e => e.can("schedule"), edit: yes,
    down: async e => {
      const [x, d] = await Promise.all([import("../../lib/excelSchedule"), days(e)]);
      if (d.length > 1) return x.scheduleSheets(d, e.config);
      const Page = (await import("../Schedule")).default;
      return x.scheduleSheets(d, e.config, (await e.draw([{ name: "전체스케줄 화면", node: <Page fixed={e.to} /> }]))[0]);
    },
    blank: async e => (await import("../../lib/excelSchedule")).scheduleBlank(e.today, e.me),
    up: async (s, e) => (await import("../../lib/excelSchedule")).schedulePlan(s, e.config, e.today, await canPut(e)()) },
  { key: "leave", label: "휴가", about: "휴가, 반차, 대체휴가, 행사, 생일, 메모, 토요근무. 올리면 새 일정만 더해요", reads: ["휴가"], show: e => e.can("leave"), edit: yes,
    down: async e => { const [x, m] = await Promise.all([import("../../lib/excelLeave"), members(e)]), colors = personColors(m, e.config.personColors); return x.leaveBook(e.from, e.to, { me: e.me, admin: e.admin, members: m, colorOf: id => colors.get(id) ?? "#475569" }); },
    blank: async e => (await import("../../lib/excelLeave")).leaveBlank(e.today, e.me.name),
    up: async (s, e) => (await import("../../lib/excelLeave")).planLeave(s, { me: e.me, admin: e.admin, members: await members(e) }) },
  { key: "journal", label: "팀장일지", about: "일지와 월별 중점사항", reads: ["팀장일지", "월별중점사항"], show: e => e.can("journal"), edit: e => e.leader,
    down: async e => { const x = await import("../../lib/excelJournal"); return x.journalSheets(await x.loadJournal(e.from, e.to), e.config); },
    blank: async e => (await import("../../lib/excelJournal")).journalBlank(e.config),
    up: async (s, e) => (await import("../../lib/excelJournal")).planJournal(s, e.config) },
  { key: "jobs", label: "직무관리", about: "주업무와 보조업무. 올리면 내 것만 바뀌어요. 기간과 관계없이 모두 담아요", reads: ["직무관리"], show: yes, edit: yes,
    down: async e => {
      const [x, { jobs }, m, Page] = await Promise.all([import("../../lib/excelJobs"), api<{ jobs: import("../../lib/excelJobs").Job[] }>("/api/jobs"), e.leader ? members(e) : [], import("../Jobs")]);
      return x.jobSheets(jobs, [e.me, ...m.filter(y => y.id !== e.me.id)], (await e.draw([{ name: "직무관리 화면", node: <Page.default /> }]))[0]);
    },
    blank: async e => (await import("../../lib/excelJobs")).jobBlank(e.me),
    up: async (s, e) => (await import("../../lib/excelJobs")).planJobs(s, e.me) },
  { key: "history", label: "내 이력", about: "내가 낸 보고와 점수. 내려받기만 있어요", reads: [], show: yes,
    down: async e => {
      const [x, h, d, Page] = await Promise.all([import("../../lib/excelHistory"), import("../../lib/history"), api<HistoryData>(`/api/reports/history?from=${e.from}&to=${e.to}`), import("../History")]);
      return x.historySheets(h.historyDays(d, e.from, e.to, e.me, e.today, e.config), e.me.name, e.today, e.config, await e.draw([{ name: "내 이력 화면", node: <Page.default fixed={span(e)} /> }]));
    } },
  { key: "noshow", label: "부도율관리", about: "부도 환자, 부도 기록, 전화번호와 주시 설정", reads: ["부도환자", "부도기록"], show: e => e.can("noshow"), edit: yes,
    down: async e => {
      const [x, n, d, Page] = await Promise.all([import("../../lib/excelNoShow"), import("../../noshow"), api<import("../../lib/excelNoShow").NoShowData>(`/api/noshow?from=${e.from}&to=${e.to}`), import("../NoShow")]);
      return x.noShowSheets(n.byPatient(d.list, d.booked, d.patients, d.limit, "", d.watch.by), (await e.draw([{ name: "부도율관리 화면", node: <Page.default fixed={span(e)} /> }]))[0]);
    },
    blank: async () => (await import("../../lib/excelNoShow")).noShowBlank(),
    up: async s => (await import("../../lib/excelNoShow")).noShowPlan(s) },
  { key: "board", label: "현황판", about: "항목마다의 건수와 점수. 올릴 때는 상세내역 시트를 읽어요", show: e => e.can("admin"), ...detail,
    down: async e => { const Page = (await import("./Dashboard")).default; return [...await e.draw([{ name: "현황판", node: <Page fixed={span(e)} /> }]), ...await tables(e)]; } },
  { key: "stats", label: "통계", about: "치료실·개인 비교와 항목마다의 그래프. 올릴 때는 상세내역 시트를 읽어요", show: e => e.can("stats"), ...detail,
    down: async e => { const [s, d] = await Promise.all([import("./StatsView"), range(e)]); return [...await e.draw(s.statScreens(d, e.from, e.to, e.withLeader)), ...await tables(e)]; } },
  { key: "analysis", label: "분석", about: "팀·치료실·개인 분석과 분석 더보기. 올릴 때는 상세내역 시트를 읽어요", show: e => e.can("analysis"), ...detail,
    down: async e => {
      const { prevRange } = await import("../../lib/period"), [pf, pt] = prevRange("custom", e.from, e.to);
      const [x, s, l, d, p, ext] = await Promise.all([import("../../lib/excelAnalysis"), import("../analysis/sheets"), import("../analysis/Layout"), range(e), fetchRange(pf, pt), import("../../lib/extData").then(m => m.fetchExt(true))]);
      const ctx = l.analysisCtx(d, p, { from: e.from, to: e.to, pf, pt, yearly: false, today: e.today, ext });
      return x.analysisWorkbook(ctx, e.today, await e.draw(s.analysisScreens(ctx).map(y => ({ ...y, node: <l.FixedAnalysis ctx={ctx}>{y.node}</l.FixedAnalysis> }))));
    } },
  { key: "fees", label: "치료항목 수가", about: "설정의 치료항목 수가. 기간과 관계없어요", reads: ["치료항목 수가"], show: e => e.can("settings"), edit: e => e.leader,
    down: async e => (await import("../../lib/excelFees")).feeSheets(e.config),
    blank: async e => (await import("../../lib/excelFees")).feeBlank(e.config),
    up: async (s, e) => (await import("../../lib/excelFees")).feePlan(s, e.setConfig) },
];

/** 여러 자료를 한 파일로. 화면 시트를 앞에, 표를 뒤에 놓고, 현황판·통계·분석이 같이 쓰는 표는 한 번만 넣는다. */
export function combine(parts: { label: string; sheets: Sheet[] }[]): Sheet[] {
  const screens: Sheet[] = [], data: Sheet[] = [], guides: Sheet[] = [], shared = new Set<string>();
  for (const { label, sheets } of parts) for (const s of sheets) {
    if (s.screen) { screens.push(s); continue; }
    if (s.name === "작성법" || s.name === "안내") { const name = `${s.name} (${label})`; guides.push({ ...s, name }); continue; }
    if (shared.has(s.name)) continue;
    shared.add(s.name); data.push(s);
  }
  return [...screens, ...data, ...guides];
}
/** 파일 하나를 메뉴마다 나눠 읽는다. 견주는 것은 모두 저장하기 전의 내용으로 한다. */
export async function planAll(file: File, sets: XlSet[], e: Env): Promise<Plan[]> {
  const { readBook } = await import("../../lib/excelPlan"), wb = await readBook(file), has = (s: XlSet) => s.reads.some(n => wb.Sheets[n]), done = new Set<string>(), out: Plan[] = [];
  // 「상세내역」은 하루 보고를 통째로 바꾸므로 맨 먼저 한다.
  for (const s of [...sets].sort((a, b) => Number(b.same === "detail") - Number(a.same === "detail"))) {
    const id = s.same ?? s.key;
    if (!s.up || !has(s) || done.has(id)) continue;
    done.add(id);
    if (!s.edit?.(e)) { out.push({ title: s.label, lines: [], problems: [], skipped: ["올릴 권한이 없는 자료"], same: 0, save: async () => "" }); continue; }
    try { const p = await s.up(wb, e); if (p) out.push(p); }
    catch (err) { out.push({ title: s.label, lines: [], problems: [(err as Error).message], skipped: [], same: 0, save: async () => "" }); }
  }
  if (!out.length) throw new Error("고른 메뉴의 시트를 파일에서 찾지 못했어요. 내려받은 파일이나 빈양식의 시트 이름을 그대로 두어 주세요");
  // 시작 전 보고는 상세내역·인수인계·스케줄 세 시트에 함께 들어 있다. 한 시트만 고친 파일을 올리면 고치지 않은 상세내역이 되돌릴 수 있어 체크를 빼 두고 알려 준다.
  const detail = out.find(p => p.title.includes("상세내역"));
  if (out.length > 1 && detail?.lines.some(l => l.text.endsWith("시작 전 보고")) && ["인수인계", "스케줄"].some(n => wb.Sheets[n])) {
    detail.off = true;
    detail.note = `시작 전 보고는 인수인계와 스케줄 시트에도 있어서 체크를 빼 두었어요. 상세내역 시트를 고쳤으면 체크해 주세요. 체크하면 그 보고가 상세내역 시트의 내용으로 바뀌어요. ${detail.note ?? ""}`;
  }
  return out;
}
