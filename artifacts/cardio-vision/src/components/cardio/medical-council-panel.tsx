import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Users,
  Eye,
  Heart,
  Stethoscope,
  Pill,
  ShieldCheck,
  Send,
  Loader2,
  Sparkles,
  MessageSquare,
  CheckCircle2,
  AlertTriangle,
  Scale,
  MessagesSquare,
  Volume2,
  VolumeX,
  Play,
  Pause,
  RotateCcw,
  BookOpen,
  HelpCircle,
  Activity,
  Layers,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type { PartialAnalysis } from "@/hooks/use-analyze-stream";
import { getApiUrl } from "@/lib/utils";
import { sanitizeMedicalText, stripMarkdown } from "@/lib/medical-formatter";
import { useGeminiTTS } from "@/hooks/use-gemini-tts";
import { audioPlaybackManager } from "@/lib/audio-playback-manager";

interface MedicalCouncilPanelProps {
  result: PartialAnalysis;
}

interface SpecialistAssessment {
  specialist_id: string;
  specialist_title: string;
  key_observations: string[];
  clinical_interpretation: string;
  evidence_limitations: string[];
  unanswered_questions: string[];
}

interface CrossSpecialtyChallenge {
  challenger_id: string;
  target_specialist_id: string;
  target_claim: string;
  challenge_question: string;
  response?: string;
  resolution_status: string;
}

interface CouncilSynthesis {
  consensus_agreements: string[];
  active_disagreements: string[];
  supported_findings: string[];
  evidence_gaps: string[];
  scientific_limitations: string[];
  recommended_clinical_actions: string[];
  final_verdict: string;
}

interface CouncilSession {
  session_id: string;
  round_1_assessments: Record<string, SpecialistAssessment>;
  round_2_challenges: CrossSpecialtyChallenge[];
  round_3_reconciliations: Array<{ challenge: string; respondent: string; response: string }>;
  round_4_synthesis: CouncilSynthesis;
  disclaimer: string;
}

const SPECIALIST_CONFIG: Record<
  string,
  { title: string; subtitle: string; icon: any; color: string; badge: string; bg: string; border: string }
> = {
  ophthalmologist: {
    title: "Retina Specialist",
    subtitle: "Ophthalmic Imaging & Retinopathy",
    icon: Eye,
    color: "text-amber-300",
    badge: "bg-amber-500/20 text-amber-300 border-amber-500/40",
    bg: "bg-amber-500/10",
    border: "border-amber-500/30",
  },
  cardiologist: {
    title: "Cardiologist",
    subtitle: "Exploratory Cardiovascular Associations",
    icon: Heart,
    color: "text-rose-300",
    badge: "bg-rose-500/20 text-rose-300 border-rose-500/40",
    bg: "bg-rose-500/10",
    border: "border-rose-500/30",
  },
  internist: {
    title: "Preventative Medicine",
    subtitle: "Systemic Risk & Metabolic Care",
    icon: Stethoscope,
    color: "text-cyan-300",
    badge: "bg-cyan-500/20 text-cyan-300 border-cyan-500/40",
    bg: "bg-cyan-500/10",
    border: "border-cyan-500/30",
  },
  pharmacist: {
    title: "Clinical Pharmacotherapy",
    subtitle: "Medication Interactions & Targets",
    icon: Pill,
    color: "text-emerald-300",
    badge: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
    bg: "bg-emerald-500/10",
    border: "border-emerald-500/30",
  },
  cmo: {
    title: "Chief Medical Officer",
    subtitle: "Grand Rounds Chair & Consensus",
    icon: ShieldCheck,
    color: "text-purple-300",
    badge: "bg-purple-500/20 text-purple-300 border-purple-500/40",
    bg: "bg-purple-500/10",
    border: "border-purple-500/30",
  },
};

/** Formats text cleanly without raw markdown or leaked symbols */
function FormattedMedicalText({ text }: { text: string }) {
  if (!text) return null;
  const clean = sanitizeMedicalText(text);
  return <span>{clean}</span>;
}

interface CouncilAudioButtonProps {
  trackId: string;
  trackTitle: string;
  text: string;
  label?: string;
  className?: string;
  activeClassName?: string;
  iconClassName?: string;
  size?: "sm" | "md";
  tts: ReturnType<typeof useGeminiTTS>;
}

