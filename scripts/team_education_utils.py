#!/usr/bin/env python3
"""
CardioVisionAI - Team Education Documentation Utilities
Provides specialized Arabic styling, PDF rendering with Playwright, image encoding,
SVG vector graphics, and two-pass Table of Contents resolution.
"""

import base64
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

WORKSPACE_DIR = Path("/Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy")
ARTIFACTS_DIR = WORKSPACE_DIR / "artifacts"
DOCS_DIR = WORKSPACE_DIR / "docs" / "final_documentation"
SCREENSHOTS_DIR = DOCS_DIR / "screenshots"

def load_image_b64(rel_path: str) -> str:
    """Load an image file and return a base64 data URI."""
    candidates = [
        SCREENSHOTS_DIR / rel_path,
        DOCS_DIR / rel_path,
        ARTIFACTS_DIR / "ui_verification" / "typography" / rel_path,
        ARTIFACTS_DIR / "ui_verification" / rel_path,
        WORKSPACE_DIR / rel_path,
        Path(rel_path)
    ]
    full_path = None
    for cand in candidates:
        if cand.exists() and cand.is_file():
            full_path = cand
            break
    if full_path is None:
        print(f"[WARN] Image not found: {rel_path}")
        return ""
    
    ext = full_path.suffix.lower().replace(".", "")
    if ext == "jpg":
        ext = "jpeg"
    mime = f"image/{ext}" if ext in ["png", "jpeg", "svg+xml", "webp"] else "image/png"
    encoded = base64.b64encode(full_path.read_bytes()).decode("utf-8")
    return f"data:{mime};base64,{encoded}"

