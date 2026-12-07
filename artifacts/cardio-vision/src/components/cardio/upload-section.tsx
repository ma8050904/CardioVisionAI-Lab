import { useState } from "react";
import { useDropzone } from "react-dropzone";
import { motion } from "framer-motion";
import { UploadCloud, Scan, Image as ImageIcon, User, Sliders } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/language-context";

interface UploadSectionProps {
  onAnalyze: (file: File, clinical?: { age?: number; sex?: "male" | "female" }) => void;
  isPending: boolean;
}

export function UploadSection({ onAnalyze, isPending }: UploadSectionProps) {
  const { lang, t } = useLanguage();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [age, setAge] = useState<string>("");
  const [sex, setSex] = useState<"male" | "female" | "">("");
  const [showClinical, setShowClinical] = useState<boolean>(false);
  const trimmedAge = age.trim();
  const parsedAge = trimmedAge === "" ? undefined : Number(trimmedAge);
  const isAgeOutOfRange =
    parsedAge !== undefined && (!Number.isFinite(parsedAge) || parsedAge < 0 || parsedAge > 120);
  const hasPartialClinical =
    (parsedAge !== undefined && !isAgeOutOfRange && sex === "") ||
    (parsedAge === undefined && sex !== "");
  const canSubmit = !!file && !isPending && !isAgeOutOfRange;

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: { 'image/jpeg': ['.jpeg', '.jpg'], 'image/png': ['.png'] },
    multiple: false,
    maxSize: 10 * 1024 * 1024,
    onDrop: (acceptedFiles) => {
      if (acceptedFiles.length > 0) {
        setFile(acceptedFiles[0]);
        setPreview(URL.createObjectURL(acceptedFiles[0]));
      }
    }
  });

  return (
    <div className="w-full max-w-2xl mx-auto pt-8 pb-16 px-4">
      <motion.div
        animate={isDragActive ? { scale: 1.02 } : { scale: 1 }}
        transition={{ duration: 0.3 }}
        className="w-full"
      >
      <div
        {...getRootProps()}
        className={cn(
          "relative group w-full rounded-[2.5rem] border-2 border-dashed p-12 transition-all duration-500 cursor-pointer text-center overflow-hidden bg-card/70 backdrop-blur-xl",
          isDragActive
            ? "border-white/60 bg-white/20 shadow-[0_0_40px_rgba(255,255,255,0.2)]"
            : "border-white/25 hover:border-white/45 hover:bg-white/15 shadow-[0_8px_32px_rgba(0,40,80,0.3)]",
          isPending ? "pointer-events-none opacity-80" : ""
        )}
      >
        <div className="absolute inset-0 bg-gradient-to-br from-white/5 via-transparent to-secondary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
        <input {...getInputProps()} />

        {!preview ? (
          <div className="flex flex-col items-center justify-center relative z-10 py-8">
            <div className="w-24 h-24 mb-6 rounded-full bg-white/15 border border-white/30 shadow-[0_0_20px_rgba(255,255,255,0.15)] flex items-center justify-center text-white group-hover:scale-110 group-hover:bg-white/25 transition-all duration-500">
              <UploadCloud className="w-10 h-10 group-hover:animate-bob" />
            </div>
            <h3 className={`text-2xl font-bold text-white ${lang === "ar" ? "font-arabic" : "font-sans"} mb-3`}>
              {t("uploadTitle")}
            </h3>
            <p className={`text-white/70 ${lang === "ar" ? "font-arabic" : "font-sans"} text-base max-w-sm mx-auto`}>
              {t("uploadPlaceholder")}
            </p>
            <div className="flex items-center gap-2 mt-6 text-xs font-sans text-white/60 bg-white/10 border border-white/20 px-4 py-2 rounded-full">
              <ImageIcon className="w-4 h-4" />
              <span>{t("uploadLimits")}</span>
            </div>
          </div>
        ) : (
          <div className="relative z-10 w-full flex flex-col items-center">
            <div className="relative rounded-2xl overflow-hidden w-64 h-64 border-2 border-white/30 shadow-[0_0_30px_rgba(0,40,80,0.5)] group-hover:shadow-[0_0_40px_rgba(255,255,255,0.2)] transition-shadow">
              <img src={preview} className="w-full h-full object-cover" alt="Retina preview" />

              {isPending && (
                <motion.div
                  className="absolute inset-0 bg-black/20 backdrop-blur-[2px] z-20"
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                >
                  <motion.div
                    className="absolute top-0 left-0 right-0 h-1 bg-white shadow-[0_0_20px_rgba(255,255,255,0.8)]"
                    animate={{ top: ["0%", "100%", "0%"] }}
                    transition={{ repeat: Infinity, duration: 2, ease: "linear" }}
                  />
                  <div className="absolute inset-0 flex items-center justify-center flex-col gap-3">
                    <div className="p-4 rounded-full bg-white/20 backdrop-blur border border-white/40 shadow-[0_0_20px_rgba(255,255,255,0.3)]">
                      <Scan className="w-8 h-8 text-white animate-pulse" />
                    </div>
                    <span className={`text-white font-bold text-sm bg-black/30 border border-white/20 px-4 py-1.5 rounded-full ${lang === "ar" ? "font-arabic" : "font-sans"} shadow-lg`}>
                      {t("uploading")}
                    </span>
                  </div>
                </motion.div>
              )}
            </div>
            {!isPending && (
              <p className={`mt-4 text-sm ${lang === "ar" ? "font-arabic" : "font-sans"} text-white/60 hover:text-white transition-colors`}>
                {t("adjustScan")}
              </p>
            )}
          </div>
        )}
      </div>
      </motion.div>

      {preview && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-8 flex flex-col items-center max-w-sm mx-auto gap-5 w-full"
        >
          {/* Optional Clinical Research Variables */}
          <div className="w-full" dir="ltr">
            <button
              type="button"
              onClick={() => setShowClinical(!showClinical)}
              className="flex items-center justify-between w-full text-xs text-white/70 hover:text-white py-1 px-1 transition-colors"
            >
              <span className="flex items-center gap-1.5 font-semibold">
                <Sliders className="w-3.5 h-3.5 text-cyan-300" />
                Optional Clinical Data (CVD Research)
              </span>
              <span className="text-[11px] text-cyan-300/80">
                {showClinical ? "Hide ▲" : "Add Age & Sex ▼"}
              </span>
            </button>

            {showClinical && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                className="mt-3 p-3.5 rounded-xl bg-white/5 border border-white/15 space-y-3"
              >
                <div>
                  <label className="text-xs text-white/80 font-semibold mb-1 block">
                    Age (years)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                    disabled={isPending}
                    placeholder="e.g. 55 (0–120)"
                    aria-invalid={isAgeOutOfRange}
                    className={cn(
                      "w-full bg-white/10 border rounded-lg py-2 px-3 text-sm text-white placeholder:text-white/40 focus:outline-none focus:ring-2",
                      isAgeOutOfRange
                        ? "border-amber-400/80 focus:ring-amber-400/40"
                        : "border-white/20 focus:ring-cyan-400/40"
                    )}
                  />
                  {isAgeOutOfRange && (
                    <p className="mt-1 text-[11px] text-amber-300">
                      Age must be between 0 and 120 years.
                    </p>
                  )}
                </div>

                <div>
                  <label className="text-xs text-white/80 font-semibold mb-1 block">
                    Biological Sex
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => setSex(sex === "male" ? "" : "male")}
                      className={cn(
                        "py-2 px-3 rounded-lg text-xs font-semibold border transition-all text-center",
                        sex === "male"
                          ? "bg-cyan-500/30 border-cyan-400 text-white shadow-sm"
                          : "bg-white/5 border-white/15 text-white/70 hover:bg-white/10"
                      )}
                    >
                      Male
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => setSex(sex === "female" ? "" : "female")}
                      className={cn(
                        "py-2 px-3 rounded-lg text-xs font-semibold border transition-all text-center",
                        sex === "female"
                          ? "bg-cyan-500/30 border-cyan-400 text-white shadow-sm"
                          : "bg-white/5 border-white/15 text-white/70 hover:bg-white/10"
                      )}
                    >
                      Female
                    </button>
                  </div>
                </div>
                {hasPartialClinical && (
                  <p className="text-[11px] text-amber-200/90 leading-tight">
                    Provide both Age (0–120) and Biological Sex to compute Clinical Tabular MLP & Multimodal Fusion.
                  </p>
                )}
                <p className="text-[11px] text-white/50 leading-tight">
                  Used by the separate clinical-only research model when available. Multimodal Fusion availability is reported separately.
                </p>
              </motion.div>
            )}
          </div>

          <button
            onClick={(e) => {
              e.stopPropagation();
              if (canSubmit && file) {
                const ageVal = parsedAge !== undefined && !isAgeOutOfRange ? parsedAge : undefined;
                const sexVal = sex === "male" || sex === "female" ? sex : undefined;
                onAnalyze(file, { age: ageVal, sex: sexVal });
              }
            }}
            disabled={!canSubmit}
            className={`w-full py-4 rounded-xl bg-white/90 text-blue-900 font-bold ${lang === "ar" ? "font-arabic" : "font-sans"} text-lg btn-premium-glow disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none`}
          >
            {isPending ? t("uploading") : t("uploadBtn")}
          </button>
        </motion.div>
      )}
    </div>
  );
}
