import { type FormEvent, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { lanesOf, type Lane } from "../lib/lanes";
import ScheduleExcel from "../components/ScheduleExcel";
import { ask } from "../lib/ask";
import DragTip from "../components/DragTip";
import SameGear, { type GearUser } from "../components/SameGear";
import { OFF, inputCls } from "../components/fields";
import {
  HALF_LABEL, MAIN_TX, type Member, PARTS, PART_COLOR, PATIENT_TYPES, type Patient, type StartReport,
  addDays, blankPatient, coverOf, cptType, dateKo, emptyStart, equipOf, equipUses, fitEquip, halfOf, halfOff, isCpt, makeSlots, normalizeStart, onLeave, sameTime, personColors, schedulePatients, timeKo,
} from "../domain";
import Tip from "../components/Tip";
import { ApiError, api } from "../lib/api";
import { type DayData, type Loaded, type LoadedItem, type Report, LOADED_MAX, keptHalves, canEditSchedule, dayStart, fitTime, placed } from "../lib/schedule";
import { useSession } from "../lib/session";

/** 환자 한 명의 자리: 치료사, 시간, 그 시간 안에서 몇 번째 */
type Spot = { member: number; time: string; i: number };
/** 불러온 스케줄의 환자는 자리 번호(i)가 LOAD 부터다. LOAD 를 뺀 수가 loads 의 차례다. */
const LOAD = 10_000;
type Load = LoadedItem & { /** 누구의 불러온 스케줄인가 */ row: Loaded; /** 그 목록에서의 차례 */ k: number };
type Col = { /** 낸 뒤에 휴가를 넣어도 환자를 그대로 보일 구간 */ keep: { am: boolean; pm: boolean }; /** 불러온 스케줄(이 사람의 것) */ loaded?: Loaded; /** 치료사 칸에는 없고 장비사용에만 나오는 사람(설정에서 뺀 팀장) */ side: boolean; m: Member; report?: Report; start: StartReport; /** 아직 안 낸 보고라 전체스케줄에서 옮긴 환자(moved)만 보이는 칸 */ onlyMoved: boolean; off: boolean; /** 장비사용에서만 쓰는, 아직 안 낸 보고. at 은 적어 둔 때이고 비었으면 아직 서버에 없다 */ draft?: { start: StartReport; at: string }; half?: "am" | "pm"; can: boolean; slots: ReturnType<typeof makeSlots>; count: number; tx: [string, number][] };

/** 장비사용의 한 줄. waiting 은 아직 내지 않은 보고의 환자다. 여기서 고치면 그 사람이 적던 시작 전 보고가 바뀌고, 낸 것으로 치지 않는다. */
type Use = { p: Patient; c: Col; time: string; i: number; from: number; to: number; clash: boolean; waiting: boolean };
/** 고치는 창. gear 는 장비사용에서 열었을 때의 장비, others 는 그 시간에 장비 없이 있는 환자들(골라서 바로 장비를 줄 수 있다) */
type Edit = { from: Spot | null; to: Spot; patient: Patient; gear?: string; others?: { at: Spot; p: Patient; staff: string }[] };

/** put 의 조건. sure: 같은 시간대 질문에 「예」, gear: 장비사용에서 고침, was: 고치기 전의 환자, again: 그 사이 바뀌어 한 번 더 해 보는 중, copyOf: 복사할 때 원래 환자의 치료사 */
type How = { sure?: boolean; gear?: boolean; was?: Patient; again?: boolean; copyOf?: number; /** 불러온 스케줄에서 복사할 때 원래 자리 */ load?: Spot };
/** 끄는 방법: 그냥 끌면 옮기기, Ctrl 은 복사, Alt 는 확장 */
type Mode = "" | "복사" | "확장";
const modeOf = (e: { ctrlKey: boolean; metaKey: boolean; altKey: boolean }): Mode => (e.ctrlKey || e.metaKey ? "복사" : e.altKey ? "확장" : "");
/** 끄는 중에 누른 키. 한글 자판에서는 오른쪽 Alt 가 한/영, 오른쪽 Ctrl 이 한자라 altKey·ctrlKey 가 켜지지 않는다. */
const keyMode = (k: KeyboardEvent): Mode => (k.key === "Control" || k.key === "Meta" || k.key === "HanjaMode" || k.code === "ControlRight" || k.code === "Lang2" ? "복사" : k.key === "Alt" || k.key === "AltGraph" || k.key === "HangulMode" || k.code === "AltRight" || k.code === "Lang1" ? "확장" : "");
/** 환자에 커서를 대면 나오는 설명 */
const DRAG_HELP: [string, string][] = [["끌기", "다른 칸으로 옮겨요"], ["Ctrl + 끌기", "그대로 두고 하나 더 복사해요"], ["Alt + 끌기", "이름은 그대로 두고 아래나 위로 칸만 넓혀요. 이름이 있는 칸으로 끌면 원래대로 줄어요"]];
const NO_HELP: typeof DRAG_HELP = [];
/** 장비사용에서 보는 치료사: 아직 안 냈으면 적던 보고를 쓴다. */
const inGearView = (c: Col, lunch: Parameters<typeof makeSlots>[1]): Col => (c.draft ? { ...c, start: c.draft.start, slots: makeSlots(c.draft.start.interval, lunch) } : c);
const LOAD_HELP = "업무시작전 보고에서 제출한 마지막 데이터와 해당 날짜(전체스케줄에 표시된 날짜)의 고정된 값을 반영합니다. 환자의 이름 앞에 이전 치료사의 성이 표시됩니다. 그 직원이 일일보고를 할 때까지 그대로 유지됩니다.";
const tick = () => new Promise<void>(r => { window.setTimeout(r, 0); });
const STEP = 10, FIRST = 8 * 60 + 30, LAST = 17 * 60 + 30;
const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** 머리 두 줄 뒤에 10분마다 한 줄. 30분·20분 간격을 한 표에서 시간에 맞게 겹쳐 놓는다. */
const line = (m: number) => (Math.min(m, LAST) - FIRST) / STEP + 2;
/** 치료사 한 명의 가장 좁은 너비(rem). 여덟아홉 명이 일일 보고와 같은 너비에 스크롤 없이 들어간다. */
const COL = 7.25, COL_TIGHT = 6.25;
/** 장비 한 칸의 가장 좁은 너비(rem). 「홍길동/양」이 들어간다. */
const GEAR = 4.75;
/** 같은 시간대에 두 명이 쓰는 장비 칸의 가장 좁은 너비. 이름 세 글자가 좌우로 들어간다. */
const PAIR = 5.5;
/** 표의 30분 칸들 */
const slots30 = Array.from({ length: (LAST - FIRST) / 30 }, (_, i) => FIRST + i * 30);
const nav = "h-10 rounded-md border border-[#C9D6DE] bg-white px-3 text-[15px] hover:border-[#0E6B78]";
/** 불러온 스케줄의 테두리(보라색 점선) */
const LOADED = "border-dashed border-[#7A4FB5]!";
/** 이름이 CPT 인 환자의 빗금. 외래·입원의 파란 바탕 위에서 모두 보이는 차분한 남색이다. */
const CPT = "bg-[repeating-linear-gradient(135deg,transparent_0_7px,rgb(29_58_110/0.28)_7px_8.75px)]";
/** 장비사용의 이름표. 외래환자는 더 진한 녹색이다. */
/** 날짜 옆 인원 칸과 그 숫자 */
const tally = "inline-flex items-baseline gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[14px] font-semibold", tallyNo = "text-[18px] font-extrabold leading-[1.3] tabular-nums";
/** 같은 시간에 한 장비를 둘이 쓰는 표시. 외래·입원 색은 그대로 두고 테두리만 붉게 한다 */
const CLASH = "border-[#D92D20]!";
const gearTone = (type: Patient["type"] | undefined) => (type === "외래" ? "border-[#3F8E5C] bg-[#93D3A7] text-[#0B3A1F]" : "border-[#A9D3B6] bg-[#E3F5E8] text-[#17512F]");
const KINDS = [["", "전체보기"], ["외래", "외래환자만 보기"], ["입원", "입원환자만 보기"]] as const;
const typeTone = (p: Patient) => (p.type === "입원" ? "border-[#8FB6DD] bg-[#E9F2FC]" : p.type === "외래" ? "border-[#2B63AB] bg-[#8FBCEC]" : "border-[#D3DEE5] bg-white");

/** 전체스케줄. 치료사들이 낸 시작 전 보고를 가로 치료사, 세로 시간으로 한꺼번에 본다. 일일 보고와 같은 자료라 어느 쪽에서 고쳐도 같이 바뀐다. */
export default function Schedule({ fixed }: { /** 엑셀에 옮기려고 정해진 날만 그릴 때 */ fixed?: string }) {
  const { me, today, config, can, ui, saveUi } = useSession(), canReport = can("report");
  const [date, setDate] = useState(fixed ?? today);
  const [data, setData] = useState<{ date: string; d: DayData } | null>(null);
  const [part, setPart] = useState("");
  // 외래나 입원 환자만 본다. 인원도 보이는 환자만 센다.
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("");
  /** 위의 인원 칸에서 고른 치료. 비었으면 모두 */
  const [tx, setTx] = useState("");
  const seen = (p: Patient) => (!kind || p.type === kind) && (!tx || p.tx.includes(tx));
  /** 빈 칸에 새로 넣는 환자: 보고 있는 구분과 치료를 미리 고른다. */
  const fresh = (): Patient => ({ ...blankPatient(), type: kind, tx: tx ? [tx] : [] });
  const [edit, setEdit] = useState<Edit | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  // 장비사용 창을 켜고 끈다. 이 브라우저에 기억한다.
  const gearOn = ui.gear !== false;
  const toggleGear = () => saveUi({ gear: !gearOn });
  const [shared, setShared] = useState<{ gear: string; users: GearUser[]; go: () => void } | null>(null);
  const all = !!data?.d.all;
  const box = useRef<HTMLDivElement>(null), page = useRef<HTMLElement>(null);
  const asked = useRef(date);
  asked.current = date;

  const turn = useRef(0);
  const load = useCallback(async () => {
    const n = ++turn.current, d = await api<DayData>(`/api/schedule?date=${date}`);
    // 늦게 온 옛 답이 방금 옮긴 것을 되돌려 보이지 않게, 가장 나중에 물은 것만 쓴다.
    if (asked.current !== date || n !== turn.current) return;
    // 바뀐 것이 없으면 다시 그리지 않는다.
    setData(old => (old?.date === date && JSON.stringify(old.d) === JSON.stringify(d) ? old : { date, d }));
  }, [date]);
  useEffect(() => {
    setEdit(null); setShared(null); setMsg({});
    load().catch(e => { if (asked.current === date) setMsg({ error: (e as Error).message }); });
    const again = () => { if (!document.hidden) load().catch(() => { /* 다음 번에 다시 */ }); };
    const t = window.setInterval(again, 20_000);
    document.addEventListener("visibilitychange", again); window.addEventListener("pt:news", again); window.addEventListener("pt:equip", again);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", again); window.removeEventListener("pt:news", again); window.removeEventListener("pt:equip", again); };
  }, [load, date]);

  const everyone = useMemo<Col[]>(() => {
    if (!data || data.date !== date) return [];
    const { members, away, leaves, halves } = data.d;
    // 팀장은 설정에서 보이기로 했을 때만 members 에 있다.
    const list = [...PARTS, "관리"].flatMap(p => members.filter(m => m.part === p)), listed_ = new Set(list.map(m => m.id));
    return [...list, ...[...members, ...away].filter(m => !listed_.has(m.id))].map(m => {
      const { report, start: sent } = dayStart(data.d, m.id, date), left = report ? undefined : data.d.drafts.find(x => x.member_id === m.id), own = left && normalizeStart(left.data);
      // 안 낸 사람에게 옮긴 환자는 그 사람이 적던 보고에 들어 있다. 옮긴 환자만 점선으로 보인다.
      const onlyMoved = !!own && Object.values(own.slots).some(l => l.some(p => p.moved)), start = onlyMoved ? own : sent;
      const keep = keptHalves(data.d, report), loaded = data.d.loaded.find(x => x.member_id === m.id);
      // 낸 보고도 적던 것도 없으면 불러온 스케줄의 시간 간격으로 그린다.
      const shape = loaded && !report && !onlyMoved ? { ...start, interval: loaded.interval, lunchOn: loaded.lunchOn } : start;
      const listed = schedulePatients(keep.am || keep.pm ? { ...start, halfAm: start.halfAm && !keep.am, halfPm: start.halfPm && !keep.pm } : start, config.lunch).filter(p => (!kind || p.type === kind) && (!onlyMoved || p.moved));
      const tx = MAIN_TX.flatMap((t): [string, number][] => { const n = listed.filter(p => p.tx.includes(t)).length; return n ? [[t, n]] : []; });
      return { side: !listed_.has(m.id), m, report, start: shape, keep, loaded, onlyMoved, ...(left && own ? { draft: { start: own, at: left.updated_at } } : {}), half: halfOf(halves, m.id, date), off: onLeave(leaves, m.id, date), can: canEditSchedule({ all, canReport, me: me?.id ?? 0, today }, m.id, date), slots: makeSlots(shape.interval, config.lunch), count: listed.length, tx };
    });
  }, [data, date, all, me, today, config.lunch, canReport, kind]);
  const cols = useMemo(() => everyone.filter(c => !c.side), [everyone]);
  /** 불러온 스케줄의 환자 모두. 옮긴 사람의 칸이 없으면 주인의 칸에 보인다. */
  const loads = useMemo<Load[]>(() => {
    const here = new Set(cols.map(c => c.m.id));
    return data?.date !== date ? [] : data.d.loaded.flatMap(row => row.list.map((x, k) => ({ ...x, member: here.has(x.member) ? x.member : row.member_id, row, k })));
  }, [data, date, cols]);
  /** 치료사와 칸(「번호|시간」)마다의 불러온 환자. 시간 간격이 다른 사람의 칸에서는 그 시간이 든 칸에 놓는다. */
  const loadAt = useMemo(() => {
    const out = new Map<string, { p: Patient; i: number }[]>(), byId = new Map(cols.map(c => [c.m.id, c]));
    loads.forEach((x, n) => {
      const c = byId.get(x.member), t = min(x.time), s = c?.slots.find(s => s.time === x.time) ?? c?.slots.find(s => min(s.time) <= t && t < min(s.time) + c.start.interval);
      if (s) { const key = `${x.member}|${s.time}`; out.set(key, [...(out.get(key) ?? []), { p: x.p, i: LOAD + n }]); }
    });
    return out;
  }, [loads, cols]);
  const canLoad = all && date >= today && !fixed;
  const shown = part ? cols.filter(c => c.m.part === part) : cols;
  
  /** 환자를 넣을 수 없는 시간인가(시간표에 없거나 닫은 점심). 휴가와 반차로 쉬는 시간에는 넣을 수 있다. */
  const closed = (c: Col, time: string) => {
    const s = c.slots.find(x => x.time === time);
    return !s || (s.part === "lunch" && !c.start.lunchOn);
  };

  // 장비사용: 장비마다 어느 시간에 누구의 환자가 쓰는가. 치료실을 골라 보아도 장비는 팀 전체를 보인다.
  const gear = useMemo(() => {
    const out = new Map<string, Use[]>(config.equipment.map(e => [e.id, []]));
    for (const x of everyone) { const c = inGearView(x, config.lunch); for (const u of equipUses(c.start, config.lunch)) out.get(u.equip)?.push({ ...u, p: c.start.slots[u.time][u.i], c, clash: false, waiting: !!c.draft }); }
    for (const l of out.values()) { l.sort((a, b) => a.from - b.from); for (const a of l) a.clash = !a.p.missed && l.some(b => b !== a && !b.p.missed && a.from < b.to && b.from < a.to); }
    return out;
  }, [everyone, config.equipment, config.lunch]);
  const useList = useMemo(() => [...gear].flatMap(([equip, l]) => l.map(u => ({ ...u, equip }))), [gear]);

  const latest = useRef({ everyone, useList, loads });
  latest.current = { everyone, useList, loads };
  /** 아직 내지도 적지도 않은 사람이 일일 보고를 열면 보게 될 내용. 장비사용의 빈 칸을 누를 때 읽는다. */
  const bases = useRef(new Map<string, StartReport>());
  const gearCol = (c: Col): Col => {
    if (c.report || c.draft) return inGearView(c, config.lunch);
    const b = bases.current.get(`${date}|${c.m.id}`);
    return b ? inGearView({ ...c, draft: { start: { ...b, halfAm: c.start.halfAm, halfPm: c.start.halfPm }, at: "" } }, config.lunch) : c;
  };

  /**
   * 아직 안 낸 보고로 다룰 사람인가. 여기서 옮기거나 넣어도 낸 것으로 치지 않고, 그 사람이 적던(없으면 마지막에 낸) 시작 전 보고에 더한다.
   * 본인이 자기 칸에 처음 넣는 것은 예전처럼 보고가 된다.
   */
  const toDraft = (c: Col) => !c.report && date >= today && (!!c.draft || c.m.id !== me?.id);
  /** 아직 안 낸 사람들의 처음 내용을 읽어 둔다. 못 읽었으면 false. */
  async function readBases() {
    const r = await api<{ bases: { member_id: number; data: StartReport | null }[] }>(`/api/schedule/bases?date=${date}`).catch(() => null);
    for (const b of r?.bases ?? []) bases.current.set(`${date}|${b.member_id}`, b.data ? normalizeStart(b.data) : emptyStart());
    return !!r;
  }

  /** from 에서 빼고(없으면 새로), to 에 patient 를 넣는다(없으면 지우기). 한 사람이나 두 사람의 보고를 한 번에 저장한다. */
  const row = useRef<Promise<void>>(Promise.resolve());
  /** 방금 옮긴 환자: 저장되기 전에 옛 자리의 이름표를 또 끌면 새 자리에서 이어서 옮긴다. */
  const last = useRef<{ from: Spot; to: Spot; name: string } | null>(null);
  /** 저장하는 사이에 또 옮겨도 버리지 않고 차례로 저장한다. */
  function put(from: Spot | null, to: Spot | null, patient: Patient, ok: string, how: How = {}) {
    row.current = row.current.then(tick).then(() => putNow(from, to, patient, ok, how)).catch(() => { /* 까닭은 putNow 가 알렸다 */ });
  }
  async function putNow(from: Spot | null, to: Spot | null, patient: Patient, ok: string, how: How) {
    if (asked.current !== date) return;
    if (how.load || (from && from.i >= LOAD)) return await putLoad(from, to, patient, ok, how);
    const target = to && latest.current.everyone.find(x => x.m.id === to!.member);
    if (!how.gear && target && toDraft(target) && !target.draft) {
      const ok = await readBases();
      if (asked.current !== date) return;
      if (!ok) { setMsg({ error: `${target.m.name}님의 스케줄을 읽지 못해 옮기지 않았어요. 잠시 뒤 다시 해 주세요` }); return; }
    }
    const list = latest.current.everyone.map(c => (how.gear || toDraft(c) ? gearCol(c) : c)), now = { everyone: list, useList: latest.current.useList };
    // 그 사이 같은 칸의 환자가 바뀌어 자리가 밀렸으면 이름으로 다시 찾는다.
    if (from && how.was) {
      const l = last.current, here = (s: Spot) => now.everyone.find(c => c.m.id === s.member)?.start.slots[s.time]?.some(p => p.name === how.was!.name);
      if (l && l.name === how.was.name && l.from.member === from.member && l.from.time === from.time && !here(from) && here(l.to)) from = { ...l.to };
      const at = now.everyone.find(c => c.m.id === from!.member)?.start.slots[from.time] ?? [];
      if (at[from.i]?.name !== how.was.name) {
        const i = at.findIndex(p => p.name === how.was!.name);
        if (i < 0) { setEdit(null); setMsg({ error: `그 사이 ${how.was.name}님의 스케줄이 다른 곳에서 바뀌었어요. 다시 해 주세요` }); return; }
        if (to && to.member === from.member && to.time === from.time) to = { ...to, i };
        from = { ...from, i };
      }
    }
    /** 환자가 바로 전에 있던 치료사 */
    const home = from?.member ?? how.copyOf;
    // 장비나 시간이 바뀌어 이미 쓰는 환자와 겹치게 되면 그래도 넣을지 묻는다.
    const c = to && now.everyone.find(x => x.m.id === to.member);
    if (!how.sure && c && to && !patient.missed) {
      const equip = (home !== undefined && home !== to.member ? fitEquip(patient, config, to.member) : patient).equip, was = from && now.everyone.find(x => x.m.id === from.member)?.start.slots[from.time]?.[from.i];
      if (equip && !(from && was && was.equip === equip && !was.missed && from.time === to.time && from.member === to.member && (patient.gearLong ?? 0) <= (was.gearLong ?? 0) && (patient.gearUp ?? 0) <= (was.gearUp ?? 0))) {
        const span = coverOf(c.start, config.lunch, to.time, patient, true), users = sameTime(now.useList.filter(u => !u.p.missed), equip, span.from, span.to).filter(u => !from || u.c.m.id !== from.member || u.time !== from.time || u.i !== from.i);
        if (users.length) { setShared({ gear: config.equipment.find(e => e.id === equip)?.name ?? "장비", users: users.map(u => ({ time: u.time, name: u.p.name, staff: u.c.m.name })), go: () => put(from, to, patient, ok, { ...how, sure: true }) }); return; }
      }
    }
    const next = new Map<number, StartReport>();
    const get = (id: number) => { const s = next.get(id) ?? structuredClone(now.everyone.find(c => c.m.id === id)!.start); next.set(id, s); return s; };
    if (from) {
      const list = get(from.member).slots[from.time];
      // 같은 칸이면 자리를 지키고 바꾼다.
      if (to && to.member === from.member && to.time === from.time) list[from.i] = patient; else list.splice(from.i, 1);
    }
    if (to && !(from && to.member === from.member && to.time === from.time)) {
      const s = get(to.member), time = fitTime(s, to.time, config.lunch), list = (s.slots[time] ?? []).filter(p => p.name.trim());
      const { moved: was, home: origin, ...q } = placed(s, time, home !== undefined && home !== to.member ? fitEquip(patient, config, to.member) : patient, config.lunch), first = origin ?? home, p: Patient = first !== undefined && first !== to.member ? { ...q, home: first } : q, seen = !!c && !c.report && (how.gear ? was : toDraft(c));
      list.splice(Math.min(to.i, list.length), 0, seen ? { ...p, moved: true } : p);
      s.slots[time] = list;
    }
    setBusy(true); setMsg({});
    try {
      await api("/api/schedule", { method: "PUT", json: { date, changes: [...next].map(([memberId, d]) => ({ memberId, data: d, ...(c => ((how.gear ? !c.report && date >= today : toDraft(c)) ? { draft: true, base: c.draft?.at ?? "" } : { base: c.report?.updated_at ?? "" }))(now.everyone.find(c => c.m.id === memberId)!) })) } });
      last.current = from && to && (from.member !== to.member || from.time !== to.time) ? { from, to, name: patient.name } : null;
      setEdit(null); setMsg({ ok });
      await load();
    } catch (e) {
      // 그 사이 본인의 일일 보고가 저장된 것이면, 새 내용을 읽어 그 위에 한 번 더 한다.
      if (e instanceof ApiError && e.status === 409) {
        await load().catch(() => {});
        if (!how.again) { await tick(); return await putNow(from, to, patient, ok, { ...how, again: true }); }
        setEdit(null);
      }
      setMsg({ error: (e as Error).message });
    } finally { setBusy(false); }
  }

  /** 불러온 스케줄의 환자를 옮기고(from, to) 복사하고(to 와 how.load) 고치고 지운다(from). 그 스케줄에만 저장하고 보고에는 넣지 않는다. */
  async function putLoad(from: Spot | null, to: Spot | null, patient: Patient, ok: string, how: How) {
    const spot = (from ?? how.load)!, name = how.was?.name ?? patient.name, all = latest.current.loads;
    const mine = (x: Load | undefined) => !!x && x.member === spot.member && x.p.name === name, x = mine(all[spot.i - LOAD]) ? all[spot.i - LOAD] : all.find(y => mine(y) && y.time === spot.time);
    if (!x) { setEdit(null); setMsg({ error: `그 사이 ${name}님의 스케줄이 다른 곳에서 바뀌었어요. 다시 해 주세요` }); return; }
    const list: LoadedItem[] = [...x.row.list], c = to && latest.current.everyone.find(y => y.m.id === to.member);
    if (to && c) {
      const same = !!from && from.member === to.member && from.time === to.time, { inOff: _, ...p } = placed(c.start, to.time, patient, config.lunch), item = { member: to.member, time: same ? x.time : to.time, p };
      if (!from && list.length >= LOADED_MAX) { setMsg({ error: `불러온 스케줄에는 ${LOADED_MAX}명까지 넣을 수 있어요` }); return; }
      if (same) list[x.k] = item; else { if (from) list.splice(x.k, 1); list.push(item); }
    } else list.splice(x.k, 1);
    setBusy(true); setMsg({});
    try {
      await api("/api/schedule/loaded", { method: "PUT", json: { date, owner: x.row.member_id, base: x.row.updated_at, list } });
      setEdit(null); setMsg({ ok }); await load();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) { await load().catch(() => {}); if (!how.again) { await tick(); return await putLoad(from, to, patient, ok, { ...how, was: { ...patient, name }, again: true }); } setEdit(null); }
      setMsg({ error: (e as Error).message });
    } finally { setBusy(false); }
  }
  /** 스케줄을 불러올 사람들 */
  const [names, setNames] = useState<number[]>([]);
  useEffect(() => setNames([]), [date]);
  async function loadPast() {
    const ids = names.filter(id => shown.some(c => c.m.id === id));
    if (!ids.length) { setMsg({ error: "표 위쪽의 직원 이름을 먼저 눌러 골라 주세요. 여러 명을 고를 수 있어요" }); return; }
    const again = shown.filter(c => ids.includes(c.m.id) && c.loaded).map(c => c.m.name);
    if (again.length && !await ask(`${again.join(", ")}님은 이미 불러온 스케줄이 있어요.\n다시 불러오면 옮기고 지운 것이 처음으로 돌아가요.`, "불러오기")) return;
    setBusy(true); setMsg({});
    try {
      const r = await api<{ done: string[]; has: string[]; none: string[] }>("/api/schedule/loaded", { method: "POST", json: { date, ids } });
      const says = [r.done.length && `${r.done.join(", ")}님의 스케줄을 불러왔어요`, r.has.length && `${r.has.join(", ")}님은 이미 시작 전 보고를 내서 불러오지 않았어요`, r.none.length && `${r.none.join(", ")}님은 지금까지 제출한 스케줄이 없어요`].filter(Boolean).join(". ");
      setMsg(r.done.length ? { ok: says } : { error: says }); setNames([]); await load();
    } catch (e) { setMsg({ error: (e as Error).message }); } finally { setBusy(false); }
  }
  async function clearPast() {
    const l = shown.filter(c => names.includes(c.m.id) && c.loaded);
    if (!l.length || !await ask(`${l.map(c => c.m.name).join(", ")}님의 불러온 스케줄을 이날부터 지울까요?\n본인이 낸 보고는 지워지지 않아요.`)) return;
    setBusy(true); setMsg({});
    try { await api("/api/schedule/loaded/clear", { method: "POST", json: { date, ids: l.map(c => c.m.id) } }); setMsg({ ok: "불러온 스케줄을 지웠어요" }); setNames([]); await load(); }
    catch (e) { setMsg({ error: (e as Error).message }); } finally { setBusy(false); }
  }

  // --- 환자를 끌어서 다른 시간·치료사로 옮기기 ---
  const [drag, setDrag] = useState<{ from: Spot; over: string; /** 놓으면 채워질 칸들 */ cells?: string[]; mode?: Mode } | null>(null);
  const stop = useRef<(() => void) | null>(null), dragged = useRef(false);
  useEffect(() => () => stop.current?.(), []);
  /** 이 칸에 놓을 수 없는 까닭. 놓을 수 있으면 빈 글. */
  const noDrop = (key: string) => {
    const [id, time] = key.split("|"), c = cols.find(x => String(x.m.id) === id);
    if (!c) return "여기에는 놓을 수 없어요";
    if (!c.can) return "다른 치료사에게 옮기는 것은 팀장과, 설정에서 「모두의 스케줄 고치기」를 받은 사람만 할 수 있어요";
    return closed(c, time) ? `${c.m.name}님의 닫힌 점심시간이에요` : "";
  };
  /** 장비사용의 한 칸(장비, 30분)에 놓을 때: 옮겨질 시간, 또는 놓을 수 없는 까닭. */
  function gearDrop(key: string, c: Col, from: Spot, was: string | undefined): { equip: string; time: string } | { why: string } {
    const [equip, at] = key.split("|"), m = Number(at), now = min(from.time), name = config.equipment.find(x => x.id === equip)?.name ?? "";
    if (equip !== was && !equipOf(config, c.m.id).some(x => x.id === equip)) return { why: `${c.m.name}님은 ${name}을(를) 쓰는 사람으로 정해져 있지 않아요. 설정의 「장비사용 (TTS)」에서 정해요` };
    // 같은 줄에서 장비만 바꾸면 시간은 그대로 둔다.
    const time = now >= m && now < m + 30 ? from.time : c.slots.find(s => min(s.time) >= m && min(s.time) < m + 30 && !closed(c, s.time))?.time;
    return time ? { equip, time } : { why: `${c.m.name}님의 시간표에 없는 시간이거나 닫힌 점심시간이에요` };
  }
  /**
   * Alt 로 끌어 key 칸까지 넓히거나 줄였을 때 차지할 칸들, 또는 안 되는 까닭. 환자(이름)는 제 시간에 그대로 있다.
   * 제 시간보다 아래에 놓으면 아래 끝이, 위에 놓으면 위 끝이 그 칸이 되고, 제 칸에 놓으면 원래 한 칸으로 돌아온다.
   */
  function stretch(key: string, from: Spot, p: Patient, c = latest.current.everyone.find(x => x.m.id === from.member), inGear = false): { times: string[]; size: Pick<Patient, "long" | "up" | "gearLong" | "gearUp">; same: boolean } | { why: string } {
    const [id, time] = key.split("|");
    if (!c || Number(id) !== from.member) return { why: "확장은 같은 치료사의 위아래 칸으로만 할 수 있어요" };
    const now = coverOf(c.start, config.lunch, from.time, p, inGear).times, at = (t: string) => c.slots.findIndex(s => s.time === t), to = at(time), own = at(from.time), top = at(now[0]), end = at(now[now.length - 1]);
    const lo = to < own ? to : to === own ? own : top, hi = to > own ? to : to === own ? own : end, list = c.slots.slice(lo, hi + 1), rest = (part: (typeof list)[number]["part"]) => halfOff(c.start, part);
    if (list.some(s => closed(c, s.time))) return { why: "닫힌 점심시간을 넘어서는 확장할 수 없어요" };
    if (list.some(s => rest(s.part) !== rest(c.slots[own].part))) return { why: "휴가나 반차로 쉬는 시간까지는 확장할 수 없어요" };
    const iv = c.start.interval, long = hi > own ? (hi - own + 1) * iv : undefined, up = lo < own ? (own - lo) * iv : undefined;
    return { times: list.map(s => s.time), size: inGear ? { gearLong: long, gearUp: up } : { long, up }, same: lo === top && hi === end };
  }
  /** inGear 면 장비사용 안에서 끄는 것: 좌우는 장비, 상하는 시간이 바뀐다. */
  function grab(e: ReactPointerEvent<HTMLElement>, from: Spot, p: Patient, inGear?: Col) {
    dragged.current = false;
    if (e.button !== 0 || e.pointerType === "touch") return;
    stop.current?.();
    const x0 = e.clientX, y0 = e.clientY, chip = (e.currentTarget.dataset.chip ? null : box.current?.querySelector<HTMLElement>(`[data-chip="${inGear ? "g" : ""}${Object.values(from).join("|")}"]`)) ?? e.currentTarget;
    /** 확장한 빈 칸을 잡고 끌 수도 있다. 잡은 칸에 도로 놓으면 옮기지 않는다. */
    const spot = e.currentTarget.closest<HTMLElement>("[data-cell], [data-gear]"), held0 = spot?.dataset.cell ?? spot?.dataset.gear ?? "";
    let ghost: HTMLElement | null = null, note: HTMLElement | null = null, over = "", why = "", mode: Mode = modeOf(e), shown = "", x = x0, y = y0, frame = 0;
    const col = inGear ?? latest.current.everyone.find(c => c.m.id === from.member);
    /** 장비사용의 30분 칸으로 끌었을 때 늘릴 시간. 아래로는 그 칸의 마지막, 위로는 처음 시간이다. */
    const gearTime = (k: string) => { const m = Number(k.split("|")[1]), l = (col?.slots ?? []).filter(s => min(s.time) >= m && min(s.time) < m + 30); return (min(from.time) >= m && min(from.time) < m + 30 ? { time: from.time } : m > min(from.time) ? l[l.length - 1] : l[0])?.time; };
    const growTo = (k: string) => { const t = inGear ? gearTime(k) : k.split("|")[1]; return !t ? { why: `${col?.m.name ?? ""}님의 시간표에 없는 시간이에요` } : stretch(inGear ? `${from.member}|${t}` : k, from, p, col, !!inGear); };
    const badge = () => { if (ghost) { if (mode) ghost.dataset.mode = mode; else delete ghost.dataset.mode; } };
    const look = () => {
      badge();
      if (inGear) {
        const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-gear]"), k = el && box.current?.contains(el) ? el.dataset.gear! : "", grow = k && mode === "확장" ? growTo(k) : null, to = k && !grow ? gearDrop(k, inGear, from, p.equip) : null;
        why = grow && "why" in grow ? grow.why : to && "why" in to ? to.why : "";
        // 놓을 수 없는 칸이면 끄는 이름표 아래에 까닭을 바로 보인다.
        if (note) { note.textContent = why; note.hidden = !why; }
        const key = k && !why ? k : "", sign = `${mode}|${key}`;
        if (sign !== shown) { shown = sign; over = key; setDrag({ from, over, mode, cells: !key ? [] : grow && "times" in grow ? grow.times.map(t => `${p.equip}|${Math.floor(min(t) / 30) * 30}`) : [key] }); }
        return;
      }
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-cell]"), k = el && box.current?.contains(el) ? el.dataset.cell! : "", grow = k && mode === "확장" ? growTo(k) : null;
      why = !k ? "" : grow ? ("why" in grow ? grow.why : "") : noDrop(k);
      const key = why ? "" : k, sign = `${mode}|${key}`;
      if (note) { note.textContent = why; note.hidden = !why; }
      if (sign !== shown) { shown = sign; over = key; setDrag({ from, over, mode, cells: !key ? [] : grow && "times" in grow ? grow.times.map(t => `${from.member}|${t}`) : [key] }); }
    };
    const move = (ev: PointerEvent) => {
      x = ev.clientX; y = ev.clientY;
      mode = modeOf(ev) || mode;
      if (!ghost) {
        if (Math.hypot(x - x0, y - y0) < 6) return;
        ghost = document.createElement("div"); ghost.className = "drag-ghost"; ghost.style.width = `${chip.offsetWidth}px`; ghost.append(chip.cloneNode(true)); note = document.createElement("p"); note.hidden = true; note.className = "mt-1 w-60 rounded-md bg-[#A42A22] px-2 py-1 text-[13px] leading-snug text-white [word-break:keep-all]"; if (x0 > window.innerWidth - 280) note.style.marginLeft = `${chip.offsetWidth - 240}px`; ghost.append(note); document.body.append(ghost);
        setDrag({ from, over: "" }); frame = requestAnimationFrame(tick);
      }
      ghost.style.transform = `translate(${x + 10}px, ${y + 8}px)`;
      look();
    };
    // 표의 끝에 가져가면 표가 따라 움직인다.
    const tick = () => {
      const el = box.current, r = el?.getBoundingClientRect();
      if (el && r) {
        const dx = x < r.left + 90 ? -10 : x > r.right - 40 ? 10 : 0, dy = y < r.top + 80 ? -10 : y > r.bottom - 40 ? 10 : 0;
        if (dx || dy) { el.scrollBy(dx, dy); look(); }
      }
      frame = requestAnimationFrame(tick);
    };
    const end = (keep: boolean) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel); window.removeEventListener("keydown", keys); window.removeEventListener("keyup", keys);
      cancelAnimationFrame(frame); stop.current = null; setDrag(null);
      if (!ghost) return;
      ghost.remove(); dragged.current = true;
      if (mode === "확장") { const hush = (k: KeyboardEvent) => { if (k.key === "Alt") k.preventDefault(); window.removeEventListener("keyup", hush); }; window.addEventListener("keyup", hush); }
      // 끈 뒤에 오는 누르기만 막고, 다음 누르기는 막지 않는다.
      window.setTimeout(() => { dragged.current = false; }, 0);
      if (keep && why) { setMsg({ error: why }); return; }
      if (inGear && mode !== "확장") {
        const to = keep && over ? gearDrop(over, inGear, from, p.equip) : null;
        if (!to || over === held0 || "why" in to || (to.time === from.time && to.equip === p.equip)) return;
        if (mode === "복사") {
          const { missed: _, ...q } = p;
          put(null, { member: from.member, time: to.time, i: Number.MAX_SAFE_INTEGER }, { ...q, equip: to.equip }, `${p.name}님을 ${to.time} ${config.equipment.find(q => q.id === to.equip)?.name ?? ""}에 복사했어요${inGear.draft ? ". 아직 안 낸 시작 전 보고에도 반영돼요" : ""}`, { gear: true, copyOf: from.member });
          return;
        }
        const same = to.time === from.time;
        put(from, { member: from.member, time: to.time, i: same ? from.i : Number.MAX_SAFE_INTEGER }, { ...p, equip: to.equip }, `${p.name}님을 ${to.time} ${config.equipment.find(q => q.id === to.equip)?.name ?? ""}(으)로 옮겼어요${inGear.draft ? ". 아직 안 낸 시작 전 보고에도 반영돼요" : ""}`, { gear: true, was: p });
        return;
      }
      if (keep && over && mode === "확장") {
        const s = growTo(over);
        if ("why" in s || s.same || !col) return;
        // 이름은 제 시간에 그대로 두고 넓힌 길이만 바꾼다. 치료 시간표와 장비사용은 서로 따로다.
        const what = inGear ? "장비사용에서 " : "", first = s.times[0], last = col.start.interval + min(s.times[s.times.length - 1]);
        put(from, from, { ...p, ...s.size }, s.times.length > 1 ? `${p.name}님을 ${what}${first}~${hm(last)}(으)로 확장했어요` : `${p.name}님을 ${what}원래 시간(${from.time}) 한 칸으로 되돌렸어요`, { was: p, gear: !!inGear });
        return;
      }
      if (!keep || !over || over === held0 || over === `${from.member}|${from.time}`) return;
      const [id, time] = over.split("|"), to = latest.current.everyone.find(c => String(c.m.id) === id)!;
      if (mode === "복사") {
        // 미실시는 원래 환자에게만 남긴다.
        const { missed: _, ...q } = p;
        put(null, { member: Number(id), time, i: Number.MAX_SAFE_INTEGER }, q, `${p.name}님을 ${to.m.name} ${time}에 복사했어요${from.i < LOAD && toDraft(to) ? ". 아직 안 낸 시작 전 보고에도 반영돼요" : ""}`, { copyOf: from.member, ...(from.i >= LOAD && { load: from, was: p }) });
        return;
      }
      put(from, { member: Number(id), time, i: Number.MAX_SAFE_INTEGER }, p, `${p.name}님을 ${to.m.name} ${time}(으)로 옮겼어요${from.i < LOAD && toDraft(to) ? ". 아직 안 낸 시작 전 보고에도 반영돼요" : ""}`, { was: p });
    };
    const up = () => end(true), cancel = () => end(false), keys = (k: KeyboardEvent) => {
      if (k.key === "Escape") { end(false); return; }
      // 윈도우에서는 Alt 를 떼면 브라우저 메뉴로 넘어가므로 막는다.
      const m = keyMode(k);
      if (m) k.preventDefault();
      // 한 번 누르면 놓을 때까지 그대로다. 마우스보다 키를 먼저 떼도 옮기기로 바뀌지 않는다. 그만두려면 Esc.
      if (k.type !== "keydown" || !m || m === mode) return;
      mode = m; if (ghost) look();
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", cancel); window.addEventListener("keydown", keys); window.addEventListener("keyup", keys);
    stop.current = cancel;
  }

  const groups = [...PARTS, "관리"].map(p => ({ part: p, n: shown.filter(c => c.m.part === p).length })).filter(g => g.n);
  // 팀장까지 아홉 칸이면 조금 좁혀서 장비사용이 한 화면에 들어오게 한다.
  const col = shown.length > 8 ? COL_TIGHT : COL;
  const gears = gearOn ? config.equipment : [];
  /** 장비 한 칸(30분)에 있는 환자. 확장한 환자는 이어지는 칸에도 나온다 */
  const atCell = (u: Use, m: number) => u.from < m + 30 && (min(u.time) >= m && min(u.time) < m + 30 || (u.to - u.from > u.c.start.interval && u.to > m));
  /** 이 칸 밖까지 이어지는가 */
  const isWide = (u: Use, m: number) => u.to - u.from > u.c.start.interval && (u.from < m || u.to > m + 30);
  const inCell = (id: string, m: number) => gear.get(id)!.filter(u => atCell(u, m) && seen(u.p));
  const beside = (u: Use, here: Use[]) => here.some(o => o !== u && o.from < u.to && u.from < o.to);
  const paired = new Set(gears.filter(e => slots30.some(m => inCell(e.id, m).some((u, _, l) => beside(u, l)))).map(e => e.id));
  /** 장비사용의 빈 칸을 누르면: 그 시간에 그 장비를 쓸 환자를 새로 넣거나, 그 시간의 환자 중에서 고른다. */
  async function openGear(equip: string, m: number) {
    if (date >= today && everyone.some(c => c.can && !c.report && !c.draft)) {
      const ok = await readBases();
      if (asked.current !== date) return;
      if (!ok) { setMsg({ error: "아직 안 낸 보고의 스케줄을 읽지 못했어요. 잠시 뒤 다시 눌러 주세요" }); return; }
    }
    const mine = latest.current.everyone.map(gearCol).filter(c => c.can && equipOf(config, c.m.id).some(x => x.id === equip)), name = config.equipment.find(x => x.id === equip)?.name ?? "";
    const spots = mine.flatMap(c => { const s = c.slots.filter(x => min(x.time) >= m && min(x.time) < m + 30 && !closed(c, x.time)); return s.length ? [{ c, s }] : []; });
    const first = spots.find(x => x.c.m.id === me?.id && (x.c.report || !all)) ?? spots.find(x => !x.c.side) ?? spots[0];
    if (!first) { setMsg({ error: !mine.length ? (all ? `${name}을(를) 쓰는 사람이 정해져 있지 않아요. 설정의 「장비사용 (TTS)」에서 정해 주세요` : `${name}은(는) 내가 쓰는 장비로 정해져 있지 않아요. 팀장에게 알려 주세요`) : "이 시간은 닫힌 점심시간이라 넣을 수 없어요" }); return; }
    setMsg({});
    setEdit({
      from: null, to: { member: first.c.m.id, time: first.s[0].time, i: Number.MAX_SAFE_INTEGER }, patient: { ...fresh(), equip }, gear: equip,
      others: spots.flatMap(({ c, s }) => s.flatMap(x => (c.start.slots[x.time] ?? []).flatMap((p, i) => (p.name.trim() && !p.equip && !p.missed && (p.inOff || !halfOff(c.start, x.part)) ? [{ at: { member: c.m.id, time: x.time, i }, p, staff: c.m.name }] : [])))),
    });
  }
  const lunch = { from: min(config.lunch.from), to: min(config.lunch.to) };
  const sum = (f: (c: Col) => number) => shown.reduce((n, c) => n + f(c), 0);
  /** 이 칸에서 시작하는 환자들. i 는 저장된 자리 */
  const inSlot = (c: Col, s: Col["slots"][number]) => {
    const own = closed(c, s.time) ? [] : (c.start.slots[s.time] ?? []).map((p, i) => ({ p, i })).filter(y => y.p.name.trim() && (!c.onlyMoved || y.p.moved) && (y.p.inOff || !halfOff(c.start, s.part) || (s.part !== "lunch" && c.keep[s.part]))), more = loadAt.get(`${c.m.id}|${s.time}`);
    return more ? [...own, ...more] : own;
  };
  /** 이 환자를 고칠 수 있는가. 불러온 스케줄은 권한이 있는 사람만 고친다. */
  const mayEdit = (c: Col, i: number) => (i >= LOAD ? canLoad : c.can);
  /**
   * 확장한 환자와 거기에 닿는 환자들의 자리. 이름은 제 칸에 두고, 칸마다 같은 자리에 이어지는 네모를 깔아 곧은 네모 하나로 보이게 한다.
   * spots 는 「시간|자리」 마다의 좌우 자리, pieces 는 칸마다 깔 네모다. own 은 이름이 있는 칸에 까는 바탕이다.
   */
  type Piece = { time: string; i: number; p: Patient; at: Lane; own: boolean; first: boolean; last: boolean };
  function spread(c: Col) {
    const spots = new Map<string, Lane>(), pieces = new Map<string, Piece[]>(), order = new Map(c.slots.map((s, k) => [s.time, k]));
    const all = c.slots.flatMap((s, home) => inSlot(c, s).filter(y => seen(y.p)).map(({ p, i }) => ({ time: s.time, i, p, home, cells: p.long || p.up ? coverOf(c.start, config.lunch, s.time, p).times.map(t => order.get(t)!) : [home] })));
    lanesOf(all).forEach((at, k) => {
      if (!at) return;
      const { cells, home, ...x } = all[k];
      spots.set(`${x.time}|${x.i}`, at);
      if (cells.length > 1) cells.forEach((n, j) => { const t = c.slots[n].time; pieces.set(t, [...(pieces.get(t) ?? []), { ...x, at, own: n === home, first: j === 0, last: j === cells.length - 1 }]); });
    });
    return { pieces, spots };
  }
  /** 장비 하나의 자리. 칸은 30분이고, 같은 규칙으로 곧은 네모가 된다. */
  const gearSpots = new Map(gears.map(e => {
    const l = gear.get(e.id)!.filter(u => seen(u.p)).map(u => ({ u, cells: slots30.flatMap((m, k) => (atCell(u, m) ? [k] : [])), home: slots30.findIndex(m => min(u.time) >= m && min(u.time) < m + 30) })).filter(x => x.cells.length);
    const at = lanesOf(l);
    return [e.id, new Map(l.flatMap((x, k) => (at[k] ? [[x.u, at[k]] as const] : [])))] as const;
  }));
  /** 이어지는 네모 하나의 모양. 위아래가 이어지면 그쪽 테두리와 칸의 줄을 덮는다. */
  const pieceCls = (first: boolean, last: boolean) => `absolute ${first ? "top-0.5 rounded-t" : "-top-px border-t-0"} ${last ? "bottom-0.5 rounded-b" : "bottom-0 border-b-0"} border`;
  const pieceAt = (a: Lane) => ({ left: `calc(${(a.lane / a.n) * 100}% + 2px)`, width: `calc(${(a.span / a.n) * 100}% - 4px)` });
  /** 이름표들을 pieceAt 과 같은 자리에 놓는 틀(칸의 여백 2px, 사이 4px) */
  const laneGrid = (n: number) => ({ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, columnGap: 4 });
  const laneAt = (a: Lane | undefined) => (a ? { gridColumn: `${a.lane + 1} / span ${a.span}`, gridRow: 1 } : undefined);
  const held = (at: Spot) => !!drag && !drag.mode && drag.from.member === at.member && drag.from.time === at.time && drag.from.i === at.i;
  /** 치료사마다 정한 색(휴가와 같다) */
  const colors = useMemo(() => personColors([...(data?.d.members ?? []), ...(data?.d.away ?? [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.id - b.id), config.personColors), [data, config.personColors]);
  /** 다른 치료사에게서 옮겨 온 환자의 원래 치료사. 불러온 스케줄은 그 스케줄의 주인이다. */
  const cameFrom = (c: Col, p: Patient, i: number) => { const id = i >= LOAD ? loads[i - LOAD]?.row.member_id : p.home; return id === undefined || id === c.m.id ? undefined : everyone.find(x => x.m.id === id)?.m; };
  /** 이름 앞의 성. 보여 주기만 하고 이름에는 넣지 않는다. */
  const surname = (m: Member | undefined) => m && <span data-home={m.id} data-xl="skip" className="mr-0.5 shrink-0 rounded-[3px] bg-white px-[2px] text-[0.86em] font-extrabold leading-[1.25] tracking-normal" style={{ color: colors.get(m.id) }}>{m.name.slice(0, 1)}</span>;
  const labelOf = (c: Col, time: string, p: Patient, i = 0) => { const v = coverOf(c.start, config.lunch, time, p); return `${v.times.length > 1 ? `${hm(v.from)}~${hm(v.to)}` : time} ${c.m.name} ${p.name}${p.type ? ` ${p.type}` : ""}${p.tx.length ? ` ${p.tx.join(", ")}` : ""}${i >= LOAD && loads[i - LOAD] ? ` (${everyone.find(x => x.m.id === loads[i - LOAD].row.member_id)?.m.name ?? ""}님의 불러온 스케줄)` : (m => (m ? ` (${m.name}님에게서 옮김)` : ""))(cameFrom(c, p, i))}`; };
  /** 확장한 빈 칸. 이름표처럼 누르면 고치고 끌 수 있다. */
  function piece(c: Col, x: Piece) {
    const at = { member: c.m.id, time: x.time, i: x.i }, cls = `${pieceCls(x.first, x.last)} ${c.onlyMoved ? "border-dashed" : ""} ${typeTone(x.p)} ${x.i >= LOAD ? LOADED : ""} ${isCpt(x.p.name) ? CPT : ""} ${held(at) ? "opacity-40" : ""}`, style = pieceAt(x.at);
    return x.own || !mayEdit(c, x.i) ? <span key={`${x.time}|${x.i}|p`} aria-hidden="true" data-wide={x.p.name} className={`${cls} ${x.own ? "pointer-events-none" : ""}`} style={style} />
      : <span key={`${x.time}|${x.i}|p`} aria-hidden="true" data-wide={x.p.name} data-tip={labelOf(c, x.time, x.p, x.i)} data-memo={x.p.memo?.trim()} className={`${cls} cursor-grab select-none`} style={style} onPointerDown={e => grab(e, at, x.p)} onClick={() => { if (!dragged.current) setEdit({ from: at, to: at, patient: x.p }); }} />;
  }
  /** 환자 이름표. tight 는 좁은 자리라 이름과 치료를 위아래로 놓는 것, bare 는 확장한 네모가 뒤에 깔려 있어 테두리와 색을 뺀 것 */
  function chip(c: Col, time: string, i: number, p: Patient, tight: boolean, bare = false, lane?: Lane) {
    const memo = p.memo?.trim(), from = surname(cameFrom(c, p, i));
    const at = { member: c.m.id, time, i }, label = labelOf(c, time, p, i), slim = !!lane && lane.span / lane.n < 0.5, name = slim ? "max-w-full break-all text-[12px] leading-[14px]" : lane || (tight && (memo || from)) ? "max-w-full break-all leading-[15px]" : "max-w-full truncate";
    const cls = `relative flex w-full min-w-0 rounded border py-px text-center ${c.onlyMoved ? "border-dashed" : ""} ${tight && (col < COL || lane) ? "text-[12.5px] tracking-tighter" : "text-[13.5px]"} ${tight ? `flex-col items-center justify-center ${lane ? "px-px" : "px-[3px]"} leading-4` : "items-center justify-center gap-1 px-1.5 leading-5"} ${typeTone(p)} ${i >= LOAD && !bare ? LOADED : ""} ${isCpt(p.name) && !bare ? CPT : ""} ${bare ? "border-transparent! bg-transparent!" : ""} ${from ? "gap-0.5! px-0.5!" : ""} ${memo ? (tight ? "pr-[12px]!" : "pr-[14px]!") : ""}`;
    const note = memo && <span data-memo-mark data-xl="skip" aria-hidden className={`absolute inset-y-0 right-0 grid place-items-center rounded-r-[3px] bg-[#D6457E] font-extrabold leading-none tracking-normal text-white ${tight ? "w-[11px] text-[9px]" : "w-[13px] text-[10px]"}`}>M</span>;
    const inside = tight
      ? <><b className={`${name} font-semibold`}>{from}{p.name}</b>{p.tx.length > 0 && <span className="max-w-full truncate text-[10.5px] leading-3 opacity-80">{p.tx.join("·")}</span>}</>
      : <><b className="shrink-0 font-semibold">{from}{p.name}</b>{p.tx.length > 0 && <span className={`min-w-0 truncate opacity-80 ${from ? "text-[10.5px] tracking-tighter" : "text-[11.5px]"}`}>{p.tx.join("·")}</span>}</>;
    return mayEdit(c, i)
      ? <button key={i} type="button" data-chip={Object.values(at).join("|")} data-tip={label} data-memo={memo} aria-label={`${label}${memo ? `, 메모: ${memo}` : ""} 고치기`} style={laneAt(lane)} onPointerDown={e => grab(e, at, p)} onClick={() => { if (!dragged.current) setEdit({ from: at, to: at, patient: p }); }}
          className={`${cls} cursor-grab select-none hover:border-[#0E6B78] ${held(at) ? "opacity-40" : ""}`}>{inside}{note}</button>
      : <span key={i} {...(memo ? { "data-tip": label, "data-memo": memo } : { title: label })} style={laneAt(lane)} className={cls}>{inside}{note}</span>;
  }
  const events = data?.date === date ? data.d.events : [];
  const offs = shown.filter(c => c.off), halves = shown.filter(c => !c.off && c.half), waiting = shown.filter(c => !c.report && !c.off && c.m.role !== "leader");

  return (
    <main ref={page} className="mx-auto max-w-[1520px] px-4 py-3 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em]">전체스케줄</h1>
        <div data-xl="skip" className="flex items-center gap-1.5">
          <button type="button" aria-label="전날" onClick={() => setDate(addDays(date, -1))} className={nav}>‹</button>
          <input type="date" aria-label="날짜" value={date} onChange={e => e.target.value && setDate(e.target.value)} className={`${inputCls} h-10`} />
          <button type="button" aria-label="다음 날" onClick={() => setDate(addDays(date, 1))} className={nav}>›</button>
          {date !== today && <button type="button" onClick={() => setDate(today)} className={nav}>오늘</button>}
        </div>
        <div role="group" aria-label="치료실" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
          {["", ...PARTS].map(p => <button key={p} type="button" aria-pressed={part === p} onClick={() => setPart(p)} className={`border-l border-[#C9D6DE] px-3 py-1.5 text-[14px] font-medium first:border-l-0 ${part === p ? "bg-[#10263A] text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{p || "전체"}</button>)}
        </div>
        {config.equipment.length > 0 && <button type="button" data-xl="skip" role="switch" aria-checked={gearOn} onClick={toggleGear} title="오른쪽 장비사용 창을 켜고 꺼요"
          className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-[14px] font-medium ${gearOn ? "border-[#2F7A4B] bg-[#EFFAF1] text-[#17512F]" : "border-[#C9D6DE] bg-white text-[#5B7180] hover:border-[#2F7A4B]"}`}>
          장비사용<span aria-hidden className={`relative h-4 w-7 rounded-full transition-colors ${gearOn ? "bg-[#2F7A4B]" : "bg-[#C9D6DE]"}`}><i className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-[left] ${gearOn ? "left-3.5" : "left-0.5"}`} /></span>
        </button>}
        {canLoad && <span data-xl="skip" className="inline-flex items-center gap-1.5">
          <Tip inner text={LOAD_HELP}><button type="button" disabled={busy} onClick={loadPast} className={`h-10 rounded-md border px-3 text-[14px] font-semibold disabled:opacity-50 ${names.length ? "border-[#7A4FB5] bg-[#7A4FB5] text-white" : "border-[#C9BCE3] bg-white text-[#5B3F8C] hover:border-[#7A4FB5]"}`}>스케줄 불러오기{names.length > 0 && ` (${names.length}명)`}</button></Tip>
          {shown.some(c => names.includes(c.m.id) && c.loaded) && <button type="button" disabled={busy} onClick={clearPast} className="h-10 rounded-md border border-[#E3C3C0] bg-white px-3 text-[14px] text-[#A42A22] hover:bg-[#FDECEA] disabled:opacity-50">불러온 스케줄 지우기</button>}
        </span>}
        <ScheduleExcel key={date} date={date} screen={() => page.current} canUpload={cols.some(c => c.can)} onSaved={() => { load().catch(() => {}); }} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[14px] text-[#4C6373]">
        <b className="text-[17px] text-[#10263A]">{dateKo(date)}</b>
        <div role="group" aria-label="치료별로 보기" className="flex flex-wrap items-center gap-1.5">
          <button type="button" data-xl="keep" aria-pressed={!tx && !kind} onClick={() => { setTx(""); setKind(""); }} title={`${part || "전체"} 치료사의 ${kind || "모든"} 환자 수예요. 누르면 모든 환자를 보여요`}
            className={`${tally} border hover:shadow-[0_0_0_2px_#9DB2C0] ${tx ? "border-[#10263A] bg-white text-[#10263A]" : `border-transparent text-white ${kind === "외래" ? "bg-[#174A8B]" : kind === "입원" ? "bg-[#2C5F9E]" : "bg-[#10263A]"}`}`}>{kind && `${kind} `}환자 <b className={tallyNo}>{sum(c => c.count)}</b>명</button>
          {MAIN_TX.map(t => { const n = sum(c => c.tx.find(x => x[0] === t)?.[1] ?? 0), on = tx === t; return <button key={t} type="button" data-xl="keep" aria-pressed={on} onClick={() => setTx(on ? "" : t)} title={on ? "다시 누르면 모두 보여요" : `누르면 ${t} 환자만 보여요. 치료를 여러 개 고른 환자는 치료마다 한 번씩 세요`}
            className={`${tally} border hover:shadow-[0_0_0_2px_#8CC3CA] ${on ? "border-[#0B5862] bg-[#0B5862] text-white" : n ? "border-[#8CC3CA] bg-[#DDF0F2] text-[#0B4B55]" : "border-[#DCE5EA] bg-white text-[#6B8090]"}`}>{t} <b className={tallyNo}>{n}</b>명</button>; })}
        </div>
        {tx && <b className="text-[#0B5862]">{kind && `${kind} `}{tx} 환자만 보는 중</b>}
        <span>보고 <b className="tabular-nums">{shown.filter(c => c.report).length}</b>/{shown.filter(c => c.report || (!c.off && c.m.role !== "leader")).length}명</span>
        {offs.length > 0 && <span className="text-[#7A5200]">휴가 {offs.map(c => c.m.name).join(", ")}</span>}
        {halves.length > 0 && <span className="text-[#7A5200]">반차 {halves.map(c => `${c.m.name}(${c.half === "am" ? "오전" : "오후"})`).join(", ")}</span>}
        {waiting.length > 0 && <span className="text-[#A86A00]">아직 안 냄 {waiting.map(c => c.m.name).join(", ")}</span>}
        <span data-xl="skip" aria-live="polite" className={`text-[15px] font-medium ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok ?? ""}</span>
      </div>
      {events.length > 0 && <p className="mt-1.5 flex w-fit max-w-full flex-wrap items-baseline gap-x-2.5 rounded-md border-2 border-[#D92D20] bg-[#FFF5F4] px-3 py-1 text-left text-[16px] font-bold text-[#8F1D14]">
        <span className="rounded bg-[#D92D20] px-1.5 text-[13px] leading-5 text-white">행사</span>{events.map(e => <span key={e.id} className="min-w-0 break-words">{e.text}</span>)}
      </p>}
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-1 text-[14px] text-[#4C6373]">
        <div role="group" aria-label="외래·입원" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
          {KINDS.map(([k, l]) => <button key={l} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`whitespace-nowrap border-l border-[#C9D6DE] px-3 py-1 text-[14px] font-medium first:border-l-0 ${kind === k ? (k === "외래" ? "bg-[#174A8B] text-white" : k === "입원" ? "bg-[#2C5F9E] text-white" : "bg-[#10263A] text-white") : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{l}</button>)}
        </div>
        <span className="flex items-center gap-1.5 text-[13px]"><i className="h-3 w-4 rounded-sm border border-[#2B63AB] bg-[#8FBCEC]" />외래<i className="ml-1.5 h-3 w-4 rounded-sm border border-[#8FB6DD] bg-[#E9F2FC]" />입원<i className={`ml-1.5 h-3 w-6 rounded-sm border border-[#8FB6DD] bg-[#E9F2FC] ${CPT}`} />CPT{loads.length > 0 && <><i className={`ml-1.5 h-3 w-4 rounded-sm border bg-white ${LOADED}`} />불러온 스케줄</>}{gears.length > 0 && <><i className="ml-3 h-3 w-4 rounded-sm border border-[#3F8E5C] bg-[#93D3A7]" />장비 외래<i className="ml-1.5 h-3 w-4 rounded-sm border border-[#A9D3B6] bg-[#E3F5E8]" />장비 입원</>}</span>
        <span data-xl="skip" className="text-[13px] text-[#7C93A2]">{cols.some(c => c.can) ? <>{all ? "" : "내 "}환자를 누르면 고치거나 지우고, 끌면 옮겨요. <b className="text-[#1F7A45]">Ctrl</b> 을 누르고 끌면 복사, <b className="text-[#A8620F]">Alt</b> 를 누르고 끌면 확장이에요. 빈 칸은 눌러서 넣어요. 바로 저장되고 시작 전 보고에도 반영돼요(확장은 빼고).{all ? "" : " 다른 치료사의 환자는 볼 수만 있어요."}</> : "읽기만 할 수 있어요."}</span>
      </div>

      {data?.date !== date ? <div className="mt-2.5 h-[60vh] animate-pulse rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]" />
        : !shown.length ? <p className="mt-2.5 rounded-lg bg-white p-8 text-center text-[#5B7180] shadow-[0_0_0_1px_#DCE5EA]">보여 줄 치료사가 없어요.</p> : (
        <div ref={box} role="region" aria-label="전체스케줄 표" tabIndex={0} className="mt-2.5 min-h-80 overflow-auto rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]" style={{ maxHeight: `calc(100dvh - ${events.length ? 18.25 : 15.5}rem)` }}>
          <div className="grid" style={{ gridTemplateColumns: `3.25rem repeat(${shown.length}, minmax(${col}rem, 1fr))${gears.length ? gears.map(e => (paired.has(e.id) ? ` minmax(${PAIR}rem, 1.2fr)` : ` minmax(${GEAR}rem, 0.7fr)`)).join("") : ""}`, gridTemplateRows: `auto repeat(${(LAST - FIRST) / STEP}, minmax(13px, auto))`, minWidth: `${3.25 + shown.length * col + gears.reduce((n, e) => n + (paired.has(e.id) ? PAIR : GEAR), 0)}rem` }}>
            <div style={{ gridColumn: `1 / ${shown.length + gears.length + 2}`, gridRow: 1, gridTemplateColumns: "subgrid" }} className="sticky top-0 z-20 grid bg-white shadow-[0_2px_4px_rgb(16_38_58/0.12)]">
              <div className="sticky left-0 z-10 row-span-2 grid place-items-center bg-[#10263A] text-[13px] font-medium text-white">시간</div>
              {groups.map(g => <div key={g.part} style={{ gridColumn: `span ${g.n}`, background: PART_COLOR[g.part] }} className="border-l border-white/40 py-0.5 text-center text-[13px] font-semibold text-white">{g.part}</div>)}
              {gears.length > 0 && <div style={{ gridColumn: `span ${gears.length}` }} className="border-l-2 border-white bg-[#2F7A4B] py-0.5 text-center text-[13px] font-semibold text-white" title="빈 칸을 누르면 넣고, 이름을 누르면 고치거나 지우고, 끌면 시간과 장비가 바뀌어요">장비사용</div>}
              {shown.map(c => (
                <div key={c.m.id} style={{ boxShadow: `inset 0 -2px 0 ${PART_COLOR[c.m.part]}` }} className={`border-l border-[#DFE7EC] px-2 py-1 text-center ${c.off || c.half ? "bg-[#FFF4DC]" : "bg-[#F7FAFB]"}`}>
                  <p className="truncate text-[15px] font-bold">{canLoad ? <button type="button" data-xl="keep" aria-pressed={names.includes(c.m.id)} onClick={() => setNames(l => (l.includes(c.m.id) ? l.filter(x => x !== c.m.id) : [...l, c.m.id]))} title="누르면 스케줄을 불러올 사람으로 골라요. 다시 누르면 풀려요" className={`rounded px-1 ${names.includes(c.m.id) ? "bg-[#7A4FB5] text-white" : "hover:bg-[#EDE6F7]"}`}>{names.includes(c.m.id) && "✓ "}{c.m.name}</button> : c.m.name}{c.off ? <span className="ml-1 text-[12px] font-semibold text-[#7A5200]">휴가</span> : c.half && <span className="ml-1 text-[12px] font-semibold text-[#7A5200]">{HALF_LABEL[c.half]}</span>}</p>
                  <p className="flex flex-wrap items-baseline justify-center gap-x-1.5 text-[12px] leading-[1.35] text-[#3B5566]">
                    {(c.report || c.count > 0) && <b className="text-[13px] tabular-nums text-[#0B5862]">{c.count}명</b>}
                    {c.tx.map(([t, n]) => <span key={t} className="whitespace-nowrap">{t} <b className="tabular-nums">{n}</b></span>)}
                  </p>
                  <p title={c.report?.edited_by ? `${c.report.edited_by}님이 고침` : undefined} className="truncate text-[11px] leading-4 text-[#7C93A2]">{c.report ? <>{timeKo(c.report.updated_at).split(" ").pop()}{c.report.edited_by && " 고침"}</> : c.off ? "쉬는 날" : "아직 안 냄"}</p>
                  {c.loaded && !c.report && <p title={`${c.loaded.src_date ? `${dateKo(c.loaded.src_date)}에 낸 스케줄에 이날의 고정 환자를 더해` : "이날의 고정 환자를"} 불러온 것이에요. 이 사람의 일일 보고에도 채워지고, 보고를 낼 때까지는 통계와 위의 인원에 세지 않아요`} className="truncate text-[11px] font-semibold leading-4 text-[#5B3F8C]">불러옴 {c.loaded.list.length}명{c.loaded.src_date && ` · ${Number(c.loaded.src_date.slice(5, 7))}/${Number(c.loaded.src_date.slice(8))}`}</p>}
                </div>
              ))}
              {gears.map((e, x) => <div key={e.id} title={e.users.length ? `쓰는 사람: ${everyone.filter(c => e.users.includes(c.m.id)).map(c => c.m.name).join(", ")}` : undefined} className={`grid content-center border-[#DFE7EC] bg-[#EFFAF1] px-1 py-1 text-center shadow-[inset_0_-2px_0_#2F7A4B] ${x ? "border-l" : "border-l-2"}`}>
                <p className="truncate text-[14px] font-bold">{e.name}</p><p className="text-[12px] tabular-nums text-[#1F6B43]">{(n => (n ? `${n}명` : "–"))(gear.get(e.id)!.filter(u => seen(u.p)).length)}</p>
              </div>)}
            </div>
            {slots30.map(m => (
              <div key={m} style={{ gridColumn: 1, gridRow: `${line(m)} / ${line(m + 30)}` }} className={`sticky left-0 z-10 border-t border-[#C9D6DE] px-1.5 pt-1 text-center text-[14px] font-semibold tabular-nums ${m >= lunch.from && m < lunch.to ? "bg-[#F1EEE4] text-[#6B5B2E]" : "bg-[#F5F8FA] text-[#3B5566]"}`}>{hm(m)}</div>
            ))}
            {gears.map((e, x) => slots30.map(m => (
              <div key={`${e.id}|${m}`} data-gear={`${e.id}|${m}`} onClick={everyone.some(c => c.can) ? ev => { if (ev.target === ev.currentTarget && !dragged.current) openGear(e.id, m); } : undefined} style={{ gridColumn: shown.length + 2 + x, gridRow: `${line(m)} / ${line(m + 30)}` }} className={`group relative grid min-w-0 content-center border-t border-[#DFE7EC] p-0.5 ${everyone.some(c => c.can) ? "cursor-cell hover:shadow-[inset_0_0_0_2px_#A9D3B6]" : ""} ${x ? "border-l" : "border-l-2 border-l-[#A9D3B6]"} ${drag?.cells?.includes(`${e.id}|${m}`) ? "bg-[#D6F0E0] shadow-[inset_0_0_0_2px_#2F7A4B]" : m >= lunch.from && m < lunch.to ? "bg-[#F8F6EF]" : "bg-[#FAFDFB]"}`}>
                {inCell(e.id, m).map(u => {
                  const at = gearSpots.get(e.id)!.get(u), anchor = min(u.time), blank = anchor < m || anchor >= m + 30, spot = { member: u.c.m.id, time: u.time, i: u.i };
                  if (!at || !isWide(u, m)) return null;
                  const cls = `${pieceCls(u.from >= m, u.to <= m + 30)} ${u.waiting ? "border-dashed" : ""} ${gearTone(u.p.type)} ${u.clash ? CLASH : ""} ${isCpt(u.p.name) ? CPT : ""} ${held(spot) ? "opacity-40" : ""}`, style = pieceAt(at), id = `${Object.values(spot).join("|")}|w`;
                  return !blank || !u.c.can ? <span key={id} aria-hidden="true" data-wide={u.p.name} className={`${cls} ${blank ? "" : "pointer-events-none"}`} style={style} />
                    : <span key={id} aria-hidden="true" data-wide={u.p.name} data-tip={`${hm(u.from)}~${hm(u.to)} ${e.name} ${u.p.name} (${u.c.m.name})`} className={`${cls} cursor-grab select-none`} style={style} onPointerDown={ev => grab(ev, spot, u.p, u.c)} onClick={() => { if (!dragged.current) setEdit({ from: spot, to: spot, patient: u.p, gear: e.id }); }} />;
                })}
                {(here => { const lane = here.map(u => gearSpots.get(e.id)!.get(u)).find(Boolean); return here.length > 0 && <div style={lane && laneGrid(lane.n)} className={`relative grid min-w-0 gap-0.5 ${lane ? "" : "grid-cols-2 gap-x-1"} ${everyone.some(c => c.can) ? "pointer-events-none [&>*]:pointer-events-auto" : ""}`}>{here.map(u => {
                  // 같은 시간대의 환자는 한 줄에 두 명씩 좌우로 놓는다. 좁아서 이름이 길면 자르지 않고 줄을 바꾼다. 확장한 빈 칸에는 이름을 적지 않는다.
                  const at = gearSpots.get(e.id)!.get(u), pair = at ? at.span < at.n : beside(u, here), anchor = min(u.time);
                  if (anchor < m || anchor >= m + 30) return null;
                  const bare = isWide(u, m), late = anchor !== m && <span className={`${pair ? "ml" : "mr"}-0.5 text-[10px] font-normal tabular-nums text-[#5B7180]`}>{u.time.slice(3)}분</span>;
                  const text = pair ? <>{u.p.name}<span className="inline-block whitespace-nowrap">/{u.c.m.name.slice(0, 1)}{late}</span></> : <>{late}{u.p.name}/{u.c.m.name.slice(0, 1)}</>, title = `${u.to - u.from > u.c.start.interval ? `${hm(u.from)}~${hm(u.to)}` : u.time} ${e.name} ${u.p.name} (${[u.c.m.name, u.p.type].filter(Boolean).join(", ")})${u.clash ? "\n같은 시간에 이 장비를 쓰는 환자가 또 있어요" : ""}${u.p.missed ? "\n미실시로 체크한 환자예요" : ""}${u.waiting ? "\n아직 제출하지 않은 시작 전 보고의 환자예요" : ""}`, id = `${u.c.m.id}|${u.time}|${u.i}|${u.waiting}`;
                  const cls = `relative block w-full min-w-0 rounded border text-center font-semibold ${pair ? "break-all py-px text-[12px] leading-[1.35] tracking-tight" : `${at ? "" : "col-span-2"} truncate px-1 text-[13px] leading-5`} ${u.waiting ? "border-dashed" : ""} ${gearTone(u.p.type)} ${u.clash && !bare ? CLASH : ""} ${isCpt(u.p.name) && !bare ? CPT : ""} ${bare ? "border-transparent! bg-transparent!" : ""}`, spot = { member: u.c.m.id, time: u.time, i: u.i };
                  return u.c.can ? <button key={id} type="button" data-chip={`g${Object.values(spot).join("|")}`} data-tip={title} aria-label={`${title.split("\n")[0]} 고치기`} style={laneAt(at)} onPointerDown={ev => grab(ev, spot, u.p, u.c)}
                    onClick={() => { if (!dragged.current) setEdit({ from: spot, to: spot, patient: u.p, gear: e.id }); }}
                    className={`${cls} cursor-grab select-none hover:border-[#0E6B78] ${held(spot) ? "opacity-40" : ""}`}>{text}</button> : <span key={id} title={title} style={laneAt(at)} className={cls}>{text}</span>;
                })}</div>; })(inCell(e.id, m))}
                {everyone.some(c => c.can) && !gear.get(e.id)!.some(u => atCell(u, m)) && <button type="button" aria-label={`${e.name} ${hm(m)}에 환자 넣기`} onClick={() => openGear(e.id, m)}
                  className="absolute bottom-0.5 right-0.5 grid h-4 w-4 place-items-center rounded bg-[#2F7A4B] text-[12px] leading-none text-white opacity-0 focus:opacity-100 group-hover:opacity-100">+</button>}
              </div>
            )))}
            {shown.map((c, x) => { const { pieces, spots } = spread(c); return c.slots.map(s => {
              const from = min(s.time), key = `${c.m.id}|${s.time}`, shut = closed(c, s.time), open = c.can && !shut;
              // 쉬는 시간(휴가·반차)은 색만 다르고 칸은 열려 있다.
              const rest = s.part !== "lunch" && (c.off || halfOff(c.start, s.part));
              const every = inSlot(c, s), list = every.filter(y => seen(y.p)), here = pieces.get(s.time) ?? [], hidden = every.filter(y => !seen(y.p)).length, laned = list.length ? spots.get(`${s.time}|${list[0].i}`) : undefined;
              // 두 명부터는 한 줄에 두 명씩 놓는다(1·2번째는 위, 3·4번째는 아래).
              const two = list.length > 1;
              const why = s.part === "lunch" ? "점심" : c.off ? "휴가" : s.part === "am" ? "오전반차" : "오후반차";
              // 닫힌 점심과 쉬는 시간에는 첫 칸에만 이유를 적는다.
              const head = (shut || rest) && c.slots.find(y => y.part === s.part)?.time === s.time;
              return (
                <div key={key} data-cell={key} style={{ gridColumn: x + 2, gridRow: `${line(from)} / ${line(from + c.start.interval)}` }}
                  onClick={open ? e => { if (e.target === e.currentTarget && !dragged.current) setEdit({ from: null, to: { member: c.m.id, time: s.time, i: Number.MAX_SAFE_INTEGER }, patient: fresh() }); } : undefined}
                  title={hidden ? `${tx ? "보이지 않는" : kind === "외래" ? "외래가 아닌" : "입원이 아닌"} 환자 ${hidden}명이 더 있어요` : undefined}
                  className={`group relative flex min-w-0 flex-col gap-0.5 border-l border-t border-[#DFE7EC] p-0.5 ${drag?.cells?.includes(key) ? "bg-[#D6F0E0] shadow-[inset_0_0_0_2px_#0E6B78]" : shut ? "bg-[#F8F6EF]" : rest ? OFF : s.part === "lunch" ? "bg-[#FFFDF5]" : ""} ${open ? `cursor-cell ${rest ? "hover:shadow-[inset_0_0_0_2px_#E3B565]" : "hover:bg-[#F4F9FA]"}` : ""}`}>
                  {here.map(y => piece(c, y))}
                  {head && <span className={`pointer-events-none relative px-1 text-[12px] font-semibold ${s.part === "lunch" ? "text-[#A08F5C]" : "text-[#7A5200]"}`}>{why}</span>}
                  {c.start.interval === 20 && !shut && <span className="pointer-events-none px-0.5 text-[10.5px] leading-3 text-[#8FA3B0] tabular-nums">{s.time}</span>}
                  {list.length > 0 && <div style={laned && laneGrid(laned.n)} className={`relative my-auto grid gap-0.5 ${two && !laned ? "grid-cols-2 gap-x-1" : ""} ${open ? "pointer-events-none [&>*]:pointer-events-auto" : ""}`}>{list.map(({ p, i }) => { const a = spots.get(`${s.time}|${i}`); return chip(c, s.time, i, p, a ? a.span < a.n : two, here.some(y => y.own && y.i === i && y.time === s.time), a); })}</div>}
                  {open && <button type="button" aria-label={`${c.m.name} ${s.time}에 환자 넣기`} onClick={() => setEdit({ from: null, to: { member: c.m.id, time: s.time, i: Number.MAX_SAFE_INTEGER }, patient: fresh() })}
                    className={`absolute bottom-0.5 ${list.some(y => y.p.memo) ? "right-[18px]" : "right-0.5"} grid h-4 w-4 place-items-center rounded bg-[#0E6B78] text-[12px] leading-none text-white opacity-0 focus:opacity-100 group-hover:opacity-100`}>+</button>}
                </div>
              );
            }); })}
          </div>
        </div>
      )}
      {edit && <PatientDialog key={edit.from ? Object.values(edit.from).join() : "new"} {...edit} past={!!edit.from && edit.from.i >= LOAD} pending={toDraft} cols={(edit.gear ? everyone.map(gearCol) : everyone).filter(c => c.can && (!c.side || !!edit.gear || c.m.id === edit.to.member))} closed={closed} busy={busy} error={msg.error} onClose={() => { setEdit(null); setMsg({}); }}
        onSave={(from, to, p, was) => put(from, to, p, from ? "고친 내용을 저장했어요" : `${p.name}님을 넣었어요`, { gear: !!edit.gear, was })} onRemove={() => { if (edit.from) put(edit.from, null, edit.patient, `${edit.patient.name}님을 지웠어요`, { gear: !!edit.gear, was: edit.patient }); }}
        onUnplug={() => { if (edit.from) { const { equip: _, gearLong: __, gearUp: ___, ...p } = edit.patient; put(edit.from, edit.from, p, `${p.name}님을 장비사용에서 지웠어요`, { gear: true, was: edit.patient }); } }} />}
      {shared && <SameGear gear={shared.gear} users={shared.users} onNo={() => setShared(null)} onYes={() => { setShared(null); shared.go(); }} />}
      {!fixed && <DragTip box={box} help={cols.some(c => c.can) ? DRAG_HELP : NO_HELP} />}
    </main>
  );
}

/** 환자 한 명 넣기·고치기·지우기. 치료사와 시간을 바꾸면 옮겨진다. */
function PatientDialog({ from: first, to, patient, gear, others = [], cols: list, closed, busy, error, onSave, onRemove, onUnplug, onClose, pending, past }: Edit & {
  /** 저장해도 낸 것으로 치지 않는 사람인가 */ pending: (c: Col) => boolean;
  /** 불러온 스케줄의 환자인가 */ past: boolean; cols: Col[]; closed: (c: Col, time: string) => boolean; busy: boolean; error?: string;
  onSave: (from: Spot | null, to: Spot, p: Patient, /** 고치기 전의 환자 */ was?: Patient) => void; onRemove: () => void; /** 환자는 두고 장비만 뺀다 */ onUnplug: () => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [p, setP] = useState(patient);
  const [spot, setSpot] = useState(to);
  // 장비사용의 빈 칸에서 열었을 때 이미 있는 환자를 고르면 그 환자를 고치는 것이 된다.
  const [from, setFrom] = useState(first);
  useEffect(() => { ref.current?.showModal(); }, []);
  const { config } = useSession(), allowed = equipOf(config, spot.member), cols = gear && !first ? list.filter(c => equipOf(config, c.m.id).some(e => e.id === gear)) : list, own = config.equipment.filter(e => e.id === p.equip || allowed.includes(e));
  const col = cols.find(c => c.m.id === spot.member), times = col?.slots.filter(s => !closed(col, s.time)) ?? [], good = times.some(s => s.time === spot.time);
  const resting = !!col && times.some(s => s.time === spot.time && halfOff(col.start, s.part));
  const submit = (e: FormEvent) => { e.preventDefault(); const name = p.name.trim(); if (name && good) onSave(from, { ...spot, i: from && spot.member === from.member && spot.time === from.time ? from.i : first || !gear ? (spot.member === to.member && spot.time === to.time ? to.i : Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER }, { ...p, name }, from ? (first ? patient : others.find(o => Object.values(o.at).join() === Object.values(from).join())?.p) : undefined); };
  const chip = (on: boolean) => `rounded-md border px-3 py-1 text-[14px] font-medium ${on ? "border-[#0E6B78] bg-[#0E6B78] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]"}`;
  return (
    <dialog ref={ref} onClose={onClose} onClick={e => { if (e.target === e.currentTarget) onClose(); }} aria-label={from ? "환자 고치기" : "환자 넣기"} className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-lg p-0 text-[#10263A] shadow-2xl backdrop:bg-[#10263A]/40">
      <form onSubmit={submit} className="grid gap-3 p-5">
        <h2 className="text-[18px] font-bold">{from ? "환자 고치기" : "환자 넣기"}</h2>
        {others.length > 0 && !first && <div role="group" aria-label="이 시간 환자" className="grid gap-1.5 rounded-md bg-[#EFFAF1] p-2.5">
          <span className="text-[13px] font-medium text-[#17512F]">이 시간의 환자를 고르거나, 아래에 새로 적어 주세요</span>
          <span className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">{others.map(o => { const on = !!from && Object.values(from).join() === Object.values(o.at).join(); return <button key={Object.values(o.at).join()} type="button" aria-pressed={on} onClick={() => { if (on) { setFrom(null); setSpot(to); setP(patient); } else { setFrom(o.at); setSpot(o.at); setP({ ...o.p, equip: gear }); } }}
            className={`rounded-md border px-2.5 py-1 text-[14px] font-medium ${on ? "border-[#2F7A4B] bg-[#2F7A4B] text-white" : "border-[#A9D3B6] bg-white text-[#17512F] hover:border-[#2F7A4B]"}`}>{o.at.time !== others[0].at.time || others.some(x => x.at.time !== o.at.time) ? `${o.at.time} ` : ""}{o.p.name}/{o.staff}</button>; })}</span>
        </div>}
        <label className="grid gap-1 text-sm font-medium">환자명<input autoFocus value={p.name} maxLength={40} onChange={e => setP({ ...p, name: e.target.value, ...cptType(p.name, e.target.value) })} className={inputCls} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1 text-sm font-medium">치료사
            <select value={spot.member} onChange={e => setSpot({ ...spot, member: Number(e.target.value) })} className={inputCls}>{cols.map(c => <option key={c.m.id} value={c.m.id}>{c.m.name}{c.off ? " (휴가)" : c.report ? "" : " (아직 안 냄)"}</option>)}</select></label>
          <label className="grid gap-1 text-sm font-medium">시간
            <select value={good ? spot.time : ""} onChange={e => setSpot({ ...spot, time: e.target.value })} className={inputCls}>{!good && <option value="">골라 주세요</option>}{times.map(s => <option key={s.time}>{s.time}</option>)}</select></label>
        </div>
        {col && (c => c.times.length > 1 && <p className="flex flex-wrap items-center gap-2 rounded-md bg-[#E3F0F2] px-3 py-1.5 text-[14px] text-[#0B4B55]"><b className="tabular-nums">{hm(c.from)}~{hm(c.to)}</b>{gear ? "장비사용에서 " : ""}{c.times.length}칸으로 확장했어요
          <button type="button" onClick={() => setP(x => ({ ...x, ...(gear ? { gearLong: undefined, gearUp: undefined } : { long: undefined, up: undefined }) }))} className="ml-auto rounded-md border border-[#8CC3CA] bg-white px-2.5 py-0.5 text-[13px] font-medium hover:border-[#0E6B78]">한 칸으로 줄이기</button></p>)(coverOf(col.start, config.lunch, spot.time, p, !!gear))}
        <div role="group" aria-label="구분" className="flex flex-wrap gap-1.5">{PATIENT_TYPES.map(t => <button key={t} type="button" aria-pressed={p.type === t} onClick={() => setP({ ...p, type: p.type === t ? "" : t })} className={chip(p.type === t)}>{t}</button>)}</div>
        <div role="group" aria-label="치료" className="flex flex-wrap gap-1.5">{MAIN_TX.map(t => <button key={t} type="button" aria-pressed={p.tx.includes(t)} onClick={() => setP({ ...p, tx: p.tx.includes(t) ? p.tx.filter(x => x !== t) : MAIN_TX.filter(x => x === t || p.tx.includes(x)) })} className={chip(p.tx.includes(t))}>{t}</button>)}</div>
        {past && <p className="rounded-md bg-[#F1EBFA] px-3 py-1.5 text-[13px] text-[#5B3F8C]">불러온 스케줄의 환자예요. 아직 안 낸 일일 보고에도 반영되고, 제출할 때까지 통계에는 들어가지 않아요.</p>}
        {!past && own.length > 0 && <div role="group" aria-label="장비" className="flex flex-wrap items-center gap-1.5"><span className="text-sm font-medium">장비</span>{own.map(e => <button key={e.id} type="button" aria-pressed={p.equip === e.id} onClick={() => setP(({ equip, ...x }) => (equip === e.id ? x : { ...x, equip: e.id }))} className={`rounded-md border px-3 py-1 text-[14px] font-medium ${p.equip === e.id ? "border-[#2F7A4B] bg-[#2F7A4B] text-white" : "border-[#A9D3B6] bg-[#EFFAF1] text-[#17512F] hover:border-[#2F7A4B]"}`}>{e.name}</button>)}</div>}
        {col && (col.off || resting) && <p className="rounded-md bg-[#FFF4DC] px-3 py-1.5 text-[13px] text-[#7A5200]">{col.m.name}님은 {col.off ? "이날 휴가" : "이 시간에 반차"}예요. 쉬는 표시는 그대로 두고 일정만 넣어요.</p>}
        {col && !past && !col.report && <p className="rounded-md bg-[#FFF7E3] px-3 py-1.5 text-[13px] text-[#6B4A00]">{col.m.name}님은 아직 시작 전 보고를 내지 않았어요. {pending(col) ? "저장하면 적던 시작 전 보고에 반영되고, 제출한 것으로 치지는 않아요." : "저장하면 이 내용으로 보고가 만들어져요."}</p>}
        {error && <p role="alert" className="text-[14px] text-[#A42A22]">{error}</p>}
        <div className={`flex gap-2 ${gear && first ? "whitespace-nowrap text-[14px]" : ""}`}>
          <button disabled={busy || !p.name.trim() || !good} className="rounded-md bg-[#0E6B78] px-5 py-2 font-semibold text-white disabled:opacity-50">{from ? "저장" : "넣기"}</button>
          <button type="button" onClick={onClose} className="rounded-md border border-[#C9D6DE] px-3 py-2 hover:border-[#0E6B78]">취소</button>
          {first && gear && <button type="button" disabled={busy} onClick={onUnplug} title="환자는 스케줄에 그대로 두고 장비사용에서만 지워요" className="ml-auto rounded-md border border-[#A9D3B6] px-3 py-2 text-[#17512F] hover:bg-[#EFFAF1]">장비만 지우기</button>}
          {first && <button type="button" disabled={busy} onClick={onRemove} title={gear ? "치료사의 스케줄과 시작 전 보고에서도 지워요" : undefined} className={`${gear ? "" : "ml-auto "}rounded-md border border-[#E3C3C0] px-3 py-2 text-[#A42A22] hover:bg-[#FDECEA]`}>{gear ? "환자 지우기" : "지우기"}</button>}
        </div>
      </form>
    </dialog>
  );
}
