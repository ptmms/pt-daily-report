/** 색상(0~360)·채도·밝기(0~100)를 #rrggbb 로. */
function hex(h: number, s: number, l: number) {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); };
  return `#${f(0)}${f(8)}${f(4)}`;
}
const HUES = [0, 18, 35, 48, 75, 120, 155, 180, 200, 220, 255, 285, 320];
/** 모자이크 색상표: 첫 줄은 무채색, 아래는 색상(가로)과 밝기(세로). */
const MOSAIC = [HUES.map((_, i) => hex(0, 0, Math.round((i / (HUES.length - 1)) * 82))), ...[78, 66, 55, 45, 35, 25].map(l => HUES.map(h => hex(h, l > 60 ? 80 : 72, l)))];

/** 색상표. 팀장일지 항목과 직원 이름 색이 같이 쓴다. */
export default function ColorChart({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  return (
    <div role="group" aria-label="색상표" className="grid w-full max-w-md gap-px overflow-hidden rounded border border-[#C9D6DE] bg-white p-px" style={{ gridTemplateColumns: `repeat(${HUES.length}, minmax(0, 1fr))` }}>
      {MOSAIC.flat().map((c, i) => {
        const on = c === value.toLowerCase();
        return <button key={i} type="button" aria-label={`색 ${c}`} aria-pressed={on} title={c} onClick={() => onPick(c)} style={{ background: c }} className={`h-5 ${on ? "relative z-10 outline-3 outline-[#10263A]" : "hover:relative hover:z-10 hover:outline-2 hover:outline-white"}`} />;
      })}
    </div>
  );
}
