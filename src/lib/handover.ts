// 인수인계: 시작 전 보고에 적은 환자를 시간순으로 모아 표와 텍스트로 만든다.
import { type Config, MAIN_TX, type Patient, type StartReport, makeSlots } from "../domain";

/** t 의 i 번째 환자 */
export type HandRow = { t: string; i: number; p: Patient; equip: string };

/** 시간표에 보이는 환자 모두. 휴가·반차로 쉬는 시간의 환자도 넘겨줄 사람이라 넣는다. 닫은 점심시간은 뺀다. */
export const handRows = (s: StartReport, cfg: Config): HandRow[] =>
  makeSlots(s.interval, cfg.lunch).flatMap(({ time, part }) => part === "lunch" && !s.lunchOn ? [] : (s.slots[time] ?? []).flatMap((p, i) =>
    p.name.trim() ? [{ t: time, i, p, equip: cfg.equipment.find(e => e.id === p.equip)?.name ?? "" }] : []));

export const clock = (t: string) => t.replace(/^0/, "");
/** 한 줄의 칸들: 시간, 이름, 외래·입원, 치료마다 한 칸, 장비 이름, 미실시, 메모. 아무도 쓰지 않은 칸은 모든 줄에서 뺀다. */
export function handCells(rows: HandRow[]): string[][] {
  const all = rows.map(({ t, p, equip }) => [clock(t), p.name.trim(), p.type, ...MAIN_TX.map(x => (p.tx.includes(x) ? x : "")), equip, p.missed ? "미실시" : "", (p.memo ?? "").trim().replace(/\s+/g, " ")]);
  const used = (all[0] ?? []).map((_, i) => all.some(l => l[i]));
  return all.map(l => l.filter((_, i) => used[i]));
}
/** 글자 너비. 한글과 ☆ 같은 기호는 두 칸이다(고정폭 글꼴 기준). */
const wide = (s: string) => [...s].reduce((n, c) => n + (/[\u1100-\u115f\u2460-\u27bf\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60\uffe0-\uffe6]/.test(c) || c.length > 1 ? 2 : 1), 0);
const GAP = "   /   ";
/** 「9:00   /   홍길동   /   외래   /   NDT   /   TTS(전)」. 체크하거나 적은 것만 넣고, 칸마다 왼쪽을 맞춘다. 빈 칸은 자리만 비운다. */
export function handText(title: string, rows: HandRow[]) {
  const cells = handCells(rows), width = (cells[0] ?? []).map((_, i) => Math.max(...cells.map(l => wide(l[i]))));
  return [`인수인계 · ${title}`, "", ...cells.map(l => l.map((c, i) => (i ? (c ? GAP : " ".repeat(GAP.length)) : "") + c + " ".repeat(width[i] - wide(c))).join("").trimEnd())].join("\n");
}

/** 비식별: 이름의 가운데를 * 로 가린다. 김길동 → 김*동, 김철 → 김*. 뒤에 붙은 ☆ 같은 표시는 그대로 둔다. */
export const maskName = (name: string) => name.trim().replace(/([가-힣])\s+(?=[가-힣])/g, "$1").replace(/[가-힣]{2,}|[A-Za-z]{2,}/g, w => (w.length === 2 ? `${w[0]}*` : w[0] + "*".repeat(w.length - 2) + w[w.length - 1]));
/** 모든 줄의 이름을 가린다. 메모에 적힌 이 환자들의 이름도 함께 가린다. */
export function maskRows(rows: HandRow[]): HandRow[] {
  const names = [...new Set(rows.flatMap(r => { const n = r.p.name.trim(); return [n, ...(n.match(/[가-힣]{2,}|[A-Za-z]{2,}/g) ?? [])]; }))].filter(n => n.length > 1).sort((a, b) => b.length - a.length);
  const memo = (t: string | undefined) => t && names.reduce((s, n) => s.replaceAll(n, maskName(n)), t);
  return rows.map(r => ({ ...r, p: { ...r.p, name: maskName(r.p.name), memo: memo(r.p.memo) } }));
}

/** 메모가 바뀌었는지 견주는 값 */
export const memoSig = (s: StartReport) => Object.entries(s.slots).sort(([a], [b]) => a.localeCompare(b)).flatMap(([t, l]) => l.flatMap(p => (p.memo?.trim() ? [[t, p.name.trim(), p.memo.trim()]] : [])));
