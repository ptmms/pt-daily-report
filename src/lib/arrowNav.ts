// 입력 칸 사이를 ↑↓←→ 로 옮겨 다닌다. 글자 칸에서 ←→ 는 커서가 끝에 닿았을 때만 옆 칸으로 넘어간다.
// 숫자·날짜·시간 칸과 목록 상자는 화살표를 자기 값 바꾸기에 쓰므로 건드리지 않는다.
const SEL = 'input:not([type=hidden]):not([type=number]):not([type=date]):not([type=time]):not([type=file]):not(:disabled), [data-nav]:not(:disabled)';

export function arrowNav(e: KeyboardEvent) {
  const dir = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" }[e.key] as "up" | "down" | "left" | "right" | undefined;
  if (!dir || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
  const el = e.target as HTMLElement;
  if (!(el instanceof HTMLElement) || !el.matches(SEL)) return;
  if (el instanceof HTMLInputElement && (el.type === "text" || el.type === "password" || el.type === "search" || el.type === "") && el.selectionStart != null) {
    if (dir === "left" && (el.selectionStart > 0 || el.selectionEnd !== el.selectionStart)) return;
    if (dir === "right" && (el.selectionEnd ?? 0) < el.value.length) return;
  }
  const scope = el.closest("main, [role=dialog]") ?? document.body;
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best: HTMLElement | null = null, bestScore = Infinity;
  for (const c of scope.querySelectorAll<HTMLElement>(SEL)) {
    if (c === el || c.closest("fieldset:disabled")) continue;
    const b = c.getBoundingClientRect();
    if (!b.width || !b.height) continue;
    const dx = b.left + b.width / 2 - cx, dy = b.top + b.height / 2 - cy;
    const horiz = dir === "left" || dir === "right";
    const main = horiz ? (dir === "left" ? -dx : dx) : dir === "up" ? -dy : dy;
    if (main <= 4) continue;
    if (horiz && Math.abs(dy) > Math.max(r.height, b.height)) continue;
    // 위아래는 같은 열(왼쪽 끝이 가까운 칸)을 먼저 고른다.
    const side = horiz ? Math.abs(dy) : Math.min(Math.abs(b.left - r.left), Math.abs(dx));
    const s = main + side * 3;
    if (s < bestScore) { bestScore = s; best = c; }
  }
  if (!best) return;
  e.preventDefault();
  best.focus();
  if (best instanceof HTMLInputElement && best.type === "text") { const n = best.value.length; best.setSelectionRange(n, n); }
}
