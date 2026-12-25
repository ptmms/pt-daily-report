import { EQUIP_MAX, type Equip, type Member, PART_COLOR } from "../domain";
import { inputCls } from "./fields";

/** 설정: 장비의 이름과 쓸 사람. 세로는 팀원, 가로는 장비다. */
export default function EquipTable({ equipment, members, onChange }: { equipment: Equip[]; members: Member[]; onChange: (l: Equip[]) => void }) {
  const put = (id: string, p: Partial<Equip>) => onChange(equipment.map(e => (e.id === id ? { ...e, ...p } : e)));
  const add = () => { let n = equipment.length; while (equipment.some(e => e.id === `eq${n}`)) n++; onChange([...equipment, { id: `eq${n}`, name: `장비${equipment.length + 1}`, users: [] }]); };
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="text-[15px]">
        <thead><tr className="border-b border-[#DCE5EA] align-bottom text-[14px] text-[#5B7180]">
          <th scope="col" className="py-2 pr-6 text-left font-medium">이름</th>
          {equipment.map((e, i) => (
            <th key={e.id} scope="col" className="w-[7.5rem] px-1 py-2 font-medium">
              {/* 이름은 다 적고 칸을 벗어날 때 넣는다. 비우면 원래 이름으로 돌아간다. */}
              <input key={e.name} defaultValue={e.name} maxLength={20} aria-label={`장비 ${i + 1} 이름`} onKeyDown={k => { if (k.key === "Enter" && !k.nativeEvent.isComposing) k.currentTarget.blur(); }}
                onBlur={x => { const v = x.target.value.trim(); if (!v || equipment.some(y => y.id !== e.id && y.name === v)) x.target.value = e.name; else if (v !== e.name) put(e.id, { name: v }); }} className={`${inputCls} w-full py-1 text-center font-semibold`} />
              <button type="button" onClick={() => { if (confirm(`「${e.name}」을(를) 지울까요? 이 장비에 체크해 둔 환자는 장비사용에 보이지 않아요.`)) onChange(equipment.filter(x => x.id !== e.id)); }} className="mt-1 text-[13px] text-[#A42A22] underline underline-offset-2">지우기</button>
            </th>
          ))}
          <th className="px-2 py-2">{equipment.length < EQUIP_MAX && <button type="button" onClick={add} className="whitespace-nowrap rounded-md border border-[#C9D6DE] bg-white px-3 py-1 text-[14px] font-medium text-[#10263A] hover:border-[#0E6B78]">장비 추가</button>}</th>
        </tr></thead>
        <tbody>
          {members.filter(m => m.active).map(m => (
            <tr key={m.id} className="border-b border-[#EEF2F4] last:border-b-0">
              <th scope="row" className="whitespace-nowrap py-1 pr-6 text-left font-medium"><span className="mr-2 inline-block h-2 w-2 rounded-full align-middle" style={{ background: PART_COLOR[m.part] }} />{m.name}</th>
              {equipment.map(e => {
                const on = e.users.includes(m.id);
                return <td key={e.id} className="p-0 text-center"><label className={`mx-1 my-0.5 grid cursor-pointer place-items-center rounded-md py-2 ${on ? "bg-[#E3F5E8]" : "hover:bg-[#F4FAF6]"}`}>
                  <input type="checkbox" checked={on} aria-label={`${m.name} ${e.name} 사용`} className="h-4 w-4 accent-[#2F7A4B]" onChange={() => put(e.id, { users: on ? e.users.filter(x => x !== m.id) : [...e.users, m.id] })} />
                </label></td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
