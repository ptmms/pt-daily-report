import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import Calendar from "../components/Calendar";
import LeaveUsage from "../components/LeaveUsage";
import CompPanel, { CompSumText } from "../components/CompPanel";
import { type DutyData, DutyCount, DutyMaker } from "../components/SaturdayPanel";
import ExcelBar from "../components/ExcelBar";
import { inputCls } from "../components/fields";
import { type DateRange, HALF_COLOR, type Half, type Member, WEEKDAYS, addDays, datesBetween, inRanges, isSaturday, periodRange, personColors, rangeDates, shiftRange } from "../domain";
import { COMP_LABEL, COMP_MAX, type CompData, type CompKind, hoursText } from "../comp";
import { holidayOf } from "../holidays";
import { type BirthDate, type Birthday, LUNAR_YEARS, birthText, birthdayIn, monthDays, solarToLunar } from "../lunar";
import { api } from "../lib/api";
import { useDraft } from "../lib/draft";
import { type Kind, KIND_LABEL, type LeaveData, NOTE_COLOR, type Row, type Type, birthRowsOf, compRows, dutyRows, inCell, leaveRows, loadLeaves, noteOf } from "../lib/leaveRows";
import { useSession } from "../lib/session";

/** 고치는 중인 일정. day 가 있으면 이어진 휴가에서 그날만 고른 것이다. */
type From = { type: Type; id: number; day?: string };
const KIND_ON: Record<Kind, string> = { leave: "bg-[#10263A] text-white", am: "bg-[#B45309] text-white", pm: "bg-[#4648A8] text-white", comp: "bg-[#2F6B3A] text-white", event: "bg-[#5B3FA0] text-white", memo: "bg-[#8A6A00] text-white", duty: "bg-[#1D4E89] text-white", birthday: "bg-[#B4236B] text-white" };
/** 이름 대신 글을 보이는 일정(행사, 메모, 생일)의 색 */
const NOTE: Record<"event" | "memo" | "birthday", { cls: string; color: string }> = {
  event: { cls: "border-[#E0D9F1] bg-[#F9F7FD] text-[#6E5E99]", color: NOTE_COLOR.event },
  memo: { cls: "border-[#F0E5BC] bg-[#FFFDF3] text-[#7F6B2C]", color: NOTE_COLOR.memo },
  birthday: { cls: "border-[#F4D7E4] bg-[#FEF8FB] text-[#A04C73]", color: NOTE_COLOR.birthday },
};
/** 달력과 목록의 이름 색. 사람마다 다른 색은 남기되 회색을 섞어 눈이 편하게 한다. */
const soft = (color: string) => `color-mix(in srgb, ${color} 62%, #56646F)`;
/** 달력 칸 안의 작은 표시(오전·오후, 대체휴가 시간, 나만)를 옅게 */
const tag = (color: string) => ({ color: `color-mix(in srgb, ${color} 80%, #56646F)`, background: `color-mix(in srgb, ${color} 11%, white)` });
const MEMO = "휴가자는 휴가를 기입해야만, 보고 누락에 대한 패널티를 받지 않습니다.";
/** 고치는 중에 서로 바꿀 수 있는 종류끼리 묶는다. 휴가와 반차만 서로 바뀐다. */
const groupOf = (k: Kind) => (k === "am" || k === "pm" ? "leave" : k);
const btn = "rounded-md border border-[#C9D6DE] bg-white px-3 py-1 text-[14px] hover:border-[#0E6B78]";
const short = (d: string) => `${Number(d.slice(0, 4))}.${Number(d.slice(5, 7))}.${Number(d.slice(8))} (${WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;

/** 휴가 일정. 모두가 전체를 보고 자기 것을 넣고 고치고 지운다. 관리자는 모두의 것을 다룬다. */
export default function LeavePage() {
  const { me, admin, leader, today, config } = useSession();
  const blank = { from: null as From | null, kind: "leave" as Kind, memberId: me?.id ?? 0, ranges: [] as DateRange[], text: "", shared: false, bday: { cal: "solar", month: Number(today.slice(5, 7)), day: Number(today.slice(8)), yearly: true, year: Number(today.slice(0, 4)), hidden: false } as BirthDate, comp: { kind: "earn" as CompKind, h: "", m: "" } };
  const [form, setForm] = useDraft("leave", blank);
  const [duty, setDuty] = useState<DutyData | null>(null);
  const [comp, setComp] = useState<CompData | null>(null);
  const [making, setMaking] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [births, setBirths] = useState<Birthday[]>([]);
  const [memoEditor, setMemoEditor] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [past, setPast] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);
  /** 「선택한 항목만 보기」: 달력과 목록에 위에서 고른 종류만 */
  const [onlyKind, setOnlyKind] = useState(false);
  /** 「선택한 항목만 보기」에서 고른 사람. 0 은 전체 */
  const [whoOnly, setWhoOnly] = useState(0);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [span, setSpan] = useState({ from: addDays(today, -365), to: addDays(today, 730) });
  const [busy, setBusy] = useState(false);
  /** 엑셀에 담을 기간 */
  const [xlSpan, setXlSpan] = useState<"month" | "year">("month");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});

  const load = useCallback(async () => {
    const r = await api<LeaveData>(`/api/leaves?from=${span.from}&to=${span.to}`);
    setMemoEditor(r.memoEditor); setBirths(r.birthdays); setRows(leaveRows(r));
  }, [span]);
  // 토요근무. 횟수는 보고 있는 해의 것이다.
  const year = month.slice(0, 4);
  const loadDuty = useCallback(async () => { setDuty(await api<DutyData>(`/api/saturday?from=${span.from}&to=${span.to}&year=${year}`)); }, [span, year]);
  useEffect(() => { loadDuty().catch(e => setMsg({ error: (e as Error).message })); }, [loadDuty]);
  const loadComp = useCallback(async () => { setComp(await api<CompData>(`/api/comp?from=${span.from}&to=${span.to}`)); }, [span]);
  useEffect(() => { loadComp().catch(e => setMsg({ error: (e as Error).message })); }, [loadComp]);
  // 달력을 멀리까지 넘기면 그만큼 더 읽는다.
  const onRange = useCallback((from: string, to: string) => setSpan(s => (from >= s.from && to <= s.to ? s : { from: from < s.from ? addDays(from, -180) : s.from, to: to > s.to ? addDays(to, 180) : s.to })), []);
  useEffect(() => { load().catch(e => setMsg({ error: (e as Error).message })); }, [load]);
  // 팀원이 휴가를 새로 넣으면 입력하던 내용은 두고 목록만 다시 읽는다.
  useEffect(() => {
    const again = () => { loadComp().catch(() => { /* 다음 소식 때 다시 */ }); loadDuty().catch(() => { /* 다음 소식 때 다시 */ }); load().catch(() => { /* 다음 소식 때 다시 */ }); };
    window.addEventListener("pt:news", again);
    return () => window.removeEventListener("pt:news", again);
  }, [load, loadDuty, loadComp]);
  // 이름 색은 명단 순서로 정하므로 누구나 명단을 읽는다.
  useEffect(() => { api<{ members: Member[] }>("/api/members").then(r => setMembers(r.members)).catch(() => {}); }, []);
  const colors = useMemo(() => personColors(members, config.personColors), [members, config.personColors]);
  const leads = useMemo(() => new Set(members.filter(m => m.role === "leader").map(m => m.id)), [members]);
  const colorOf = (l: Row) => (noteOf(l) ? NOTE[noteOf(l)!].color : colors.get(l.member_id) ?? "#475569");

  // 토요근무는 설정의 명단 순서(선임부터)로 늘어놓는다.
  const order = useMemo(() => new Map(members.map((m, i) => [m.id, i])), [members]);
  const birthRows = useMemo(() => birthRowsOf(births, span.from, span.to), [births, span]);
  const everyRow = useMemo(() => [...(rows ?? []), ...birthRows, ...dutyRows(duty), ...compRows(comp)], [rows, birthRows, duty, comp]);
  /** 「선택한 항목만 보기」로 고른 종류와 사람의 것인가. 행사·메모·생일은 사람으로 나누지 않는다. */
  const seen = useCallback((l: Row) => !onlyKind || (l.kind === form.kind && (!whoOnly || !!noteOf(l) || l.member_id === whoOnly)), [onlyKind, form.kind, whoOnly]);
  // 날짜마다 보일 일정. 달력 칸마다 전체를 훑지 않게 한 번만 나눠 둔다.
  const byDay = useMemo(() => {
    const out = new Map<string, Row[]>();
    for (const l of everyRow) if (seen(l) && (!onlyMine || (!noteOf(l) && l.type !== "duty" && l.member_id === me?.id))) for (const d of datesBetween(l.start_date, l.end_date)) { const x = out.get(d); if (x) x.push(l); else out.set(d, [l]); }
    const by = inCell(leads, order);
    for (const x of out.values()) x.sort(by);
    return out;
  }, [everyRow, onlyMine, seen, me?.id, leads, order]);

  // 토요일 환자 부족 알림에서 「예」를 누르고 왔으면(?duty=날짜) 그 토요일을 골라 토요근무를 바로 고칠 수 있게 한다.
  const [query, setQuery] = useSearchParams(), dutyDay = query.get("duty") ?? "";
  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dutyDay) || !isSaturday(dutyDay)) return;
    setOnlyMine(false); setMonth(dutyDay.slice(0, 7));
    setForm(f => ({ ...f, from: null, kind: "duty", text: "", ranges: [{ start: dutyDay, end: dutyDay }] }));
    setMsg({ ok: `${short(dutyDay)} 근무자를 조정해 주세요. 달력의 「근무」 이름을 누르면 바꾸거나 지울 수 있고, 이름을 골라 「토요근무 넣기」로 더해요` });
    setQuery({}, { replace: true });
  }, [dutyDay]); // eslint-disable-line react-hooks/exhaustive-deps

  // 「전체」를 고른 채 나갔다가 돌아오면 다시 내 이름부터.
  useEffect(() => { setForm(f => (f.memberId ? f : { ...f, memberId: me?.id ?? 0 })); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!me) return null;

  const reset = () => setForm({ ...blank, memberId: onlyKind ? whoOnly : form.memberId, kind: form.kind });
  /** 켜면 고른 종류의 모두를 보이고, 이름을 고르면 그 사람만 보인다. */
  const toggleKind = () => {
    const kind = onlyKind && !form.from && viewOnly && isDuty ? "leave" : form.kind;
    setWhoOnly(0); setOnlyKind(!onlyKind);
    setForm({ ...form, kind, memberId: form.from ? form.memberId : onlyKind ? form.memberId || me.id : 0 });
  };
  const pickWho = (id: number) => { setForm({ ...form, memberId: id }); if (onlyKind && !form.from) setWhoOnly(id); };
  const nameSelect = (canAll: boolean) => (
    <select value={canAll || onlyKind ? form.memberId : me.id} onChange={e => pickWho(Number(e.target.value))} title={onlyKind ? "고른 사람의 것만 보여요" : undefined} className={`${inputCls} w-40`}>
      <option value={0}>전체</option>
      {!members.some(m => m.id === me.id) && <option value={me.id}>{me.name}</option>}
      {members.map(m => <option key={m.id} value={m.id}>{m.name}{m.part === "관리" ? "" : ` (${m.part})`}</option>)}
    </select>
  );
  const picked = (l: Row, day?: string) => form.from?.type === l.type && form.from.id === l.id && (!day || form.from.day === day);
  /** day 를 주면 여러 날 휴가에서 그날만 고른다. */
  const edit = (l: Row, day?: string) => {
    setForm({ from: { type: l.type, id: l.id, day }, kind: l.kind, memberId: noteOf(l) ? form.memberId : l.member_id, ranges: [day ? { start: day, end: day } : { start: l.start_date, end: l.end_date }], text: l.text, shared: !!l.shared, bday: l.bday ? { cal: l.bday.cal, month: l.bday.month, day: l.bday.day, yearly: !!l.bday.yearly, year: l.bday.year, hidden: !!l.bday.hidden } : blank.bday, comp: l.comp ? { kind: l.comp.kind, h: String(Math.floor(l.comp.minutes / 60)), m: String(l.comp.minutes % 60) } : blank.comp });
    setMsg(day ? { ok: `${short(day)} 하루만 골랐어요. 고치거나 지우면 이날만 바뀌어요.` } : {});
  };
  /** 달력에서 고른 일정을 놓는다. 이름도 처음으로 돌려, 다음에 넣을 때 앞사람 것으로 들어가지 않게 한다. */
  const release = (ranges: DateRange[] = []) => ({ ...blank, kind: form.kind, memberId: onlyKind ? whoOnly : me.id, ranges });
  // 이름을 누르면 고르고, 한 번 더 누르면 풀린다. 여러 날 휴가는 전체 → 누른 날만 → 풀기 순서다.
  const press = (l: Row, d: string) => {
    if (!picked(l)) edit(l);
    else if (l.type === "leave" && l.start_date !== l.end_date && !picked(l, d)) edit(l, d);
    else { setForm(release()); setMsg({}); }
  };
  /** 달력의 날짜를 고른다. 일정을 고르던 중이면 그 일정은 놓는다. 하루만 고른 채 그날을 다시 누르면 풀린다. */
  const pickDays = (next: DateRange[]) => {
    const [a] = next, [b] = form.ranges, again = next.length === 1 && form.ranges.length === 1 && a.start === a.end && a.start === b.start && a.end === b.end;
    const ranges = again ? [] : next, last = ranges[ranges.length - 1]?.start, f = form.from ? release() : form;
    setMsg({});
    if (isBirth) { if (form.from) setForm(f); if (last) birthOn(last); return; }
    setForm({ ...f, ranges: isComp ? (last ? [{ start: last, end: last }] : []) : ranges });
  };
  const isEvent = form.kind === "event", isMemo = form.kind === "memo", isDuty = form.kind === "duty", isBirth = form.kind === "birthday", isComp = form.kind === "comp", isNote = isEvent || isMemo;
  /** 고치고 지울 수 있는가. 메모는 쓴 사람과 설정에서 권한을 받은 사람만(관리자라도 따로 받는다). */
  const canEdit = (l: Row) => l.type === "duty" ? !!duty?.canEdit : l.type === "comp" ? !!comp?.canEdit : l.member_id === me.id || (l.type === "memo" ? memoEditor : admin);
  const mineMemo = !form.from || everyRow.find(l => picked(l))?.member_id === me.id;
  // 이어진 날이면 시작일·종료일 칸으로, 떨어진 날이면 묶음 목록으로 보인다.
  const one = form.ranges.length < 2 ? form.ranges[0] ?? { start: "", end: "" } : null;
  const setOne = (r: DateRange) => setForm({ ...form, ranges: r.start || r.end ? [r] : [] });
  // 생일: 양력이나 음력의 월일을 적고, 달력에서 날짜를 누르면 그 날의 양력·음력 월일이 들어간다.
  const bday = { ...blank.bday, ...form.bday }, mineBirth = !form.from || (births.find(b => b.id === form.from!.id)?.member_id ?? me?.id) === me?.id, bdate = birthdayIn(bday, bday.year);
  const setBirth = (p: Partial<BirthDate>, more: Partial<typeof blank> = {}) => {
    const b = { ...bday, ...p };
    b.day = Math.min(b.day, monthDays(b.cal, b.month));
    const d = birthdayIn(b, b.year);
    setForm(f => ({ ...f, ...more, bday: b, ranges: d ? [{ start: d, end: d }] : [] }));
  };
  const birthOn = (d: string, more: Partial<typeof blank> = {}) => {
    const l = bday.cal === "lunar" ? solarToLunar(d) : null;
    if (bday.cal === "lunar" && !l) return;
    setBirth(l ? { month: l.month, day: l.day, year: l.year } : { month: Number(d.slice(5, 7)), day: Number(d.slice(8)), year: Number(d.slice(0, 4)) }, more);
  };
  const saveBirth = () => run(() => api("/api/leaves/birthdays", { method: "POST", json: { ...bday, name: form.text, ...(form.from ? { id: form.from.id } : {}) } }), form.from ? "생일을 고쳤어요" : `${form.text.trim()}님 생일을 넣었어요${bday.yearly ? ". 해마다 보여요" : ""}`);
  // 대체휴가: 시간은 분으로 저장한다. 앞에 −를 붙이면 소요로 바뀐다.
  const cf = { ...blank.comp, ...form.comp }, minutes = (Number(cf.h) || 0) * 60 + (Number(cf.m) || 0), who = comp?.canEdit ? form.memberId : me.id;
  const setTime = (k: "h" | "m", raw: string) => setForm({ ...form, comp: { ...cf, ...(/^\s*[-−–]/.test(raw) ? { kind: "use" as const } : {}), [k]: raw.replace(/\D/g, "").slice(0, k === "h" ? 3 : 2) } });
  const putComp = (l: { memberId: number; day: string; kind: CompKind; minutes: number; reason: string; id?: number }) => () => api("/api/comp", { method: "POST", json: l });
  /** 고른 종류를 볼 수만 있고 넣을 수는 없는가 */
  const viewOnly = (isComp && !comp?.canEdit) || (isDuty && !duty?.canEdit);
  /** 넣을 사람을 정했는가. 「전체」로는 볼 수만 있고, 팀원은 자기 이름으로만 넣는다. */
  const personOk = isNote || isBirth || (admin || isDuty || isComp ? form.memberId > 0 : !onlyKind || form.memberId === me.id);
  const ready = viewOnly || !personOk ? false : isComp ? !!form.text.trim() && minutes > 0 && minutes <= COMP_MAX && form.ranges.length === 1 && !!form.ranges[0].start : isBirth ? !!form.text.trim() && !!bdate : form.ranges.length > 0 && form.ranges.every(r => r.start && r.end) && (!isNote || !!form.text.trim());
  /** keep: 입력하던 날짜를 그대로 둔다 */
  async function run(fn: () => Promise<unknown>, ok: string, keep = false) {
    setBusy(true); setMsg({});
    try { await fn(); setMsg({ ok }); if (!keep) reset(); await Promise.all([load(), loadDuty(), loadComp()]); }
    catch (e) { setMsg({ error: (e as Error).message }); }
    finally { setBusy(false); }
  }
  /** 토요근무를 넣는다. 고른 날 가운데 토요일에만 들어간다. */
  const putDuty = (memberId: number, days: string[], id?: number) => async () => {
    if (!days.length) throw new Error("토요근무는 토요일에만 넣을 수 있어요");
    for (const day of days) await api("/api/saturday", { method: "POST", json: { day, memberId, ...(id ? { id } : {}) } });
  };
  const save = () => viewOnly ? undefined : isComp ? run(putComp({ memberId: who, day: form.ranges[0].start, kind: cf.kind, minutes, reason: form.text, ...(form.from ? { id: form.from.id } : {}) }), form.from ? "대체휴가를 고쳤어요" : `${members.find(m => m.id === who)?.name ?? me.name}님 대체휴가 ${COMP_LABEL[cf.kind]} ${hoursText(minutes)}을 넣었어요`) : isBirth ? saveBirth() : isDuty ? run(putDuty(form.memberId, rangeDates(form.ranges).filter(isSaturday), form.from?.id), form.from ? "토요근무를 고쳤어요" : "토요근무를 넣었어요") : run(
    () => api("/api/leaves", { method: "POST", json: { kind: form.kind, ranges: form.ranges, ...(isNote ? { text: form.text, shared: form.shared } : { memberId: admin ? form.memberId : me.id }), ...(form.from ? { from: form.from } : {}) } }),
    `${KIND_LABEL[form.kind]}${form.kind === "leave" || isNote ? "" : "(일일 업무보고에도 반영)"}를 ${form.from ? "고쳤어요" : "넣었어요"}`,
  );
  const remove = (l: Row, day?: string) => {
    const when = day ? `${short(day)} 하루` : l.start_date === l.end_date ? short(l.start_date) : `${short(l.start_date)} ~ ${short(l.end_date)}`;
    if (l.type === "duty") { if (confirm(`${l.name}님의 토요근무(${when})를 지울까요?`)) run(() => api(`/api/saturday/${l.id}`, { method: "DELETE" }), "토요근무를 지웠어요"); return; }
    if (l.comp) { if (confirm(`${l.name}님의 대체휴가 ${COMP_LABEL[l.comp.kind]} ${hoursText(l.comp.minutes)}(${when}, ${l.text})을 지울까요?`)) run(() => api(`/api/comp/${l.id}`, { method: "DELETE" }), "대체휴가를 지웠어요"); return; }
    if (l.type === "birthday") { if (confirm(`${l.text}님의 생일(${birthText(l.bday!)})을 지울까요?${l.bday!.yearly ? " 다른 해에 보이던 것도 함께 지워져요." : ""}`)) run(() => api(`/api/leaves/birthdays/${l.id}`, { method: "DELETE" }), "생일을 지웠어요"); return; }
    if (confirm(noteOf(l) ? `${KIND_LABEL[l.kind]} 「${l.text}」(${when})를 지울까요?` : `${l.name}님의 ${KIND_LABEL[l.kind]}(${when})를 지울까요?`))
      run(() => api(`/api/leaves/${l.type}/${l.id}${day ? `?day=${day}` : ""}`, { method: "DELETE" }), day ? "그날 휴가만 지웠어요" : `${KIND_LABEL[l.kind]}를 지웠어요`);
  };

  // 하루만 고른 휴가를 그날 칸에서 끌면 그날만 옮겨진다.
  const moved = (l: Row, from: string, to: string) => shiftRange(picked(l, from) ? { start: from, end: from } : { start: l.start_date, end: l.end_date }, from, to);
  function move(key: number, from: string, to: string, copy: boolean) {
    const l = everyRow.find(x => x.key === key);
    if (!l || busy) return;
    if (l.type === "duty") { run(putDuty(l.member_id, isSaturday(to) ? [to] : [], copy ? undefined : l.id), `${l.name}님 토요근무를 ${short(to)}로 ${copy ? "복사했어요" : "옮겼어요"}`, !picked(l)); return; }
    if (l.comp) { run(putComp({ memberId: l.member_id, day: to, kind: l.comp.kind, minutes: l.comp.minutes, reason: l.text, ...(copy ? {} : { id: l.id }) }), `${l.name}님 대체휴가를 ${short(to)}로 ${copy ? "복사했어요" : "옮겼어요"}`, !picked(l)); return; }
    const r = moved(l, from, to), when = r.start === r.end ? short(r.start) : `${short(r.start)} ~ ${short(r.end)}`, day = picked(l, from) ? from : undefined;
    run(() => api("/api/leaves", { method: "POST", json: { kind: l.kind, ranges: [r], ...(noteOf(l) ? { text: l.text, shared: !!l.shared } : { memberId: l.member_id }), ...(copy ? {} : { from: { type: l.type, id: l.id, day } }) } }),
      `${noteOf(l) ? `${KIND_LABEL[l.kind]} 「${l.text}」` : `${l.name}님 ${KIND_LABEL[l.kind]}`}를 ${when}로 ${copy ? "복사했어요" : "옮겼어요"}`, !picked(l));
  }

  // 매년 돌아오는 생일은 다음 한 번만 목록에 넣는다.
  const coming = new Map<number, string>();
  for (const l of birthRows) if (l.bday!.yearly && l.start_date >= today && l.start_date < (coming.get(l.id) ?? "9")) coming.set(l.id, l.start_date);
  const list = [...everyRow.filter(l => l.type !== "birthday" && (l.type !== "duty" || (onlyKind && isDuty))), ...birthRows.filter(l => !l.bday!.yearly || coming.get(l.id) === l.start_date)].filter(l => seen(l) && (past ? l.end_date < today : l.end_date >= today) && (!onlyMine || (!noteOf(l) && l.member_id === me.id)));
  list.sort((a, b) => a.start_date.localeCompare(b.start_date) || a.key - b.key);
  if (past) list.reverse();

  // 관리자는 모두의 소진율을, 팀원은 자기 것만 본다.
  const people = admin ? [...members].sort((a, b) => Number(b.role === "leader") - Number(a.role === "leader")) : [me];

  // 엑셀: 보고 있는 달(또는 그 해)을 화면의 조건대로. 소진율은 그 해의 휴가로 센다.
  const down = async () => {
    const y = month.slice(0, 4), [from, to] = xlSpan === "year" ? [`${y}-01-01`, `${y}-12-31`] : periodRange("month", `${month}-01`, "", "");
    const [x, all, { totals }] = await Promise.all([import("../lib/excelLeave"), loadLeaves(`${y}-01-01`, `${y}-12-31`), api<{ totals: Record<string, number> }>("/api/leaves/totals")]);
    const about = [onlyMine && "내 휴가만", onlyKind && `${whoOnly ? `${members.find(m => m.id === whoOnly)?.name ?? me.name} ` : ""}${KIND_LABEL[form.kind]}만`].filter(Boolean).join(", ");
    x.downloadLeave({ rows: all.rows, seen: l => seen(l) && (!onlyMine || (!noteOf(l) && l.type !== "duty" && l.member_id === me.id)), from, to, members, colorOf, me: me.id, about, people: admin ? members : [me], totals, sums: all.comp.sums, duty: all.duty.counts });
  };

  return (
    <main className="mx-auto grid max-w-[1500px] grid-cols-[minmax(0,1fr)] gap-2.5 px-4 py-3 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em]">휴가</h1>
        <button type="button" aria-pressed={onlyMine} onClick={() => setOnlyMine(v => !v)} title={onlyMine ? "모두의 휴가, 행사, 메모, 토요근무를 다시 보여요" : "내 휴가와 반차만 보여요"}
          className={`rounded-md border px-3 py-1 text-[14px] font-semibold ${onlyMine ? "border-[#10263A] bg-[#10263A] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]"}`}>{onlyMine ? "모두 보기" : "내 휴가만 보기"}</button>
        {leader && duty && <button type="button" onClick={() => setMaking(true)} title={`${Number(month.slice(5))}월 토요일의 근무자를 공평하게 채워요`} className="rounded-md bg-[#1D4E89] px-3.5 py-1 text-[14px] font-semibold text-white hover:brightness-110">토요근무표 작성하기</button>}
        <span aria-live="polite" className={`text-[15px] ${msg.error ? "text-[#A42A22]" : "text-[#0B6B4F]"}`}>{msg.error ?? msg.ok ?? ""}</span>
        <ExcelBar className="ml-auto" down={down} disabled={!rows || !members.length} side={<select aria-label="엑셀에 담을 기간" value={xlSpan} onChange={e => setXlSpan(e.target.value as "month" | "year")} className={`${inputCls} h-9 py-1 text-[14px]`}><option value="month">{Number(month.slice(5))}월</option><option value="year">{month.slice(0, 4)}년 전체</option></select>} />
      </div>

      <form onSubmit={e => { e.preventDefault(); save(); }} className="flex flex-wrap items-end gap-x-3 gap-y-1.5 rounded-lg bg-white px-4 py-1.5 shadow-[0_0_0_1px_#DCE5EA]">
        <div className="grid min-w-0 justify-items-start gap-1">
        {/* 지우기와 취소는 이 줄의 빈 자리에 둔다. 나타나고 사라져도 아래 달력이 움직이지 않는다. */}
        <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" aria-pressed={onlyKind} onClick={toggleKind} title={onlyKind ? "모든 종류를 다시 보여요" : "달력과 목록에 아래에서 고른 종류만 보여요. 이름을 고르면 그 사람 것만 보여요"}
          className={`rounded-md border px-3 text-[13px] leading-[22px] font-semibold ${onlyKind ? "border-[#10263A] bg-[#10263A] text-white" : "border-[#C4CDD3] bg-[#E9EDF0] text-[#3B5566] hover:border-[#0E6B78]"}`}>{onlyKind ? `✓ ${whoOnly && !isNote && !isBirth ? `${members.find(m => m.id === whoOnly)?.name ?? me.name} ` : ""}${KIND_LABEL[form.kind]}만 보는 중` : "선택한 항목만 보기"}</button>
        {form.from && <button type="button" disabled={busy} className="rounded-md border border-[#C9302C] bg-[#D9362F] px-3 text-[13px] leading-[22px] font-semibold text-white hover:bg-[#B82A24] disabled:opacity-50" onClick={() => { const l = everyRow.find(x => picked(x)); if (l) remove(l, form.from?.day); }}>{form.from.day ? "이날만 지우기" : "지우기"}</button>}
        {(form.from || form.ranges.length > 0) && <button type="button" onClick={() => { reset(); setMsg({}); }} className="rounded-md border border-[#C9D6DE] bg-white px-3 text-[13px] leading-[22px] font-semibold text-[#3B5566] hover:border-[#0E6B78]">취소</button>}
        </div>
        <div role="radiogroup" aria-label="종류" className="inline-flex max-w-full overflow-x-auto rounded-md border border-[#C9D6DE]">
          {([...(["leave", "am", "pm", "comp", "event", "birthday", "memo"] as Kind[]), ...(duty?.canEdit || onlyKind || isDuty ? ["duty" as const] : [])]).map(k => (
            // 고치는 중에는 휴가, 행사, 생일, 메모를 서로 바꾸지 않는다.
            <button key={k} type="button" role="radio" aria-checked={form.kind === k} disabled={!!form.from && groupOf(k) !== groupOf(form.kind)} onClick={() => { if (k === "comp") setForm({ ...form, kind: k, ranges: form.ranges.slice(0, 1).map(r => ({ start: r.start, end: r.start })) }); else if (k !== "birthday") setForm({ ...form, kind: k }); else if (!isBirth) { const d = form.ranges[0]?.start; if (d) birthOn(d, { kind: k }); else setForm({ ...form, kind: k }); } }}
              className={`border-l border-[#C9D6DE] whitespace-nowrap px-2 py-1 sm:px-3 text-[14px] sm:text-[15px] font-semibold first:border-l-0 disabled:opacity-40 ${form.kind === k ? KIND_ON[k] : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{KIND_LABEL[k]}</button>
          ))}
        </div>
        </div>
        {isComp ? <>
          <label className="grid gap-1 text-sm font-medium">이름
            {comp?.canEdit ? nameSelect(true) : <span className="py-1.5 text-[15px] font-semibold">{me.name}</span>}
          </label>
          {comp?.canEdit && <>
            <div className="grid gap-1 text-sm font-medium">구분
              <div role="radiogroup" aria-label="발생·소요" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
                {(["earn", "use"] as const).map(v => <button key={v} type="button" role="radio" aria-checked={cf.kind === v} title={v === "earn" ? "대체휴가로 쌓이는 시간" : "대체휴가로 쓴 시간. 잔여보다 많으면 −로 남아요"} onClick={() => setForm({ ...form, comp: { ...cf, kind: v } })}
                  className={`border-l border-[#C9D6DE] px-3 py-1.5 text-[14px] font-semibold first:border-l-0 ${cf.kind === v ? (v === "earn" ? "bg-[#2F6B3A] text-white" : "bg-[#A8481F] text-white") : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{COMP_LABEL[v]}{v === "earn" ? " +" : " −"}</button>)}
              </div>
            </div>
            <div className="grid gap-1 text-sm font-medium">{COMP_LABEL[cf.kind]} 시간
              <span className="flex items-center gap-1 text-[15px] font-normal">
                <input aria-label="시간" inputMode="numeric" value={cf.h} placeholder="0" onChange={e => setTime("h", e.target.value)} className={`${inputCls} w-14 text-right tabular-nums`} />시간
                <input aria-label="분" inputMode="numeric" value={cf.m} placeholder="0" onChange={e => setTime("m", e.target.value)} className={`${inputCls} w-12 text-right tabular-nums`} />분
              </span>
            </div>
            <label className="grid gap-1 text-sm font-medium">사유
              <input value={form.text} maxLength={200} placeholder={cf.kind === "earn" ? "예) 토요 행사 지원" : "예) 병원 진료"} onChange={e => setForm({ ...form, text: e.target.value })} className={`${inputCls} w-56`} />
            </label>
            <label className="grid gap-1 text-sm font-medium">날짜
              <input type="date" required value={form.ranges[0]?.start ?? ""} onChange={e => setForm({ ...form, ranges: e.target.value ? [{ start: e.target.value, end: e.target.value }] : [] })} className={inputCls} />
            </label>
          </>}
          {!comp?.canEdit && <p className="max-w-[18rem] text-[14px] text-[#5B7180] [word-break:keep-all]">대체휴가는 팀장이나 권한을 받은 사람이 넣어요. 내 것은 나와 그 사람들만 볼 수 있어요.</p>}
        </> : isEvent ? <label className="grid gap-1 text-sm font-medium">행사 내용
          <input value={form.text} maxLength={100} placeholder="예) 팀 회식 18:30" onChange={e => setForm({ ...form, text: e.target.value })} className={`${inputCls} w-64`} />
        </label> : isMemo ? <>
          <label className="grid gap-1 text-sm font-medium">메모 내용
            <input value={form.text} maxLength={500} placeholder="메모를 적어 주세요" onChange={e => setForm({ ...form, text: e.target.value })} className={`${inputCls} w-72`} />
          </label>
          <div className="grid gap-1 text-sm font-medium">보이는 범위
            <div role="radiogroup" aria-label="메모를 볼 사람" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
              {[false, true].map(v => <button key={String(v)} type="button" role="radio" aria-checked={form.shared === v} disabled={!mineMemo} title={mineMemo ? undefined : "보이는 범위는 쓴 사람만 바꿀 수 있어요"} onClick={() => setForm({ ...form, shared: v })}
                className={`border-l border-[#C9D6DE] px-3 py-1.5 text-[14px] font-semibold first:border-l-0 disabled:opacity-50 ${form.shared === v ? "bg-[#8A6A00] text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{v ? "전체보기" : "나만 보기"}</button>)}
            </div>
          </div>
        </> : isBirth ? <>
          <label className="grid gap-1 text-sm font-medium">생일인 사람
            <input value={form.text} maxLength={40} list="birth-names" placeholder="이름" onChange={e => setForm({ ...form, text: e.target.value })} className={`${inputCls} w-36`} />
            <datalist id="birth-names">{members.map(m => <option key={m.id} value={m.name} />)}</datalist>
          </label>
          <div className="grid gap-1 text-sm font-medium">날짜
            <div className="flex flex-wrap items-center gap-1.5">
              <div role="radiogroup" aria-label="양력·음력" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
                {(["solar", "lunar"] as const).map(v => <button key={v} type="button" role="radio" aria-checked={bday.cal === v} onClick={() => setBirth({ cal: v })}
                  className={`border-l border-[#C9D6DE] px-3 py-1.5 text-[14px] font-semibold first:border-l-0 ${bday.cal === v ? KIND_ON.birthday : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{v === "solar" ? "양력" : "음력"}</button>)}
              </div>
              {!bday.yearly && <select aria-label="해" value={bday.year} onChange={e => setBirth({ year: Number(e.target.value) })} className={inputCls}>{LUNAR_YEARS.map(y => <option key={y} value={y}>{y}년</option>)}</select>}
              <select aria-label="월" value={bday.month} onChange={e => setBirth({ month: Number(e.target.value) })} className={inputCls}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}월</option>)}</select>
              <select aria-label="일" value={bday.day} onChange={e => setBirth({ day: Number(e.target.value) })} className={inputCls}>{Array.from({ length: monthDays(bday.cal, bday.month) }, (_, i) => <option key={i} value={i + 1}>{i + 1}일</option>)}</select>
              <button type="button" aria-pressed={bday.yearly} onClick={() => setBirth({ yearly: !bday.yearly })} title={bday.yearly ? "해마다 달력에 보여요. 누르면 한 해만 보여요" : "한 해만 보여요. 누르면 해마다 보여요"}
                className={`rounded-md border px-3 py-1.5 text-[14px] font-semibold ${bday.yearly ? "border-[#B4236B] bg-[#B4236B] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#B4236B]"}`}>{bday.yearly ? "✓ 매년적용" : "매년적용"}</button>
              {bday.cal === "lunar" && bdate && <span aria-live="polite" className="text-[14px] font-normal text-[#8C1850]">{bday.year}년은 양력 {short(bdate)}</span>}
            </div>
          </div>
          <div className="grid gap-1 text-sm font-medium">보이는 범위
            <div role="radiogroup" aria-label="생일을 볼 사람" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
              {[true, false].map(v => <button key={String(v)} type="button" role="radio" aria-checked={bday.hidden === v} disabled={!mineBirth} title={!mineBirth ? "보이는 범위는 넣은 사람만 바꿀 수 있어요" : v ? "나에게만 보여요. 팀장에게도 보이지 않아요" : "팀원 모두에게 보여요"} onClick={() => setBirth({ hidden: v })}
                className={`border-l border-[#C9D6DE] px-3 py-1.5 text-[14px] font-semibold first:border-l-0 disabled:opacity-50 ${bday.hidden === v ? KIND_ON.birthday : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{v ? "나만보기" : "전체보기"}</button>)}
            </div>
          </div>
        </> : <label className="grid gap-1 text-sm font-medium">이름
          {admin || onlyKind || (isDuty && duty?.canEdit) ? nameSelect(admin || (isDuty && !!duty?.canEdit))
          : <span className="py-1.5 text-[15px] font-semibold">{me.name}</span>}
        </label>}
        {isBirth || isComp || viewOnly ? null : one ? <>
          <label className="grid gap-1 text-sm font-medium">시작일
            <input type="date" required value={one.start} onChange={e => { const start = e.target.value; setOne({ start, end: one.end < start ? start : one.end }); }} className={inputCls} /></label>
          <label className="grid gap-1 text-sm font-medium">종료일
            <input type="date" required value={one.end} min={one.start} onChange={e => setOne({ ...one, end: e.target.value })} className={inputCls} /></label>
        </> : (
          <div className="grid max-w-xl gap-1 text-sm font-medium">고른 날짜 (모두 {form.ranges.reduce((n, r) => n + datesBetween(r.start, r.end).length, 0)}일)
            <ul className="flex flex-wrap gap-1 py-1">
              {form.ranges.map(r => <li key={r.start} className="rounded bg-[#E3F3F5] px-2 py-0.5 text-[14px] tabular-nums">{short(r.start)}{r.end !== r.start && ` ~ ${short(r.end)}`}</li>)}
            </ul>
          </div>
        )}
        {!viewOnly && <button disabled={busy || !ready} title={personOk ? undefined : admin || isDuty || isComp ? "이름을 골라야 넣을 수 있어요" : "내 이름을 골라야 넣을 수 있어요"} className="rounded-md bg-[#0E6B78] px-3 py-2 text-[15px] font-semibold text-white disabled:opacity-50">{form.from ? "고친 내용 저장" : `${KIND_LABEL[form.kind]} 넣기`}</button>}
        {isComp ? comp && <CompSumText sum={comp.sums[who]} name={comp.canEdit ? members.find(m => m.id === who)?.name : undefined} /> : <p className="min-w-44 max-w-md flex-1 rounded-md border-l-4 border-[#D9962B] bg-[#FFF7E3] px-2 py-1 text-[13px] tracking-[-0.03em] font-medium leading-[1.3] text-[#6B4A00] [word-break:keep-all]">{MEMO}</p>}
      </form>

      <div className="grid items-start gap-2.5 lg:grid-cols-[minmax(0,1fr)_13.5rem]">
      <Calendar month={month} onMonth={setMonth} today={today} ranges={form.ranges} onSelect={pickDays} onRange={onRange} holiday={holidayOf}
        onMove={move} preview={(key, from, to) => { const l = everyRow.find(x => x.key === key); return l ? [moved(l, from, to)] : []; }}
        extra={<><span className="inline-flex items-center gap-1.5"><span className="h-3.5 w-6 rounded border border-[#EDB27C] bg-[#FFF9F2]" />내 휴가</span><span className="inline-flex items-center gap-1.5"><span className="h-3.5 w-6 rounded border border-[#E0D9F1] bg-[#F9F7FD]" />행사</span><span className="inline-flex items-center gap-1.5"><span className="h-3.5 w-6 rounded border border-[#F4D7E4] bg-[#FEF8FB]" />생일</span><span className="inline-flex items-center gap-1.5"><span className="h-3.5 w-6 rounded border border-[#F0E5BC] bg-[#FFFDF3]" />메모</span>{!!duty?.duties.length && <span className="inline-flex items-center gap-1.5"><span className="rounded border border-[#D3DEEC] bg-[#F7F9FC] px-1 text-[11px] leading-4 text-[#567195]">근무 이름</span>토요근무</span>}</>}>
        {d => {
          const all = byDay.get(d) ?? [], at = all.findIndex(l => l.type === "half" && !leads.has(l.member_id));
          // 반차는 칸의 아래쪽에 모은다.
          const parts = at < 0 ? [all] : [all.slice(0, at), all.slice(at)];
          return <div className="flex min-h-full flex-col justify-between gap-1">{parts.map((list, p) => <div key={p} className={`flex flex-wrap ${list[0]?.type === "duty" ? "gap-x-[3px] gap-y-1" : "gap-1"}`}>
            {list.map(l => {
              const own = l.member_id === me.id, can = canEdit(l), event = noteOf(l), on = picked(l) && inRanges(form.ranges, d);
              const cls = `inline-flex max-w-full items-center gap-1 rounded border ${l.type === "duty" ? "min-w-[67px] justify-center px-[3px] text-[13px]" : "px-1.5 py-0.5 text-[14px]"} leading-tight ${event ? `w-full ${NOTE[event].cls}` : own ? "border-[#EDB27C] font-medium" : "font-normal"} ${on ? "outline-2 outline-[#0E6B78]" : ""}`;
              // 이름마다 통계와 같은 색을 회색과 섞어 옅게.
              const color = colorOf(l), style = event ? undefined : { color: soft(color), background: `color-mix(in srgb, ${color} 5%, white)`, ...(own ? {} : { borderColor: `color-mix(in srgb, ${color} 20%, white)` }) };
              const inside = event ? <><b className="shrink-0 text-[12px] font-medium">{KIND_LABEL[l.kind]}</b>{event === "memo" && !l.shared && <span className="shrink-0 rounded px-1 text-[11px] leading-4" style={tag("#8A6A00")}>나만</span>}{!!l.bday?.hidden && <span className="shrink-0 rounded px-1 text-[11px] leading-4" style={tag("#B4236B")}>나만</span>}<span className="truncate">{l.text}</span>{l.bday?.cal === "lunar" && <span className="shrink-0 text-[11px] font-normal">(음)</span>}</>
                : <>{l.type !== "duty" && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: `color-mix(in srgb, ${color} 55%, white)` }} />}{l.type === "duty" ? <span className="whitespace-nowrap tracking-[-0.03em]"><span className="mr-[2px] text-[10px]">근무</span>{l.name}</span> : <span className="min-w-[3em] text-center">{l.name}</span>}{l.comp && <span className="whitespace-nowrap rounded px-1 text-[11px] leading-4 tabular-nums" style={tag(l.comp.kind === "earn" ? "#2F6B3A" : "#A8481F")}>{l.comp.kind === "earn" ? "+" : "−"}{hoursText(l.comp.minutes)}</span>}{l.type === "half" && <span className="rounded px-1 text-[11px] leading-4" style={tag(HALF_COLOR[l.kind as Half])}>{l.kind === "am" ? "오전" : "오후"}</span>}</>;
              const long = l.type === "leave" && l.start_date !== l.end_date, what = l.bday ? `생일 ${l.text} (${birthText(l.bday)}${l.bday.yearly ? ", 매년" : ""}${l.bday.hidden ? ", 나만보기" : ""})` : event ? `${KIND_LABEL[l.kind]} ${l.text} (${event === "memo" && !l.shared ? "나만 보기" : l.name})` : `${l.name} ${KIND_LABEL[l.kind]}${l.comp ? ` ${COMP_LABEL[l.comp.kind]} ${hoursText(l.comp.minutes)} · ${l.text}` : ""}`;
              return can
                ? <button key={l.key} type="button" data-entry={l.bday ? undefined : l.key} title={`${what}\n누르면 고치기${l.bday ? "" : `${long ? ", 한 번 더 누르면 이날만, 또 누르면 풀기" : ", 한 번 더 누르면 풀기"}, 끌면 옮기기, Ctrl+끌면 복사`}`} aria-label={`${what} 고치기`} onClick={e => { e.stopPropagation(); press(l, d); }} style={style} className={`${cls} hover:brightness-95`}>{inside}</button>
                : <span key={l.key} title={what} style={style} className={cls}>{inside}</span>;
            })}
          </div>)}</div>;
        }}
      </Calendar>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
        {duty && <DutyCount data={duty} month={month} members={members} me={me} leader={leader} colorOf={id => colors.get(id) ?? "#475569"} />}
        {comp && <CompPanel data={comp} people={comp.canEdit ? members : [me]} on={isComp} colorOf={id => colors.get(id) ?? "#475569"} />}
        {rows && <LeaveUsage rows={rows} people={people} today={today} colorOf={id => colors.get(id) ?? "#475569"} />}
      </div>
      </div>
      <div>
        <p className="mt-1 text-[15px] text-[#5B7180]">휴가인 날은 시작 전·마감 보고를 안 내도 평가 점수에 반영하지 않아요. {admin ? "모든 팀원의 휴가를 넣고 고칠 수 있어요." : "내 휴가를 넣고, 고치고, 지울 수 있어요."}</p>
        <p className="mt-1 text-[15px] text-[#5B7180]">오전반차인 날은 시작 전 보고를, 오후반차인 날은 마감 보고를 못 내도 평가 점수에 반영하지 않아요. 반차는 그날 시작 전 보고의 「오전반휴·오후반휴」에 자동으로 켜지고, 휴가는 둘 다 켜져요. 휴가가 있는 날의 반휴는 휴가 메뉴에서만 바꿔요. 소진율에서 반차는 0.5일이고 주말과 공휴일은 세지 않아요.</p>
        <p className="mt-1 text-[15px] text-[#5B7180]">달력의 이름을 누르면 골라지고, 한 번 더 누르거나 다른 날짜를 누르면 풀려요. 여러 날 휴가는 한 번 누르면 전체, 한 번 더 누르면 누른 날만 골라지고, 또 누르면 풀려요. 고른 일정의 날짜는 끌어서 옮기거나 위의 날짜 칸에서 바꿔요. 행사와 생일은 누구나 넣을 수 있고, 넣은 사람과 관리자가 고칠 수 있어요. 음력 생일은 해마다 양력 날짜를 찾아 보여 주고, 「나만보기」 생일은 넣은 사람에게만 보여요. 메모도 누구나 쓰고, 「나만 보기」 메모는 쓴 사람에게만 보여요. 「전체보기」 메모는 쓴 사람과 설정에서 권한을 받은 사람이 고칠 수 있어요.</p>
        <p className="mt-1 text-[15px] text-[#5B7180]">토요근무표는 팀장이 작성해요. {duty?.canEdit ? "토요근무 이름을 누르면 고치거나 지우고, 끌면 다른 토요일로 옮겨요. 「토요근무」를 고르고 이름과 토요일을 골라 더 넣을 수 있어요." : "바꿔야 하면 팀장이나 권한을 받은 팀원에게 말해 주세요."}</p>
        <p className="mt-1 text-[15px] text-[#5B7180]">대체휴가는 발생한 시간과 쓴(소요) 시간을 따로 적어요. 잔여시간은 처음부터 지금까지의 발생에서 소요를 뺀 것이고, 더 쓰면 −로 나와요. 본인과 팀장, 설정에서 권한을 받은 사람만 볼 수 있어요. 휴가 소진율과 평가 점수에는 영향을 주지 않아요.</p>
        <p className="mt-1 text-[15px] text-[#5B7180]">달력에서 날짜를 누르거나 끌면 위 칸에 자동으로 들어가요. 떨어진 날은 Ctrl 을 누른 채 누르세요. 다른 사람 휴가는 {admin ? "이름을 고른 뒤 넣어요." : "팀장만 고칠 수 있어요."}</p>
      </div>

      {making && duty && <DutyMaker month={month} data={duty} onClose={() => setMaking(false)} onDone={(ok, m) => { setMaking(false); setMsg({ ok }); setMonth(m); loadDuty().catch(() => { /* 다음에 다시 */ }); }} />}
      <section className="rounded-lg bg-white p-5 shadow-[0_0_0_1px_#DCE5EA]">
        <div className="mb-3 inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
          {[false, true].map(p => <button key={String(p)} type="button" aria-pressed={past === p} onClick={() => setPast(p)} className={`border-l border-[#C9D6DE] px-3 py-1.5 text-[14px] font-medium first:border-l-0 ${past === p ? "bg-[#10263A] text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{p ? "지난 일정" : "지금·앞으로"}</button>)}
        </div>
        {rows === null ? <p className="text-[15px] text-[#5B7180]">{msg.error ? "휴가를 불러오지 못했어요." : "불러오는 중…"}</p> : !list.length ? <p className="py-4 text-[15px] text-[#7C93A2]">{past ? "지난 일정이 없어요." : "넣어 둔 일정이 없어요."}</p> : (
          <ul className="grid">
            {list.map(l => {
              const now = l.start_date <= today && today <= l.end_date, mine = canEdit(l), note = noteOf(l);
              return (
                <li key={l.key} className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#EEF2F4] px-2 py-2 text-[15px] first:border-t-0 ${picked(l) ? "bg-[#E3F0F2]" : now && !note && !l.comp && l.type !== "duty" ? "bg-[#FCE8EF]" : ""}`}>
                  <span className="h-2 w-2 rounded-full" style={{ background: colorOf(l) }} />
                  <b className="min-w-20" style={{ color: `color-mix(in srgb, ${colorOf(l)} 82%, black)` }}>{note ? `${KIND_LABEL[l.kind]} · ${l.text}` : l.name}</b>
                  <span className="tabular-nums">{short(l.start_date)}{l.end_date !== l.start_date && ` ~ ${short(l.end_date)}`}</span>
                  <span className="text-sm text-[#5B7180]">{l.bday ? `${birthText(l.bday)}${l.bday.yearly ? " · 매년" : ""}` : l.comp ? `대체휴가 ${COMP_LABEL[l.comp.kind]} ${hoursText(l.comp.minutes)} · ${l.text}` : l.type === "duty" ? "토요근무" : l.type === "half" ? `${KIND_LABEL[l.kind]} · 0.5일` : `${datesBetween(l.start_date, l.end_date).length}일`}{note && ` · ${(l.type === "memo" && !l.shared) || l.bday?.hidden ? "나만 보기" : l.name}`}</span>
                  {now && !l.comp && <span className="rounded-full bg-[#C2476F] px-2 text-[13px] font-semibold text-white">{note || l.type === "duty" ? "오늘" : l.type === "half" ? "오늘 반차" : "휴가 중"}</span>}
                  {mine && <span className="ml-auto flex gap-1.5">
                    <button type="button" disabled={busy} className={btn} onClick={() => { edit(l); setMonth(l.start_date.slice(0, 7)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>고치기</button>
                    <button type="button" disabled={busy} className="rounded-md border border-[#C9302C] bg-[#D9362F] px-3 py-1 text-[14px] font-semibold text-white hover:bg-[#B82A24] disabled:opacity-50" onClick={() => remove(l)}>지우기</button>
                  </span>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
