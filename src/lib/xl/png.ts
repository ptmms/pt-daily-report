// 그래프 그림을 작게 만든다. 그래프는 색이 몇 가지뿐이라 색표(팔레트) PNG 로 바꾸면 보이는 모습은 그대로면서 파일이 열 배쯤 작아진다.

const table = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(data.length + 12), v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  v.setUint32(data.length + 8, crc(out.subarray(4, data.length + 8)));
  return out;
}
const plain = (c: HTMLCanvasElement) => Uint8Array.from(atob(c.toDataURL("image/png").split(",")[1]), x => x.charCodeAt(0));

/** 캔버스나 그림을 흰 바탕의 256색 PNG 로 바꾼다. */
export async function smallPng(el: HTMLCanvasElement | HTMLImageElement): Promise<Uint8Array> {
  const w = "naturalWidth" in el ? el.naturalWidth : el.width, h = "naturalHeight" in el ? el.naturalHeight : el.height;
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h }), g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.drawImage(el, 0, 0);
  if (!("CompressionStream" in window)) return plain(canvas);
  const px = new Uint32Array(g.getImageData(0, 0, w, h).data.buffer), count = new Map<number, number>();
  for (let i = 0; i < px.length;) { const c = px[i]; let n = i + 1; while (n < px.length && px[n] === c) n++; count.set(c, (count.get(c) ?? 0) + n - i); i = n; }
  // 많이 쓴 색은 그대로 두고, 글자 가장자리의 드문 색은 가장 비슷한 색으로 바꾼다.
  const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 256).map(x => x[0]), at = new Map(top.map((c, i) => [c, i])), near = new Map<number, number>();
  const find = (c: number) => {
    const have = at.get(c); if (have !== undefined) return have;
    const k = c & 0xf8f8f8; let best = near.get(k);
    if (best === undefined) {
      let least = Infinity; best = 0;
      for (let i = 0; i < top.length; i++) { const t = top[i], r = (t & 255) - (c & 255), gg = ((t >> 8) & 255) - ((c >> 8) & 255), b = ((t >> 16) & 255) - ((c >> 16) & 255), d = r * r + gg * gg + b * b; if (d < least) { least = d; best = i; } }
      near.set(k, best);
    }
    return best;
  };
  const raw = new Uint8Array((w + 1) * h);
  let was = -1, idx = 0;
  for (let y = 0, i = 0, o = 0; y < h; y++) { o++; for (let x = 0; x < w; x++) { const c = px[i++]; if (c !== was) { was = c; idx = find(c); } raw[o++] = idx; } }
  const packed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, w); v.setUint32(4, h); head.set([8, 3, 0, 0, 0], 8);
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk("IHDR", head), chunk("PLTE", Uint8Array.from(top.flatMap(c => [c & 255, (c >> 8) & 255, (c >> 16) & 255]))), chunk("IDAT", packed), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let p = 0; for (const x of parts) { out.set(x, p); p += x.length; }
  return out;
}
