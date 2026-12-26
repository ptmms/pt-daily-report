import { useEffect, useRef } from "react";
import { MENU_LABEL, type Menu } from "../domain";
import ColorChart from "./ColorChart";

const light = (rgb: number[]) => { const [r, g, b] = rgb.map(c => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const BAR = light([0xef, 0xf5, 0xfa]);
/** 고른 색을 메뉴 글씨 색으로 쓴다. 옅은 색은 옅은 메뉴 바탕에서 읽히지 않으므로 같은 색을 읽힐 만큼만 진하게 한다. */
export function menuInk(hex: string) {
  let rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  while ((BAR + 0.05) / (light(rgb) + 0.05) < 3.5) rgb = rgb.map(c => Math.floor(c * 0.94));
  return `rgb(${rgb.join(" ")})`;
}

/** 위쪽 메뉴를 두 번 눌렀을 때 뜨는 글씨 색 고르기. 고르면 바로 저장되고, 바깥을 누르거나 Esc 를 치면 닫힌다. */
export default function MenuColor({ menu, color, left, top, onPick, onClose }: { menu: Menu; color: string; left: number; top: number; onPick: (c: string) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); }, esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", out); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [onClose]);
  return (
    <div ref={box} role="dialog" aria-label={`${MENU_LABEL[menu]} 메뉴 글씨 색`} tabIndex={-1} style={{ left: `clamp(8px, ${left}px, calc(100vw - 21rem))`, top }}
      className="fixed z-50 grid w-80 max-w-[calc(100vw-1rem)] gap-2.5 rounded-lg border border-[#C9D6DE] bg-white p-3 shadow-[0_12px_32px_rgb(16_38_58/0.25)] outline-none">
      <p className="text-[14px] font-semibold">「{MENU_LABEL[menu]}」 메뉴 글씨 색 <span className="font-normal text-[#7C93A2]">내 화면에만 적용돼요. 옅은 색은 읽기 쉽게 조금 진하게 보여요</span></p>
      <ColorChart value={color} onPick={onPick} />
      <div className="flex justify-between gap-2 text-[14px]">
        <button type="button" disabled={!color} onClick={() => onPick("")} className="rounded-md border border-[#C9D6DE] px-3 py-1 hover:border-[#0E6B78] disabled:opacity-45">색 없애기</button>
        <button type="button" onClick={onClose} className="rounded-md bg-[#0E6B78] px-4 py-1 font-semibold text-white hover:bg-[#0B5862]">닫기</button>
      </div>
    </div>
  );
}
