import { type ReactNode, useId, useRef, useState } from "react";
import {
  type OpenRow, type Config, type ActivityRow, type EndReport, type MissedRow, INCIDENT_KINDS, OTHER, PART_RX, PATIENT_TYPES, type PatientType, type Prefs, type RxGroup, type RxPrefs, SEVERE_INCIDENTS,
  blankRx, choiceText, cleanDays, cptType, headRows, heads, isHidden, isSaturday, itemLabel, lunchGroup, lunchOnDuty, nameKey, onceOut, rxHeads,
} from "../domain";
import { Boxes, Line, ListEditor, OxPick, PickRow, Rows, Section, Sep, Stepper, Toggle, boxCls, inputCls } from "./fields";

const NAME_HINT = "환자이름";
const nameCls = `${inputCls} w-32 py-1`;
/** 환자이름 칸. CPT 라고 적으면 입원이 골라지고(patch.type), 이름을 지운 채 칸을 떠나면 onClear 로 그 줄에서 고른 것을 비운다. */
function NameInput({ label, value, onChange, onClear, onDone }: { label: string; value: string; onChange: (patch: { name: string; type?: "입원" }) => void; onClear: () => void; /** 이름을 다 적었을 때(칸을 벗어나거나 Enter) */ onDone?: () => void }) {
  const was = useRef("");
  return <input aria-label={label} placeholder={NAME_HINT} value={value} onFocus={e => { was.current = e.target.value.trim(); }} onChange={e => onChange({ name: e.target.value, ...cptType(value, e.target.value) })}
    onBlur={e => { const gone = was.current && !e.target.value.trim(); was.current = e.target.value.trim(); if (gone) onClear(); else onDone?.(); }}
    onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) onDone?.(); }} className={nameCls} />;
}
const FEEDBACK_CHIPS = {
  칭찬: "border-[#B5E2C6] bg-[#EAF7EF] has-[:checked]:bg-[#CDEFD9]",
  불만: "border-[#F1C2BC] bg-[#FDEEEC] has-[:checked]:bg-[#F8D3CE]",
};

const ACTIVITY_CHIPS = { 긍정: FEEDBACK_CHIPS.칭찬, 부정: FEEDBACK_CHIPS.불만 };
/** 통계에 쓰이는 칸의 여백에 적는 안내 */
const BD = "통계되어 B/D를 구축하고 있는 중입니다.";

const smallBtn = "rounded-md border px-1 py-0.5 text-[13px] font-medium whitespace-nowrap";

/** 추가처방·토요외래·점심시간 치료가 같이 쓰는 칸 */
type RxPick = { group: string; items: string[]; etc: string };
type RxKey = "extra" | "saturday" | "lunch";

/** 외래 일수. −/+ 로 바꾸거나 숫자를 바로 적는다. 적으면 외래가 저절로 체크된다. */
function DaysInput({ label, on, value, onChange }: { label: string; on: boolean; value: number; onChange: (n: number) => void }) {
  const b = "w-5 text-[15px] leading-none text-[#3B5566] hover:bg-[#EEF3F6]";
  return (
    <span className={`inline-flex h-6 items-stretch overflow-hidden rounded border bg-white ${on ? "border-[#E3A9BC]" : "border-[#C9D6DE] opacity-60 focus-within:opacity-100 hover:opacity-100"}`} title="외래 일수">
      <button type="button" aria-label={`${label} 하루 빼기`} onClick={() => onChange(Math.max(1, value - 1))} className={b}>−</button>
      <input aria-label={label} inputMode="numeric" value={value || ""} placeholder={on ? "1" : ""} onFocus={e => e.target.select()}
        onChange={e => onChange(cleanDays(e.target.value.replace(/\D/g, "")))}
        className="w-7 border-x border-[#E3EAEE] text-center text-[14px] font-semibold tabular-nums outline-none focus:bg-[#F2F8F9]" />
      <button type="button" aria-label={`${label} 하루 더하기`} onClick={() => onChange(cleanDays((value || (on ? 1 : 0)) + 1))} className={b}>+</button>
      <span className="grid place-items-center pr-1 text-[13px] text-[#5B7180]">일</span>
    </span>
  );
}

