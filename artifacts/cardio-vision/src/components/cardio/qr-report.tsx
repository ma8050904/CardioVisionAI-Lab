import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Share2, Download, Check, Copy } from "lucide-react";
import { motion } from "framer-motion";
import { useLanguage } from "@/lib/language-context";
import { copyText } from "@/lib/desktop-bridge";
import { AnalysisResult } from "@workspace/api-client-react";
import type { PartialAnalysis } from "@/hooks/use-analyze-stream";

interface QrReportProps {
  result: AnalysisResult | PartialAnalysis;
}

export function QrReport({ result }: QrReportProps) {
  const { lang, t } = useLanguage();
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState<boolean>(false);

  // Compute the full report URL dynamically
  const localIp = (result as any).local_ip;
  let origin = window.location.origin;
  
  // If we are on localhost, try to replace with the network IP so phones can access it
  if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
    if (localIp && localIp !== "localhost" && localIp !== "127.0.0.1") {
      origin = window.location.origin.replace(window.location.hostname, localIp);
    } else {
      // Fallback if localIp is missing: try to guess from common local IPs or just use the current hostname
      // We will leave it as is if we can't find a better one, but we warn in console
      console.warn("QR Code might not work on mobile because local_ip is missing or localhost.");
    }
  }

  const reportId = (result as any).report_id;
  const reportToken = (result as any).reportToken;
  // Always link to the report page, even if reportId is still resolving (though it shouldn't be).
  // Append ?print=1 so the phone will auto-open the PDF print dialog.
  const tokenParam = reportToken ? `&token=${reportToken}` : "";
  const reportUrl = reportId ? `${origin}/report/${reportId}?print=1${tokenParam}` : `${origin}/?error=no_report`;

  console.log("QR Code Diagnostics:", {
    localIp,
    reportId,
    origin,
    reportUrl,
    hostname: window.location.hostname
  });

  useEffect(() => {
    QRCode.toDataURL(
      reportUrl,
      {
        width: 512,
        margin: 2,
        color: {
          dark: "#0F172A", // Slate 900
          light: "#FFFFFF",
        },
      },
      (err, url) => {
        if (err) {
          console.error("Failed to generate QR Code:", err);
        } else {
          setQrDataUrl(url);
        }
      }
    );
  }, [reportUrl]);

  // Handle native Web Share or clipboard copy fallback
  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: "CardioVision Diagnostic Report",
          text: `CardioVision AI Retinal & Cardiac Report:`,
          url: reportUrl,
        });
      } catch (e) {
        console.warn("User cancelled or share failed:", e);
      }
    } else {
      // Fallback: Copy to clipboard (with native WKWebView bridge fallback)
      try {
        const ok = await copyText(reportUrl);
        if (ok) {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }
      } catch (e) {
        console.error("Clipboard copy failed:", e);
      }
    }
  };

  const handleDownload = () => {
    if (!qrDataUrl) return;
    const link = document.createElement("a");
    link.href = qrDataUrl;
    link.download = `cardiovision-report-${result.diagnosis ?? "scan"}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="bg-white/10 p-6 rounded-3xl border border-white/20 shadow-md flex flex-col items-center text-center">
      {/* Header */}
      <div className="w-full border-b border-white/10 pb-3 mb-5 text-center">
        <h4 className="text-lg font-bold text-white">
          Shareable Report QR Code
        </h4>
        <p className="text-xs text-white/50 mt-1">
          Scan this code to instantly share the clinical report with your doctor
        </p>
      </div>

      {/* QR Code Frame */}
      <div className="relative p-3 bg-white rounded-2xl shadow-inner mb-6 group overflow-hidden">
        {qrDataUrl ? (
          <img
            src={qrDataUrl}
            alt="Report QR Code"
            className="w-60 h-60 object-contain rounded-lg transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="w-60 h-60 flex items-center justify-center text-slate-500 font-sans text-xs">
            Generating...
          </div>
        )}
      </div>

      {/* Buttons */}
      <div className="flex gap-3 w-full justify-center">
        {/* Share / Copy Button */}
        <motion.button
          onClick={handleShare}
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.97 }}
          className="flex-1 max-w-[160px] py-2.5 px-4 bg-[#1A87C5] hover:bg-[#1da6e8] text-white rounded-xl font-semibold flex items-center justify-center gap-2 shadow-md transition-all text-xs md:text-sm cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-4 h-4 text-green-300" />
              <span>Copied</span>
            </>
          ) : (
            <>
              {typeof navigator.share !== "undefined" ? <Share2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>Share</span>
            </>
          )}
        </motion.button>

        {/* Download QR Button */}
        <motion.button
          onClick={handleDownload}
          disabled={!qrDataUrl}
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.97 }}
          className="flex-1 max-w-[160px] py-2.5 px-4 bg-white/10 hover:bg-white/20 border border-white/20 text-white rounded-xl font-semibold flex items-center justify-center gap-2 transition-all text-xs md:text-sm cursor-pointer disabled:opacity-40"
        >
          <Download className="w-4 h-4" />
          <span>Download QR</span>
        </motion.button>
      </div>
    </div>
  );
}
