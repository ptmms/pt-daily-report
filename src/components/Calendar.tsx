import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type DateRange, WEEKDAYS, addRange, inRanges, monthWeeks, shiftBase, toggleDay } from "../domain";

const nav = "grid h-9 min-w-9 place-items-center rounded-md border border-[#C9D6DE] bg-white px-2.5 text-[15px] text-[#3B5566] hover:border-[#0E6B78]";
const dayColor = (i: number) => (i === 0 ? "text-[#C0392B]" : i === 6 ? "text-[#2D5596]" : "text-[#3B5566]");
const addMonths = (m: string, n: number) => {
  const t = Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1 + n;
  return `${String(Math.floor(t / 12)).padStart(4, "0")}-${String((t % 12) + 1).padStart(2, "0")}`;
};
const gap = (a: string, b: string) => Math.abs((Number(a.slice(0, 4)) - Number(b.slice(0, 4))) * 12 + Number(a.slice(5, 7)) - Number(b.slice(5, 7)));
const between = (a: string, b: string): DateRange => (a <= b ? { start: a, end: b } : { start: b, end: a });
const MORE = 3;
/** 요일 줄 높이. 달 하나가 나머지 높이를 꽉 채운다. */
const HEAD = 32;

/**
 * 위아래로 끝없이 이어지는 달력(휴가, 팀장일지). 화면에 남은 높이에 맞춰 한 달이 한눈에 들어온다. 칸이 넘치면 칸 안에서만 스크롤한다.
 * 달마다 제목을 달아 떼어 놓고, 이번 달은 흰 바탕, 다른 달은 옅은 색 바탕이다.
 * 누르면 하루, 끌면 이어진 날, Ctrl 을 누른 채 누르거나 끌면 떨어진 날까지 더 고른다. 칸 안의 내용은 children 이 그린다.
 * 내용에 data-entry(id) 를 붙이면 끌어서 다른 날로 옮기고, Ctrl 을 누른 채 놓으면 복사한다(onMove).
 */
