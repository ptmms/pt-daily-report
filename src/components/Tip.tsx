import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

const W = 320;
/** 제목에 마우스를 대거나(터치는 누르거나) 초점을 두면 설명이 뜬다. 표 안에서도 잘리지 않게 화면 맨 위 층에 그린다. inner: 안에 버튼이 있어 초점을 따로 받지 않을 때. */
export default function Tip({ text, children, inner, className = "" }: { text?: string; children: ReactNode; inner?: boolean; className?: string }) {
  const id = useId(), ref = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  useEffect(() => {
    if (!at) return;
    const off = () => setAt(null), key = (e: KeyboardEvent) => { if (e.key === "Escape") setAt(null); }, out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setAt(null); };
    window.addEventListener("scroll", off, true); window.addEventListener("resize", off); document.addEventListener("keydown", key); document.addEventListener("pointerdown", out);
    return () => { window.removeEventListener("scroll", off, true); window.removeEventListener("resize", off); document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", out); };
  }, [at]);
  if (!text) return <>{children}</>;
  const show = () => {
    const r = ref.current!.getBoundingClientRect(), left = Math.max(8, Math.min(r.left, window.innerWidth - Math.min(W, window.innerWidth - 16) - 8));
    setAt(window.innerHeight - r.bottom > 160 ? { left, top: r.bottom + 6 } : { left, bottom: window.innerHeight - r.top + 6 });
  };
  return (
    <span ref={ref} data-tip="" tabIndex={inner ? undefined : 0} aria-describedby={at ? id : undefined} className={`cursor-help rounded-sm ${className}`}
      onPointerEnter={e => { if (e.pointerType === "mouse") show(); }} onPointerLeave={e => { if (e.pointerType === "mouse") setAt(null); }}
      onPointerUp={e => { if (e.pointerType !== "mouse" && !inner) show(); }} onFocus={e => { if (e.target.matches(":focus-visible")) show(); }} onBlur={() => setAt(null)}>
      {children}
      {at && createPortal(<span id={id} role="tooltip" style={{ ...at, maxWidth: `min(${W}px, calc(100vw - 16px))` }} className="pointer-events-none fixed z-[70] whitespace-pre-line rounded-md bg-[#10263A] px-3 py-2 text-left text-[14px] font-normal leading-relaxed text-white shadow-xl [word-break:keep-all]">{text}</span>, document.body)}
    </span>
  );
}
