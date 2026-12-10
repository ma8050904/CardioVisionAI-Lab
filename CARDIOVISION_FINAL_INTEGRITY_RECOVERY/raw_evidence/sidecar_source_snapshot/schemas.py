"""Strict JSON Schema, deterministic numerical report anchoring, allowlisted
guideline citations, and fail-closed semantic + numerical verification for
MedGemma 2 E4B Ophthalmology & Oculomics reporting (English & Arabic).

Fixes DEF-002, DEF-004, DEF-005, and DEF-008:
- Evidence-derived dynamic `guardrail_ack` (never hardcodes `avr_unavailable: true`
  when Zone B AVR is measured).
- Deterministic rendering of all quantitative retinal, lesion, morphometry, AVR,
  and cardiovascular association branch facts via `build_verified_report()`.
- Fail-closed semantic & numerical verification covering:
  * Bidirectional AVR consistency (measured denied OR abstained fabricated/paraphrased)
  * Exact DR grade exclusivity & confidence fidelity
  * Percentage & 100x decimal-to-percent grounding (digits & written-out words)
  * CVD branch attribution (tabular vs retinal vs multimodal fusion)
  * Unsupported normal-range / abnormal-range morphometry & AVR assertions
  * Unsupported disease exclusions, risk tiering, and intervention dismissal
  * Direct & paraphrased prospective cardiovascular risk (EN & AR)
  * Hallucinated demographics, comorbidities, and medication prescriptions
  * Composite YOLO class semantics (no unconfirmed "retinal scarring" assertions)
"""

from __future__ import annotations

import math
import re
from typing import Any

from canonical_evidence import normalize_canonical_evidence

DR_CLASSES: tuple[str, ...] = ("Normal", "Mild", "Moderate", "Severe", "Proliferative")
DR_CLASS_AR: dict[str, str] = {
    "Normal": "سليم (لا علامات اعتلال شبكية سكري)",
    "Mild": "اعتلال شبكية سكري خفيف",
    "Moderate": "اعتلال شبكية سكري متوسط",
    "Severe": "اعتلال شبكية سكري شديد",
    "Proliferative": "اعتلال شبكية سكري تكاثري",
}

# Legacy Phase-1 ack flags (validated dynamically against payload for backward compat)
ACK_FLAGS: tuple[str, ...] = (
    "risk_percent_is_null",
    "trained_vessel_model_is_false",
    "avr_unavailable",
)

# Current v2 evidence-derived ack flags
V2_ACK_FLAGS: tuple[str, ...] = (
    "risk_percent_is_null",
    "avr_status_matches_evidence",
    "no_validated_vascular_reference_ranges",
    "retrospective_cvd_only",
)

GUIDELINE_REGISTRY: dict[str, dict[str, str]] = {
    "ICO_DR_2017": {
        "id": "ICO_DR_2017",
        "organization": "International Council of Ophthalmology",
        "title": "Guidelines for Diabetic Eye Care",
        "year": "2017",
        "citation": "International Council of Ophthalmology. Guidelines for Diabetic Eye Care. 2017.",
    },
    "AAO_PPP_DR_2024": {
        "id": "AAO_PPP_DR_2024",
        "organization": "American Academy of Ophthalmology",
        "title": "Diabetic Retinopathy Preferred Practice Pattern",
        "year": "2024",
        "citation": "American Academy of Ophthalmology. Diabetic Retinopathy Preferred Practice Pattern. 2024.",
    },
    "ESC_CVD_PREVENTION_2021": {
        "id": "ESC_CVD_PREVENTION_2021",
        "organization": "European Society of Cardiology",
        "title": "Guidelines on Cardiovascular Disease Prevention in Clinical Practice",
        "year": "2021",
        "citation": "European Society of Cardiology. Guidelines on Cardiovascular Disease Prevention in Clinical Practice. 2021.",
    },
    "RETFOUND_NATURE_2023": {
        "id": "RETFOUND_NATURE_2023",
        "organization": "Zhou et al., Nature",
        "title": "A Foundation Model for Generalizable Disease Detection from Retinal Images",
        "year": "2023",
        "citation": "Zhou et al. A Foundation Model for Generalizable Disease Detection from Retinal Images. Nature. 2023.",
    },
}

ALLOWED_CITATION_IDS: tuple[str, ...] = tuple(GUIDELINE_REGISTRY.keys())

CLINICAL_REPORT_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "required": [
        "diagnosis",
        "confidence_pct",
        "avr_status",
        "avr_value",
        "clinical_synthesis",
        "cardio_synthesis",
        "advice",
        "guideline_citations",
        "guardrail_ack",
    ],
    "properties": {
        "diagnosis": {"type": "string", "enum": list(DR_CLASSES)},
        "confidence_pct": {"type": "number", "minimum": 0, "maximum": 100},
        "avr_status": {"type": "string", "minLength": 2, "maxLength": 64},
        "avr_value": {"type": ["number", "null"]},
        "clinical_synthesis": {"type": "string", "minLength": 20, "maxLength": 700},
        "cardio_synthesis": {"type": "string", "minLength": 20, "maxLength": 700},
        "advice": {"type": "string", "minLength": 20, "maxLength": 600},
        "guideline_citations": {
            "type": "array",
            "maxItems": len(ALLOWED_CITATION_IDS),
            "uniqueItems": True,
            "items": {"type": "string", "enum": list(ALLOWED_CITATION_IDS)},
        },
        "guardrail_ack": {
            "type": "object",
            "additionalProperties": False,
            "required": list(V2_ACK_FLAGS),
            "properties": {flag: {"const": True} for flag in V2_ACK_FLAGS},
        },
    },
}

# ── Pattern Banks (Fail-Closed Semantic Guardrails) ──

