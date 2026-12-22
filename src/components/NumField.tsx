import { useEffect, useState } from "react";
import { inputCls } from "./fields";

const round = (n: number) => Math.round(n * 10) / 10;

/** 점수 입력. −, 소수점을 적는 중에도 글자가 사라지지 않고, ▲▼ 로 step 씩 바꾼다. */
export default function NumField({ value, onChange, label, step = 0.1 }: { value: number; onChange: (n: number) => void; label: string; step?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { if (Number(text) !== value) setText(String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const bump = (d: number) => { const n = round((Number(text) || 0) + d); setText(String(n)); onChange(n); };
  return (
    <span className="inline-flex items-stretch overflow-hidden rounded-md border border-[#C9D6DE] bg-white">
      <button type="button" aria-label={`${label} ${step} 빼기`} onClick={() => bump(-step)} className="w-8 text-[#3B5566] hover:bg-[#EEF3F6]">▼</button>
      <input aria-label={label} inputMode="decimal" value={text}
        onChange={e => {
          const t = e.target.value.replace(/[−–]/g, "-").replace(/[^\d.-]/g, "");
          setText(t);
          if (t !== "" && t !== "-" && t !== "." && !t.endsWith(".") && !Number.isNaN(Number(t))) onChange(round(Number(t)));
        }}
        onBlur={() => { const n = Number(text); const v = Number.isNaN(n) ? 0 : round(n); setText(String(v)); onChange(v); }}
        onKeyDown={e => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); bump(e.key === "ArrowUp" ? step : -step); } }}
        className={`${inputCls} w-20 rounded-none border-0 border-x text-right tabular-nums`} />
      <button type="button" aria-label={`${label} ${step} 더하기`} onClick={() => bump(step)} className="w-8 text-[#3B5566] hover:bg-[#EEF3F6]">▲</button>
    </span>
  );
}
