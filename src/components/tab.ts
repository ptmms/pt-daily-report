/** 분석과 통계 위쪽의 갈래 탭 */
export const tab = ({ isActive }: { isActive: boolean }) =>
  `-mb-px shrink-0 whitespace-nowrap border-b-[3px] px-4 py-2.5 text-[16px] font-semibold ${isActive ? "border-[#0E6B78] text-[#10263A]" : "border-transparent text-[#6B8392] hover:text-[#10263A]"}`;
