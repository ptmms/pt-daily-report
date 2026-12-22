import { useEffect, useRef } from "react";
import { Chart as C, type ChartConfiguration } from "chart.js/auto";

C.defaults.font.family = '"Pretendard Variable", Pretendard, "Malgun Gothic", sans-serif';
C.defaults.color = "#3B5566";

export default function Chart({ config, label, height = 280 }: { config: ChartConfiguration; label: string; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const chart = useRef<C | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    chart.current?.destroy();
    chart.current = new C(ref.current, { ...config, options: { responsive: true, maintainAspectRatio: false, animation: false, ...config.options } });
    return () => { chart.current?.destroy(); chart.current = null; };
  }, [config]);
  return <div style={{ height }}><canvas ref={ref} role="img" aria-label={label} /></div>;
}