def get_arabic_shared_css() -> str:
    """Return publication-grade Arabic typography CSS for educational handbooks."""
    return """
    @page {
        size: A4;
        margin: 18mm 16mm 18mm 16mm;
    }

    *, *:before, *:after {
        box-sizing: border-box;
    }

    body {
        font-family: -apple-system, BlinkMacSystemFont, "Geeza Pro", "DecoType Naskh", "Noto Naskh Arabic", "Segoe UI", Tahoma, Arial, sans-serif;
        font-size: 10pt;
        line-height: 1.8;
        color: #0f172a;
        background-color: #ffffff;
        margin: 0;
        padding: 0;
        direction: rtl;
        text-align: justify;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
    }

    /* English term wrapper within Arabic sentences */
    .en {
        direction: ltr;
        display: inline-block;
        unicode-bidi: isolate;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-weight: 600;
        color: #0369a1;
        font-size: 0.95em;
    }

    .math {
        direction: ltr;
        display: inline-block;
        unicode-bidi: isolate;
        font-family: "Cambria Math", "Times New Roman", serif;
        font-weight: 600;
        color: #0f172a;
    }

    /* Headings */
    h1, h2, h3, h4 {
        color: #0f172a;
        font-weight: 700;
        line-height: 1.4;
        margin-top: 18px;
        margin-bottom: 8px;
        page-break-after: avoid;
        break-after: avoid;
    }

    h1 {
        font-size: 20pt;
        color: #0369a1;
        border-bottom: 2.5px solid #0284c7;
        padding-bottom: 6px;
        margin-top: 24px;
        margin-bottom: 14px;
    }

    h2 {
        font-size: 15pt;
        color: #0f172a;
        border-right: 4px solid #0284c7;
        padding-right: 8px;
        margin-top: 20px;
        margin-bottom: 10px;
    }

    h3 {
        font-size: 12.5pt;
        color: #1e293b;
        margin-top: 14px;
        margin-bottom: 6px;
    }

    h4 {
        font-size: 11pt;
        color: #334155;
    }

    p {
        margin: 0 0 10px 0;
        line-height: 1.8;
    }

    ul, ol {
        margin: 0 0 12px 0;
        padding-right: 22px;
        padding-left: 0;
    }

    li {
        margin-bottom: 6px;
        line-height: 1.75;
    }

    /* Educational Box Components */
    .concept-box {
        background: #f0f9ff;
        border-right: 4px solid #0284c7;
        border-radius: 6px;
        padding: 12px 14px;
        margin: 12px 0 14px 0;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .concept-box-title {
        font-weight: 700;
        color: #0369a1;
        font-size: 10.5pt;
        margin-bottom: 6px;
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .system-role-box {
        background: #f8fafc;
        border-right: 4px solid #475569;
        border-radius: 6px;
        padding: 12px 14px;
        margin: 12px 0 14px 0;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .system-role-title {
        font-weight: 700;
        color: #334155;
        font-size: 10.5pt;
        margin-bottom: 6px;
    }

    .speech-box {
        background: #ecfdf5;
        border-right: 4px solid #059669;
        border-radius: 6px;
        padding: 12px 14px;
        margin: 12px 0 14px 0;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .speech-title {
        font-weight: 700;
        color: #047857;
        font-size: 10.5pt;
        margin-bottom: 6px;
    }

    .qa-box {
        background: #ffffff;
        border: 1.5px solid #e2e8f0;
        border-radius: 8px;
        padding: 9px 14px;
        margin: 10px 0;
        page-break-inside: avoid;
        break-inside: avoid;
        box-shadow: 0 1px 3px rgba(0,0,0,0.03);
    }

    .qa-q {
        font-weight: 700;
        color: #b91c1c;
        font-size: 10.5pt;
        margin-bottom: 6px;
        border-bottom: 1px dashed #cbd5e1;
        padding-bottom: 4px;
    }

    .qa-a {
        color: #1e293b;
        line-height: 1.75;
    }

    .takeaway-box {
        background: #faf5ff;
        border-right: 4px solid #9333ea;
        border-radius: 6px;
        padding: 12px 14px;
        margin: 12px 0 16px 0;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .takeaway-title {
        font-weight: 700;
        color: #7e22ce;
        font-size: 11.5pt;
        margin-bottom: 8px;
    }

    /* Tables */
    table {
        width: 100%;
        border-collapse: collapse;
        font-size: 8.5pt;
        margin: 10px 0 14px 0;
        page-break-inside: auto;
        break-inside: auto;
        background: #ffffff;
        direction: rtl;
    }

    th {
        background-color: #0f172a;
        color: #ffffff;
        font-weight: 700;
        text-align: right;
        padding: 6px 8px;
        border: 1px solid #0f172a;
        font-size: 8.5pt;
    }

    td {
        padding: 5px 8px;
        border: 1px solid #cbd5e1;
        color: #1e293b;
        vertical-align: top;
        line-height: 1.5;
    }

    tr {
        page-break-inside: avoid;
        break-inside: avoid;
    }

    tr:nth-child(even) td {
        background-color: #f8fafc;
    }

    /* Images and Captions */
    .fig-container {
        margin: 10px 0;
        text-align: center;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .fig-img {
        max-width: 92%;
        max-height: 190px;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        box-shadow: 0 2px 4px rgba(0,0,0,0.06);
    }

    .fig-caption {
        font-size: 8.5pt;
        color: #64748b;
        margin-top: 6px;
        font-weight: 500;
    }

    /* Cover Page */
    .cover-page {
        page-break-after: always;
        height: 100vh;
        padding: 40mm 20mm 30mm 20mm;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        background: linear-gradient(175deg, #f8fafc 0%, #f1f5f9 60%, #e2e8f0 100%);
        border-bottom: 8px solid #0284c7;
        direction: rtl;
        text-align: right;
    }

    .cover-badge {
        display: inline-block;
        padding: 5px 14px;
        background: rgba(2, 132, 199, 0.12);
        border: 1px solid rgba(2, 132, 199, 0.3);
        border-radius: 9999px;
        color: #0369a1;
        font-size: 9.5pt;
        font-weight: 700;
        letter-spacing: 0.5px;
    }

    .cover-title {
        font-size: 28pt;
        font-weight: 800;
        color: #0f172a;
        line-height: 1.25;
        margin: 14px 0 10px 0;
    }

    .cover-subtitle {
        font-size: 15pt;
        font-weight: 600;
        color: #0284c7;
        margin-bottom: 16px;
        line-height: 1.5;
    }

    .cover-desc {
        font-size: 11pt;
        line-height: 1.85;
        color: #334155;
        max-width: 90%;
    }

    .cover-meta-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        margin-top: 24px;
        padding: 16px;
        background: rgba(255, 255, 255, 0.85);
        border: 1px solid #cbd5e1;
        border-radius: 8px;
    }

    .cover-meta-item {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .cover-meta-label {
        font-size: 8.5pt;
        color: #64748b;
        font-weight: 600;
    }

    .cover-meta-value {
        font-size: 10pt;
        color: #0f172a;
        font-weight: 700;
    }

    /* Table of Contents */
    .toc-container {
        page-break-after: always;
        padding-top: 10px;
    }

    .toc-title {
        font-size: 18pt;
        color: #0f172a;
        font-weight: 800;
        border-bottom: 2px solid #0284c7;
        padding-bottom: 8px;
        margin-bottom: 16px;
    }

    .toc-item {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        padding: 5px 0;
        border-bottom: 1px dotted #cbd5e1;
        font-size: 9.5pt;
    }

    .toc-item-title {
        font-weight: 600;
        color: #1e293b;
    }

    .toc-item-page {
        font-weight: 700;
        color: #0284c7;
        direction: ltr;
    }

    .page-break {
        page-break-after: always;
        break-after: page;
    }
    """

