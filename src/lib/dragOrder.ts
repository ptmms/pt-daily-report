import { type MouseEvent, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";

/** key 를 to 자리로 옮긴 새 순서 */
export function moveTo<T>(list: T[], key: T, to: T): T[] {
  const after = list.indexOf(key) < list.indexOf(to), next = list.filter(k => k !== key);
  next.splice(next.indexOf(to) + (after ? 1 : 0), 0, key);
  return next;
}

/** 버튼 줄(위쪽 메뉴, 일지 항목)을 끌어서 순서를 바꾼다. 줄에 box 를, 버튼마다 bind(key) 를 붙인다. */
export function useDragOrder<T extends string>(saved: T[], onSave: (order: T[]) => void) {
  const [moving, setMoving] = useState<{ key: T; order: T[] } | null>(null);
  const ref = useRef<HTMLElement | null>(null), stop = useRef<(() => void) | null>(null), dragged = useRef(false);
  // 끈 뒤에 바로 오는 누르기 하나만 막는다. 오지 않으면 잊어서, 다음 누르기를 막지 않는다.
  const forget = () => { window.setTimeout(() => { dragged.current = false; }, 0); };
  useEffect(() => () => stop.current?.(), []);
  function down(e: ReactPointerEvent, key: T) {
    dragged.current = false;
    if (e.button !== 0) return;
    stop.current?.();
    const x0 = e.clientX, y0 = e.clientY;
    let now = saved, on = false;
    const move = (ev: PointerEvent) => {
      if (!on && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return;
      if (!on) { on = true; setMoving({ key, order: now }); }
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-order]"), k = el?.dataset.order as T | undefined;
      if (!el || !k || k === key || !ref.current?.contains(el)) return;
      // 폭이 다른 버튼끼리 자리가 떨리지 않게, 같은 줄에서는 가운데를 넘었을 때만 바꾼다.
      const r = el.getBoundingClientRect(), half = r.left + r.width / 2, me = ref.current.querySelector(`[data-order="${CSS.escape(key)}"]`)?.getBoundingClientRect();
      const other = !!me && Math.abs(me.top - r.top) > 5;
      if (other || (now.indexOf(key) < now.indexOf(k) ? ev.clientX > half : ev.clientX < half)) { now = moveTo(now, key, k); setMoving({ key, order: now }); }
    };
    const end = (keep: boolean) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel);
      stop.current = null; setMoving(null);
      if (keep && on) { dragged.current = true; forget(); if (now.join() !== saved.join()) onSave(now); }
    };
    const up = () => end(true), cancel = () => end(false);
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", cancel);
    stop.current = cancel;
  }
  return {
    order: moving?.order ?? saved, movingKey: moving?.key,
    box: {
      ref: (el: HTMLElement | null) => { ref.current = el; },
      // 끌어서 옮긴 뒤 손을 떼는 것은 누른 것이 아니다.
      onClickCapture: (e: MouseEvent) => { if (dragged.current) { dragged.current = false; e.preventDefault(); e.stopPropagation(); } },
    },
    bind: (key: T) => ({ "data-order": key, onPointerDown: (e: ReactPointerEvent) => down(e, key) }),
  };
}

/**
 * 여러 줄로 놓인 버튼(일지 항목)을 끌어서 줄 안팎으로 옮긴다. 끄는 동안 맨 아래에 빈 줄이 하나 생기고, 거기 놓으면 줄이 늘어난다(max 줄까지).
 * 전체에 box, 줄에 row(i), 버튼에 bind(key) 를 붙인다. 상자 밖에 놓으면 자리는 그대로 두고 onOut 에 놓은 곳을 알린다.
 */
