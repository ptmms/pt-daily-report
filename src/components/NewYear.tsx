import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../lib/api";
import { useSession } from "../lib/session";

const CHECKS: [string, string, string][] = [
  ["fees", "치료항목 수가", "올해 바뀐 수가로 고쳐요"], ["leaves", "팀원 휴가일수", "올해 총 휴가일수를 다시 적어요"], ["views", "권한 설정", "메뉴 보기와 맡긴 권한을 확인해요"],
  ["items", "업무보고 항목 조정", "보고 항목의 이름과 보이기를 고쳐요"], ["weights", "항목별 평가 점수", "올해 기준 점수를 확인해요"], ["boarditems", "현황판 하단 추가 항목", "올해 쓸 항목과 배율을 확인해요"],
];

/** 해가 바뀌고 팀장이 처음 들어오면 확인할 설정을 알린다. 「확인」을 누르면 어느 PC 에서도 그해에는 다시 뜨지 않는다. */
export default function NewYear() {
  const { today } = useSession(), thisYear = today.slice(0, 4);
  const [year, setYear] = useState(0);
  const [seen, setSeen] = useState<string[]>([]);
  const [small, setSmall] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api<{ year: number; show: boolean }>("/api/admin/new-year").then(r => { if (live) setYear(r.show ? Number(r.year) : 0); }).catch(() => { /* 다음에 열 때 다시 */ });
    return () => { live = false; };
  }, [thisYear]);
  if (!year) return null;
  const done = () => { setError(""); api("/api/admin/new-year", { method: "POST", json: { year } }).then(() => setYear(0)).catch(e => setError((e as Error).message)); };
  if (small) return (
    <button type="button" onClick={() => setSmall(false)} className="fixed bottom-20 right-4 z-40 rounded-full bg-[#10263A] px-4 py-2 text-[14px] font-semibold text-white shadow-[0_6px_20px_rgb(16_38_58/0.3)] hover:bg-[#1B3A55] print:hidden">
      새해 확인할 내용 {seen.length}/{CHECKS.length}
    </button>
  );
  return (
    <section role="alertdialog" aria-label="새해 안내" className="fixed inset-x-4 top-24 z-50 mx-auto max-h-[calc(100dvh-7rem)] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border-t-4 border-[#C58B2A] bg-white p-5 shadow-[0_12px_40px_rgb(16_38_58/0.32)] print:hidden">
      <p className="text-[14px] font-semibold text-[#A06A12]">{year}년</p>
      <h2 className="mt-0.5 text-[18px] font-bold leading-snug [word-break:keep-all]">새해가 되었습니다. 다음과 같은 내용을 확인하세요</h2>
      <ul className="mt-3 grid gap-1.5">
        {CHECKS.map(([id, label, note]) => (
          <li key={id}>
            <Link to={`/admin/settings#${id}`} onClick={() => { setSeen(l => (l.includes(id) ? l : [...l, id])); setSmall(true); }}
              className={`flex items-center gap-3 rounded-md border px-3 py-2 hover:border-[#0E6B78] ${seen.includes(id) ? "border-[#BFD8C4] bg-[#F1F8F2]" : "border-[#D5E0E6] bg-white"}`}>
              <span aria-hidden className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[12px] font-bold ${seen.includes(id) ? "bg-[#1F7A45] text-white" : "border border-[#C9D6DE] text-transparent"}`}>✓</span>
              <span className="min-w-0"><b className="block text-[15px]">{label}{seen.includes(id) && <span className="sr-only"> 열어 봄</span>}</b><span className="block text-[13px] text-[#5B7180]">{note}</span></span>
              <span aria-hidden className="ml-auto text-[#7C93A2]">›</span>
            </Link>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-2 text-[14px] text-[#A42A22]">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={() => setYear(0)} title="다음에 프로그램을 열 때 다시 알려요" className="rounded-md border border-[#C9D6DE] bg-white px-4 py-2 text-[15px] hover:border-[#0E6B78]">나중에</button>
        <button type="button" onClick={done} className="rounded-md bg-[#0E6B78] px-6 py-2 text-[15px] font-semibold text-white hover:bg-[#0B5862]">확인했어요</button>
      </div>
    </section>
  );
}
