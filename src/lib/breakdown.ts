import { type DayInput, INCIDENT_KINDS, MAIN_TX, OTHER, PATIENT_TYPES, itemTimes, headRows, lunchGroup, rxTimes, schedulePatients, tallyEnd, type Config } from "../domain";

/** 고르는 내용이 있는 항목의 「내용별」 나눔 기준. */
export type Dim = { key: string; label: string };
export const DIMS: Record<string, Dim[]> = {
  schedule: [{ key: "tx", label: "치료" }, { key: "type", label: "외래/입원" }],
  missed: [{ key: "reason", label: "미실시 사유" }, { key: "type", label: "외래/입원" }],
  extra: [{ key: "items", label: "치료항목" }, { key: "group", label: "치료 구분" }, { key: "type", label: "외래/입원" }],
  saturday: [{ key: "items", label: "치료항목" }, { key: "group", label: "치료 구분" }],
  incident: [{ key: "kind", label: "사건 구분" }, { key: "items", label: "사건 항목" }, { key: "type", label: "외래/입원" }, { key: "reported", label: "보고서 작성" }],
  praise: [{ key: "type", label: "칭찬/불만" }],
  complaint: [{ key: "type", label: "칭찬/불만" }],
  activity: [{ key: "kind", label: "긍정/부정" }],
  lunch: [{ key: "items", label: "치료항목" }, { key: "group", label: "치료 구분" }, { key: "type", label: "외래/입원" }, { key: "staff", label: "교직원" }],
  consult: [{ key: "topics", label: "상담내용" }, { key: "type", label: "외래/입원" }],
  experience: [{ key: "topics", label: "상담내용" }, { key: "type", label: "외래/입원" }],
};

const etcLabel = (etc: string) => (etc.trim() ? `기타 · ${etc.trim()}` : "기타");
/** 치료항목이 순위 목록에 나오는 이름 */
export const itemName = (it: string, etc: string, group: string) => (it === OTHER ? etcLabel(etc) : group ? `${it} (${group})` : it);
export const pick = (x: string, etc: string) => (x === OTHER ? etcLabel(etc) : x);
const typeOf = (t: string) => t || "구분 안 함";

/** 하루 한 사람의 보고에서 내용별 건수(명수). BID 는 두 명으로 센다. */
export function breakdown(day: DayInput, cfg: Config, item: string, dim: string): Map<string, number> {
  const out = new Map<string, number>();
  const add = (k: string, n = 1) => out.set(k, (out.get(k) ?? 0) + n);
  if (item === "schedule") {
    if (!day.start) return out;
    for (const p of schedulePatients(day.start, cfg.lunch)) {
      if (dim === "tx") for (const t of p.tx) add(t);
      else add(typeOf(p.type));
    }
    return out;
  }
  if (!day.end) return out;
  const e = tallyEnd(day.end);
  const named = <T extends { name: string }>(rows: T[]) => rows.filter(r => r.name.trim());
  switch (item) {
    case "missed":
      for (const r of named(e.missed)) { const n = r.bid ? 2 : 1; add(dim === "type" ? typeOf(r.type) : r.reason ? pick(r.reason, r.etc) : "사유 없음", n); }
      break;
    case "extra": case "saturday":
      for (const r of named(e[item])) {
        const n = rxTimes(r, cfg);
        if (!n && dim !== "items") continue;
        if (dim === "type") add(typeOf(r.type), n);
        else if (dim === "group") add(r.group || "구분 안 함", n);
        else if (!r.items.length) add("항목 안 고름", n);
        else for (const it of r.items) add(itemName(it, r.etc, r.group), itemTimes(r, it, cfg));
      }
      break;
    case "incident":
      for (const r of e.incidents) {
        if (!r.kind) continue;
        if (dim !== "items") add(dim === "type" ? typeOf(r.type) : dim === "reported" ? (r.reported ? "보고서 작성" : "보고서 안 씀") : r.kind);
        else if (!r.items.length) add("항목 안 고름");
        else for (const it of r.items) add(pick(it, r.etc));
      }
      break;
    case "praise": case "complaint":
      for (const r of named(e.feedback)) if (r.kind && (item === "praise") === (r.kind === "칭찬")) add(r.kind);
      break;
    case "activity":
      for (const r of e.activities) if (r.kind) add(r.kind);
      break;
    case "lunch":
      for (const r of dim === "items" ? named(e.lunch) : headRows(e.lunch)) {
        if (dim === "type") add(typeOf(r.type));
        else if (dim === "staff") add(r.staff ? "교직원" : "일반");
        else if (dim === "group") add(lunchGroup(r, cfg) || "구분 안 함");
        else if (!r.items.length) add("항목 안 고름");
        else { const g = lunchGroup(r, cfg); for (const it of r.items) add(itemName(it, r.etc, g)); }
      }
      break;
    case "consult": case "experience":
      for (const r of named(e.consults)) {
        if (item === "experience" && !r.always) continue;
        if (dim === "type") add(typeOf(r.type));
        else if (!r.topics.length) add("내용 안 고름");
        else for (const t of r.topics) add(pick(t, r.etc));
      }
      break;
  }
  return out;
}

/** 목록에 정해 둔 순서대로 먼저, 나머지는 많은 순. */
export function orderLabels(labels: string[], totals: Map<string, number>, cfg: Config, item: string, dim: string) {
  const known: string[] =
    dim === "tx" ? MAIN_TX : dim === "type" ? [...PATIENT_TYPES, "칭찬", "불만"] :
    dim === "reason" ? cfg.missedReasons : dim === "topics" ? cfg.consultTopics :
    dim === "group" ? cfg.rxGroups.map(g => g.name) :
    dim === "items" && (item === "extra" || item === "saturday" || item === "lunch") ? cfg.rxGroups.flatMap(g => g.items.map(i => `${i} (${g.name})`)) :
    dim === "kind" ? (item === "activity" ? ["긍정", "부정"] : [...INCIDENT_KINDS]) :
    dim === "items" && item === "incident" ? cfg.incidentItems : [];
  const rank = (l: string) => { const i = known.indexOf(l); return i < 0 ? 1e6 - (totals.get(l) ?? 0) : i; };
  return [...labels].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, "ko"));
}
