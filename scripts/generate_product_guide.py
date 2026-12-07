#!/usr/bin/env python3
"""
CardioVisionAI - Complete Product & RetinaScope Guide Generator (V3)
Produces: docs/final_documentation/01_CardioVisionAI_Complete_Product_Guide.pdf
Features:
- Official Product Identity: CardioVisionAI — AI-Powered Cardiovascular Intelligence Through Retinal Imaging
- Primary Module: Cardiac Risk (CVD, CAD, Stroke continuous scores)
- Elevated Hardware Subsystem: CardioVisionAI RetinaScope (Integrated Retinal Imaging & AI Acquisition System)
- Professional Vector Diagrams (SVG) replacing all ASCII art
- Authentic, focused, high-resolution component screenshots from live application (Case A Normal & Case B Moderate NPDR)
- Grounded scientific rigor: distinguishes individual patient scores from cohort AUROC
- Removes uncalibrated risk tiers, probability calibration claims, and exaggerated pitch claims
- Verified two-pass Table of Contents
"""

import sys
from pathlib import Path
from pypdf import PdfReader
from doc_utils import (
    WORKSPACE_DIR,
    DOCS_DIR,
    load_image_b64,
    get_shared_css,
    render_html_to_pdf,
    count_pdf_pages,
    find_chapter_pages,
    get_svg_retinascope_optical_train,
    get_svg_eight_stage_workflow,
    get_svg_technical_architecture
)

def build_product_guide_html(toc_pages: dict = None) -> str:
    if toc_pages is None:
        toc_pages = {f"ch_{i}": i * 3 for i in range(1, 13)}

    # Load authentic, freshly captured component screenshots
    img_landing = load_image_b64("01_landing_experience.png")
    img_status = load_image_b64("02_retinascope_status_banner.png")
    img_card_a_norm = load_image_b64("case_a_cardiac_risk_card.png")
    img_card_b_norm = load_image_b64("case_a_retinal_assessment_card.png")
    img_conf_drawer = load_image_b64("case_a_confidence_breakdown.png")
    img_vis_orig = load_image_b64("case_a_vis_original.png")
    img_vis_gradcam_norm = load_image_b64("case_a_vis_gradcam.png")
    img_vis_vascular = load_image_b64("case_a_vis_vascular.png")
    img_med_report = load_image_b64("case_a_structured_medical_report.png")
    img_council_panel = load_image_b64("case_a_council_panel.png")
    img_council_debate = load_image_b64("case_a_council_panel.png")
    img_card_a_mod = load_image_b64("case_b_cardiac_risk_card.png")
    img_card_b_mod = load_image_b64("case_b_retinal_assessment_moderate.png")
    img_vis_yolo = load_image_b64("case_b_vis_yolov11x_detections.png")
    img_vis_segformer = load_image_b64("case_b_vis_segformer_masks.png")
    img_vis_gradcam_mod = load_image_b64("case_b_vis_gradcam.png")
    img_tablet = load_image_b64("dashboard_tablet_820px.png")
    img_mobile = load_image_b64("dashboard_mobile_390px.png")

    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>CardioVisionAI — Complete Product & RetinaScope Guide</title>
    <style>
        {get_shared_css()}
    </style>