def strip_chapter_markers(html_content: str) -> str:
    """Remove every [CHP_ch_X] generation marker from HTML content for final PDF rendering."""
    import re
    cleaned = re.sub(r'<span[^>]*>\[CHP_[^\]]+\]</span>', '', html_content)
    cleaned = re.sub(r'\[CHP_[^\]]+\]', '', cleaned)
    return cleaned

def render_arabic_pdf(html_content: str, output_pdf_path: Path, doc_subtitle_ar: str, role_badge_ar: str, keep_markers: bool = False):
    """Render HTML string to high-resolution vector PDF using Playwright Chromium with Arabic header/footer."""
    if not keep_markers:
        html_content = strip_chapter_markers(html_content)
    output_pdf_path.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()
        page.set_content(html_content, wait_until="networkidle")
        page.pdf(
            path=str(output_pdf_path),
            format="A4",
            print_background=True,
            display_header_footer=True,
            header_template=f"""
                <div style="font-family: -apple-system, 'Geeza Pro', 'Segoe UI', Tahoma, sans-serif; font-size: 7.5pt; color: #64748b; width: 100%; padding: 0 16mm; display: flex; justify-content: space-between; border-bottom: 1px solid #e2e8f0; margin-bottom: 4px; direction: rtl;">
                    <span><strong>CardioVisionAI</strong> — {doc_subtitle_ar}</span>
                    <span style="color: #0284c7; font-weight: 700;">{role_badge_ar}</span>
                </div>
            """,
            footer_template="""
                <div style="font-family: -apple-system, 'Geeza Pro', 'Segoe UI', Tahoma, sans-serif; font-size: 7.5pt; color: #64748b; width: 100%; padding: 0 16mm; display: flex; justify-content: space-between; border-top: 1px solid #e2e8f0; margin-top: 4px; direction: rtl;">
                    <span>حقيبة التعليم ونقل المعرفة لفريق المسابقة • إصدار أكتوبر 2026</span>
                    <span style="direction: ltr;">الصفحة <span class="pageNumber"></span> من <span class="totalPages"></span></span>
                </div>
            """,
            margin={"top": "18mm", "bottom": "18mm", "left": "16mm", "right": "16mm"}
        )
        browser.close()
    
    file_size = output_pdf_path.stat().st_size
    print(f"[RENDERED] {output_pdf_path.name} ({file_size / (1024*1024):.2f} MB)")
    return file_size

def count_pdf_pages(pdf_path: Path) -> int:
    """Extract exact page count from PDF using pypdf."""
    from pypdf import PdfReader
    reader = PdfReader(str(pdf_path))
    return len(reader.pages)

def find_arabic_chapter_pages(pdf_path: Path, chapter_keys: list[str], start_page: int = 3) -> dict[str, int]:
    """
    Search rendered PDF pages using pypdf to find exact page number for each chapter marker [CHP_{key}].
    Returns: dict of {key: page_number}
    """
    from pypdf import PdfReader
    reader = PdfReader(str(pdf_path))
    results = {}
    found_keys = set()
    total_pages = len(reader.pages)
    
    for page_idx in range(start_page, total_pages + 1):
        page = reader.pages[page_idx - 1]
        text = page.extract_text() or ""
        for key in chapter_keys:
            marker = f"[CHP_{key}]"
            if key not in found_keys and marker in text:
                results[key] = page_idx
                found_keys.add(key)
    
    # Fallback to previous/default if missed
    curr_p = start_page
    for key in chapter_keys:
        if key not in results:
            results[key] = curr_p
        curr_p = results[key]
        
    return results

find_chapter_pages = find_arabic_chapter_pages

def ch_m(k: str) -> str:
    """Return transparent invisible marker for TOC page detection."""
    return f'<span style="color: transparent; font-size: 1pt; user-select: none;">[CHP_{k}]</span>'

