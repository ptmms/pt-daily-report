import { useEffect, useMemo, useRef, useState } from "react";
import EndReportForm from "../components/EndReportForm";
import InstructionBox from "../components/InstructionBox";
import ScheduleEditor from "../components/ScheduleEditor";
import { type EndReport, nameKey, HALF_LABEL, type Half, type HalfLeave, type Leave, type Prefs, type StartReport, DUE, addDays, carryStart, cleanPrefs, dateKo, emptyEnd, emptyStart, type EquipUse, equipOf, equipUses, sameTime, schedulePatients, halfOf, kindByHour, missedOf, normalizeEnd, syncMissed, normalizeStart, offHalves, onLeave, openRowsOf, timeKo } from "../domain";
import { ApiError, api } from "../lib/api";
import { type Missing, goMissing, missingItems } from "../lib/missing";
import { useSession } from "../lib/session";

type Row = { kind: "start" | "end"; data: StartReport | EndReport; submitted_at: string; updated_at: string; edited_by: string };
type Kind = "start" | "end";
/** 두 보고의 제목 색. 시작 전은 아침빛 주황, 마감은 저녁빛 남보라. */
const TAB: Record<Kind, { on: string; off: string; title: string }> = {
  start: { on: "border-[#E08A1E] bg-[#FFE9C7]", off: "border-transparent bg-[#FFF8EC] hover:bg-[#FFF1DA]", title: "text-[#8A4B00]" },
  end: { on: "border-[#4B4FA6] bg-[#DEDFF6]", off: "border-transparent bg-[#F4F4FC] hover:bg-[#EAEBF9]", title: "text-[#363A8C]" },
};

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
const writeDraft = (key: string, v: unknown) => { try { v === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)); } catch { /* 저장소가 막힌 브라우저 */ } };

