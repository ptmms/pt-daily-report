import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { type Config, MAIN_TX, type Patient, PATIENT_TYPES, type SlotPart, type StartReport, blankPatient, makeSlots, schedulePatients } from "../domain";

import { boxCls } from "./fields";

const typeBox = boxCls("pink");
const txBox = boxCls("green");

/** 시간별 환자 스케줄. 오전은 왼쪽, 오후는 오른쪽. Enter 로 다음 환자 칸, 화살표로 상하좌우 이동. */
export default function ScheduleEditor({ value, onChange, config, onLoadPrevious, pmFooter }: {
  value: StartReport; onChange: (v: StartReport) => void; config: Config; onLoadPrevious?: () => void;
  /** 오후 시간표 아래에 붙는 칸(팀장 지시사항) */
  pmFooter?: ReactNode;
}) {
  const slots = makeSlots(value.interval, config.lunch);
  const box_ = useRef<HTMLDivElement>(null);
  const listed = schedulePatients(value, config.lunch);
  const count = listed.length;
  const totals = [
    ...PATIENT_TYPES.map(t => ({ key: t, n: listed.filter(p => p.type === t).length, pink: true })),
    ...MAIN_TX.map(t => ({ key: t, n: listed.filter(p => p.tx.includes(t)).length, pink: false })),
  ];

  const setSlot = (t: string, list: Patient[]) => onChange({ ...value, slots: { ...value.slots, [t]: list } });
  const listOf = (t: string) => (value.slots[t]?.length ? value.slots[t] : [blankPatient()]);
  const setPatient = (t: string, i: number, p: Partial<Patient>) => setSlot(t, listOf(t).map((x, j) => (j === i ? { ...x, ...p } : x)));
  const addPatient = (t: string) => {
    setSlot(t, [...listOf(t), blankPatient()]);
    requestAnimationFrame(() => {
      const els = box_.current?.querySelectorAll<HTMLInputElement>(`[data-slot="${t}"]`);
      els?.[els.length - 1]?.focus();
    });
  };
  const removePatient = (t: string, i: number) => setSlot(t, listOf(t).filter((_, j) => j !== i));

  const enter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const all = [...(box_.current?.querySelectorAll<HTMLInputElement>("input[data-slot]:not(:disabled)") ?? [])];
    const i = all.indexOf(e.currentTarget);
    all[i + (e.shiftKey ? -1 : 1)]?.focus();
  };

  const switchInterval = (iv: 30 | 20) => {
    if (iv === value.interval) return;
    const keep = Object.fromEntries(Object.entries(value.slots).filter(([, v]) => v.some(p => p.name.trim())));
    const lost = Object.keys(keep).filter(t => !makeSlots(iv, config.lunch).some(s => s.time === t));
    if (lost.length && !confirm(`${lost.join(", ")} 칸의 내용은 ${iv}분 간격 시간표에 없어서 사라져요. 바꿀까요?`)) return;
    onChange({ ...value, interval: iv, slots: Object.fromEntries(Object.entries(keep).filter(([t]) => !lost.includes(t))) });
  };

  const off = (part: SlotPart) => (part === "am" && value.halfAm) || (part === "pm" && value.halfPm) || (part === "lunch" && !value.lunchOn);

  const head = (
    <div className="flex items-center gap-1.5 border-b border-[#DCE5EA] bg-[#F5F8FA] px-2 py-1 text-[12px] font-medium text-[#5B7180]">
      <span className="w-[3.6rem] shrink-0">시간</span>
      <span className="min-w-0 flex-1">환자명</span>
      {PATIENT_TYPES.map(t => <span key={t} className="w-7 text-center">{t}</span>)}
      <span className="w-1" />
      {MAIN_TX.map(t => <span key={t} className="w-8 text-center">{t}</span>)}
      <span className="w-5" />
    </div>
  );

  const slotRows = (part: SlotPart) => slots.filter(s => s.part === part).map(s => {
    const disabled = off(part);
    return (
      <div key={s.time} className="flex gap-1.5 border-t border-[#EEF2F4] px-2 py-[3px] first:border-t-0">
        <div className="flex w-[3.6rem] shrink-0 items-start justify-between gap-1 pt-1">
          <span className="text-[14px] font-semibold tabular-nums text-[#3B5566]">{s.time}</span>
          {!disabled && (
            <button type="button" onClick={() => addPatient(s.time)} aria-label={`${s.time}에 환자 추가`} title="이 시간에 환자 추가"
              className="grid h-5 w-5 place-items-center rounded border border-[#8FB0BC] text-[13px] leading-none text-[#0B5862] hover:bg-[#E3F0F2]">+</button>
          )}
        </div>
        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-[3px]">
          {listOf(s.time).map((p, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <input data-slot={s.time} value={p.name} disabled={disabled} onKeyDown={enter} onChange={e => setPatient(s.time, i, { name: e.target.value })}
                aria-label={`${s.time} 환자명${i ? ` ${i + 1}` : ""}`} placeholder={i ? "추가 환자" : "예: 홍*동"}
                className="h-7 min-w-0 flex-1 rounded border border-transparent bg-transparent px-1.5 text-[14px] outline-none hover:border-[#DCE5EA] focus:border-[#0E6B78] focus:bg-white disabled:hover:border-transparent" />
              {PATIENT_TYPES.map(t => (
                <span key={t} className="grid w-7 place-items-center">
                  <input type="checkbox" className={typeBox} disabled={disabled} checked={p.type === t} aria-label={`${s.time} ${p.name || "환자"} ${t}`}
                    onChange={() => setPatient(s.time, i, { type: p.type === t ? "" : t })} />
                </span>
              ))}
              <span className="h-4 w-1 border-l border-[#DCE5EA]" />
              {MAIN_TX.map(t => (
                <span key={t} className="grid w-8 place-items-center">
                  <input type="checkbox" className={txBox} disabled={disabled} checked={p.tx.includes(t)} aria-label={`${s.time} ${p.name || "환자"} ${t}`}
                    onChange={() => setPatient(s.time, i, { tx: p.tx.includes(t) ? p.tx.filter(x => x !== t) : [...p.tx, t] })} />
                </span>
              ))}
              <button type="button" onClick={() => removePatient(s.time, i)} disabled={disabled || (!p.name && listOf(s.time).length === 1)}
                aria-label={`${s.time} ${p.name || "환자"} 줄 지우기`} className="w-5 shrink-0 text-[15px] text-[#9AACB8] hover:text-[#A42A22] disabled:invisible">×</button>
            </div>
          ))}
        </div>
      </div>
    );
  });

  const column = (title: string, part: "am" | "pm", flag: "halfAm" | "halfPm", halfLabel: string) => (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-center gap-2">
        <h4 className="text-[15px] font-semibold">{title}</h4>
        <button type="button" role="switch" aria-checked={value[flag]} onClick={() => onChange({ ...value, [flag]: !value[flag] })}
          className={`ml-auto rounded-md border px-3 py-1 text-[14px] font-semibold ${value[flag] ? "border-[#A86A00] bg-[#FFF4DC] text-[#7A5200]" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]"}`}>
          {halfLabel}{value[flag] ? " 중" : ""}
        </button>
      </div>
      <div className={`overflow-x-auto rounded-lg border border-[#DCE5EA] bg-white ${value[flag] ? "opacity-45" : ""}`}>
        <div className="min-w-[30rem]">
          {head}
          {value[flag] ? <p className="px-3 py-1 text-center text-[13px] font-semibold text-[#7A5200]">{halfLabel}라 입력하지 않아요</p> : null}
          {slotRows(part)}
        </div>
      </div>
      {part === "am" && (
        <div className={`mt-2 overflow-hidden rounded-lg border ${value.lunchOn ? "border-[#D9C98F] bg-white" : "border-dashed border-[#D9C98F] bg-[#FBF8EF]"}`}>
          <div className="flex items-center gap-2 bg-[#F1EEE4] px-2 py-1.5">
            <span className="text-[14px] font-semibold text-[#6B5B2E]">점심시간 {config.lunch.from}~{config.lunch.to}</span>
            <button type="button" role="switch" aria-checked={value.lunchOn} onClick={() => onChange({ ...value, lunchOn: !value.lunchOn })}
              className={`ml-auto rounded-md px-3 py-1 text-[13px] font-semibold ${value.lunchOn ? "bg-[#6B5B2E] text-white" : "border border-[#B8A66A] bg-white text-[#6B5B2E]"}`}>
              {value.lunchOn ? "점심시간 입력 중 (끄기)" : "점심시간 활성화"}
            </button>
          </div>
          {value.lunchOn && <div className="overflow-x-auto"><div className="min-w-[30rem]">{slotRows("lunch")}</div></div>}
        </div>
      )}
      {part === "pm" && (
        <>
          <div aria-label="체크 항목 합계" className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-[#DCE5EA] bg-[#F5F8FA] px-2.5 py-2">
            <span className="mr-1 text-[14px] font-semibold text-[#3B5566]">합계</span>
            {totals.map(t => (
              <span key={t.key} className={`rounded-md px-2 py-0.5 text-[14px] tabular-nums ${t.pink ? "bg-[#FCE8EF] text-[#8A1F44]" : "bg-[#E4F5EA] text-[#1F6B43]"}`}>
                {t.key} <b className="font-bold">{t.n}</b>
              </span>
            ))}
            <span className="ml-auto text-[14px] font-semibold tabular-nums text-[#0B5862]">환자 {count}명</span>
          </div>
          {pmFooter}
        </>
      )}
    </div>
  );

  return (
    <div ref={box_}>
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="시간 간격" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE] bg-white">
          {([30, 20] as const).map(iv => (
            <button key={iv} type="button" role="radio" aria-checked={value.interval === iv} onClick={() => switchInterval(iv)}
              className={`border-l border-[#C9D6DE] px-3 py-1 text-[14px] font-semibold first:border-l-0 ${value.interval === iv ? "bg-[#10263A] text-white" : "text-[#3B5566] hover:bg-[#EEF3F6]"}`}>
              {iv}분 텀
            </button>
          ))}
        </div>
        {onLoadPrevious && (
          <button type="button" onClick={onLoadPrevious} className="rounded-md border border-[#C9D6DE] bg-white px-3 py-1 text-[14px] font-medium hover:border-[#0E6B78]">
            이전 제출 스케줄 불러오기
          </button>
        )}
        <span className="text-[13px] text-[#6B8392]">Enter 다음 칸 · 화살표로 이동 · 스페이스바로 선택 · + 로 같은 시간 환자 추가</span>
        <span className="ml-auto rounded-full bg-[#E3F0F2] px-3 py-0.5 text-sm font-semibold tabular-nums text-[#0B5862]">환자 {count}명</span>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {column("오전", "am", "halfAm", "오전반휴")}
        {column("오후", "pm", "halfPm", "오후반휴")}
      </div>
    </div>
  );
}
