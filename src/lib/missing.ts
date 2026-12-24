import { type Config, type EndReport, OTHER, isHidden, itemLabel } from "../domain";

export type Missing = { /** EndReportForm 의 칸 id(end-…) */ at: string; text: string };

/**
 * 마감 보고에서 덜 적은 곳. 08:30 치료를 안 골랐거나, 이름은 적었는데 나머지를 안 고른 줄이다.
 * 감춘 항목은 보지 않는다. 환자상담의 「환자경험」은 안 골라도 되고, 골랐으면 상담내용이 없어도 된다.
 */
export function missingItems(v: EndReport, cfg: Config): Missing[] {
  const out: Missing[] = [], shown = (...k: string[]) => k.some(x => !isHidden(cfg, x));
  const add = (at: string, label: string, name: string, lack: (string | false)[]) => {
    const l = lack.filter(Boolean);
    if (l.length) out.push({ at, text: `${label}: ${name.trim() || "이름 없음"} (${l.join(", ")})` });
  };
  /** 고른 것이 없거나, 「기타」만 고르고 내용을 안 적었다 */
  const empty = (picked: string[], etc: string) => !picked.length || (picked.length === 1 && picked[0] === OTHER && !etc.trim());
  const named = <T extends { name: string }>(rows: T[]) => rows.filter(r => r.name.trim());
  if (shown("am830") && !v.am830) out.push({ at: "am830", text: `${itemLabel(cfg, "am830")} (O, X 선택)` });
  if (shown("missed")) for (const r of named(v.missed)) add("missed", itemLabel(cfg, "missed"), r.name, [!r.type && "외래·입원", empty(r.reason ? [r.reason] : [], r.etc) && "사유"]);
  if (shown("lunch")) for (const r of named(v.lunch)) add("lunch", itemLabel(cfg, "lunch"), r.name, [!r.type && !r.staff && "외래·입원", empty(r.items, r.etc) && "치료항목"]);
  if (shown("saturday")) for (const r of named(v.saturday)) add("saturday", itemLabel(cfg, "saturday"), r.name, [empty(r.items, r.etc) && "치료항목"]);
  if (shown("extra")) for (const r of named(v.extra)) add("extra", itemLabel(cfg, "extra"), r.name, [!r.type && "외래·입원", empty(r.items, r.etc) && "치료항목"]);
  if (shown("consult", "experience")) for (const r of named(v.consults)) add("consult", itemLabel(cfg, "consult"), r.name, [!r.type && "외래·입원", !r.always && empty(r.topics, r.etc) && "상담내용"]);
  if (shown("praise", "complaint")) for (const r of named(v.feedback)) add("feedback", r.kind, r.name, [!r.reason.trim() && "간단 사유"]);
  // 환자사건은 이름 칸이 따로 없고 「환자이름(병실), 간단내용」에 함께 적는다.
  if (shown("incident")) for (const r of v.incidents) if (r.reason.trim() || r.type || r.items.length)
    add("incident", itemLabel(cfg, "incident"), r.reason.trim().slice(0, 20), [!r.reason.trim() && "환자이름·간단내용", !r.type && "외래·입원", empty(r.items, r.etc) && "사유"]);
  return out;
}
