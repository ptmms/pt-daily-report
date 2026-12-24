import { type FormEvent, useState } from "react";
import type { JournalItem, JournalRepeat } from "../domain";
import { inputCls } from "./fields";

/** 색상(0~360)·채도·밝기(0~100)를 #rrggbb 로. */
function hex(h: number, s: number, l: number) {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); };
  return `#${f(0)}${f(8)}${f(4)}`;
}
const HUES = [0, 18, 35, 48, 75, 120, 155, 180, 200, 220, 255, 285, 320];
/** 모자이크 색상표: 첫 줄은 무채색, 아래는 색상(가로)과 밝기(세로). */
const MOSAIC = [HUES.map((_, i) => hex(0, 0, Math.round((i / (HUES.length - 1)) * 82))), ...[78, 66, 55, 45, 35, 25].map(l => HUES.map(h => hex(h, l > 60 ? 80 : 72, l)))];

/** 일지 항목의 이름·색·기본 반복을 고친다. 새 항목(id 가 빔)도 여기서 만든다. */
export default function JournalItemEditor({ item, names, onSave, onRemove, onClose }: {
  item: JournalItem; names: string[]; onSave: (it: JournalItem) => void; onRemove: () => void; onClose: () => void;
}) {
  const [it, setIt] = useState(item);
  const name = it.name.trim(), dup = names.includes(name);
  const save = (e: FormEvent) => { e.preventDefault(); if (name && !dup) onSave({ ...it, name }); };
  const btn = "rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1 text-[13px] hover:border-[#0E6B78]";
  return (
    <form onSubmit={save} onKeyDown={e => { if (e.key === "Escape") onClose(); }} aria-label={item.id ? `${item.name} 항목 고치기` : "새 항목 만들기"} className="grid gap-2 rounded-md border border-[#0E6B78] bg-[#F7FBFC] p-2.5">
      <div className="flex flex-wrap items-center gap-2 text-[14px]">
        <span aria-hidden className="h-7 w-7 rounded border border-[#C9D6DE]" style={{ background: it.color }} />
        <input autoFocus aria-label="항목 이름" placeholder="항목 이름" maxLength={20} value={it.name} onChange={e => setIt({ ...it, name: e.target.value })} className={`${inputCls} w-40 py-1 text-[14px]`} />
        <label className="inline-flex items-center gap-1.5 text-[13px] text-[#4C6373]">기본 반복
          <select value={it.repeat} onChange={e => setIt({ ...it, repeat: e.target.value as JournalRepeat })} className={`${inputCls} py-1 text-[13px]`}>
            <option value="">안 함</option><option value="week">매주</option><option value="month">매월</option><option value="year">매년</option>
          </select>
        </label>
        {dup && <span role="alert" className="text-[13px] text-[#A42A22]">같은 이름이 있어요</span>}
      </div>
      <div role="group" aria-label="색상표" className="grid w-full max-w-md gap-px overflow-hidden rounded border border-[#C9D6DE] bg-white p-px" style={{ gridTemplateColumns: `repeat(${HUES.length}, minmax(0, 1fr))` }}>
        {MOSAIC.flat().map((c, i) => {
          const on = c === it.color.toLowerCase();
          return <button key={i} type="button" aria-label={`색 ${c}`} aria-pressed={on} title={c} onClick={() => setIt({ ...it, color: c })} style={{ background: c }} className={`h-5 ${on ? "relative z-10 outline-3 outline-[#10263A]" : "hover:relative hover:z-10 hover:outline-2 hover:outline-white"}`} />;
        })}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button disabled={!name || dup} className="rounded-md bg-[#0E6B78] px-3 py-1 text-[13px] font-semibold text-white disabled:opacity-50">{item.id ? "항목 저장" : "항목 만들기"}</button>
        <button type="button" onClick={onClose} className={btn}>취소</button>
        {item.id && <button type="button" onClick={() => { if (confirm(`「${item.name}」 항목을 지울까요? 이 항목으로 적어 둔 일지는 회색으로 남아요.`)) onRemove(); }} className={`${btn} ml-auto text-[#A42A22]`}>항목 지우기</button>}
      </div>
    </form>
  );
}
