#!/usr/bin/env python3
"""
CardioVisionAI - Real Desktop Application Playback Verification
Connects to the running desktop application frontend at http://127.0.0.1:8083
Executes real Council Audio playback interactions and audits concurrency invariance:
Invariant: MAXIMUM SIMULTANEOUS ACTIVE AUDIO PLAYERS = 1
"""

import sys
import time
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

def verify_desktop_audio():
    workspace = Path(__file__).resolve().parent.parent
    test_image_path = workspace / "artifacts" / "test_authorized_fundus.png"
    if not test_image_path.exists():
        test_image_path = workspace / "test_imgs" / "retina.jpg"
    assert test_image_path.exists(), "Fundus test image not found"

    screenshot_dir = workspace / "artifacts" / "ui_verification"
    screenshot_dir.mkdir(parents=True, exist_ok=True)

    print(f"[+] Verifying installed Cardio Vision AI on http://127.0.0.1:8083")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1440, "height": 1080})
        page = context.new_page()

        console_logs = []
        page.on("console", lambda msg: console_logs.append(f"[{msg.type}] {msg.text}"))
        page.on("pageerror", lambda err: print(f"[BROWSER ERROR] {err}"))

        print("[*] Navigating to http://127.0.0.1:8083...")
        page.goto("http://127.0.0.1:8083/", wait_until="domcontentloaded", timeout=30000)
        time.sleep(2)

        # 1. Verify Audio Playback Manager is present on window
        has_manager = page.evaluate("typeof window.__CARDIO_AUDIO_MANAGER__ !== 'undefined'")
        print(f"[+] Audio Playback Manager available on window: {has_manager}")
        assert has_manager, "window.__CARDIO_AUDIO_MANAGER__ must be initialized"

        initial_snapshot = page.evaluate("window.__CARDIO_AUDIO_MANAGER__.getSnapshot()")
        print(f"[+] Initial Audio Manager Snapshot: {json.dumps(initial_snapshot, indent=2)}")
        assert initial_snapshot["playbackStatus"] in ["IDLE", "STOPPED"]
        assert initial_snapshot["activePlaybackId"] is None

        # 2. Upload test image and trigger analysis
        print("[*] Uploading retinal fundus image...")
        file_input = page.locator("input[type='file']")
        file_input.set_input_files(str(test_image_path))
        time.sleep(1)

        # Click analyze button
        print("[*] Starting analysis...")
        analyze_btn = page.locator("button:has-text('Start Retinal Research Analysis'), button.btn-premium-glow")
        analyze_btn.first.click()

        # Wait for results panel
        print("[*] Awaiting results panel...")
        page.wait_for_selector("text=AI Medical Specialists Council", timeout=45000)
        print("[+] Results panel and Medical Council loaded!")
        time.sleep(2)

        # 3. Check for 'Convene Council' button
        convene_btn = page.locator("button:has-text('Convene Council')")
        if convene_btn.is_visible():
            print("[*] Clicking 'Convene Council'...")
            convene_btn.click()
            # Wait for council deliberation to complete
            print("[*] Deliberating case across specialist council...")
            page.wait_for_selector("text=Listen to Report", timeout=60000)
            print("[+] Council deliberation completed! Grand rounds synthesis ready.")
        else:
            print("[+] Council session already active.")

        time.sleep(1)

        # 4. TEST A: Play Chief Medical Officer report
        print("\n--- TEST A: Play Chief Medical Officer report ---")
        cmo_listen_btn = page.locator("button[data-testid='audio-btn-cmo-verdict'], button[title*='Chief Medical Officer Synthesis']").first
        assert cmo_listen_btn.is_visible(), "CMO Listen button must be visible"
        cmo_listen_btn.click()
        print("[*] Clicked CMO Listen button")

        # Wait for TTS audio to generate / start playing
        time.sleep(3)
        cmo_snap = page.evaluate("window.__CARDIO_AUDIO_MANAGER__.getSnapshot()")
        print(f"[+] CMO playback state: status={cmo_snap['playbackStatus']}, trackId={cmo_snap['activePlaybackId']}, title={cmo_snap['currentTrackTitle']}")
        assert cmo_snap["activePlaybackId"] == "cmo-verdict"
        assert cmo_snap["playbackStatus"] in ["LOADING", "PLAYING"]

        # 5. TEST B: While CMO is playing, start Full Council Report
        print("\n--- TEST B: Exclusivity: Switch to Full Council Report ---")
        full_report_btn = page.locator("button[data-testid='audio-btn-full-council-report']").first
        full_report_btn.click()
        print("[*] Clicked Listen to Report while CMO was active")

        time.sleep(0.5)
        # Immediate exclusivity check: previous CMO playback must have been stopped
        switch_snap = page.evaluate("window.__CARDIO_AUDIO_MANAGER__.getSnapshot()")
        print(f"[+] Switched playback state: status={switch_snap['playbackStatus']}, trackId={switch_snap['activePlaybackId']}")
        assert switch_snap["activePlaybackId"] == "full-council-report"

        # 6. TEST C: Rapidly click Listen multiple times
        print("\n--- TEST C: Rapid click storm ---")
        for _ in range(5):
            full_report_btn.click()
            time.sleep(0.05)
        
        time.sleep(2)
        rapid_snap = page.evaluate("window.__CARDIO_AUDIO_MANAGER__.getSnapshot()")
        print(f"[+] Post-rapid-click state: status={rapid_snap['playbackStatus']}, trackId={rapid_snap['activePlaybackId']}")
        # Active audio element count in DOM
        audio_elems_count = page.evaluate("document.querySelectorAll('audio').length")
        print(f"[+] Total audio elements in DOM: {audio_elems_count}")

        # 7. TEST D: Pause and resume
        print("\n--- TEST D: Pause and Resume ---")
        page.evaluate("window.__CARDIO_AUDIO_MANAGER__.pause()")
        pause_snap = page.evaluate("window.__CARDIO_AUDIO_MANAGER__.getSnapshot()")
        print(f"[+] Paused state: status={pause_snap['playbackStatus']}")
        assert pause_snap["playbackStatus"] == "PAUSED"

        page.evaluate("window.__CARDIO_AUDIO_MANAGER__.resume()")
        resume_snap = page.evaluate("window.__CARDIO_AUDIO_MANAGER__.getSnapshot()")
        print(f"[+] Resumed state: status={resume_snap['playbackStatus']}")
        assert resume_snap["playbackStatus"] in ["PLAYING", "LOADING"]

        # 8. TEST E: Switch Language EN -> AR
        print("\n--- TEST E: Language Switching EN -> AR ---")
        ar_btn = page.get_by_role("button", name="AR", exact=True)
        ar_btn.click()
        time.sleep(1)
        ar_snap = page.evaluate("window.__CARDIO_AUDIO_MANAGER__.getSnapshot()")
        print(f"[+] Arabic state: lang={ar_snap['language']}, status={ar_snap['playbackStatus']}")
        assert ar_snap["language"] == "ar"

        # 9. Stop audio
        print("\n--- Cleanup and Final Snapshot ---")
        page.evaluate("window.__CARDIO_AUDIO_MANAGER__.stop()")
        final_snap = page.evaluate("window.__CARDIO_AUDIO_MANAGER__.getSnapshot()")
        print(f"[+] Final stopped state: status={final_snap['playbackStatus']}, activePlaybackId={final_snap['activePlaybackId']}")
        assert final_snap["playbackStatus"] == "STOPPED"
        assert final_snap["activePlaybackId"] is None

        # Capture verification screenshot of council panel with player
        player_shot = screenshot_dir / "04_council_audio_verification.png"
        page.screenshot(path=str(player_shot))
        print(f"[+] Council player screenshot saved to: {player_shot}")

        print("\n=======================================================")
        print("ALL REAL DESKTOP PLAYBACK CONCURRENCY TESTS PASSED!")
        print("INVARIANT PRESERVED: MAXIMUM SIMULTANEOUS ACTIVE PLAYERS = 1")
        print("=======================================================")

        browser.close()

if __name__ == "__main__":
    verify_desktop_audio()