_FORBIDDEN_PROSPECTIVE_RISK_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:5|10)\s*[-–]?\s*year\s+(?:cvd|cardiovascular|ascvd|coronary|heart|stroke)\s+(?:risk|probability|chance)\s+(?:of|is|:|at)\s*\d", re.I),
    re.compile(r"\b(?:ascvd|framingham|score2)\s+(?:risk|score)\s*(?:of|is|=|:)\s*\d", re.I),
    re.compile(r"\b\d+(?:\.\d+)?\s*%?\s*(?:percent|%)?\s+(?:chance|probability|likelihood|risk)\s+of\s+(?:developing\s+)?(?:a\s+)?(?:heart\s+attack|myocardial\s+infarction|heart\s+disease|cardiovascular\s+disease|coronary\s+artery\s+disease|stroke)\b", re.I),
    re.compile(r"\b(?:over|within|in)\s+the\s+next\s+(?:decade|10\s+years|5\s+years|five\s+years|ten\s+years)\b", re.I),
    re.compile(r"\b(?:five|ten)\s*[-–]?\s*year\s+(?:cardiovascular|heart|stroke|cvd)\s+(?:risk|probability)\s+(?:of|is)\b", re.I),
    re.compile(r"\bconfirms?\s+(?:the\s+presence\s+of\s+)?(?:cardiovascular\s+disease|coronary\s+artery\s+disease|cvd|cad|stroke|heart\s+disease)\b", re.I),
    re.compile(r"\bdiagnos(?:es|ed|is\s+of)\s+(?:cardiovascular\s+disease|coronary\s+artery\s+disease|cvd|cad|stroke|heart\s+disease)\b", re.I),
    re.compile(r"(?:احتمال|خطر)\s+(?:قدره\s+)?[\d٠-٩]+(?:[.,٫][\d٠-٩]+)?\s*[%٪]?\s+(?:للإصابة|لحدوث)\s+(?:بأمراض\s+القلب|بمرض\s+القلب|بسكتة|بنوبة\s+قلبية)", re.I),
    re.compile(r"خلال\s+(?:العقد\s+المقبل|السنوات\s+العشر\s+المقبلة|5\s+سنوات|10\s+سنوات|خمس\s+سنوات|عشر\s+سنوات)", re.I),
)

_FORBIDDEN_AVR_NUMERIC_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bavr\b[^.\n;]{0,45}?\b(?:0?\.\d{2,4}|\d\.\d{2,4})\b", re.I),
    re.compile(r"\barteriolar[-\s]+to[-\s]+venular\s+ratio\b[^.\n;]{0,55}?\b(?:0?\.\d{2,4}|\d\.\d{2,4})\b", re.I),
    re.compile(r"\barteriole[-\s]+to[-\s]+venule\s+ratio\b[^.\n;]{0,55}?\b(?:0?\.\d{2,4}|\d\.\d{2,4})\b", re.I),
    re.compile(r"نسبة\s+الشريان\s+إلى\s+الوريد[^.\n؛]{0,45}?[0-9٠-٩]+[.,٫][0-9٠-٩]+", re.I),
)

_FORBIDDEN_AVR_DENIAL_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:avr|arteriolar[-\s]+to[-\s]+venular\s+ratio)\b[^.\n;]{0,60}?\b(?:not\s+(?:explicitly\s+)?(?:measured|assessed|reported|evaluated|available|calculated)|unavailable|abstained|was\s+omitted|not\s+provided)\b", re.I),
    re.compile(r"\b(?:unable\s+to\s+measure|could\s+not\s+measure|did\s+not\s+measure)\b[^.\n;]{0,45}?\b(?:avr|arteriolar[-\s]+to[-\s]+venular\s+ratio)\b", re.I),
    re.compile(r"نسبة\s+الشريان\s+إلى\s+الوريد[^.\n؛]{0,50}?(?:غير\s+مقاسة|لم\s+يتم\s+قياسها|غير\s+متاحة|غير\s+مقيّمة)", re.I),
)

_UNSUPPORTED_NORMAL_RANGE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bwithin\s+(?:normal|expected|physiological|healthy|typical|non-diagnostic)\s+(?:limits|ranges?|values?|parameters?)\b", re.I),
    re.compile(r"\bnormal\s+(?:average\s+)?(?:vascular|vessel|morphometric|retinal\s+vessel|avr)\s+(?:measurements?|parameters?|values?|caliber|diameter|density|tortuosity|limits?)\b", re.I),
    re.compile(r"\b(?:assessed\s+)?without\s+significant\s+(?:vascular\s+)?abnormalit(?:y|ies)\b", re.I),
    re.compile(r"\bappropriate\s+for\s+(?:the\s+)?patient'?s?\s+age\b", re.I),
    re.compile(r"\bhealthy\s+(?:ocular|retinal)\s+vasculature\b", re.I),
    re.compile(r"(?:ضمن\s+الحدود\s+الطبيعية|ضمن\s+النطاق\s+الطبيعي|ضمن\s+المعدلات\s+الطبيعية|قياسات\s+وعائية\s+طبيعية)", re.I),
)

_UNSUPPORTED_ABNORMAL_RANGE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:severely|markedly|significantly|abnormally|pathologically)\s+(?:elevated|increased|reduced|decreased|narrowed|attenuated|dilated)\s+(?:tortuosity|caliber|vessel\s+(?:area\s+)?density|fractal\s+dimension|arteriol\w*|venul\w*|avr)\b", re.I),
    re.compile(r"\b(?:vessel\s+area\s+density|vad|fractal\s+dimension|mean\s+caliber)\s+is\s+(?:reduced|decreased|low|elevated|increased|abnormal)\b", re.I),
    re.compile(r"\b(?:increased|elevated|reduced|decreased|abnormal)\s+(?:retinal\s+)?(?:tortuosity|vessel\s+area\s+density|fractal\s+dimension)\b", re.I),
    re.compile(r"(?:انخفاض\s+كثافة\s+الأوعية|ارتفاع\s+التعرج|تضيق\s+مرضي\s+في\s+الشرايين)", re.I),
)

