import { useEffect, useMemo, useRef, useState } from "react";
import Handover from "../components/Handover";
import EndReportForm from "../components/EndReportForm";
import InstructionBox, { type Instruction } from "../components/InstructionBox";
import ScheduleEditor from "../components/ScheduleEditor";
import { isDoer, type EndReport, nameKey, HALF_LABEL, type Half, type HalfLeave, type Leave, type Patient, type Prefs, type StartReport, DUE, addDays, carryStart, cleanPrefs, configFor, dateKo, emptyEnd, emptyStart, type EquipUse, equipOf, equipUses, sameTime, schedulePatients, halfOf, kindByHour, mergeStart, missedOf, normalizeEnd, syncMissed, normalizeStart, offHalves, onLeave, openRowsOf, timeKo, WEEKDAYS } from "../domain";
import { EVERY, type Fixed, applyFixed, dowOf, fixedAt, fixedOf, followFixed, isOn } from "../fixed";
import { ApiError, api } from "../lib/api";
import { memoSig } from "../lib/handover";
import { fromLast, readLast } from "../lib/lastStart";
import { type Missing, goMissing, missingItems } from "../lib/missing";
import { useSession } from "../lib/session";

type Row = { kind: "start" | "end"; data: StartReport | EndReport; submitted_at: string; updated_at: string; edited_by: string };
type Kind = "start" | "end";
/** 두 보고의 제목 색. 시작 전은 아침빛 주황, 마감은 저녁빛 남보라. */
const TAB: Record<Kind, { on: string; off: string; title: string }> = {
  start: { on: "border-[#E08A1E] bg-[#FFE9C7]", off: "border-transparent bg-[#FFF8EC] hover:bg-[#FFF1DA]", title: "text-[#8A4B00]" },
  end: { on: "border-[#4B4FA6] bg-[#DEDFF6]", off: "border-transparent bg-[#F4F4FC] hover:bg-[#EAEBF9]", title: "text-[#363A8C]" },
};

const LOADED_NOTE = "전체스케줄에서 「스케줄 불러오기」로 채운 스케줄이에요. 아직 제출한 것은 아니니 확인하고 제출해 주세요.";
/** 날짜 옆 단추. 전체스케줄과 같은 모양이다 */
const nav = "h-10 rounded-md border border-[#C9D6DE] bg-white px-3 text-[15px] hover:border-[#0E6B78] disabled:opacity-40";
const draftKey = (id: number, d: string, k: Kind) => `pt.draft.${id}.${d}.${k}`;
const readDraft = <T,>(key: string): T | null => { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch { return null; } };
/** 휴가 메뉴에 넣은 휴가와 반차(그날 쉬는 시간) */
type Off = { am: boolean; pm: boolean };
/** 적던 시작 전 보고. off 는 그때 휴가·반차로 켜 둔 쪽이다. */
type StartDraft = StartReport & { off?: Off };
/**
 * 오전반휴·오후반휴를 휴가 메뉴에 맞춘다. 휴가나 반차가 있는 날은 그대로 따르고(반차는 그쪽만),
 * 없는 날은 직접 누른 것을 두되 전에 휴가 때문에 켜 둔 것(was)은 끈다.
 */
const fitOff = (s: StartReport, off: Off, was?: Off): StartReport =>
  off.am || off.pm ? { ...s, halfAm: off.am, halfPm: off.pm } : { ...s, halfAm: s.halfAm && !was?.am, halfPm: s.halfPm && !was?.pm };
/** 내가 고치기 시작한 내용: 서버에 있던 것과 그때(at). 그 사이 전체스케줄에서 바뀐 것과 합칠 때 쓴다. at 이 비었으면 서버에 아직 없던 때다. */
type Sync = { at: string; data: StartReport; /** 전체스케줄의 「스케줄 불러오기」로 채운 것에서 시작했는가 */ loaded?: boolean };
/** 서버에 있는 내 시작 전 보고. row 가 없으면 아직 내지 않고 적어 둔 것이다. */
type Remote = Sync & { row?: Row };
const syncKey = (id: number, d: string) => `pt.draft.${id}.${d}.sync`;
const ROW = (r: Row): Remote => ({ at: r.updated_at, data: normalizeStart(r.data), row: r });
const writeDraft = (key: string, v: unknown) => { try { v === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)); } catch { /* 저장소가 막힌 브라우저 */ } };

