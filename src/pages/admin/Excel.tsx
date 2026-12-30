import { useMemo, useRef, useState } from "react";
import ExcelBar from "../../components/ExcelBar";
import ExtUpload from "../../components/ExtUpload";
import PeriodPicker, { usePeriod } from "../../components/PeriodPicker";
import { useScreens } from "../../components/Screens";
import { datesBetween } from "../../domain";
import { useSession } from "../../lib/session";
import { DAY_MAX, type Env, SETS, type XlSet, combine, planAll } from "./excelSets";

const dot = (d: string) => d.replaceAll("-", "").slice(2);
const box = "h-[18px] w-[18px] shrink-0 accent-[#0E6B78]";

/** 엑셀. 메뉴마다의 엑셀을 한곳에서 내려받고 올린다. 고른 것을 파일 하나로 모아서도 할 수 있다. */
export default function Excel() {
  const s = useSession(), { today, me, admin, leader, config, can, ui, setConfig } = s;
  const span = usePeriod("month", 30), { from, to } = span;
  const { draw, holder } = useScreens();
  /** 체크한 자료. 처음에는 아무것도 고르지 않은 상태다. */
  const [on, setOn] = useState<string[]>([]), [step, setStep] = useState("");
  const working = useRef(false), [locked, setLocked] = useState(false);
  const wrong = from > to ? "종료일이 시작일보다 앞서요" : datesBetween(from, to).length > 366 ? "한 번에 1년까지만 내려받을 수 있어요" : "";
  const env = (): Env => {
    const kept = new Map<string, Promise<unknown>>();
    return { from, to, today, me: me!, admin, leader, config, can, withLeader: ui.statsLeader !== false, setConfig, draw, once: <T,>(k: string, fn: () => Promise<T>) => { const had = kept.get(k) as Promise<T> | undefined; if (had) return had; const p = fn(); kept.set(k, p); return p; } };
  };
  const sets = useMemo(() => (me ? SETS.filter(x => x.show(env())) : []), [me, admin, leader, can]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!me) return null;
  const chosen = sets.filter(x => on.includes(x.key)), e0 = env(), canUp = (x: XlSet) => !!x.up && !!x.edit?.(e0);

  /** 화면을 그리는 틀이 하나라 한 번에 하나씩만 만든다. */
  async function make(list: XlSet[], how: "down" | "blank", name: string) {
    if (working.current) throw new Error("다른 엑셀을 만드는 중이에요. 끝난 뒤에 다시 눌러 주세요");
    working.current = true; setLocked(true);
    try {
      const e = env(), parts: { label: string; sheets: import("../../lib/xl/book").Sheet[] }[] = [];
      for (const [i, x] of list.entries()) {
        const fn = how === "down" ? x.down : canUp(x) ? x.blank : undefined;
        // 현황판·통계·분석은 빈양식이 같아서 한 번만 담는다.
        if (!fn || (how === "blank" && x.same && list.slice(0, i).some(y => y.same === x.same))) continue;
        if (list.length > 1) setStep(`${x.label} 만드는 중 (${i + 1}/${list.length})`);
        try { parts.push({ label: x.label, sheets: await fn(e) }); } catch (err) { throw new Error(`${x.label}: ${(err as Error).message}`); }
      }
      if (!parts.length) throw new Error("담을 자료를 골라 주세요");
      const { download } = await import("../../lib/excel");
      download(parts.length > 1 ? combine(parts) : parts[0].sheets, `${name}.xlsx`);
    } finally { working.current = false; setLocked(false); setStep(""); }
  }
  const files = `${dot(from)}_${dot(to)}`;
  const flip = (k: string) => setOn(o => (o.includes(k) ? o.filter(x => x !== k) : [...o, k]));

  return (
    <main className="mx-auto max-w-[1100px] px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <h1 className="text-[24px] font-bold tracking-[-0.02em]">엑셀</h1>
        <div className="ml-auto min-w-0 max-w-full"><PeriodPicker p={span} /></div>
      </div>
      <p className="mt-1 text-[15px] leading-relaxed text-[#5B7180] [word-break:keep-all]">메뉴마다의 엑셀을 여기서 한꺼번에 다뤄요. 올리면 바뀔 내용을 먼저 보여 주고, 확인하면 본 메뉴에 바로 들어가요. 내가 볼 수 있는 메뉴만 나와요.</p>
      {wrong && <p role="alert" className="mt-2 text-[15px] text-[#A42A22]">{wrong}</p>}

      <section aria-label="모아서 하기" className="mt-4 rounded-lg border border-[#B9D5DA] bg-[#F3F9FA] px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex items-center gap-3 text-[16px] font-bold"><input type="checkbox" className={box} checked={chosen.length === sets.length} ref={el => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < sets.length; }} onChange={() => setOn(chosen.length === sets.length ? [] : sets.map(x => x.key))} />모아서 하기 <span className="text-[14px] font-medium text-[#5B7180]">{chosen.length ? `${chosen.length}개 골랐어요` : "아래에서 자료를 골라 주세요"}</span></label>
          <ExcelBar className="ml-auto" disabled={!chosen.length || !!wrong || locked} wait={step || "파일을 만드는 중이에요"}
            down={() => make(chosen, "down", `업무보고_모음_${files}`)} blank={() => make(chosen, "blank", "업무보고_모음_빈양식")} up={file => planAll(file, chosen, env())} />
        </div>
        <p className="mt-1.5 text-[14px] text-[#5B7180] [word-break:keep-all]">아래에서 체크한 자료를 파일 하나로 내려받고, 그 파일을 고쳐서 한 번에 올려요. 통계와 분석은 그래프가 많아 1분쯤 걸릴 수 있어요.</p>
      </section>

      <ul className="mt-3 grid rounded-lg bg-white shadow-[0_0_0_1px_#DCE5EA]">
        {sets.map(x => (
          <li key={x.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#EEF2F4] px-4 py-2.5 first:border-t-0">
            <label className="flex min-w-0 flex-1 basis-72 cursor-pointer items-center gap-3">
              <input type="checkbox" className={box} checked={on.includes(x.key)} onChange={() => flip(x.key)} />
              <span className="min-w-0"><b className="text-[16px] font-semibold">{x.label}</b><span className="block text-[13px] leading-snug text-[#5B7180] [word-break:keep-all]">{x.about}{(x.key === "hand" || x.key === "schedule") && datesBetween(from, to).length > DAY_MAX && ` · 긴 기간은 마지막 ${DAY_MAX}일만 담아요`}</span></span>
            </label>
            <ExcelBar disabled={!!wrong || locked} wait="파일을 만드는 중이에요" down={() => make([x], "down", `${x.label.replace(/\s/g, "")}_${files}`)}
              blank={canUp(x) && x.blank ? () => make([x], "blank", `${x.label.replace(/\s/g, "")}_빈양식`) : undefined}
              up={canUp(x) ? file => planAll(file, [x], env()) : undefined} />
            {x.key === "stats" && admin && <ExtUpload />}
          </li>
        ))}
      </ul>
      {holder}
    </main>
  );
}