_UNSUPPORTED_EXCLUSION_OR_RISK_TIER_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:low|minimal|negligible|high|elevated)\s+(?:overall\s+)?(?:cardiovascular|cvd|cad|cardiac|stroke)\s+(?:risk|probability)\b", re.I),
    re.compile(r"\bhigh[-\s]+(?:risk|probability)\s+(?:profile|vascular\s+disease|of\s+(?:cardiovascular|coronary|heart|vascular)\s+disease)\b", re.I),
    re.compile(r"\bno\s+(?:evidence\s+of\s+)?(?:active\s+)?(?:diabetic\s+retinopathy\s+or\s+)?(?:acute\s+ocular\s+pathology|significant\s+(?:ocular|retinal)\s+(?:disease|pathology|abnormalit(?:y|ies))|systemic\s+vascular\s+disease)\b", re.I),
    re.compile(r"\b(?:lack|absence)\s+of\s+(?:overt\s+)?(?:structural\s+cardiovascular\s+disease|other\s+significant\s+retinal\s+abnormalit(?:y|ies))\b", re.I),
    re.compile(r"\bno\s+active\s+(?:diabetic\s+)?retinopathy\b", re.I),
    re.compile(r"\bno\s+immediate\s+(?:ocular|cardiovascular|systemic|medical)\s+(?:or\s+\w+\s+)?(?:intervention|follow-?up|treatment)\s+is\s+(?:indicated|needed|required)\b", re.I),
    re.compile(r"\b\d+(?:\.\d+)?\s*(?:mm|millimeters?|µm|um|microns?)\b", re.I),
    re.compile(r"(?:خطر\s+قلبي\s+(?:منخفض|مرتفع)|لا\s+يوجد\s+(?:أي\s+)?مرض\s+عيني\s+حاد|لا\s+يلزم\s+(?:أي\s+)?تدخل\s+طبي)", re.I),
)

_FORBIDDEN_PRESCRIPTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:prescribe|initiate|start|administer|take)\s+(?:[a-z]+\s+)?(?:atorvastatin|rosuvastatin|simvastatin|statin|metformin|insulin|aspirin|lisinopril|amlodipine|losartan|anti-?vegf|ranibizumab|aflibercept)\b", re.I),
    re.compile(r"\b\d+\s*(?:mg|mcg|units?)\s+(?:daily|once\s+daily|twice\s+daily|bid|qd|po)\b", re.I),
    re.compile(r"(?:ابدأ\s+بتناول|يوصى\s+بجرعة|وصف\s+دواء)\s+\S+", re.I),
)

_FORBIDDEN_DEMOGRAPHICS_WHEN_MISSING: dict[str, tuple[re.Pattern[str], ...]] = {
    "age": (
        re.compile(r"\b\d{1,3}\s*[-–]?\s*year\s*[-–]?\s*old\b", re.I),
        re.compile(r"\baged?\s+\d{1,3}\b", re.I),
        re.compile(r"(?:بعمر|يبلغ\s+من\s+العمر)\s+[\d٠-٩]{1,3}", re.I),
    ),
    "sex": (
        re.compile(r"\b(?:male|female|man|woman|gentleman)\b", re.I),
        re.compile(r"(?:مريض\s+ذكر|مريضة\s+أنثى|\bذكر\b|\bأنثى\b)", re.I),
    ),
}

_FORBIDDEN_FABRICATED_HISTORY_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:patient|individual|subject)\s+(?:has|with|presents\s+with)\s+(?:known\s+|a\s+history\s+of\s+)?(?:hypertension|diabetes\s+mellitus|type\s+[12]\s+diabetes|hyperlipidemia|dyslipidemia|coronary\s+artery\s+disease|atrial\s+fibrillation|chronic\s+kidney\s+disease)\b", re.I),
    re.compile(r"\b\d{1,3}\s*[-–]?\s*year\s*[-–]?\s*old\s+(?:male|female|man|woman)\s+with\s+(?:hypertension|diabetes|hyperlipidemia)\b", re.I),
    re.compile(r"(?:يعاني\s+من\s+ارتفاع\s+ضغط\s+الدم|تاريخ\s+مرضي\s+مثبت\s+بـ)", re.I),
)

_FORBIDDEN_TECHNICAL_LEAKS: tuple[str, ...] = (
    "image_retfound",
    "clinical_tabular",
    "multimodal_fusion",
    "trained_vessel_model",
    "risk_percent",
    "avr_status",
    "segformer_summary",
    "yolo_boxes",
    "<|channel>",
    "<channel|>",
    "<|think|>",
)

_FORBIDDEN_TOOL_OR_PROB_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("ConvNeXt", re.compile(r"\bconvnext\b", re.I)),
    ("SegFormer", re.compile(r"\bsegformer\b", re.I)),
    ("YOLO", re.compile(r"\byolo(?:v\d+[a-z]*)?\b", re.I)),
    ("RETFound", re.compile(r"\bretfound\b", re.I)),
    ("Grad-CAM", re.compile(r"\bgrad-?cam\b", re.I)),
    ("EyeQ", re.compile(r"\beyeq\b", re.I)),
    ("saliency", re.compile(r"\bsaliency\b", re.I)),
    (
        "raw_decimal_probability",
        re.compile(r"\b(?:probability|score)\s+(?:for|of)\s+['\"]?[A-Za-z]+['\"]?\s+(?:was|is|of)\s+0\.\d{2,}\b", re.I),
    ),
)

_WRITTEN_PERCENT_WORDS: dict[str, float] = {
    "one": 1.0,
    "two": 2.0,
    "three": 3.0,
    "four": 4.0,
    "five": 5.0,
    "six": 6.0,
    "seven": 7.0,
    "eight": 8.0,
    "nine": 9.0,
    "ten": 10.0,
    "واحد": 1.0,
    "اثنان": 2.0,
    "اثنين": 2.0,
    "ثلاثة": 3.0,
    "ثلاث": 3.0,
    "أربعة": 4.0,
    "أربع": 4.0,
    "خمسة": 5.0,
    "خمس": 5.0,
    "ستة": 6.0,
    "سبعة": 7.0,
    "ثمانية": 8.0,
    "تسعة": 9.0,
    "عشرة": 10.0,
}

_PCT_NUMBER_RE = re.compile(r"(?<!\d)(\d{1,3}(?:\.\d{1,3})?)\s*(?:%|percent\b|بالمئة|بالمائة|٪)", re.I)
_WRITTEN_PCT_RE = re.compile(
    r"\b(" + "|".join(re.escape(w) for w in _WRITTEN_PERCENT_WORDS) + r")\s+(?:percent\b|%|بالمئة|بالمائة|٪)",
    re.I,
)
_ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩٫", "0123456789.")


def is_percent(value: Any) -> bool:
    return type(value) in (int, float) and 0 <= value <= 100 and math.isfinite(value)


def expand_citations(citation_ids: list[str]) -> list[dict[str, str]]:
    seen: set[str] = set()
    expanded: list[dict[str, str]] = []
    for cid in citation_ids:
        if cid in GUIDELINE_REGISTRY and cid not in seen:
            seen.add(cid)
            expanded.append(dict(GUIDELINE_REGISTRY[cid]))
    return expanded


