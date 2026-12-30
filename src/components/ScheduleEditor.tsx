import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { type Config, type Equip, MAIN_TX, MAIN_TX_SEP, type Patient, PATIENT_TYPES, type SlotPart, type StartReport, WEEKDAYS, blankPatient, coverOf, cptType, isCpt, makeSlots, nameKey, sameName, schedulePatients, slotPatients } from "../domain";

import SameGear, { type GearUser } from "./SameGear";
import SameName from "./SameName";
import Tip from "./Tip";
import { boxCls, useSure } from "./fields";

const typeBox = boxCls("pink");
const txBox = boxCls("green");

/** 체크 칸 전체 넓이는 항목이 늘어도 그대로 두고, 그 안을 고르게 나눈다. */
const checkGrid = "grid w-[224px] shrink-0 gap-x-[2px]";
/** 체크 칸은 네모 밖을 눌러도 되게 칸 전체가 눌린다. 옆 칸이나 윗줄까지는 넘어가지 않는다. */
const hit = "grid h-full w-full cursor-pointer place-items-center has-[:disabled]:cursor-not-allowed";
const checkCols = { gridTemplateColumns: `repeat(${PATIENT_TYPES.length}, minmax(0,1fr)) 3px ${MAIN_TX.map(t => (t === MAIN_TX_SEP ? "3px minmax(0,1fr)" : "minmax(0,1fr)")).join(" ")}` };
const Bar = ({ hide }: { hide?: boolean }) => <span className={`h-4 self-center justify-self-center border-l ${hide ? "border-transparent" : "border-[#DCE5EA]"}`} />;

/** 머리글과 칸에 커서를 대면 나오는 설명 */
const HELP = { pin: "한 번 누르면 해당요일마다, 한 번 더 누르면 매일 스케줄을 반복합니다. 또 누르면 해제됩니다", equip: "전체스케줄에 자동 반영됩니다", missed: "업무마감보고에 자동 반영됩니다" };
/** 어느 요일에(days) 또는 매일(daily) 고정했는가 */
export type PinState = { days: number[]; daily: boolean };
/** 고정: 고른 요일마다나 매일 저절로 들어갈 환자. dow 는 보고 있는 날의 요일. removed 는 고정한 환자의 줄을 지웠을 때 부른다. */
type Pin = { locked: boolean; dow: number; of: (t: string, name: string) => PinState; set: (t: string, p: Patient, to: PinState) => void; rename: (t: string, was: string, name: string) => void; removed: (t: string, name: string) => void };
/** 요일 메뉴에 늘어놓는 순서 */
const DAYS = [1, 2, 3, 4, 5, 6, 0];
type Spot = { t: string; i: number };
type Drag = Spot & { name: string; x: number; y: number; over: Spot | null };

/** 환자 한 명을 다른 자리로 옮긴다. 같은 시간이면 순서를 바꾸고, 다른 시간이면 빈 줄을 채우거나 줄을 하나 더 만든다. */
export function movePatient(slots: Record<string, Patient[]>, from: Spot, to: Spot): Record<string, Patient[]> {
  const src = slots[from.t] ?? [], p = src[from.i];
  if (!p || (from.t === to.t && from.i === to.i)) return slots;
  const rest = src.filter((_, j) => j !== from.i);
  if (from.t === to.t) { rest.splice(to.i, 0, p); return { ...slots, [from.t]: rest }; }
  const dst = [...(slots[to.t] ?? [])];
  const blank = dst[to.i] && !dst[to.i].name.trim() ? to.i : dst.findIndex(x => !x.name.trim());
  if (blank >= 0) dst[blank] = p; else dst.push(p);
  return { ...slots, [from.t]: rest, [to.t]: dst };
}

