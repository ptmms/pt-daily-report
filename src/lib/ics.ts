// 구글 캘린더 등으로 가져갈 수 있는 .ics 파일을 만든다. 모든 일정은 종일 일정이다.
import { type JournalRepeat, nthOf } from "../domain";

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const ymd = (d: string) => d.replaceAll("-", "");
const nextDay = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};

/** 반복 일지를 RRULE 로. 29~31일은 그 날짜가 없는 달이면 그달 마지막 날로 한다(journalOn 과 같게). */
export function rruleFor(repeat: JournalRepeat, date: string, until: string | null): string | undefined {
  if (!repeat) return undefined;
  const day = Number(date.slice(8, 10)), month = Number(date.slice(5, 7));
  const md = day <= 28 ? `BYMONTHDAY=${day}` : `BYMONTHDAY=${Array.from({ length: day - 27 }, (_, i) => 28 + i).join(",")};BYSETPOS=-1`;
  // 몇째 무슨 요일. 다섯째는 journalOn 처럼 그달 마지막으로 한다.
  const wd = `BYDAY=${nthOf(date) > 4 ? -1 : nthOf(date)}${["SU", "MO", "TU", "WE", "TH", "FR", "SA"][new Date(`${date}T00:00:00Z`).getUTCDay()]}`;
  const parts = repeat === "week" ? ["FREQ=WEEKLY"] : repeat.startsWith("month") ? ["FREQ=MONTHLY", repeat === "monthw" ? wd : md] : ["FREQ=YEARLY", `BYMONTH=${month}`, repeat === "yearw" ? wd : md];
  if (until) parts.push(`UNTIL=${ymd(until)}`);
  return parts.join(";");
}

export type IcsEvent = { uid: string; date: string; summary: string; description?: string; rrule?: string };

export function buildIcs(events: IcsEvent[], stamp = new Date()): string {
  const dt = stamp.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//pt-daily-report//KO", "CALSCALE:GREGORIAN"];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.uid}@pt-daily-report`, `DTSTAMP:${dt}`, `DTSTART;VALUE=DATE:${ymd(e.date)}`, `DTEND;VALUE=DATE:${ymd(nextDay(e.date))}`, `SUMMARY:${esc(e.summary)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    if (e.rrule) lines.push(`RRULE:${e.rrule}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

/** 구글 캘린더의 「일정 만들기」 화면을 내용이 채워진 채로 여는 주소. 저장은 구글 화면에서 누른다. */
export function googleAddUrl(e: IcsEvent): string {
  const q = new URLSearchParams({ action: "TEMPLATE", text: e.summary, dates: `${ymd(e.date)}/${ymd(nextDay(e.date))}` });
  // 주소가 너무 길면 열리지 않으므로 긴 내용은 줄인다.
  if (e.description) q.set("details", e.description.slice(0, 800));
  if (e.rrule) q.set("recur", `RRULE:${e.rrule}`);
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** 만든 내용을 파일로 내려받는다. */
export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