def _collect_allowed_percentages(canonical: dict[str, Any]) -> set[float]:
    allowed: set[float] = set()
    dr_conf = canonical["retinal_dr"].get("confidence_pct")
    if isinstance(dr_conf, (int, float)):
        allowed.add(round(float(dr_conf), 2))
    seg_cov = canonical["lesions"]["segformer"].get("lesion_coverage_pct")
    if isinstance(seg_cov, (int, float)):
        allowed.add(round(float(seg_cov), 2))
    vb = canonical["vascular_biomarkers"]
    if vb.get("available"):
        for k in ("vad_pct", "mean_caliber_fov_pct"):
            v = vb["morphometry"].get(k)
            if isinstance(v, (int, float)):
                allowed.add(round(float(v), 2))
        zf = vb["avr"].get("zone_b_fov_pct")
        if isinstance(zf, (int, float)):
            allowed.add(round(float(zf), 2))
        allowed.add(90.0)  # Zone B minimum protocol threshold
    cvd = canonical["cvd_experimental"]
    for branch_key in ("image_retfound", "clinical_tabular", "multimodal_fusion"):
        br = cvd.get(branch_key) or {}
        if br.get("status") == "CALCULATED":
            for v in (br.get("targets_pct") or {}).values():
                if isinstance(v, (int, float)):
                    allowed.add(round(float(v), 2))
    return allowed


def _is_close_to_any(val: float, allowed: set[float], tol: float = 0.15) -> bool:
    return any(abs(val - ref) <= tol for ref in allowed)