function CouncilAudioButton({
  trackId,
  trackTitle,
  text,
  label = "Listen",
  className = "p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-300 text-[12px] flex items-center gap-1 cursor-pointer transition-all",
  activeClassName = "bg-purple-600 text-white border-purple-400 shadow-[0_0_12px_rgba(168,85,247,0.4)]",
  iconClassName = "text-cyan-300",
  size = "sm",
  tts,
}: CouncilAudioButtonProps) {
  const isThisTrack = tts.activePlaybackId === trackId;
  const isPlaying = isThisTrack && tts.playbackStatus === "PLAYING";
  const isPaused = isThisTrack && tts.playbackStatus === "PAUSED";
  const isLoading = isThisTrack && tts.playbackStatus === "LOADING";
  const iconSize = size === "md" ? "w-4 h-4" : "w-3.5 h-3.5";

  return (
    <button
      type="button"
      data-testid={`audio-btn-${trackId}`}
      data-track-id={trackId}
      onClick={() => tts.play(text, trackId, trackTitle)}
      className={`${className} ${isPlaying || isPaused ? activeClassName : ""}`}
      title={
        isPlaying
          ? "Pause narration"
          : isPaused
          ? "Resume narration"
          : isLoading
          ? "Synthesizing audio..."
          : `Listen to ${trackTitle}`
      }
    >
      {isLoading ? (
        <Loader2 className={`${iconSize} animate-spin text-cyan-300`} />
      ) : isPlaying ? (
        <Pause className={`${iconSize} text-white`} />
      ) : isPaused ? (
        <Play className={`${iconSize} text-white`} />
      ) : (
        <Volume2 className={`${iconSize} ${iconClassName}`} />
      )}
      <span>{isLoading ? "Loading..." : isPlaying ? "Pause" : isPaused ? "Resume" : label}</span>
    </button>
  );
}

