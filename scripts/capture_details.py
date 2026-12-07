#!/usr/bin/env python3
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

WORKSPACE = Path("/Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy")
SCREENSHOTS = WORKSPACE / "docs" / "final_documentation" / "screenshots"
NORMAL_IMG = WORKSPACE / "test_imgs" / "retina.jpg"
MOD_IMG = WORKSPACE / "test_imgs" / "moderate_retina_1753_3.png"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={"width": 1440, "height": 1080}, device_scale_factor=2)
    page = ctx.new_page()

    # Load Normal Case
    page.goto("http://localhost:5173/", wait_until="domcontentloaded", timeout=30000)
    page.locator("input[type='file']").set_input_files(str(NORMAL_IMG))
    time.sleep(1)
    page.locator("button:has-text('Start Retinal Research Analysis'), button.btn-premium-glow").first.click()
    page.wait_for_selector("text=Cardiac Risk", timeout=45000)
    time.sleep(3)

    # 1. Capture Original Fundus Tab
    try:
        orig_tab = page.locator("button:has-text('Original Fundus')").first
        if orig_tab.is_visible():
            orig_tab.click()
            time.sleep(0.8)
            vis = page.locator("div:has-text('Retinal Visualization Suite')").first
            vis.screenshot(path=str(SCREENSHOTS / "case_a_vis_original.png"))
            print("[CAPTURED] case_a_vis_original.png")
    except Exception as e:
        print("Original tab error:", e)

    # 2. Capture Cross-Specialty Challenges Tab in Council
    try:
        challenges_btn = page.locator("button:has-text('Cross-Specialty Challenges'), button:has-text('Specialist Challenges')").first
        if challenges_btn.is_visible():
            challenges_btn.click()
            time.sleep(0.8)
            council = page.locator("div:has-text('AI Medical Advisory Council'), div:has-text('Medical Advisory Council')").first
            council.screenshot(path=str(SCREENSHOTS / "case_a_council_challenges.png"))
            print("[CAPTURED] case_a_council_challenges.png")
    except Exception as e:
        print("Challenges tab error:", e)

    # 3. Ask a question to the council
    try:
        ask_input = page.locator("input[placeholder*='Ask specialists']").first
        if ask_input.is_visible():
            ask_input.scroll_into_view_if_needed()
            ask_input.fill("What is the clinical significance of the normal retinal vascular caliber in relation to CVD risk?")
            time.sleep(0.5)
            ask_btn = page.locator("button:has-text('Ask')").first
            ask_btn.click()
            time.sleep(5) # wait for reply to stream/mount
            ask_sec = page.locator("div:has-text('Ask the Council')").first
            ask_sec.screenshot(path=str(SCREENSHOTS / "case_a_ask_council_dialogue.png"))
            print("[CAPTURED] case_a_ask_council_dialogue.png")
    except Exception as e:
        print("Ask section error:", e)

    # 4. Load Moderate Case for Grad-CAM
    page.goto("http://localhost:5173/", wait_until="domcontentloaded", timeout=30000)
    page.locator("input[type='file']").set_input_files(str(MOD_IMG))
    time.sleep(1)
    page.locator("button:has-text('Start Retinal Research Analysis'), button.btn-premium-glow").first.click()
    page.wait_for_selector("text=Cardiac Risk", timeout=45000)
    time.sleep(3)

    try:
        gradcam_tab = page.locator("button:has-text('Grad-CAM Saliency')").first
        if gradcam_tab.is_visible():
            gradcam_tab.click()
            time.sleep(0.8)
            vis = page.locator("div:has-text('Retinal Visualization Suite')").first
            vis.screenshot(path=str(SCREENSHOTS / "case_b_vis_gradcam.png"))
            print("[CAPTURED] case_b_vis_gradcam.png")
    except Exception as e:
        print("Case B gradcam error:", e)

    browser.close()
    print("[ALL SUPPLEMENTARY SCREENSHOTS CAPTURED]")