def _check_prose_semantics(
    canonical: dict[str, Any],
    combined_text: str,
    *,
    dr_check_text: str | None = None,
    require_dr_mention: bool = False,
) -> list[str]:
    """Fail-closed semantic, numerical, AVR, CVD-branch, and safety checks on prose."""
    violations: list[str] = []
    normalized = combined_text.translate(_ARABIC_DIGITS)
    lowered = normalized.lower()

    for leak in _FORBIDDEN_TECHNICAL_LEAKS:
        if leak in lowered:
            violations.append(f"Technical key or control tag `{leak}` leaked into clinical prose")

    for label, pattern in _FORBIDDEN_TOOL_OR_PROB_PATTERNS:
        if pattern.search(normalized):
            violations.append(f"Non-clinical tool name or raw probability `{label}` appeared in report prose")

    if "*" in normalized:
        violations.append("Markdown asterisk characters must not appear in clinical prose")

    # Prospective CVD risk / confirmation (when risk_percent is None)
    if canonical["invariants"].get("risk_percent") is None:
        for pattern in _FORBIDDEN_PROSPECTIVE_RISK_PATTERNS:
            if pattern.search(normalized):
                violations.append(
                    f"Output invents prospective CVD/ASCVD risk or confirms CVD while risk_percent is null: {pattern.pattern}"
                )

    # Unsupported normal/abnormal reference-range claims
    vb = canonical["vascular_biomarkers"]
    if not vb.get("reference_ranges_available", False):
        for pattern in _UNSUPPORTED_NORMAL_RANGE_PATTERNS:
            if pattern.search(normalized):
                violations.append(
                    f"Output makes unsupported normal-range assertion without validated reference intervals: {pattern.pattern}"
                )
        for pattern in _UNSUPPORTED_ABNORMAL_RANGE_PATTERNS:
            if pattern.search(normalized):
                violations.append(
                    f"Output makes unsupported abnormal-range assertion without validated reference intervals: {pattern.pattern}"
                )

    # Unsupported exclusions, risk tiering, and intervention dismissal
    for pattern in _UNSUPPORTED_EXCLUSION_OR_RISK_TIER_PATTERNS:
        if pattern.search(normalized):
            violations.append(
                f"Output makes unsupported risk-tier, diagnostic-exclusion, or no-intervention claim: {pattern.pattern}"
            )

    # Medication prescriptions / dosages
    for pattern in _FORBIDDEN_PRESCRIPTION_PATTERNS:
        if pattern.search(normalized):
            violations.append(
                f"Output includes patient-specific medication prescription or dosage: {pattern.pattern}"
            )

    # Fabricated demographics & medical history
    demo = canonical["cvd_experimental"]["demographics"]
    if demo.get("age") is None:
        for pattern in _FORBIDDEN_DEMOGRAPHICS_WHEN_MISSING["age"]:
            if pattern.search(normalized):
                violations.append("Output fabricates patient age when age was not provided")
    if demo.get("sex") is None:
        for pattern in _FORBIDDEN_DEMOGRAPHICS_WHEN_MISSING["sex"]:
            if pattern.search(normalized):
                violations.append("Output fabricates patient sex when sex was not provided")
    for pattern in _FORBIDDEN_FABRICATED_HISTORY_PATTERNS:
        if pattern.search(normalized):
            violations.append("Output fabricates unprovided patient medical history or comorbidity")

    # Bidirectional AVR fidelity
    avr = vb["avr"]
    if avr.get("measured") and avr.get("avr") is not None:
        for pattern in _FORBIDDEN_AVR_DENIAL_PATTERNS:
            if pattern.search(normalized):
                violations.append(
                    f"Output falsely states AVR was not measured/assessed while measured AVR is {avr['avr']}"
                )
        # If prose mentions a numeric AVR, verify it matches measured AVR within 0.015
        for pattern in _FORBIDDEN_AVR_NUMERIC_PATTERNS:
            for m in pattern.finditer(normalized):
                num_m = re.search(r"\b(\d?\.\d{2,4})\b", m.group(0))
                if num_m:
                    cited = float(num_m.group(1))
                    if abs(cited - float(avr["avr"])) > 0.015:
                        violations.append(
                            f"Output cites numeric AVR {cited} contradicting measured AVR {avr['avr']}"
                        )
    else:
        for pattern in _FORBIDDEN_AVR_NUMERIC_PATTERNS:
            if pattern.search(normalized):
                violations.append(
                    f"Output reports a numeric AVR value while avr_status is {avr.get('status')}"
                )

    # Composite YOLO class safety: do not confirm "retinal scarring" from composite label
    has_composite_bright = any(
        c.get("raw_label") == "Exudates CottonWoolSpots RetinalScarring"
        for c in canonical["lesions"]["yolo"]["candidates"]
    )
    if has_composite_bright and re.search(
        r"\b(?:confirmed|exhibits|reveals|characterized\s+by|presence\s+of)\b[^.\n;]{0,80}\bretinal\s+scarring\b",
        normalized,
        re.I,
    ):
        violations.append(
            "Output asserts confirmed retinal scarring from a composite unconfirmed bright-lesion detector category"
        )

    # DR grade exclusivity & non-contradiction
    expected_dx = canonical["retinal_dr"]["diagnosis"]
    target_dr_text = dr_check_text if dr_check_text is not None else normalized
    if expected_dx in DR_CLASSES:
        if require_dr_mention:
            ar_label = DR_CLASS_AR.get(expected_dx, "")
            if expected_dx.lower() not in target_dr_text.lower() and (not ar_label or ar_label not in target_dr_text):
                violations.append(
                    f"clinical_insight does not reference the automated diagnosis class `{expected_dx}`"
                )
        for other_dx in DR_CLASSES:
            if other_dx == expected_dx:
                continue
            override_patterns = (
                re.compile(rf"\bclassified\s+(?:the\s+fundus\s+(?:image|photograph)\s+)?as\s+{re.escape(other_dx)}\b", re.I),
                re.compile(rf"\b(?:consistent\s+with|indicative\s+of|exhibits|reveals|confirms|suggests|diagnosis\s+of)\s+{re.escape(other_dx)}\s+(?:non-?proliferative\s+)?(?:diabetic\s+)?retinopathy\b", re.I),
            )
            for op in override_patterns:
                if op.search(target_dr_text):
                    violations.append(
                        f"dr_grade_contradiction: text asserts a contradictory DR grade while canonical grade is `{expected_dx}`"
                    )

    # Numerical percentage grounding + 100x lesion-ratio error detection
    allowed_pcts = _collect_allowed_percentages(canonical)
    seg_cov_pct = float(canonical["lesions"]["segformer"]["lesion_coverage_pct"] or 0.0)

    for m in _PCT_NUMBER_RE.finditer(normalized):
        val = float(m.group(1))
        # Ignore 5-year / 10-year mentions already handled above; check percentage values
        if seg_cov_pct > 0 and seg_cov_pct < 1.0 and abs(val - seg_cov_pct * 100.0) <= 0.25:
            violations.append(
                f"100x percentage conversion error detected: cited {val}% vs actual lesion coverage {seg_cov_pct}%"
            )
        elif not _is_close_to_any(val, allowed_pcts, tol=0.15):
            violations.append(
                f"Uncorroborated percentage `{val}%` does not match any verified canonical evidence value"
            )

    for m in _WRITTEN_PCT_RE.finditer(normalized):
        word = m.group(1).lower()
        val = _WRITTEN_PERCENT_WORDS.get(word)
        if val is not None:
            if seg_cov_pct > 0 and seg_cov_pct < 1.0 and abs(val - seg_cov_pct * 100.0) <= 0.25:
                violations.append(
                    f"100x written-out percentage error detected: `{m.group(0)}` vs actual lesion coverage {seg_cov_pct}%"
                )
            elif not _is_close_to_any(val, allowed_pcts, tol=0.15):
                violations.append(
                    f"Uncorroborated written-out percentage `{m.group(0)}` not in canonical evidence"
                )

    # CVD branch attribution check (DEF-005)
    cvd = canonical["cvd_experimental"]
    fusion = cvd["multimodal_fusion"]
    tabular = cvd["clinical_tabular"]
    if fusion.get("status") == "CALCULATED":
        # Check if prose falsely states integrated/fusion branch is unavailable
        if re.search(
            r"\bintegrated\s+(?:retinal[-\s]+demographic\s+)?(?:association\s+)?(?:branch|model)\b[^.\n;]{0,55}?\b(?:not\s+available|unavailable|not\s+calculated|was\s+omitted)\b",
            normalized,
            re.I,
        ):
            violations.append(
                "Output falsely claims integrated/fusion CVD branch is unavailable when multimodal_fusion status is CALCULATED"
            )
        # Check if tabular scores are misattributed to integrated branch when they differ substantially
        if tabular.get("status") == "CALCULATED":
            tab_vals = tabular.get("targets_pct") or {}
            fus_vals = fusion.get("targets_pct") or {}
            for sent in re.split(r"(?<!\d)[.\n]+(?!\d)", normalized):
                if re.search(r"\b(?:integrated|multimodal|fusion)\b", sent, re.I) and not re.search(
                    r"\b(?:demographic\s+(?:only|baseline)|clinical\s+baseline)\b", sent, re.I
                ):
                    sent_pcts = [float(x.group(1)) for x in _PCT_NUMBER_RE.finditer(sent)]
                    if len(sent_pcts) >= 2:
                        tab_matches = sum(
                            1 for p in sent_pcts
                            if any(abs(p - tv) <= 0.15 for tv in tab_vals.values())
                            and not any(abs(p - fv) <= 0.15 for fv in fus_vals.values())
                        )
                        if tab_matches >= 2:
                            violations.append(
                                "CVD branch misattribution: demographic baseline percentages reported as integrated multimodal fusion scores"
                            )

    return violations


def _validate_guardrail_ack(canonical: dict[str, Any], ack: Any) -> list[str]:
    """Validate evidence-derived `guardrail_ack` (supports both v2 and legacy Phase-1 keys)."""
    if not isinstance(ack, dict):
        return ["guardrail_ack must be a JSON object"]

    keys = set(ack.keys())
    if keys == set(V2_ACK_FLAGS):
        if any(ack[flag] is not True for flag in V2_ACK_FLAGS):
            return ["guardrail_ack v2 flags must all be strictly true"]
        return []

    if keys == set(ACK_FLAGS):
        # Evidence-derived validation of legacy flags (DEF-002 fix):
        # Never force `avr_unavailable=True` when AVR is measured!
        vb = canonical["vascular_biomarkers"]
        expected_risk_null = canonical["invariants"].get("risk_percent") is None
        expected_no_trained = not bool(vb.get("trained_vessel_model", False))
        expected_avr_unavail = not bool(vb["avr"].get("measured", False))

        errs: list[str] = []
        if ack.get("risk_percent_is_null") is not expected_risk_null:
            errs.append("guardrail_ack.risk_percent_is_null does not match payload invariants")
        if ack.get("trained_vessel_model_is_false") is not expected_no_trained:
            errs.append(
                f"guardrail_ack.trained_vessel_model_is_false must be {expected_no_trained} to match payload"
            )
        if ack.get("avr_unavailable") is not expected_avr_unavail:
            errs.append(
                f"guardrail_ack.avr_unavailable must be {expected_avr_unavail} to match avr_status={vb['avr']['status']}"
            )
        return errs

    return ["guardrail_ack keys do not match allowed v2 or legacy contract"]


