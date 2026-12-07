import { getApiUrl } from "../../lib/utils";
import { useState } from "react";
import { Activity, Loader2, AlertTriangle } from "lucide-react";
import { useLanguage } from "@/lib/language-context";

interface DoctorFeedbackProps {
  reportId: string | undefined;
  originalDiagnosis: string | undefined;
}

export function DoctorFeedback({ reportId, originalDiagnosis }: DoctorFeedbackProps) {
  const { lang } = useLanguage();
  const [feedbackState, setFeedbackState] = useState<'idle' | 'correcting' | 'submitting' | 'submitted' | 'error'>('idle');
  const [correction, setCorrection] = useState('');
  const [doctorNotes, setDoctorNotes] = useState('');

  const submitFeedback = async (isCorrect: boolean) => {
    setFeedbackState('submitting');
    try {
      const { setBaseUrl } = await import("@workspace/api-client-react");
      const baseUrl = getApiUrl() || "";
      const res = await fetch(`${baseUrl}/api/cardio/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId: reportId || 'unknown',
          originalDiagnosis: originalDiagnosis,
          doctorCorrection: isCorrect ? null : correction,
          doctorNotes: doctorNotes,
        })
      });
      if (!res.ok) throw new Error("Failed to submit");
      setFeedbackState('submitted');
    } catch (err) {
      setFeedbackState('error');
    }
  };

  return (
    <div className="bg-black/20 p-5 sm:p-6 rounded-2xl border border-white/20">
      <div className="flex items-center gap-3 mb-4">
        <div className="p-2 rounded-xl bg-white/10"><Activity className="w-5 h-5 text-blue-400" /></div>
        <h3 className="text-[19px] sm:text-[20px] font-bold text-white">
          Doctor Feedback
        </h3>
      </div>

      {feedbackState === 'idle' && (
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            onClick={() => submitFeedback(true)}
            className="flex-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 py-3 rounded-xl text-[14px] sm:text-[15px] font-bold transition-all shadow-sm"
          >
            Confirm Diagnosis
          </button>
          <button
            onClick={() => setFeedbackState('correcting')}
            className="flex-1 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 py-3 rounded-xl text-[14px] sm:text-[15px] font-bold transition-all shadow-sm"
          >
            Correct Diagnosis
          </button>
        </div>
      )}

      {feedbackState === 'correcting' && (
        <div className="space-y-4 animate-in fade-in slide-in-from-top-4">
          <div>
            <label className="text-[14px] sm:text-[15px] text-white/80 font-medium mb-1.5 block">
              Correct Diagnosis
            </label>
            <select
              value={correction}
              onChange={(e) => setCorrection(e.target.value)}
              className="w-full bg-black/40 border border-white/20 rounded-xl px-4 py-3 text-white text-[15px] outline-none focus:border-blue-500/50"
            >
              <option value="">Select diagnosis...</option>
              <option value="Normal">Normal</option>
              <option value="Mild">Mild</option>
              <option value="Moderate">Moderate</option>
              <option value="Severe">Severe</option>
              <option value="Proliferative">Proliferative</option>
            </select>
          </div>
          <div>
            <label className="text-[14px] sm:text-[15px] text-white/80 font-medium mb-1.5 block">
              Doctor Notes
            </label>
            <textarea
              value={doctorNotes}
              onChange={(e) => setDoctorNotes(e.target.value)}
              className="w-full bg-black/40 border border-white/20 rounded-xl px-4 py-3 text-white text-[15px] outline-none focus:border-blue-500/50 h-24 resize-none leading-relaxed"
              placeholder="Write your notes here (optional)..."
            />
          </div>
          <div className="flex gap-3">
            <button
              onClick={() => submitFeedback(false)}
              disabled={!correction}
              className="flex-1 bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 border border-blue-500/30 py-3 rounded-xl text-[14px] sm:text-[15px] font-bold transition-all disabled:opacity-50"
            >
              Submit Correction
            </button>
            <button
              onClick={() => setFeedbackState('idle')}
              className="px-6 bg-white/5 hover:bg-white/10 text-white border border-white/10 py-3 rounded-xl text-[14px] sm:text-[15px] font-bold transition-all"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {(feedbackState === 'submitting' || feedbackState === 'submitted' || feedbackState === 'error') && (
        <div className="flex flex-col items-center justify-center py-6 text-center">
          {feedbackState === 'submitting' && <Loader2 className="w-8 h-8 text-blue-400 animate-spin mb-3" />}
          {feedbackState === 'submitted' && <div className="w-12 h-12 bg-emerald-500/20 rounded-full flex items-center justify-center text-emerald-400 mb-3 text-2xl">✓</div>}
          {feedbackState === 'error' && <AlertTriangle className="w-8 h-8 text-rose-400 mb-3" />}
          
          <p className="text-white font-bold text-lg">
            {feedbackState === 'submitting' && "Saving..."}
            {feedbackState === 'submitted' && "Saved successfully. Thank you!"}
            {feedbackState === 'error' && "Error saving feedback."}
          </p>
          {feedbackState === 'error' && (
            <button onClick={() => setFeedbackState('idle')} className="mt-4 text-sm text-white/50 hover:text-white underline">
              Try again
            </button>
          )}
        </div>
      )}
    </div>
  );
}
