import { createContext, useContext, useId, type ReactNode } from "react";
import { OTHER } from "../domain";

export const SURE = "정말로 삭제하겠습니까?";
/** 그 안의 줄 「삭제」를 대신 맡는다(현황판: 되묻고, 지운 것을 바로 저장). 없으면 묻지 않고 칸에서만 지운다(일일 보고). */
export const AskDelete = createContext<((go: () => void) => void) | null>(null);
export function useSure() { const hand = useContext(AskDelete); return (go: () => void) => (hand ? hand(go) : go()); }

/** 휴가와 반차 칸의 옅은 빗금. 전체스케줄과 현황판이 같이 쓴다. */
export const OFF = "bg-[repeating-linear-gradient(135deg,#FFF4DC_0_8px,#FFFAEE_8px_16px)]";
export const inputCls =
  "min-w-0 rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1.5 text-[15px] outline-none focus:border-[#0E6B78] focus:ring-2 focus:ring-[#0E6B78]/20 disabled:bg-[#F5F8FA]";

/** 한 항목. 넓은 화면에서는 제목이 왼쪽, 입력이 오른쪽에 붙어 세로 길이를 줄인다. */
export function Section({ id, no, title, count, after, children, tone }: { id?: string; no?: string; title: string; count?: string; /** 수 바로 뒤에 놓을 것 */ after?: ReactNode; children: ReactNode; tone?: "alert" }) {
  return (
    <section id={id} className="scroll-mt-24 grid gap-2 border-t border-[#E3EAEE] py-2.5 first:border-t-0 lg:grid-cols-[8.5rem_minmax(0,1fr)] lg:gap-3">
      <div className="flex items-baseline gap-2 lg:flex-col lg:gap-1 lg:pt-1.5">
        <h3 className="text-[15px] font-semibold tracking-[-0.01em]">
          {no && <span className="mr-1.5 tabular-nums text-[#7C93A2]">{no}</span>}{title}
        </h3>
        {count && (
          <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold tabular-nums max-lg:ml-auto ${tone === "alert" ? "bg-[#FDECEA] text-[#A42A22]" : "bg-[#E3F0F2] text-[#0B5862]"}`}>{count}</span>
        )}
        {after}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export function Stepper({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <div className="inline-flex items-stretch overflow-hidden rounded-md border border-[#C9D6DE] bg-white">
      <button type="button" aria-label={`${label} 하나 빼기`} onClick={() => onChange(Math.max(0, value - 1))} className="w-9 bg-[#FFF3F0] text-lg font-bold text-[#98463A] hover:bg-[#FBE0D9]">−</button>
      <input
        aria-label={label} inputMode="numeric" value={value}
        onChange={e => onChange(Math.max(0, Number(e.target.value.replace(/\D/g, "")) || 0))}
        className="w-12 border-x border-[#C9D6DE] py-1 text-center text-[16px] font-semibold tabular-nums outline-none focus:bg-[#F2F8F9]"
      />
      <button type="button" aria-label={`${label} 하나 더하기`} onClick={() => onChange(value + 1)} className="w-9 bg-[#F0FAF3] text-lg font-bold text-[#2B6E48] hover:bg-[#DCF2E4]">+</button>
      <span className="grid place-items-center border-l border-[#C9D6DE] bg-[#F5F8FA] px-2 text-sm text-[#5B7180]">건</span>
    </div>
  );
}

export function Toggle<T extends string>({ value, options, onChange, label }: { value: T; options: readonly T[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE] bg-white">
      {options.map(o => (
        <button key={o} type="button" role="radio" aria-checked={value === o} data-nav onClick={() => onChange(value === o ? ("" as T) : o)}
          className={`min-w-12 px-3 py-1.5 text-[15px] font-semibold ${value === o ? "bg-[#0E6B78] text-white" : "text-[#3B5566] hover:bg-[#EEF3F6]"} border-l border-[#C9D6DE] first:border-l-0`}>
          {o}
        </button>
      ))}
    </div>
  );
}

const OX = {
  O: ["border-[#CFE3D7] bg-white text-[#6B9A80] hover:bg-[#F3FAF5]", "border-[#5FB585] bg-[#E3F5EA] text-[#17683C]"],
  X: ["border-[#EBD3CE] bg-white text-[#B98479] hover:bg-[#FDF6F4]", "border-[#DD8A7C] bg-[#FCE8E4] text-[#A8372A]"],
} as const;
/** 눈에 잘 띄어야 하는 O·X. 얇은 테두리에 고른 쪽만 옅은 색(O 녹색, X 붉은색)으로 채운다. */
export function OxPick({ value, onChange, label }: { value: "O" | "X" | ""; onChange: (v: "O" | "X" | "") => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-3 py-0.5">
      {(["O", "X"] as const).map(o => (
        <button key={o} type="button" role="radio" aria-checked={value === o} data-nav onClick={() => onChange(value === o ? "" : o)}
          className={`h-10 w-20 rounded-md border text-[20px] font-extrabold leading-none transition-colors ${OX[o][value === o ? 1 : 0]}`}>{o}</button>
      ))}
    </div>
  );
}

