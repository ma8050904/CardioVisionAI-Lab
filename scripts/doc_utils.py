#!/usr/bin/env python3
"""
CardioVisionAI - Documentation Utility Library
Provides shared styles, HTML builders, base64 image loaders, and Playwright Chromium PDF rendering.
"""

import base64
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

WORKSPACE_DIR = Path("/Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy")
ARTIFACTS_DIR = WORKSPACE_DIR / "artifacts"
DOCS_DIR = WORKSPACE_DIR / "docs" / "final_documentation"

def load_image_b64(rel_path: str) -> str:
    """Load an image file and return a base64 data URI."""
    candidates = [
        WORKSPACE_DIR / rel_path,
        ARTIFACTS_DIR / rel_path,
        DOCS_DIR / "screenshots" / rel_path,
        DOCS_DIR / rel_path,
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

def get_shared_css() -> str:
    """Return publication-grade CSS for A4 print documents."""
    return """
    @page {
        size: A4;
        margin: 20mm 18mm 22mm 18mm;
        @top-left {
            content: "CardioVisionAI — AI-Powered Cardiovascular Intelligence";
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 7.5pt;
            color: #64748b;
            font-weight: 500;
        }
        @top-right {
            content: "Integrated Retinal Imaging & AI Platform";
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 7.5pt;
            color: #64748b;
            font-weight: 500;
        }
        @bottom-left {
            content: "CardioVisionAI Official Product Documentation";
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 7pt;
            color: #94a3b8;
        }
        @bottom-right {
            content: "Page " counter(page);
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 7.5pt;
            color: #64748b;
            font-weight: 600;
        }
    }

    @page:first {
        margin: 0;
        @top-left { content: none; }
        @top-right { content: none; }
        @bottom-left { content: none; }
        @bottom-right { content: none; }
    }

    *, *:before, *:after {
        box-sizing: border-box;
    }

    body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        font-size: 9.5pt;
        line-height: 1.55;
        color: #1e293b;
        background-color: #ffffff;
        margin: 0;
        padding: 0;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
    }

    .cover-page {
        page-break-after: always;
        height: 100vh;
        padding: 45mm 25mm 30mm 25mm;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        background: linear-gradient(170deg, #f8fafc 0%, #f1f5f9 60%, #e2e8f0 100%);
        border-bottom: 6px solid #0284c7;
    }

    .cover-top {
        display: flex;
        flex-direction: column;
        gap: 12px;
    }

    .cover-badge {
        display: inline-block;
        align-self: flex-start;
        padding: 4px 12px;
        background: rgba(2, 132, 199, 0.12);
        border: 1px solid rgba(2, 132, 199, 0.3);
        border-radius: 9999px;
        color: #0369a1;
        font-size: 8.5pt;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.8px;
    }

    .cover-title {
        font-size: 32pt;
        font-weight: 800;
        color: #0f172a;
        line-height: 1.15;
        letter-spacing: -0.5px;
        margin: 10px 0 6px 0;
    }

    .cover-subtitle {
        font-size: 14pt;
        font-weight: 500;
        color: #0284c7;
        line-height: 1.4;
        margin: 0 0 16px 0;
    }

    .cover-description {
        font-size: 10.5pt;
        color: #475569;
        line-height: 1.6;
        max-width: 600px;
        margin: 0 0 25px 0;
    }

    .cover-meta-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 14px;
        padding: 18px;
        background: rgba(255, 255, 255, 0.85);
        border: 1px solid #cbd5e1;
        border-radius: 12px;
        box-shadow: 0 4px 15px rgba(0, 0, 0, 0.04);
        margin-top: 15px;
    }

    .cover-meta-item {
        display: flex;
        flex-direction: column;
    }

    .cover-meta-label {
        font-size: 7.5pt;
        text-transform: uppercase;
        letter-spacing: 0.6px;
        color: #64748b;
        font-weight: 700;
        margin-bottom: 2px;
    }

    .cover-meta-value {
        font-size: 9pt;
        color: #0f172a;
        font-weight: 600;
    }

    .cover-footer {
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
        border-top: 1px solid #cbd5e1;
        padding-top: 14px;
        font-size: 8pt;
        color: #64748b;
    }

    .chapter-break {
        page-break-before: always;
        break-before: page;
    }

    .no-break {
        page-break-inside: avoid;
        break-inside: avoid;
    }

    h1 {
        font-size: 20pt;
        font-weight: 800;
        color: #0f172a;
        line-height: 1.25;
        letter-spacing: -0.3px;
        margin: 0 0 14px 0;
        padding-bottom: 8px;
        border-bottom: 2px solid #e2e8f0;
    }

    h2 {
        font-size: 13.5pt;
        font-weight: 700;
        color: #0369a1;
        line-height: 1.35;
        margin: 22px 0 8px 0;
        page-break-after: avoid;
        break-after: avoid;
    }

    h3 {
        font-size: 11pt;
        font-weight: 700;
        color: #0f172a;
        line-height: 1.35;
        margin: 16px 0 6px 0;
        page-break-after: avoid;
        break-after: avoid;
    }

    h4 {
        font-size: 10pt;
        font-weight: 600;
        color: #334155;
        line-height: 1.35;
        margin: 12px 0 4px 0;
        page-break-after: avoid;
        break-after: avoid;
    }

    p {
        margin: 0 0 10px 0;
        line-height: 1.6;
        text-align: justify;
    }

    ul, ol {
        margin: 0 0 12px 0;
        padding-left: 20px;
    }

    li {
        margin-bottom: 4px;
        line-height: 1.55;
    }

    table {
        width: 100%;
        border-collapse: collapse;
        font-size: 8.5pt;
        margin: 14px 0 18px 0;
        page-break-inside: avoid;
        break-inside: avoid;
        background: #ffffff;
    }

    th {
        background-color: #0f172a;
        color: #ffffff;
        font-weight: 700;
        text-align: left;
        padding: 7px 9px;
        border: 1px solid #0f172a;
        font-size: 8pt;
        letter-spacing: 0.3px;
    }

    td {
        padding: 6px 9px;
        border: 1px solid #cbd5e1;
        color: #1e293b;
        vertical-align: top;
    }

    tr:nth-child(even) td {
        background-color: #f8fafc;
    }

    .callout {
        padding: 12px 14px;
        border-radius: 8px;
        margin: 14px 0 16px 0;
        font-size: 9pt;
        line-height: 1.55;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .callout-info {
        background: #f0f9ff;
        border-left: 4px solid #0284c7;
        color: #0369a1;
    }

    .callout-warning {
        background: #fffbeb;
        border-left: 4px solid #f59e0b;
        color: #92400e;
    }

    .callout-success {
        background: #f0fdf4;
        border-left: 4px solid #10b981;
        color: #065f46;
    }

    .callout-danger {
        background: #fef2f2;
        border-left: 4px solid #ef4444;
        color: #991b1b;
    }

    .callout-title {
        font-weight: 700;
        font-size: 9pt;
        margin-bottom: 4px;
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .figure-container {
        margin: 16px 0 20px 0;
        text-align: center;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .figure-img {
        max-width: 95%;
        max-height: 180mm;
        border-radius: 8px;
        border: 1px solid #cbd5e1;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
        display: block;
        margin: 0 auto;
    }

    .figure-caption {
        font-size: 8pt;
        color: #64748b;
        font-style: italic;
        margin-top: 6px;
        line-height: 1.4;
    }

    .code-block {
        background: #0f172a;
        color: #f8fafc;
        font-family: "SF Mono", Menlo, Consolas, Monaco, monospace;
        font-size: 8pt;
        padding: 10px 12px;
        border-radius: 6px;
        overflow-x: auto;
        margin: 12px 0 14px 0;
        line-height: 1.45;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .arabic-section {
        direction: rtl;
        text-align: right;
        font-family: "Geeza Pro", "Arial", "Noto Sans Arabic", sans-serif;
        line-height: 1.8;
        font-size: 9.5pt;
        color: #0f172a;
    }

    .arabic-section h1, .arabic-section h2, .arabic-section h3, .arabic-section h4 {
        text-align: right;
        font-family: "Geeza Pro", "Arial", "Noto Sans Arabic", sans-serif;
    }

    .arabic-section p {
        text-align: right;
        line-height: 1.8;
    }

    .arabic-section li {
        text-align: right;
        line-height: 1.8;
    }

    .qa-box {
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        padding: 12px 14px;
        margin-bottom: 12px;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .qa-question {
        font-weight: 700;
        color: #0369a1;
        font-size: 9.5pt;
        margin-bottom: 4px;
    }

    .qa-answer {
        font-size: 9pt;
        color: #334155;
        line-height: 1.55;
    }

    .toc {
        background: #f8fafc;
        border: 1px solid #cbd5e1;
        border-radius: 10px;
        padding: 18px 22px;
        margin: 20px 0 25px 0;
        page-break-inside: avoid;
        break-inside: avoid;
    }

    .toc-title {
        font-size: 14pt;
        font-weight: 800;
        color: #0f172a;
        margin-bottom: 12px;
        border-bottom: 2px solid #0284c7;
        padding-bottom: 4px;
    }

    .toc-item {
        display: flex;
        justify-content: space-between;
        padding: 4px 0;
        border-bottom: 1px dotted #cbd5e1;
        font-size: 9pt;
    }

    .toc-item.sub {
        padding-left: 18px;
        font-size: 8.5pt;
        color: #475569;
    }

    .metric-badge {
        display: inline-block;
        padding: 2px 7px;
        background: #e0f2fe;
        color: #0369a1;
        border: 1px solid #bae6fd;
        border-radius: 4px;
        font-family: "SF Mono", Menlo, monospace;
        font-weight: 600;
        font-size: 8pt;
    }
    """

def render_html_to_pdf(html_content: str, output_pdf_path: Path, doc_subtitle: str = "Integrated Retinal Imaging & AI Platform"):
    """Render an HTML string to high-resolution vector PDF using Playwright Chromium."""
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
                <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 7pt; color: #64748b; width: 100%; padding: 0 16mm; display: flex; justify-content: space-between; border-bottom: 1px solid #e2e8f0; margin-bottom: 4px;">
                    <span>CardioVisionAI — AI-Powered Cardiovascular Intelligence</span>
                    <span>{doc_subtitle}</span>
                </div>
            """,
            footer_template="""
                <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 7.5pt; color: #64748b; width: 100%; padding: 0 16mm; display: flex; justify-content: space-between; border-top: 1px solid #e2e8f0; margin-top: 4px;">
                    <span>CardioVisionAI Official Product Documentation</span>
                    <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
                </div>
            """,
            margin={"top": "18mm", "bottom": "18mm", "left": "16mm", "right": "16mm"}
        )
        browser.close()
    
    file_size = output_pdf_path.stat().st_size
    print(f"[RENDERED] {output_pdf_path.name} ({file_size / 1024:.1f} KB)")
    return file_size

def count_pdf_pages(pdf_path: Path) -> int:
    """Extract exact page count from PDF using pypdf."""
    try:
        from pypdf import PdfReader
        reader = PdfReader(str(pdf_path))
        return len(reader.pages)
    except Exception as e:
        print(f"Error counting pages via pypdf for {pdf_path}: {e}")
        import subprocess
        try:
            res = subprocess.run(["mdls", "-name", "kMDItemNumberOfPages", str(pdf_path)], capture_output=True, text=True)
            if res.returncode == 0 and "kMDItemNumberOfPages" in res.stdout:
                val = res.stdout.split("=")[-1].strip()
                if val.isdigit():
                    return int(val)
        except Exception:
            pass
        return 1

def find_chapter_pages(pdf_path: Path, chapter_targets: list[tuple[str, str]], start_page: int = 4) -> dict[str, int]:
    """
    Search rendered PDF pages using pypdf to determine the exact page number of each chapter.
    Skips the initial cover and Table of Contents pages (default start_page=4).
    chapter_targets: list of (key, search_text)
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
        text_lower = text.lower()
        for key, search_str in chapter_targets:
            if key not in found_keys:
                if search_str.lower() in text_lower:
                    results[key] = page_idx
                    found_keys.add(key)
    
    # Fallback to logical order if any heading was missed
    last_p = start_page
    for key, _ in chapter_targets:
        if key not in results:
            results[key] = last_p
        else:
            last_p = results[key]
    return results


def get_svg_retinascope_optical_train() -> str:
    """Return crisp, publication-grade SVG vector diagram of the RetinaScope optical train."""
    return '''<div class="vector-diagram-container" style="text-align: center; margin: 18px 0;">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 340" style="width: 100%; max-width: 860px; height: auto; background: #0b1329; border-radius: 12px; border: 1px solid #1e293b; box-shadow: 0 4px 20px rgba(0,0,0,0.25);">
  <defs>
    <linearGradient id="optRay" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.2"/>
      <stop offset="50%" stop-color="#38bdf8" stop-opacity="0.8"/>
      <stop offset="100%" stop-color="#0284c7" stop-opacity="0.3"/>
    </linearGradient>
    <linearGradient id="lensGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.8"/>
      <stop offset="50%" stop-color="#7dd3fc" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="#0284c7" stop-opacity="0.8"/>
    </linearGradient>
    <linearGradient id="bodyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
    <marker id="arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8"/>
    </marker>
  </defs>

  <!-- Title Banner -->
  <rect x="0" y="0" width="880" height="38" fill="#0f172a" opacity="0.85"/>
  <text x="24" y="24" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="700" fill="#f8fafc">
    CardioVisionAI RetinaScope: Optical Train & Indirect Ophthalmoscopy Geometry
  </text>
  <text x="856" y="24" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="600" fill="#38bdf8" text-anchor="end">
    Monocular Indirect Ophthalmoscopy (f = 50mm, 3.13x Mag)
  </text>

  <!-- Optical Axis -->
  <line x1="40" y1="180" x2="840" y2="180" stroke="#334155" stroke-dasharray="6,4" stroke-width="1.5"/>

  <!-- Optical Cones / Light Rays -->
  <polygon points="120,180 340,110 520,180 340,250" fill="url(#optRay)"/>
  <polygon points="520,180 760,140 760,220" fill="url(#optRay)"/>

  <!-- 1. Patient Eye -->
  <g transform="translate(60, 110)">
    <!-- Eye Globe -->
    <path d="M 0 70 A 70 70 0 1 1 120 70 A 70 70 0 0 1 0 70" fill="#1e293b" stroke="#475569" stroke-width="2"/>
    <!-- Cornea (+43D) -->
    <path d="M 120 35 Q 148 70 120 105" fill="none" stroke="#38bdf8" stroke-width="3"/>
    <!-- Lens (+20D) -->
    <ellipse cx="112" cy="70" rx="6" ry="24" fill="#64748b" opacity="0.8"/>
    <!-- Retina -->
    <path d="M 15 35 Q 2 70 15 105" fill="none" stroke="#f43f5e" stroke-width="3"/>
    <text x="60" y="165" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="11" font-weight="700" fill="#f1f5f9" text-anchor="middle">Patient Eye</text>
    <text x="60" y="180" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9.5" fill="#94a3b8" text-anchor="middle">Compound +60D Power</text>
  </g>

  <!-- Working Distance Arrow -->
  <g transform="translate(200, 70)">
    <line x1="0" y1="0" x2="130" y2="0" stroke="#38bdf8" stroke-width="1.5" marker-end="url(#arrow)" marker-start="url(#arrow)"/>
    <text x="65" y="-8" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10" font-weight="600" fill="#38bdf8" text-anchor="middle">Working Dist: 45–50mm</text>
  </g>

  <!-- 2. oDocs visoScope 2.0 Optical Barrel -->
  <rect x="320" y="75" width="280" height="210" rx="8" fill="url(#bodyGrad)" stroke="#38bdf8" stroke-width="1.5" opacity="0.95"/>
  <text x="460" y="98" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="11" font-weight="700" fill="#38bdf8" text-anchor="middle">oDocs visoScope 2.0 Optical Chassis (SLS Nylon)</text>

  <!-- Baffles inside barrel -->
  <line x1="390" y1="105" x2="390" y2="135" stroke="#475569" stroke-width="3"/>
  <line x1="390" y1="225" x2="390" y2="255" stroke="#475569" stroke-width="3"/>
  <line x1="450" y1="105" x2="450" y2="135" stroke="#475569" stroke-width="3"/>
  <line x1="450" y1="225" x2="450" y2="255" stroke="#475569" stroke-width="3"/>
  <text x="420" y="125" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" fill="#64748b" text-anchor="middle">Matte Baffles</text>

  <!-- 20D Condensing Lens -->
  <g transform="translate(330, 95)">
    <ellipse cx="12" cy="85" rx="10" ry="70" fill="url(#lensGrad)" stroke="#7dd3fc" stroke-width="1.5"/>
    <text x="12" y="175" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10" font-weight="700" fill="#f8fafc" text-anchor="middle">20D Condensing Optic</text>
    <text x="12" y="190" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" fill="#94a3b8" text-anchor="middle">P=+20D, PMMA AR coated</text>
  </g>

  <!-- Glare Suppression Cross Polarizers -->
  <g transform="translate(490, 110)">
    <rect x="0" y="0" width="12" height="40" fill="#f59e0b" rx="2"/>
    <text x="6" y="-8" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" font-weight="600" fill="#f59e0b" text-anchor="middle">Polarizer 1</text>
    <circle cx="6" cy="55" r="5" fill="#facc15"/>
    <text x="6" y="75" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" fill="#facc15" text-anchor="middle">Coaxial LED</text>
  </g>

  <!-- Inverted Aerial Image Plane -->
  <g transform="translate(520, 125)">
    <line x1="0" y1="0" x2="0" y2="110" stroke="#f43f5e" stroke-width="2" stroke-dasharray="4,2"/>
    <polygon points="-5,10 0,0 5,10" fill="#f43f5e"/>
    <text x="0" y="125" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9.5" font-weight="700" fill="#f43f5e" text-anchor="middle">Inverted Aerial Image</text>
    <text x="0" y="138" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" fill="#fca5a5" text-anchor="middle">Focal Plane (f=50mm)</text>
  </g>

  <!-- Analyzing Polarizer 2 -->
  <g transform="translate(580, 140)">
    <rect x="0" y="0" width="8" height="80" fill="#0284c7" rx="2"/>
    <text x="4" y="-8" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" font-weight="600" fill="#38bdf8" text-anchor="middle">Polarizer 2</text>
  </g>

  <!-- 3. Smartphone Universal Clamp & Camera Sensor -->
  <g transform="translate(680, 95)">
    <!-- Smartphone Chassis -->
    <rect x="50" y="0" width="55" height="170" rx="10" fill="#1e293b" stroke="#64748b" stroke-width="2"/>
    <!-- Screen side / Camera aperture -->
    <rect x="70" y="70" width="15" height="30" rx="4" fill="#0f172a" stroke="#38bdf8" stroke-width="1.5"/>
    <!-- Sensor -->
    <rect x="73" y="75" width="9" height="20" fill="#38bdf8"/>
    <!-- Clamp Arms -->
    <path d="M 30 20 L 50 20 M 30 150 L 50 150" stroke="#94a3b8" stroke-width="4"/>
    <circle cx="25" cy="20" r="6" fill="#cbd5e1"/>
    <circle cx="25" cy="150" r="6" fill="#cbd5e1"/>
    <text x="77" y="195" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="11" font-weight="700" fill="#f8fafc" text-anchor="middle">Smartphone</text>
    <text x="77" y="210" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8" text-anchor="middle">Locked AE/AF Sensor</text>
  </g>

  <!-- Footer Legend -->
  <rect x="0" y="302" width="880" height="38" fill="#0f172a" opacity="0.9"/>
  <text x="24" y="324" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">
    <tspan font-weight="700" fill="#f8fafc">Hardware Clarification:</tspan> oDocs visoScope 2.0 integrates an internal 20D optic within the barrel. Standalone oDocs 20D PMMA condensing lens is also compatible.
  </text>
</svg>
</div>'''


def get_svg_eight_stage_workflow() -> str:
    """Return publication-grade SVG vector flowchart of the 8-stage acquisition pipeline."""
    return '''<div class="vector-diagram-container" style="text-align: center; margin: 18px 0;">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 380" style="width: 100%; max-width: 860px; height: auto; background: #0b1329; border-radius: 12px; border: 1px solid #1e293b; box-shadow: 0 4px 20px rgba(0,0,0,0.25);">
  <defs>
    <linearGradient id="cardGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
    <linearGradient id="glowGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#0284c7"/>
      <stop offset="100%" stop-color="#38bdf8"/>
    </linearGradient>
    <marker id="flowArrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8"/>
    </marker>
  </defs>

  <!-- Header -->
  <rect x="0" y="0" width="880" height="36" fill="#0f172a" opacity="0.9"/>
  <text x="24" y="23" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="12" font-weight="700" fill="#f8fafc">
    CardioVisionAI — The Eight-Stage Hardware-to-Intelligence Workflow
  </text>
  <text x="856" y="23" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10.5" font-weight="600" fill="#38bdf8" text-anchor="end">
    End-to-End Latency: ~1.2s on Apple Silicon MPS
  </text>

  <!-- ROW 1: Stages 1 to 4 -->
  <!-- Stage 1 -->
  <g transform="translate(24, 55)">
    <rect width="185" height="130" rx="8" fill="url(#cardGrad)" stroke="#0284c7" stroke-width="1.5"/>
    <rect width="185" height="26" rx="8" fill="#0284c7" opacity="0.2"/>
    <text x="12" y="18" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10.5" font-weight="700" fill="#38bdf8">01. OPTICAL HARDWARE</text>
    <text x="12" y="46" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10" font-weight="600" fill="#f8fafc">oDocs visoScope 2.0</text>
    <text x="12" y="62" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• 20D PMMA condensing optic</text>
    <text x="12" y="76" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• 45° field of view (FOV)</text>
    <text x="12" y="90" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Cross-polarized glare reject</text>
    <text x="12" y="112" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" font-weight="600" fill="#38bdf8">Inverted Aerial Fundus Image</text>
  </g>

  <!-- Arrow 1 -> 2 -->
  <line x1="214" y1="120" x2="238" y2="120" stroke="#38bdf8" stroke-width="2" marker-end="url(#flowArrow)"/>

  <!-- Stage 2 -->
  <g transform="translate(244, 55)">
    <rect width="185" height="130" rx="8" fill="url(#cardGrad)" stroke="#0284c7" stroke-width="1.5"/>
    <rect width="185" height="26" rx="8" fill="#0284c7" opacity="0.2"/>
    <text x="12" y="18" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10.5" font-weight="700" fill="#38bdf8">02. SMARTPHONE CAPTURE</text>
    <text x="12" y="46" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10" font-weight="600" fill="#f8fafc">Non-Mydriatic Exposure</text>
    <text x="12" y="62" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Locked AE/AF on aerial plane</text>
    <text x="12" y="76" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• ISO 50–100, 1/40s shutter</text>
    <text x="12" y="90" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Native sensor uncompressed</text>
    <text x="12" y="112" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" font-weight="600" fill="#38bdf8">Zero Motion Blur Capture</text>
  </g>

  <!-- Arrow 2 -> 3 -->
  <line x1="434" y1="120" x2="458" y2="120" stroke="#38bdf8" stroke-width="2" marker-end="url(#flowArrow)"/>

  <!-- Stage 3 -->
  <g transform="translate(464, 55)">
    <rect width="185" height="130" rx="8" fill="url(#cardGrad)" stroke="#0284c7" stroke-width="1.5"/>
    <rect width="185" height="26" rx="8" fill="#0284c7" opacity="0.2"/>
    <text x="12" y="18" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10.5" font-weight="700" fill="#38bdf8">03. INGESTION &amp; RECEIPT</text>
    <text x="12" y="46" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10" font-weight="600" fill="#f8fafc">Local Network Transfer</text>
    <text x="12" y="62" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• mDNS Bonjour auto-discovery</text>
    <text x="12" y="76" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Timing-safe token authentication</text>
    <text x="12" y="90" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Cryptographic SHA-256 receipt</text>
    <text x="12" y="112" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" font-weight="600" fill="#38bdf8">Atomic Commit (.part to .jpg)</text>
  </g>

  <!-- Arrow 3 -> 4 -->
  <line x1="654" y1="120" x2="678" y2="120" stroke="#38bdf8" stroke-width="2" marker-end="url(#flowArrow)"/>

  <!-- Stage 4 -->
  <g transform="translate(684, 55)">
    <rect width="172" height="130" rx="8" fill="url(#cardGrad)" stroke="#0284c7" stroke-width="1.5"/>
    <rect width="172" height="26" rx="8" fill="#0284c7" opacity="0.2"/>
    <text x="12" y="18" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10.5" font-weight="700" fill="#38bdf8">04. PRE-FLIGHT GATE</text>
    <text x="12" y="46" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10" font-weight="600" fill="#f8fafc">fundus_prepare.py</text>
    <text x="12" y="62" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• ROI circular mask extraction</text>
    <text x="12" y="76" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Glare &amp; brightness bounds</text>
    <text x="12" y="90" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Laplacian sharpness ≥ 35.0</text>
    <text x="12" y="112" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" font-weight="600" fill="#38bdf8">Fail-Closed Quality Safety</text>
  </g>

  <!-- Turnaround Arrow from 4 to 5 -->
  <path d="M 770 190 L 770 205 L 116 205 L 116 220" fill="none" stroke="#38bdf8" stroke-width="2" marker-end="url(#flowArrow)"/>

  <!-- ROW 2: Stages 5 to 8 -->
  <!-- Stage 5 -->
  <g transform="translate(24, 225)">
    <rect width="185" height="130" rx="8" fill="url(#cardGrad)" stroke="#0284c7" stroke-width="1.5"/>
    <rect width="185" height="26" rx="8" fill="#0284c7" opacity="0.2"/>
    <text x="12" y="18" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10.5" font-weight="700" fill="#38bdf8">05. MULTI-MODEL AI</text>
    <text x="12" y="46" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10" font-weight="600" fill="#f8fafc">PyTorch 2.4 on MPS</text>
    <text x="12" y="62" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• ConvNeXt-Tiny (EyeQ &amp; DR)</text>
    <text x="12" y="76" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• RETFound ViT-Large (304M)</text>
    <text x="12" y="90" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• YOLOv11x &amp; SegFormer-B0</text>
    <text x="12" y="112" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" font-weight="600" fill="#38bdf8">Synchronous Inference Core</text>
  </g>

  <!-- Arrow 5 -> 6 -->
  <line x1="214" y1="290" x2="238" y2="290" stroke="#38bdf8" stroke-width="2" marker-end="url(#flowArrow)"/>

  <!-- Stage 6 -->
  <g transform="translate(244, 225)">
    <rect width="185" height="130" rx="8" fill="url(#cardGrad)" stroke="#0284c7" stroke-width="1.5"/>
    <rect width="185" height="26" rx="8" fill="#0284c7" opacity="0.2"/>
    <text x="12" y="18" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10.5" font-weight="700" fill="#38bdf8">06. CARDIAC RISK</text>
    <text x="12" y="46" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10" font-weight="600" fill="#f8fafc">Primary Research Output</text>
    <text x="12" y="62" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Continuous sigmoid outputs</text>
    <text x="12" y="76" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• CVD, CAD, Stroke indicators</text>
    <text x="12" y="90" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Distinct from cohort AUROC</text>
    <text x="12" y="112" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" font-weight="600" fill="#38bdf8">Point-of-Care Indicators</text>
  </g>

  <!-- Arrow 6 -> 7 -->
  <line x1="434" y1="290" x2="458" y2="290" stroke="#38bdf8" stroke-width="2" marker-end="url(#flowArrow)"/>

  <!-- Stage 7 -->
  <g transform="translate(464, 225)">
    <rect width="185" height="130" rx="8" fill="url(#cardGrad)" stroke="#0284c7" stroke-width="1.5"/>
    <rect width="185" height="26" rx="8" fill="#0284c7" opacity="0.2"/>
    <text x="12" y="18" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10.5" font-weight="700" fill="#38bdf8">07. RETINAL ASSESSMENT</text>
    <text x="12" y="46" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10" font-weight="600" fill="#f8fafc">5-Class DR &amp; Visuals</text>
    <text x="12" y="62" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• ICDR DR Staging (EyePACS)</text>
    <text x="12" y="76" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• 4-Modality Visual Suite</text>
    <text x="12" y="90" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Frangi vessel morphometry</text>
    <text x="12" y="112" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" font-weight="600" fill="#38bdf8">Objective Retinal Staging</text>
  </g>

  <!-- Arrow 7 -> 8 -->
  <line x1="654" y1="290" x2="678" y2="290" stroke="#38bdf8" stroke-width="2" marker-end="url(#flowArrow)"/>

  <!-- Stage 8 -->
  <g transform="translate(684, 225)">
    <rect width="172" height="130" rx="8" fill="url(#cardGrad)" stroke="#0284c7" stroke-width="1.5"/>
    <rect width="172" height="26" rx="8" fill="#0284c7" opacity="0.2"/>
    <text x="12" y="18" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10.5" font-weight="700" fill="#38bdf8">08. AI MEDICAL FINDINGS</text>
    <text x="12" y="46" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10" font-weight="600" fill="#f8fafc">Gemini 3.8 Flash Council</text>
    <text x="12" y="62" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• 5 Specialist AI Personas</text>
    <text x="12" y="76" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• 4 Structured Deliberation Rounds</text>
    <text x="12" y="90" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Executive CMO Consensus</text>
    <text x="12" y="112" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" font-weight="600" fill="#38bdf8">Interactive Specialist Dialogue</text>
  </g>
</svg>
</div>'''


def get_svg_technical_architecture() -> str:
    """Return publication-grade SVG vector diagram of the full system architecture."""
    return '''<div class="vector-diagram-container" style="text-align: center; margin: 18px 0;">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 430" style="width: 100%; max-width: 860px; height: auto; background: #0b1329; border-radius: 12px; border: 1px solid #1e293b; box-shadow: 0 4px 20px rgba(0,0,0,0.25);">
  <defs>
    <linearGradient id="tierGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
    <marker id="techArrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8"/>
    </marker>
  </defs>

  <!-- Header -->
  <rect x="0" y="0" width="880" height="36" fill="#0f172a" opacity="0.9"/>
  <text x="24" y="23" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="12" font-weight="700" fill="#f8fafc">
    CardioVisionAI — Technical Architecture &amp; Service Decomposition
  </text>
  <text x="856" y="23" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10.5" font-weight="600" fill="#38bdf8" text-anchor="end">
    Zero-Cloud Edge Topology / Offline Air-Gap Capable
  </text>

  <!-- TIER 1: Presentation Layer (React 19) -->
  <g transform="translate(24, 55)">
    <rect width="260" height="160" rx="8" fill="url(#tierGrad)" stroke="#0284c7" stroke-width="1.5"/>
    <rect width="260" height="28" rx="8" fill="#0284c7" opacity="0.25"/>
    <text x="14" y="19" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="11" font-weight="700" fill="#38bdf8">1. PRESENTATION (PORT 5173)</text>
    <text x="14" y="48" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10" font-weight="600" fill="#f8fafc">React 19 + TypeScript + Tailwind CSS</text>
    <text x="14" y="66" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Apple-Inspired Bento Box UI</text>
    <text x="14" y="82" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Server-Sent Events (SSE) Live Stream</text>
    <text x="14" y="98" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• 4-Modality Visual Canvas (YOLO, Grad-CAM)</text>
    <text x="14" y="114" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Strict Privacy Authorization Toggle</text>
    <text x="14" y="142" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" font-weight="600" fill="#38bdf8">Zero Latency Local State Engine</text>
  </g>

  <!-- Arrow Tier 1 -> Tier 2 -->
  <line x1="284" y1="135" x2="310" y2="135" stroke="#38bdf8" stroke-width="2" marker-end="url(#techArrow)"/>

  <!-- TIER 2: API Gateway Layer (Node.js) -->
  <g transform="translate(314, 55)">
    <rect width="250" height="160" rx="8" fill="url(#tierGrad)" stroke="#0284c7" stroke-width="1.5"/>
    <rect width="250" height="28" rx="8" fill="#0284c7" opacity="0.25"/>
    <text x="14" y="19" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="11" font-weight="700" fill="#38bdf8">2. API GATEWAY (PORT 3000)</text>
    <text x="14" y="48" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10" font-weight="600" fill="#f8fafc">Node.js Express 5 Engine</text>
    <text x="14" y="66" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• mDNS Bonjour: _retinascope._tcp</text>
    <text x="14" y="82" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• crypto.timingSafeEqual Token Pairing</text>
    <text x="14" y="98" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• SHA-256 Receipt &amp; Atomic Write</text>
    <text x="14" y="114" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Helmet &amp; Rate-Limiting Perimeter</text>
    <text x="14" y="142" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" font-weight="600" fill="#38bdf8">Hardened Ingestion &amp; Reverse Proxy</text>
  </g>

  <!-- Arrow Tier 2 -> Tier 3 -->
  <line x1="564" y1="135" x2="590" y2="135" stroke="#38bdf8" stroke-width="2" marker-end="url(#techArrow)"/>

  <!-- TIER 3: ML Inference Service (FastAPI) -->
  <g transform="translate(594, 55)">
    <rect width="262" height="160" rx="8" fill="url(#tierGrad)" stroke="#0284c7" stroke-width="1.5"/>
    <rect width="262" height="28" rx="8" fill="#0284c7" opacity="0.25"/>
    <text x="14" y="19" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="11" font-weight="700" fill="#38bdf8">3. ML SERVICE (PORT 8001)</text>
    <text x="14" y="48" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="10" font-weight="600" fill="#f8fafc">Python 3.9 + FastAPI + PyTorch 2.4</text>
    <text x="14" y="66" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Apple Silicon MPS GPU Acceleration</text>
    <text x="14" y="82" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Strict Fail-Closed Checkpoint Loading</text>
    <text x="14" y="98" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• fundus_prepare.py Quality Pre-Flight</text>
    <text x="14" y="114" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#94a3b8">• Parallel GPU Execution (Unified Memory)</text>
    <text x="14" y="142" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" font-weight="600" fill="#38bdf8">Zero External Latency Core</text>
  </g>

  <!-- Arrow Tier 3 Down to Tiers 4 & 5 -->
  <line x1="725" y1="215" x2="725" y2="235" stroke="#38bdf8" stroke-width="2" marker-end="url(#techArrow)"/>
  <line x1="440" y1="215" x2="440" y2="235" stroke="#38bdf8" stroke-width="2" marker-end="url(#techArrow)"/>

  <!-- TIER 4: Verified Checkpoint Registry -->
  <g transform="translate(24, 240)">
    <rect width="490" height="170" rx="8" fill="url(#tierGrad)" stroke="#10b981" stroke-width="1.5"/>
    <rect width="490" height="28" rx="8" fill="#10b981" opacity="0.2"/>
    <text x="14" y="19" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="11" font-weight="700" fill="#34d399">4. ACTIVE NEURAL MODEL REGISTRY (VERIFIED WEIGHTS &amp; SHA-256)</text>
    <g transform="translate(14, 40)" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#e2e8f0">
      <text y="14"><tspan font-weight="700" fill="#38bdf8">1. EyePACS DR:</tspan> ConvNeXt-Tiny (320x320) | best_primary.pt | SHA256: 549a19ee... | 334 MB</text>
      <text y="30"><tspan font-weight="700" fill="#38bdf8">2. EyeQ Quality:</tspan> ConvNeXt-Tiny (256x256) | best_safe_auprc.pt | SHA256: 6f53a87c... | 334 MB</text>
      <text y="46"><tspan font-weight="700" fill="#38bdf8">3. SegFormer-B0:</tspan> SegFormer (640x640) | best_primary.pt | SHA256: 0344829f... | 44.8 MB</text>
      <text y="62"><tspan font-weight="700" fill="#38bdf8">4. YOLOv11x:</tspan> Ultralytics YOLO11x | best.pt | SHA256: 2c7e5f62... | 114 MB</text>
      <text y="78"><tspan font-weight="700" fill="#38bdf8">5. RETFound ViT-L:</tspan> ViT-Large LoRA (Fold 0) | final_adapter.pt | SHA256: d1d3e99a... | 550 KB</text>
      <text y="94"><tspan font-weight="700" fill="#38bdf8">6. Clinical Head:</tspan> ClinicalHead MLP | clinical_head.pt | SHA256: 2876afd3... | 4 KB</text>
      <text y="114" fill="#94a3b8"><tspan font-weight="700" fill="#f43f5e">Architecture Discrepancy Resolved:</tspan> ConvNeXt-Tiny is active for DR &amp; Grad-CAM. DenseNet-121 absent; EfficientNet-B0 is offline comparator only.</text>
    </g>
  </g>

  <!-- TIER 5: Medical Advisory Council Engine -->
  <g transform="translate(530, 240)">
    <rect width="326" height="170" rx="8" fill="url(#tierGrad)" stroke="#a855f7" stroke-width="1.5"/>
    <rect width="326" height="28" rx="8" fill="#a855f7" opacity="0.2"/>
    <text x="14" y="19" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="11" font-weight="700" fill="#c084fc">5. MEDICAL COUNCIL (GEMINI 3.8 FLASH)</text>
    <g transform="translate(14, 40)" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9" fill="#e2e8f0">
      <text y="14"><tspan font-weight="700" fill="#c084fc">Provider:</tspan> Google GenAI (google.genai / gemini-3.8-flash)</text>
      <text y="30"><tspan font-weight="700" fill="#c084fc">5 Specialist Personas:</tspan></text>
      <text y="46" fill="#94a3b8">• Retina Specialist (Ophthalmologist)</text>
      <text y="60" fill="#94a3b8">• Cardiologist (Retinal CVD Biomarkers)</text>
      <text y="74" fill="#94a3b8">• Preventative Medicine (Internist)</text>
      <text y="88" fill="#94a3b8">• Clinical Pharmacotherapist</text>
      <text y="102" fill="#94a3b8">• Chief Medical Officer (CMO Council Chair)</text>
      <text y="120" font-weight="600" fill="#c084fc">4 Deliberation Rounds + "Ask the Council"</text>
    </g>
  </g>
</svg>
</div>'''

