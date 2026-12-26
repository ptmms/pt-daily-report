import { useState } from "react";
import { SAT_ALERT_ASK, type SatAlert } from "../domain";
import { api } from "../lib/api";
import { SaturdayAsk, type SatAsk } from "./SaturdayAlert";
import { inputCls } from "./fields";

/** 설정의 「토요일 환자 부족 알림」: 켜기, 시각, 환자수, 세는 날. */
export default function SatAlertSetting({ value: v, onChange }: { value: SatAlert; onChange: (v: SatAlert) => void }) {
  const [shown, setShown] = useState<SatAsk | null>(null), [error, setError] = useState("");
  const look = async () => {
    setError("");
    try { const r = await api<SatAsk>("/api/saturday/alert?preview=1"); setShown({ ...r, by: v.by, count: v.count }); } catch (e) { setError((e as Error).message); }
  };
  return (
    <div className="mt-1 grid gap-3.5">
      <p className="text-sm text-[#5B7180] [word-break:keep-all]">금요일에 환자가 정한 수와 같거나 적으면, 정한 시각에 팀장 화면에 「{SAT_ALERT_ASK}」를 띄워요. 「예」를 누르면 휴가 메뉴의 그 토요일로 가요. 팀장이 그 시각 뒤에 로그인하면 그때 떠요. 환자수는 전체스케줄의 「환자」 숫자와 같아요. 바꾼 뒤 아래 「설정 저장」을 눌러 주세요.</p>
      <label className="inline-flex cursor-pointer items-center gap-2 justify-self-start text-[15px] font-semibold"><input type="checkbox" checked={v.on} onChange={e => onChange({ ...v, on: e.target.checked })} className="h-4 w-4 accent-[#0E6B78]" />알림 켜기</label>
      <fieldset disabled={!v.on} className="flex flex-wrap items-end gap-x-6 gap-y-3 disabled:opacity-50">
        <label className="grid gap-1 text-sm font-medium">띄우는 시각 (금요일)
          <input type="time" required value={v.time} onChange={e => { if (e.target.value) onChange({ ...v, time: e.target.value }); }} className={`${inputCls} w-36`} /></label>
        <label className="grid gap-1 text-sm font-medium">환자수
          <span className="flex items-center gap-1.5 text-[15px]"><input inputMode="numeric" maxLength={3} value={v.count} onFocus={e => e.target.select()} onChange={e => onChange({ ...v, count: Number(e.target.value.replace(/\D/g, "")) || 0 })} className={`${inputCls} w-20 text-right font-semibold tabular-nums`} />명 이하</span></label>
        <div className="grid gap-1 text-sm font-medium">세는 환자
          <div role="radiogroup" aria-label="세는 환자" className="inline-flex overflow-hidden rounded-md border border-[#C9D6DE]">
            {([["fri", "금요일 환자"], ["sat", "토요일 환자"]] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={v.by === k} onClick={() => onChange({ ...v, by: k })}
              className={`border-l border-[#C9D6DE] px-4 py-2 text-[15px] font-semibold first:border-l-0 ${v.by === k ? "bg-[#10263A] text-white" : "bg-white text-[#3B5566] hover:bg-[#EEF3F6]"}`}>{l}</button>)}
          </div></div>
        <button type="button" onClick={look} className="rounded-md border border-[#C9D6DE] bg-white px-4 py-2 text-[15px] hover:border-[#0E6B78]">미리 보기</button>
      </fieldset>
      {v.by === "sat" && <p className="rounded-md bg-[#FFF4DC] px-3 py-2 text-[14px] text-[#7A5200] [word-break:keep-all]">토요일 환자는 금요일까지 미리 낸 토요일의 시작 전 보고에서 세요. 아무도 내지 않았으면 0명으로 보고 알려요.</p>}
      {error && <p role="alert" className="text-[14px] text-[#A42A22]">{error}</p>}
      {shown && <SaturdayAsk ask={shown} onYes={() => setShown(null)} onNo={() => setShown(null)} />}
    </div>
  );
}
