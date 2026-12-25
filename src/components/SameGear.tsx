import { useEffect, useRef } from "react";

export type GearUser = { time: string; name: string; staff: string };
const COUNT = ["", "", "두명", "세명", "네명", "다섯명"];

/** 같은 시간에 그 장비를 쓰는 환자가 이미 있을 때 묻는 창. 「아니오」가 골라져 있어 Enter 를 치면 넣지 않는다. */
export default function SameGear({ gear, users, onYes, onNo }: { /** 장비 이름 */ gear: string; /** 이미 쓰는 환자들 */ users: GearUser[]; onYes: () => void; onNo: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), no = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.showModal(); no.current?.focus(); }, []);
  const n = users.length + 1, line = "rounded-md px-6 py-2.5 text-[15px]";
  return (
    <dialog ref={ref} onCancel={e => { e.preventDefault(); onNo(); }} aria-labelledby="same-gear" onKeyDown={e => { if (e.key === "Enter" && e.repeat) e.preventDefault(); /* 앞에서 누르고 있던 Enter 가 이어지지 않게 */ }}
      className="m-auto w-[min(27rem,calc(100vw-2rem))] rounded-xl p-0 text-[#10263A] shadow-2xl backdrop:bg-[#10263A]/45">
      <div className="border-t-4 border-[#2F7A4B] p-6">
        <h2 id="same-gear" className="text-[18px] font-bold leading-relaxed [word-break:keep-all]">같은 시간대 사용자가 있습니다. {COUNT[n] ?? `${n}명`}으로 기록됩니다. 그래도 진행하겠습니까?</h2>
        <p className="mt-2 max-h-32 overflow-y-auto text-[15px] leading-relaxed text-[#4C6373]"><b className="text-[#17512F]">{gear}</b> {users.map(u => `${u.time} ${u.name}/${u.staff}`).join(", ")}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onYes} className={`${line} border border-[#C9D6DE] hover:border-[#10263A]`}>예</button>
          <button ref={no} type="button" onClick={onNo} className={`${line} bg-[#2F7A4B] font-semibold text-white outline-offset-2 hover:brightness-90 focus:outline-3 focus:outline-[#A9D3B6]`}>아니오</button>
        </div>
      </div>
    </dialog>
  );
}
