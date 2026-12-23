import { useId, useState } from "react";
import {
  type Config, type EndReport, INCIDENT_KINDS, OTHER, PART_RX, PATIENT_TYPES, type PatientType, type Prefs, type RxGroup, type RxRow, SEVERE_INCIDENTS,
  blankRx, choiceText, isHidden, isSaturday, itemLabel, rxHeads,
} from "../domain";
import { Boxes, Line, ListEditor, Rows, Section, Sep, Stepper, Toggle, boxCls, inputCls } from "./fields";

const NAME_HINT = "환자명 예: 홍*동";
const nameCls = `${inputCls} w-32 py-1`;
const FEEDBACK_CHIPS = {
  칭찬: "border-[#B5E2C6] bg-[#EAF7EF] has-[:checked]:bg-[#CDEFD9]",
  불만: "border-[#F1C2BC] bg-[#FDEEEC] has-[:checked]:bg-[#F8D3CE]",
};

const smallBtn = "rounded-md border px-2 py-0.5 text-[13px] font-medium";

/** 추가처방 묶음 1~4: 자주 쓰는 치료항목을 저장해 두고 한 번에 체크한다. 「등록」을 누른 뒤 묶음을 고르면 지금 체크한 항목이 저장된다. */
function BundleButtons({ row, group, groups, prefs, onPrefs, apply }: {
  row: RxRow; group?: RxGroup; groups: RxGroup[]; prefs: Prefs; onPrefs: (p: Prefs) => void; apply: (p: Partial<RxRow>) => void;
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
    <span className="inline-flex flex-wrap items-center gap-1">
      {prefs.bundles.map((b, i) => (
        <span key={i} className="group relative">
          <button type="button" onClick={() => press(i)} aria-describedby={`${tip}-${i}`}
            className={`${smallBtn} ${saving ? "border-[#A86A00] bg-[#FFF4DC] text-[#7A5200]" : b ? "border-[#8FC7A6] bg-[#EAF7EF] text-[#1F6B43] hover:bg-[#CDEFD9]" : "border-dashed border-[#C9D6DE] bg-white text-[#7C93A2] hover:bg-[#EEF3F6]"}`}>묶음{i + 1}</button>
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

/** 마감 보고 입력. only 를 주면 그 항목 하나만 그린다(현황판 펼침 편집). */
export default function EndReportForm({ value: v, onChange, config, only, date, part, prefs, onPrefs }: {
  value: EndReport; onChange: (v: EndReport) => void; config: Config; only?: string; date?: string; part?: string;
  /** 내 보고를 쓸 때만: 추가처방 치료실 고정과 묶음 */
  prefs?: Prefs | null; onPrefs?: (p: Prefs) => void;
}) {
  const set = <K extends keyof EndReport>(k: K, val: EndReport[K]) => onChange({ ...v, [k]: val });
  const heads = (rows: { name: string; bid?: boolean }[]) => rows.filter(r => r.name.trim()).reduce((n, r) => n + (r.bid ? 2 : 1), 0);
  const severe = v.incidents.filter(i => SEVERE_INCIDENTS.includes(i.kind)).length;
  // 한 항목만 그릴 때는 감춘 항목이라도 보여 준다(지난 보고 고치기).
  const show = (...keys: string[]) => (only ? keys.includes(only) : keys.some(k => !isHidden(config, k)));
  const L = (k: string) => itemLabel(config, k);
  const fbKinds = (["칭찬", "불만"] as const).filter(k => show(k === "칭찬" ? "praise" : "complaint"));
  const partGroup = PART_RX[part ?? ""] ?? config.rxGroups[0]?.name ?? "";
  const fixed = config.rxGroups.find(g => g.name === prefs?.rxFixed)?.name;

  /** 외래/입원(+BID). BID를 고르면 입원도 같이 체크된다. */
  const typeBoxes = (r: { type: PatientType; bid?: boolean }, put: (p: { type: PatientType; bid?: boolean }) => void, who: string, bid = false) => (
    <span className="inline-flex items-center gap-2">
      <Boxes label={`${who} 외래/입원`} tone="pink" options={PATIENT_TYPES} value={r.type}
        onChange={x => { const type = (x[0] ?? "") as PatientType; put(bid ? { type, bid: type === "입원" ? r.bid : false } : { type }); }} compact />
      {bid && (
        <label className="inline-flex cursor-pointer items-center gap-1 text-[14px] leading-none">
          <input type="checkbox" checked={!!r.bid} className={boxCls("pink")} aria-label={`${who} BID`}
            onChange={e => put(e.target.checked ? { bid: true, type: "입원" } : { bid: false, type: r.type })} />
          <span className={r.bid ? "font-semibold text-[#9B2C55]" : "text-[#3B5566]"}>BID</span>
        </label>
      )}
    </span>
  );

  /** 추가처방·토요외래: 첫 줄 환자·구분·묶음, 둘째 줄 치료항목. */
  const rxRows = (key: "extra" | "saturday", withType: boolean, minOne: boolean) => {
    const defGroup = (key === "extra" && fixed) || partGroup;
    return <Rows rows={v[key]} onChange={r => set(key, r)} blank={() => blankRx(defGroup)} minOne={minOne} addLabel={key === "extra" ? "추가처방 환자 추가" : "토요외래 환자 추가"}
      render={(r: RxRow, put) => {
        const group = config.rxGroups.find(g => g.name === r.group) ?? config.rxGroups.find(g => g.name === defGroup) ?? config.rxGroups[0];
        return (<>
          <Line>
            <input aria-label={`${L(key)} 환자명`} placeholder={NAME_HINT} value={r.name} onChange={e => put({ name: e.target.value })} className={nameCls} />
            {withType && typeBoxes(r, put, L(key), true)}
            <Sep />
            <div role="radiogroup" aria-label="치료 구분" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
              {config.rxGroups.map(g => (
                <button key={g.name} type="button" role="radio" aria-checked={group?.name === g.name}
                  onClick={() => put({ group: g.name, items: r.items.filter(x => x === OTHER || g.items.includes(x)) })}
                  className={`border-l border-[#C9D6DE] px-2.5 py-0.5 text-[13px] font-medium first:border-l-0 ${group?.name === g.name ? "bg-[#D6F0E0] text-[#1F6B43]" : "bg-white text-[#5B7180] hover:bg-[#EEF3F6]"}`}>
                  {g.name}
                </button>
              ))}
            </div>
            {key === "extra" && prefs && onPrefs && group && (<>
              <button type="button" aria-pressed={fixed === group.name} onClick={() => onPrefs({ ...prefs, rxFixed: fixed === group.name ? "" : group.name })}
                title={fixed === group.name ? "눌러서 고정 풀기" : `새 줄을 추가할 때 늘 「${group.name}」로 시작해요. 다시 접속해도 유지돼요`}
                className={`${smallBtn} ${fixed === group.name ? "border-[#0E6B78] bg-[#0E6B78] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]"}`}>
                {fixed === group.name ? "📌 고정됨" : "치료실 고정"}
              </button>
              <BundleButtons row={r} group={group} groups={config.rxGroups} prefs={prefs} onPrefs={onPrefs} apply={put} />
            </>)}
          </Line>
          <Line>
            <Boxes label={`${L(key)} 치료항목`} multiple options={[...(group?.items ?? []), OTHER]} value={r.items}
              onChange={items => put({ items, group: group?.name ?? "" })} etc={r.etc} onEtc={etc => put({ etc })} compact />
          </Line>
        </>);
      }} />;
  };

  return (
    <div>
      {show("am830") && (
        <Section no="2" title={L("am830")}>
          <Toggle label="08:30 환자 치료 여부" value={v.am830} options={["O", "X"] as const} onChange={x => set("am830", x)} />
        </Section>
      )}

      {show("missed") && (
        <Section no="3" title={L("missed")} count={`총 ${heads(v.missed)}명`}>
          <Rows rows={v.missed} minOne onChange={r => set("missed", r)} blank={() => ({ name: "", type: "" as PatientType, bid: false, reason: "", etc: "" })} addLabel="미실시 환자 추가"
            render={(r, put) => (<>
              <Line>
                <input aria-label="미실시 환자명" placeholder={NAME_HINT} value={r.name} onChange={e => put({ name: e.target.value })} className={nameCls} />
                {typeBoxes(r, put, "미실시 환자", true)}
              </Line>
              <Line>
                <Boxes label="미실시 사유" options={[...config.missedReasons, OTHER]} value={r.reason} onChange={x => put({ reason: x[0] ?? "" })}
                  etc={r.etc} onEtc={etc => put({ etc })} compact />
              </Line>
            </>)} />
        </Section>
      )}

      {show("extra") && <Section no="4" title={L("extra")} count={`총 ${rxHeads(v.extra, config)}명`}>{rxRows("extra", true, false)}</Section>}

      {show("d3", "tetrax") && (
        <Section no="5" title="업무자동화">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {show("d3") && <span className="inline-flex items-center gap-2 text-[15px] font-medium">3D <Stepper label="3D 건수" value={Number(v.d3) || 0} onChange={x => set("d3", x)} /></span>}
            {show("tetrax") && <span className="inline-flex items-center gap-2 text-[15px] font-medium">TETRAX <Stepper label="TETRAX 건수" value={Number(v.tetrax) || 0} onChange={x => set("tetrax", x)} /></span>}
          </div>
        </Section>
      )}

      {show("praise", "complaint") && (
        <Section no="6" title={fbKinds.map(k => L(k === "칭찬" ? "praise" : "complaint")).join(" / ")} count={`칭찬 ${v.feedback.filter(f => f.kind === "칭찬").length} · 불만 ${v.feedback.filter(f => f.kind === "불만").length}`}>
          <Rows rows={v.feedback} onChange={r => set("feedback", r)} blank={() => ({ name: "", kind: fbKinds[0], reason: "" })} addLabel="칭찬/불만 추가"
            render={(r, put) => (
              <Line>
                <input aria-label="칭찬/불만 환자명" placeholder={NAME_HINT} value={r.name} onChange={e => put({ name: e.target.value })} className={nameCls} />
                <Boxes label="칭찬/불만 구분" options={fbKinds} value={r.kind} chips={FEEDBACK_CHIPS} tone={r.kind === "불만" ? "red" : "green"}
                  onChange={x => put({ kind: (x[0] as "칭찬" | "불만") ?? r.kind })} compact />
                <input aria-label="칭찬/불만 간단 사유" placeholder="간단 사유" value={r.reason} onChange={e => put({ reason: e.target.value })} className={`${inputCls} min-w-48 flex-1 py-1`} />
              </Line>
            )} />
        </Section>
      )}

      {show("incident") && (
        <Section no="7" title={L("incident")} count={`총 ${v.incidents.length}건${severe ? ` · 위해 이상 ${severe}` : ""}`} tone={severe ? "alert" : undefined}>
          <Rows rows={v.incidents} onChange={r => set("incidents", r)} blank={() => ({ kind: INCIDENT_KINDS[0] as string, type: "" as PatientType, reported: false, items: [], etc: "", reason: "" })} addLabel="환자사건 추가"
            render={(r, put) => (<>
              <Line>
                <Boxes label="환자사건 구분" options={INCIDENT_KINDS} value={r.kind} tone={SEVERE_INCIDENTS.includes(r.kind) ? "red" : "green"}
                  onChange={x => put({ kind: x[0] ?? r.kind })} compact />
                <Sep />
                {typeBoxes(r, put, "환자사건")}
                <Sep />
                <label className="inline-flex items-center gap-1 text-[14px]">
                  <input type="checkbox" checked={r.reported} onChange={e => put({ reported: e.target.checked })} className={boxCls()} />보고서 작성
                </label>
              </Line>
              <Line>
                <Boxes label="환자사건 항목" multiple options={[...config.incidentItems, OTHER]} value={r.items} onChange={items => put({ items })}
                  etc={r.etc} onEtc={etc => put({ etc })} compact />
              </Line>
              <Line>
                <input aria-label="환자사건 간단 사유" placeholder="간단 사유" value={r.reason} onChange={e => put({ reason: e.target.value })} className={`${inputCls} w-full py-1`} />
              </Line>
            </>)} />
        </Section>
      )}

      {show("saturday") && (
        <Section no="8" title={L("saturday")} count={`총 ${rxHeads(v.saturday, config)}명`}>{rxRows("saturday", false, !!date && isSaturday(date))}</Section>
      )}

      {show("lunch") && (
        <Section no="9" title={L("lunch")} count={`총 ${v.lunch.filter(r => r.name.trim()).length}명`}>
          <Rows rows={v.lunch} onChange={r => set("lunch", r)} blank={() => ({ name: "", staff: false, type: "" as PatientType, items: [], etc: "" })} addLabel="점심 치료 환자 추가"
            render={(r, put) => (<>
              <Line>
                <input aria-label="점심 치료 환자명" placeholder={NAME_HINT} value={r.name} onChange={e => put({ name: e.target.value })} className={nameCls} />
                <label className="inline-flex items-center gap-1 text-[14px]">
                  <input type="checkbox" checked={r.staff} onChange={e => put({ staff: e.target.checked })} className={boxCls()} />교직원
                </label>
                {typeBoxes(r, put, "점심 치료 환자")}
              </Line>
              <Line>
                <Boxes label="점심 치료항목" multiple options={[...config.lunchItems, OTHER]} value={r.items} onChange={items => put({ items })}
                  etc={r.etc} onEtc={etc => put({ etc })} compact />
              </Line>
            </>)} />
        </Section>
      )}

      {show("consult", "experience") && (
        <Section no="10" title={L("consult")} count={`총 ${v.consults.filter(c => c.name.trim()).length}건${isHidden(config, "experience") ? "" : ` · 환자경험 ${v.consults.filter(c => c.name.trim() && c.always).length}`}`}>
          <Rows rows={v.consults} onChange={r => set("consults", r)} blank={() => ({ name: "", type: "" as PatientType, topics: [], etc: "", always: false })} addLabel="상담 추가"
            render={(r, put) => (<>
              <Line>
                <input aria-label="상담 환자명" placeholder={NAME_HINT} value={r.name} onChange={e => put({ name: e.target.value })} className={nameCls} />
                {typeBoxes(r, put, "상담 환자")}
                {(only === "experience" || !isHidden(config, "experience")) && (
                  <label className="inline-flex items-center gap-2 rounded-md bg-[#FBF3F6] px-2 py-0.5 text-[14px] font-medium text-[#8A1F44]">
                    환자경험 "항상 그랬다"를 설명함
                    <input type="checkbox" checked={r.always} onChange={e => put({ always: e.target.checked })} className={boxCls("pink", "h-[1cm] w-[1cm]")} />
                  </label>
                )}
              </Line>
              <Line>
                <Boxes label="상담내용" multiple options={[...config.consultTopics, OTHER]} value={r.topics} onChange={topics => put({ topics })}
                  etc={r.etc} onEtc={etc => put({ etc })} compact />
              </Line>
            </>)} />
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
