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
      if (keep && on) { dragged.current = true; if (now.join() !== saved.join()) onSave(now); }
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
