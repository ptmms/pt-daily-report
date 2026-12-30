import { useRef, useState } from "react";
import { copy } from "../../lib/copy";
import { type Review, reviewText } from "../../lib/review";
import { useCap } from "../../lib/xl/cap";
import { Card } from "./ui";

/** 개인별 분석의 맨 아래 총평. 상담할 때 읽거나 복사해서 쓴다. 처음에는 접혀 있고, 엑셀에는 늘 펴서 담는다. */
export default function ReviewCard({ name, review, open, onOpen }: { name: string; review: Review; open: boolean; onOpen: (open: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null), [msg, setMsg] = useState(""), cap = useCap();
  const onCopy = async () => setMsg(box.current && (await copy(reviewText(review), box.current)) ? "복사했어요" : "복사하지 못했어요. 글을 끌어서 복사해 주세요");
  return (
    <Card title="총평" side={!cap && <button type="button" aria-expanded={open} aria-label={open ? "총평 닫기" : "총평 열기"} onClick={() => onOpen(!open)} className="rounded-md border border-[#0E6B78] bg-white px-4 py-1 text-[15px] font-semibold text-[#0B5862] hover:bg-[#E3F0F2]">{open ? "닫기 ▲" : "열기 ▼"}</button>} closed={!open && !cap} sub={`${name} 선생님과 상담할 때 쓰는 글이에요`} className="border-l-4 border-l-[#0E6B78]">
      <div ref={box} className="grid max-w-[1100px] gap-3">
        {review.parts.map(p => (
          <div key={p.title} className="grid gap-x-4 gap-y-0.5 md:grid-cols-[8.5rem_minmax(0,1fr)]">
            <h3 className="pt-0.5 text-[14px] font-semibold text-[#0B5862]">{p.title}</h3>
            <p className="text-[16px] leading-[1.75] text-[#1D3344] [word-break:keep-all]">{p.text}</p>
          </div>
        ))}
        {(review.used.length > 0 || review.missed.length > 0) && (
          <p className="text-[13px] leading-relaxed text-[#7C93A2] [word-break:keep-all]">
            {review.used.length > 0 && `외부데이터 ${review.used.map(n => `「${n}」`).join(", ")}도 반영했어요. 외부데이터는 위에서 고른 기간과 관계없이 넣어요. `}
            {review.missed.length > 0 && `${review.missed.map(n => `「${n}」`).join(", ")}에는 ${name} 님의 이름이 없어 넣지 않았어요.`}
          </p>
        )}
        {!cap && <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={onCopy} className="rounded-md border border-[#0E6B78] px-4 py-1.5 text-[15px] font-semibold text-[#0B5862] hover:bg-[#E3F0F2]">총평 복사</button>
          <span role="status" className="text-[14px] text-[#5B7180]">{msg}</span>
        </div>}
      </div>
    </Card>
  );
}