def get_english_shared_css() -> str:
    """Return publication-grade English typography CSS for educational handbooks."""
    return """
    @page {
        size: A4;
        margin: 18mm 16mm 18mm 16mm;
    }

    *, *:before, *:after {
        box-sizing: border-box;
    }

    body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        font-size: 9.5pt;
        line-height: 1.65;
        color: #0f172a;
        background-color: #ffffff;
        margin: 0;
        padding: 0;
        direction: ltr;
        text-align: justify;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
    }

    .en {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-weight: 600;
        color: #0369a1;
    }

    .math {
        font-family: "Cambria Math", "Times New Roman", serif;
        font-weight: 600;
        color: #0f172a;
    }

    /* Headings */
    h1, h2, h3, h4 {
        color: #0f172a;
        font-weight: 700;
        line-height: 1.35;
        margin-top: 18px;
        margin-bottom: 8px;
        page-break-after: avoid;
        break-after: avoid;
    }

    h1 {
        font-size: 19pt;
        color: #0369a1;
        border-bottom: 2.5px solid #0284c7;
        padding-bottom: 6px;
        margin-top: 22px;
        margin-bottom: 12px;
    }

    h2 {
        font-size: 14pt;
        color: #0f172a;
        border-left: 4px solid #0284c7;
        padding-left: 8px;
        margin-top: 18px;
        margin-bottom: 8px;
    }

    h3 {
        font-size: 12pt;
        color: #1e293b;
        margin-top: 12px;
        margin-bottom: 6px;
    }

    h4 {
        font-size: 10.5pt;
        color: #334155;
    }

    p {
        margin: 0 0 10px 0;
        line-height: 1.65;
    }

    ul, ol {
        margin: 0 0 12px 0;
        padding-left: 22px;
        padding-right: 0;
    }

    li {
        margin-bottom: 5px;
        line-height: 1.6;
    }

    /* Educational Box Components */
    .concept-box {
        background: #f0f9ff;
        border-left: 4px solid #0284c7;
        border-radius: 6px;
        padding: 12px 14px;
        margin: 12px 0 14px 0;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .concept-box-title {
        font-weight: 700;
        color: #0369a1;
        font-size: 10.5pt;
        margin-bottom: 6px;
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .system-role-box {
        background: #f8fafc;
        border-left: 4px solid #475569;
        border-radius: 6px;
        padding: 12px 14px;
        margin: 12px 0 14px 0;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .system-role-title {
        font-weight: 700;
        color: #334155;
        font-size: 10.5pt;
        margin-bottom: 6px;
    }

    .speech-box {
        background: #ecfdf5;
        border-left: 4px solid #059669;
        border-radius: 6px;
        padding: 12px 14px;
        margin: 12px 0 14px 0;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .speech-title {
        font-weight: 700;
        color: #047857;
        font-size: 10.5pt;
        margin-bottom: 6px;
    }

    .qa-box {
        background: #ffffff;
        border: 1.5px solid #e2e8f0;
        border-radius: 8px;
        padding: 9px 14px;
        margin: 10px 0;
        page-break-inside: avoid;
        break-inside: avoid;
        box-shadow: 0 1px 3px rgba(0,0,0,0.03);
    }

    .qa-q {
        font-weight: 700;
        color: #b91c1c;
        font-size: 10pt;
        margin-bottom: 6px;
        border-bottom: 1px dashed #cbd5e1;
        padding-bottom: 4px;
    }

    .qa-a {
        color: #1e293b;
        line-height: 1.65;
    }

    .takeaway-box {
        background: #faf5ff;
        border-left: 4px solid #9333ea;
        border-radius: 6px;
        padding: 12px 14px;
        margin: 12px 0 16px 0;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .takeaway-title {
        font-weight: 700;
        color: #7e22ce;
        font-size: 11pt;
        margin-bottom: 8px;
    }

    /* Tables */
    table {
        width: 100%;
        border-collapse: collapse;
        font-size: 8.5pt;
        margin: 10px 0 14px 0;
        page-break-inside: auto;
        break-inside: auto;
        background: #ffffff;
        direction: ltr;
    }

    th {
        background-color: #0f172a;
        color: #ffffff;
        font-weight: 700;
        text-align: left;
        padding: 6px 8px;
        border: 1px solid #0f172a;
        font-size: 8.5pt;
    }

    td {
        padding: 5px 8px;
        border: 1px solid #cbd5e1;
        color: #1e293b;
        vertical-align: top;
        line-height: 1.5;
    }

    tr {
        page-break-inside: avoid;
        break-inside: avoid;
    }

    tr:nth-child(even) td {
        background-color: #f8fafc;
    }

    /* Images and Captions */
    .fig-container {
        margin: 10px 0;
        text-align: center;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .fig-img {
        max-width: 92%;
        max-height: 190px;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        box-shadow: 0 2px 4px rgba(0,0,0,0.06);
    }

    .fig-caption {
        font-size: 8pt;
        color: #64748b;
        margin-top: 6px;
        font-weight: 500;
    }

    /* Cover Page */
    .cover-page {
        page-break-after: always;
        height: 100vh;
        padding: 40mm 20mm 30mm 20mm;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        background: linear-gradient(175deg, #f8fafc 0%, #f1f5f9 60%, #e2e8f0 100%);
        border-bottom: 8px solid #0284c7;
        direction: ltr;
        text-align: left;
    }

    .cover-badge {
        display: inline-block;
        padding: 5px 14px;
        background: rgba(2, 132, 199, 0.12);
        border: 1px solid rgba(2, 132, 199, 0.3);
        border-radius: 9999px;
        color: #0369a1;
        font-size: 9pt;
        font-weight: 700;
        letter-spacing: 0.5px;
        text-transform: uppercase;
    }

    .cover-title {
        font-size: 30pt;
        font-weight: 800;
        color: #0f172a;
        line-height: 1.2;
        margin: 14px 0 10px 0;
    }

    .cover-subtitle {
        font-size: 14pt;
        font-weight: 600;
        color: #0284c7;
        margin-bottom: 16px;
        line-height: 1.45;
    }

    .cover-desc {
        font-size: 10.5pt;
        line-height: 1.7;
        color: #334155;
        max-width: 90%;
    }

    .cover-meta-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        margin-top: 24px;
        padding: 16px;
        background: rgba(255, 255, 255, 0.85);
        border: 1px solid #cbd5e1;
        border-radius: 8px;
    }

    .cover-meta-item {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .cover-meta-label {
        font-size: 8pt;
        color: #64748b;
        font-weight: 600;
        text-transform: uppercase;
    }

    .cover-meta-value {
        font-size: 9.5pt;
        color: #0f172a;
        font-weight: 700;
    }

    /* Table of Contents */
    .toc-container {
        page-break-after: always;
        padding-top: 10px;
    }

    .toc-title {
        font-size: 18pt;
        color: #0f172a;
        font-weight: 800;
        border-bottom: 2px solid #0284c7;
        padding-bottom: 8px;
        margin-bottom: 16px;
    }

    .toc-item {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        padding: 5px 0;
        border-bottom: 1px dotted #cbd5e1;
        font-size: 9.5pt;
    }

    .toc-item-title {
        font-weight: 600;
        color: #1e293b;
    }

    .toc-item-page {
        font-weight: 700;
        color: #0284c7;
    }

    .page-break {
        page-break-after: always;
        break-after: page;
    }
    """

