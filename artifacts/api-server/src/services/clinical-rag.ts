/** Research context; retinal classes are never mapped to cardiac risk or treatment. */
export const DR_CLASSES = new Set([
  "Normal",
  "Mild",
  "Moderate",
  "Severe",
  "Proliferative",
]);

export function getRagContext(
  diagnosis: unknown,
  yoloFindings: unknown = "",
): string {
  let label = typeof diagnosis === "string" ? diagnosis.trim() : "Unavailable";
  if (!DR_CLASSES.has(label)) {
    label = "Unavailable";
  }

  let context =
    "[RETINAL RESEARCH CONTEXT]\n" +
    `Reported DR classifier class: ${label}\n` +
    "This is a model classification, not a confirmed patient diagnosis.\n" +
    "A DR class does not establish specific lesions, normal blood vessels, absence of disease, " +
    "cardiac disease, coronary anatomy, heart rate, or future cardiovascular risk.\n" +
    "Only explicitly supplied detections, segmentation measurements and independently sourced " +
    "research branch scores may be discussed. No risk tiers or treatment protocols are inferred.\n" +
    "Validated cardiovascular risk is unavailable. Professional assessment is needed for clinical decisions.\n";

  const hasFindings = Array.isArray(yoloFindings)
    ? yoloFindings.length > 0
    : Boolean(yoloFindings);
  if (hasFindings) {
    const formatted =
      typeof yoloFindings === "string"
        ? yoloFindings
        : JSON.stringify(yoloFindings);
    context += `Supplied YOLO findings: ${formatted}\n`;
  }
  return context;
}
