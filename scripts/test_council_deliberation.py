import time
from pathlib import Path
from playwright.sync_api import sync_playwright

def main():
    workspace = Path(__file__).resolve().parent.parent
    test_image_path = workspace / "artifacts" / "test_authorized_fundus.png"
    screenshot_dir = workspace / "artifacts" / "ui_verification"

    with sync_playwright() as p:
        browser = p.webkit.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 1400})
        print("Navigating to app...")
        page.goto("http://localhost:5173/", wait_until="domcontentloaded", timeout=30000)
        time.sleep(2)

        print("Uploading test image...")
        page.locator("input[type='file']").set_input_files(str(test_image_path))
        time.sleep(1.5)

        print("Clicking analyze button...")
        analyze_btn = page.locator("button:has-text('Start Retinal Research Analysis'), button.btn-premium-glow")
        analyze_btn.first.click()

        print("Waiting for Cardiac Risk card...")
        page.wait_for_selector("text=Cardiac Risk", timeout=45000)

        print("Waiting for Medical Advisory Council section to mount...")
        page.wait_for_selector("text=Medical Advisory Council", timeout=60000)
        time.sleep(2)

        council_btn = page.locator("button:has-text('Convene Council')")
        print("Convene Council button visible:", council_btn.is_visible())
        if council_btn.is_visible():
            print("Clicking Convene Council...")
            council_btn.click()
            print("Waiting for Executive Consensus Synthesis...")
            page.wait_for_selector("text=Executive Consensus Synthesis", timeout=75000)
            time.sleep(3)
            council_shot = screenshot_dir / "04_medical_council_deliberated.png"
            page.screenshot(path=str(council_shot), full_page=True)
            print(f"Medical Council deliberated screenshot saved: {council_shot}")
        browser.close()

if __name__ == "__main__":
    main()