/** 시간별 환자 스케줄. 오전은 왼쪽, 오후는 오른쪽. Enter 로 다음 환자 칸, 화살표로 상하좌우 이동. */
export default function ScheduleEditor({ value, onChange, config, onLoadPrevious, busy, pmFooter, halfLocked, withMissed, equipment, gearUsers, askSame, pin }: {
  /** 이름 바로 오른쪽에 「고정」 단추를 둔다(일일 보고에서만). 화살표로 가서 스페이스바로 주간반복 → 매일반복 → 해제로 바꾼다 */
  pin?: Pin;
  /** CCR 과 미실시 사이에 장비 칸을 둔다(일일 보고에서만). 보고하는 사람이 쓸 수 있는 장비들 */
  equipment?: Equip[];
  /** 그 시간에 그 장비를 이미 쓰는 환자들(skip 자리의 환자는 뺀다). 있으면 그래도 넣을지 묻는다 */
  gearUsers?: (equip: string, time: string, skip: { t: string; i: number }) => Promise<GearUser[]>;
  /** 같은 이름을 또 적으면 동명이인인지 묻는다(일일 보고에서만) */
  askSame?: boolean;
  /** CCR 옆에 미실시 체크 칸을 둔다(일일 보고에서만) */
  withMissed?: boolean;
  /** 휴가나 반차가 들어 있는 날: 반휴는 휴가 메뉴를 따르고 여기서 바꾸지 않는다 */
  halfLocked?: boolean;
  value: StartReport; onChange: (v: StartReport) => void; config: Config; onLoadPrevious?: () => void; /** 불러오거나 내는 중 */ busy?: boolean;
  /** 오후 시간표 아래에 붙는 칸(팀장 지시사항) */
  pmFooter?: ReactNode;
}) {
  const slots = makeSlots(value.interval, config.lunch);
  const box_ = useRef<HTMLDivElement>(null);
  const listed = schedulePatients(value, config.lunch);
  const count = listed.length;
  const totals = [
    ...PATIENT_TYPES.map(t => ({ key: t, n: listed.filter(p => p.type === t).length, pink: true })),
    ...MAIN_TX.map(t => ({ key: t, n: listed.filter(p => p.tx.includes(t)).length, pink: false })),
  ];

  const setSlot = (t: string, list: Patient[]) => onChange({ ...value, slots: { ...value.slots, [t]: list } });
  const listOf = (t: string) => (value.slots[t]?.length ? value.slots[t] : [blankPatient()]);
  const setPatient = (t: string, i: number, p: Partial<Patient>) => setSlot(t, listOf(t).map((x, j) => (j === i ? { ...x, ...p } : x)));
  const addPatient = (t: string) => {
    setSlot(t, [...listOf(t), blankPatient()]);
    requestAnimationFrame(() => {
      const els = box_.current?.querySelectorAll<HTMLInputElement>(`[data-slot="${t}"]`);
      els?.[els.length - 1]?.focus();
    });
  };
  // --- 같은 이름 묻기 ---
  const [same, setSame] = useState<{ t: string; i: number; name: string; type: string; at: string; next: string } | null>(null);
  // 이름 칸에 들어올 때의 이름, 「그냥 처리함」을 고른 환자(이 화면에서는 다시 묻지 않는다)
  const before = useRef(""), fine = useRef(new Set<string>());
  const askName = (s: StartReport, t: string, i: number) => {
    const p = s.slots[t]?.[i], hit = askSame && p && nameKey(p.name).toUpperCase() !== "CPT" && !fine.current.has(`${p.name.trim()}|${p.type}`) ? sameName(s, config.lunch, t, i, config.sameMark) : null;
    if (p && hit) setSame({ t, i, name: p.name.trim(), type: p.type, ...hit });
  };
  const pickType = (t: string, i: number, type: Patient["type"]) => {
    const list = listOf(t).map((x, j) => (j === i ? { ...x, type } : x)), next = { ...value, slots: { ...value.slots, [t]: list } };
    onChange(next);
    if (type) askName(next, t, i);
  };
  // --- 고정: 누를 때마다 주간반복 → 매일반복 → 해제. 주간반복이면 옆에 요일 메뉴가 열린다 ---
  const [days, setDays] = useState<{ t: string; i: number; left: number; top: number } | null>(null);
  const daysBox = useRef<HTMLDivElement>(null), daysFrom = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!days) return;
    const off = () => setDays(null), inside = (n: EventTarget | null) => daysBox.current?.contains(n as Node) || daysFrom.current?.parentElement?.contains(n as Node);
    const out = (e: Event) => { if (!inside(e.target)) off(); }, esc = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") { daysFrom.current?.focus(); off(); } };
    document.addEventListener("pointerdown", out); document.addEventListener("focusin", out); document.addEventListener("keydown", esc); window.addEventListener("scroll", off, true); window.addEventListener("resize", off);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("focusin", out); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", off, true); window.removeEventListener("resize", off); };
  }, [days]);
  const DAYS_W = 262;
  const openDays = (t: string, i: number, cell: HTMLElement) => {
    const r = cell.getBoundingClientRect();
    daysFrom.current = cell.querySelector("button");
    setDays({ t, i, left: Math.max(8, Math.min(r.right + 4, window.innerWidth - DAYS_W - 8)), top: r.top + r.height / 2 - 19 });
  };
  /** 처음 고정하면 외래가 저절로 골라진다(이름이 CPT 면 입원 그대로). */
  const pressPin = (t: string, i: number, cell: HTMLElement) => {
    const p = listOf(t)[i], now = pin!.of(t, p.name), open = days?.t === t && days.i === i;
    if (now.daily) { pin!.set(t, p, { days: [], daily: false }); setDays(null); return; }
    if (now.days.length && (open || now.days.includes(pin!.dow))) { pin!.set(t, p, { days: [], daily: true }); setDays(null); return; }
    const type = isCpt(p.name) ? p.type : "외래";
    if (type !== p.type) pickType(t, i, type);
    pin!.set(t, { ...p, type }, { days: [...now.days, pin!.dow], daily: false });
    openDays(t, i, cell);
  };
  const pickDay = (d: number) => {
    const p = days && listOf(days.t)[days.i];
    if (!days || !p) return;
    const now = pin!.of(days.t, p.name).days, next = now.includes(d) ? now.filter(x => x !== d) : [...now, d];
    pin!.set(days.t, p, { days: next, daily: false });
    if (!next.length) { daysFrom.current?.focus(); setDays(null); }
  };
  /** 이름 칸을 떠날 때. 이름을 지웠으면 그 줄에서 고른 것(외래·입원, 치료, 장비, 미실시, 메모)을 모두 비운다. */
  const leaveName = (t: string, i: number, raw: string) => {
    const was = before.current, name = raw.trim();
    before.current = name;
    if (name === was) return;
    if (!name) {
      const { value: v, onChange: put } = latest.current;
      pin?.removed(t, was);
      put({ ...v, slots: { ...v.slots, [t]: (v.slots[t] ?? []).map((x, j) => (j === i ? blankPatient() : x)) } });
      return;
    }
    pin?.rename(t, was, name); askName(latest.current.value, t, i);
  };
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  // --- 같은 시간대 장비 사용자 묻기 ---
  const [shared, setShared] = useState<{ gear: string; users: GearUser[]; go: () => void } | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  /** t 의 i 번째 환자가 time 에 equip 을 쓰게 한다. 이미 쓰는 환자가 있으면 물어보고 go 를 부른다. */
  const askGear = async (from: Spot, equip: string | undefined, time: string, go: (v: StartReport) => StartReport) => {
    const p = latest.current.value.slots[from.t]?.[from.i];
    if (!p) return;
    const users = equip && !p.missed && gearUsers ? await gearUsers(equip, time, from) : [];
    // 묻는 사이 다른 날로 넘어갔거나 그 줄이 바뀌었으면 하지 않는다.
    const act = () => { const { value: v, onChange: put } = latest.current; if (alive.current && v.slots[from.t]?.[from.i]?.name === p.name) { const next = go(v); if (next !== v) put(next); } };
    if (users.length && alive.current) setShared({ gear: config.equipment.find(e => e.id === equip)?.name ?? "장비", users, go: act }); else act();
  };
  const pickEquip = (t: string, i: number, equip: string | undefined) => {
    askGear({ t, i }, equip, t, v => ({ ...v, slots: { ...v.slots, [t]: v.slots[t].map((x, j) => (j === i ? { ...x, equip } : x)) } }));
  };
  // --- 이름 끌어서 옮기기 ---
  const [drag, setDrag] = useState<Drag | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  /** grip(⋮⋮)은 바로, 이름 칸은 칸 밖으로 끌고 나갈 때부터 옮기기로 본다(칸 안에서는 글자 고르기). */
  const grab = (e: RPointerEvent<HTMLElement>, t: string, i: number, grip: boolean) => {
    const name = (latest.current.value.slots[t]?.[i]?.name ?? "").trim();
    if (!name || e.button !== 0 || (!grip && e.pointerType === "touch")) return;
    if (grip) e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect(), id = e.pointerId, x0 = e.clientX, y0 = e.clientY;
    let on = false, over: Spot | null = null;
    const spot = (x: number, y: number): Spot | null => {
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]");
      return el && box_.current?.contains(el) ? { t: el.dataset.drop!, i: Number(el.dataset.row) } : null;
    };
    const move = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      if (!on) {
        const out = m.clientX < box.left - 3 || m.clientX > box.right + 3 || m.clientY < box.top - 3 || m.clientY > box.bottom + 3;
        if (grip ? Math.hypot(m.clientX - x0, m.clientY - y0) < 4 : !out) return;
        on = true;
        (document.activeElement as HTMLElement | null)?.blur?.();
        document.body.style.userSelect = "none"; document.body.style.cursor = "grabbing";
      }
      m.preventDefault();
      window.getSelection()?.removeAllRanges();
      if (m.clientY < 90) window.scrollBy(0, -14); else if (m.clientY > window.innerHeight - 90) window.scrollBy(0, 14);
      over = spot(m.clientX, m.clientY);
      setDrag({ t, i, name, x: m.clientX, y: m.clientY, over });
    };
    const end = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end); window.removeEventListener("keydown", esc);
      document.body.style.userSelect = ""; document.body.style.cursor = "";
      stop.current = null; setDrag(null);
    };
    const up = (u: PointerEvent) => {
      if (u.pointerId !== id) return;
      const to = on ? spot(u.clientX, u.clientY) : null;
      end();
      const p = latest.current.value.slots[t]?.[i];
      if (to && p) askGear({ t, i }, to.t === t ? undefined : p.equip, to.t, v => { const slots = movePatient(v.slots, { t, i }, to); return slots === v.slots ? v : { ...v, slots }; });
    };
    const esc = (k: globalThis.KeyboardEvent) => { if (k.key === "Escape") end(); };
    stop.current?.();
    stop.current = end;
    window.addEventListener("pointermove", move, { passive: false }); window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", end); window.addEventListener("keydown", esc);
  };

  const sure = useSure();
  const removePatient = (t: string, i: number) => { pin?.removed(t, listOf(t)[i].name); setSlot(t, listOf(t).filter((_, j) => j !== i)); };

  const enter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const all = [...(box_.current?.querySelectorAll<HTMLInputElement>("input[data-slot]:not(:disabled)") ?? [])];
    const i = all.indexOf(e.currentTarget);
    all[i + (e.shiftKey ? -1 : 1)]?.focus();
  };

  const switchInterval = (iv: 30 | 20) => {
    if (iv === value.interval) return;
    const keep = Object.fromEntries(Object.entries(value.slots).filter(([, v]) => v.some(p => p.name.trim())));
    const lost = Object.keys(keep).filter(t => !makeSlots(iv, config.lunch).some(s => s.time === t));
    if (lost.length && !confirm(`${lost.join(", ")} 칸의 내용은 ${iv}분 간격 시간표에 없어서 사라져요. 바꿀까요?`)) return;
    onChange({ ...value, interval: iv, slots: Object.fromEntries(Object.entries(keep).filter(([t]) => !lost.includes(t))) });
  };

  const off = (part: SlotPart) => (part === "am" && value.halfAm) || (part === "pm" && value.halfPm) || (part === "lunch" && !value.lunchOn);

  const head = (
    <div className="flex items-center gap-1.5 border-b border-[#DCE5EA] bg-[#10263A]/[0.045] px-2 py-1 text-[12px] font-medium text-[#5B7180]">
      <span className="w-[3.6rem] shrink-0">시간</span>
      <span className="min-w-0 flex-1">환자명</span>
      {pin && <span className="-my-1 grid w-[52px] shrink-0 place-items-center self-stretch bg-[#E4DFF7] text-[11.5px] font-semibold tracking-[-0.03em] text-[#4B3A8C]"><Tip text={HELP.pin}>고정</Tip></span>}
      <span className={`${checkGrid} items-center justify-items-center text-[11.5px] tracking-[-0.03em]`} style={checkCols}>
        {PATIENT_TYPES.map(t => <span key={t}>{t}</span>)}
        <Bar hide />
        {MAIN_TX.map(t => <Fragment key={t}>{t === MAIN_TX_SEP && <Bar />}<span>{t}</span></Fragment>)}
      </span>
      {equipment && <span className="-my-1 grid w-10 shrink-0 place-items-center self-stretch bg-[#D9F0DF] text-[11.5px] font-semibold tracking-[-0.03em] text-[#1F6B43]"><Tip text={HELP.equip}>장비</Tip></span>}
      {withMissed && <span className="relative -my-1 grid w-10 shrink-0 place-items-center self-stretch bg-[#FAD7E3] text-[11.5px] font-semibold tracking-[-0.03em] text-[#8A1F44]"><Tip text={HELP.missed}>미실시</Tip></span>}
      <span className="w-6 shrink-0 text-center text-[11.5px] tracking-[-0.03em]">삭제</span>
    </div>
  );
  /** 칸마다 위에서 아래까지 까는 옅은 띠: 외래·입원 노랑, Dys·CCR 회색, 고정 보라, 장비 녹색, 미실시 분홍. 자리는 오른쪽 여백 8 + 삭제 24 + 사이 6, 고정 칸 52 + 사이 6, 나머지 칸 40 + 사이 6, 체크 칸 224(항목마다 25 + 사이 2)에 맞춘다. */
  const right = 38 + (withMissed ? 46 : 0) + (equipment ? 46 : 0), band = (r: number, w: number, bg: string) => <span aria-hidden className="pointer-events-none absolute inset-y-0 -z-10" style={{ right: r, width: w, background: bg }} />;
  const strip = <>{band(right + 224 - 53, 55, "#FFFBE6")}{band(right - 2, 55, "#F2F4F6")}{pin && band(right + 230, 52, "#F5F2FD")}{equipment && band(38 + (withMissed ? 46 : 0), 40, "#EFFAF1")}{withMissed && band(38, 40, "#FDEDF3")}</>;
  const wide = `relative isolate ${withMissed ? (equipment ? (pin ? "min-w-[36.25rem]" : "min-w-[34.25rem]") : "min-w-[32.75rem]") : "min-w-[30.25rem]"}`;

  /** 전체스케줄에서 확장한 환자가 끝나는 때(한 칸이면 빈 글)와, 앞 칸에서 이어지는 칸 → 그 환자 */
  const untilOf = (t: string, p: Patient) => { if (!p.long || !p.name.trim()) return ""; const c = coverOf(value, config.lunch, t, p); return c.times.length > 1 ? `${String(Math.floor(c.to / 60)).padStart(2, "0")}:${String(c.to % 60).padStart(2, "0")}` : ""; };
  const held = new Map(listed.flatMap(p => (p.long ? coverOf(value, config.lunch, p.time, p).times.slice(1).map((t): [string, string] => [t, p.name.trim()]) : [])));

  const slotRows = (part: SlotPart) => slots.filter(s => s.part === part).map(s => {
    const disabled = off(part);
    return (
      <div key={s.time} className="flex gap-1.5 border-t border-[#EEF2F4] px-2 py-[3px] first:border-t-0">
        <div className="flex w-[3.6rem] shrink-0 items-start justify-between gap-1 pt-1">
          <span className="text-[14px] font-semibold tabular-nums text-[#3B5566]">{s.time}</span>
          {!disabled && (
            <button type="button" onClick={() => addPatient(s.time)} aria-label={`${s.time}에 환자 추가`} title="이 시간에 환자 추가"
              className="grid h-5 w-5 place-items-center rounded border border-[#8FB0BC] text-[13px] leading-none text-[#0B5862] hover:bg-[#E3F0F2]">+</button>
          )}
        </div>
        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-[3px]">
          {listOf(s.time).map((p, i) => (
            <div key={i} data-drop={disabled ? undefined : s.time} data-row={i}
              className={`relative flex items-center gap-1.5 rounded ${drag?.t === s.time && drag.i === i ? "opacity-40" : ""} ${drag?.over?.t === s.time && drag.over.i === i && !(drag.t === s.time && drag.i === i) ? "bg-[#D6F0E0] ring-2 ring-[#0E6B78]/50" : ""}`}>
              <button type="button" tabIndex={-1} disabled={disabled || !p.name.trim()} onPointerDown={e => grab(e, s.time, i, true)}
                aria-label={`${s.time} ${p.name || "환자"} 끌어서 옮기기`} title="끌어서 다른 시간으로 옮기기"
                className="-mr-1.5 w-3 shrink-0 cursor-grab touch-none select-none text-[11px] leading-none text-[#9AACB8] hover:text-[#0E6B78] disabled:invisible">⋮⋮</button>
              <input data-slot={s.time} value={p.name} disabled={disabled} onKeyDown={enter} onPointerDown={e => grab(e, s.time, i, false)} onFocus={e => { before.current = e.target.value.trim(); }}
                onBlur={e => leaveName(s.time, i, e.target.value)} onChange={e => setPatient(s.time, i, { name: e.target.value, ...cptType(p.name, e.target.value) })}
                aria-label={`${s.time} 환자명${i ? ` ${i + 1}` : ""}`} placeholder={i ? "추가 환자" : held.has(s.time) ? `↑ ${held.get(s.time)}` : "환자이름"}
                title={untilOf(s.time, p) ? `전체스케줄에서 ${untilOf(s.time, p)}까지 확장한 환자예요` : undefined}
                className={`h-7 min-w-0 flex-1 rounded border border-transparent bg-transparent px-1.5 text-[14px] ${untilOf(s.time, p) ? "pb-2.5" : ""} outline-none hover:border-[#DCE5EA] focus:border-[#0E6B78] focus:bg-white disabled:hover:border-transparent`} />
              {(end => end && <span className="pointer-events-none absolute bottom-0.5 left-[19px] text-[10px] font-semibold leading-none tabular-nums text-[#0E6B78]">~{end}까지</span>)(untilOf(s.time, p))}
              {/* 고정하지 않은 단추는 환자를 적기 전과 같은 옅은 모양이다. 커서를 대도 진해지지 않는다. */}
              {pin && (now => {
                const week = !now.daily && now.days.length > 0, here = week && now.days.includes(pin.dow), off = disabled || pin.locked || !p.name.trim();
                const text = now.daily ? "매일반복" : week ? `매주 ${DAYS.filter(d => now.days.includes(d)).map(d => WEEKDAYS[d]).join("·")}요일 반복` : "";
                return (
                  <span className="flex w-[52px] shrink-0 items-center self-stretch">
                    <button type="button" data-nav aria-pressed={now.daily || here} disabled={off} onClick={e => pressPin(s.time, i, e.currentTarget.parentElement!)} title={text ? `${text}\n${HELP.pin}` : HELP.pin} aria-label={`${s.time} ${p.name || "환자"} 고정${text && ` (${text})`}`}
                      className={`h-[22px] min-w-0 flex-1 border focus-visible:outline-[#0E6B78] text-[11.5px] font-semibold tracking-[-0.03em] ${week ? "rounded-l border-r-0" : "rounded"} ${now.daily ? "border-[#0E6B78] bg-[#0E6B78] text-white" : here ? "border-[#5B4BA8] bg-[#5B4BA8] text-white" : week ? "border-[#8F82CB] bg-[#EDE9FA] text-[#4B3A8C]" : "border-[#E6E1F4] bg-transparent text-[#B9B2D3]"}`}>{now.daily ? "매일" : week ? "주간" : "고정"}</button>
                    {week && <button type="button" tabIndex={-1} disabled={off} aria-haspopup="true" aria-expanded={days?.t === s.time && days.i === i} title={`${text}\n눌러서 요일 고르기`} aria-label={`${s.time} ${p.name} 반복할 요일 고르기`}
                      onClick={e => { if (days?.t === s.time && days.i === i) setDays(null); else openDays(s.time, i, e.currentTarget.parentElement!); }}
                      className="grid h-[22px] w-[19px] shrink-0 place-items-center rounded-r border border-[#5B4BA8] bg-white text-[11px] leading-none text-[#5B4BA8] enabled:hover:bg-[#EDE9FA] disabled:opacity-60">▸</button>}
                  </span>
                );
              })(pin.of(s.time, p.name))}
              <span className={`${checkGrid} self-stretch`} style={checkCols}>
                {PATIENT_TYPES.map(t => (
                  <label key={t} className={hit}><input type="checkbox" className={typeBox} disabled={disabled} checked={p.type === t} aria-label={`${s.time} ${p.name || "환자"} ${t}`}
                    onChange={() => pickType(s.time, i, p.type === t ? "" : t)} /></label>
                ))}
                <Bar />
                {MAIN_TX.map(t => (
                  <Fragment key={t}>
                    {t === MAIN_TX_SEP && <Bar />}
                    <label className={hit}><input type="checkbox" className={txBox} disabled={disabled} checked={p.tx.includes(t)} aria-label={`${s.time} ${p.name || "환자"} ${t}`}
                      onChange={() => setPatient(s.time, i, { tx: p.tx.includes(t) ? p.tx.filter(x => x !== t) : [...p.tx, t] })} /></label>
                  </Fragment>
                ))}
              </span>
              {equipment && <EquipCell patient={p} equipment={equipment} known={config.equipment} disabled={disabled} at={s.time} onPick={equip => pickEquip(s.time, i, equip)} />}
              {withMissed && (
                <label title={HELP.missed} className="relative grid w-10 shrink-0 cursor-pointer place-items-center self-stretch">
                  <input type="checkbox" className={typeBox} disabled={disabled || !p.name.trim()} checked={!!p.missed} aria-label={`${s.time} ${p.name || "환자"} 미실시`}
                    onChange={e => setPatient(s.time, i, { missed: e.target.checked || undefined })} />
                </label>
              )}
              <button type="button" onClick={() => sure(() => removePatient(s.time, i))} disabled={disabled || (!p.name && listOf(s.time).length === 1)}
                aria-label={`${s.time} ${p.name || "환자"} 줄 지우기`} className="w-6 shrink-0 text-[15px] text-[#9AACB8] hover:text-[#A42A22] disabled:invisible">×</button>
            </div>
          ))}
        </div>
      </div>
    );
  });

  const column = (title: string, part: "am" | "pm", flag: "halfAm" | "halfPm", halfLabel: string) => (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-center gap-2">
        <h4 className="text-[15px] font-semibold">{title}</h4>
        <button type="button" role="switch" aria-checked={value[flag]} disabled={halfLocked} title={halfLocked ? "휴가 메뉴에 넣은 대로 켜져요. 휴가 메뉴에서 바꿔 주세요" : undefined} onClick={() => onChange({ ...value, [flag]: !value[flag] })}
          className={`ml-auto rounded-md border px-3 py-1 text-[14px] font-semibold disabled:cursor-not-allowed ${value[flag] ? "border-[#A86A00] bg-[#FFF4DC] text-[#7A5200]" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]"}`}>
          {halfLabel}{value[flag] ? " 중" : ""}
        </button>
      </div>
      <div className={`overflow-x-auto rounded-lg border border-[#DCE5EA] bg-white ${value[flag] ? "opacity-45" : ""}`}>
        <div className={wide}>
          {strip}
          {head}
          {value[flag] ? <p className="px-3 py-1 text-center text-[13px] font-semibold text-[#7A5200]">{halfLabel}라 입력하지 않아요</p> : null}
          {slotRows(part)}
        </div>
      </div>
      {value[flag] && slots.some(s => s.part === part && slotPatients(value, s).length > 0) && (
        <p className="mt-1.5 rounded-md bg-[#FFF4DC] px-2.5 py-1.5 text-[14px] text-[#7A5200]"><b>반휴 중에 넣은 환자</b> {slots.filter(s => s.part === part).flatMap(s => slotPatients(value, s).map(p => `${s.time} ${p.name}`)).join(", ")} <span className="text-[13px]">(전체스케줄에서 고쳐요)</span></p>
      )}
      {part === "am" && (
        <div className={`mt-2 overflow-hidden rounded-lg border ${value.lunchOn ? "border-[#D9C98F] bg-white" : "border-dashed border-[#D9C98F] bg-[#FBF8EF]"}`}>
          <div className="flex items-center gap-2 bg-[#F1EEE4] px-2 py-1.5">
            <span className="text-[14px] font-semibold text-[#6B5B2E]">점심시간 {config.lunch.from}~{config.lunch.to}</span>
            <button type="button" role="switch" aria-checked={value.lunchOn} onClick={() => onChange({ ...value, lunchOn: !value.lunchOn })}
              className={`ml-auto rounded-md px-3 py-1 text-[13px] font-semibold ${value.lunchOn ? "bg-[#6B5B2E] text-white" : "border border-[#B8A66A] bg-white text-[#6B5B2E]"}`}>
              {value.lunchOn ? "점심시간 입력 중 (끄기)" : "점심시간 활성화"}
            </button>
          </div>
          {value.lunchOn && <div className="overflow-x-auto"><div className={wide}>{strip}{slotRows("lunch")}</div></div>}
        </div>
      )}
      {part === "pm" && (
        <>
          <div aria-label="체크 항목 합계" className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-[#DCE5EA] bg-[#F5F8FA] px-2.5 py-2">
            <span className="mr-1 text-[14px] font-semibold text-[#3B5566]">합계</span>
            {totals.map(t => (
              <span key={t.key} className={`rounded-md px-2 py-0.5 text-[14px] tabular-nums ${t.pink ? "bg-[#FCE8EF] text-[#8A1F44]" : "bg-[#E4F5EA] text-[#1F6B43]"}`}>
                {t.key} <b className="font-bold">{t.n}</b>
              </span>
            ))}
            <span className="ml-auto text-[14px] font-semibold tabular-nums text-[#0B5862]">환자 {count}명</span>
          </div>
          {pmFooter}
        </>
      )}
    </div>
  );

  return (
    <div ref={box_}>
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="시간 간격" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE] bg-white">
          {([30, 20] as const).map(iv => (
            <button key={iv} type="button" role="radio" aria-checked={value.interval === iv} onClick={() => switchInterval(iv)}
              className={`border-l border-[#C9D6DE] px-3 py-1 text-[14px] font-semibold first:border-l-0 ${value.interval === iv ? "bg-[#10263A] text-white" : "text-[#3B5566] hover:bg-[#EEF3F6]"}`}>
              {iv}분 텀
            </button>
          ))}
        </div>
        {onLoadPrevious && (
          <button type="button" disabled={busy} onClick={onLoadPrevious} title="내가 로그인해서 마지막으로 제출한 시작 전 보고를 이날의 스케줄로 넣어요. 전체스케줄에도 바로 나와요" className="disabled:opacity-50 rounded-md border border-[#C9D6DE] bg-white px-3 py-1 text-[14px] font-medium hover:border-[#0E6B78]">
            이전 제출 스케줄 불러오기
          </button>
        )}
        <span className="text-[13px] text-[#6B8392]">Enter 다음 칸 · 화살표로 이동 · 스페이스바로 선택 · + 로 같은 시간 환자 추가 · 이름을 끌어서 시간 옮기기</span>
        <span className="ml-auto rounded-full bg-[#E3F0F2] px-3 py-0.5 text-sm font-semibold tabular-nums text-[#0B5862]">환자 {count}명</span>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {column("오전", "am", "halfAm", "오전반휴")}
        {column("오후", "pm", "halfPm", "오후반휴")}
      </div>
      {same && <SameName name={same.name} where={`${same.at} ${same.type}`} next={same.next}
        onKeep={() => { fine.current.add(`${same.name}|${same.type}`); setSame(null); }}
        onOther={() => { if ((value.slots[same.t]?.[same.i]?.name ?? "").trim() === same.name) { pin?.rename(same.t, same.name, same.next); setPatient(same.t, same.i, { name: same.next }); } setSame(null); }} />}
      {days && pin && (() => {
        const p = listOf(days.t)[days.i], on = p ? pin.of(days.t, p.name).days : [];
        return (
          <div ref={daysBox} role="group" aria-label={`${days.t} ${p?.name ?? ""} 반복할 요일`} style={{ left: days.left, top: days.top, width: DAYS_W }} className="fixed z-50 flex h-[38px] items-center gap-1 rounded-lg border border-[#B9AEE0] bg-white px-1.5 shadow-[0_10px_28px_rgb(16_38_58/0.22)]">
            <span className="shrink-0 text-[12px] font-semibold text-[#4B3A8C]">매주</span>
            {DAYS.map(d => <button key={d} type="button" data-nav aria-pressed={on.includes(d)} aria-label={`${WEEKDAYS[d]}요일`} onClick={() => pickDay(d)}
              className={`h-7 min-w-0 flex-1 rounded border text-[13px] font-semibold ${on.includes(d) ? "border-[#5B4BA8] bg-[#5B4BA8] text-white" : `border-[#DDD7F0] bg-white hover:bg-[#EDE9FA] ${d === 0 ? "text-[#C0392B]" : d === 6 ? "text-[#2D5596]" : "text-[#3B5566]"}`}`}>{WEEKDAYS[d]}</button>)}
          </div>
        );
      })()}
      {shared && <SameGear gear={shared.gear} users={shared.users} onNo={() => setShared(null)} onYes={() => { setShared(null); shared.go(); }} />}
      {drag && (
        <div aria-hidden className="pointer-events-none fixed z-50 rounded-md bg-[#0E6B78] px-2.5 py-1 text-[14px] font-semibold text-white shadow-lg" style={{ left: drag.x + 12, top: drag.y + 8 }}>
          {drag.name}{drag.over && drag.over.t !== drag.t ? ` → ${drag.over.t}` : ""}
        </div>
      )}
    </div>
  );
}

/** 장비 칸. 쓸 장비가 하나면 체크만 하고, 여럿이면 체크할 때 고른다. 고른 장비의 이름이 아래에 작게 보인다. */
function EquipCell({ patient: p, equipment, known, disabled, at, onPick }: { patient: Patient; equipment: Equip[]; known: Equip[]; disabled: boolean; at: string; onPick: (id: string | undefined) => void }) {
  const [open, setOpen] = useState<{ left: number; top: number } | null>(null), box = useRef<HTMLSpanElement>(null);
  const now = known.find(e => e.id === p.equip), none = !equipment.length;
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(null); }, esc = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") setOpen(null); }, off = () => setOpen(null);
    document.addEventListener("pointerdown", out); document.addEventListener("keydown", esc); window.addEventListener("scroll", off, true); window.addEventListener("resize", off);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", off, true); window.removeEventListener("resize", off); };
  }, [open]);
  const ask = () => { const r = box.current!.getBoundingClientRect(); setOpen({ left: Math.max(8, Math.min(r.left - 20, window.innerWidth - 128)), top: Math.min(r.bottom + 2, window.innerHeight - equipment.length * 36 - 16) }); };
  return (
    <span ref={box} className={`relative grid w-10 shrink-0 self-stretch ${now ? "grid-rows-[1fr_auto]" : ""}`}>
      <label className={hit}><input type="checkbox" className={txBox} checked={!!now} disabled={disabled || !p.name.trim() || (none && !now)} aria-label={`${at} ${p.name || "환자"} 장비${now ? ` ${now.name}` : ""}`}
        title={none ? "설정에서 장비를 쓸 사람으로 지정되면 체크할 수 있어요" : now ? `${now.name} · ${HELP.equip}` : HELP.equip}
        onChange={() => { if (now) onPick(undefined); else if (equipment.length === 1) onPick(equipment[0].id); else ask(); }} /></label>
      {now && <button type="button" disabled={disabled || equipment.length < 2} onClick={ask} title={equipment.length > 1 ? "눌러서 다른 장비로 바꾸기" : now.name} className="-mt-px w-10 truncate text-center text-[10px] font-semibold leading-[11px] text-[#1F6B43] enabled:hover:underline">{now.name}</button>}
      {open && (
        <span role="menu" aria-label="장비 고르기" style={open} className="fixed z-50 grid w-[7.5rem] gap-0.5 rounded-lg border border-[#A9D3B6] bg-white p-1 shadow-[0_10px_28px_rgb(16_38_58/0.22)]">
          {equipment.map((e, i) => <button key={e.id} type="button" role="menuitemradio" aria-checked={e.id === p.equip} autoFocus={i === 0} onClick={() => { onPick(e.id); setOpen(null); }}
            className={`truncate rounded px-3 py-1.5 text-left text-[14px] font-medium ${e.id === p.equip ? "bg-[#D9F0DF] font-semibold" : "hover:bg-[#EFFAF1] focus:bg-[#EFFAF1]"} outline-none`}>{e.name}</button>)}
        </span>
      )}
    </span>
  );
}
