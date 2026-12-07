"""Research context; retinal classes are never mapped to cardiac risk or treatment."""
DR_CLASSES = {"Normal", "Mild", "Moderate", "Severe", "Proliferative"}


def get_rag_context(diagnosis, yolo_findings=""):
    label = diagnosis.strip() if isinstance(diagnosis, str) else "Unavailable"
    if label not in DR_CLASSES:
        label = "Unavailable"
    context = (
        "[RETINAL RESEARCH CONTEXT]\n"
        f"Reported DR classifier class: {label}\n"
        "This is a model classification, not a confirmed patient diagnosis.\n"
        "A DR class does not establish specific lesions, normal blood vessels, absence of disease, "
        "cardiac disease, coronary anatomy, heart rate, or future cardiovascular risk.\n"
        "Only explicitly supplied detections, segmentation measurements and independently sourced "
        "research branch scores may be discussed. No risk tiers or treatment protocols are inferred.\n"
        "Validated cardiovascular risk is unavailable. Professional assessment is needed for clinical decisions.\n"
    )
    if yolo_findings:
        context += f"Supplied YOLO findings: {yolo_findings}\n"
    return context
