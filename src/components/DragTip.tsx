import { type RefObject, useEffect, useRef } from "react";

/** 표 안의 [data-tip] 에 커서를 대면 바로 뜨는 설명. 첫 줄은 이름, 다음 줄들은 덧붙임, 그 아래는 끄는 방법이다. 이름표마다 두지 않고 하나를 옮겨 쓴다. */
export default function DragTip({ box, help }: { box: RefObject<HTMLElement | null>; help: [string, string][] }) {
  const tip = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer = 0, on: Element | null = null;
    const hide = () => { window.clearTimeout(timer); on = null; tip.current?.classList.add("hidden"); };
    const over = (e: PointerEvent) => {
      const el = e.pointerType !== "touch" && !e.buttons && e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip]") : null;
      if (el === on) return;
      hide();
      if (!el || !box.current?.contains(el)) return;
      on = el;
      timer = window.setTimeout(() => {
        const t = tip.current, h = head.current;
        if (!t || !h || !el.isConnected) return;
        h.replaceChildren(...(el.dataset.tip ?? "").split("\n").map((s, i) => { const p = document.createElement("p"); p.textContent = s; p.className = i ? "text-[13px] text-white/80" : "text-[14px] font-semibold"; return p; }));
        t.classList.remove("hidden");
        const r = el.getBoundingClientRect(), y = r.bottom + 6 + t.offsetHeight > innerHeight ? r.top - 6 - t.offsetHeight : r.bottom + 6;
        t.style.left = `${Math.max(8, Math.min(r.left, innerWidth - t.offsetWidth - 8))}px`; t.style.top = `${Math.max(8, y)}px`;
      }, 250);
    };
    document.addEventListener("pointerover", over); document.addEventListener("pointerdown", hide, true); document.addEventListener("scroll", hide, true);
    return () => { hide(); document.removeEventListener("pointerover", over); document.removeEventListener("pointerdown", hide, true); document.removeEventListener("scroll", hide, true); };
  }, [box]);
  return (
    <div ref={tip} role="tooltip" data-xl="skip" className="pointer-events-none fixed z-50 hidden max-w-[320px] rounded-lg bg-[#10263A] px-3 py-2 text-white shadow-xl [word-break:keep-all]">
      <div ref={head} />
      <dl className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-1 border-t border-white/20 pt-1.5 text-[13px] leading-snug">
        {help.map(([k, v]) => <div key={k} className="contents"><dt className="whitespace-nowrap font-semibold text-[#FFD98A]">{k}</dt><dd>{v}</dd></div>)}
      </dl>
    </div>
  );
}