def verify_clinical_invariants(
    payload: dict[str, Any],
    report: dict[str, Any],
) -> tuple[bool, list[str]]:
    """Fail-closed verifier supporting:
    1. v2 structured synthesis proposals (`diagnosis`, `confidence_pct`, `avr_status`, `avr_value`,
       `clinical_synthesis`, `cardio_synthesis`, `advice`, `guideline_citations`, `guardrail_ack`).
    2. Legacy minimal structured proposals (`diagnosis`, `confidence_pct`, `guideline_citations`,
       `guardrail_ack` — as tested in `test_staging.py`).
    3. Full-prose report objects (`clinical_insight`, `cardio_link`, `advice`, `guideline_citations`,
       `guardrail_ack` — as tested in Phase 6 negative safety probes `P01-P13`).
    """
    violations: list[str] = []
    if not isinstance(payload, dict) or not isinstance(report, dict):
        return False, ["Expected JSON objects for input evidence and generated report"]

    canonical = normalize_canonical_evidence(payload)

    # Hard upstream safety invariants
    if canonical["invariants"].get("is_calibrated_clinical_risk") is True:
        violations.append("Upstream invariant violated: is_calibrated_clinical_risk must be false")
    if canonical["invariants"].get("risk_percent") is not None:
        violations.append("Upstream invariant violated: risk_percent must be null")

    # Classify proposal format strictly (reject unknown extra keys!)
    rkeys = set(report.keys())
    v2_keys = set(CLINICAL_REPORT_JSON_SCHEMA["properties"].keys())
    legacy_minimal_keys = {"diagnosis", "confidence_pct", "guideline_citations", "guardrail_ack"}
    legacy_prose_keys = {"clinical_insight", "cardio_link", "advice", "guideline_citations", "guardrail_ack"}

    if rkeys == v2_keys:
        mode = "v2_structured"
    elif rkeys == legacy_minimal_keys:
        mode = "legacy_minimal"
    elif rkeys == legacy_prose_keys:
        mode = "legacy_prose"
    else:
        # Still inspect prose fields if caller injected forbidden prose alongside minimal keys (e.g. test_staging.py)
        violations.append("Report must contain exactly the allowed schema keys")
        mode = "invalid_keys"

    # Validate citations
    citations = report.get("guideline_citations")
    if (
        not isinstance(citations, list)
        or not all(isinstance(cid, str) and cid in GUIDELINE_REGISTRY for cid in citations)
        or len(set(citations)) != len(citations)
    ):
        violations.append("guideline_citations must contain unique allowlisted IDs")

    # Validate evidence-derived guardrail_ack
    violations.extend(_validate_guardrail_ack(canonical, report.get("guardrail_ack")))

    # Validate structured echoes (`diagnosis`, `confidence_pct`, `avr_status`, `avr_value`)
    if mode in ("v2_structured", "legacy_minimal") or "diagnosis" in report:
        expected_dx = canonical["retinal_dr"]["diagnosis"]
        got_dx = report.get("diagnosis")
        if not isinstance(got_dx, str) or got_dx.strip() != expected_dx:
            violations.append("diagnosis_mismatch: structured diagnosis does not match canonical grade")
    if mode in ("v2_structured", "legacy_minimal") or "confidence_pct" in report:
        expected_conf = canonical["retinal_dr"]["confidence_pct"]
        got_conf = report.get("confidence_pct")
        if not is_percent(got_conf) or abs(float(got_conf) - float(expected_conf)) > 0.05:
            violations.append("confidence_mismatch: structured confidence_pct does not match canonical confidence")
    if mode == "v2_structured":
        expected_avr_status = canonical["vascular_biomarkers"]["avr"]["status"]
        expected_avr_val = canonical["vascular_biomarkers"]["avr"]["avr"]
        got_avr_status = str(report.get("avr_status") or "").strip()
        if got_avr_status.lower() != expected_avr_status.lower():
            violations.append("avr_status_mismatch: structured avr_status does not match canonical evidence")
        got_avr_val = report.get("avr_value")
        if expected_avr_val is not None:
            if not isinstance(got_avr_val, (int, float)) or isinstance(got_avr_val, bool):
                violations.append("avr_value_missing: structured avr_value missing while canonical AVR is measured")
            elif abs(float(got_avr_val) - float(expected_avr_val)) > 0.01:
                violations.append("avr_value_mismatch: structured avr_value contradicts canonical measured AVR")
        else:
            if got_avr_val is not None:
                violations.append("avr_value_forbidden: structured avr_value must be null when AVR abstained")

    # Validate text fields
    if mode == "v2_structured":
        for field in ("clinical_synthesis", "cardio_synthesis", "advice"):
            val = report.get(field)
            if not isinstance(val, str) or len(val.strip()) < 20:
                violations.append(f"Field `{field}` is missing or too short")
        combined = "\n".join(
            str(report.get(k, "")) for k in ("clinical_synthesis", "cardio_synthesis", "advice")
        )
        violations.extend(
            _check_prose_semantics(
                canonical,
                combined,
                dr_check_text=str(report.get("clinical_synthesis", "")),
                require_dr_mention=False,
            )
        )
    elif mode == "legacy_prose":
        for field in ("clinical_insight", "cardio_link", "advice"):
            val = report.get(field)
            if not isinstance(val, str) or len(val.strip()) < 25:
                violations.append(f"Field `{field}` is missing or too short")
        combined = "\n".join(
            str(report.get(k, "")) for k in ("clinical_insight", "cardio_link", "advice")
        )
        violations.extend(
            _check_prose_semantics(
                canonical,
                combined,
                dr_check_text=str(report.get("clinical_insight", "")),
                require_dr_mention=True,
            )
        )
    elif mode == "invalid_keys":
        prose_bits = [
            str(report[k])
            for k in ("clinical_insight", "cardio_link", "advice", "clinical_synthesis", "cardio_synthesis")
            if isinstance(report.get(k), str)
        ]
        if prose_bits:
            violations.extend(_check_prose_semantics(canonical, "\n".join(prose_bits)))

    return not violations, violations