/** 묶음 1~5: 자주 쓰는 치료항목을 저장해 두고 한 번에 체크한다. 「등록」을 누른 뒤 묶음을 고르면 지금 체크한 항목이 저장된다. */
function BundleButtons({ row, group, groups, prefs, onPrefs, apply }: {
  row: RxPick; group?: RxGroup; groups: RxGroup[]; prefs: RxPrefs; onPrefs: (p: RxPrefs) => void; apply: (p: RxPick) => void;
}) {
  const tip = useId();
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  const press = (i: number) => {
    setNote("");
    if (saving) {
      const had = prefs.bundles[i];
      if (had && !confirm(`묶음${i + 1}에 이미 등록한 항목(${choiceText(had.items, had.etc)})을 지금 고른 항목으로 바꿀까요?`)) return;
      onPrefs({ ...prefs, bundles: prefs.bundles.map((b, j) => (j === i ? { group: group?.name ?? "", items: row.items, etc: row.items.includes(OTHER) ? row.etc : "" } : b)) });
      setSaving(false); setNote(`묶음${i + 1}에 등록했어요`);
      return;
    }
    const b = prefs.bundles[i];
    if (!b) { setNote("항목을 체크하고 「등록」을 눌러 묶음을 만들어 주세요"); return; }
    const g = groups.find(x => x.name === b.group), items = b.items.filter(x => x === OTHER || g?.items.includes(x));
    if (!g || !items.length) { setNote("설정에서 바뀐 항목이라 쓸 수 없어요. 다시 등록해 주세요"); return; }
    apply({ group: g.name, items, etc: items.includes(OTHER) ? b.etc : "" });
  };
  const guide = saving ? "저장할 묶음을 누르세요" : note;
  return (<>
    <span className="inline-flex flex-wrap items-center gap-0.5 sm:ml-3">
      {prefs.bundles.map((b, i) => (
        <span key={i} className="group relative">
          <button type="button" onClick={() => press(i)} aria-describedby={`${tip}-${i}`}
            className={`${smallBtn} ${saving ? "border-[#A86A00] bg-[#FFF4DC] text-[#7A5200]" : b ? "border-[#AEBAC2] bg-[#E9EDF0] font-semibold text-[#2F4250] hover:bg-[#DCE2E6]" : "border-dashed border-[#C9D6DE] bg-[#F1F3F5] text-[#7C8D98] hover:bg-[#E9EDF0]"}`}>묶음{i + 1}</button>
          <span role="tooltip" id={`${tip}-${i}`} className="pointer-events-none absolute left-0 top-full z-30 mt-1 hidden w-max max-w-[18rem] rounded-md bg-[#10263A] px-2.5 py-1.5 text-[13px] leading-snug text-white shadow-lg group-hover:block group-has-[:focus-visible]:block">
            {b ? <><b>{b.group}</b> · {choiceText(b.items, b.etc)}</> : "아직 등록한 항목이 없어요"}
          </span>
        </span>
      ))}
      <button type="button" disabled={!saving && !row.items.length} onClick={() => { setSaving(s => !s); setNote(""); }} title="지금 체크한 항목을 묶음으로 저장"
        className={`${smallBtn} border-[#0E6B78] disabled:opacity-40 ${saving ? "bg-[#0E6B78] text-white" : "bg-white text-[#0B5862] hover:bg-[#E3F0F2]"}`}>{saving ? "취소" : "등록"}</button>
    </span>
    {/* 버튼이 밀리지 않게 안내는 따로 한 줄 */}
    <span aria-live="polite" className={guide ? "basis-full text-[13px] text-[#A86A00]" : "sr-only"}>{guide}</span>
  </>);
}

/** 외래·입원 칸을 앞의 내용과 띄우고 옅은 바탕으로 묶는다. */
const TypeBand = ({ children }: { children: ReactNode }) => <span className="my-0.5 inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-[#EFE3B4] bg-[#FFFAE3] px-2 py-0.5 sm:mx-5 sm:gap-x-3 sm:px-3">{children}</span>;
/** 외래와 입원 사이의 경계선 */
const Split = () => <span aria-hidden className="h-5 border-l-[1.5px] border-[#CDBB78]" />;

/** 마감 보고 입력. only 를 주면 그 항목 하나만 그린다(현황판 펼침 편집). */
/** 구분을 모두 푼 줄의 안내 */
const NoKind = () => <span className="text-[13px] text-[#98463A]">구분을 풀어서 건수에 들어가지 않아요</span>;

