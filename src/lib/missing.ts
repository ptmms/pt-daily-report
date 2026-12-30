import { type Config, type EndReport, OTHER, isHidden, itemLabel } from "../domain";

export type Missing = { /** EndReportForm 의 칸 id(end-…) */ at: string; text: string; /** 몇 번째 줄 */ row?: number; /** 처음 덜 적은 칸 */ need?: Need };
/** type 외래·입원, pick 색 띠의 고르기, kind 긍정·부정, etc 「기타」 내용, text 글 칸 */
export type Need = "kind" | "type" | "pick" | "etc" | "text";

/**
 * 마감 보고에서 덜 적은 곳. 08:30 치료를 안 골랐거나, 이름은 적었는데 나머지를 안 고른 줄이다.
 * 감춘 항목은 보지 않는다. 환자상담의 「환자경험」은 안 골라도 되고, 골랐으면 상담내용이 없어도 된다.
 */
export function missingItems(v: EndReport, cfg: Config): Missing[] {
  const out: Missing[] = [], shown = (...k: string[]) => k.some(x => !isHidden(cfg, x));
  const add = (at: string, label: string, name: string, row: number, lack: [string | false, Need][]) => {
    const l = lack.filter(x => x[0]);
    if (l.length) out.push({ at, text: `${label}: ${name.trim() || "이름 없음"} (${l.map(x => x[0]).join(", ")})`, row, need: l[0][1] });
  };
  /** 고른 것이 없거나, 「기타」만 고르고 내용을 안 적었다 */
  const empty = (picked: string[], etc: string) => !picked.length || (picked.length === 1 && picked[0] === OTHER && !etc.trim());
  const need = (picked: string[]): Need => (picked.length ? "etc" : "pick");
  const named = <T extends { name: string }>(rows: T[]) => rows.map((r, i) => [r, i] as const).filter(([r]) => r.name.trim());
  const type = (ok: unknown): [string | false, Need] => [!ok && "외래·입원", "type"];
  if (shown("am830") && !v.am830) out.push({ at: "am830", text: `${itemLabel(cfg, "am830")} (O, X 선택)` });
  if (shown("missed")) for (const [r, i] of named(v.missed)) { const p = r.reason ? [r.reason] : []; add("missed", itemLabel(cfg, "missed"), r.name, i, [type(r.type), [empty(p, r.etc) && "사유", need(p)]]); }
  if (shown("lunch")) for (const [r, i] of named(v.lunch)) add("lunch", itemLabel(cfg, "lunch"), r.name, i, [type(r.type || r.staff), [empty(r.items, r.etc) && "치료항목", need(r.items)]]);
  if (shown("saturday")) for (const [r, i] of named(v.saturday)) add("saturday", itemLabel(cfg, "saturday"), r.name, i, [[empty(r.items, r.etc) && "치료항목", need(r.items)]]);
  if (shown("extra")) for (const [r, i] of named(v.extra)) add("extra", itemLabel(cfg, "extra"), r.name, i, [type(r.type), [empty(r.items, r.etc) && "치료항목", need(r.items)]]);
  if (shown("consult", "experience")) for (const [r, i] of named(v.consults)) add("consult", itemLabel(cfg, "consult"), r.name, i, [type(r.type), [!r.always && empty(r.topics, r.etc) && "상담내용", need(r.topics)]]);
  if (shown("praise", "complaint")) for (const [r, i] of named(v.feedback)) add("feedback", r.kind || "칭찬/불만", r.name, i, [[!r.kind && "구분", "kind"], type(r.type), [!r.reason.trim() && "간단사유", "text"]]);
  // 환자사건은 이름 칸이 따로 없고 「환자이름(병실), 간단내용」에 함께 적는다.
  if (shown("incident")) v.incidents.forEach((r, i) => { if (r.reason.trim() || r.type || r.items.length)
    add("incident", itemLabel(cfg, "incident"), r.reason.trim().slice(0, 20), i, [[!r.kind && "구분", "kind"], type(r.type), [empty(r.items, r.etc) && "사유", need(r.items)], [!r.reason.trim() && "환자이름·간단내용", "text"]]); });
  if (shown("activity")) v.activities.forEach((r, i) => { if (r.kind || r.reason.trim()) add("activity", itemLabel(cfg, "activity"), r.kind || r.reason.trim().slice(0, 20), i, [[!r.kind && "긍정·부정", "kind"], [!r.reason.trim() && "사유", "text"]]); });
  return out;
}

const SELECT: Record<Need, string> = { kind: '[role="group"][aria-label$=" 구분"] input', type: '[role="group"][aria-label$="외래/입원"] input', pick: "[data-pick] input", etc: '[aria-label$="기타 내용"]', text: 'textarea, [aria-label$="간단사유"], [aria-label="기타 활동 사유"]' };
/** 덜 적은 바로 그 줄의 그 칸으로 간다. */
export function goMissing(m: Missing) {
  const box = document.getElementById(`end-${m.at}`), row = m.row === undefined ? box : box?.querySelector<HTMLElement>(`[data-row="${m.row}"]`) ?? box;
  if (!row) return;
  row.scrollIntoView({ block: "center", behavior: "smooth" });
  (row.querySelector<HTMLElement>(m.need ? SELECT[m.need] : "button, input") ?? row.querySelector<HTMLElement>("input, button"))?.focus({ preventScroll: true });
  // 어느 줄인지 잠깐 테두리로 알린다.
  row.animate?.([{ boxShadow: "0 0 0 3px #E0563F" }, { boxShadow: "0 0 0 3px #E0563F", offset: 0.75 }, { boxShadow: "0 0 0 3px transparent" }], { duration: 2600 });
}
