import type { Member } from "../domain";
import { type CompData, type CompSum, hoursText, leftOf } from "../comp";

const leftCls = (n: number) => (n < 0 ? "text-[#C0352B]" : "text-[#1F6A33]");

/** 입력 칸 오른쪽의 「잔여시간 / 합계시간」. 합계는 발생한 시간을 모두 더한 것이다. */
export function CompSumText({ sum, name }: { sum?: CompSum; name?: string }) {
  const left = leftOf(sum);
  return (
    <p aria-live="polite" className="ml-auto flex items-center gap-4 rounded-md border border-[#BFD8C4] bg-[#F1F8F2] px-4 py-1.5 text-[13px] text-[#4C6373] tabular-nums">
      {name && <b className="text-[15px] text-[#10263A]">{name}</b>}
      <span>잔여시간 <b className={`ml-1 text-[18px] ${leftCls(left)}`}>{hoursText(left)}</b></span>
      <span aria-hidden className="text-[#A9BDB0]">/</span>
      <span title={`쓴 시간 ${hoursText(sum?.use ?? 0)}`}>합계시간 <b className="ml-1 text-[18px] text-[#10263A]">{hoursText(sum?.earn ?? 0)}</b></span>
    </p>
  );
}

/** 대체휴가 잔여. on 이면 맨 위로 올리고 기록이 없는 사람까지 보인다. */
export default function CompPanel({ data, people, on, colorOf }: { data: CompData; people: Pick<Member, "id" | "name">[]; on: boolean; colorOf: (id: number) => string }) {
  const list = on ? people : people.filter(m => data.sums[m.id]);
  if (!list.length) return null;
  return (
    <section aria-label="대체휴가 잔여시간" className={`rounded-lg bg-white p-3 shadow-[0_0_0_1px_#DCE5EA] ${on ? "order-first" : ""}`}>
      <h2 className="text-[15px] font-bold">대체휴가 <span className="text-[13px] font-medium text-[#5B7180]">잔여 / 합계</span></h2>
      <ul className="mt-1 grid sm:max-lg:grid-cols-3 sm:max-lg:gap-x-5">
        {list.map(m => {
          const s = data.sums[m.id], left = leftOf(s);
          return (
            <li key={m.id} title={s ? `발생 ${hoursText(s.earn)}, 소요 ${hoursText(s.use)}` : "아직 기록이 없어요"} className="flex flex-wrap items-baseline justify-between gap-x-2 border-t border-[#EEF2F4] py-1 text-[13px] tabular-nums first:border-t-0">
              <b className="truncate text-[14px]" style={{ color: `color-mix(in srgb, ${colorOf(m.id)} 82%, black)` }}>{m.name}</b>
              {s ? <span className="whitespace-nowrap text-[#4C6373]"><b className={leftCls(left)}>{hoursText(left)}</b> / {hoursText(s.earn)}</span> : <span className="text-[#A9B8C2]">기록 없음</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
