/** 글을 복사한다. 병원 안 다른 PC 에서 http 주소로 열면 clipboard 를 쓸 수 없어 예전 방법으로 한다. near 는 열려 있는 창(dialog) 안의 칸. */
export async function copy(text: string, near: HTMLElement) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 아래로 */ }
  const t = document.createElement("textarea");
  t.value = text; t.style.position = "fixed"; t.style.opacity = "0";
  near.append(t); t.select();
  try { return document.execCommand("copy"); } catch { return false; } finally { t.remove(); }
}
