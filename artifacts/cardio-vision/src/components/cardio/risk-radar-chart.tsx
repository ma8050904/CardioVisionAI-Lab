import { useLanguage } from "@/lib/language-context";

type Detection = { label: string; confidence: number; box: number[] };
interface RiskRadarChartProps {
  yoloBoxes?: Detection[] | null;
  className?: string;
  diagnosis?: string;
  riskPercent?: number;
  confidence?: number;
}
export function RiskRadarChart({ yoloBoxes, className }: RiskRadarChartProps) {
  return <section className={className || "p-4 text-white"}>
    <h3 className="font-bold mb-4">YOLO Detections</h3>
    {!yoloBoxes ? <p>Detections unavailable</p>
      : yoloBoxes.length === 0 ? <p>No lesions detected with the current detection settings</p>
      : <ul className="space-y-3">{yoloBoxes.map((box, i) => <li key={i} className="flex justify-between gap-3 text-sm">
        <span>{box.label}</span><span dir="ltr">{(box.confidence * 100).toFixed(1)}%</span>
      </li>)}</ul>}
    <p className="text-xs text-white/60 mt-4">Percentages reflect confidence per detection, not lesion prevalence.</p>
  </section>;
}
