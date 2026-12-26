import { cleanMark } from "../domain";
import { inputCls } from "./fields";

const MARKS = ["☆", "★", "◎", "◇", "♡", "B"];

/** 설정의 「동명이인 표시」: 시작 전 보고에서 「동명이인 처리함」을 누르면 이름 뒤에 붙는 글자. */
export default function SameMarkSetting({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const shown = value || "☆";
  return (
    <div className="mt-1 grid gap-3">
      <p className="text-sm text-[#5B7180] [word-break:keep-all]">시작 전 보고에서 같은 이름을 다시 적고 「동명이인 처리함」을 누르면 이름 뒤에 이 표시를 붙여 두 사람을 따로 세요. 세 번째 사람은 표시를 한 번 더 붙여요. 이미 적어 둔 이름은 바뀌지 않아요. 바꾼 뒤 아래 「설정 저장」을 눌러 주세요.</p>
      <div className="flex flex-wrap items-center gap-2">
        {MARKS.map(m => <button key={m} type="button" aria-pressed={value === m} onClick={() => onChange(m)}
          className={`h-10 w-10 rounded-md border text-[17px] font-semibold ${value === m ? "border-[#10263A] bg-[#10263A] text-white" : "border-[#C9D6DE] bg-white text-[#3B5566] hover:border-[#0E6B78]"}`}>{m}</button>)}
        <label className="ml-2 flex items-center gap-2 text-[15px]">직접 입력<input value={value} maxLength={6} placeholder="☆" onChange={e => onChange(cleanMark(e.target.value))} className={`${inputCls} w-24 text-center font-semibold`} /></label>
        <span className="text-[13px] text-[#5B7180]">세 글자까지</span>
      </div>
      <p className="justify-self-start rounded-md bg-[#F5F8FA] px-3.5 py-2 text-[15px]">홍길동 → <b className="text-[#8A4B00]">홍길동{shown}</b> → <b className="text-[#8A4B00]">홍길동{shown}{shown}</b></p>
    </div>
  );
}