export type Tone = "pink" | "green" | "red";
const TONE: Record<Tone, { accent: string; on: string; chip: string }> = {
  pink: { accent: "soft-pink", on: "font-medium text-[#A9446B]", chip: "" },
  green: { accent: "soft-green", on: "font-medium text-[#2F7D55]", chip: "" },
  red: { accent: "soft-red", on: "font-medium text-[#B0483D]", chip: "" },
};
/** 체크 칸 하나. 입원/외래는 옅은 분홍, 나머지는 옅은 녹색. 색과 체크 표시는 styles.css 의 .soft-box. */
export const boxCls = (tone: Tone = "green", size = "h-[17px] w-[17px]") => `soft-box ${size} shrink-0 cursor-pointer ${TONE[tone].accent}`;

const PICK = {
  amber: ["#FFF9EA", "#EFD9A6", "#7A5200"], blue: ["#EFF6FF", "#C3D9F5", "#2C5A94"], green: ["#F0FAF3", "#BFE3CB", "#2B6E48"],
  violet: ["#F7F3FE", "#D8CBF0", "#5F4694"], coral: ["#FFF3F0", "#F3CFC5", "#98463A"], teal: ["#ECF8FA", "#B9DEE3", "#1F6570"],
} as const;
/** 둘째 줄: 고르는 항목을 옅은 색 띠로 묶어 첫 줄과 구별한다. 보고 항목마다 색이 다르다. */
export function PickRow({ label, color, children }: { label: string; color: keyof typeof PICK; children: ReactNode }) {
  const [bg, line, ink] = PICK[color];
  return (
    <div data-pick className="flex items-center gap-2 rounded-md border px-2 py-1" style={{ background: bg, borderColor: line }}>
      <span className="shrink-0 border-r pr-2 text-[13px] font-semibold" style={{ color: ink, borderColor: line }}>{label}</span>
      {children}
    </div>
  );
}

/** 네모 칸 고르기. multiple 이 아니면 하나만 고른다(다시 누르면 풀림). 「기타」 옆에는 바로 적는 칸이 붙는다. */
export function Boxes({ options, value, onChange, label, multiple, tone = "green", compact, etc, onEtc, chips }: {
  options: readonly string[]; value: string[] | string; onChange: (v: string[]) => void; label: string;
  multiple?: boolean; tone?: Tone; compact?: boolean; etc?: string; onEtc?: (s: string) => void;
  /** 고를 때마다 칸 전체에 색을 입힌다(칭찬/불만 같은 구분). */
  chips?: Partial<Record<string, string>>;
}) {
  const picked = Array.isArray(value) ? value : value ? [value] : [];
  const flip = (o: string) => {
    const on = picked.includes(o);
    onChange(multiple ? (on ? picked.filter(x => x !== o) : [...picked, o]) : on ? [] : [o]);
  };
  return (
    <div role="group" aria-label={label} className={`flex flex-wrap items-center ${compact ? "gap-x-0" : "gap-x-2 gap-y-0.5"}`}>
      {options.map(o => (
        <span key={o} className={`inline-flex items-center ${compact ? "gap-0.5 pr-0.5" : "gap-1"}`}>
          {/* 네모 밖(위아래와 옆의 빈 곳)을 눌러도 체크되게 칸을 넓힌다. 옆 칸과는 겹치지 않는다. */}
          <label className={`inline-flex cursor-pointer items-center ${compact ? "gap-0.5" : "gap-1"} text-[14px] leading-none whitespace-nowrap ${chips?.[o] ? `mx-px rounded-md border px-2 py-1 ${chips[o]}` : `min-h-6 ${compact ? "px-px" : "px-0.5"}`}`}>
            <input type="checkbox" checked={picked.includes(o)} onChange={() => flip(o)} className={boxCls(tone)} aria-label={`${label} ${o}`} />
            <span className={picked.includes(o) ? TONE[tone].on : "text-[#3B5566]"}>{o}</span>
          </label>
          {o === OTHER && onEtc && (
            <input aria-label={`${label} 기타 내용`} placeholder="직접 입력" value={etc ?? ""}
              onChange={e => {
                onEtc(e.target.value);
                if (e.target.value.trim() && !picked.includes(OTHER)) onChange(multiple ? [...picked, OTHER] : [OTHER]);
              }}
              className="h-6 w-16 rounded border border-[#C9D6DE] bg-white px-1.5 text-[13px] outline-none transition-[width] focus:w-36 focus:border-[#0E6B78]" />
          )}
        </span>
      ))}
    </div>
  );
}

