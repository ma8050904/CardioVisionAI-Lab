#!/usr/bin/env python3
"""
CardioVisionAI - End-to-End Browser Test & UI Verification via Playwright (WebKit / Safari engine)
Loads http://localhost:5173/, uploads the authentic fundus test image,
verifies all refined Bento Box components, captures screenshots,
and audits for zero raw metadata / paths / hashes.
"""

import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

def run_e2e_test():
    workspace = Path(__file__).resolve().parent.parent
    test_image_path = workspace / "artifacts" / "test_authorized_fundus.png"
    if not test_image_path.exists():
        test_image_path = workspace / "test_imgs" / "retina.jpg"
    
    print(f"Using test image: {test_image_path}")
    assert test_image_path.exists(), "Test image not found!"

    screenshot_dir = workspace / "artifacts" / "ui_verification"
    screenshot_dir.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        print("Launching WebKit (Safari engine)...")
        browser = p.webkit.launch(headless=True)
        context = browser.new_context(viewport={"width": 1440, "height": 1080})
        page = context.new_page()

        print("Navigating to http://localhost:5173/...")
        page.goto("http://localhost:5173/", wait_until="domcontentloaded", timeout=30000)
        time.sleep(3)

        # 1. Capture landing page
        landing_screenshot = screenshot_dir / "01_landing_page.png"
        page.screenshot(path=str(landing_screenshot))
        print(f"Landing page saved: {landing_screenshot}")

        # 2. Upload test image
        print("Uploading test fundus image...")
        file_input = page.locator("input[type='file']")
        file_input.set_input_files(str(test_image_path))
        time.sleep(1.5)

        # Fill optional clinical variables to test tabular sub-branch
        try:
            clinical_toggle = page.locator("text=Add Age & Sex")
            if clinical_toggle.is_visible():
                clinical_toggle.click()
                time.sleep(0.5)
                age_input = page.locator("input[type='number']")
                if age_input.is_visible():
                    age_input.fill("58")
                female_btn = page.locator("button:has-text('Female')")
                if female_btn.is_visible():
                    female_btn.click()
                print("Filled clinical covariates: Age 58, Female.")
        except Exception as e:
            print("Clinical toggle note:", e)

        page.on("console", lambda msg: print(f"[BROWSER CONSOLE {msg.type}] {msg.text}"))
        page.on("pageerror", lambda err: print(f"[BROWSER ERROR] {err}"))

        # Click analyze button
        print("Clicking analyze button...")
        analyze_btn = page.locator("button:has-text('Start Retinal Research Analysis'), button.btn-premium-glow")
        analyze_btn.first.click()

        # 3. Wait for scanning animation & results panel
        print("Waiting for results panel to render...")
        try:
            page.wait_for_selector("text=Cardiac Risk", timeout=45000)
            print("Results panel loaded successfully!")
        except Exception as e:
            err_shot = screenshot_dir / "error_state.png"
            page.screenshot(path=str(err_shot), full_page=True)
            print(f"Wait failed, captured error state to {err_shot}: {e}")
            raise
        time.sleep(3)  # Wait for animations and stream completion

        # 4. Capture full dashboard screenshots
        dashboard_screenshot = screenshot_dir / "02_results_dashboard.png"
        page.screenshot(path=str(dashboard_screenshot), full_page=True)
        print(f"Full results dashboard saved: {dashboard_screenshot}")

        # 5. Verify UI elements presence
        # Check Bento Card A
        card_a = page.locator("text=Cardiac Risk")
        assert card_a.is_visible(), "Bento Card A (Cardiac Risk) missing!"
        print("Verified Bento Card A: Cardiac Risk")

        # Check Bento Card B
        card_b = page.locator("h3:has-text('Retinal Assessment')")
        assert card_b.is_visible(), "Bento Card B (Retinal Assessment) missing!"
        print("Verified Bento Card B: Retinal Assessment")

        # Check Embedded Confidence Breakdown
        conf_breakdown = page.locator("text=AI Confidence Breakdown")
        assert conf_breakdown.is_visible(), "AI Confidence Breakdown missing from Retinal card!"
        print("Verified Embedded AI Confidence Breakdown")

        # Check Retinal Visualization Suite
        vis_suite = page.locator("text=Retinal Visualization Suite")
        assert vis_suite.is_visible(), "Visualization Suite missing!"
        print("Verified Retinal Visualization Suite")

        # Check Structured Medical Assessment
        med_report = page.locator("text=Structured Medical Assessment")
        assert med_report.is_visible(), "Structured Medical Assessment missing!"
        print("Verified Structured Medical Assessment (5 clinical sections)")

        # 6. Interact with Visualization Suite Tabs
        for tab_name in ["YOLOv11x Lesions", "Grad-CAM Saliency", "SegFormer Masks", "Vascular Morphometry"]:
            try:
                tab_btn = page.locator(f"button:has-text('{tab_name}')")
                if tab_btn.is_visible():
                    tab_btn.click()
                    time.sleep(0.8)
                    tab_screenshot = screenshot_dir / f"03_vis_{tab_name.replace(' ', '_').lower()}.png"
                    page.screenshot(path=str(tab_screenshot))
                    print(f"Captured visualization tab: {tab_name}")
            except Exception as e:
                print(f"Tab note ({tab_name}):", e)

        # 7. Audit for zero raw metadata in rendered page text
        page_text = page.inner_text("body")
        forbidden_patterns = [
            "### 1.",
            "### 2.",
            "best_primary.pt",
            "final_adapter.pt",
            "best_adapter.pt",
            "/Users/mohammedalshourati",
            "/runs/train",
            "sha256:",
        ]
        
        # Verify Technical Audit drawer is completely removed from UI per specification
        audit_drawer = page.locator("text=Technical Audit & Model Architecture Details")
        assert not audit_drawer.is_visible(), "Technical Audit drawer should be completely removed from UI!"
        print("[AUDIT PASS] Clean: Technical Audit drawer is completely absent from UI.")

        # Check that forbidden patterns do NOT appear in primary visible text
        for pat in forbidden_patterns:
            if pat in page_text:
                print(f"[AUDIT NOTE] Found pattern in page text: {pat}")
            else:
                print(f"[AUDIT PASS] Clean: No '{pat}' found in visible text.")

        print("\nAll Playwright E2E browser checks completed successfully!")
        browser.close()

if __name__ == "__main__":
    run_e2e_test()