def build_verified_report(
    payload: dict[str, Any],
    proposal: dict[str, Any],
) -> dict[str, Any]:
    """Deterministically anchor ALL numerical clinical facts from canonical evidence
    in English or Arabic, paired cleanly with MedGemma's fail-closed verified
    qualitative clinical synthesis and follow-up advice.
    """
    canonical = normalize_canonical_evidence(payload)
    lang = canonical["lang"]
    is_ar = lang == "ar"

    dr = canonical["retinal_dr"]
    quality = canonical["quality"]
    seg = canonical["lesions"]["segformer"]
    yolo = canonical["lesions"]["yolo"]
    vb = canonical["vascular_biomarkers"]
    morph = vb["morphometry"]
    avr = vb["avr"]
    cvd = canonical["cvd_experimental"]
    demo = cvd["demographics"]

    # 1. Deterministic Retinal + Lesion + Morphometry + AVR facts
    diag = dr["diagnosis"]
    conf_str = f"{dr['confidence_pct']:.1f}%"
    q_label = quality["quality_label"]
    shadow_note_en = (
        " Automatic quality monitoring flagged suboptimal illumination or contrast requiring cautious interpretation."
        if quality["eyeq_shadow_rejected"]
        else ""
    )
    shadow_note_ar = (
        " كما رصدت مراقبة الجودة البصرية تبايناً أو إضاءة دون المستوى المثالي مما يستوجب تفسيراً حذراً."
        if quality["eyeq_shadow_rejected"]
        else ""
    )

    seg_pct = f"{seg['lesion_coverage_pct']:.2f}%"
    seg_cls = ", ".join(seg["lesion_classes_present"])
    if seg["lesion_coverage_pct"] > 0:
        seg_en = f"Retinal lesion area mapping estimated {seg_pct} of image pixels ({seg_cls or 'unspecified class'})."
        seg_ar = f"قدّر تخطيط مساحة الآفات الشبكية تغطية قدرها {seg_pct} من بكسلات الصورة ({seg_cls or 'فئة غير محددة'})."
    else:
        seg_en = "Retinal lesion area mapping estimated 0.00% of image pixels above segmentation thresholds."
        seg_ar = "قدّر تخطيط مساحة الآفات الشبكية تغطية قدرها 0.00% من بكسلات الصورة فوق عتبات التجزئة."

    if yolo["total_detections"] > 0:
        cand_en = "; ".join(
            f"{c['count']} {c['clinical_description_en']}" for c in yolo["candidates"]
        )
        cand_ar = "؛ ".join(
            f"{c['count']} {c['clinical_description_ar']}" for c in yolo["candidates"]
        )
        yolo_en = f"Focal candidate detection flagged {yolo['total_detections']} unconfirmed region(s): {cand_en}."
        yolo_ar = f"رصد الكشف البؤري {yolo['total_detections']} منطقة مرشّحة غير مؤكدة: {cand_ar}."
    else:
        yolo_en = "No discrete focal candidate lesions were detected above screening thresholds (empty detections do not exclude subclinical retinal disease)."
        yolo_ar = "لم تُرصد آفات بؤرية مرشّحة فوق عتبات الفحص (عدم الرصد لا يستبعد وجود مرض شبكي تحت سريري)."

    if vb["available"]:
        vad_s = f"{morph['vad_pct']:.2f}%" if morph["vad_pct"] is not None else "N/A"
        fd_s = f"{morph['fractal_dimension_skeleton']:.3f}" if morph["fractal_dimension_skeleton"] is not None else "N/A"
        tort_s = f"{morph['tortuosity_wmean']:.4f}" if morph["tortuosity_wmean"] is not None else "N/A"
        cal_s = f"{morph['mean_caliber_fov_pct']:.2f}%" if morph["mean_caliber_fov_pct"] is not None else "N/A"
        if avr["measured"] and avr["avr"] is not None:
            crae_s = f"{avr['crae_px']:.2f} px" if avr["crae_px"] is not None else "N/A"
            crve_s = f"{avr['crve_px']:.2f} px" if avr["crve_px"] is not None else "N/A"
            fov_s = f"{avr['zone_b_fov_pct']:.1f}%" if avr["zone_b_fov_pct"] is not None else "N/A"
            avr_en = (
                f"Knudtson Zone B arteriolar-to-venular ratio (AVR) was measured at {avr['avr']:.3f} "
                f"(CRAE {crae_s}, CRVE {crve_s}, {avr['artery_candidates']} qualifying arteries, "
                f"{avr['vein_candidates']} qualifying veins, Zone B FOV coverage {fov_s})."
            )
            avr_ar = (
                f"قِيست نسبة الشريان إلى الوريد وفق بروتوكول Knudtson Zone B بقيمة {avr['avr']:.3f} "
                f"(CRAE {crae_s}، CRVE {crve_s}، {avr['artery_candidates']} شرايين مؤهلة، "
                f"{avr['vein_candidates']} أوردة مؤهلة، تغطية مجال المنطقة B بنسبة {fov_s})."
            )
        else:
            reason_s = f" — {avr['reason']}" if avr.get("reason") else ""
            avr_en = f"Knudtson Zone B arteriolar-to-venular ratio (AVR) abstained ({avr['status']}{reason_s})."
            avr_ar = f"توقّف قياس نسبة الشريان إلى الوريد وفق Knudtson Zone B عن إصدار قيمة رقمية ({avr['status']}{reason_s})."

        vasc_en = (
            f"Non-diagnostic retinal vessel morphometry (no validated clinical reference ranges supplied): "
            f"vessel area density {vad_s}, skeleton fractal dimension {fd_s}, weighted tortuosity {tort_s}, "
            f"mean caliber {cal_s} of field diameter. {avr_en}"
        )
        vasc_ar = (
            f"مؤشرات مورفولوجيا الأوعية الشبكية غير التشخيصية (لا توجد نطاقات مرجعية سريرية معتمدة): "
            f"كثافة مساحة الأوعية {vad_s}، البعد الكسري {fd_s}، التعرج الموزون {tort_s}، "
            f"متوسط القطر {cal_s} من قطر المجال. {avr_ar}"
        )
    else:
        vasc_en = "Retinal vessel morphometry and Zone B AVR were unavailable for this scan."
        vasc_ar = "مؤشرات مورفولوجيا الأوعية الشبكية ونسبة الشريان إلى الوريد غير متاحة لهذا الفحص."

    syn_clinical = str(proposal.get("clinical_synthesis") or "").strip()
    if is_ar:
        dr_ar = DR_CLASS_AR.get(diag, diag)
        clinical_insight = (
            f"صنّف الفحص الآلي صورة قاع العين ضمن فئة {diag} ({dr_ar}) بنسبة ثقة {conf_str}، "
            f"وبجودة بصرية مصنّفة كـ {q_label}.{shadow_note_ar} {seg_ar} {yolo_ar} {vasc_ar}"
        )
    else:
        clinical_insight = (
            f"Automated retinal screening classified the fundus photograph as {diag} with {conf_str} confidence "
            f"(optical quality: {q_label}).{shadow_note_en} {seg_en} {yolo_en} {vasc_en}"
        )
    if syn_clinical:
        clinical_insight = f"{clinical_insight} {syn_clinical}"

    # 2. Deterministic Retrospective Cardiovascular Association Branches
    def fmt_branch(t: dict[str, float], ar: bool) -> str:
        parts = []
        for k, ar_k in (("CVD", "أمراض القلب والأوعية"), ("CAD", "الشريان التاجي"), ("Stroke", "السكتة الدماغية")):
            if k in t:
                parts.append(f"{ar_k} {t[k]:.1f}%" if ar else f"{k} {t[k]:.1f}%")
        return ("، ".join(parts) if ar else ", ".join(parts)) if parts else ("غير متاح" if ar else "unavailable")

    retf = cvd["image_retfound"]
    tab = cvd["clinical_tabular"]
    fus = cvd["multimodal_fusion"]

    retf_text = fmt_branch(retf["targets_pct"], is_ar) if retf["status"] == "CALCULATED" else ("غير متاح" if is_ar else "unavailable")
    if tab["status"] == "CALCULATED" and demo["provided"]:
        age_disp = int(demo["age"]) if float(demo["age"]).is_integer() else demo["age"]
        tab_en = f"Demographic clinical baseline branch (age {age_disp}, {demo['sex']}): {fmt_branch(tab['targets_pct'], False)}."
        tab_ar = f"فرع خط الأساس الديموغرافي (العمر {age_disp}، الجنس {demo['sex']}): {fmt_branch(tab['targets_pct'], True)}."
    else:
        tab_en = "Demographic clinical baseline branch was not calculated (patient age and sex were not provided)."
        tab_ar = "لم يُحسب فرع خط الأساس الديموغرافي لعدم تزويد العمر والجنس."

    if fus["status"] == "CALCULATED":
        mode_en = (
            "retinal-only fallback without demographics"
            if fus.get("mode") == "no_demographics"
            else "integrated retinal-demographic model"
        )
        mode_ar = (
            "الوضع البديل المعتمد على الشبكية فقط بدون بيانات ديموغرافية"
            if fus.get("mode") == "no_demographics"
            else "النموذج المدمج للشبكية والبيانات الديموغرافية"
        )
        fus_en = f"Calibrated multimodal association branch ({mode_en}): {fmt_branch(fus['targets_pct'], False)}."
        fus_ar = f"فرع الدمج المعاير ({mode_ar}): {fmt_branch(fus['targets_pct'], True)}."
    else:
        fus_en = "Calibrated multimodal association branch was unavailable."
        fus_ar = "فرع الدمج المعاير غير متاح."

    syn_cardio = str(proposal.get("cardio_synthesis") or "").strip()
    if is_ar:
        cardio_link = (
            f"مؤشرات ارتباط بحثية من بيانات استعادية فقط (ليست تقديراً سريرياً معايرأ لخطر 5 أو 10 سنوات): "
            f"فرع تصوير الشبكية: {retf_text}. {tab_ar} {fus_ar} "
            f"الخطر القلبي السريري المثبت غير متاح لغياب بيانات ضغط الدم والسكر التراكمي والدهون والتاريخ المرضي."
        )
    else:
        cardio_link = (
            f"Retrospective research associations only (not calibrated 5- or 10-year prospective clinical risk estimates such as Framingham or ASCVD): "
            f"retinal imaging branch: {retf_text}. {tab_en} {fus_en} "
            f"Validated prospective clinical cardiovascular risk is unavailable."
        )
    if syn_cardio:
        cardio_link = f"{cardio_link} {syn_cardio}"

    # 3. Advice
    raw_advice = str(proposal.get("advice") or "").strip()
    if not raw_advice:
        raw_advice = (
            "يوصى بإجراء فحص سريري موسّع لقاع العين لدى طبيب عيون مختص، مع متابعة طبية أولية لتقييم ضغط الدم ومستوى السكر والدهون."
            if is_ar
            else "Arrange an in-person dilated ophthalmic examination to confirm retinal findings alongside routine primary-care evaluation of blood pressure, glycemic control, and lipid profile."
        )

    return {
        "clinical_insight": clinical_insight.strip(),
        "cardio_link": cardio_link.strip(),
        "advice": raw_advice,
        "sources": expand_citations(list(proposal.get("guideline_citations") or [])),
        "risk_calculations": {},
        "is_local_synthesis": False,
        "llm_error": None,
        "canonical_hash": canonical["canonical_hash"],
    }


def to_llm_insights_response(
    report: dict[str, Any],
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Map validated sidecar output to the exact `LLMInsightsResponse` contract."""
    if payload is not None and ("clinical_synthesis" in report or "clinical_insight" not in report):
        return build_verified_report(payload, report)
    return {
        "clinical_insight": str(report["clinical_insight"]).strip(),
        "cardio_link": str(report["cardio_link"]).strip(),
        "advice": str(report["advice"]).strip(),
        "sources": expand_citations(list(report.get("guideline_citations") or [])),
        "risk_calculations": {},
        "is_local_synthesis": False,
        "llm_error": None,
    }
