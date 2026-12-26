// 인수인계: 시작 전 보고에 적은 환자를 시간순으로 모아 표와 텍스트로 만든다.
import { type Config, MAIN_TX, type Patient, type StartReport, makeSlots } from "../domain";

/** t 의 i 번째 환자 */
export type HandRow = { t: string; i: number; p: Patient; equip: string };

/** 시간표에 보이는 환자 모두. 휴가·반차로 쉬는 시간의 환자도 넘겨줄 사람이라 넣는다. 닫은 점심시간은 뺀다. */
export const handRows = (s: StartReport, cfg: Config): HandRow[] =>
  makeSlots(s.interval, cfg.lunch).flatMap(({ time, part }) => part === "lunch" && !s.lunchOn ? [] : (s.slots[time] ?? []).flatMap((p, i) =>
    p.name.trim() ? [{ t: time, i, p, equip: cfg.equipment.find(e => e.id === p.equip)?.name ?? "" }] : []));

export const clock = (t: string) => t.replace(/^0/, "");
/** 「9:00 / 홍길동 / 외래 / NDT / 장비」. 체크하거나 적은 것만 넣는다. */
export const handLine = ({ t, p, equip }: HandRow) =>
  [clock(t), p.name.trim(), p.type, ...MAIN_TX.filter(x => p.tx.includes(x)), equip && "장비", p.missed && "미실시", p.memo?.trim()].filter(Boolean).join(" / ");
export const handText = (title: string, rows: HandRow[]) => [`인수인계 · ${title}`, "", ...rows.map(handLine)].join("\n");

/** 메모가 바뀌었는지 견주는 값 */
export const memoSig = (s: StartReport) => Object.entries(s.slots).sort(([a], [b]) => a.localeCompare(b)).flatMap(([t, l]) => l.flatMap(p => (p.memo?.trim() ? [[t, p.name.trim(), p.memo.trim()]] : [])));
