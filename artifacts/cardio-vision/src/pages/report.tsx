import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import { AlertTriangle, Loader2 } from "lucide-react";
import { getApiUrl } from "@/lib/utils";
import { printDocument } from "@/lib/desktop-bridge";
import type { PartialAnalysis } from "@/hooks/use-analyze-stream";
import { PrintableReport } from "@/components/cardio/printable-report";
import { ReportHeader } from "@/components/cardio/report-header";

type ReportData = PartialAnalysis & { id: string; original_image?: string; created_at?: string };

export default function ReportPage() {
  const [, params] = useRoute("/report/:id");
  const reportId = params?.id;
  const [report, setReport] = useState<ReportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!reportId) return;
    const controller = new AbortController();
    let printTimer: ReturnType<typeof setTimeout> | undefined;
    setLoading(true); setError(null); setReport(null);
    const token = new URLSearchParams(window.location.search).get("token") || "";
    const baseUrl = getApiUrl().replace(/\/$/, "");
    void fetch(`${baseUrl}/api/cardio/report/${encodeURIComponent(reportId)}?token=${encodeURIComponent(token)}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(`Could not load research report (${response.status})`);
        return response.json() as Promise<ReportData>;
      }).then(data => {
        if (controller.signal.aborted) return;
        setReport(data); setLoading(false);
        if (new URLSearchParams(window.location.search).get("print") === "1") printTimer = setTimeout(() => void printDocument(), 1500);
      }).catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Report unavailable"); setLoading(false);
      });
    return () => { controller.abort(); if (printTimer) clearTimeout(printTimer); };
  }, [reportId]);
  if (loading) return <div className="min-h-screen flex flex-col items-center justify-center gap-4"><Loader2 className="animate-spin" /><p>Loading research report…</p></div>;
  if (error || !report) return <div className="min-h-screen flex flex-col items-center justify-center gap-4"><AlertTriangle /><p>{error || "Report unavailable"}</p><Link href="/">Return to Home</Link></div>;
  return <main className="min-h-screen bg-background pt-12 pb-8 px-4">
    <ReportHeader />
    <PrintableReport result={report} originalImage={report.original_image} recordId={report.id} createdAt={report.created_at} />
  </main>;
}
