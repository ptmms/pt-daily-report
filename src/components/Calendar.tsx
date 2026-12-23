import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type DateRange, WEEKDAYS, addRange, datesBetween, inRanges, monthGrid, shiftBase, toggleDay } from "../domain";

const nav = "grid h-9 min-w-9 place-items-center rounded-md border border-[#C9D6DE] bg-white px-2.5 text-[15px] text-[#3B5566] hover:border-[#0E6B78]";
const dayColor = (i: number) => (i === 0 ? "text-[#C0392B]" : i === 6 ? "text-[#2D5596]" : "text-[#3B5566]");
const addMonths = (m: string, n: number) => {
  const t = Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1 + n;
  return `${String(Math.floor(t / 12)).padStart(4, "0")}-${String((t % 12) + 1).padStart(2, "0")}`;
};
const gap = (a: string, b: string) => Math.abs((Number(a.slice(0, 4)) - Number(b.slice(0, 4))) * 12 + Number(a.slice(5, 7)) - Number(b.slice(5, 7)));
const between = (a: string, b: string): DateRange => (a <= b ? { start: a, end: b } : { start: b, end: a });
const MORE = 3;

/**
 * 위아래로 끝없이 이어지는 달력(휴가, 팀장일지). 이번 달은 흰 바탕, 다른 달은 옅은 색 바탕이다.
 * 누르면 하루, 끌면 이어진 날, Ctrl 을 누른 채 누르거나 끌면 떨어진 날까지 더 고른다. 칸 안의 내용은 children 이 그린다.
 */