export function useRowDrag<T extends string>(saved: T[][], onSave: (rows: T[][]) => void, max: number, onOut?: (key: T, at: Element) => void) {
  const [moving, setMoving] = useState<{ key: T; rows: T[][] } | null>(null);
  const box = useRef<HTMLElement | null>(null), stop = useRef<(() => void) | null>(null), dragged = useRef(false);
  const forget = () => { window.setTimeout(() => { dragged.current = false; }, 0); };
  useEffect(() => () => stop.current?.(), []);
  function down(e: ReactPointerEvent, key: T) {
    dragged.current = false;
    if (e.button !== 0) return;
    stop.current?.();
    const x0 = e.clientX, y0 = e.clientY;
    let now = saved, on = false, ghost: HTMLElement | null = null;
    const chip = e.currentTarget as HTMLElement;
    const put = (row: number, at: number) => {
      const next = now.map(r => r.filter(k => k !== key));
      next[row].splice(at, 0, key);
      if (JSON.stringify(next) !== JSON.stringify(now)) { now = next; setMoving({ key, rows: now }); }
    };
    const move = (ev: PointerEvent) => {
      if (!on) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return;
        on = true;
        if (now.length < max) now = [...now, []];
        setMoving({ key, rows: now });
      }
      if (onOut) {
        // 상자 밖으로도 끌 수 있으면 손끝에 그림을 붙여 준다.
        if (!ghost) { ghost = document.createElement("div"); ghost.className = "drag-ghost"; ghost.append(chip.cloneNode(true)); document.body.append(ghost); }
        ghost.style.transform = `translate(${ev.clientX + 10}px, ${ev.clientY + 8}px)`;
      }
      const el = document.elementFromPoint(ev.clientX, ev.clientY), line = el?.closest<HTMLElement>("[data-line]");
      if (!line || !box.current?.contains(line)) return;
      const row = Number(line.dataset.line), over = el!.closest<HTMLElement>("[data-chip]")?.dataset.chip as T | undefined;
      if (over === key) return;
      const rest = now[row].filter(k => k !== key);
      if (!over) { if (!now[row].includes(key)) put(row, rest.length); return; }
      // 폭이 다른 버튼끼리 떨리지 않게 가운데를 넘었을 때만 앞뒤를 바꾼다.
      const r = el!.closest("[data-chip]")!.getBoundingClientRect();
      put(row, rest.indexOf(over) + (ev.clientX > r.left + r.width / 2 ? 1 : 0));
    };
    const end = (keep: boolean, ev?: PointerEvent) => {
      ghost?.remove();
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel);
      stop.current = null; setMoving(null);
      if (!keep || !on) return;
      dragged.current = true; forget();
      const at = ev && onOut ? document.elementFromPoint(ev.clientX, ev.clientY) : null;
      if (at && !box.current?.contains(at)) { dragged.current = false; onOut!(key, at); return; }
      const rows = now.filter(r => r.length);
      if (JSON.stringify(rows) !== JSON.stringify(saved)) onSave(rows);
    };
    const up = (ev: PointerEvent) => end(true, ev), cancel = () => end(false);
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", cancel);
    stop.current = cancel;
  }
  return {
    rows: moving?.rows ?? saved, movingKey: moving?.key,
    box: {
      ref: (el: HTMLElement | null) => { box.current = el; },
      onClickCapture: (e: MouseEvent) => { if (dragged.current) { dragged.current = false; e.preventDefault(); e.stopPropagation(); } },
    },
    row: (i: number) => ({ "data-line": i }),
    bind: (key: T) => ({ "data-chip": key, onPointerDown: (e: ReactPointerEvent) => down(e, key) }),
  };
}

/**
 * 세로로 쌓인 줄(팀장일지 목록)을 손잡이를 끌어서 위아래로 바꾼다.
 * 줄에 row(key) 를, 손잡이에 handle(key) 를 붙인다. 끝나면 onSave 에 새 순서를 넘긴다.
 */
export function useListOrder<T extends string | number>(saved: T[], onSave: (order: T[]) => void) {
  const [moving, setMoving] = useState<{ key: T; order: T[] } | null>(null);
  const box = useRef<HTMLElement | null>(null), stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  function down(e: ReactPointerEvent, key: T) {
    if (e.button !== 0) return;
    e.preventDefault();
    stop.current?.();
    let now = saved;
    setMoving({ key, order: now });
    const move = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-lorder]");
      if (!el || !box.current?.contains(el)) return;
      const target = now.find(x => String(x) === el.dataset.lorder);
      if (target === undefined || target === key) return;
      // 가운데 선을 넘었을 때만 자리를 바꿔, 줄이 떨리지 않게 한다.
      const r = el.getBoundingClientRect(), mid = r.top + r.height / 2;
      const downward = now.indexOf(key) < now.indexOf(target);
      if (downward ? ev.clientY > mid : ev.clientY < mid) { now = moveTo(now, key, target); setMoving({ key, order: now }); }
    };
    const end = (keep: boolean) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel);
      stop.current = null; setMoving(null);
      if (keep && now.join() !== saved.join()) onSave(now);
    };
    const up = () => end(true), cancel = () => end(false);
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", cancel);
    stop.current = cancel;
  }
  return {
    order: moving?.order ?? saved,
    movingKey: moving?.key,
    box: { ref: (el: HTMLElement | null) => { box.current = el; } },
    row: (key: T) => ({ "data-lorder": String(key) }),
    handle: (key: T) => ({ onPointerDown: (e: ReactPointerEvent) => down(e, key) }),
  };
}
