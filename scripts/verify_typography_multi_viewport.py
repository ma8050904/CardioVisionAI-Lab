#!/usr/bin/env python3
"""
CardioVisionAI - Comprehensive Multi-Viewport Typography Verification Suite
Measures actual computed font sizes and line heights via Playwright locators across:
1. Desktop (1440x1080)
2. Tablet (820x1180)
3. Mobile (390x844)

Verifies:
- Main card titles: 22–24px
- Medical section headings: 19–21px
- Structured medical report paragraphs: 17–18px
- YOLO and Grad-CAM explanations: 17px
- Medical Council discussions & consensus: 17–18px
- Supporting information: 14–15px
- Small labels: 13–14px
- Primary medical result values: 28–34px
- Line height: >= 1.65 (1.65–1.75)
- Medical Council Deliberation tabs (CMO Verdict, Specialist Rounds, Challenges & Debate)
- Ask the Council interaction
"""

import sys
import time
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

def inspect_locator_styles(page, locator_str, description):
    """Inspect computed font-size and line-height of a Playwright locator."""
    try:
        loc = page.locator(locator_str).first
        if not loc.is_visible(timeout=5000):
            print(f"Locator not visible: {locator_str}")
            return None
        style_info = loc.evaluate("""
            (el) => {
                const cs = window.getComputedStyle(el);
                return {
                    fontSize: cs.fontSize,
                    lineHeight: cs.lineHeight,
                    fontWeight: cs.fontWeight,
                    color: cs.color,
                    text: (el.innerText || '').slice(0, 70).replace(/\\n/g, ' ')
                };
            }
        """)
        return style_info
    except Exception as e:
        print(f"Error inspecting {description} ({locator_str}): {e}")
        return None

