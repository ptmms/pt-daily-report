import { useEffect, useRef } from "react";

/** 같은 이름이 또 들어왔을 때 묻는 창. 「동명이인 처리함」이 골라져 있어 Enter 만 치면 된다. */
export default function SameName({ name, where, next, onKeep, onOther }: { name: string; /** 이미 있는 곳 */ where: string; /** 동명이인으로 바꿀 이름 */ next: string; onKeep: () => void; onOther: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), other = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.showModal(); other.current?.focus(); }, []);
  const line = "rounded-md px-4 py-2.5 text-[15px]";
  return (
    <dialog ref={ref} onCancel={e => { e.preventDefault(); onKeep(); }} aria-labelledby="same-name" onKeyDown={e => { if (e.key === "Enter" && e.repeat) e.preventDefault(); /* 이름 칸에서 누르고 있던 Enter 가 이어지지 않게 */ }}
      className="m-auto w-[min(27rem,calc(100vw-2rem))] rounded-xl p-0 text-[#10263A] shadow-2xl backdrop:bg-[#10263A]/45">
      <div className="border-t-4 border-[#E08A1E] p-6">
        <h2 id="same-name" className="text-[18px] font-bold">같은 이름이 이미 있습니다</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-[#4C6373] [word-break:keep-all]"><b className="text-[#10263A]">{name}</b> 환자가 {where}에 있어요. 다른 사람이면 「동명이인 처리함」을 눌러 주세요. 이름을 <b className="text-[#8A4B00]">{next}</b>(으)로 적어 두 사람을 따로 세요.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onKeep} className={`${line} border border-[#C9D6DE] hover:border-[#10263A]`}>그냥 처리함</button>
          <button ref={other} type="button" onClick={onOther} className={`${line} bg-[#A85F00] font-semibold text-white outline-offset-2 hover:brightness-90 focus:outline-3 focus:outline-[#F2C78A]`}>동명이인 처리함</button>
        </div>
      </div>
    </dialog>
  );
}
