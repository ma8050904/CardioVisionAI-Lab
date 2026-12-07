#!/usr/bin/env python3
"""
CardioVisionAI: Final Research Release PDF Generator
Canonical Script: scripts/generate_release_pdfs.py

Renders publication-quality PDF documents from:
1. PROJECT_REPORT.md -> docs/reports/PROJECT_REPORT.pdf
2. MEDICAL_AI_RESEARCH_REPORT.md -> docs/reports/MEDICAL_AI_RESEARCH_REPORT.pdf
3. TECHNICAL_ENGINEERING_REPORT.md -> docs/reports/TECHNICAL_ENGINEERING_REPORT.pdf
"""

import os
import re
import sys
from pathlib import Path
from typing import List, Tuple, Any, Dict

from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
    PageBreak,
    KeepTogether,
    HRFlowable,
)
from reportlab.pdfgen import canvas

WORKSPACE_ROOT = Path("/Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy")
DOCS_REPORTS_DIR = WORKSPACE_ROOT / "docs" / "reports"
DOCS_REPORTS_DIR.mkdir(parents=True, exist_ok=True)


class NumberedCanvas(canvas.Canvas):
    """Two-pass canvas to dynamically compute and print total page count."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self.draw_page_decorations(num_pages)
            super().showPage()
        super().save()

    def draw_page_decorations(self, page_count: int):
        self.saveState()
        self.setFont("Helvetica-Bold", 8)
        self.setFillColor(colors.HexColor("#4B5563"))

        # Running Header (Skip on Cover/First page)
        if self._pageNumber > 1:
            self.drawString(54, letter[1] - 36, "CARDIOVISIONAI RESEARCH RELEASE v1.0.0")
            self.setFont("Helvetica", 8)
            self.drawRightString(letter[0] - 54, letter[1] - 36, getattr(self, "report_title", "Technical Report"))
            self.setStrokeColor(colors.HexColor("#E5E7EB"))
            self.setLineWidth(0.75)
            self.line(54, letter[1] - 42, letter[0] - 54, letter[1] - 42)

        # Running Footer
        self.setFont("Helvetica-Bold", 7.5)
        self.setFillColor(colors.HexColor("#6B7280"))
        self.drawString(54, 32, "RESEARCH RELEASE — EXPERIMENTAL EVALUATION ONLY — NOT A CLINICAL DIAGNOSIS")
        self.setFont("Helvetica", 8)
        self.drawRightString(letter[0] - 54, 32, f"Page {self._pageNumber} of {page_count}")
        self.setStrokeColor(colors.HexColor("#E5E7EB"))
        self.setLineWidth(0.75)
        self.line(54, 44, letter[0] - 54, 44)

        self.restoreState()


def clean_markdown_inline(text: str) -> str:
    """Escapes XML entities and converts markdown bold/italic/code to ReportLab tags."""
    # Escape ampersands not already part of an entity
    text = re.sub(r"&(?!amp;|lt;|gt;|quot;|#\d+;)", "&amp;", text)
    text = text.replace("<", "&lt;").replace(">", "&gt;")

    # Code tags `code` -> <font name="Courier">code</font>
    text = re.sub(r"`([^`]+)`", r'<font name="Courier" color="#1E293B" size="8.5">\1</font>', text)
    # Bold **text** -> <b>text</b>
    text = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", text)
    # Italic *text* or _text_
    text = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<i>\1</i>", text)
    text = re.sub(r"(?<!_)_([^_]+)_(?!_)", r"<i>\1</i>", text)
    # Links [label](url) -> <u>label</u>
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"<u>\1</u>", text)

    return text.strip()


def parse_markdown_to_flowables(md_content: str, styles: dict) -> List[Any]:
    flowables = []
    lines = md_content.splitlines()
    i = 0
    n = len(lines)

    in_code_block = False
    code_block_lines = []

    while i < n:
        line = lines[i]
        stripped = line.strip()

        # Fenced code block handling
        if stripped.startswith("```"):
            if in_code_block:
                in_code_block = False
                code_text = "<br/>".join([clean_markdown_inline(l) for l in code_block_lines])
                flowables.append(Spacer(1, 4))
                p = Paragraph(code_text, styles["CodeBlock"])
                t = Table([[p]], colWidths=[letter[0] - 108])
                t.setStyle(TableStyle([
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
                    ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#E2E8F0")),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                    ("LEFTPADDING", (0, 0), (-1, -1), 10),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                ]))
                flowables.append(t)
                flowables.append(Spacer(1, 6))
                code_block_lines = []
            else:
                in_code_block = True
                code_block_lines = []
            i += 1
            continue

        if in_code_block:
            code_block_lines.append(line)
            i += 1
            continue

        # Blank line
        if not stripped:
            flowables.append(Spacer(1, 4))
            i += 1
            continue

        # Horizontal Rule
        if stripped in ["---", "***", "___"]:
            flowables.append(Spacer(1, 6))
            flowables.append(HRFlowable(width="100%", thickness=0.8, color=colors.HexColor("#CBD5E1"), spaceAfter=8))
            i += 1
            continue

        # Headings
        if stripped.startswith("# "):
            title = clean_markdown_inline(stripped[2:])
            flowables.append(Spacer(1, 14))
            flowables.append(Paragraph(title, styles["CustomTitle"]))
            flowables.append(HRFlowable(width="100%", thickness=1.5, color=colors.HexColor("#1E40AF"), spaceAfter=12))
            i += 1
            continue
        elif stripped.startswith("## "):
            h2 = clean_markdown_inline(stripped[3:])
            flowables.append(Spacer(1, 12))
            flowables.append(Paragraph(h2, styles["CustomH2"]))
            flowables.append(HRFlowable(width="100%", thickness=0.75, color=colors.HexColor("#93C5FD"), spaceAfter=8))
            i += 1
            continue
        elif stripped.startswith("### "):
            h3 = clean_markdown_inline(stripped[4:])
            flowables.append(Spacer(1, 8))
            flowables.append(Paragraph(h3, styles["CustomH3"]))
            i += 1
            continue
        elif stripped.startswith("#### "):
            h4 = clean_markdown_inline(stripped[5:])
            flowables.append(Spacer(1, 6))
            flowables.append(Paragraph(h4, styles["CustomH4"]))
            i += 1
            continue

        # Blockquote (> text)
        if stripped.startswith(">"):
            quote_text = clean_markdown_inline(stripped.lstrip("> "))
            p = Paragraph(f"<b>Note:</b> {quote_text}", styles["Callout"])
            t = Table([[p]], colWidths=[letter[0] - 108])
            t.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#EFF6FF")),
                ("LEFTPADDING", (0, 0), (-1, -1), 12),
                ("RIGHTPADDING", (0, 0), (-1, -1), 12),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LINEBEFORE", (0, 0), (0, -1), 3.5, colors.HexColor("#3B82F6")),
            ]))
            flowables.append(t)
            flowables.append(Spacer(1, 6))
            i += 1
            continue

        # Markdown Table (| col | col |)
        if stripped.startswith("|") and stripped.endswith("|"):
            table_lines = []
            while i < n and lines[i].strip().startswith("|"):
                table_lines.append(lines[i].strip())
                i += 1

            rows = []
            for tl in table_lines:
                # Skip divider line (|---|---|)
                if re.match(r"^\|(\s*:?-+:?\s*\|)+$", tl):
                    continue
                cells = [c.strip() for c in tl.strip("|").split("|")]
                rows.append([Paragraph(clean_markdown_inline(c), styles["TableBody"]) for c in cells])

            if rows:
                col_count = len(rows[0])
                total_w = letter[0] - 108
                col_w = total_w / col_count
                t = Table(rows, colWidths=[col_w] * col_count)
                t.setStyle(TableStyle([
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1E3A8A")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("ALIGN", (0, 0), (-1, -1), "LEFT"),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.HexColor("#FFFFFF"), colors.HexColor("#F8FAFC")]),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#E2E8F0")),
                ]))
                # Format header row paragraphs
                for c_idx in range(col_count):
                    raw_p = rows[0][c_idx].text
                    rows[0][c_idx] = Paragraph(f"<b>{raw_p}</b>", styles["TableHeader"])
                flowables.append(Spacer(1, 6))
                flowables.append(t)
                flowables.append(Spacer(1, 8))
            continue

        # Bullet list item (- or *)
        if stripped.startswith(("- ", "* ")):
            bullet_text = clean_markdown_inline(stripped[2:])
            flowables.append(Paragraph(f"&bull;&nbsp;&nbsp;{bullet_text}", styles["BulletItem"]))
            i += 1
            continue

        # Numbered list item (1. text)
        if re.match(r"^\d+\.\s", stripped):
            num_match = re.match(r"^(\d+\.)\s*(.*)", stripped)
            if num_match:
                prefix, num_text = num_match.groups()
                flowables.append(Paragraph(f"<b>{prefix}</b>&nbsp;&nbsp;{clean_markdown_inline(num_text)}", styles["BulletItem"]))
            i += 1
            continue

        # Regular paragraph
        p_text = clean_markdown_inline(stripped)
        flowables.append(Paragraph(p_text, styles["BodyTextCustom"]))
        flowables.append(Spacer(1, 4))
        i += 1

    return flowables


def build_report_pdf(md_path: Path, pdf_path: Path, report_title: str) -> bool:
    print(f"\n[Compiling PDF] {md_path.name} -> {pdf_path.name}...")
    if not md_path.exists():
        print(f"ERROR: Missing source file {md_path}")
        return False

    with open(md_path, "r", encoding="utf-8") as f:
        md_text = f.read()

    doc = SimpleDocTemplate(
        str(pdf_path),
        pagesize=letter,
        leftMargin=54,
        rightMargin=54,
        topMargin=54,
        bottomMargin=54,
    )

    base_styles = getSampleStyleSheet()

    styles = {
        "CustomTitle": ParagraphStyle(
            "CustomTitle",
            parent=base_styles["Title"],
            fontName="Helvetica-Bold",
            fontSize=18,
            leading=22,
            textColor=colors.HexColor("#0F2942"),
            alignment=0,
            spaceAfter=4,
        ),
        "CustomH2": ParagraphStyle(
            "CustomH2",
            fontName="Helvetica-Bold",
            fontSize=13,
            leading=16,
            textColor=colors.HexColor("#1E3A8A"),
            spaceBefore=8,
            spaceAfter=4,
            keepWithNext=True,
        ),
        "CustomH3": ParagraphStyle(
            "CustomH3",
            fontName="Helvetica-Bold",
            fontSize=10.5,
            leading=13,
            textColor=colors.HexColor("#1E293B"),
            spaceBefore=6,
            spaceAfter=2,
            keepWithNext=True,
        ),
        "CustomH4": ParagraphStyle(
            "CustomH4",
            fontName="Helvetica-Bold",
            fontSize=9.5,
            leading=12,
            textColor=colors.HexColor("#334155"),
            spaceBefore=4,
            spaceAfter=2,
            keepWithNext=True,
        ),
        "BodyTextCustom": ParagraphStyle(
            "BodyTextCustom",
            fontName="Helvetica",
            fontSize=8.5,
            leading=11.5,
            textColor=colors.HexColor("#1F2937"),
            spaceAfter=3,
        ),
        "BulletItem": ParagraphStyle(
            "BulletItem",
            fontName="Helvetica",
            fontSize=8.5,
            leading=11.5,
            textColor=colors.HexColor("#1F2937"),
            leftIndent=12,
            spaceAfter=2,
        ),
        "Callout": ParagraphStyle(
            "Callout",
            fontName="Helvetica",
            fontSize=8.5,
            leading=11.5,
            textColor=colors.HexColor("#1E3A8A"),
        ),
        "TableHeader": ParagraphStyle(
            "TableHeader",
            fontName="Helvetica-Bold",
            fontSize=8,
            leading=10,
            textColor=colors.white,
        ),
        "TableBody": ParagraphStyle(
            "TableBody",
            fontName="Helvetica",
            fontSize=8,
            leading=10,
            textColor=colors.HexColor("#1F2937"),
        ),
        "CodeBlock": ParagraphStyle(
            "CodeBlock",
            fontName="Courier",
            fontSize=7.5,
            leading=9.5,
            textColor=colors.HexColor("#0F172A"),
        ),
    }

    flowables = parse_markdown_to_flowables(md_text, styles)

    def on_page_setup(canvas_obj, doc_obj):
        canvas_obj.report_title = report_title

    doc.build(flowables, canvasmaker=NumberedCanvas, onFirstPage=on_page_setup, onLaterPages=on_page_setup)
    size_bytes = pdf_path.stat().st_size
    print(f"SUCCESS: Generated {pdf_path.name} ({size_bytes:,} bytes)")
    return True


def main():
    print("=" * 70)
    print("CARDIOVISIONAI RELEASE REPORT PDF GENERATION")
    print("=" * 70)

    reports = [
        (
            WORKSPACE_ROOT / "PROJECT_REPORT.md",
            DOCS_REPORTS_DIR / "PROJECT_REPORT.pdf",
            "CardioVisionAI - Complete Project Report",
        ),
        (
            WORKSPACE_ROOT / "MEDICAL_AI_RESEARCH_REPORT.md",
            DOCS_REPORTS_DIR / "MEDICAL_AI_RESEARCH_REPORT.pdf",
            "CardioVisionAI - Medical AI Research Report",
        ),
        (
            WORKSPACE_ROOT / "TECHNICAL_ENGINEERING_REPORT.md",
            DOCS_REPORTS_DIR / "TECHNICAL_ENGINEERING_REPORT.pdf",
            "CardioVisionAI - Technical Engineering Report",
        ),
    ]

    successes = 0
    for md_file, pdf_file, title in reports:
        if build_report_pdf(md_file, pdf_file, title):
            successes += 1

    print("\n" + "=" * 70)
    print(f"PDF GENERATION SUMMARY: {successes} of {len(reports)} generated successfully.")
    print("=" * 70)
    return 0 if successes == len(reports) else 1


if __name__ == "__main__":
    sys.exit(main())