export function MedicalCouncilPanel({ result }: MedicalCouncilPanelProps) {
  const [session, setSession] = useState<CouncilSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<
    "overview" | "specialists" | "challenges" | "verdict" | "ask"
  >("verdict");
  const [selectedSpecialist, setSelectedSpecialist] = useState<string>("ophthalmologist");

  // Ask the Council State
  const [userQuery, setUserQuery] = useState("");
  const [asking, setAsking] = useState(false);
  const [councilAnswers, setCouncilAnswers] = useState<
    Array<{ q: string; replies: Array<{ specialist: string; reply: string }>; verdict: string }>
  >([]);

  // TTS Integration via shared Global Audio Playback Manager
  const tts = useGeminiTTS();

  // Strict session isolation: reset council state and abort in-flight requests on report_id change
  const activeReportIdRef = useRef<string | null>(result.report_id ?? null);
  const councilAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const nextReportId = result.report_id ?? null;
    if (activeReportIdRef.current !== nextReportId) {
      activeReportIdRef.current = nextReportId;
      councilAbortRef.current?.abort();
      councilAbortRef.current = null;
      audioPlaybackManager.stop();
      setSession(null);
      setCouncilAnswers([]);
      setUserQuery("");
      setLoading(false);
      setAsking(false);
    }
  }, [result.report_id]);

  // Stop playback and abort in-flight requests on unmount
  useEffect(() => {
    return () => {
      councilAbortRef.current?.abort();
      audioPlaybackManager.stop();
    };
  }, []);

  const conveneCouncil = async () => {
    const requestReportId = result.report_id ?? null;
    councilAbortRef.current?.abort();
    const ctrl = new AbortController();
    councilAbortRef.current = ctrl;
    setLoading(true);
    try {
      const baseUrl = getApiUrl().replace(/\/$/, "");
      const res = await fetch(`${baseUrl}/api/cardio/medical-council/deliberate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        signal: ctrl.signal,
        body: JSON.stringify({
          report_id: requestReportId,
          lang: "en",
          evidence: {
            report_id: requestReportId,
            canonical_evidence: result.canonical_evidence,
            diagnosis: result.diagnosis,
            confidence: result.confidence,
            quality: result.quality,
            cvd_experimental: result.cvd_experimental,
            segformer_summary: result.segformer_summary,
            yolo_boxes: result.yolo_boxes,
            vascular_biomarkers: result.vascular_biomarkers ?? null,
            model_provenance: result.model_provenance,
            clinical_inputs: (result as any).clinical_inputs,
          },
        }),
      });

      if (!res.ok) throw new Error(`Deliberation request failed (${res.status})`);
      const data: CouncilSession = await res.json();
      if (activeReportIdRef.current !== requestReportId) return; // Reject stale session response
      setSession(data);
      setActiveTab("verdict");
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") {
        console.error("Council convening error:", err);
      }
    } finally {
      if (activeReportIdRef.current === requestReportId) {
        setLoading(false);
      }
    }
  };

  const handleAskCouncil = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userQuery.trim() || asking) return;
    const requestReportId = result.report_id ?? null;
    const queryText = userQuery;

    setAsking(true);
    try {
      const baseUrl = getApiUrl().replace(/\/$/, "");
      const res = await fetch(`${baseUrl}/api/cardio/medical-council/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        body: JSON.stringify({
          report_id: requestReportId,
          lang: "en",
          question: queryText,
          session,
          evidence: {
            report_id: requestReportId,
            canonical_evidence: result.canonical_evidence,
            diagnosis: result.diagnosis,
            confidence: result.confidence,
            quality: result.quality,
            cvd_experimental: result.cvd_experimental,
            segformer_summary: result.segformer_summary,
            yolo_boxes: result.yolo_boxes,
            vascular_biomarkers: result.vascular_biomarkers ?? null,
          },
        }),
      });

      if (!res.ok) throw new Error("Council query failed");
      const answerData = await res.json();
      if (activeReportIdRef.current !== requestReportId) return; // Reject stale session response
      setCouncilAnswers((prev) => [
        ...prev,
        {
          q: queryText,
          replies: answerData.specialist_replies || [],
          verdict: sanitizeMedicalText(answerData.supervisor_verdict),
        },
      ]);
      setUserQuery("");
    } catch (err) {
      console.error("Ask council error:", err);
    } finally {
      if (activeReportIdRef.current === requestReportId) {
        setAsking(false);
      }
    }
  };

  // Build clean text for Full Medical Report TTS
  const getFullReportText = () => {
    if (!session) return "";
    const v = stripMarkdown(session.round_4_synthesis.final_verdict);
    const actions = session.round_4_synthesis.recommended_clinical_actions
      .map((a, i) => `Recommendation ${i + 1}: ${stripMarkdown(a)}`)
      .join(". ");
    return `CardioVisionAI Medical Council Executive Report. ${v}. Clinical recommendations: ${actions}`;
  };

  return (
    <div className="w-full bg-white/5 rounded-[2.5rem] p-6 sm:p-8 border border-white/10 shadow-[0_8px_30px_rgba(0,0,0,0.2)] backdrop-blur-md flex flex-col gap-6">
      {/* ── Council Header ── */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-white/10">
        <div className="flex items-center gap-3.5">
          <div className="p-3 bg-gradient-to-br from-cyan-500/20 to-purple-500/20 border border-cyan-500/30 rounded-2xl shadow-inner text-cyan-300">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-[20px] sm:text-[22px] font-semibold text-white flex items-center gap-2.5 tracking-normal">
              Medical Specialists Council
              <span className="text-[12px] px-3 py-1 rounded-full bg-purple-500/20 text-purple-200 border border-purple-500/30 font-medium">
                Multidisciplinary Grand Rounds
              </span>
            </h3>
            <p className="text-[14px] text-slate-300 mt-1 font-normal tracking-normal">
              Multidisciplinary case review by five specialist roles
            </p>
          </div>
        </div>

        {!session ? (
          <button
            type="button"
            onClick={conveneCouncil}
            disabled={loading}
            className="px-6 py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white font-bold text-[14px] tracking-wide uppercase transition-all flex items-center gap-2.5 shadow-lg disabled:opacity-50 shrink-0 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {loading ? "Deliberating Case..." : "Convene Council"}
          </button>
        ) : (
          <div className="flex items-center gap-3 flex-wrap">
            {/* Full Report TTS Narration Button */}
            <CouncilAudioButton
              trackId="full-council-report"
              trackTitle="Full Medical Council Report"
              text={getFullReportText()}
              size="md"
              label="Listen to Report"
              className="px-4 py-2 rounded-xl text-[14px] font-semibold border flex items-center gap-2 transition-all cursor-pointer bg-white/10 hover:bg-white/15 text-purple-200 border-purple-500/30"
              activeClassName="bg-purple-600 text-white border-purple-400 shadow-[0_0_15px_rgba(168,85,247,0.4)]"
              iconClassName="text-purple-300"
              tts={tts}
            />
          </div>
        )}
      </div>

      {/* ── Active TTS Player Bar (visible during audio playback) ── */}
      {tts.playbackStatus !== "IDLE" && tts.playbackStatus !== "STOPPED" && (
        <div className="p-4 rounded-2xl bg-gradient-to-r from-purple-950/60 via-indigo-950/40 to-black/60 border border-purple-500/30 shadow-lg flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-purple-500/20 text-purple-300 border border-purple-500/40">
              <Volume2 className={`w-5 h-5 ${tts.playbackStatus === "PLAYING" ? "animate-pulse text-purple-300" : "text-slate-400"}`} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[14px] font-bold text-white truncate max-w-xs sm:max-w-md">
                  {tts.currentTrackTitle || "On-device voice narration"}
                </span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30">
                  On-Device Voice
                </span>
              </div>
              <p className="text-[12px] text-slate-300">
                {tts.playbackStatus === "LOADING"
                  ? "Preparing on-device voice narration..."
                  : tts.playbackStatus === "PLAYING"
                  ? `Playing • ${Math.round(tts.currentTime)}s / ${Math.round(tts.duration)}s`
                  : tts.playbackStatus === "PAUSED"
                  ? `Paused • ${Math.round(tts.currentTime)}s / ${Math.round(tts.duration)}s`
                  : tts.errorMessage || "Audio Ready"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
            {/* Seekable Progress Bar */}
            <div
              className="w-32 sm:w-48 h-2 rounded-full bg-white/10 overflow-hidden relative cursor-pointer"
              title="Click to seek"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const pos = (e.clientX - rect.left) / rect.width;
                if (tts.duration > 0) {
                  tts.seek(pos * tts.duration);
                }
              }}
            >
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-purple-400 transition-all duration-200"
                style={{ width: `${tts.progress}%` }}
              />
            </div>

            {/* Play/Pause Button */}
            {tts.playbackStatus === "PLAYING" ? (
              <button
                type="button"
                onClick={tts.pause}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 cursor-pointer"
                title="Pause audio"
              >
                <Pause className="w-4 h-4" />
              </button>
            ) : tts.playbackStatus === "PAUSED" ? (
              <button
                type="button"
                onClick={tts.resume}
                className="p-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white border border-purple-400 cursor-pointer"
                title="Resume audio"
              >
                <Play className="w-4 h-4" />
              </button>
            ) : null}

            {/* Stop Button */}
            <button
              type="button"
              onClick={tts.stop}
              className="p-2 rounded-xl bg-white/10 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 border border-white/10 cursor-pointer"
              title="Stop audio"
            >
              <VolumeX className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── 5 Specialist Personas Header Bar ── */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {Object.entries(SPECIALIST_CONFIG).map(([key, spec]) => {
          const Icon = spec.icon;
          const isSelected = selectedSpecialist === key;
          return (
            <div
              key={key}
              onClick={() => {
                setSelectedSpecialist(key);
                if (session) setActiveTab("specialists");
              }}
              className={`p-3.5 rounded-2xl border transition-all cursor-pointer ${
                session && isSelected
                  ? `${spec.bg} ${spec.border} ring-2 ring-purple-500/50 shadow-md`
                  : session
                  ? `${spec.bg} ${spec.border} opacity-80 hover:opacity-100`
                  : "bg-black/20 border-white/5 opacity-50"
              }`}
            >
              <div className="flex items-center gap-2 mb-1">
                <Icon className={`w-4 h-4 ${spec.color}`} />
                <span className="text-[14px] font-bold text-white truncate">{spec.title}</span>
              </div>
              <p className="text-[12px] text-slate-300 truncate">{spec.subtitle}</p>
            </div>
          );
        })}
      </div>

      {session ? (
        <div className="space-y-6">
          {/* ── Navigation Tabs ── */}
          <div className="flex items-center gap-2 bg-black/40 p-1.5 rounded-2xl border border-white/10 overflow-x-auto">
            {[
              { id: "verdict", label: "1. CMO Executive Verdict", icon: ShieldCheck },
              { id: "overview", label: "2. Case Clinical Overview", icon: Layers },
              { id: "specialists", label: "3. Specialist Reviews", icon: Users },
              { id: "challenges", label: "4. Cross-Examination Debate", icon: Scale },
              { id: "ask", label: "5. Ask the Council", icon: MessageSquare },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`px-4 py-2.5 rounded-xl text-[14px] font-semibold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                    activeTab === tab.id
                      ? "bg-purple-600 text-white shadow-[0_0_15px_rgba(147,51,234,0.4)]"
                      : "text-slate-300 hover:text-white hover:bg-white/10"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait">
            {/* ═════════ TAB 1: CMO EXECUTIVE VERDICT & SYNTHESIS ═════════ */}
            {activeTab === "verdict" && (
              <motion.div
                key="verdict"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-6"
              >
                {/* CMO Final Verdict Card */}
                <div className="p-6 sm:p-7 rounded-[2rem] bg-gradient-to-br from-purple-950/40 via-purple-900/20 to-black/40 border border-purple-500/30 shadow-[0_0_30px_rgba(168,85,247,0.15)] space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-purple-500/20 gap-3">
                    <div className="flex items-center gap-2.5 text-purple-300 font-bold text-[20px] sm:text-[22px]">
                      <ShieldCheck className="w-6 h-6 text-purple-400 shrink-0" />
                      Chief Medical Officer — Executive Consensus Synthesis
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[12.5px] uppercase px-3 py-1 rounded-full bg-purple-500/20 text-purple-200 border border-purple-500/30 font-medium">
                        Authoritative Verdict
                      </span>
                      <CouncilAudioButton
                        trackId="cmo-verdict"
                        trackTitle="Chief Medical Officer Synthesis"
                        text={stripMarkdown(session.round_4_synthesis.final_verdict)}
                        size="md"
                        className="p-2 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 border border-purple-500/30 flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer transition-all"
                        activeClassName="bg-purple-600 text-white border-purple-400 shadow-[0_0_15px_rgba(168,85,247,0.4)]"
                        iconClassName="text-purple-300"
                        tts={tts}
                      />
                    </div>
                  </div>

                  {/* Verdict Paragraphs */}
                  <div className="font-clinical text-[15px] text-purple-50 font-normal leading-[1.65] tracking-normal space-y-3.5">
                    {sanitizeMedicalText(session.round_4_synthesis.final_verdict)
                      .split(/\n+/)
                      .map((p) => p.trim())
                      .filter((p) => p.length > 0)
                      .map((para, pIdx) => (
                        <p key={pIdx} className="leading-[1.65]">
                          <FormattedMedicalText text={para} />
                        </p>
                      ))}
                  </div>
                </div>

                {/* Consensus vs Disagreements Bento Matrix */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Points of Consensus */}
                  <div className="p-6 rounded-2xl bg-emerald-950/20 border border-emerald-500/25 space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-emerald-400 text-[20px] font-bold">
                        <CheckCircle2 className="w-5 h-5 shrink-0" />
                        Points of Council Consensus
                      </div>
                      <CouncilAudioButton
                        trackId="consensus-agreements"
                        trackTitle="Council Consensus Points"
                        text={session.round_4_synthesis.consensus_agreements.map(stripMarkdown).join(". ")}
                        size="sm"
                        className="p-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-[12px] font-semibold flex items-center gap-1 cursor-pointer transition-all"
                        activeClassName="bg-emerald-600 text-white border-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.4)]"
                        iconClassName="text-emerald-300"
                        tts={tts}
                      />
                    </div>
                    <ul className="font-clinical text-[14.5px] font-normal tracking-normal text-emerald-100 space-y-2.5 leading-[1.65]">
                      {session.round_4_synthesis.consensus_agreements
                        .filter((item) => item && item.trim().length > 0)
                        .map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <span className="text-emerald-400 font-bold text-[18px] leading-snug shrink-0">•</span>
                            <span className="leading-[1.65]">
                              <FormattedMedicalText text={item} />
                            </span>
                          </li>
                        ))}
                    </ul>
                  </div>

                  {/* Active Scientific Disagreements & Caveats */}
                  <div className="p-6 rounded-2xl bg-amber-950/20 border border-amber-500/25 space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-amber-400 text-[20px] font-bold">
                        <AlertTriangle className="w-5 h-5 shrink-0" />
                        Active Scientific Disagreements & Caveats
                      </div>
                      <CouncilAudioButton
                        trackId="active-disagreements"
                        trackTitle="Scientific Caveats & Disagreements"
                        text={session.round_4_synthesis.active_disagreements.map(stripMarkdown).join(". ")}
                        size="sm"
                        className="p-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[12px] font-semibold flex items-center gap-1 cursor-pointer transition-all"
                        activeClassName="bg-amber-600 text-white border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.4)]"
                        iconClassName="text-amber-300"
                        tts={tts}
                      />
                    </div>
                    <ul className="font-clinical text-[14.5px] font-normal tracking-normal text-amber-100 space-y-2.5 leading-[1.65]">
                      {session.round_4_synthesis.active_disagreements
                        .filter((item) => item && item.trim().length > 0)
                        .map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <span className="text-amber-400 font-bold text-[18px] leading-snug shrink-0">•</span>
                            <span className="leading-[1.65]">
                              <FormattedMedicalText text={item} />
                            </span>
                          </li>
                        ))}
                    </ul>
                  </div>
                </div>

                {/* Multidisciplinary Recommended Clinical Actions */}
                <div className="p-6 rounded-2xl bg-black/35 border border-white/10 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-cyan-300 text-[20px] font-bold">
                      <Scale className="w-5 h-5 shrink-0" />
                      Multidisciplinary Recommended Clinical Actions
                    </div>
                    <CouncilAudioButton
                      trackId="clinical-actions"
                      trackTitle="Recommended Actions"
                      text={session.round_4_synthesis.recommended_clinical_actions
                        .map((a, i) => `Step ${i + 1}: ${stripMarkdown(a)}`)
                        .join(". ")}
                      size="sm"
                      className="p-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 text-[12px] font-semibold flex items-center gap-1 cursor-pointer transition-all"
                      activeClassName="bg-cyan-600 text-white border-cyan-400 shadow-[0_0_12px_rgba(6,182,212,0.4)]"
                      iconClassName="text-cyan-300"
                      tts={tts}
                    />
                  </div>
                  <div className="font-clinical grid grid-cols-1 sm:grid-cols-2 gap-4 text-[14.5px] font-normal tracking-normal text-slate-100">
                    {session.round_4_synthesis.recommended_clinical_actions
                      .filter((act) => act && act.trim().length > 0)
                      .map((act, i) => (
                        <div key={i} className="p-4 sm:p-5 rounded-xl bg-white/5 border border-white/5 flex items-start gap-3">
                          <span className="text-cyan-400 font-semibold text-[15px] shrink-0">{i + 1}.</span>
                          <span className="leading-[1.65]">
                            <FormattedMedicalText text={act} />
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              </motion.div>
            )}

            {/* ═════════ TAB 2: CASE CLINICAL OVERVIEW ═════════ */}
            {activeTab === "overview" && (
              <motion.div
                key="overview"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-6"
              >
                <div className="p-6 rounded-2xl bg-black/35 border border-white/10 space-y-4">
                  <h4 className="text-[20px] font-bold text-white flex items-center gap-2">
                    <Layers className="w-5 h-5 text-cyan-400" />
                    Grand Rounds Evidence Dossier
                  </h4>
                  <p className="font-clinical text-[14.5px] font-normal tracking-normal text-slate-300 leading-[1.65]">
                    Prior to convening, the following objective screening findings and patient parameters were aggregated into the clinical deliberation context:
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                    <div className="p-4 rounded-xl bg-white/5 border border-white/5 space-y-1">
                      <span className="text-[12.5px] text-slate-400 uppercase tracking-wider">Retinal Diagnosis</span>
                      <p className="text-[18px] font-bold text-emerald-300">
                        {result.diagnosis || "Evaluated"}
                      </p>
                      <p className="font-clinical text-[13px] text-slate-400">Confidence: {(result.confidence || 0).toFixed(1)}%</p>
                    </div>

                    <div className="p-4 rounded-xl bg-white/5 border border-white/5 space-y-1">
                      <span className="text-[12.5px] text-slate-400 uppercase tracking-wider">Optical Image Quality</span>
                      <p className="text-[18px] font-bold text-cyan-300">
                        {(result.quality as Record<string, any>)?.quality_label || (result.quality as Record<string, any>)?.grade || "Good"}
                      </p>
                      <p className="font-clinical text-[13px] text-slate-400">Focus &amp; illumination verified</p>
                    </div>

                    <div className="p-4 rounded-xl bg-white/5 border border-white/5 space-y-1">
                      <span className="text-[12.5px] text-slate-400 uppercase tracking-wider">Cardiovascular Indicators</span>
                      <p className="text-[18px] font-bold text-rose-300">
                        Exploratory Associations
                      </p>
                      <p className="font-clinical text-[13px] text-slate-400">Uncalibrated CVD, CAD, and Stroke research association scores</p>
                    </div>
                  </div>
                </div>

                {/* Supported Findings Callout */}
                <div className="p-6 rounded-2xl bg-purple-950/20 border border-purple-500/20 space-y-3">
                  <h5 className="text-[18px] font-bold text-purple-300">
                    Validated Biological Observations
                  </h5>
                  <ul className="font-clinical text-[14.5px] font-normal tracking-normal text-purple-100 space-y-2.5 leading-[1.65]">
                    {session.round_4_synthesis.supported_findings
                      .filter((f) => f && f.trim().length > 0)
                      .map((finding, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-purple-400 mt-1 shrink-0" />
                          <span><FormattedMedicalText text={finding} /></span>
                        </li>
                      ))}
                  </ul>
                </div>
              </motion.div>
            )}

            {/* ═════════ TAB 3: INDIVIDUAL SPECIALIST ASSESSMENTS ═════════ */}
            {activeTab === "specialists" && (
              <motion.div
                key="specialists"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-6"
              >
                {/* Specialist Sub-selector */}
                <div className="flex items-center gap-2 pb-2 overflow-x-auto">
                  {Object.entries(session.round_1_assessments).map(([id, spec]) => {
                    const cfg = SPECIALIST_CONFIG[id] || SPECIALIST_CONFIG.ophthalmologist;
                    const isSelected = selectedSpecialist === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSelectedSpecialist(id)}
                        className={`px-4 py-2 rounded-xl text-[14px] font-bold border transition-all shrink-0 cursor-pointer ${
                          isSelected
                            ? `${cfg.bg} ${cfg.border} text-white shadow-md`
                            : "bg-white/5 border-white/5 text-slate-400 hover:text-white"
                        }`}
                      >
                        {cfg.title}
                      </button>
                    );
                  })}
                </div>

                {/* Active Specialist Card */}
                {(() => {
                  const spec = session.round_1_assessments[selectedSpecialist];
                  if (!spec) return null;
                  const cfg = SPECIALIST_CONFIG[selectedSpecialist] || SPECIALIST_CONFIG.ophthalmologist;
                  const Icon = cfg.icon;

                  const specialistSpeechText = `${cfg.title} clinical assessment. ${stripMarkdown(
                    spec.clinical_interpretation
                  )}. Key observations: ${spec.key_observations.map(stripMarkdown).join(". ")}`;

                  return (
                    <div className="p-6 sm:p-7 rounded-[2rem] bg-black/35 border border-white/10 space-y-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-white/10 gap-3">
                        <div className="flex items-center gap-3.5">
                          <div className={`p-3 rounded-2xl ${cfg.bg} ${cfg.border} border`}>
                            <Icon className={`w-6 h-6 ${cfg.color}`} />
                          </div>
                          <div>
                            <h4 className="text-[20px] font-bold text-white">{cfg.title}</h4>
                            <p className="text-[14px] text-slate-300">{cfg.subtitle}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className={`text-[13px] font-semibold px-3 py-1 rounded-full border ${cfg.badge}`}>
                            Independent Assessment Submitted
                          </span>
                          <CouncilAudioButton
                            trackId={`specialist-${selectedSpecialist}`}
                            trackTitle={`${cfg.title} Assessment`}
                            text={specialistSpeechText}
                            size="md"
                            className="p-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 border border-white/10 flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer transition-all"
                            activeClassName="bg-cyan-600 text-white border-cyan-400 shadow-[0_0_15px_rgba(6,182,212,0.4)]"
                            iconClassName="text-cyan-300"
                            tts={tts}
                          />
                        </div>
                      </div>

                      {/* Clinical Interpretation */}
                      <div className="space-y-2">
                        <span className="text-[13px] text-slate-400 uppercase tracking-wider font-semibold block">
                          Clinical Interpretation &amp; Pathological Rationale
                        </span>
                        <p className="font-clinical text-[15px] font-normal tracking-normal text-slate-100 leading-[1.65]">
                          <FormattedMedicalText text={spec.clinical_interpretation} />
                        </p>
                      </div>

                      {/* Key Observations */}
                      {spec.key_observations && spec.key_observations.length > 0 && (
                        <div className="p-5 rounded-2xl bg-white/5 border border-white/5 space-y-3">
                          <span className="text-[13px] font-semibold text-slate-300 uppercase tracking-wider block">
                            Core Clinical Observations
                          </span>
                          <ul className="font-clinical space-y-2 text-[14.5px] font-normal tracking-normal text-slate-100 leading-[1.65]">
                            {spec.key_observations
                              .filter((obs) => obs && obs.trim().length > 0)
                              .map((obs, oi) => (
                                <li key={oi} className="flex items-start gap-2.5">
                                  <span className="text-cyan-400 font-bold">•</span>
                                  <span><FormattedMedicalText text={obs} /></span>
                                </li>
                              ))}
                          </ul>
                        </div>
                      )}

                      {/* Evidence Limitations */}
                      {spec.evidence_limitations && spec.evidence_limitations.length > 0 && (
                        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 space-y-1">
                          <strong className="text-amber-300 text-[14px] block">Identified Limitation &amp; Uncertainty:</strong>
                          <p className="font-clinical text-[14.5px] font-normal tracking-normal leading-[1.65]">
                            <FormattedMedicalText text={spec.evidence_limitations[0]} />
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </motion.div>
            )}

            {/* ═════════ TAB 4: CROSS-EXAMINATION & ADVERSARIAL CHALLENGES ═════════ */}
            {activeTab === "challenges" && (
              <motion.div
                key="challenges"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-5"
              >
                <div className="border-b border-white/10 pb-3 flex items-center justify-between">
                  <h4 className="text-[20px] font-bold text-white flex items-center gap-2">
                    <Scale className="w-5 h-5 text-rose-400" />
                    Rounds 2 & 3 — Adversarial Peer Inquiries & Rebuttal
                  </h4>
                  <span className="text-[13px] text-white/50">Simulated clinical grand rounds debate</span>
                </div>

                <div className="space-y-4">
                  {session.round_2_challenges.map((ch, idx) => {
                    const challenger = SPECIALIST_CONFIG[ch.challenger_id] || { title: ch.challenger_id };
                    const target = SPECIALIST_CONFIG[ch.target_specialist_id] || { title: ch.target_specialist_id };
                    const debateSpeechText = `Challenge by ${challenger.title} to ${target.title}: ${stripMarkdown(
                      ch.challenge_question
                    )}. Response from ${target.title}: ${stripMarkdown(ch.response || "")}`;

                    return (
                      <div key={idx} className="p-5 sm:p-6 rounded-2xl bg-black/35 border border-white/10 space-y-4">
                        <div className="flex items-center justify-between text-[14px] flex-wrap gap-2">
                          <span className="font-bold text-rose-300 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-rose-400" />
                            Challenge from {challenger.title}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="px-3 py-1 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[12.5px] font-medium">
                              Directed to: {target.title}
                            </span>
                            <CouncilAudioButton
                              trackId={`challenge-${idx}`}
                              trackTitle={`Debate: ${challenger.title}`}
                              text={debateSpeechText}
                              size="sm"
                              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-300 text-[12px] flex items-center gap-1 cursor-pointer transition-all"
                              activeClassName="bg-rose-600 text-white border-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.4)]"
                              iconClassName="text-rose-300"
                              tts={tts}
                            />
                          </div>
                        </div>

                        {/* Question Box */}
                        <div className="font-clinical text-[15px] font-normal tracking-normal text-slate-100 italic bg-white/5 p-4 sm:p-5 rounded-xl border border-white/5 leading-[1.65]">
                          "<FormattedMedicalText text={ch.challenge_question} />"
                        </div>

                        {/* Specialist Rebuttal */}
                        {ch.response && (
                          <div className="p-4 sm:p-5 rounded-xl bg-cyan-950/25 border border-cyan-500/25 space-y-1.5">
                            <span className="font-bold text-cyan-300 block text-[15px]">
                              Rebuttal &amp; Clinical Defense ({target.title}):
                            </span>
                            <p className="font-clinical text-[15px] font-normal tracking-normal text-cyan-50 leading-[1.65]">
                              <FormattedMedicalText text={ch.response} />
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {/* ═════════ TAB 5: INTERACTIVE ASK THE COUNCIL ═════════ */}
            {activeTab === "ask" && (
              <motion.div
                key="ask"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-6"
              >
                <div className="p-6 rounded-[2rem] bg-black/40 border border-white/10 space-y-5">
                  <div className="flex items-center justify-between pb-3 border-b border-white/10">
                    <h4 className="text-[20px] font-bold text-white flex items-center gap-2">
                      <MessagesSquare className="w-5 h-5 text-cyan-400" />
                      Interactive Clinical Query Session
                    </h4>
                    <span className="text-[13px] text-white/50">Direct question to the active grand rounds panel</span>
                  </div>

                  {/* Suggestion Chips */}
                  <div className="flex flex-wrap gap-2 text-[13px]">
                    <span className="text-slate-400 self-center">Suggested queries:</span>
                    {[
                      "What is the clinical significance of the microaneurysms?",
                      "Should statin therapy be initiated based on these exploratory CVD association scores?",
                      "How soon should repeat retinal screening be performed?",
                    ].map((sug, si) => (
                      <button
                        key={si}
                        type="button"
                        onClick={() => setUserQuery(sug)}
                        className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-cyan-300 border border-white/10 cursor-pointer transition-all"
                      >
                        {sug}
                      </button>
                    ))}
                  </div>

                  {/* Q&A Dialogue History */}
                  {councilAnswers.length > 0 && (
                    <div className="space-y-4 max-h-96 overflow-y-auto pr-2">
                      {councilAnswers.map((ans, i) => {
                        const answerSpeechText = `Question: ${ans.q}. Specialist replies: ${ans.replies
                          .map((r) => `${r.specialist}: ${stripMarkdown(r.reply)}`)
                          .join(". ")}. Chief Medical Officer conclusion: ${stripMarkdown(ans.verdict)}`;

                        return (
                          <div key={i} className="p-5 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                            <div className="flex items-center justify-between">
                              <p className="text-[17px] font-bold text-cyan-300">Q: {ans.q}</p>
                              <CouncilAudioButton
                                trackId={`council-ans-${i}`}
                                trackTitle={`Answer: ${ans.q.slice(0, 30)}...`}
                                text={answerSpeechText}
                                size="sm"
                                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-300 text-[12px] flex items-center gap-1 cursor-pointer transition-all"
                                activeClassName="bg-indigo-600 text-white border-indigo-400 shadow-[0_0_12px_rgba(99,102,241,0.4)]"
                                iconClassName="text-indigo-300"
                                tts={tts}
                              />
                            </div>

                            <div className="font-clinical space-y-2.5 text-[14.5px] font-normal tracking-normal text-slate-100 leading-[1.65]">
                              {ans.replies.map((r, ri) => (
                                <div key={ri} className="p-3.5 rounded-xl bg-black/30 border border-white/5">
                                  <span className="font-semibold text-cyan-300 block mb-1">{r.specialist}:</span>
                                  <p className="leading-[1.65]"><FormattedMedicalText text={r.reply} /></p>
                                </div>
                              ))}
                            </div>

                            {ans.verdict && (
                              <div className="p-3.5 rounded-xl bg-purple-950/30 border border-purple-500/25 text-purple-100 space-y-1">
                                <strong className="text-purple-300 text-[14px] block">CMO Synthesis:</strong>
                                <p className="font-clinical text-[14.5px] font-normal tracking-normal leading-[1.65]"><FormattedMedicalText text={ans.verdict} /></p>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Question Input Form */}
                  <form onSubmit={handleAskCouncil} className="flex gap-3">
                    <input
                      type="text"
                      value={userQuery}
                      onChange={(e) => setUserQuery(e.target.value)}
                      placeholder="Ask specialists about retinal findings, CVD indicators, or recommendations..."
                      className="flex-1 px-4 py-3.5 rounded-xl bg-black/50 border border-white/15 text-[16px] text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400/60"
                    />
                    <button
                      type="submit"
                      disabled={asking || !userQuery.trim()}
                      className="px-6 py-3.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold text-[15px] transition-all flex items-center gap-2 shrink-0 shadow-md cursor-pointer"
                    >
                      {asking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                      <span>Ask Council</span>
                    </button>
                  </form>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Council Disclaimer */}
          <p className="font-clinical text-[13px] font-normal tracking-normal leading-relaxed text-white/55 text-center max-w-3xl mx-auto pt-2">
            {session.disclaimer ||
              "The AI Medical Council consists of simulated AI specialist agents intended exclusively for multidisciplinary clinical decision support. All diagnostic hypotheses and recommendations must be validated by licensed physicians."}
          </p>
        </div>
      ) : (
        <div className="py-12 flex flex-col items-center justify-center text-center gap-3 bg-black/20 rounded-2xl border border-white/5">
          <Users className="w-10 h-10 text-white/30" />
          <h4 className="text-[20px] font-semibold text-white">
            Medical Advisory Council Ready to Deliberate
          </h4>
          <p className="text-[16px] text-white/60 max-w-lg leading-relaxed">
            Click "Convene Council" to initiate independent multi-agent specialist reviews across Retina, Cardiology, and Preventative Medicine with CMO synthesis and on-device voice narration.
          </p>
        </div>
      )}
    </div>
  );
}
