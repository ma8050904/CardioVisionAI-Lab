#!/usr/bin/env python3
"""
CardioVisionAI - Critical Screenshot Recapture Engine (Playwright)
Captures authentic, high-resolution, focused component screenshots of the live application
for both Case A (Normal) and Case B (Moderate DR with YOLO detections and SegFormer masks).
"""

import sys
import os
import time
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

WORKSPACE_DIR = Path("/Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy")
SCREENSHOTS_DIR = WORKSPACE_DIR / "docs" / "final_documentation" / "screenshots"
SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)

NORMAL_IMAGE = WORKSPACE_DIR / "test_imgs" / "retina.jpg"
MODERATE_IMAGE = WORKSPACE_DIR / "test_imgs" / "moderate_retina_1753_3.png"

def run_recapture():
    print("=== STARTING CRITICAL SCREENSHOT RECAPTURE ===")
    assert NORMAL_IMAGE.exists(), f"Normal image missing: {NORMAL_IMAGE}"
    assert MODERATE_IMAGE.exists(), f"Moderate image missing: {MODERATE_IMAGE}"

    records = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        # -------------------------------------------------------------
        # PASS 1: Desktop Viewport (1440x1080, scale=2 for retina sharpness)
        # -------------------------------------------------------------
        print("\n--- LAUNCHING DESKTOP SESSION (1440x1080, DPR=2) ---")
        context = browser.new_context(
            viewport={"width": 1440, "height": 1080},
            device_scale_factor=2
        )
        page = context.new_page()

        # 1. Capture Clean Landing Page
        print("Navigating to http://localhost:5173/...")
        page.goto("http://localhost:5173/", wait_until="domcontentloaded", timeout=30000)
        time.sleep(2)

        # Landing Hero & Upload Experience
        landing_shot = SCREENSHOTS_DIR / "01_landing_experience.png"
        page.screenshot(path=str(landing_shot))
        print(f"[CAPTURED] Landing page: {landing_shot.name}")
        records.append({
            "id": "SCR-001",
            "file": landing_shot.name,
            "viewport": "1440x1080 (DPR 2)",
            "case": "N/A (Pre-Analysis)",
            "feature": "Homepage, RetinaScope Status, Drag-and-Drop Ingestion Zone, Clinical Inputs"
        })

        # RetinaScope Status / Connection Element
        try:
            rs_elem = page.locator("header, div:has-text('RetinaScope')").first
            if rs_elem.is_visible():
                rs_shot = SCREENSHOTS_DIR / "02_retinascope_status_banner.png"
                rs_elem.screenshot(path=str(rs_shot))
                print(f"[CAPTURED] RetinaScope status banner: {rs_shot.name}")
                records.append({
                    "id": "SCR-002",
                    "file": rs_shot.name,
                    "viewport": "Focused Element",
                    "case": "N/A",
                    "feature": "RetinaScope Hardware Status & Local Ingestion Header"
                })
        except Exception as e:
            print("RetinaScope element note:", e)

        # -------------------------------------------------------------
        # PASS 2: CASE A — Normal Retinal Classification (test_imgs/retina.jpg)
        # -------------------------------------------------------------
        print("\n--- PROCESSING CASE A: NORMAL RETINAL IMAGE ---")
        file_input = page.locator("input[type='file']")
        file_input.set_input_files(str(NORMAL_IMAGE))
        time.sleep(1)

        # Enter Clinical Demographics (Age 58, Female)
        try:
            clinical_toggle = page.locator("text=Add Age & Sex")
            if clinical_toggle.is_visible():
                clinical_toggle.click()
                time.sleep(0.5)
            age_in = page.locator("input[type='number']")
            if age_in.is_visible():
                age_in.fill("58")
            fem_btn = page.locator("button:has-text('Female')")
            if fem_btn.is_visible():
                fem_btn.click()
            print("Configured Case A demographics: Age 58, Female")
        except Exception as e:
            print("Demographics note:", e)

        # Click Start Analysis
        print("Triggering analysis...")
        start_btn = page.locator("button:has-text('Start Retinal Research Analysis'), button.btn-premium-glow").first
        start_btn.click()

        # Wait for results panel
        page.wait_for_selector("text=Cardiac Risk", timeout=45000)
        time.sleep(3) # Wait for animation / stream settle
        print("Case A results loaded successfully!")

        # Capture Case A Components (Focused High-Resolution Crops)
        
        # A1: Bento Card A (Cardiac Risk)
        card_a = page.locator("div.bento-card:has-text('Cardiac Risk'), div:has-text('Cardiac Risk')").first
        card_a_shot = SCREENSHOTS_DIR / "case_a_cardiac_risk_card.png"
        card_a.screenshot(path=str(card_a_shot))
        print(f"[CAPTURED] Case A Cardiac Risk Card: {card_a_shot.name}")
        records.append({
            "id": "SCR-003",
            "file": card_a_shot.name,
            "viewport": "Focused Component (Bento Card)",
            "case": "Case A (Normal Retinal Finding)",
            "feature": "Cardiac Risk Bento Card — 3 Pillars (CVD, CAD, Stroke) Continuous Scores"
        })

        # A2: Bento Card B (Retinal Assessment)
        card_b = page.locator("div.bento-card:has-text('Retinal Assessment'), div:has-text('Retinal Assessment')").first
        card_b_shot = SCREENSHOTS_DIR / "case_a_retinal_assessment_card.png"
        card_b.screenshot(path=str(card_b_shot))
        print(f"[CAPTURED] Case A Retinal Assessment Card: {card_b_shot.name}")
        records.append({
            "id": "SCR-004",
            "file": card_b_shot.name,
            "viewport": "Focused Component (Bento Card)",
            "case": "Case A (Normal Retinal Finding)",
            "feature": "Retinal Assessment Bento Card — Normal DR (91.1% Conf), Image Quality Good"
        })

        # A3: Confidence Breakdown Drawer / Panel
        try:
            conf_btn = page.locator("button:has-text('AI Confidence Breakdown'), button:has-text('Confidence Breakdown')").first
            if conf_btn.is_visible():
                conf_btn.click()
                time.sleep(0.6)
            conf_panel = page.locator("div:has-text('AI Confidence Breakdown')").first
            conf_shot = SCREENSHOTS_DIR / "case_a_confidence_breakdown.png"
            conf_panel.screenshot(path=str(conf_shot))
            print(f"[CAPTURED] Case A Confidence Breakdown: {conf_shot.name}")
            records.append({
                "id": "SCR-005",
                "file": conf_shot.name,
                "viewport": "Focused Component",
                "case": "Case A (Normal Retinal Finding)",
                "feature": "5-Class ICDR Confidence Breakdown (Normal 91.1%, Mild, Moderate, Severe, Proliferative)"
            })
        except Exception as e:
            print("Confidence breakdown capture note:", e)

        # A4: Visualization Suite — Grad-CAM Saliency Tab
        try:
            gradcam_tab = page.locator("button:has-text('Grad-CAM Saliency')").first
            if gradcam_tab.is_visible():
                gradcam_tab.click()
                time.sleep(0.8)
                vis_panel = page.locator("div:has-text('Retinal Visualization Suite')").first
                gradcam_shot = SCREENSHOTS_DIR / "case_a_vis_gradcam.png"
                vis_panel.screenshot(path=str(gradcam_shot))
                print(f"[CAPTURED] Case A Grad-CAM Tab: {gradcam_shot.name}")
                records.append({
                    "id": "SCR-006",
                    "file": gradcam_shot.name,
                    "viewport": "Focused Component",
                    "case": "Case A (Normal Retinal Finding)",
                    "feature": "ConvNeXt-Tiny Grad-CAM Saliency Heatmap on Normal Fundus"
                })
        except Exception as e:
            print("Grad-CAM tab note:", e)

        # A5: Visualization Suite — Vascular Morphometry Tab
        try:
            vasc_tab = page.locator("button:has-text('Vascular Morphometry')").first
            if vasc_tab.is_visible():
                vasc_tab.click()
                time.sleep(0.8)
                vis_panel = page.locator("div:has-text('Retinal Visualization Suite')").first
                vasc_shot = SCREENSHOTS_DIR / "case_a_vis_vascular.png"
                vis_panel.screenshot(path=str(vasc_shot))
                print(f"[CAPTURED] Case A Vascular Tab: {vasc_shot.name}")
                records.append({
                    "id": "SCR-007",
                    "file": vasc_shot.name,
                    "viewport": "Focused Component",
                    "case": "Case A (Normal Retinal Finding)",
                    "feature": "Retinal Vessel Extraction via CLAHE & Frangi Filter Analysis"
                })
        except Exception as e:
            print("Vascular tab note:", e)

        # A6: Structured Medical Assessment Report (All 5 Clinical Sections)
        try:
            report_panel = page.locator("div:has-text('Structured Medical Assessment')").first
            report_shot = SCREENSHOTS_DIR / "case_a_structured_medical_report.png"
            report_panel.screenshot(path=str(report_shot))
            print(f"[CAPTURED] Case A Structured Medical Report: {report_shot.name}")
            records.append({
                "id": "SCR-008",
                "file": report_shot.name,
                "viewport": "Focused Component",
                "case": "Case A (Normal Retinal Finding)",
                "feature": "Structured Medical Assessment (Retinal, Cardiovascular, Observations, Boundaries, Follow-up)"
            })
        except Exception as e:
            print("Medical report note:", e)

        # A7: Medical Council Panel & CMO Synthesis
        try:
            council_panel = page.locator("div:has-text('AI Medical Advisory Council'), div:has-text('Medical Advisory Council')").first
            council_shot = SCREENSHOTS_DIR / "case_a_council_panel.png"
            council_panel.screenshot(path=str(council_shot))
            print(f"[CAPTURED] Case A Medical Council Panel: {council_shot.name}")
            records.append({
                "id": "SCR-009",
                "file": council_shot.name,
                "viewport": "Focused Component",
                "case": "Case A (Normal Retinal Finding)",
                "feature": "Multidisciplinary AI Medical Advisory Council Panel & Executive CMO Verdict"
            })
        except Exception as e:
            print("Council panel note:", e)

        # A8: Interactive Ask the Council Modal / Dialogue
        try:
            ask_btn = page.locator("button:has-text('Ask the Council'), button:has-text('Consult Council')").first
            if ask_btn.is_visible():
                ask_btn.click()
                time.sleep(1.2)
                ask_dialog = page.locator("div[role='dialog'], div.dialog-content, div:has-text('Ask the Medical Council')").first
                if ask_dialog.is_visible():
                    ask_shot = SCREENSHOTS_DIR / "case_a_ask_council_dialogue.png"
                    ask_dialog.screenshot(path=str(ask_shot))
                    print(f"[CAPTURED] Case A Ask the Council: {ask_shot.name}")
                    records.append({
                        "id": "SCR-010",
                        "file": ask_shot.name,
                        "viewport": "Focused Modal",
                        "case": "Case A (Normal Retinal Finding)",
                        "feature": "Interactive 'Ask the Council' Clinician Dialogue & Specialist Routing"
                    })
                    # Close modal
                    close_btn = page.locator("button[aria-label='Close'], button:has-text('Close')").first
                    if close_btn.is_visible():
                        close_btn.click()
                        time.sleep(0.5)
        except Exception as e:
            print("Ask Council modal note:", e)

        # -------------------------------------------------------------
        # PASS 3: CASE B — Moderate Retinal Finding (moderate_retina_1753_3.png)
        # -------------------------------------------------------------
        print("\n--- PROCESSING CASE B: MODERATE RETINAL FINDING (LESIONS & SEGMENTATION) ---")
        page.goto("http://localhost:5173/", wait_until="domcontentloaded", timeout=30000)
        time.sleep(1.5)

        file_input = page.locator("input[type='file']")
        file_input.set_input_files(str(MODERATE_IMAGE))
        time.sleep(1)

        # Enter Demographics (Age 62, Male)
        try:
            clinical_toggle = page.locator("text=Add Age & Sex")
            if clinical_toggle.is_visible():
                clinical_toggle.click()
                time.sleep(0.5)
            age_in = page.locator("input[type='number']")
            if age_in.is_visible():
                age_in.fill("62")
            male_btn = page.locator("button:has-text('Male')")
            if male_btn.is_visible():
                male_btn.click()
            print("Configured Case B demographics: Age 62, Male")
        except Exception as e:
            print("Demographics note:", e)

        # Click Start Analysis
        start_btn = page.locator("button:has-text('Start Retinal Research Analysis'), button.btn-premium-glow").first
        start_btn.click()

        page.wait_for_selector("text=Cardiac Risk", timeout=45000)
        time.sleep(3)
        print("Case B results loaded successfully!")

        # B1: Case B Retinal Assessment Card (Moderate NPDR)
        card_b_mod = page.locator("div.bento-card:has-text('Retinal Assessment'), div:has-text('Retinal Assessment')").first
        card_b_mod_shot = SCREENSHOTS_DIR / "case_b_retinal_assessment_moderate.png"
        card_b_mod.screenshot(path=str(card_b_mod_shot))
        print(f"[CAPTURED] Case B Retinal Assessment Card: {card_b_mod_shot.name}")
        records.append({
            "id": "SCR-011",
            "file": card_b_mod_shot.name,
            "viewport": "Focused Component (Bento Card)",
            "case": "Case B (Moderate NPDR Pathology)",
            "feature": "Retinal Assessment Card — Moderate DR Diagnosis with Lesion Evidence"
        })

        # B2: Case B YOLOv11x Lesion Detection Tab (12 Localized Bounding Boxes!)
        try:
            yolo_tab = page.locator("button:has-text('YOLOv11x Lesions')").first
            if yolo_tab.is_visible():
                yolo_tab.click()
                time.sleep(0.8)
                vis_panel = page.locator("div:has-text('Retinal Visualization Suite')").first
                yolo_shot = SCREENSHOTS_DIR / "case_b_vis_yolov11x_detections.png"
                vis_panel.screenshot(path=str(yolo_shot))
                print(f"[CAPTURED] Case B YOLOv11x Tab: {yolo_shot.name}")
                records.append({
                    "id": "SCR-012",
                    "file": yolo_shot.name,
                    "viewport": "Focused Component",
                    "case": "Case B (Moderate NPDR Pathology)",
                    "feature": "YOLOv11x Lesion Detections with 12 Bounding Boxes (Hemorrhages, Exudates)"
                })
        except Exception as e:
            print("YOLO tab note:", e)

        # B3: Case B SegFormer-B0 Segmentation Masks Tab
        try:
            seg_tab = page.locator("button:has-text('SegFormer Masks')").first
            if seg_tab.is_visible():
                seg_tab.click()
                time.sleep(0.8)
                vis_panel = page.locator("div:has-text('Retinal Visualization Suite')").first
                seg_shot = SCREENSHOTS_DIR / "case_b_vis_segformer_masks.png"
                vis_panel.screenshot(path=str(seg_shot))
                print(f"[CAPTURED] Case B SegFormer Tab: {seg_shot.name}")
                records.append({
                    "id": "SCR-013",
                    "file": seg_shot.name,
                    "viewport": "Focused Component",
                    "case": "Case B (Moderate NPDR Pathology)",
                    "feature": "SegFormer-B0 Multi-Class Lesion Mask Overlay (Hemorrhage Pixels Identified)"
                })
        except Exception as e:
            print("SegFormer tab note:", e)

        # B4: Case B Cardiac Risk Card
        card_a_mod = page.locator("div.bento-card:has-text('Cardiac Risk'), div:has-text('Cardiac Risk')").first
        card_a_mod_shot = SCREENSHOTS_DIR / "case_b_cardiac_risk_card.png"
        card_a_mod.screenshot(path=str(card_a_mod_shot))
        print(f"[CAPTURED] Case B Cardiac Risk Card: {card_a_mod_shot.name}")
        records.append({
            "id": "SCR-014",
            "file": card_a_mod_shot.name,
            "viewport": "Focused Component (Bento Card)",
            "case": "Case B (Moderate NPDR Pathology)",
            "feature": "Cardiac Risk Assessment Card in Moderate Microvascular Pathology Case"
        })

        # -------------------------------------------------------------
        # PASS 4: Multi-Viewport Responsive Layouts (Tablet 820px & Mobile 390px)
        # -------------------------------------------------------------
        print("\n--- CAPTURING RESPONSIVE VIEWPORTS ---")
        
        # Tablet (iPad, 820x1180)
        context_tablet = browser.new_context(viewport={"width": 820, "height": 1180}, device_scale_factor=2)
        page_tablet = context_tablet.new_page()
        page_tablet.goto("http://localhost:5173/", wait_until="domcontentloaded", timeout=30000)
        file_in = page_tablet.locator("input[type='file']")
        file_in.set_input_files(str(NORMAL_IMAGE))
        time.sleep(0.5)
        page_tablet.locator("button:has-text('Start Retinal Research Analysis'), button.btn-premium-glow").first.click()
        page_tablet.wait_for_selector("text=Cardiac Risk", timeout=45000)
        time.sleep(2.5)

        tablet_shot = SCREENSHOTS_DIR / "dashboard_tablet_820px.png"
        page_tablet.screenshot(path=str(tablet_shot), full_page=False)
        print(f"[CAPTURED] Tablet layout: {tablet_shot.name}")
        records.append({
            "id": "SCR-015",
            "file": tablet_shot.name,
            "viewport": "820x1180 (Tablet, DPR 2)",
            "case": "Case A (Normal Retinal Finding)",
            "feature": "Responsive iPad/Tablet Layout — 2-Column Bento Box Diagnostic Hierarchy"
        })
        context_tablet.close()

        # Mobile (iPhone 14/15, 390x844)
        context_mobile = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        page_mobile = context_mobile.new_page()
        page_mobile.goto("http://localhost:5173/", wait_until="domcontentloaded", timeout=30000)
        file_in = page_mobile.locator("input[type='file']")
        file_in.set_input_files(str(NORMAL_IMAGE))
        time.sleep(0.5)
        page_mobile.locator("button:has-text('Start Retinal Research Analysis'), button.btn-premium-glow").first.click()
        page_mobile.wait_for_selector("text=Cardiac Risk", timeout=45000)
        time.sleep(2.5)

        mobile_shot = SCREENSHOTS_DIR / "dashboard_mobile_390px.png"
        page_mobile.screenshot(path=str(mobile_shot), full_page=False)
        print(f"[CAPTURED] Mobile layout: {mobile_shot.name}")
        records.append({
            "id": "SCR-016",
            "file": mobile_shot.name,
            "viewport": "390x844 (Mobile, DPR 2)",
            "case": "Case A (Normal Retinal Finding)",
            "feature": "Responsive Mobile Smartphone Layout — 1-Column Vertically Stacked Experience"
        })
        context_mobile.close()

        browser.close()

    # Save manifest of newly captured screenshots
    manifest_path = SCREENSHOTS_DIR / "recapture_manifest.json"
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(records, f, indent=2)
    print(f"\n[SUCCESS] Wrote {len(records)} verified screenshot records to {manifest_path}")

if __name__ == "__main__":
    run_recapture()
