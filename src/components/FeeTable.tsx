import { type Config, type Fee, dateKo, feeKey } from "../domain";
import { inputCls } from "./fields";

const cell = `${inputCls} w-full py-1 text-[14px]`;

/** 화면과 엑셀에 나오는 줄: 치료 구분의 항목을 순서대로, 뒤에 목록에는 없지만 단가를 적어 둔 것. */
export function feeRows(cfg: Pick<Config, "fees" | "rxGroups">): { fees: Fee[]; rest: Fee[] } {
  const have = new Map(cfg.fees.map(f => [feeKey(f.group, f.name), f])), used = new Set<string>();
  const fees = cfg.rxGroups.flatMap(g => g.items.map(name => { const k = feeKey(g.name, name); used.add(k); return have.get(k) ?? { group: g.name, name, full: "", code: "", price: 0 }; }));
  return { fees, rest: cfg.fees.filter(f => !used.has(feeKey(f.group, f.name))) };
}

/** 치료항목 수가 표. 항목은 추가처방·토요외래·점심시간 치료항목을 그대로 따르고, 풀네임·코드·금액을 적는다. */
export default function FeeTable({ cfg, onChange }: { cfg: Config; onChange: (fees: Fee[]) => void }) {
  const { fees, rest } = feeRows(cfg);
  const put = (f: Fee, p: Partial<Fee>) => { const k = feeKey(f.group, f.name), next = { ...f, ...p }; onChange(cfg.fees.some(x => feeKey(x.group, x.name) === k) ? cfg.fees.map(x => (feeKey(x.group, x.name) === k ? next : x)) : [...cfg.fees, next]); };
  const cells = (f: Fee, who: string) => (<>
    <td className="px-1 py-0.5"><input aria-label={`${who} 풀네임`} maxLength={100} value={f.full} onChange={e => put(f, { full: e.target.value })} className={cell} /></td>
    <td className="px-1 py-0.5"><input aria-label={`${who} 코드`} maxLength={40} value={f.code} onChange={e => put(f, { code: e.target.value })} className={cell} /></td>
    <td className="px-1 py-0.5"><input aria-label={`${who} 금액`} inputMode="numeric" value={f.price ? f.price.toLocaleString("ko-KR") : ""} placeholder="0" onChange={e => put(f, { price: Math.min(100_000_000, Number(e.target.value.replace(/\D/g, "")) || 0) })} className={`${cell} text-right tabular-nums`} /></td>
  </>);
  return (
    <div className="mt-3 overflow-x-auto">
      <p className="mb-1 px-1.5 text-[14px] text-[#3B5566]">최종반영일 <b className="tabular-nums text-[#0B5862]">{cfg.feesAt ? dateKo(cfg.feesAt) : "기록 없음"}</b>{!cfg.feesAt && <span className="ml-1.5 text-[13px] text-[#7C93A2]">수가를 바꿔 「설정 저장」을 누르면 그날이 적혀요</span>}</p>
      <table className="w-full min-w-[640px] table-fixed text-[14px]">
        <colgroup><col className="w-28" /><col className="w-28" /><col /><col className="w-36" /><col className="w-36" /></colgroup>
        <thead><tr className="border-b border-[#DCE5EA] text-[13px] text-[#5B7180]">{["치료 구분", "항목", "풀네임", "코드", "금액(원)"].map((h, i) => <th key={h} scope="col" className={`px-1.5 py-1.5 font-medium ${i === 4 ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
        <tbody>
          {fees.map((f, i) => {
            const first = i === 0 || fees[i - 1].group !== f.group;
            return (
              <tr key={feeKey(f.group, f.name)} className={first && i ? "border-t border-[#C9D6DE]" : ""}>
                <th scope="row" className="px-1.5 text-left font-semibold text-[#0B5862]">{first ? f.group : <span className="sr-only">{f.group}</span>}</th>
                <td className="truncate px-1.5 font-medium" title={f.name}>{f.name}</td>
                {cells(f, `${f.group} ${f.name}`)}
              </tr>
            );
          })}
        </tbody>
        {rest.length > 0 && <tbody>
          <tr className="border-t border-[#C9D6DE]"><td colSpan={5} className="px-1.5 pb-1 pt-2 text-[13px] text-[#5B7180]">지금 치료항목 목록에 없는 항목이에요. 지난 보고나 「기타」로 적은 이름이 같으면 이 금액으로 계산돼요.</td></tr>
          {rest.map(f => (
            <tr key={feeKey(f.group, f.name)}>
              <td className="truncate px-1.5 text-[#5B7180]">{f.group || "구분 없음"}</td>
              <td className="px-1.5"><span className="flex items-center justify-between gap-1"><span className="truncate" title={f.name}>{f.name}</span><button type="button" aria-label={`${f.name} 지우기`} title="지우기" className="text-[#A42A22]" onClick={() => onChange(cfg.fees.filter(x => x !== f))}>×</button></span></td>
              {cells(f, f.name)}
            </tr>
          ))}
        </tbody>}
      </table>
    </div>
  );
}