</head>
<body>

    <!-- 1. COVER PAGE -->
    <div class="cover-page">
        <div class="cover-top">
            <span class="cover-badge">Commercial Product Specification • Complete Operations Manual</span>
            <h1 class="cover-title">CardioVisionAI</h1>
            <div class="cover-subtitle">Complete Product & RetinaScope Guide: AI-Powered Cardiovascular Intelligence Through Retinal Imaging</div>
            <p class="cover-description">
                The comprehensive product manual, operational guide, and hardware-to-AI specification for CardioVisionAI. Combines the CardioVisionAI RetinaScope handheld optical acquisition subsystem, automated pre-flight quality filtering, foundation Vision Transformer inference, explainable multi-modal lesion maps, and multidisciplinary AI Medical Advisory Council deliberation.
            </p>
            <div class="cover-meta-grid">
                <div class="cover-meta-item">
                    <span class="cover-meta-label">Document Identification</span>
                    <span class="cover-meta-value">CV-PROD-2026-V3</span>
                </div>
                <div class="cover-meta-item">
                    <span class="cover-meta-label">Official Product Subsystem</span>
                    <span class="cover-meta-value">CardioVisionAI RetinaScope</span>
                </div>
                <div class="cover-meta-item">
                    <span class="cover-meta-label">Primary Analysis Module</span>
                    <span class="cover-meta-value">Cardiac Risk (CVD, CAD, Stroke)</span>
                </div>
                <div class="cover-meta-item">
                    <span class="cover-meta-label">Target Architecture</span>
                    <span class="cover-meta-value">Apple Silicon MPS / Local Offline Air-Gap</span>
                </div>
                <div class="cover-meta-item">
                    <span class="cover-meta-label">Authoritative Revision</span>
                    <span class="cover-meta-value">October 2026 • Production Edition</span>
                </div>
                <div class="cover-meta-item">
                    <span class="cover-meta-label">Product Status</span>
                    <span class="cover-meta-value" style="color: #0284c7; font-weight: 700;">Engineered & Verified Application</span>
                </div>
            </div>
        </div>
        <div class="cover-footer">
            <span>CardioVisionAI Autonomous Systems Consortium</span>
            <span>Commercial Product Documentation Series • Volume 1 of 3</span>
        </div>
    </div>

    <!-- 2. TABLE OF CONTENTS -->
    <div class="toc-page">
        <div class="toc-title">Table of Contents</div>
        <div class="toc-grid">
            <div class="toc-entry">
                <span class="toc-label">1. Executive Summary & Product Mission</span>
                <span class="toc-dots"></span>
                <span class="toc-page-num">{toc_pages.get("ch_1", 3)}</span>
            </div>
            <div class="toc-entry">
                <span class="toc-label">2. CardioVisionAI RetinaScope: Integrated Hardware & AI Subsystem</span>
                <span class="toc-dots"></span>
                <span class="toc-page-num">{toc_pages.get("ch_2", 6)}</span>
            </div>
            <div class="toc-entry">
                <span class="toc-label">3. The Complete End-to-End User Journey (16-Stage Clinical Flow)</span>
                <span class="toc-dots"></span>
                <span class="toc-page-num">{toc_pages.get("ch_3", 10)}</span>
            </div>
            <div class="toc-entry">
                <span class="toc-label">4. Comprehensive Feature Catalog & Apple Bento Box Interface</span>
                <span class="toc-dots"></span>
                <span class="toc-page-num">{toc_pages.get("ch_4", 13)}</span>
            </div>
            <div class="toc-entry">
                <span class="toc-label">5. Multi-Viewport Responsive Layout Architecture</span>
                <span class="toc-dots"></span>
                <span class="toc-page-num">{toc_pages.get("ch_5", 22)}</span>
            </div>
            <div class="toc-entry">
                <span class="toc-label">6. Multidisciplinary AI Medical Advisory Council</span>
                <span class="toc-dots"></span>
                <span class="toc-page-num">{toc_pages.get("ch_6", 24)}</span>
            </div>
            <div class="toc-entry">
                <span class="toc-label">7. Edge Deployment, Privacy & Local Security</span>
                <span class="toc-dots"></span>
                <span class="toc-page-num">{toc_pages.get("ch_7", 27)}</span>
            </div>
            <div class="toc-entry">
                <span class="toc-label">8. Competitive Innovation & Value Proposition</span>
                <span class="toc-dots"></span>
                <span class="toc-page-num">{toc_pages.get("ch_8", 29)}</span>
            </div>
            <div class="toc-entry">
                <span class="toc-label">9. Competition Presentation, Live Demo Scripts & Pitch Protocol</span>
                <span class="toc-dots"></span>
                <span class="toc-page-num">{toc_pages.get("ch_9", 30)}</span>
            </div>
            <div class="toc-entry">
                <span class="toc-label">10. Comprehensive Terminology Glossary</span>
                <span class="toc-dots"></span>
                <span class="toc-page-num">{toc_pages.get("ch_10", 32)}</span>
            </div>
            <div class="toc-entry">
                <span class="toc-label">11. Modern Standard Arabic Executive Summary & Manual</span>
                <span class="toc-dots"></span>
                <span class="toc-page-num">{toc_pages.get("ch_11", 33)}</span>
            </div>
        </div>

        <div class="callout callout-info" style="margin-top: 25px;">
            <div class="callout-title">Document Scope & Empirical Boundaries</div>
            This volume serves as the complete operational manual for the <strong>CardioVisionAI</strong> platform and its integrated <strong>RetinaScope</strong> hardware subsystem. Individual model output scores presented in this guide represent continuous statistical association indicators derived from deep learning models; they are distinct from cohort-level validation AUROC metrics and do not represent calibrated 10-year longitudinal clinical probabilities.
        </div>
    </div>

    <!-- CHAPTER 1: EXECUTIVE SUMMARY & PRODUCT MISSION -->
    <div class="chapter-break">
        <h1>1. Executive Summary & Product Mission</h1>
        
        <h2>1.1 Product Mission & Vision</h2>
        <p>
            Cardiovascular diseases (CVD) remain the primary cause of global mortality, claiming an estimated 17.9 million lives annually. Traditional cardiovascular screening requires invasive blood venipuncture for lipid profiling, brachial blood pressure measurement, and access to specialized cardiology facilities. Consequently, tens of millions of high-risk individuals remain undiagnosed until acute myocardial infarction or ischemic stroke occurs.
        </p>
        <p>
            <strong>CardioVisionAI</strong> bridges this critical diagnostic gap through non-invasive <em>oculomics</em>—the science of detecting systemic physiological and cardiovascular biomarkers directly within the microvasculature of the human retina. Because the retina is the only anatomical site where the microcirculation can be non-invasively visualized in vivo, it provides a direct, accessible window into systemic vascular health.
        </p>
        <p>
            CardioVisionAI transforms non-mydriatic retinal fundus imaging into an intelligent, point-of-care cardiovascular triage platform. By pairing our handheld <strong>CardioVisionAI RetinaScope</strong> optical subsystem with an ensemble of state-of-the-art vision models and foundation Vision Transformers (RETFound ViT-Large), CardioVisionAI delivers immediate, non-invasive cardiovascular intelligence alongside comprehensive diabetic retinopathy staging.
        </p>

        <h2>1.2 Core Product Capabilities</h2>
        <p>
            The CardioVisionAI platform delivers a unified clinical experience structured around five pillars:
        </p>
        <ul>
            <li><strong>Integrated Optical Acquisition (RetinaScope):</strong> Point-of-care indirect ophthalmoscopy adapter with coaxial illumination, cross-polarization glare suppression, and zero-configuration local network sync.</li>
            <li><strong>Fail-Closed Quality Gating:</strong> Dual-stage screening combining morphological heuristics (Laplacian variance &ge; 35.0) and deep learning image quality assessment (EyeQ ConvNeXt-Tiny) to reject unreadable scans before diagnostic processing.</li>
            <li><strong>Multi-Target Retinal Staging:</strong> Multi-class ICDR Diabetic Retinopathy classification (EyePACS ConvNeXt-Tiny) coupled with fine-grained microvascular lesion segmentation (SegFormer-B0) and deep lesion detection (YOLOv11x).</li>
            <li><strong>Point-of-Care Cardiovascular Intelligence (Cardiac Risk):</strong> Direct extraction of subclinical vascular biomarkers using RETFound ViT-Large (304M parameters, natureCFP foundation) to output continuous indicators for Cardiovascular Disease (CVD), Coronary Artery Disease (CAD), and Ischemic Stroke.</li>
            <li><strong>Multidisciplinary AI Medical Advisory Council:</strong> Virtual grand rounds conference powered by Google Gemini 3.8 Flash, featuring five specialist personas (Retina, Cardiology, Internal Medicine, Pharmacotherapy, and Chief Medical Officer) conducting four structured deliberation rounds with interactive clinician inquiry.</li>
        </ul>

        <h2>1.3 Product Identity & Architecture Nomenclature</h2>
        <p>
            Throughout all product interfaces, documentation, and presentations, the system strictly adheres to the following approved brand and architecture conventions:
        </p>
        <table>
            <thead>
                <tr>
                    <th style="width: 32%;">System Element</th>
                    <th style="width: 38%;">Official Approved Identity</th>
                    <th style="width: 30%;">Operational Definition</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>Core Platform</strong></td>
                    <td><strong>CardioVisionAI</strong></td>
                    <td>AI-Powered Cardiovascular Intelligence Through Retinal Imaging.</td>
                </tr>
                <tr>
                    <td><strong>Hardware Subsystem</strong></td>
                    <td><strong>CardioVisionAI RetinaScope</strong></td>
                    <td>Integrated Retinal Imaging & AI Acquisition System.</td>
                </tr>
                <tr>
                    <td><strong>Primary AI Module</strong></td>
                    <td><strong>Cardiac Risk</strong></td>
                    <td>Displays dynamic continuous indicators for CVD, CAD, and Stroke.</td>
                </tr>
                <tr>
                    <td><strong>Ophthalmic Module</strong></td>
                    <td><strong>Retinal Assessment</strong></td>
                    <td>Diabetic Retinopathy staging (ICDR Grade 0–4) & Quality assurance.</td>
                </tr>
                <tr>
                    <td><strong>Explainability Suite</strong></td>
                    <td><strong>Retinal Visualization Suite</strong></td>
                    <td>4 synchronized views: YOLOv11x, Grad-CAM, SegFormer, Vascular.</td>
                </tr>
                <tr>
                    <td><strong>Deliberation Module</strong></td>
                    <td><strong>AI Medical Advisory Council</strong></td>
                    <td>Multidisciplinary specialist synthesis, peer debate & CMO verdict.</td>
                </tr>
            </tbody>
        </table>
    </div>

    <!-- CHAPTER 2: CARDIOVISIONAI RETINASCOPE -->
    <div class="chapter-break">
        <h1>2. CardioVisionAI RetinaScope: Integrated Hardware & AI Subsystem</h1>
        
        <h2>2.1 Subsystem Identity & Clinical Purpose</h2>
        <p>
            The <strong>CardioVisionAI RetinaScope</strong> is an essential, foundational component of the CardioVisionAI platform. Rather than treating physical image acquisition as an external dependency, CardioVisionAI integrates point-of-care optical capture directly into our software ingestion and inference pipeline.
        </p>
        <p>
            Traditional benchtop tabletop fundus cameras cost upwards of $15,000 to $40,000, weigh over 20 kilograms, and require specialized darkrooms and pharmacological pupil dilation (mydriasis). The CardioVisionAI RetinaScope solves these barriers by adapting standard indirect ophthalmoscopy optics to modern smartphone sensors, enabling rapid, non-mydriatic fundus capture at a fraction of the cost.
        </p>

        <h2>2.2 Hardware Components & Physical Assembly</h2>
        <p>
            The physical imaging configuration is built upon two precision optical components manufactured by <strong>oDocs Eye Care</strong>:
        </p>

        <div class="card" style="margin: 12px 0;">
            <div class="card-title">Hardware Component A: oDocs visoScope 2.0</div>
            <p><strong>Manufacturer:</strong> oDocs Eye Care (Official: <code>https://odocseyecare.shop/products/visoscope-2-0</code>)</p>
            <p><strong>Subsystem Role:</strong> Optical adapter chassis and universal smartphone alignment mechanism.</p>
            <ul>
                <li><strong>Optical Principle:</strong> Smartphone Indirect Ophthalmoscopy (SIO) attachment providing an advertised <strong>45-degree field of view (FOV)</strong>.</li>
                <li><strong>Structural Chassis:</strong> Manufactured via industrial Selective Laser Sintering (SLS) 3D-printing using high-durability, medical-grade Nylon polymer.</li>
                <li><strong>Smartphone Alignment:</strong> Precision universal clamping cradle accommodating modern iOS and Android smartphones, aligning the camera optical axis collinearly with the optical barrel.</li>
                <li><strong>Included Optics:</strong> The visoScope 2.0 chassis integrates a custom 20D objective condensing optic mounted within an anti-reflective baffled barrel.</li>
            </ul>
        </div>

        <div class="card" style="margin: 12px 0;">
            <div class="card-title">Hardware Component B: oDocs 20D PMMA Lens</div>
            <p><strong>Manufacturer:</strong> oDocs Eye Care (Official: <code>https://odocseyecare.shop/products/20d-lens-pmma</code>)</p>
            <p><strong>Subsystem Role:</strong> Precision optical condensing lens element for indirect fundus aerial image formation.</p>
            <ul>
                <li><strong>Optical Power:</strong> <strong>20 Diopters</strong> (Focal length: <em>f</em> = 50 mm; 3.13x linear magnification).</li>
                <li><strong>Optical Substrate:</strong> Precision optical-grade Polymethyl Methacrylate (PMMA), delivering high optical clarity, impact resistance, and lightweight portability.</li>
                <li><strong>Optical Coating:</strong> Multi-layer anti-reflective (AR) coating engineered to suppress internal reflections and minimize Purkinje corneal back-scatter.</li>
                <li><strong>Physical Form & Clarification:</strong> Sold rimless as a standalone condensing lens for indirect ophthalmoscopy, and also compatible with the custom internal retaining ring of the visoScope optical barrel.</li>
            </ul>
        </div>

        <div class="callout callout-warning">
            <div class="callout-title">Hardware Clarification & Provenance Boundaries</div>
            <strong>Component Distinction:</strong> The <em>oDocs visoScope 2.0</em> optical adapter includes an integrated 20D optic fitted inside the barrel assembly. The <em>oDocs 20D PMMA lens</em> is also available separately as a standalone condensing optic. In our workflow, both configurations function on identical indirect ophthalmoscopy optical geometry ($P = 20\text{{D}}$, $f = 50\text{{ mm}}$, $3.13\times$ linear magnification).<br><br>
            <strong>Attribution Boundaries:</strong> Physical optical elements are manufactured by <strong>oDocs Eye Care</strong>. CardioVisionAI designed, implemented, and owns the point-of-care integration, local discovery, timing-safe authentication, SHA-256 receipts, automated pre-flight quality checks (<code>fundus_prepare.py</code>), and multi-model AI inference pipeline.
        </div>

        <h2>2.3 Optical Train & Indirect Ophthalmoscopy Geometry</h2>
        <p>
            The optical geometry of the RetinaScope relies on indirect ophthalmoscopy principles to form a high-resolution aerial fundus image:
        </p>

        {get_svg_retinascope_optical_train()}

        <h2>2.4 The Eight-Stage Hardware-to-AI Acquisition Workflow</h2>
        <p>
            The CardioVisionAI RetinaScope operates through an unbroken, eight-stage acquisition-to-intelligence pipeline:
        </p>

        {get_svg_eight_stage_workflow()}

        <h2>2.5 Competition Demonstration & Acquisition Protocol</h2>
        <p>
            For live demonstrations, scientific fairs, and competition judging, the hardware acquisition workflow is demonstrated using the following verified protocol:
        </p>
        <ol>
            <li><strong>Model Eye / Phantom Setup:</strong> A calibrated ophthalmic model eye (or phantom retinal target) is positioned in a demonstration stand under dimmed ambient lighting.</li>
            <li><strong>Optical Alignment:</strong> The smartphone is secured within the visoScope universal cradle. The camera preview displays the coaxial illumination entering the model eye pupil.</li>
            <li><strong>Focal Lock:</strong> The operator adjusts the axial working distance to approximately 45–50 mm until the inverted retinal aerial image fills the 45° capture zone. Focus and exposure are locked (AE-L / AF-L).</li>
            <li><strong>Capture & Automatic Transfer:</strong> The operator triggers the capture. The image is transmitted via local Wi-Fi to the CardioVisionAI gateway, verified via SHA-256 hash, passed through <code>fundus_prepare.py</code>, and processed by the inference engine within 1.2 seconds.</li>
        </ol>
    </div>

    <!-- CHAPTER 3: USER JOURNEY -->
    <div class="chapter-break">
        <h1>3. The Complete End-to-End User Journey (16-Stage Clinical Flow)</h1>
        
        <h2>3.1 Chronological 16-Stage Clinical Workflow</h2>
        <p>
            CardioVisionAI coordinates an automated 16-stage clinical pathway from physical patient presentation to final multidisciplinary consensus:
        </p>

        <table>
            <thead>
                <tr>
                    <th style="width: 8%;">Step</th>
                    <th style="width: 26%;">Workflow Stage</th>
                    <th style="width: 36%;">User & System Interaction</th>
                    <th style="width: 30%;">Technical Subsystem Output</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>01</strong></td>
                    <td><strong>System Initialization</strong></td>
                    <td>Clinician opens CardioVisionAI interface; mDNS Bonjour service advertises edge receiver.</td>
                    <td>Landing workspace mounts; RetinaScope status pill indicates "Listening on Local LAN".</td>
                </tr>
                <tr>
                    <td><strong>02</strong></td>
                    <td><strong>RetinaScope Acquisition</strong></td>
                    <td>Operator positions RetinaScope 45–50mm from cornea; smartphone captures fundus photograph.</td>
                    <td>High-resolution fundus image captured; SHA-256 hash computed.</td>
                </tr>
                <tr>
                    <td><strong>03</strong></td>
                    <td><strong>Ingestion & Receipting</strong></td>
                    <td>Smartphone uploads image via local HTTP POST to <code>/api/retinascope/captures</code>.</td>
                    <td>Gateway issues cryptographic SHA-256 receipt; UI receives live SSE state update.</td>
                </tr>
                <tr>
                    <td><strong>04</strong></td>
                    <td><strong>Clinical Demographics (Optional)</strong></td>
                    <td>Operator inputs optional demographic covariates (e.g., Age: 58, Sex: Female).</td>
                    <td>Covariates staged for clinical comparison baseline.</td>
                </tr>
                <tr>
                    <td><strong>05</strong></td>
                    <td><strong>Trigger Intelligence Pipeline</strong></td>
                    <td>Operator clicks "Start Retinal Research Analysis" with glowing cyan button interaction.</td>
                    <td>UI transitions into high-fidelity radar scanning animation.</td>
                </tr>
                <tr>
                    <td><strong>06</strong></td>
                    <td><strong>Image Validation & ROI Crop</strong></td>
                    <td>FastAPI gateway validates JPEG headers, checks brightness, glare, and crops fundus circle.</td>
                    <td>Normalized, centered fundus ROI tensor generated (<code>fundus_prepare.py</code>).</td>
                </tr>
                <tr>
                    <td><strong>07</strong></td>
                    <td><strong>Quality Screening (EyeQ)</strong></td>
                    <td>ConvNeXt-Tiny EyeQ model evaluates image clarity against Good / Usable / Reject criteria.</td>
                    <td>Quality badge mounts in header: "Image Quality: Good".</td>
                </tr>
                <tr>
                    <td><strong>08</strong></td>
                    <td><strong>Diabetic Retinopathy Grading</strong></td>
                    <td>ConvNeXt-Tiny EyePACS network computes softmax logits across 5 DR stages.</td>
                    <td>Retinal Assessment Card displays diagnosed DR stage and confidence percentage.</td>
                </tr>
                <tr>
                    <td><strong>09</strong></td>
                    <td><strong>Cardiac Risk Inference</strong></td>
                    <td>RETFound ViT-Large LoRA foundation model computes continuous scores for CVD, CAD, and Stroke.</td>
                    <td>Cardiac Risk Card renders 3 continuous percentage indicators.</td>
                </tr>
                <tr>
                    <td><strong>10</strong></td>
                    <td><strong>YOLOv11x Lesion Detection</strong></td>
                    <td>YOLOv11x deep detector predicts bounding boxes for exudates, hemorrhages, and spots.</td>
                    <td>Lesion overlay tab displays localized bounding boxes with confidence scores.</td>
                </tr>
                <tr>
                    <td><strong>11</strong></td>
                    <td><strong>Grad-CAM Saliency Attribution</strong></td>
                    <td>ConvNeXt-Tiny backpropagates gradients through final feature stage (<code>features[-1]</code>).</td>
                    <td>Heatmap tab visualizes model attention over superotemporal arcades.</td>
                </tr>
                <tr>
                    <td><strong>12</strong></td>
                    <td><strong>SegFormer-B0 Lesion Masks</strong></td>
                    <td>SegFormer-B0 semantic segmentation network outputs pixel-level probability masks.</td>
                    <td>Mask tab overlays color-coded microaneurysms and exudate clusters.</td>
                </tr>
                <tr>
                    <td><strong>13</strong></td>
                    <td><strong>Vascular Morphometry</strong></td>
                    <td>CLAHE green-channel enhancement and Frangi filter isolate vascular caliber.</td>
                    <td>Vascular tab highlights arteriolar narrowing and branching geometry.</td>
                </tr>
                <tr>
                    <td><strong>14</strong></td>
                    <td><strong>Medical Council Deliberation</strong></td>
                    <td>Google Gemini 3.8 Flash convenes 5 specialists: Retina, Cardiology, Medicine, Pharmacotherapy, CMO.</td>
                    <td>Round 1 specialist assessments mount with detailed clinical rationale.</td>
                </tr>
                <tr>
                    <td><strong>15</strong></td>
                    <td><strong>Peer Debate & CMO Synthesis</strong></td>
                    <td>Specialists challenge cross-disciplinary findings; CMO synthesizes final verdict.</td>
                    <td>Executive CMO verdict card displays prioritized management plan.</td>
                </tr>
                <tr>
                    <td><strong>16</strong></td>
                    <td><strong>Interactive Clinician Consultation</strong></td>
                    <td>Clinician uses "Ask the Council" dialogue modal to probe specific therapeutic questions.</td>
                    <td>Specialists provide coordinated, consensus responses in real time.</td>
                </tr>
            </tbody>
        </table>
    </div>

    <!-- CHAPTER 4: PRODUCT FEATURE GALLERY -->
    <div class="chapter-break">
        <h1>4. Comprehensive Feature Catalog & Product Feature Gallery</h1>
        
        <p>
            CardioVisionAI employs an Apple-inspired Bento Box visual architecture designed for rapid clinical interpretation, maximum contrast, and zero cognitive friction. Every component is illustrated below using high-resolution captures from the live application.
        </p>

        <h2>4.1 Landing Experience & Point-of-Care Ingestion</h2>
        <div class="figure-container">
            <img class="figure-img" src="{img_landing}" alt="CardioVisionAI Clean Landing Experience">
            <div class="figure-caption">Figure 4.1: Clean Landing Experience (1440px Desktop). Features the hero introduction, live RetinaScope status pill, drag-and-drop fundus ingestion dropzone, optional demographic inputs (Age & Sex), and external AI privacy controls.</div>
        </div>

        <div class="figure-container">
            <img class="figure-img" src="{img_status}" alt="RetinaScope Hardware Connection Status Banner">
            <div class="figure-caption">Figure 4.2: RetinaScope Hardware Connection Banner. Displays local network listener status, mDNS service advertisement, and timing-safe pairing readiness.</div>
        </div>

        <h2>4.2 Primary Diagnostic Dashboard: Bento Box Architecture</h2>
        <p>
            Upon image ingestion and processing, the dashboard presents two primary Bento cards side-by-side, creating a balanced clinical presentation:
        </p>

        <div class="figure-container">
            <img class="figure-img" src="{img_card_a_norm}" alt="Bento Card A: Cardiac Risk Assessment">
            <div class="figure-caption">Figure 4.3: Bento Card A — Cardiac Risk Assessment. Displays three continuous statistical association indicators derived from RETFound ViT-Large: Cardiovascular Disease (CVD: 46.7%), Coronary Artery Disease (CAD: 41.1%), and Stroke (47.4%). These scores indicate continuous model sigmoid outputs, distinct from cohort AUROC metrics.</div>
        </div>

        <div class="figure-container">
            <img class="figure-img" src="{img_card_b_norm}" alt="Bento Card B: Retinal Assessment">
            <div class="figure-caption">Figure 4.4: Bento Card B — Retinal Assessment. Displays primary ophthalmic classification (Normal Retinal Finding, 91.1% model confidence) and image quality verification (Quality: Good).</div>
        </div>

        <div class="figure-container">
            <img class="figure-img" src="{img_conf_drawer}" alt="5-Class ICDR Confidence Breakdown">
            <div class="figure-caption">Figure 4.5: Embedded 5-Class ICDR Confidence Breakdown. Displays complete softmax probability distribution across all five diagnostic stages: Normal (91.1%), Mild, Moderate, Severe, and Proliferative DR.</div>
        </div>

        <h2>4.3 Retinal Visualization Suite: 4 Synchronized Modalities</h2>
        <p>
            The Retinal Visualization Suite provides four explainability views, allowing clinicians to inspect morphological features driving model predictions:
        </p>

        <div class="figure-container">
            <img class="figure-img" src="{img_vis_orig}" alt="Unaugmented Fundus Exposure">
            <div class="figure-caption">Figure 4.6: Reference Modality — Unaugmented Fundus Exposure. High-resolution centered fundus ROI after automated pre-flight quality filtering and glare suppression.</div>
        </div>

        <div class="figure-container">
            <img class="figure-img" src="{img_vis_gradcam_norm}" alt="ConvNeXt-Tiny Grad-CAM Saliency">
            <div class="figure-caption">Figure 4.7: Modality 1 — ConvNeXt-Tiny Grad-CAM Saliency Heatmap. Visualizes gradient backpropagation through final convolutional stage (features[-1]), highlighting model attention along vascular arcades.</div>
        </div>

        <div class="figure-container">
            <img class="figure-img" src="{img_vis_vascular}" alt="Vascular Morphometry Analysis">
            <div class="figure-caption">Figure 4.8: Modality 2 — Vascular Morphometry Analysis. Isolates retinal arteriolar and venular caliber using CLAHE green-channel contrast enhancement and Frangi vessel Hessian eigenvalues.</div>
        </div>

        <h2>4.4 Pathological Verification: Case B (Moderate NPDR with Lesions)</h2>
        <p>
            To verify model sensitivity to pathological features, Case B evaluates a patient with documented moderate diabetic retinopathy, microvascular hemorrhages, and exudates:
        </p>

        <div class="figure-container">
            <img class="figure-img" src="{img_vis_yolo}" alt="YOLOv11x Deep Lesion Detection">
            <div class="figure-caption">Figure 4.9: Modality 3 — YOLOv11x Deep Lesion Detection (Case B). Successfully identifies and localizes 12 discrete microvascular lesions with bounding boxes and confidence scores.</div>
        </div>

        <div class="figure-container">
            <img class="figure-img" src="{img_vis_segformer}" alt="SegFormer-B0 Semantic Lesion Segmentation">
            <div class="figure-caption">Figure 4.10: Modality 4 — SegFormer-B0 Semantic Lesion Segmentation (Case B). Generates pixel-level probability masks identifying retinal hemorrhages (HE) and hard exudate clusters.</div>
        </div>

        <div class="figure-container">
            <img class="figure-img" src="{img_card_b_mod}" alt="Retinal Assessment in Moderate NPDR">
            <div class="figure-caption">Figure 4.11: Retinal Assessment Card (Case B). Accurately shifts diagnosis to Moderate Non-Proliferative Diabetic Retinopathy (59.8% confidence) supported by detected microvascular lesions.</div>
        </div>

        <div class="figure-container">
            <img class="figure-img" src="{img_card_a_mod}" alt="Cardiac Risk in Pathological Retinal Case">
            <div class="figure-caption">Figure 4.12: Cardiac Risk Module (Case B). Reflects elevated microvascular burden with continuous indicators responding to microvascular remodeling.</div>
        </div>

        <h2>4.5 Structured Medical Assessment & AI Medical Advisory Council</h2>
        <div class="figure-container">
            <img class="figure-img" src="{img_med_report}" alt="Structured Medical Assessment Report">
            <div class="figure-caption">Figure 4.13: Structured Medical Assessment. Renders five formalized clinical sections: Retinal Findings, Cardiovascular Findings, Important Observations, Operational Boundaries, and Suggested Follow-up.</div>
        </div>

        <div class="figure-container">
            <img class="figure-img" src="{img_council_panel}" alt="AI Medical Advisory Council Panel">
            <div class="figure-caption">Figure 4.14: AI Medical Advisory Council Panel (Gemini 3.8 Flash). Displays convened specialist assessments, cross-specialty challenges, and the Chief Medical Officer (CMO) consensus synthesis.</div>
        </div>
    </div>

    <!-- CHAPTER 5: RESPONSIVE ARCHITECTURE -->
    <div class="chapter-break">
        <h1>5. Multi-Viewport Responsive Layout Architecture</h1>
        
        <p>
            CardioVisionAI employs a fluid responsive layout system engineered with Tailwind CSS, ensuring optimal presentation across all clinical hardware form factors:
        </p>

        <h2>5.1 Tablet / iPad Clinical Viewport (820px)</h2>
        <p>
            On tablet devices, the interface transitions into a balanced 2-column layout optimized for mobile bedside rounds:
        </p>
        <div class="figure-container">
            <img class="figure-img" src="{img_tablet}" alt="CardioVisionAI iPad / Tablet Responsive Layout">
            <div class="figure-caption">Figure 5.1: Responsive iPad / Tablet Clinical Viewport (820px). Bento cards reorganize into a dual-column layout preserving typography legibility and touch targets.</div>
        </div>

        <h2>5.2 Smartphone / Mobile Viewport (390px)</h2>
        <p>
            On mobile devices, the interface stacks into a single-column diagnostic flow:
        </p>
        <div class="figure-container">
            <img class="figure-img" src="{img_mobile}" alt="CardioVisionAI Mobile Smartphone Layout">
            <div class="figure-caption">Figure 5.2: Responsive Mobile Smartphone Layout (390px). Vertically stacked diagnostic hierarchy enabling point-of-care mobile review.</div>
        </div>
    </div>

    <!-- CHAPTER 6: MEDICAL COUNCIL -->
    <div class="chapter-break">
        <h1>6. Multidisciplinary AI Medical Advisory Council</h1>
        
        <h2>6.1 Council Architecture & Provider</h2>
        <p>
            The <strong>AI Medical Advisory Council</strong> simulates a multidisciplinary hospital case conference. Governed by <strong>Google Gemini 3.8 Flash</strong> (via <code>google.genai</code>), the council convenes five distinct specialist personas:
        </p>
        <ul>
            <li><strong>AI Ophthalmologist (Retina Specialist):</strong> Evaluates retinal quality, DR staging, lesion morphology, and Grad-CAM spatial heatmaps.</li>
            <li><strong>AI Cardiologist:</strong> Interprets RETFound cardiovascular indicators, enforcing the strict distinction between retrospective research associations and prospective clinical risk.</li>
            <li><strong>AI Internal Medicine Specialist:</strong> Synthesizes systemic patient covariates (Age, Sex), identifies missing clinical data, and evaluates potential confounders.</li>
            <li><strong>AI Clinical Pharmacist:</strong> Provides evidence-based pharmacotherapeutic context without prescribing patient-specific orders.</li>
            <li><strong>AI Chief Medical Officer (CMO Council Chair):</strong> Detects cross-specialty contradictions, challenges unsubstantiated claims, and authors the final consensus synthesis.</li>
        </ul>

        <h2>6.2 The Four Structured Deliberation Rounds</h2>
        <ol>
            <li><strong>Round 1 (Independent Assessment):</strong> Each specialist reviews case evidence in complete isolation, establishing unbiased baseline positions.</li>
            <li><strong>Round 2 (Cross-Specialty Challenges):</strong> Specialists review peer findings and raise evidence-based challenges (e.g., Cardiologist questioning systemic risk claims).</li>
            <li><strong>Round 3 (Evidence Reconciliation):</strong> Targeted specialists respond to challenges, refining their positions based on shared evidence.</li>
            <li><strong>Round 4 (CMO Executive Synthesis):</strong> The CMO synthesizes consensus agreements, documents unresolved disagreements, and outlines prioritized follow-up recommendations.</li>
        </ol>

        <h2>6.3 Interactive "Ask the Council" Dialogue</h2>
        <p>
            Clinicians can actively query the council through the embedded dialogue interface. The supervisor agent routes questions to relevant specialists and synthesizes unified clinical responses in real time.
        </p>
    </div>

    <!-- CHAPTER 7: EDGE DEPLOYMENT -->
    <div class="chapter-break">
        <h1>7. Edge Deployment, Privacy & Local Security</h1>
        
        <h2>7.1 Local Hardware Specification</h2>
        <p>
            CardioVisionAI is engineered to execute locally on consumer Apple Silicon hardware (M1/M2/M3/M4 Mac Studio or MacBook Pro with 16GB+ unified memory). Key deployment specifications:
        </p>
        <ul>
            <li><strong>Local MPS Acceleration:</strong> PyTorch models utilize Metal Performance Shaders (MPS), achieving end-to-end inference in ~1.2 seconds without discrete server GPUs.</li>
            <li><strong>Zero-Cloud Local Ingestion:</strong> Retinal images transfer over encrypted local Wi-Fi, never transiting public networks.</li>
            <li><strong>Air-Gap Capability:</strong> Core inference (EyeQ, EyePACS, SegFormer, YOLO, RETFound) executes entirely offline.</li>
            <li><strong>Strict External AI Privacy Gate:</strong> Council deliberation requires explicit clinician consent via the privacy authorization toggle. If disabled, external API calls are blocked.</li>
        </ul>
    </div>

    <!-- CHAPTER 8: COMPETITIVE VALUE -->
    <div class="chapter-break">
        <h1>8. Competitive Innovation & Value Proposition</h1>
        
        <table>
            <thead>
                <tr>
                    <th style="width: 25%;">Feature / Metric</th>
                    <th style="width: 25%;">Traditional Desktop Fundus</th>
                    <th style="width: 25%;">Basic Smartphone Adapters</th>
                    <th style="width: 25%;">CardioVisionAI + RetinaScope</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>Hardware Cost</strong></td>
                    <td>$15,000 – $40,000+</td>
                    <td>$300 – $1,200</td>
                    <td><strong>Low-Cost Point-of-Care Hardware</strong></td>
                </tr>
                <tr>
                    <td><strong>Portability</strong></td>
                    <td>Stationary table-mounted (20kg+)</td>
                    <td>Handheld (requires manual transfer)</td>
                    <td><strong>Fully Portable with Auto-Sync</strong></td>
                </tr>
                <tr>
                    <td><strong>Diagnostic Scope</strong></td>
                    <td>Eye disease only (DR/Glaucoma)</td>
                    <td>No built-in AI</td>
                    <td><strong>Dual: DR Staging + Cardiac Risk</strong></td>
                </tr>
                <tr>
                    <td><strong>Explainability</strong></td>
                    <td>None / proprietary black box</td>
                    <td>None</td>
                    <td><strong>4-Modality Visual Suite + Grad-CAM</strong></td>
                </tr>
                <tr>
                    <td><strong>Clinical Synthesis</strong></td>
                    <td>Static text report</td>
                    <td>None</td>
                    <td><strong>5-Specialist AI Medical Council</strong></td>
                </tr>
            </tbody>
        </table>
    </div>

    <!-- CHAPTER 9: COMPETITION PRESENTATION -->
    <div class="chapter-break">
        <h1>9. Competition Presentation, Live Demo Scripts & Pitch Protocol</h1>
        
        <h2>9.1 The Pitch: AI-Powered Cardiovascular Intelligence</h2>
        <p>
            CardioVisionAI presents a compelling, scientifically grounded pitch for healthcare technology competitions:
        </p>
        <div class="card">
            <div class="card-title">Executive Pitch Statement</div>
            <p>
                <em>"CardioVisionAI transforms accessible retinal imaging into an AI-powered cardiovascular intelligence platform. By coupling our handheld RetinaScope optical subsystem with foundation vision models, we empower clinicians at the point of care to detect subclinical vascular biomarkers and stage diabetic retinopathy in under two seconds—enabling timely, non-invasive risk triage where specialized cardiology infrastructure is unavailable."</em>
            </p>
        </div>

        <h2>9.2 Key Judge Questions & Authoritative Answers</h2>
        <div class="card" style="margin: 10px 0;">
            <p><strong>Q: Does CardioVisionAI diagnose heart attacks or replace clinical cardiovascular workups?</strong></p>
            <p><strong>A:</strong> No. CardioVisionAI is an assistive triage tool. It outputs continuous statistical association indicators derived from retinal microvascular features in research cohorts. It does not replace ECG, troponin testing, coronary angiography, or formal clinical risk calculators (ASCVD/Framingham). Its mission is point-of-care risk stratification to identify patients who warrant formal clinical follow-up.</p>
        </div>
        <div class="card" style="margin: 10px 0;">
            <p><strong>Q: How do you prevent errors caused by poor image quality?</strong></p>
            <p><strong>A:</strong> CardioVisionAI employs a fail-closed dual quality gate: first, <code>fundus_prepare.py</code> checks Laplacian sharpness variance (&ge; 35.0) and glare bounds; second, ConvNeXt-Tiny EyeQ evaluates image usability. Unacceptable images are rejected before diagnostic models execute.</p>
        </div>
    </div>

    <!-- CHAPTER 10: GLOSSARY -->
    <div class="chapter-break">
        <h1>10. Comprehensive Terminology Glossary</h1>
        <table>
            <thead>
                <tr>
                    <th style="width: 25%;">Term</th>
                    <th style="width: 75%;">Definition</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>Oculomics</strong></td>
                    <td>The scientific discipline of identifying systemic disease biomarkers through ophthalmic imaging.</td>
                </tr>
                <tr>
                    <td><strong>Indirect Ophthalmoscopy</strong></td>
                    <td>Optical method using a condensing lens to project an inverted aerial image of the retina.</td>
                </tr>
                <tr>
                    <td><strong>RETFound</strong></td>
                    <td>Foundation Vision Transformer (304M parameters) self-supervised on 1.6 million retinal images.</td>
                </tr>
                <tr>
                    <td><strong>Continuous Output Score</strong></td>
                    <td>The model's continuous sigmoid output (0.0–1.0) indicating statistical association, distinct from cohort AUROC.</td>
                </tr>
                <tr>
                    <td><strong>AUROC</strong></td>
                    <td>Area Under the Receiver Operating Characteristic Curve; a population-level cohort discriminative metric.</td>
                </tr>
                <tr>
                    <td><strong>Grad-CAM</strong></td>
                    <td>Gradient-weighted Class Activation Mapping; visualizes model attention through gradient backpropagation.</td>
                </tr>
                <tr>
                    <td><strong>mDNS Bonjour</strong></td>
                    <td>Multicast DNS protocol enabling zero-configuration discovery of the RetinaScope receiver on local networks.</td>
                </tr>
            </tbody>
        </table>
    </div>

    <!-- CHAPTER 11: ARABIC EXECUTIVE SUMMARY -->
    <div class="chapter-break" dir="rtl" style="text-align: right; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
        <h1 style="text-align: right;">11. الملخص التنفيذي ودليل المنتج باللغة العربية الفصحى</h1>
        <h2 style="text-align: right;">11.1 الرؤية والرسالة العلمية لنظام CardioVisionAI</h2>
        <p>
            يُعد نظام <strong>CardioVisionAI</strong> منصة متكاملة وذكية للذكاء الاصطناعي الطبي، تجمع بين التصوير العيني المباشر ونماذج الرؤية الحاسوبية المتقدمة لتقييم مؤشرات مخاطر القلب والأوعية الدموية وأمراض شبكية العين السكرية من خلال فحص قاع العين غير الجراحي.
        </p>
        <p>
            يعتمد النظام على منظومة <strong>CardioVisionAI RetinaScope</strong> كنظام فرعي أساسي ومحوري لاقتناء الصور الطبية، حيث يدمج محول التنظير غير المباشر (oDocs visoScope 2.0 مع عدسة 20D) مع المعالجة اللحظية على الأجهزة المحلية، لتقديم تقييم فوري خلال 1.2 ثانية.
        </p>
        <h2 style="text-align: right;">11.2 المكونات الرئيسية لنظام CardioVisionAI</h2>
        <ul>
            <li><strong>نظام RetinaScope:</strong> منظومة بصرية محمولة تلتقط صور قاع العين بدقة عالية وبدون الحاجة لتوسيع حدقة العين دوائياً.</li>
            <li><strong>بوابة فحص الجودة (EyeQ):</strong> نظام آلي يرفض الصور غير الواضحة لضمان سلامة التحليل التشخيصي.</li>
            <li><strong>تقييم شبكية العين السكرية:</strong> تصنيف درجات اعتلال الشبكية السكري وفق المعيار الدولي المكون من 5 فئات.</li>
            <li><strong>مؤشرات مخاطر القلب (Cardiac Risk):</strong> استخراج مؤشرات إحصائية مستمرة لأمراض القلب، والشرايين التاجية، والسكتة الدماغية باستخدام نموذج RETFound ViT-Large.</li>
            <li><strong>المجلس الطبي الاستشاري للذكاء الاصطناعي:</strong> محاكاة سريرية متعددة التخصصات مدعومة بنموذج Google Gemini 3.8 Flash لتفسير النتائج وتقديم توصيات المتابعة.</li>
        </ul>
    </div>

</body>
</html>"""
    return html

def main():
    print("=== GENERATING VOLUME 1: COMPLETE PRODUCT GUIDE (V3) ===")
    out_pdf = DOCS_DIR / "01_CardioVisionAI_Complete_Product_Guide.pdf"

    # Pass 1: Initial Render
    print("[Pass 1] Rendering initial PDF...")
    initial_html = build_product_guide_html()
    render_html_to_pdf(initial_html, out_pdf)

    # Detect exact chapter pages using pypdf
    chapter_targets = [
        ("ch_1", "1. Executive Summary & Product Mission"),
        ("ch_2", "2. CardioVisionAI RetinaScope"),
        ("ch_3", "3. The Complete End-to-End User Journey"),
        ("ch_4", "4. Comprehensive Feature Catalog"),
        ("ch_5", "5. Multi-Viewport Responsive Layout"),
        ("ch_6", "6. Multidisciplinary AI Medical Advisory Council"),
        ("ch_7", "7. Edge Deployment, Privacy & Local Security"),
        ("ch_8", "8. Competitive Innovation & Value Proposition"),
        ("ch_9", "9. Competition Presentation, Live Demo Scripts"),
        ("ch_10", "10. Comprehensive Terminology Glossary"),
        ("ch_11", "11.")
    ]
    toc_pages = find_chapter_pages(out_pdf, chapter_targets, start_page=3)
    print(f"[Pass 1] Detected TOC pages: {toc_pages}")

    # Pass 2: Final Render with Verified TOC
    print("[Pass 2] Rendering final PDF with verified Table of Contents...")
    final_html = build_product_guide_html(toc_pages)
    render_html_to_pdf(final_html, out_pdf)

    final_pages = count_pdf_pages(out_pdf)
    size_mb = out_pdf.stat().st_size / (1024 * 1024)
    print(f"[SUCCESS] Generated {out_pdf.name}: {final_pages} pages, {size_mb:.2f} MB")

if __name__ == "__main__":
    main()