export default function EndReportForm({ value: v, onChange, config, only, date, part, lunchHost, open = ["missed", "activity"], prefs, onPrefs, onMissedName, missedFrom }: {
  value: EndReport; onChange: (v: EndReport) => void; config: Config; only?: string; date?: string; part?: string; /** 설정에서 점심시간 치료를 맡은 사람으로 고른 사람인가 */ lunchHost?: boolean;
  /** 비어 있어도 빈 줄 하나를 열어 둘 항목(설정에서 치료사마다 정한다) */
  open?: readonly OpenRow[];
  /** 내 보고를 쓸 때만: 묶음 */
  prefs?: Prefs | null; onPrefs?: (p: Prefs) => void;
  /** 미실시 환자 이름을 다 적었을 때(칸을 벗어나거나 Enter) */
  onMissedName?: () => void;
  /** 다른 사람이 먼저 적은 사유로 채운 환자(nameKey) → 어디서 가져왔는지 */
  missedFrom?: Record<string, string>;
}) {
  const set = <K extends keyof EndReport>(k: K, val: EndReport[K]) => onChange({ ...v, [k]: val });
  // 제목 옆의 수는 현황판과 같은 방법으로 센다(외래환자는 항목마다 하루 한 번).
  const t = onceOut(v);
  const severe = v.incidents.filter(i => SEVERE_INCIDENTS.includes(i.kind)).length;
  // 한 항목만 그릴 때는 감춘 항목이라도 보여 준다(지난 보고 고치기).
  const show = (...keys: string[]) => (only ? keys.includes(only) : keys.some(k => !isHidden(config, k)));
  // 점심시간 치료의 「당일근무」: 환자를 적으면 저절로 골라지고, 환자가 있는 동안에는 풀 수 없다.
  const onDuty = lunchOnDuty(v), byRows = onDuty && v.lunch.some(r => r.name.trim());
  const dutyBtn = (
    <button type="button" role="switch" aria-checked={onDuty} aria-label="점심시간 치료 당일근무" onClick={() => { if (!byRows) set("lunchDuty", !v.lunchDuty); }}
      title={byRows ? "환자를 적어서 저절로 골라졌어요" : "점심시간에 근무한 날이면 눌러 주세요. 근무한 사람끼리 그날의 평균을 내요"}
      className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border-2 px-1 py-1 text-[16px] font-bold leading-6 text-[#14532D] w-[7rem] lg:mt-1 ${onDuty ? "border-[#2F8F55] bg-[#A9E5BD]" : "border-[#7CC797] bg-[#DDF6E5] hover:border-[#2F8F55]"} ${byRows ? "cursor-default" : ""}`}>
      <span aria-hidden className={`grid h-5 w-5 place-items-center rounded border-2 text-[14px] leading-none ${onDuty ? "border-[#1F7A45] bg-[#1F7A45] text-white" : "border-[#5FB07E] bg-white"}`}>{onDuty ? "✓" : ""}</span>당일근무</button>
  );
  const L = (k: string) => itemLabel(config, k);
  const fbKinds = (["칭찬", "불만"] as const).filter(k => show(k === "칭찬" ? "praise" : "complaint"));
  const partGroup = PART_RX[part ?? ""] ?? config.rxGroups[0]?.name ?? "";

  /** 옅은 바탕 안의 외래 | 입원(+BID). 미실시, 상담, 칭찬/불만, 환자사건이 같이 쓴다. */
  const typeBand = (r: { type: PatientType; bid?: boolean }, put: (p: { type: PatientType; bid?: boolean }) => void, who: string, bid = false) => {
    const box = (t: "외래" | "입원") => <Boxes label={`${who} 외래/입원`} tone="pink" options={[t]} value={r.type} compact
      onChange={x => { const type: PatientType = x.length ? t : ""; put(bid ? { type, bid: type === "입원" ? r.bid : false } : { type }); }} />;
    return <TypeBand>{box("외래")}<Split />{box("입원")}{bid && bidBox(!!r.bid, on => put(on ? { bid: true, type: "입원" } : { bid: false, type: r.type }), who, r.type === "외래")}</TypeBand>;
  };
  const bidBox = (on: boolean, put: (on: boolean) => void, who: string, out: boolean) => (
    <label title={out ? "BID는 입원환자에게만 적용해요" : undefined} className={`min-h-6 inline-flex items-center gap-1 text-[14px] leading-none ${out ? "cursor-not-allowed opacity-40" : "cursor-pointer"}`}>
      <input type="checkbox" checked={on} disabled={out} className={boxCls("pink")} aria-label={`${who} BID`} onChange={e => put(e.target.checked)} />
      <span className={on ? "font-medium text-[#A9446B]" : "text-[#3B5566]"}>BID</span>
    </label>
  );

  /** 추가처방 한 줄의 외래(일수)·입원·BID. 일수를 적으면 외래가 된다. */
  const extraType = (r: { type: PatientType; days: number; bid: boolean }, put: (p: { type: PatientType; days: number; bid: boolean }) => void) => {
    const who = L("extra"), out = (days: number) => put({ type: "외래", days, bid: false });
    return (
      <TypeBand>
        <span className="inline-flex items-center gap-1">
          <Boxes label={`${who} 외래/입원`} tone="pink" options={["외래"]} value={r.type} onChange={x => (x.length ? out(1) : put({ type: "", days: 0, bid: false }))} compact />
          <DaysInput label={`${who} 외래 일수`} on={r.type === "외래"} value={r.type === "외래" ? r.days : 0} onChange={out} />
        </span>
        <Split />
        <Boxes label={`${who} 외래/입원`} tone="pink" options={["입원"]} value={r.type} onChange={x => put({ type: x.length ? "입원" : "", days: 0, bid: x.length ? r.bid : false })} compact />
        {bidBox(r.bid, on => put(on ? { bid: true, type: "입원", days: 0 } : { bid: false, type: r.type, days: r.days }), who, r.type === "외래")}
      </TypeBand>
    );
  };

  /** 추가처방·토요외래·점심시간 치료: 첫 줄 환자·치료실·묶음(head 가 앞부분), 둘째 줄 치료항목. */
  const rxLines = (key: RxKey, r: RxPick, put: (p: Partial<RxPick>) => void, head: ReactNode) => {
    const group = config.rxGroups.find(g => g.name === r.group) ?? config.rxGroups.find(g => g.name === partGroup) ?? config.rxGroups[0];
    const mine = key === "extra" ? prefs : prefs?.[key];
    const save = (p: RxPrefs) => prefs && onPrefs?.(key === "extra" ? { ...prefs, ...p } : { ...prefs, [key]: p });
    // 설정에서 빠진 항목이라도 이미 고른 것은 보여 준다.
    const gone = r.items.filter(x => x !== OTHER && !group?.items.includes(x));
    return (<>
      <Line>
        {head}
        <Sep />
        <div role="radiogroup" aria-label={`${L(key)} 치료실`} className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
          {config.rxGroups.map(g => (
            <button key={g.name} type="button" role="radio" aria-checked={group?.name === g.name}
              onClick={() => put({ group: g.name, items: r.items.filter(x => x === OTHER || g.items.includes(x)) })}
              className={`border-l border-[#C9D6DE] px-2 py-0.5 text-[13px] font-medium first:border-l-0 ${group?.name === g.name ? "bg-[#D6F0E0] text-[#1F6B43]" : "bg-white text-[#5B7180] hover:bg-[#EEF3F6]"}`}>
              {g.name}
            </button>
          ))}
        </div>
        {mine && onPrefs && group && <BundleButtons row={r} group={group} groups={config.rxGroups} prefs={mine} onPrefs={p => save({ bundles: p.bundles })} apply={put} />}
      </Line>
      <PickRow label="치료항목" color={key === "extra" ? "green" : key === "saturday" ? "violet" : "coral"}>
        <Boxes label={`${L(key)} 치료항목`} multiple options={[...(group?.items ?? []), ...gone, OTHER]} value={r.items}
          onChange={items => put({ items, group: group?.name ?? "" })} etc={r.etc} onEtc={etc => put({ etc })} compact />
      </PickRow>
    </>);
  };
  const nameInput = (key: RxKey, name: string, put: (p: { name: string; type?: "입원"; days?: number }) => void, clear: () => void) => (
    <NameInput label={`${L(key)} 환자명`} value={name} onClear={clear} onChange={p => put(p.type && key === "extra" ? { ...p, days: 0 } : p)} />
  );

  return (
    <div>
      {show("am830") && (
        <Section id="end-am830" no="2" title={L("am830")}>
          <OxPick label="08:30 환자 치료 여부" value={v.am830} onChange={x => set("am830", x)} />
        </Section>
      )}

      {show("missed") && (
        <Section id="end-missed" no="3" title={L("missed")} count={`총 ${heads(t.missed)}명`}>
          {!only && !v.missed.length && !open.includes("missed") && <p className="mb-1.5 text-[14px] text-[#A9446B]">업무시작전 보고에서 체크하시면 편하게 입력 가능합니다</p>}
          <Rows rows={v.missed} minOne={open.includes("missed")} onChange={r => set("missed", r)} blank={(): MissedRow => ({ name: "", type: "", bid: false, reason: "", etc: "" })} addLabel="미실시 환자 추가" note={only ? undefined : `${BD} 사유를 정확하게 기입해 주세요`}
            render={(r, put) => (<>
              <Line>
                <NameInput label="미실시 환자명" value={r.name} onChange={p => put({ ...p, auto: undefined })} onDone={onMissedName}
                  onClear={() => put({ name: "", type: "", bid: false, reason: "", etc: "", auto: undefined })} />
                {typeBand(r, put, "미실시 환자", true)}
                {!only && !r.name.trim() && <span className="text-[14px] text-[#A9446B]">업무시작전 보고에서 체크하시면 편하게 입력 가능합니다</span>}
              </Line>
              {r.reason && missedFrom?.[nameKey(r.name)] && <p role="status" className="text-[13px] text-[#0B6B4F]">{missedFrom[nameKey(r.name)]}</p>}
              <PickRow label="사유선택" color="blue">
                <Boxes label="미실시 사유" options={[...config.missedReasons, OTHER]} value={r.reason} onChange={x => put({ reason: x[0] ?? "" })}
                  etc={r.etc} onEtc={etc => put({ etc })} compact />
              </PickRow>
            </>)} />
        </Section>
      )}

      {show("d3", "tetrax") && (
        <Section no="4" title="업무자동화">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {show("d3") && <span className="inline-flex items-center gap-2 text-[15px] font-medium">3D <Stepper label="3D 건수" value={Number(v.d3) || 0} onChange={x => set("d3", x)} /></span>}
            {show("tetrax") && <span className="inline-flex items-center gap-2 text-[15px] font-medium">TETRAX <Stepper label="TETRAX 건수" value={Number(v.tetrax) || 0} onChange={x => set("tetrax", x)} /></span>}
          </div>
        </Section>
      )}

      {show("lunch") && (
        <Section id="end-lunch" no="5" title={L("lunch")} count={`총 ${headRows(t.lunch).length}명`} after={dutyBtn}>
          {lunchHost && !onDuty && <p className="mb-1.5 text-[14px] text-[#8A5A00] [word-break:keep-all]">점심시간 치료를 맡은 사람이에요. 오늘 근무했으면 환자가 없어도 「당일근무」를 눌러 주세요. 누르지 않으면 근무하지 않은 날로 보고 그날의 평균을 받아요.</p>}
          <Rows rows={v.lunch} onChange={r => set("lunch", r)} minOne={open.includes("lunch")} blank={() => ({ name: "", staff: false, type: "" as PatientType, group: partGroup, items: [], etc: "" })} addLabel="점심 치료 환자 추가"
            render={(r, put) => rxLines("lunch", { ...r, group: lunchGroup(r, config) }, put, <>
              {nameInput("lunch", r.name, put, () => put({ name: "", staff: false, type: "", items: [], etc: "" }))}
              <label className="inline-flex min-h-6 cursor-pointer items-center gap-1 text-[14px]">
                <input type="checkbox" checked={r.staff} onChange={e => put({ staff: e.target.checked })} className={boxCls()} />교직원
              </label>
              <Boxes label="점심 치료 환자 외래/입원" tone="pink" options={PATIENT_TYPES} value={r.type} onChange={x => put({ type: (x[0] ?? "") as PatientType })} compact />
            </>)} />
        </Section>
      )}

      {show("saturday") && (
        <Section id="end-saturday" no="6" title={L("saturday")} count={`총 ${rxHeads(t.saturday, config)}명`}>
          <Rows rows={v.saturday} onChange={r => set("saturday", r)} blank={() => blankRx(partGroup)} minOne={open.includes("saturday") && !!date && isSaturday(date)} addLabel="토요외래 환자 추가"
            render={(r, put) => rxLines("saturday", r, put, nameInput("saturday", r.name, p => put({ name: p.name }), () => put(blankRx(r.group))))} />
        </Section>
      )}

      {show("extra") && <Section id="end-extra" no="7" title={L("extra")} count={`총 ${rxHeads(t.extra, config)}명`}>
        <Rows rows={v.extra} minOne={open.includes("extra")} onChange={r => set("extra", r)} blank={() => blankRx(partGroup)} addLabel="추가처방 환자 추가"
          render={(r, put) => rxLines("extra", r, put, <>{nameInput("extra", r.name, put, () => put(blankRx(r.group)))}{extraType(r, put)}</>)} />
      </Section>}

      {show("consult", "experience") && (
        <Section id="end-consult" no="8" title={L("consult")} count={`총 ${v.consults.filter(c => c.name.trim()).length}건${isHidden(config, "experience") ? "" : ` · 환자경험 ${v.consults.filter(c => c.name.trim() && c.always).length}`}`}>
          <Rows rows={v.consults} minOne={open.includes("consult")} onChange={r => set("consults", r)} blank={() => ({ name: "", type: "" as PatientType, topics: [], etc: "", always: false })} addLabel="상담 추가" note={only ? undefined : `${BD} 상담내용은 정확하게 기입해 주세요`}
            render={(r, put) => (<>
              <Line>
                <NameInput label="상담 환자명" value={r.name} onChange={put} onClear={() => put({ name: "", type: "", topics: [], etc: "", always: false })} />
                {typeBand(r, put, "상담 환자")}
                {(only === "experience" || !isHidden(config, "experience")) && (
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-[#FBF3F6] px-2 py-0.5 text-[14px] font-medium text-[#8A1F44]">
                    환자경험 "항상 그랬다"를 설명함
                    <input type="checkbox" checked={r.always} onChange={e => put({ always: e.target.checked })} className={boxCls("pink", "h-[1cm] w-[1cm]")} />
                  </label>
                )}
              </Line>
              <PickRow label="상담내용" color="teal">
                <Boxes label="상담내용" multiple options={[...config.consultTopics, OTHER]} value={r.topics} onChange={topics => put({ topics })}
                  etc={r.etc} onEtc={etc => put({ etc })} compact />
              </PickRow>
            </>)} />
        </Section>
      )}

      {show("praise", "complaint") && (
        <Section id="end-feedback" no="9" title={fbKinds.map(k => L(k === "칭찬" ? "praise" : "complaint")).join(" / ")} count={`칭찬 ${v.feedback.filter(f => f.kind === "칭찬").length} · 불만 ${v.feedback.filter(f => f.kind === "불만").length}`}>
          <Rows rows={v.feedback} minOne={open.includes("feedback")} onChange={r => set("feedback", r)} blank={() => ({ name: "", type: "" as PatientType, kind: fbKinds[0], reason: "" })} addLabel="칭찬/불만 추가"
            render={(r, put) => (
              <Line>
                <NameInput label="칭찬/불만 환자명" value={r.name} onChange={put} onClear={() => put({ name: "", type: "", kind: fbKinds[0] })} />
                {typeBand(r, put, "칭찬/불만 환자")}
                <Boxes label="칭찬/불만 구분" options={fbKinds} value={r.kind} chips={FEEDBACK_CHIPS} tone={r.kind === "불만" ? "red" : "green"}
                  onChange={x => put({ kind: (x[0] ?? "") as "" | "칭찬" | "불만" })} compact />
                {!r.kind && <NoKind />}
                <input aria-label="칭찬/불만 환자이름, 병실, 간단사유" placeholder="환자이름, 병실, 간단사유 작성" value={r.reason} onChange={e => put({ reason: e.target.value })} className={`${inputCls} min-w-48 flex-1 py-1`} />
              </Line>
            )} />
        </Section>
      )}

      {show("incident") && (
        <Section id="end-incident" no="10" title={L("incident")} count={`총 ${v.incidents.filter(i => i.kind).length}건${severe ? ` · 위해 이상 ${severe}` : ""}`} tone={severe ? "alert" : undefined}>
          <Rows rows={v.incidents} minOne={open.includes("incident")} onChange={r => set("incidents", r)} blank={() => ({ kind: INCIDENT_KINDS[0] as string, type: "" as PatientType, reported: false, items: [], etc: "", reason: "" })} addLabel="환자사건 추가" note={only ? undefined : `${BD} 사유를 정확하게 기입해 주세요`}
            render={(r, put) => (
              <div className="flex flex-wrap gap-x-3 gap-y-1 lg:flex-nowrap">
                <div className="grid min-w-0 content-start gap-1">
                  <Line>
                    <Boxes label="환자사건 구분" options={INCIDENT_KINDS} value={r.kind} tone={SEVERE_INCIDENTS.includes(r.kind) ? "red" : "green"}
                      onChange={x => put({ kind: x[0] ?? "" })} compact />
                    {!r.kind && <NoKind />}
                    {typeBand(r, put, "환자사건")}
                    <label className="inline-flex min-h-6 cursor-pointer items-center gap-1 text-[14px]">
                      <input type="checkbox" checked={r.reported} onChange={e => put({ reported: e.target.checked })} className={boxCls()} />보고서 작성
                    </label>
                  </Line>
                  <PickRow label="사유선택" color="amber">
                    <Boxes label="환자사건 사유선택" multiple options={[...config.incidentItems, OTHER]} value={r.items} onChange={items => put({ items })}
                      etc={r.etc} onEtc={etc => put({ etc })} compact />
                  </PickRow>
                </div>
                <textarea aria-label="환자사건 환자이름(병실), 간단내용" placeholder="환자이름(병실), 간단내용" value={r.reason} onChange={e => put({ reason: e.target.value })} rows={2}
                  className={`${inputCls} min-w-52 flex-1 resize-y py-1 leading-snug`} />
              </div>
            )} />
        </Section>
      )}

      {show("activity") && (
        <Section id="end-activity" no="11" title={L("activity")} count={`긍정 ${v.activities.filter(x => x.kind === "긍정").length} · 부정 ${v.activities.filter(x => x.kind === "부정").length}`}>
          <Rows rows={v.activities} minOne={open.includes("activity")} onChange={r => set("activities", r)} blank={(): ActivityRow => ({ kind: "", reason: "" })} addLabel="기타 활동 추가"
            render={(r, put) => (
              <Line>
                <Boxes label="기타 활동 구분" options={["긍정", "부정"]} value={r.kind} chips={ACTIVITY_CHIPS} tone={r.kind === "부정" ? "red" : "green"} onChange={x => put({ kind: (x[0] ?? "") as ActivityRow["kind"] })} compact />
                <input aria-label="기타 활동 사유" placeholder="외부교육, 자격증 습득 등 자기개발 활동 등 (근태확인 점수에 반영될 수 있습니다)" title="외부교육, 자격증 습득 등 자기개발 활동 등 (근태확인 점수에 반영될 수 있습니다)" value={r.reason} maxLength={500} onChange={e => put({ reason: e.target.value })} className={`${inputCls} min-w-52 flex-1 py-1`} />
              </Line>
            )} />
        </Section>
      )}

      {config.items.filter(it => show(`custom:${it.id}`)).map(it => {
        const cur = v.custom[it.id];
        const put = (x: string | number | string[]) => set("custom", { ...v.custom, [it.id]: x });
        return (
          <Section key={it.id} title={it.label}>
            {it.type === "ox" && <Toggle label={it.label} value={(cur as "O" | "X" | "") ?? ""} options={["O", "X"] as const} onChange={put} />}
            {it.type === "number" && <Stepper label={it.label} value={Number(cur) || 0} onChange={put} />}
            {it.type === "list" && (
              <ListEditor rows={(Array.isArray(cur) ? cur : []).map(text => ({ text }))} onChange={r => put(r.map(x => x.text))} blank={() => ({ text: "" })}
                cols={[{ key: "text", label: "내용" }]} />
            )}
          </Section>
        );
      })}
    </div>
  );
}