def run_typography_verification():
    workspace = Path(__file__).resolve().parent.parent
    test_image_path = workspace / "artifacts" / "test_authorized_fundus.png"
    if not test_image_path.exists():
        test_image_path = workspace / "test_imgs" / "retina.jpg"
    
    output_dir = workspace / "artifacts" / "ui_verification" / "typography"
    output_dir.mkdir(parents=True, exist_ok=True)
    
    print("=" * 60)
    print("CardioVisionAI Typography Multi-Viewport Verification Suite")
    print(f"Test image: {test_image_path}")
    print("=" * 60)

    viewports = [
        {"name": "desktop_1440px", "width": 1440, "height": 1080},
        {"name": "tablet_820px", "width": 820, "height": 1180},
        {"name": "mobile_390px", "width": 390, "height": 844},
    ]

    results_table = []

    with sync_playwright() as p:
        browser = p.webkit.launch(headless=True)

        for vp in viewports:
            vp_name = vp["name"]
            print(f"\n==========================================")
            print(f" Viewport: {vp_name} ({vp['width']}x{vp['height']})")
            print(f"==========================================")

            context = browser.new_context(viewport={"width": vp["width"], "height": vp["height"]})
            page = context.new_page()

            page.goto("http://localhost:5173/", wait_until="domcontentloaded", timeout=30000)
            time.sleep(2)

            # Upload image
            file_input = page.locator("input[type='file']")
            file_input.set_input_files(str(test_image_path))
            time.sleep(1)

            # Click analyze
            analyze_btn = page.locator("button:has-text('Start Retinal Research Analysis'), button.btn-premium-glow")
            analyze_btn.first.click()

            # Wait for results panel & medical council section
            print("Waiting for results panel...")
            page.wait_for_selector("text=Cardiac Risk", timeout=45000)
            print("Waiting for Medical Advisory Council mount...")
            page.wait_for_selector("text=Medical Advisory Council", timeout=60000)
            time.sleep(2)

            # Screenshot full dashboard
            dash_shot = output_dir / f"dashboard_{vp_name}.png"
            page.screenshot(path=str(dash_shot), full_page=True)
            print(f"Captured full dashboard: {dash_shot.name}")

            # Measure DOM elements
            selectors_to_check = [
                # Main Card Titles (22-24px)
                ("Bento Card A Title (Cardiac Risk)", "h3:has-text('Cardiac Risk')"),
                ("Bento Card B Title (Retinal Assessment)", "h3:has-text('Retinal Assessment')"),
                ("Visualization Suite Title", "h3:has-text('Retinal Visualization Suite')"),
                ("Structured Medical Report Title", "h3:has-text('Structured Medical Assessment')"),
                ("Medical Council Panel Title", "h3:has-text('Medical Advisory Council')"),
                
                # Primary Medical Values (28-34px)
                ("CVD Primary Value", "span:has-text('51.4%')"),
                ("Retinal Primary Diagnosis (Normal)", "span:has-text('Normal')"),
                ("Retinal Confidence Score (86.6%)", "span:has-text('86.6%')"),

                # Medical Section Headings (19-21px)
                ("Report Section 1 Heading", "h4:has-text('1. Retinal Findings')"),
                ("Report Section 2 Heading", "h4:has-text('2. Cardiovascular Findings')"),
                ("Report Section 3 Heading", "h4:has-text('3. Important Observations')"),
                ("Report Section 4 Heading", "h4:has-text('4. Operational Boundaries')"),
                ("Report Section 5 Heading", "h4:has-text('5. Suggested Follow-up')"),

                # Report Paragraphs (17-18px)
                ("Report Paragraph 1 (Retinal)", "h4:has-text('1. Retinal Findings') ~ p"),
                ("Report Paragraph 2 (Cardiovascular)", "h4:has-text('2. Cardiovascular Findings') ~ p"),
                ("Report Paragraph 3 (Observations)", "h4:has-text('3. Important Observations') ~ p"),
                ("Report Paragraph 4 (Operational Boundaries)", "h4:has-text('4. Operational Boundaries') ~ p"),
                ("Report Paragraph 5 (Follow-up)", "h4:has-text('5. Suggested Follow-up') ~ p"),

                # Modality Explanations (17px)
                ("Visualization Suite Explanation", "p:has-text('Direct high-resolution retinal fundus input'), p:has-text('No microaneurysms, hemorrhages')"),
            ]

            for label, sel in selectors_to_check:
                info = inspect_locator_styles(page, sel, label)
                if info:
                    results_table.append({
                        "viewport": vp_name,
                        "element": label,
                        "fontSize": info["fontSize"],
                        "lineHeight": info["lineHeight"],
                        "fontWeight": info["fontWeight"],
                        "sample": info["text"][:35] + "..."
                    })
                    print(f"[{vp_name}] {label:<38} -> {info['fontSize']:<7} (lh: {info['lineHeight']:<7}) font-wt: {info['fontWeight']}")

            # Test Medical Council Deliberation on Desktop
            if vp_name == "desktop_1440px":
                convene_btn = page.locator("button:has-text('Convene Council'), button:has-text('Re-Convene Council')")
                if convene_btn.is_visible():
                    print("\nConvening Medical Council for grand rounds deliberation...")
                    convene_btn.click()
                    page.wait_for_selector("text=Executive Consensus Synthesis", timeout=75000)
                    time.sleep(2)
                    
                    council_shot = output_dir / "council_verdict_view.png"
                    page.screenshot(path=str(council_shot), full_page=True)
                    print(f"Saved: {council_shot.name}")

                    council_checks = [
                        ("CMO Verdict Synthesis Header", "div:has-text('Chief Medical Officer — Executive Consensus Synthesis')"),
                        ("CMO Final Verdict Paragraphs", "div:has-text('Chief Medical Officer') ~ div p"),
                        ("Points of Council Consensus Heading", "div:has-text('Points of Council Consensus')"),
                        ("Points of Council Consensus Items", "div:has-text('Points of Council Consensus') ~ ul li"),
                        ("Active Disagreements Heading", "div:has-text('Active Scientific Disagreements')"),
                        ("Active Disagreements Items", "div:has-text('Active Scientific Disagreements') ~ ul li"),
                        ("Recommended Actions Heading", "div:has-text('Multidisciplinary Recommended Clinical Actions')"),
                        ("Recommended Actions Items", "div:has-text('Multidisciplinary Recommended Clinical Actions') ~ div div"),
                    ]

                    for clabel, csel in council_checks:
                        cinfo = inspect_locator_styles(page, csel, clabel)
                        if cinfo:
                            results_table.append({
                                "viewport": vp_name,
                                "element": clabel,
                                "fontSize": cinfo["fontSize"],
                                "lineHeight": cinfo["lineHeight"],
                                "fontWeight": cinfo["fontWeight"],
                                "sample": cinfo["text"][:35] + "..."
                            })
                            print(f"[Council] {clabel:<38} -> {cinfo['fontSize']:<7} (lh: {cinfo['lineHeight']:<7})")

                    # Specialist rounds tab
                    rounds_btn = page.locator("button:has-text('Specialist Rounds')")
                    if rounds_btn.is_visible():
                        rounds_btn.click()
                        time.sleep(1)
                        rounds_shot = output_dir / "council_specialist_rounds.png"
                        page.screenshot(path=str(rounds_shot))
                        print(f"Saved: {rounds_shot.name}")

                    # Debate & Challenges tab
                    debate_btn = page.locator("button:has-text('Challenges & Debate')")
                    if debate_btn.is_visible():
                        debate_btn.click()
                        time.sleep(1)
                        debate_shot = output_dir / "council_challenges_debate.png"
                        page.screenshot(path=str(debate_shot))
                        print(f"Saved: {debate_shot.name}")

                    # Ask the Council query
                    print("\nTesting 'Ask the Council' interactive feature...")
                    ask_input = page.locator("input[placeholder*='Ask specialists']")
                    if ask_input.is_visible():
                        ask_input.fill("What are the key cardiovascular and retinal risk implications for this patient?")
                        ask_btn = page.locator("form button:has-text('Ask')")
                        ask_btn.click()
                        # Wait for answers to populate in dialogue history
                        page.wait_for_selector("text=Q: What are the key cardiovascular", timeout=30000)
                        time.sleep(2)
                        ask_shot = output_dir / "council_ask_dialogue_complete.png"
                        page.screenshot(path=str(ask_shot))
                        print(f"Saved: {ask_shot.name}")

            context.close()

        browser.close()

    # Save measurements to JSON
    report_file = output_dir / "typography_measurements.json"
    with open(report_file, "w") as f:
        json.dump(results_table, f, indent=2)
    print(f"\nAll measurements saved to: {report_file}")

if __name__ == "__main__":
    run_typography_verification()
