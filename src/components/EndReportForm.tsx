import {
  type Config, type EndReport, INCIDENT_KINDS, OTHER, PART_RX, PATIENT_TYPES, type PatientType, type RxRow, SEVERE_INCIDENTS,
  blankRx, isHidden, isSaturday, itemLabel,
} from "../domain";
import { Boxes, Line, ListEditor, Rows, Section, Sep, Stepper, Toggle, boxCls, inputCls } from "./fields";

const NAME_HINT = "환자명 예: 홍*동";
const nameCls = `${inputCls} w-32 py-1`;
const FEEDBACK_CHIPS = {
  칭찬: "border-[#B5E2C6] bg-[#EAF7EF] has-[:checked]:bg-[#CDEFD9]",
  불만: "border-[#F1C2BC] bg-[#FDEEEC] has-[:checked]:bg-[#F8D3CE]",
};

/** 마감 보고 입력. only 를 주면 그 항목 하나만 그린다(현황판 펼침 편집). */
export default function EndReportForm({ value: v, onChange, config, only, date, part }: {
  value: EndReport; onChange: (v: EndReport) => void; config: Config; only?: string; date?: string; part?: string;
}) {
  const set = <K extends keyof EndReport>(k: K, val: EndReport[K]) => onChange({ ...v, [k]: val });
  const heads = (rows: { name: string; bid?: boolean }[]) => rows.filter(r => r.name.trim()).reduce((n, r) => n + (r.bid ? 2 : 1), 0);
  const severe = v.incidents.filter(i => SEVERE_INCIDENTS.includes(i.kind)).length;
  // 한 항목만 그릴 때는 감춘 항목이라도 보여 준다(지난 보고 고치기).
  const show = (...keys: string[]) => (only ? keys.includes(only) : keys.some(k => !isHidden(config, k)));
  const L = (k: string) => itemLabel(config, k);
  const fbKinds = (["칭찬", "불만"] as const).filter(k => show(k === "칭찬" ? "praise" : "complaint"));
  const defGroup = PART_RX[part ?? ""] ?? config.rxGroups[0]?.name ?? "";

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
  const rxRows = (key: "extra" | "saturday", withType: boolean, minOne: boolean) => (
    <Rows rows={v[key]} onChange={r => set(key, r)} blank={() => blankRx(defGroup)} minOne={minOne} addLabel={key === "extra" ? "추가처방 환자 추가" : "토요외래 환자 추가"}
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
          </Line>
          <Line>
            <Boxes label={`${L(key)} 치료항목`} multiple options={[...(group?.items ?? []), OTHER]} value={r.items}
              onChange={items => put({ items, group: group?.name ?? "" })} etc={r.etc} onEtc={etc => put({ etc })} compact />
          </Line>
        </>);
      }} />
  );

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

      {show("extra") && <Section no="4" title={L("extra")} count={`총 ${heads(v.extra)}명`}>{rxRows("extra", true, false)}</Section>}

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
          <Rows rows={v.incidents} onChange={r => set("incidents", r)} blank={() => ({ kind: "아차사고", type: "" as PatientType, reported: false, reason: "" })} addLabel="환자사건 추가"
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
                <input aria-label="환자사건 간단 사유" placeholder="간단 사유" value={r.reason} onChange={e => put({ reason: e.target.value })} className={`${inputCls} w-full py-1`} />
              </Line>
            </>)} />
        </Section>
      )}

      {show("saturday") && (
        <Section no="8" title={L("saturday")} count={`총 ${heads(v.saturday)}명`}>{rxRows("saturday", false, !!date && isSaturday(date))}</Section>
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