export default function Report() {
  const { me, today, config, admin, can } = useSession();
  const equipment = useMemo(() => equipOf(config, me?.id ?? 0), [config, me?.id]);
  // 마감 보고에는 내 치료실에서 쓰는 항목만 나온다.
  const endConfig = useMemo(() => configFor(config, me?.part ?? ""), [config, me?.part]);
  const [date, setDate] = useState(today);
  // 새벽 1시~아침 9시에는 시작 전 보고, 그 밖에는 마감 보고를 먼저 연다. 탭은 언제든 눌러서 바꿀 수 있다.
  const [tab, setTab] = useState<Kind>(() => kindByHour());
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [leave, setLeave] = useState(false);
  const [half, setHalf] = useState<Half | undefined>();
  // 다른 곳(전체스케줄, 휴가)에서 내 시작 전 보고가 바뀌었는데 고치던 내용이 있어 덮지 않고 기다리는 것
  const [fresh, setFresh] = useState<Remote | null>(null);
  const [saved, setSaved] = useState<Partial<Record<Kind, Row>>>({});
  const [start, setStart] = useState<StartReport>(emptyStart());
  const [end, setEnd] = useState<EndReport>(emptyEnd());
  const [dirty, setDirty] = useState<Record<Kind, boolean>>({ start: false, end: false });
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<"" | "end" | "type" | "lack" | "reply">("");
  const [waiting, setWaiting] = useState<Instruction[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [handing, setHanding] = useState(false);
  /** 처음부터 다시 읽게 한다 */
  const [again, setAgain] = useState(0);
  // 「고정」한 환자들(모든 요일). 차례로 저장하고, loose 는 줄만 지워 고정이 남은 환자다.
  const [fixed, setFixed] = useState<Fixed[]>([]), [loose, setLoose] = useState<Fixed | null>(null);
  const pins = useRef<Fixed[]>([]), pinRow = useRef<Promise<void>>(Promise.resolve());
  const putPins = (l: Fixed[]) => { pins.current = l; setFixed(l); };
  const editable = date >= today || admin, ahead = date > today;

  // 화면을 켜 둔 채 시간이 바뀌면 탭도 따라 바꾼다. 고치던 내용이 있으면 그대로 둔다.
  const typing = useRef(false);
  typing.current = dirty.start || dirty.end;
  useEffect(() => {
    let last = kindByHour();
    const t = setInterval(() => { const k = kindByHour(); if (k !== last) { last = k; if (!typing.current) setTab(k); } }, 30_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!me) return;
    let live = true;
    api<{ prefs: Prefs }>("/api/me/prefs").then(r => live && setPrefs(cleanPrefs(r.prefs))).catch(() => live && setPrefs(cleanPrefs(null)));
    return () => { live = false; };
  }, [me]);
  const off = useRef<Off>({ am: false, pm: false });
  // 지금 화면의 내용이 서버의 어느 것에서 시작했는가. 고치기 시작할 때 이 브라우저에도 적어 둔다.
  const sync = useRef<Sync>({ at: "", data: emptyStart() }), kept = useRef<string | null>(null), sentSig = useRef("");
  /** 제출을 누르지 않아도 바로 보내는 것: 장비와 인수인계 메모 */
  const sigOf = (s: StartReport) => JSON.stringify([equipUses(s, config.lunch).map(u => [u.from, u.to, u.name, u.equip, u.type, u.missed]), memoSig(s)]);
  const setSync = (s: Sync, dirtyNow: boolean) => {
    sync.current = s;
    if (dirtyNow) { writeDraft(syncKey(me!.id, date), s); kept.current = s.at; } else { writeDraft(syncKey(me!.id, date), null); kept.current = null; }
  };
  const readServer = async (): Promise<Remote | null> => {
    const s = (await api<{ reports: Row[] }>(`/api/reports?date=${date}`)).reports.find(x => x.kind === "start");
    if (s) return ROW(s);
    const d = (await api<{ draft: { data: StartReport; updated_at: string } | null }>(`/api/equip/${date}/draft`)).draft;
    return d && { at: d.updated_at, data: normalizeStart(d.data) };
  };
  /** 그날 내 휴가와 반차를 읽어 화면에 알리고, 쉬는 시간을 돌려준다. */
  async function readOff(id: number): Promise<{ off: Off; show: () => void }> {
    const r = await api<{ leaves: Leave[]; halves: HalfLeave[] }>(`/api/leaves?from=${date}&to=${date}`);
    return { off: offHalves(r.leaves, r.halves, id, date), show: () => { setLeave(onLeave(r.leaves, id, date)); setHalf(halfOf(r.halves, id, date)); } };
  }
  async function savePrefs(p: Prefs) {
    const before = prefs;
    setPrefs(p);
    try { await api("/api/me/prefs", { method: "PUT", json: { prefs: p } }); }
    catch (e) { setPrefs(before); setMsg({ error: `묶음을 저장하지 못했어요. ${(e as Error).message}` }); }
  }

  useEffect(() => {
    if (!me) return;
    let live = true;
    setLoaded(false); setMsg({}); setNote(""); setFresh(null); setLeave(false); setHalf(undefined); setLoose(null);
    (async () => {
      const [r, o, w, fx] = await Promise.all([api<{ reports: Row[] }>(`/api/reports?date=${date}`), readOff(me.id).catch(() => null), api<{ draft: { data: StartReport; updated_at: string } | null }>(`/api/equip/${date}/draft`).catch(() => ({ draft: null })), pinRow.current.then(() => api<{ fixed: Fixed[] }>("/api/reports/fixed"))]);
      if (!live) return;
      putPins(fx.fixed);
      o?.show();
      off.current = o?.off ?? { am: false, pm: false };
      // 휴가 메뉴에서 넣은 휴가와 반차는 아직 안 낸 보고에도 켜 둔다. 이미 낸 보고는 서버가 바꿔 둔다.
      const withOff = (s: StartReport, was?: Off) => fitOff(s, off.current, was);
      const map: Partial<Record<Kind, Row>> = {};
      for (const x of r.reports) map[x.kind] = x;
      setSaved(map);
      const dsRaw = readDraft<StartDraft>(draftKey(me.id, date, "start"));
      // 창을 닫을 때 저절로 저장된 것과 같은 내용이면 고치던 것으로 보지 않는다.
      const dsAll = dsRaw ? normalizeStart(dsRaw) : null; let ds = dsAll && map.start && JSON.stringify(dsAll) === JSON.stringify(normalizeStart(map.start.data)) ? null : dsAll;
      // 적던 것이 있는데 그 사이 전체스케줄 등에서 바뀌었으면 합친다. 합칠 수 없으면 알리고 고르게 한다.
      const remote: Remote | null = map.start ? ROW(map.start) : w.draft && { at: w.draft.updated_at, data: normalizeStart(w.draft.data) };
      const was = readDraft<Sync>(syncKey(me.id, date));
      let clash = false, joined = false;
      if (ds && remote && was?.at !== remote.at) {
        const m = was ? mergeStart(was.data, remote.data, ds) : JSON.stringify(ds) === JSON.stringify(remote.data) ? ds : null;
        if (m) { joined = true; ds = m; writeDraft(draftKey(me.id, date, "start"), { ...m, off: off.current }); } else clash = true;
      }
      const deRaw = readDraft<EndReport>(draftKey(me.id, date, "end"));
      const de = deRaw ? normalizeEnd(deRaw) : null;
      const e = de ?? (map.end ? normalizeEnd(map.end.data as EndReport) : emptyEnd());
      const begun = ds ? withOff(ds, dsRaw?.off) : map.start ? normalizeStart(map.start.data) : remote ? withOff(remote.data) : null;
      sync.current = clash ? was ?? { at: "", data: emptyStart() } : remote ?? (ds && was) ?? { at: "", data: emptyStart() };
      sentSig.current = remote && !map.start ? sigOf(remote.data) : ""; kept.current = null;
      if (ds) setSync(sync.current, true); else writeDraft(syncKey(me.id, date), null);
      if (clash) setFresh(remote);
      if (joined || (!ds && remote && !map.start)) setNote("전체스케줄이나 다른 PC에서 바뀐 내용을 반영했어요.");
      // 아직 안 낸 마감 보고에는 시작 전 보고의 미실시 체크를 채워 둔다.
      setEnd(begun && !map.end && date <= today ? { ...e, missed: syncMissed(e.missed, missedOf(begun, config.lunch)) } : e);
      if (begun) setStart(begun);
      else {
        const last = await api<{ report: Row | null; loaded: StartReport | null }>(`/api/reports/last-start?date=${date}`).catch(() => ({ report: null, loaded: null }));
        if (!live) return;
        const n = pins.current.filter(f => isOn(f, dowOf(date))).length, from = last.report && (last.report as Row & { work_date: string }).work_date;
        if (last.loaded) {
          sync.current = { at: "", data: withOff(normalizeStart(last.loaded)), loaded: true };
          setStart(sync.current.data);
          setNote(LOADED_NOTE);
        } else if ((from || n) && date >= today) {
          sync.current = { at: "", data: withOff(applyFixed(carryStart(last.report?.data), from, date, pins.current, config.lunch)) };
          setStart(sync.current.data);
          setNote(`${from ? `내가 마지막에 보낸 ${dateKo(from)} 스케줄${n ? `과 ${WEEKDAYS[dowOf(date)]}요일에 들어가는 고정 환자 ${n}명` : ""}을` : `${WEEKDAYS[dowOf(date)]}요일에 들어가는 고정 환자 ${n}명을`} 채워 뒀어요. ${date === today ? "오늘" : "이날"} 일정에 맞게 고쳐 주세요.`);
        } else { sync.current = { at: "", data: withOff(emptyStart()) }; setStart(sync.current.data); }
      }
      setDirty({ start: !!ds || (!!remote && !map.start), end: !!de });
      setLoaded(true);
    })().catch(e => live && setMsg({ error: (e as Error).message }));
    return () => { live = false; };
  }, [date, me, today, again]);

  // 전체스케줄이나 휴가에서 바뀐 내용을 20초 안에 가져온다. 고치던 내용이 있으면 덮지 않고 알린다.
  const now = useRef({ saved: saved.start, start, dirty: dirty.start, fresh });
  now.current = { saved: saved.start, start, dirty: dirty.start, fresh };
  /** 서버의 내 시작 전 보고를 화면에 맞춘다. 고치던 것이 없으면 그대로 받고, 있으면 합친다. 합칠 수 없으면 false. */
  function join(r: Remote | null): boolean {
    if (!r || r.at === sync.current.at || (r.row && now.current.saved && r.at < now.current.saved.updated_at)) return true;
    const mine = now.current.start;
    if (!now.current.dirty) { take(r); return true; }
    const m = mergeStart(sync.current.data, r.data, mine);
    if (!m) { setFresh(r); return false; }
    const changed = JSON.stringify(m) !== JSON.stringify(normalizeStart(mine));
    if (r.row) setSaved(x => ({ ...x, start: r.row }));
    sentSig.current = r.row ? "" : sigOf(r.data);
    setSync({ at: r.at, data: r.data }, true);
    if (changed) {
      now.current.start = m; setStart(m); writeDraft(draftKey(me!.id, date, "start"), { ...m, off: off.current }); fillMissed(m);
      setNote("전체스케줄에서 바뀐 내용을 적던 보고에 합쳤어요.");
    }
    return true;
  }
  useEffect(() => {
    if (!me || !loaded) return;
    let live = true;
    const check = async () => {
      if (document.hidden) return;
      const [r, o] = await Promise.all([readServer().catch(() => null), readOff(me.id).catch(() => null)]);
      if (!live) return;
      const was = off.current, { saved: old, dirty } = now.current;
      let cur = now.current.start;
      if (o) {
        o.show();
        off.current = o.off;
        // 화면을 켜 둔 사이 휴가나 반차가 바뀌었으면, 아직 안 냈거나 고치던 보고에도 바로 켜고 끈다.
        if ((!old || dirty) && (was.am !== o.off.am || was.pm !== o.off.pm)) {
          cur = fitOff(cur, o.off, was);
          setStart(cur);
          if (dirty) writeDraft(draftKey(me.id, date, "start"), { ...cur, off: o.off });
        }
      }
      if (o) now.current.start = cur;
      if (!now.current.fresh && !sending.current) joinNow.current(r);
      if (live) await followNow.current(r);
    };
    const t = setInterval(check, 20_000);
    document.addEventListener("visibilitychange", check); window.addEventListener("focus", check);
    return () => { live = false; clearInterval(t); document.removeEventListener("visibilitychange", check); window.removeEventListener("focus", check); };
  }, [me, date, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  // 아직 내지도 적어 두지도 않은 날이면, 전체스케줄에서 불러오거나 바꾼 스케줄을 따라간다. 적던 것이 있으면 바뀐 환자만 합치고, 합칠 수 없으면 그대로 둔다.
  async function follow(r: Remote | null) {
    if (!me) return;
    if (r || now.current.saved || sync.current.at || sending.current || date < today || (now.current.dirty && !sync.current.loaded)) return;
    const next = await api<{ loaded: StartReport | null }>(`/api/reports/last-start?date=${date}`).catch(() => null);
    if (day.current !== date || !next || now.current.saved || sync.current.at || sending.current) return;
    const l = next.loaded && fitOff(normalizeStart(next.loaded), off.current), base = sync.current;
    if (!l) { if (base.loaded && !now.current.dirty) setAgain(x => x + 1); return; }
    if (base.loaded && JSON.stringify(carryStart(l)) === JSON.stringify(carryStart(base.data))) return;
    if (now.current.dirty) {
      const m = base.loaded ? mergeStart(base.data, l, now.current.start) : null;
      if (!m) return;
      now.current.start = m; setStart(m); writeDraft(draftKey(me.id, date, "start"), { ...m, off: off.current }); setSync({ at: "", data: l, loaded: true }, true);
    } else { sync.current = { at: "", data: l, loaded: true }; now.current.start = l; setStart(l); }
    setNote(LOADED_NOTE);
  }
  const followNow = useRef(follow);
  followNow.current = follow;
  // 20초마다 부르는 곳에서도 지금 화면의 마감 보고를 보게 한다.
  const joinNow = useRef(join);
  joinNow.current = join;
  /** 서버의 것으로 바꾼다. 아직 안 낸 보고(row 없음)면 고친 내용으로 남겨 둔다. */
  function take(r: Remote) {
    const s = r.row;
    if (s) setSaved(x => ({ ...x, start: s }));
    now.current.start = r.data; setStart(r.data); setDirty(d => ({ ...d, start: !s })); setFresh(null);
    writeDraft(draftKey(me!.id, date, "start"), s ? null : { ...r.data, off: off.current });
    sentSig.current = s ? "" : sigOf(r.data); setSync({ at: r.at, data: r.data }, !s);
    if (!saved.end) fillMissed(r.data);
    setNote(!s ? "전체스케줄이나 다른 PC에서 바뀐 내용을 반영했어요." : s.edited_by ? `${s.edited_by}님이 고친 스케줄을 불러왔어요.` : "다른 화면에서 바뀐 스케줄을 불러왔어요.");
  }

  // 미실시 환자의 사유와 외래·입원을, 다른 팀원이 먼저 적어 둔 것이 있으면 빈 칸에만 채운다. 이름마다 한 번만 묻는다.
  const [missedFrom, setMissedFrom] = useState<Record<string, string>>({});
  const endNow = useRef({ end, date }), askedNames = useRef(new Set<string>());
  endNow.current = { end, date };
  async function fillReasons() {
    if (!me || !loaded || !editable || date > today) return;
    const names = [...new Set(endNow.current.end.missed.filter(r => r.name.trim() && !r.reason).map(r => nameKey(r.name)))].filter(k => !askedNames.current.has(`${date}|${k}`));
    await Promise.all(names.map(async k => {
      askedNames.current.add(`${date}|${k}`);
      const r = await api<{ hint: { day: string; staff: string; type: "외래" | "입원" | ""; reason: string; etc: string } | null }>(`/api/reports/missed-hint?date=${date}&name=${encodeURIComponent(k)}`).catch(() => { askedNames.current.delete(`${date}|${k}`); return null; });
      const h = r?.hint, now = endNow.current;
      if (!h || now.date !== date || !now.end.missed.some(x => nameKey(x.name) === k && !x.reason)) return;
      const next = { ...now.end, missed: now.end.missed.map(x => (nameKey(x.name) === k && !x.reason ? { ...x, reason: h.reason, etc: h.etc, type: x.type || h.type } : x)) };
      endNow.current = { end: next, date };
      update<EndReport>("end", setEnd)(next);
      setMissedFrom(m => ({ ...m, [k]: `${h.staff}님이 ${h.day === date ? "같은 날" : dateKo(h.day)} 적은 내용으로 채웠어요. 다르면 고쳐 주세요` }));
    }));
  }
  // 시작 전 보고에서 체크해 넘어온 환자는 마감 보고를 열 때 채운다.
  const autoNames = end.missed.filter(r => r.auto && !r.reason).map(r => nameKey(r.name)).join("|");
  useEffect(() => { if (tab === "end" && autoNames) fillReasons(); }, [tab, autoNames, loaded, date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { askedNames.current.clear(); setMissedFrom({}); }, [date]);

  // 장비를 고르거나 지운 것과 인수인계 메모는 제출을 누르지 않아도 전체스케줄의 장비사용에 바로 나온다.
  // 이미 낸 보고는 그대로 다시 저장하고, 아직 안 낸 보고는 시작 전 보고를 따로 적어 둔다(낸 것으로 치지 않는다).
  const gearSig = useMemo(() => sigOf(start), [start, config.lunch]); // eslint-disable-line react-hooks/exhaustive-deps
  const savedSig = useMemo(() => saved.start && sigOf(normalizeStart(saved.start.data)), [saved.start, config.lunch]); // eslint-disable-line react-hooks/exhaustive-deps
  const pending = useRef<(() => Promise<string>) | null>(null), sent = useRef<Promise<string>>(Promise.resolve("")), day = useRef(date), sending = useRef(false);
  day.current = date;
  // 화면을 떠나거나 날짜를 바꿀 때 기다리던 것이 있으면 바로 보낸다(아래 효과보다 먼저 두어야 먼저 불린다).
  useEffect(() => {
    const flush = () => { void pending.current?.(); };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, [date]);
  useEffect(() => {
    if (!me || !loaded || !editable || !dirty.start || busy || fresh) return;
    const base = saved.start?.updated_at;
    if (base ? gearSig === savedSig : gearSig === sentSig.current) return;
    // 저장했으면 빈 글, 못 했으면 까닭을 준다.
    const send = async (): Promise<string> => {
      window.clearTimeout(timer); pending.current = null; sending.current = true;
      try {
        if (base === undefined) {
          sentSig.current = gearSig;
          const r = await api<{ updated_at: string }>(`/api/equip/${date}`, { method: "PUT", keepalive: true, json: { data: start, base: sync.current.at } });
          if (day.current === date) setSync({ at: r.updated_at, data: r.updated_at ? normalizeStart(start) : sync.current.data, loaded: !r.updated_at && sync.current.loaded }, true); else writeDraft(syncKey(me.id, date), { at: r.updated_at, data: start });
        }
        else {
          const r = await api<{ report: Row }>(`/api/reports/${date}/start`, { method: "PUT", keepalive: true, json: { data: start, base } });
          if (day.current === date) {
            setSaved(s => ({ ...s, start: r.report }));
            setSync(ROW(r.report), now.current.start !== start);
            // 보내는 사이 더 고친 것이 없으면 다 저장된 것이다.
            if (now.current.start === start) { setDirty(d => ({ ...d, start: false })); writeDraft(draftKey(me.id, date, "start"), null); setMsg({ ok: "바뀐 내용을 시작 전 보고에 바로 저장했어요" }); }
          }
        }
        window.dispatchEvent(new Event("pt:equip"));
        return "";
      } catch (e) {
        if (base === undefined) sentSig.current = "";
        if (day.current !== date) return "";
        if (e instanceof ApiError && e.status === 409) {
          const r = await readServer().catch(() => null);
          if (day.current === date) joinNow.current(r);
          return "그 사이 다른 화면에서 바뀐 내용이 있어 합쳤어요. 한 번 더 눌러 주세요";
        }
        setMsg({ error: `바뀐 내용을 바로 저장하지 못했어요. ${(e as Error).message}` });
        return `저장하지 못했어요. ${(e as Error).message}`;
      } finally { sending.current = false; }
    };
    const go = () => (sent.current = send()), timer = window.setTimeout(go, 600);
    pending.current = go;
    return () => { window.clearTimeout(timer); pending.current = null; };
  }, [gearSig, savedSig, start, loaded, editable, dirty.start, busy, fresh, date]); // eslint-disable-line react-hooks/exhaustive-deps
  /** 인수인계의 「저장」. 기다리던 것이 있으면 바로 보내고, 보내는 중이면 끝날 때까지 기다린다. */
  async function saveHand(): Promise<string> {
    if (now.current.fresh) return "다른 화면에서 시작 전 보고가 바뀌었어요. 이 창을 닫고 위의 알림을 먼저 확인해 주세요";
    const why = await sent.current;
    if (pending.current) return pending.current();
    return why;
  }
  /** 그 시간에 그 장비를 쓰는 환자들: 다른 치료사는 서버에서 방금 읽고, 내 것은 화면에서 본다. */
  async function gearUsers(equip: string, time: string, skip: { t: string; i: number }) {
    const from = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)), to = from + start.interval;
    const r = await api<{ uses: (EquipUse & { member: number; staff: string })[] }>(`/api/equip/${date}`).catch(() => ({ uses: [] }));
    const mine = equipUses(now.current.start, config.lunch).filter(u => u.time !== skip.t || u.i !== skip.i).map(u => ({ ...u, staff: me!.name }));
    return sameTime([...r.uses.filter(u => u.member !== me!.id), ...mine], equip, from, to);
  }

  if (!me) return null;

  function update<T>(k: Kind, set: (v: T) => void) { return (v: T) => { set(v); setDirty(d => ({ ...d, [k]: true })); writeDraft(draftKey(me!.id, date, k), k === "start" ? { ...v, off: off.current } : v); if (k === "start" && kept.current !== sync.current.at) setSync(sync.current, true); setMsg({}); }; }

  /** 시작 전 보고의 미실시 체크를 마감 보고의 미실시 환자에 옮긴다. 바뀐 것이 없으면 그대로 둔다. */
  function fillMissed(s: StartReport) {
    if (ahead || !editable) return;
    const missed = syncMissed(end.missed, missedOf(s, config.lunch));
    if (JSON.stringify(missed) !== JSON.stringify(end.missed)) update<EndReport>("end", setEnd)({ ...end, missed });
  }
  /** 고정을 풀고(remove) 고정한다(add). 한꺼번에 저장한다. 화면에 먼저 보이고, 저장하지 못하면 서버의 것으로 되돌린다. */
  function savePin(remove: Fixed[], add: Fixed[]) {
    if (!remove.length && !add.length) return;
    const is = (a: Fixed, l: Fixed[]) => l.some(b => a.dow === b.dow && a.time === b.time && a.name === b.name);
    putPins([...pins.current.filter(f => !is(f, remove) && !is(f, add)), ...add]);
    setLoose(null);
    pinRow.current = pinRow.current.then(async () => {
      try { await api("/api/reports/fixed", { method: "PUT", keepalive: true, json: { remove, add } }); }
      catch (e) {
        setMsg({ error: `고정을 저장하지 못했어요. ${(e as Error).message}` });
        await api<{ fixed: Fixed[] }>("/api/reports/fixed").then(r => putPins(r.fixed)).catch(() => {});
      }
    });
  }
  const dow = dowOf(date), dayText = `${WEEKDAYS[dow]}요일`, pinOf = (t: string, name: string) => fixedAt(pins.current, dow, now.current.start.interval, config.lunch, t, name);
  const pin = {
    /** 지난 날짜에서는 고정을 바꾸지 않는다 */
    locked: date < today,
    dow,
    of: (t: string, name: string) => { const l = fixedOf(fixed, start.interval, config.lunch, t, name); return { days: l.filter(f => f.dow !== EVERY).map(f => f.dow), daily: l.some(f => f.dow === EVERY) }; },
    /** 고른 요일들이나 매일로 맞춘다. 이미 고정한 요일의 내용은 그대로 두고, 새로 고른 것은 지금 줄의 내용으로 넣는다. */
    set: (t: string, p: Patient, to: { days: number[]; daily: boolean }) => {
      const old = fixedOf(pins.current, now.current.start.interval, config.lunch, t, p.name), name = p.name.trim(), want = to.daily ? [EVERY] : to.days;
      savePin(old.filter(f => !want.includes(f.dow)), want.filter(d => !old.some(f => f.dow === d)).map(d => ({ dow: d, time: t, name, type: p.type, tx: p.tx, ...(p.equip ? { equip: p.equip } : {}) })));
      setMsg({ ok: to.daily ? `${name}님을 매일 ${t}에 고정했어요` : want.length ? `${name}님을 매주 ${[1, 2, 3, 4, 5, 6, 0].filter(d => want.includes(d)).map(d => WEEKDAYS[d]).join("·")}요일 ${t}에 고정했어요` : `${name}님의 고정을 풀었어요` });
    },
    rename: (t: string, was: string, name: string) => {
      const old = pinOf(t, was), p = now.current.start.slots[t]?.find(x => x.name.trim() === name.trim());
      if (old && name.trim() && !pin.locked) savePin([old], [{ ...old, name: name.trim(), ...(p ? { type: p.type } : {}) }]);
    },
    removed: (t: string, name: string) => { const old = pinOf(t, name); if (old && !pin.locked) setLoose(old); },
  };
  const changeStart = (v: StartReport) => {
    if (!pin.locked) for (const x of followFixed(pins.current, dow, start, v, config.lunch)) savePin([x.from], [x.to]);
    update<StartReport>("start", setStart)(v);
    const was = JSON.stringify(missedOf(start, config.lunch)), next = JSON.stringify(missedOf(v, config.lunch));
    if (was === next) return;
    fillMissed(v);
    if (saved.end && !ahead) setMsg({ ok: "마감 보고의 미실시 환자도 바뀌었어요. 이미 낸 마감 보고는 다시 제출해 주세요" });
  };

  /** 물어본 뒤 바꾸고, 바로 저장해 전체스케줄에도 나오게 한다. 안 낸 날이면 낸 것으로 치지 않는다. */
  async function loadPrevious() {
    setMsg({}); setBusy(true);
    try {
      const { report: prev } = await readLast(date);
      if (!prev) { setMsg({ error: "아직 제출한 시작 전 보고가 없어 불러올 수 없어요" }); return; }
      const when = `${dateKo(prev.work_date)} 보고, ${timeKo(prev.saved_at)} 제출`, mine = now.current.start;
      if (schedulePatients(mine, config.lunch).length && !confirm(`${dateKo(date)}의 스케줄을 내가 마지막으로 제출한 스케줄(${when})로 바꿀까요? 지금 적힌 환자는 지워져요.`)) return;
      if (can("schedule")) {
        const old = await readServer(), next = fromLast(prev, date, mine, !!old?.row, pins.current, config.lunch);
        await api("/api/schedule", { method: "PUT", json: { date, changes: [{ memberId: me!.id, data: next, ...(old?.row ? { base: old.at } : { draft: true, base: old?.at ?? "" }) }] } });
        const r = await readServer();
        if (day.current !== date) return;
        if (r) take(r);
      } else changeStart(fromLast(prev, date, mine, true, pins.current, config.lunch));
      setNote(`내가 마지막으로 제출한 스케줄(${when})을 불러왔어요.${saved.start ? "" : " 확인하고 제출해 주세요."}`);
    } catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(false); }
  }

  async function submit() {
    setBusy(true); setMsg({});
    try {
      let data: StartReport | EndReport = end;
      if (tab === "start") {
        // 화면을 켜 둔 사이 휴가나 반차가 바뀌었을 수 있어, 보내기 직전에 한 번 더 맞춘다. 서버도 휴가대로 맞춘다.
        const o = await readOff(me!.id).catch(() => null);
        // 전체스케줄에서 방금 바뀐 것이 있으면 덮어쓰지 않고 합쳐서 낸다. 합칠 수 없으면 알리고 멈춘다(알림을 보고 다시 누르면 지금 화면대로 낸다).
        if (!fresh) { const r = await readServer().catch(() => null); if (!join(r)) { setMsg({ error: "고치는 사이에 전체스케줄에서 내 스케줄이 바뀌었어요. 위의 알림을 확인해 주세요" }); window.scrollTo({ top: 0, behavior: "smooth" }); return; } if (sync.current.loaded) await follow(r); }
        const mine = now.current.start;
        data = o ? fitOff(mine, o.off, off.current) : mine;
        if (o) { o.show(); off.current = o.off; }
      }
      const r = await api<{ report: Row }>(`/api/reports/${date}/${tab}`, { method: "PUT", json: { data } });
      setSaved(s => ({ ...s, [tab]: r.report }));
      setDirty(d => ({ ...d, [tab]: false }));
      if (tab === "start") { setFresh(null); setStart(normalizeStart(r.report.data)); setSync(ROW(r.report), false); sentSig.current = ""; }
      writeDraft(draftKey(me!.id, date, tab), null);
      if (tab === "end" && dirty.start && saved.start && !fresh) {
        // 시작 전 보고에서 미실시 체크만 바꿨으면 같이 저장한다. 다른 것도 고쳤으면 그대로 두고 직접 내게 한다.
        const plain = (d: unknown) => JSON.stringify(carryStart(d));
        if (plain(start) === plain(saved.start.data)) {
          const s = await api<{ report: Row }>(`/api/reports/${date}/start`, { method: "PUT", json: { data: start, base: saved.start.updated_at } }).catch(() => null);
          if (s) { setSync(ROW(s.report), false); setSaved(x => ({ ...x, start: s.report })); setDirty(d => ({ ...d, start: false })); writeDraft(draftKey(me!.id, date, "start"), null); }
        }
      }
      setMsg({ ok: saved[tab] ? "수정한 내용을 다시 보냈어요" : "보고를 제출했어요" });
    } catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(false); }
  }

  const go = (d: string) => { if (!d) return; setDate(d); if (d > today) setTab("start"); };
  const cur = saved[tab];
  const lack = asking === "lack" || tab === "end" ? missingItems(end, endConfig) : [];
  /** 덜 적은 곳으로 간다. 고르지 않으면 첫 번째로. */
  const goLack = (m: Missing | undefined = lack[0]) => { setAsking(""); if (m) requestAnimationFrame(() => goMissing(m)); };
  /** 제출: 회신하지 않은 지시사항이 있으면 먼저 알린다. 확인하지 못했으면(연결 끊김) 막지 않는다. */
  const press = async () => {
    setBusy(true);
    const r = await api<{ instructions: Instruction[] }>(`/api/instructions?date=${date}`).catch(() => null), left = r?.instructions.filter(i => !i.reply) ?? [];
    setBusy(false);
    if (left.length) { setWaiting(left); setAsking("reply"); window.dispatchEvent(new Event("pt:instructions")); } else next();
  };
  const goReply = () => { setAsking(""); requestAnimationFrame(() => { const t = document.querySelector<HTMLTextAreaElement>(`[data-reply="${waiting[0]?.id}"]`); t?.scrollIntoView({ block: "center", behavior: "smooth" }); t?.focus({ preventScroll: true }); }); };
  const next = () => {
    if (tab === "end") setAsking(lack.length ? "lack" : "end");
    else if (schedulePatients(start, config.lunch).some(p => !p.type)) setAsking("type");
    else submit();
  };
  return (
    <main className="mx-auto max-w-[1272px] px-4 pb-24 pt-4 sm:px-6">
      <div className="flex flex-wrap items-start gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.02em]">{dateKo(date)}</h1>
          <p className="mt-1 text-[15px] text-[#5B7180]">{me.part} <b className="ml-0.5 text-[22.5px] font-bold leading-tight text-[#10263A]">{me.name}</b></p>
        </div>
        <div className="order-last w-full min-w-0 md:order-none md:w-auto md:flex-1">
          <div className="md:ml-auto md:w-[70%]"><InstructionBox date={date} canReply={editable} /></div>
        </div>
        <div className="ml-auto flex items-center gap-1.5 text-sm font-medium text-[#3B5566] md:ml-0">
          <label htmlFor="report-date" className="mr-0.5">날짜</label>
          <button type="button" aria-label="전날" onClick={() => go(addDays(date, -1))} className={nav}>‹</button>
          <input id="report-date" type="date" value={date} max={addDays(today, 366)} onChange={e => go(e.target.value)} className="h-10 rounded-md border border-[#C9D6DE] bg-white px-3 text-[15px]" />
          <button type="button" aria-label="다음 날" disabled={date >= addDays(today, 366)} onClick={() => go(addDays(date, 1))} className={nav}>›</button>
        </div>
        {date !== today && <button onClick={() => setDate(today)} className="h-10 rounded-md border border-[#C9D6DE] bg-white px-3 text-[15px]">오늘로</button>}
      </div>
      {leave && <p className="mt-3 rounded-md bg-[#FCE8EF] px-4 py-2 text-[15px] text-[#8A1F44]">{date === today ? "오늘은 휴가예요." : "휴가로 넣은 날이에요."} 시작 전 보고에 오전반휴와 오후반휴가 켜져 있고, 보고를 내지 않아도 평가 점수에 반영하지 않아요.</p>}
      {half && !leave && <p className="mt-3 rounded-md bg-[#FFF4DC] px-4 py-2 text-[15px] text-[#7A5200]">휴가에 넣은 {HALF_LABEL[half]}가 시작 전 보고에 적용돼 있어요. {half === "am" ? "시작 전 보고" : "마감 보고"}를 {DUE[half === "am" ? "start" : "end"]}까지 못 보내도 미제출 점수에 반영하지 않아요.</p>}
      {fresh && <p role="alert" className="mt-3 flex flex-wrap items-center gap-3 rounded-md bg-[#FDECEA] px-4 py-2 text-[15px] text-[#A42A22]">고치는 사이에 다른 화면에서 시작 전 보고가 바뀌었어요. 그대로 제출하면 바뀐 내용이 사라져요.
        <button type="button" onClick={() => take(fresh)} className="rounded-md border border-[#E3C3C0] bg-white px-3 py-1 text-[14px] font-semibold">바뀐 내용 불러오기</button></p>}

      <div role="tablist" className="mt-3 grid grid-cols-2 border-b border-[#C9D6DE]">
        {(["start", "end"] as Kind[]).map(k => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b-4 px-3 pb-2 pt-1.5 text-left text-[#3B5566] first:rounded-tl-lg last:rounded-tr-lg ${tab === k ? TAB[k].on : TAB[k].off}`}>
            <span className="grid gap-0.5">
            <span className={`inline-flex items-center gap-1.5 text-[18px] font-bold ${TAB[k].title}`}>
              {k === "start" ? "업무 시작 전 보고" : "업무 마감 보고"}
              {k === "start" ? <SunIcon /> : <MoonIcon />}
            </span>
            <span className="text-sm">
              {saved[k] ? <span className="text-[#0B6B4F]">제출함 {timeKo(saved[k]!.updated_at)}</span> : "아직 안 냄"}
              {dirty[k] && <span className="ml-2 text-[#A86A00]">고친 내용 있음</span>}
            </span>
            </span>
            <span className="rounded-md bg-white/80 px-2.5 py-1 text-[13px] leading-snug text-[#4C6373]">
              <b className="font-semibold text-[#A04A1E]">{DUE[k]}</b>까지 보내지 않으면 <b className="font-semibold">미제출 점수</b>가 적용돼요
              <span className="block text-[12px] text-[#6B8392]">늦게 보내도 그대로 남아요 · 휴가·주말·공휴일은 제외</span>
            </span>
          </button>
        ))}
      </div>

      {ahead && <p className="mt-3 rounded-md bg-[#E3F0F2] px-4 py-2 text-[15px] text-[#0B5862]">앞날의 스케줄을 미리 내는 화면이에요. 통계와 점수에는 그날이 되면 반영돼요.{tab === "end" && " 마감 보고는 그날부터 낼 수 있어요."}</p>}
      {!editable && <p className="mt-3 rounded-md bg-[#EEF3F6] px-4 py-2 text-[15px] text-[#3B5566]">지난 날짜 보고서는 보기만 할 수 있어요. 고칠 내용은 팀장에게 알려 주세요.</p>}
      {note && tab === "start" && <p className="mt-3 rounded-md bg-[#E3F0F2] px-4 py-2 text-[15px] text-[#0B5862]">{note}</p>}

      {tab === "start" && (
        <div className="mt-3 flex flex-wrap items-center gap-2.5">
          <button type="button" disabled={!loaded} onClick={() => setHanding(true)} className="rounded-md bg-[#10263A] px-4 py-1.5 text-[15px] font-semibold text-white hover:bg-[#1D3E5C] disabled:opacity-50">인수인계</button>
          <span className="text-[14px] text-[#5B7180]">아래 스케줄에 적은 환자만 모아 메모를 달고 텍스트로 출력해요</span>
        </div>
      )}
      <fieldset disabled={!editable || !loaded || (ahead && tab === "end")} className="mt-3 rounded-lg bg-white px-3 py-1 shadow-[0_0_0_1px_#DCE5EA] sm:px-5">
        {tab === "start"
          ? <div className="py-3"><ScheduleEditor key={date} askSame pin={pin} value={start} onChange={changeStart} withMissed equipment={equipment} gearUsers={gearUsers} config={config} onLoadPrevious={editable ? loadPrevious : undefined} busy={busy} halfLocked={leave || !!half} /></div>
          : <EndReportForm value={end} onChange={update("end", setEnd)} config={endConfig} date={date} part={me.part} lunchHost={config.roomFill.lunch && isDoer(config, "lunch", me)} open={openRowsOf(config, me)} prefs={prefs} onPrefs={savePrefs} onMissedName={fillReasons} missedFrom={missedFrom} />}
      </fieldset>

      {editable && !(ahead && tab === "end") && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#C9D6DE] bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-[1272px] flex-wrap items-center gap-3 px-4 py-2.5 sm:px-6">
            <p aria-live="polite" className={`text-[15px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>
              {msg.error ?? msg.ok ?? (cur ? `${cur.submitted_at ? `${timeKo(cur.submitted_at)}에 처음 제출` : "엑셀로 넣은 보고"}${cur.edited_by ? `, ${cur.edited_by}님이 고침` : ""}` : "아직 제출하지 않았어요")}
            </p>
            {loose && tab === "start" && <p role="status" className="flex flex-wrap items-center gap-2 text-[15px] text-[#4B3A8C]">{loose.name}님을 이날만 지웠어요. {loose.dow === EVERY ? "다른 날" : `다음 ${dayText}`}에는 다시 들어가요.
              <button type="button" onClick={() => { savePin([loose], []); setMsg({ ok: `${loose.name}님의 ${loose.dow === EVERY ? "매일" : dayText} 고정을 풀었어요` }); }} className="rounded-md border border-[#B9AEE0] bg-white px-2.5 py-0.5 text-[14px] font-semibold hover:border-[#5B4BA8]">고정도 풀기</button></p>}
            <button onClick={press} disabled={busy || !loaded} className="ml-auto rounded-md bg-[#0E6B78] px-6 py-2.5 text-[16px] font-semibold text-white hover:bg-[#0B5862] disabled:opacity-50">
              {busy ? "보내는 중…" : cur ? "수정해서 다시 제출" : tab === "start" ? "시작 전 보고 제출" : "마감 보고 제출"}
            </button>
          </div>
        </div>
      )}
      {handing && <Handover start={start} config={config} title={`${dateKo(date)} ${me.part} ${me.name}`} file={`인수인계_${date}_${me.name}`} onChange={editable ? changeStart : undefined} onSave={editable ? saveHand : undefined} onClose={() => setHanding(false)} />}
      {asking && <ConfirmSend key={asking} kind={asking} lack={lack} onGo={goLack} onClose={() => (asking === "lack" ? goLack() : asking === "reply" ? goReply() : setAsking(""))} onSend={() => { setAsking(""); if (asking === "reply") next(); else submit(); }}
        notes={asking === "reply" ? waiting.map(i => i.text) : []} names={asking === "type" ? schedulePatients(start, config.lunch).filter(p => !p.type).map(p => `${p.time} ${p.name}`) : []} />}
    </main>
  );
}

const ASK = {
  reply: { tone: "#D93025", title: "팀장 지시사항이 있습니다. 회신해주세요.", yes: "회신하러 가기", no: "회신 없이 제출" },
  end: { tone: "#4B4FA6", title: "누락된 항목이 있나 다시 한번 확인하세요.", yes: "보고함", no: "다시 확인하기" },
  lack: { tone: "#C0392B", title: "작성이 부족합니다. 확인해 주세요.", yes: "마저 작성하기", no: "무시하기" },
  type: { tone: "#E08A1E", title: "외래,입원이 선택안된 환자가 있습니다. 이대로 진행하겠습니까 ?", yes: "확인", no: "취소" },
};
/** 보고를 내기 전에 한 번 더 묻는다: 마감 보고는 늘(end), 덜 적은 곳이 있으면 그 목록(lack), 시작 전 보고는 외래·입원을 안 고른 환자가 있을 때(type). 내는 단추가 골라져 있어 Enter 만 치면 제출된다. */
function ConfirmSend({ kind, names, notes, lack, onGo, onSend, onClose }: { onGo: (m: Missing) => void; kind: keyof typeof ASK; names: string[]; /** 회신하지 않은 지시사항 */ notes: string[]; lack: Missing[]; onSend: () => void; onClose: () => void }) {
  const a = ASK[kind], isLack = kind === "lack", go = isLack || kind === "reply";
  const ref = useRef<HTMLDialogElement>(null), send = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.showModal(); send.current?.focus(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="confirm-send" onKeyDown={e => { if (e.key === "Enter" && e.repeat) e.preventDefault(); /* 제출 단추를 누른 Enter 가 이어져 바로 넘어가지 않게 */ }}
      className="m-auto w-[min(27rem,calc(100vw-2rem))] rounded-xl p-0 text-[#10263A] shadow-2xl backdrop:bg-[#10263A]/45">
      <div className="border-t-4 p-6" style={{ borderColor: a.tone }}>
        {isLack && <div className="mb-3 rounded-lg bg-[#FDF1EF] p-3">
          <p className="text-[14px] font-semibold text-[#A42A22]">미작성 항목 {lack.length}개 <span className="font-normal text-[#7A4A44]">누르면 그 칸으로 가요</span></p>
          <ul className="mt-1.5 grid max-h-56 gap-1 overflow-y-auto text-[15px] leading-snug">{lack.map((m, i) => <li key={i}><button type="button" onClick={() => onGo(m)} className="flex w-full gap-1.5 rounded px-1 py-0.5 text-left underline-offset-4 [word-break:keep-all] hover:bg-white hover:underline"><span aria-hidden className="text-[#C0392B]">•</span>{m.text}</button></li>)}</ul>
        </div>}
        <h2 id="confirm-send" className="text-[18px] font-bold leading-relaxed [word-break:keep-all]">{a.title}</h2>
        {names.length > 0 && <p className="mt-2 max-h-32 overflow-y-auto text-[15px] leading-relaxed text-[#4C6373]">{names.join(", ")}</p>}
        {notes.length > 0 && <><ul className="mt-2 grid max-h-44 gap-1.5 overflow-y-auto">{notes.map((t, i) => <li key={i} className="whitespace-pre-wrap rounded-md bg-[#FFF3F1] px-3 py-2 text-[15px] font-semibold leading-snug text-[#C5221F] [word-break:keep-all]">{t}</li>)}</ul><p className="mt-2 text-[14px] leading-relaxed text-[#5B7180] [word-break:keep-all]">회신을 적은 뒤 「회신 보내기」를 눌러야 팀장에게 가요.</p></>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={go ? onSend : onClose} className="rounded-md border border-[#C9D6DE] px-4 py-2.5 text-[15px] hover:border-[#10263A]">{a.no}</button>
          <button ref={send} type="button" onClick={go ? onClose : onSend} style={{ background: kind === "type" ? "#A85F00" : a.tone }} className="rounded-md px-7 py-2.5 text-[16px] font-semibold text-white outline-offset-2 hover:brightness-90 focus:outline-3 focus:outline-[#B9BBE8]">{a.yes}</button>
        </div>
      </div>
    </dialog>
  );
}

/** 작고 동글동글한 해. 시작 전 보고 탭 옆. */
function SunIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-[22px] w-[22px]">
      <g stroke="#F5A623" strokeWidth="1.8" strokeLinecap="round">
        {[0, 45, 90, 135, 180, 225, 270, 315].map(a => <line key={a} x1="12" y1="2.6" x2="12" y2="4.6" transform={`rotate(${a} 12 12)`} />)}
      </g>
      <circle cx="12" cy="12" r="5.4" fill="#FFCF4A" stroke="#F5A623" strokeWidth="1" />
      <circle cx="10.1" cy="11.4" r="0.75" fill="#7A4B00" /><circle cx="13.9" cy="11.4" r="0.75" fill="#7A4B00" />
      <path d="M10.5 13.6q1.5 1.2 3 0" stroke="#7A4B00" strokeWidth="0.9" fill="none" strokeLinecap="round" />
      <circle cx="9" cy="13.2" r="0.7" fill="#FF9AA2" opacity="0.8" /><circle cx="15" cy="13.2" r="0.7" fill="#FF9AA2" opacity="0.8" />
    </svg>
  );
}

/** 졸린 초승달. 마감 보고 탭 옆. */
function MoonIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-[22px] w-[22px]">
      <path d="M15.5 3.5a8.5 8.5 0 1 0 5 14.6A7 7 0 0 1 15.5 3.5z" fill="#FFE08A" stroke="#E0B640" strokeWidth="1" />
      <path d="M8.2 12.2q.8.7 1.6 0M11.6 13.6q.8.7 1.6 0" stroke="#7A5B00" strokeWidth="0.9" fill="none" strokeLinecap="round" />
      <circle cx="9.6" cy="15.6" r="0.7" fill="#FF9AA2" opacity="0.8" />
      <path d="M19.5 4.5l.4 1 1 .4-1 .4-.4 1-.4-1-1-.4 1-.4z" fill="#9DB7FF" />
    </svg>
  );
}