export default function Calendar({ month, onMonth, today, ranges, onSelect, onRange, onMove, preview, holiday, children, extra, weekdayInTitle }: {
  /** 요일을 맨 위 줄 대신 달마다의 제목 줄(「1월 2027년」)에 적어, 그만큼 날짜 칸을 높인다(휴가). */
  weekdayInTitle?: boolean;
  /** 지금 보고 있는 달. 스크롤하면 onMonth 로 알리고, 밖에서 바꾸면 그 달로 옮겨 간다. */
  month: string; onMonth: (m: string) => void; today: string;
  ranges: DateRange[]; onSelect: (ranges: DateRange[], date: string) => void;
  /** 그려진 날짜 범위. 이 범위의 자료를 읽으면 된다. */
  onRange: (from: string, to: string) => void;
  onMove?: (id: number, from: string, to: string, copy: boolean) => void;
  /** 끄는 동안 놓일 자리로 칠할 날짜들. 없으면 가리킨 날 하루. */
  preview?: (id: number, from: string, to: string) => DateRange[];
  /** 공휴일 이름. 있으면 날짜를 빨갛게 하고 옆에 이름을 적는다. */
  holiday?: (date: string) => string | undefined;
  children: (date: string) => ReactNode; extra?: ReactNode;
}) {
  const [span, setSpan] = useState(() => ({ a: addMonths(month, -2), b: addMonths(month, 3) }));
  const [live, setLive] = useState<DateRange[] | null>(null);
  const [drop, setDrop] = useState<{ ranges: DateRange[]; copy: boolean } | null>(null);
  const top = weekdayInTitle ? 0 : HEAD;
  const box = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null);
  const seen = useRef(""), target = useRef<string | null>(month);
  // 위쪽에 달이 더해지거나 칸이 커져도 보던 주가 그 자리에 있게 한다.
  const anchor = useRef<{ week: string; top: number } | null>(null);
  const moved = useRef(false);
  const latest = useRef({ ranges, onSelect, onMove, preview });
  latest.current = { ranges, onSelect, onMove, preview };
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const [height, setHeight] = useState(480);
  useLayoutEffect(() => {
    // 달력 위에 무엇이 얼마나 있든, 달력 끝이 화면 아래 끝에 맞게 한다.
    const measure = () => { if (box.current) setHeight(Math.round(Math.min(960, Math.max(380, window.innerHeight - box.current.getBoundingClientRect().top - window.scrollY - (weekdayInTitle ? 16 : 28))))); };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(document.body);
    window.addEventListener("resize", measure);
    return () => { seen.disconnect(); window.removeEventListener("resize", measure); };
  }, [weekdayInTitle]);

  // 화면, 달력, 날짜 칸이 따로 스크롤된다. 넘치는 칸 위에서는 칸만 움직이고, 끝에 닿아도 달력으로 넘기지 않는다.
  useEffect(() => {
    const el = box.current!;
    const cell = (e: Event) => { const c = (e.target as Element).closest<HTMLElement>("[data-scroll]"); return c && c.scrollHeight > c.clientHeight + 1 ? c : null; };
    const wheel = (e: WheelEvent) => {
      const c = !e.ctrlKey && e.deltaY ? cell(e) : null;
      if (c && (e.deltaY < 0 ? c.scrollTop <= 0 : c.scrollTop + c.clientHeight >= c.scrollHeight - 1)) e.preventDefault();
    };
    const touch = (e: TouchEvent) => { const c = cell(e); if (c) c.style.overscrollBehavior = "contain"; };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("touchstart", touch, { passive: true });
    return () => { el.removeEventListener("wheel", wheel); el.removeEventListener("touchstart", touch); };
  }, []);

  const months = useMemo(() => {
    const out: { m: string; weeks: (string | null)[][] }[] = [];
    for (let m = span.a; m <= span.b; m = addMonths(m, 1)) out.push({ m, weeks: monthWeeks(m) });
    return out;
  }, [span]);
  const first = `${span.a}-01`, last = months[months.length - 1].weeks.flat().filter(Boolean).at(-1)!;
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
      const r = el.querySelector<HTMLElement>(`[data-block="${target.current}"]`);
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
  /** 마우스를 따라가며 가리킨 날이 바뀔 때마다 알린다. 위아래 끝에 가져가면 달력이 따라 움직인다. */
  function track(e: ReactPointerEvent, h: { over: (date: string) => void; at?: (ev: { x: number; y: number }) => void; key?: (ctrl: boolean) => void; done: (keep: boolean) => void }) {
    stop.current?.();
    const x0 = e.clientX, y0 = e.clientY;
    let x = x0, y = y0, on = false, frame = 0;
    const look = (px: number, py: number) => { const d = dateAt(px, py); if (d) h.over(d); };
    const move = (ev: PointerEvent) => {
      x = ev.clientX; y = ev.clientY;
      if (!on && Math.hypot(x - x0, y - y0) < 5) return;
      on = true; h.key?.(ev.ctrlKey || ev.metaKey); h.at?.({ x, y }); look(x, y);
    };
    const tick = () => {
      const el = box.current;
      if (el && on) {
        const r = el.getBoundingClientRect(), top = r.top + (head.current?.offsetHeight ?? 0), v = y < top + 28 ? -9 : y > r.bottom - 28 ? 9 : 0;
        if (v) { el.scrollTop += v; look(Math.min(Math.max(x, r.left + 4), r.left + el.clientWidth - 4), Math.min(Math.max(y, top + 4), r.bottom - 20)); }
      }
      frame = requestAnimationFrame(tick);
    };
    const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") cancel(); else if (on) h.key?.(ev.ctrlKey || ev.metaKey); };
    const end = (keep: boolean) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key); window.removeEventListener("keyup", key);
      cancelAnimationFrame(frame); stop.current = null; h.done(keep && on);
    };
    const up = () => end(true), cancel = () => end(false);
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key); window.addEventListener("keyup", key);
    frame = requestAnimationFrame(tick);
    stop.current = cancel;
  }
  /** 손가락은 스크롤에 쓰므로 누르기만 받는다. */
  function down(e: ReactPointerEvent) {
    moved.current = false;
    const at = e.target as Element, from = at.closest<HTMLElement>("[data-date]")?.dataset.date;
    if (e.pointerType === "touch" || e.button !== 0 || !from) return;
    const entry = latest.current.onMove ? at.closest<HTMLElement>("[data-entry]") : null;
    if (entry) carry(e, entry, from); else choose(e, from);
  }
  /** 빈 곳에서 끌면 날짜를 고른다. */
  function choose(e: ReactPointerEvent, from: string) {
    const add = e.ctrlKey || e.metaKey;
    let to = from, any = false;
    const picked = () => (add ? addRange(latest.current.ranges, between(from, to)) : [between(from, to)]);
    track(e, {
      over: d => { if (d !== to) { to = d; any = true; setLive(picked()); } },
      done: keep => { setLive(null); if (keep && any) { moved.current = true; latest.current.onSelect(picked(), from); } },
    });
  }
  /** 내용을 끌면 다른 날로 옮기거나(Ctrl) 복사한다. */
  function carry(e: ReactPointerEvent, el: HTMLElement, from: string) {
    const id = Number(el.dataset.entry), wide = el.offsetWidth;
    let to = from, copy = e.ctrlKey || e.metaKey, ghost: HTMLElement | null = null;
    const show = () => {
      setDrop(to === from ? null : { ranges: latest.current.preview?.(id, from, to) ?? [{ start: to, end: to }], copy });
      if (ghost) ghost.dataset.mode = copy ? "복사" : "옮기기";
    };
    track(e, {
      at: p => {
        if (!ghost) {
          ghost = document.createElement("div"); ghost.className = "drag-ghost"; ghost.style.width = `${wide + 56}px`;
          ghost.append(el.cloneNode(true)); document.body.append(ghost); show();
        }
        ghost.style.transform = `translate(${p.x + 12}px, ${p.y + 10}px)`;
      },
      key: c => { if (c !== copy) { copy = c; show(); } },
      over: d => { if (d !== to) { to = d; show(); } },
      done: keep => {
        ghost?.remove(); setDrop(null);
        if (!keep) return;
        moved.current = true;
        if (to !== from) latest.current.onMove?.(id, from, to, copy);
      },
    });
  }

  const tip = onMove ? "빈 곳을 끌거나 Ctrl+누르기: 여러 날 · 내용 끌기: 옮기기 · Ctrl+내용 끌기: 복사" : "끌거나 Ctrl 을 누른 채 누르면 여러 날";
  const shown = live ?? ranges, thisMonth = today.slice(0, 7);
  return (
    <section aria-label="달력" className="min-w-0 rounded-lg bg-white p-3 shadow-[0_0_0_1px_#DCE5EA] sm:p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button type="button" aria-label="이전 달" onClick={() => goTo(shiftBase("month", `${month}-01`, -1).slice(0, 7))} className={nav}>‹</button>
        <h2 aria-live="polite" className="min-w-36 text-center text-[21px] font-bold tabular-nums tracking-[-0.02em]">{Number(month.slice(0, 4))}년 {Number(month.slice(5))}월</h2>
        <button type="button" aria-label="다음 달" onClick={() => goTo(shiftBase("month", `${month}-01`, 1).slice(0, 7))} className={nav}>›</button>
        <button type="button" onClick={() => goTo(thisMonth)} className={nav}>이번 달</button>
        <span title={tip} className="min-w-0 flex-1 basis-40 truncate text-[14px] text-[#7C93A2]">{tip}</span>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-[14px] text-[#5B7180]">{extra}</div>
      </div>
      <div ref={box} onScroll={onScroll} style={{ height }} className="@container relative overflow-auto overscroll-contain border border-[#DCE5EA] bg-[#DDE6EB] [overflow-anchor:none]">
        {!weekdayInTitle && <div ref={head} className="sticky top-0 z-10 grid min-w-[42rem] grid-cols-7 border-x-8 border-[#F7FAFB] bg-[#F7FAFB] shadow-[0_1px_0_#DCE5EA]">
          {WEEKDAYS.map((w, i) => <div key={w} style={{ height: HEAD }} className={`grid place-items-center text-[14px] font-semibold ${dayColor(i)}`}>{w}</div>)}
        </div>}
        <div className="min-w-[42rem] select-none px-2" onPointerDown={down} onClickCapture={e => { if (moved.current) { moved.current = false; e.stopPropagation(); } }}>
          {months.map(({ m, weeks }) => {
            const far = gap(m, today);
            const tone = !far ? "bg-white" : far % 2 ? "bg-[#EDF2F9]" : "bg-[#F7F2E8]", hover = !far ? "hover:bg-[#F4F9FA]" : far % 2 ? "hover:bg-[#E3EBF5]" : "hover:bg-[#F1EADB]";
            return (
              <div key={m} data-block={m} role="group" aria-label={`${Number(m.slice(0, 4))}년 ${Number(m.slice(5))}월`} style={{ height: height - top - 2 }} className="py-1">
                <div className={`flex h-full flex-col overflow-hidden rounded-lg border shadow-[0_2px_6px_rgb(16_38_58/0.10)] ${tone} ${far ? "border-[#C3D0D8]" : "border-[#0E6B78]"}`}>
                  {weekdayInTitle ? <div title={far ? undefined : "이번 달"} className={`grid shrink-0 grid-cols-7 items-center ${far ? "bg-[#4C6373]" : "bg-[#0E6B78]"} text-white`}>
                    {WEEKDAYS.map((w, i) => (
                      <div key={w} className={`flex min-w-0 items-baseline py-0.5 ${i ? "" : "gap-1.5 pl-3"}`}>
                        {!i && <><b className="shrink-0 text-[17px] tracking-[-0.02em]">{Number(m.slice(5))}월</b><span className="shrink-0 text-[14px] opacity-85 @max-4xl:hidden">{Number(m.slice(0, 4))}년</span></>}
                        <span className={`flex-1 text-center text-[14px] font-semibold ${i === 0 ? "text-[#FFC9C2]" : i === 6 ? "text-[#CFE0FF]" : ""}`}>{w}</span>
                      </div>
                    ))}
                  </div> : <p className={`flex shrink-0 items-baseline gap-2 px-3 py-0.5 ${far ? "bg-[#4C6373]" : "bg-[#0E6B78]"} text-white`}>
                    <b className="text-[17px] tracking-[-0.02em]">{Number(m.slice(5))}월</b><span className="text-[14px] opacity-85">{Number(m.slice(0, 4))}년{!far && " · 이번 달"}</span>
                  </p>}
                  {weeks.map((week, w) => (
                    <div key={w} data-week={`${m}.${w}`} data-month={m} className="grid min-h-0 flex-1 grid-cols-7 grid-rows-[minmax(0,1fr)]">
                      {week.map((d, i) => {
                        if (!d) return <div key={i} aria-hidden className="border-b border-r border-[#DFE7EC] bg-[rgb(16_38_58/0.035)]" />;
                        const off = holiday?.(d), on = inRanges(shown, d), now = d === today, land = drop && inRanges(drop.ranges, d);
                        return (
                          // 칸 전체를 눌러도 되고, 키보드로는 날짜 숫자 버튼을 쓴다.
                          <div key={d} data-date={d} onClick={e => onSelect(e.ctrlKey || e.metaKey ? toggleDay(ranges, d) : [{ start: d, end: d }], d)}
                            className={`flex min-h-0 min-w-0 cursor-pointer flex-col gap-0.5 border-b border-r border-[#DFE7EC] p-1 ${land ? (drop.copy ? "bg-[#DDF3E3] shadow-[inset_0_0_0_2px_#2E9E5B]" : "bg-[#FFF0CC] shadow-[inset_0_0_0_2px_#D9962B]") : on ? "bg-[#D5ECEF] shadow-[inset_0_0_0_2px_#0E6B78]" : hover}`}>
                            <div className="flex min-w-0 shrink-0 items-center gap-1">
                            <button type="button" aria-label={`${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 (${WEEKDAYS[i]})${off ? ` ${off}` : ""} 고르기`} aria-pressed={on} aria-current={now ? "date" : undefined}
                              className={`grid h-6 min-w-6 shrink-0 place-items-center rounded-full px-1 text-[14px] font-semibold tabular-nums ${now ? "bg-[#0E6B78] text-white" : off ? dayColor(0) : dayColor(i)}`}>{Number(d.slice(8))}</button>
                            {off && <span title={off} className="truncate text-[12px] font-medium text-[#C0392B]">{off}</span>}
                            </div>
                            <div data-scroll className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">{children(d)}</div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
