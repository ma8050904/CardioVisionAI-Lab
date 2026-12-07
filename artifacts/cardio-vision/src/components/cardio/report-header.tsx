import { Link } from "wouter";
import { ArrowRight, Download } from "lucide-react";
import { printDocument } from "@/lib/desktop-bridge";

export function ReportHeader() {
  return (
    <div className="max-w-6xl mx-auto mb-8 flex justify-between items-center no-print print:hidden">
      <Link href="/">
        <button className="flex items-center gap-2 text-sm text-white/60 hover:text-white transition-colors">
          <ArrowRight className="w-4 h-4 rotate-180" />
          <span>Back to Home</span>
        </button>
      </Link>
      <button
        onClick={() => void printDocument()}
        className="px-5 py-2.5 rounded-xl bg-white/10 border border-white/20 hover:bg-white/20 text-white font-bold transition-all flex items-center gap-2"
      >
        <Download className="w-4 h-4" />
        <span>Save as PDF / Print</span>
      </button>
    </div>
  );
}