export default function Report() {
  const { me, today, config, admin } = useSession();
  const equipment = useMemo(() => equipOf(config, me?.id ?? 0), [config, me?.id]);
  const [date, setDate] = useState(today);
  // 새벽 1시~아침 9시에는 시작 전 보고, 그 밖에는 마감 보고를 먼저 연다. 탭은 언제든 눌러서 바꿀 수 있다.
  const [tab, setTab] = useState<Kind>(() => kindByHour());
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [leave, setLeave] = useState(false);
  const [half, setHalf] = useState<Half | undefined>();
  // 다른 곳(전체스케줄, 휴가)에서 내 시작 전 보고가 바뀌었는데 고치던 내용이 있어 덮지 않고 기다리는 것
  const [fresh, setFresh] = useState<Row | null>(null);
  const [saved, setSaved] = useState<Partial<Record<Kind, Row>>>({});
  const [start, setStart] = useState<StartReport>(emptyStart());
  const [end, setEnd] = useState<EndReport>(emptyEnd());
  const [dirty, setDirty] = useState<Record<Kind, boolean>>({ start: false, end: false });
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<"" | "end" | "type" | "lack">("");
  const [loaded, setLoaded] = useState(false);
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
    setLoaded(false); setMsg({}); setNote(""); setFresh(null); setLeave(false); setHalf(undefined);
    (async () => {
      const [r, o] = await Promise.all([api<{ reports: Row[] }>(`/api/reports?date=${date}`), readOff(me.id).catch(() => null)]);
      if (!live) return;
      o?.show();
      off.current = o?.off ?? { am: false, pm: false };
      // 휴가 메뉴에서 넣은 휴가와 반차는 아직 안 낸 보고에도 켜 둔다. 이미 낸 보고는 서버가 바꿔 둔다.
      const withOff = (s: StartReport, was?: Off) => fitOff(s, off.current, was);
      const map: Partial<Record<Kind, Row>> = {};
      for (const x of r.reports) map[x.kind] = x;
      setSaved(map);
      const dsRaw = readDraft<StartDraft>(draftKey(me.id, date, "start"));
      // 창을 닫을 때 저절로 저장된 것과 같은 내용이면 고치던 것으로 보지 않는다.
      const dsAll = dsRaw ? normalizeStart(dsRaw) : null, ds = dsAll && map.start && JSON.stringify(dsAll) === JSON.stringify(normalizeStart(map.start.data)) ? null : dsAll;
      const deRaw = readDraft<EndReport>(draftKey(me.id, date, "end"));
      const de = deRaw ? normalizeEnd(deRaw) : null;
      const e = de ?? (map.end ? normalizeEnd(map.end.data as EndReport) : emptyEnd());
      const begun = ds ? withOff(ds, dsRaw?.off) : map.start ? normalizeStart(map.start.data) : null;
      // 아직 안 낸 마감 보고에는 시작 전 보고의 미실시 체크를 채워 둔다.
      setEnd(begun && !map.end && date <= today ? { ...e, missed: syncMissed(e.missed, missedOf(begun, config.lunch)) } : e);
      if (begun) setStart(begun);
      else {
        const last = await api<{ report: Row | null }>(`/api/reports/last-start?date=${date}`).catch(() => ({ report: null }));
        if (!live) return;
        if (last.report && date >= today) {
          setStart(withOff(carryStart(last.report.data)));
          setNote(`내가 마지막에 보낸 ${dateKo((last.report as Row & { work_date: string }).work_date)} 스케줄을 채워 뒀어요. ${date === today ? "오늘" : "이날"} 일정에 맞게 고쳐 주세요.`);
        } else setStart(withOff(emptyStart()));
      }
      setDirty({ start: !!ds, end: !!de });
      setLoaded(true);
    })().catch(e => live && setMsg({ error: (e as Error).message }));
    return () => { live = false; };
  }, [date, me, today]);

  // 전체스케줄이나 휴가에서 바뀐 내용을 20초 안에 가져온다. 고치던 내용이 있으면 덮지 않고 알린다.
  const now = useRef({ saved: saved.start, start, dirty: dirty.start });
  now.current = { saved: saved.start, start, dirty: dirty.start };
  useEffect(() => {
    if (!me || !loaded) return;
    let live = true;
    const check = async () => {
      if (document.hidden) return;
      const [r, o] = await Promise.all([api<{ reports: Row[] }>(`/api/reports?date=${date}`).catch(() => null), readOff(me.id).catch(() => null)]);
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
      const s = r?.reports.find(x => x.kind === "start");
      if (!s || s.updated_at <= (old?.updated_at ?? "")) return;
      if (!dirty) { take(s); return; }
      // 반휴 표시만 바뀐 것이면 고치던 내용과 부딪치지 않는다.
      const plain = (d: unknown) => JSON.stringify({ ...normalizeStart(d), halfAm: false, halfPm: false });
      if (old && plain(old.data) === plain(s.data)) setSaved(x => ({ ...x, start: s })); else setFresh(s);
    };
    const t = setInterval(check, 20_000);
    document.addEventListener("visibilitychange", check); window.addEventListener("focus", check);
    return () => { live = false; clearInterval(t); document.removeEventListener("visibilitychange", check); window.removeEventListener("focus", check); };
  }, [me, date, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  function take(s: Row) {
    setSaved(x => ({ ...x, start: s })); setStart(normalizeStart(s.data)); setDirty(d => ({ ...d, start: false })); setFresh(null);
    writeDraft(draftKey(me!.id, date, "start"), null);
    if (!saved.end) fillMissed(normalizeStart(s.data));
    setNote(s.edited_by ? `${s.edited_by}님이 고친 스케줄을 불러왔어요.` : "다른 화면에서 바뀐 스케줄을 불러왔어요.");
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

  // 장비를 고르거나 지운 것은 제출을 누르지 않아도 전체스케줄의 장비사용에 바로 나온다.
  // 이미 낸 보고는 그대로 다시 저장하고, 아직 안 낸 보고는 장비 목록만 따로 적어 둔다(낸 것으로 치지 않는다).
  const gearNow = useMemo(() => equipUses(start, config.lunch), [start, config.lunch]);
  const gearSig = useMemo(() => JSON.stringify(gearNow.map(u => [u.from, u.to, u.name, u.equip, u.type])), [gearNow]);
  const savedSig = useMemo(() => saved.start && JSON.stringify(equipUses(normalizeStart(saved.start.data), config.lunch).map(u => [u.from, u.to, u.name, u.equip, u.type])), [saved.start, config.lunch]);
  const sentSig = useRef(""), pending = useRef<(() => void) | null>(null), day = useRef(date);
  day.current = date;
  // 화면을 떠나거나 날짜를 바꿀 때 기다리던 것이 있으면 바로 보낸다(아래 효과보다 먼저 두어야 먼저 불린다).
  useEffect(() => {
    const flush = () => { pending.current?.(); };
    sentSig.current = "";
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, [date]);
  useEffect(() => {
    if (!me || !loaded || !editable || !dirty.start || busy || fresh) return;
    const base = saved.start?.updated_at;
    if (base ? gearSig === savedSig : gearSig === sentSig.current) return;
    const send = async () => {
      window.clearTimeout(timer); pending.current = null;
      try {
        if (base === undefined) { sentSig.current = gearSig; await api(`/api/equip/${date}`, { method: "PUT", keepalive: true, json: { uses: gearNow } }); }
        else {
          const r = await api<{ report: Row }>(`/api/reports/${date}/start`, { method: "PUT", keepalive: true, json: { data: start, base } });
          if (day.current === date) {
            setSaved(s => ({ ...s, start: r.report }));
            // 보내는 사이 더 고친 것이 없으면 다 저장된 것이다.
            if (now.current.start === start) { setDirty(d => ({ ...d, start: false })); writeDraft(draftKey(me.id, date, "start"), null); setMsg({ ok: "장비사용이 바뀌어 시작 전 보고를 바로 저장했어요" }); }
          }
        }
        window.dispatchEvent(new Event("pt:equip"));
      } catch (e) {
        if (base === undefined) sentSig.current = "";
        if (day.current !== date) return;
        if (e instanceof ApiError && e.status === 409) {
          const s = (await api<{ reports: Row[] }>(`/api/reports?date=${date}`).catch(() => null))?.reports.find(x => x.kind === "start");
          if (s && day.current === date) setFresh(s);
        } else setMsg({ error: `장비사용에 바로 넣지 못했어요. ${(e as Error).message}` });
      }
    };
    const timer = window.setTimeout(send, 600);
    pending.current = send;
    return () => { window.clearTimeout(timer); pending.current = null; };
  }, [gearSig, savedSig, start, loaded, editable, dirty.start, busy, fresh, date]); // eslint-disable-line react-hooks/exhaustive-deps
  /** 그 시간에 그 장비를 쓰는 환자들: 다른 치료사는 서버에서 방금 읽고, 내 것은 화면에서 본다. */
  async function gearUsers(equip: string, time: string, skip: { t: string; i: number }) {
    const from = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)), to = from + start.interval;
    const r = await api<{ uses: (EquipUse & { member: number; staff: string })[] }>(`/api/equip/${date}`).catch(() => ({ uses: [] }));
    const mine = equipUses(now.current.start, config.lunch).filter(u => u.time !== skip.t || u.i !== skip.i).map(u => ({ ...u, staff: me!.name }));
    return sameTime([...r.uses.filter(u => u.member !== me!.id), ...mine], equip, from, to);
  }

  if (!me) return null;

  function update<T>(k: Kind, set: (v: T) => void) { return (v: T) => { set(v); setDirty(d => ({ ...d, [k]: true })); writeDraft(draftKey(me!.id, date, k), k === "start" ? { ...v, off: off.current } : v); setMsg({}); }; }

  /** 시작 전 보고의 미실시 체크를 마감 보고의 미실시 환자에 옮긴다. 바뀐 것이 없으면 그대로 둔다. */
  function fillMissed(s: StartReport) {
    if (ahead || !editable) return;
    const missed = syncMissed(end.missed, missedOf(s, config.lunch));
    if (JSON.stringify(missed) !== JSON.stringify(end.missed)) update<EndReport>("end", setEnd)({ ...end, missed });
  }
  const changeStart = (v: StartReport) => {
    update<StartReport>("start", setStart)(v);
    const was = JSON.stringify(missedOf(start, config.lunch)), next = JSON.stringify(missedOf(v, config.lunch));
    if (was === next) return;
    fillMissed(v);
    if (saved.end && !ahead) setMsg({ ok: "마감 보고의 미실시 환자도 바뀌었어요. 이미 낸 마감 보고는 다시 제출해 주세요" });
  };

  async function loadPrevious() {
    const r = await api<{ report: (Row & { work_date: string }) | null }>(`/api/reports/last-start?date=${date}`).catch(() => ({ report: null }));
    const prev = r.report;
    if (!prev) { setMsg({ error: "불러올 이전 스케줄이 없어요" }); return; }
    changeStart({ ...carryStart(prev.data), halfAm: start.halfAm, halfPm: start.halfPm });
    setNote(`${dateKo(prev.work_date)}에 내가 보낸 스케줄을 불러왔어요.`);
  }

  async function submit() {
    setBusy(true); setMsg({});
    try {
      let data: StartReport | EndReport = end;
      if (tab === "start") {
        // 화면을 켜 둔 사이 휴가나 반차가 바뀌었을 수 있어, 보내기 직전에 한 번 더 맞춘다. 서버도 휴가대로 맞춘다.
        const o = await readOff(me!.id).catch(() => null);
        data = o ? fitOff(start, o.off, off.current) : start;
        if (o) { o.show(); off.current = o.off; }
      }
      const r = await api<{ report: Row }>(`/api/reports/${date}/${tab}`, { method: "PUT", json: { data } });
      setSaved(s => ({ ...s, [tab]: r.report }));
      setDirty(d => ({ ...d, [tab]: false }));
      if (tab === "start") { setFresh(null); setStart(normalizeStart(r.report.data)); }
      writeDraft(draftKey(me!.id, date, tab), null);
      if (tab === "end" && dirty.start && saved.start && !fresh) {
        // 시작 전 보고에서 미실시 체크만 바꿨으면 같이 저장한다. 다른 것도 고쳤으면 그대로 두고 직접 내게 한다.
        const plain = (d: unknown) => JSON.stringify(carryStart(d));
        if (plain(start) === plain(saved.start.data)) {
          const s = await api<{ report: Row }>(`/api/reports/${date}/start`, { method: "PUT", json: { data: start } }).catch(() => null);
          if (s) { setSaved(x => ({ ...x, start: s.report })); setDirty(d => ({ ...d, start: false })); writeDraft(draftKey(me!.id, date, "start"), null); }
        }
      }
      setMsg({ ok: saved[tab] ? "수정한 내용을 다시 보냈어요" : "보고를 제출했어요" });
    } catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(false); }
  }

  const cur = saved[tab];
  const lack = asking === "lack" || tab === "end" ? missingItems(end, config) : [];
  /** 덜 적은 곳으로 간다. 고르지 않으면 첫 번째로. */
  const goLack = (m: Missing | undefined = lack[0]) => { setAsking(""); if (m) requestAnimationFrame(() => goMissing(m)); };
  const press = () => {
    if (tab === "end") setAsking(lack.length ? "lack" : "end");
    else if (schedulePatients(start, config.lunch).some(p => !p.type)) setAsking("type");
    else submit();
  };
  return (
    <main className="mx-auto max-w-[1200px] px-4 pb-24 pt-4 sm:px-6">
      <div className="flex flex-wrap items-start gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.02em]">{dateKo(date)}</h1>
          <p className="mt-1 text-[15px] text-[#5B7180]">{me.part} {me.name}</p>
        </div>
        <div className="order-last w-full min-w-0 md:order-none md:w-auto md:flex-1">
          <div className="md:ml-auto md:w-[70%]"><InstructionBox date={date} canReply={editable} /></div>
        </div>
        <label className="ml-auto flex items-center gap-2 text-sm font-medium text-[#3B5566] md:ml-0">
          날짜
          <input type="date" value={date} max={addDays(today, 366)} onChange={e => { const d = e.target.value; if (!d) return; setDate(d); if (d > today) setTab("start"); }} className="h-10 rounded-md border border-[#C9D6DE] bg-white px-3 text-[15px]" />
        </label>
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

      <fieldset disabled={!editable || !loaded || (ahead && tab === "end")} className="mt-3 rounded-lg bg-white px-3 py-1 shadow-[0_0_0_1px_#DCE5EA] sm:px-5">
        {tab === "start"
          ? <div className="py-3"><ScheduleEditor key={date} askSame value={start} onChange={changeStart} withMissed equipment={equipment} gearUsers={gearUsers} config={config} onLoadPrevious={editable ? loadPrevious : undefined} halfLocked={leave || !!half} /></div>
          : <EndReportForm value={end} onChange={update("end", setEnd)} config={config} date={date} part={me.part} open={openRowsOf(config, me)} prefs={prefs} onPrefs={savePrefs} onMissedName={fillReasons} missedFrom={missedFrom} />}
      </fieldset>

      {editable && !(ahead && tab === "end") && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#C9D6DE] bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-3 px-4 py-2.5 sm:px-6">
            <p aria-live="polite" className={`text-[15px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>
              {msg.error ?? msg.ok ?? (cur ? `${cur.submitted_at ? `${timeKo(cur.submitted_at)}에 처음 제출` : "엑셀로 넣은 보고"}${cur.edited_by ? `, ${cur.edited_by}님이 고침` : ""}` : "아직 제출하지 않았어요")}
            </p>
            <button onClick={press} disabled={busy || !loaded} className="ml-auto rounded-md bg-[#0E6B78] px-6 py-2.5 text-[16px] font-semibold text-white hover:bg-[#0B5862] disabled:opacity-50">
              {busy ? "보내는 중…" : cur ? "수정해서 다시 제출" : tab === "start" ? "시작 전 보고 제출" : "마감 보고 제출"}
            </button>
          </div>
        </div>
      )}
      {asking && <ConfirmSend kind={asking} lack={lack} onGo={goLack} onClose={() => (asking === "lack" ? goLack() : setAsking(""))} onSend={() => { setAsking(""); submit(); }}
        names={asking === "type" ? schedulePatients(start, config.lunch).filter(p => !p.type).map(p => `${p.time} ${p.name}`) : []} />}
    </main>
  );
}

const ASK = {
  end: { tone: "#4B4FA6", title: "누락된 항목이 있나 다시 한번 확인하세요.", yes: "보고함", no: "다시 확인하기" },
  lack: { tone: "#C0392B", title: "작성이 부족합니다. 확인해 주세요.", yes: "마저 작성하기", no: "무시하기" },
  type: { tone: "#E08A1E", title: "외래,입원이 선택안된 환자가 있습니다. 이대로 진행하겠습니까 ?", yes: "확인", no: "취소" },
};
/** 보고를 내기 전에 한 번 더 묻는다: 마감 보고는 늘(end), 덜 적은 곳이 있으면 그 목록(lack), 시작 전 보고는 외래·입원을 안 고른 환자가 있을 때(type). 내는 단추가 골라져 있어 Enter 만 치면 제출된다. */
function ConfirmSend({ kind, names, lack, onGo, onSend, onClose }: { onGo: (m: Missing) => void; kind: keyof typeof ASK; names: string[]; lack: Missing[]; onSend: () => void; onClose: () => void }) {
  const a = ASK[kind], isLack = kind === "lack";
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
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={isLack ? onSend : onClose} className="rounded-md border border-[#C9D6DE] px-4 py-2.5 text-[15px] hover:border-[#10263A]">{a.no}</button>
          <button ref={send} type="button" onClick={isLack ? onClose : onSend} style={{ background: kind === "type" ? "#A85F00" : a.tone }} className="rounded-md px-7 py-2.5 text-[16px] font-semibold text-white outline-offset-2 hover:brightness-90 focus:outline-3 focus:outline-[#B9BBE8]">{a.yes}</button>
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