export default function Calendar({ month, onMonth, today, ranges, onSelect, onRange, children, extra }: {
  /** 지금 보고 있는 달. 스크롤하면 onMonth 로 알리고, 밖에서 바꾸면 그 달로 옮겨 간다. */
  month: string; onMonth: (m: string) => void; today: string;
  ranges: DateRange[]; onSelect: (ranges: DateRange[], date: string) => void;
  /** 그려진 날짜 범위. 이 범위의 자료를 읽으면 된다. */
  onRange: (from: string, to: string) => void;
  children: (date: string) => ReactNode; extra?: ReactNode;
}) {
  const [span, setSpan] = useState(() => ({ a: addMonths(month, -2), b: addMonths(month, 3) }));
  const [live, setLive] = useState<DateRange[] | null>(null);
  const box = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null);
  const seen = useRef(""), target = useRef<string | null>(month);
  // 위쪽에 달이 더해지거나 칸이 커져도 보던 주가 그 자리에 있게 한다.
  const anchor = useRef<{ week: string; top: number } | null>(null);
  const drag = useRef<{ from: string; to: string; add: boolean; moved: boolean; x: number; y: number } | null>(null);
  const moved = useRef(false);
  const latest = useRef({ ranges, onSelect });
  latest.current = { ranges, onSelect };
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const weeks = useMemo(() => {
    const days = datesBetween(monthGrid(span.a)[0], monthGrid(span.b).at(-1)!);
    return Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
  }, [span]);
  const first = weeks[0][0], last = weeks[weeks.length - 1][6];
  useEffect(() => { onRange(first, last); }, [first, last, onRange]);

  const row = (week: string) => box.current?.querySelector<HTMLElement>(`[data-week="${week}"]`);
  function goTo(m: string) {
    target.current = m; seen.current = m;
    if (m !== month) onMonth(m);
    setSpan(s => ({ a: addMonths(m, -2) < s.a ? addMonths(m, -2) : s.a, b: addMonths(m, 3) > s.b ? addMonths(m, 3) : s.b }));
    settle();
  }
  function settle() {
    const el = box.current;
    if (!el) return;
    if (target.current) {
      const r = row(monthGrid(target.current)[0]);
      if (!r) return;
      el.scrollTop = r.offsetTop - (head.current?.offsetHeight ?? 0);
      seen.current = target.current; target.current = null;
      note();
    } else if (anchor.current) {
      const r = row(anchor.current.week), d = r ? r.offsetTop - anchor.current.top : 0;
      if (d) { el.scrollTop += d; note(); }
    }
  }
  /** 맨 위에 보이는 주를 기억하고, 화면 가운데쯤에 있는 달을 돌려준다. */
  function note() {
    const el = box.current!, top = el.scrollTop + (head.current?.offsetHeight ?? 0), mid = top + el.clientHeight * 0.4;
    const rows = [...el.querySelectorAll<HTMLElement>("[data-week]")];
    const at = (y: number) => rows.find(r => r.offsetTop + r.offsetHeight > y) ?? rows[rows.length - 1];
    const t = at(top);
    anchor.current = { week: t.dataset.week!, top: t.offsetTop };
    return at(mid).dataset.month!;
  }
  useLayoutEffect(settle);
  useEffect(() => { if (month !== seen.current) goTo(month); }, [month]); // eslint-disable-line react-hooks/exhaustive-deps

  function onScroll() {
    const el = box.current!, m = note(), { a, b } = span;
    if (m !== seen.current) { seen.current = m; onMonth(m); }
    if (el.scrollTop < 500) setSpan(s => (s.a === a ? { ...s, a: addMonths(a, -MORE) } : s));
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 500) setSpan(s => (s.b === b ? { ...s, b: addMonths(b, MORE) } : s));
  }

  const dateAt = (x: number, y: number) => {
    const c = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-date]");
    return c && box.current?.contains(c) ? c.dataset.date! : null;
  };
  const dragged = (g: { from: string; to: string; add: boolean }) => (g.add ? addRange(latest.current.ranges, between(g.from, g.to)) : [between(g.from, g.to)]);
  /** 마우스로 끌기. 위아래 끝에 가져가면 달력이 따라 움직인다. 손가락은 스크롤에 쓰므로 누르기만 받는다. */
  function down(e: ReactPointerEvent) {
    moved.current = false;
    const from = (e.target as Element).closest<HTMLElement>("[data-date]")?.dataset.date;
    if (e.pointerType === "touch" || e.button !== 0 || !from) return;
    stop.current?.();
    const g = { from, to: from, add: e.ctrlKey || e.metaKey, moved: false, x: e.clientX, y: e.clientY };
    drag.current = g;
    const follow = () => {
      const d = dateAt(g.x, g.y);
      if (!d || d === g.to) return;
      g.to = d; g.moved = true; setLive(dragged(g));
    };
    const move = (ev: PointerEvent) => { g.x = ev.clientX; g.y = ev.clientY; follow(); };
    let frame = 0;
    const tick = () => {
      const el = box.current;
      if (el && g.moved) {
        const r = el.getBoundingClientRect(), top = r.top + (head.current?.offsetHeight ?? 0);
        const v = g.y < top + 28 ? -9 : g.y > r.bottom - 28 ? 9 : 0;
        if (v) { el.scrollTop += v; g.x = Math.min(Math.max(g.x, r.left + 4), r.left + el.clientWidth - 4); const y = g.y; g.y = Math.min(Math.max(y, top + 4), r.bottom - 20); follow(); g.y = y; }
      }
      frame = requestAnimationFrame(tick);
    };
    const end = (keep: boolean) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel);
      cancelAnimationFrame(frame); drag.current = null; stop.current = null; setLive(null);
      if (keep && g.moved) { moved.current = true; latest.current.onSelect(dragged(g), g.from); }
    };
    const up = () => end(true), cancel = () => end(false);
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", cancel);
    frame = requestAnimationFrame(tick);
    stop.current = cancel;
  }

  const shown = live ?? ranges, thisMonth = today.slice(0, 7);
  return (
    <section aria-label="달력" className="min-w-0 rounded-lg bg-white p-4 shadow-[0_0_0_1px_#DCE5EA] sm:p-5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" aria-label="이전 달" onClick={() => goTo(shiftBase("month", `${month}-01`, -1).slice(0, 7))} className={nav}>‹</button>
        <h2 aria-live="polite" className="min-w-36 text-center text-[21px] font-bold tabular-nums tracking-[-0.02em]">{Number(month.slice(0, 4))}년 {Number(month.slice(5))}월</h2>
        <button type="button" aria-label="다음 달" onClick={() => goTo(shiftBase("month", `${month}-01`, 1).slice(0, 7))} className={nav}>›</button>
        <button type="button" onClick={() => goTo(thisMonth)} className={nav}>이번 달</button>
        <span className="text-[14px] text-[#7C93A2]">끌거나 Ctrl 을 누른 채 누르면 여러 날</span>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-[14px] text-[#5B7180]">{extra}</div>
      </div>
      <div ref={box} onScroll={onScroll} className="relative h-[clamp(28rem,72vh,54rem)] overflow-auto border border-[#DCE5EA] [overflow-anchor:none]">
        <div ref={head} className="sticky top-0 z-10 grid min-w-[42rem] grid-cols-7 bg-[#F7FAFB] shadow-[0_1px_0_#DCE5EA]">
          {WEEKDAYS.map((w, i) => <div key={w} className={`py-1.5 text-center text-[14px] font-semibold ${dayColor(i)}`}>{w}</div>)}
        </div>
        <div className="min-w-[42rem] select-none" onPointerDown={down} onClickCapture={e => { if (moved.current) { moved.current = false; e.stopPropagation(); } }}>
          {weeks.map(week => (
            <div key={week[0]} data-week={week[0]} data-month={week[6].slice(0, 7)} className="grid grid-cols-7">
              {week.map((d, i) => {
                const far = gap(d, today), on = inRanges(shown, d), now = d === today, begins = d.endsWith("-01");
                const tone = !far ? "bg-white hover:bg-[#F4F9FA]" : far % 2 ? "bg-[#EDF2F9] hover:bg-[#E3EBF5]" : "bg-[#F7F2E8] hover:bg-[#F1EADB]";
                return (
                  // 칸 전체를 눌러도 되고, 키보드로는 날짜 숫자 버튼을 쓴다.
                  <div key={d} data-date={d} onClick={e => onSelect(e.ctrlKey || e.metaKey ? toggleDay(ranges, d) : [{ start: d, end: d }], d)}
                    className={`flex min-h-[6.5rem] min-w-0 cursor-pointer flex-col gap-1 border-b border-r border-[#DFE7EC] p-1.5 ${on ? "bg-[#D5ECEF] shadow-[inset_0_0_0_2px_#0E6B78]" : tone}`}>
                    <button type="button" aria-label={`${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 (${WEEKDAYS[i]}) 고르기`} aria-pressed={on} aria-current={now ? "date" : undefined}
                      className={`grid h-7 min-w-7 place-items-center self-start rounded-full px-1 text-[15px] font-semibold tabular-nums ${now ? "bg-[#0E6B78] text-white" : dayColor(i)}`}>{begins ? `${Number(d.slice(5, 7))}월 1일` : Number(d.slice(8))}</button>
                    <div>{children(d)}</div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