/** 행을 더하고 지우는 목록. 각 행의 모양은 render 가 정한다(줄은 <Line> 으로 나눈다). minOne 이면 비어 있어도 빈 줄 하나를 보여 준다. */
export function Rows<R>({ rows, onChange, blank, addLabel = "추가", render, minOne, note }: {
  rows: R[]; onChange: (rows: R[]) => void; blank: () => R; addLabel?: string; minOne?: boolean;
  /** 「추가」 단추 옆 여백에 적는 안내 */
  note?: string;
  render: (row: R, set: (patch: Partial<R>) => void, i: number) => ReactNode;
}) {
  const shown = rows.length || !minOne ? rows : [blank()], sure = useSure();
  return (
    <div className="grid gap-1.5">
      {shown.map((r, i) => (
        <div key={i} data-row={i} className="relative grid gap-1 rounded-md border border-[#E3EAEE] bg-[#FAFCFD] px-2 py-1.5 [&>div:first-child]:pr-11">
          {render(r, p => onChange(shown.map((x, j) => (j === i ? { ...x, ...p } : x))), i)}
          <button type="button" onClick={() => sure(() => onChange(shown.filter((_, j) => j !== i)))} aria-label={`${i + 1}번째 줄 삭제`}
            className="absolute right-1 top-1 rounded px-2 py-1 text-sm text-[#A42A22] hover:bg-[#FDECEA]">삭제</button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" onClick={() => onChange([...shown, blank()])}
          className="rounded-md border border-dashed border-[#8FB0BC] px-3 py-1 text-[14px] font-medium text-[#0B5862] hover:bg-[#E9F3F5]">
          + {addLabel}
        </button>
        {note && <span className="text-[14px] font-medium text-[#A9446B] [word-break:keep-all]">{note}</span>}
      </div>
    </div>
  );
}

export const Line = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-center gap-x-2 gap-y-1">{children}</div>;
export const Sep = () => <span className="h-4 border-l border-[#DCE5EA]" />;

export type Col<R> = {
  key: keyof R & string; label: string; type?: "text" | "select" | "check" | "combo";
  options?: readonly string[]; placeholder?: string; width?: string;
};

/** 칸이 정해진 표 입력. */
export function ListEditor<R extends Record<string, string | boolean>>({ rows, cols, onChange, blank, addLabel = "추가" }: {
  rows: R[]; cols: Col<R>[]; onChange: (rows: R[]) => void; blank: () => R; addLabel?: string;
}) {
  const listId = useId();
  const set = (i: number, k: string, v: string | boolean) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const grid = cols.map(c => c.width ?? "minmax(0,1fr)").join(" ") + " 2.75rem";
  const sure = useSure();
  return (
    <div className="grid gap-1.5">
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-1 gap-1.5 rounded-md bg-[#F5F8FA] p-1.5 sm:bg-transparent sm:p-0 sm:[grid-template-columns:var(--g)]" style={{ "--g": grid } as React.CSSProperties}>
          {cols.map(c => {
            const v = r[c.key];
            if (c.type === "check")
              return (
                <label key={c.key} className="flex items-center gap-2 rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1.5 text-[14px]">
                  <input type="checkbox" checked={!!v} onChange={e => set(i, c.key, e.target.checked)} className="h-4 w-4 accent-[#0E6B78]" />
                  {c.label}
                </label>
              );
            if (c.type === "select")
              return (
                <select key={c.key} aria-label={c.label} value={String(v ?? "")} onChange={e => set(i, c.key, e.target.value)} className={inputCls}>
                  {c.options?.map(o => <option key={o}>{o}</option>)}
                </select>
              );
            return (
              <span key={c.key} className="contents">
                <input aria-label={c.label} value={String(v ?? "")} placeholder={c.placeholder ?? c.label} list={c.type === "combo" ? `${listId}-${c.key}` : undefined}
                  onChange={e => set(i, c.key, e.target.value)} className={inputCls} />
                {c.type === "combo" && <datalist id={`${listId}-${c.key}`}>{c.options?.map(o => <option key={o} value={o} />)}</datalist>}
              </span>
            );
          })}
          <button type="button" onClick={() => sure(() => onChange(rows.filter((_, j) => j !== i)))} aria-label={`${i + 1}번째 줄 삭제`}
            className="rounded-md text-sm text-[#A42A22] hover:bg-[#FDECEA]">삭제</button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...rows, blank()])}
        className="justify-self-start rounded-md border border-dashed border-[#8FB0BC] px-3 py-1 text-[14px] font-medium text-[#0B5862] hover:bg-[#E9F3F5]">
        + {addLabel}
      </button>
    </div>
  );
}
