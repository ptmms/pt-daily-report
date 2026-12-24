// 구글 캘린더 등으로 가져갈 수 있는 .ics 파일을 만든다. 모든 일정은 종일 일정이다.
import type { JournalRepeat } from "../domain";

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const ymd = (d: string) => d.replaceAll("-", "");
const nextDay = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};

/** 반복 일지를 RRULE 로. 시작일의 날짜(며칠)와 요일, 달을 그대로 따른다. */
export function rruleFor(repeat: JournalRepeat, date: string, until: string | null): string | undefined {
  if (!repeat) return undefined;
  const day = Number(date.slice(8, 10)), month = Number(date.slice(5, 7));
  const parts = repeat === "week" ? ["FREQ=WEEKLY"] : repeat === "month" ? ["FREQ=MONTHLY", `BYMONTHDAY=${day}`] : ["FREQ=YEARLY", `BYMONTH=${month}`, `BYMONTHDAY=${day}`];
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