def render_english_pdf(html_content: str, output_pdf_path: Path, doc_subtitle_en: str, role_badge_en: str, keep_markers: bool = False):
    """Render HTML string to high-resolution vector PDF using Playwright Chromium with English header/footer."""
    if not keep_markers:
        html_content = strip_chapter_markers(html_content)
    output_pdf_path.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()
        page.set_content(html_content, wait_until="networkidle")
        page.pdf(
            path=str(output_pdf_path),
            format="A4",
            print_background=True,
            display_header_footer=True,
            header_template=f"""
                <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 7.5pt; color: #64748b; width: 100%; padding: 0 16mm; display: flex; justify-content: space-between; border-bottom: 1px solid #e2e8f0; margin-bottom: 4px;">
                    <span><strong>CardioVisionAI</strong> — {doc_subtitle_en}</span>
                    <span style="color: #0284c7; font-weight: 700;">{role_badge_en}</span>
                </div>
            """,
            footer_template="""
                <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 7.5pt; color: #64748b; width: 100%; padding: 0 16mm; display: flex; justify-content: space-between; border-top: 1px solid #e2e8f0; margin-top: 4px;">
                    <span>CardioVisionAI Team Education & Knowledge Transfer Handbook • October 2026</span>
                    <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
                </div>
            """,
            margin={"top": "18mm", "bottom": "18mm", "left": "16mm", "right": "16mm"}
        )
        browser.close()
    
    file_size = output_pdf_path.stat().st_size
    print(f"[RENDERED] {output_pdf_path.name} ({file_size / (1024*1024):.2f} MB)")
    return file_size

