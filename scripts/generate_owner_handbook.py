#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CardioVisionAI - Technical Owner Handbook Generator (Arabic Edition)
Produces: docs/final_documentation/03_CardioVisionAI_Engineering_AR.pdf
Reader: PROJECT OWNER — Technical & AI Engineering Lead
Focus: Complete AI Engineering & System Architecture Study Guide
       Microservices, CNN vs ViT, Dataset Engineering, 9 Models In-Depth,
       RETFound & LoRA Deep Dive, Multimodal Fusion Paradox, RetinaScope Networking,
       AI Medical Council Orchestration, Apple Silicon MPS Acceleration,
       Top 10 Technical Defense Questions & Answers, and 3/5/10 min Presentations.
STRICT: NO RAW SOURCE CODE DUMPS, NO TERMINAL COMMANDS, NO CHECKPOINT FILE PATHS,
        NO SHA-256 TABLES, NO DEBUGGING LOGS. PURE CONCEPTUAL & ARCHITECTURAL EDUCATION.
"""

import sys
import shutil
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS_DIR))

from team_education_utils import (
    WORKSPACE_DIR,
    DOCS_DIR,
    load_image_b64,
    get_arabic_shared_css,
    render_arabic_pdf,
    count_pdf_pages,
    find_arabic_chapter_pages,
    ch_m
)

def build_owner_ar_html(toc_pages: dict = None) -> str:
    if toc_pages is None:
        toc_pages = {f"ch_{i}": i * 2 for i in range(1, 11)}

    img_landing = load_image_b64("upload_patient_input.png")
    img_bento = load_image_b64("cardiac_risk_card.png")
    img_retinal = load_image_b64("retinal_assessment_card.png")
    img_yolo = load_image_b64("yolov11x_lesion_detection.png")
    img_segformer = load_image_b64("case_b_vis_segformer_masks.png")
    img_gradcam = load_image_b64("gradcam_explainability.png")
    img_council = load_image_b64("09_cmo_executive_verdict_revamped.png")

    html = f"""<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
    <meta charset="UTF-8">
    <title>CardioVisionAI — الدليل الهندسي الشامل لبنية النظام وهندسة الذكاء الاصطناعي</title>
    <style>
        {get_arabic_shared_css()}
    </style>
</head>
<body>

    <!-- غلاف الكتاب -->
    <div class="cover-page">
        <div>
            <span class="cover-badge">حقيبة التعليم ونقل المعرفة لفريق المسابقة • كتاب القيادة الهندسية والتقنية</span>
            <h1 class="cover-title">CardioVisionAI</h1>
            <div class="cover-subtitle">الدليل الهندسي الشامل لبنية النظام وهندسة الذكاء الاصطناعي</div>
            <p class="cover-desc">
                الدليل التعليمي المعماري المخصص لـ <strong>صاحب المشروع (القائد التقني وهندسة الذكاء الاصطناعي)</strong>.
                صُمم هذا الكتاب لتمكينك من استيعاب وفهم وشرح القرارات الهندسية الكبرى في المشروع دون الحاجة لفتح الأكواد البرمجية:
                بدءاً من معمارية الخدمات المصغرة، ورياضيات محولات الرؤية (<span class="en">Vision Transformers</span>) وتكييف <span class="en">LoRA</span>،
                ومروراً بالنماذج العصبونية التسعة، وهندسة الربط الشبكي مع <span class="en">RetinaScope</span>،
                وصولاً إلى أوركسترا المجلس الطبي وتسريع العتاد على معالجات <span class="en">Apple Silicon MPS</span>، والدفاع التقني الواثق والمفحم أمام لجان التحكيم.
            </p>
        </div>

        <div class="cover-meta-grid">
            <div class="cover-meta-item">
                <span class="cover-meta-label">القارئ المستهدف والمسؤولية</span>
                <span class="cover-meta-value">صاحب المشروع — القائد التقني وهندسة الذكاء الاصطناعي</span>
            </div>
            <div class="cover-meta-item">
                <span class="cover-meta-label">المجال الهندسي الأساسي</span>
                <span class="cover-meta-value">معمارية النظم وهندسة الذكاء الاصطناعي الطبي والتعلم العميق</span>
            </div>
            <div class="cover-meta-item">
                <span class="cover-meta-label">المنهجية التعليمية</span>
                <span class="cover-meta-value">تعليم معماري ومفاهيمي رصين (بدون إغراق برمجي أو سطور أوامر)</span>
            </div>
            <div class="cover-meta-item">
                <span class="cover-meta-label">بيئة تسريع العتاد</span>
                <span class="cover-meta-value"><span class="en">Apple Silicon MPS (Metal Performance Shaders)</span></span>
            </div>
            <div class="cover-meta-item">
                <span class="cover-meta-label">تاريخ الإصدار والنسخة</span>
                <span class="cover-meta-value">أكتوبر 2026 • الإصدار التعليمي النهائي</span>
            </div>
            <div class="cover-meta-item">
                <span class="cover-meta-label">الحالة التشغيلية للنظام</span>
                <span class="cover-meta-value" style="color: #0284c7;">محرك متوازي مكتمل واستجابة بصرية في 1.5–3.5 ثانية (إجمالي <10 ثوانٍ)</span>
            </div>
        </div>
    </div>

    <!-- جدول المحتويات -->
    <div class="toc-container">
        <div class="toc-title">فهرس محتويات الدليل الهندسي المعماري</div>
        
        <div class="toc-item">
            <span class="toc-item-title">الجزء الأول: أسس النظام ومعمارية الخدمات المصغرة المعزولة</span>
            <span class="toc-item-page">صفحة {toc_pages.get('ch_1', 3)}</span>
        </div>
        <div class="toc-item">
            <span class="toc-item-title">الجزء الثاني: أسس الذكاء الاصطناعي والتعلم العميق (CNNs مقابل Vision Transformers)</span>
            <span class="toc-item-page">صفحة {toc_pages.get('ch_2', 4)}</span>
        </div>
        <div class="toc-item">
            <span class="toc-item-title">الجزء الثالث: هندسة ومعالجة مجموعات البيانات الطبية وبروتوكول منع التسريب</span>
            <span class="toc-item-page">صفحة {toc_pages.get('ch_3', 6)}</span>
        </div>
        <div class="toc-item">
            <span class="toc-item-title">الجزء الرابع: المعمارية العصبونية المتعددة والنماذج التسعة بالتفصيل</span>
            <span class="toc-item-page">صفحة {toc_pages.get('ch_4', 8)}</span>
        </div>
        <div class="toc-item">
            <span class="toc-item-title">الجزء الخامس: الغوص العميق في نموذج RETFound وتكييف الرتبة المنخفضة LoRA</span>
            <span class="toc-item-page">صفحة {toc_pages.get('ch_5', 10)}</span>
        </div>
        <div class="toc-item">
            <span class="toc-item-title">الجزء السادس: الدمج متعدد الوسائط والمفارقة الهندسية وحوكمة الذكاء الاصطناعي</span>
            <span class="toc-item-page">صفحة {toc_pages.get('ch_6', 12)}</span>
        </div>
        <div class="toc-item">
            <span class="toc-item-title">الجزء السابع: هندسة الربط مع RetinaScope ونقل البيانات الآمن المقاوم لهجمات التوقيت</span>
            <span class="toc-item-page">صفحة {toc_pages.get('ch_7', 14)}</span>
        </div>
        <div class="toc-item">
            <span class="toc-item-title">الجزء الثامن: محرك أوركسترا المجلس الطبي الذكي متعدد الوكلاء (Gemini 3.8 Flash)</span>
            <span class="toc-item-page">صفحة {toc_pages.get('ch_8', 16)}</span>
        </div>
        <div class="toc-item">
            <span class="toc-item-title">الجزء التاسع: حوسبة الحافة وتسريع العتاد (Apple Silicon MPS) وأمن البيانات</span>
            <span class="toc-item-page">صفحة {toc_pages.get('ch_9', 18)}</span>
        </div>
        <div class="toc-item">
            <span class="toc-item-title">الجزء العاشر: تدريب المسابقة المعمارية للقائد التقني وبنك الأسئلة العشرة الكبرى</span>
            <span class="toc-item-page">صفحة {toc_pages.get('ch_10', 20)}</span>
        </div>
    </div>

    <!-- الجزء 1 -->
    <h1>{ch_m("ch_1")}الجزء الأول: أسس النظام ومعمارية الخدمات المصغرة المعزولة</h1>
    
    <div class="concept-box">
        <div class="concept-box-title">🏗️ الفلسفة الهندسية للنظام (Architectural Philosophy):</div>
        <p>
            بُنيت منظومة <strong>CardioVisionAI</strong> على نمط <strong>معمارية الخدمات المصغرة المعزولة والموجهة بالأحداث (<span class="en">Event-Driven Microservices Architecture</span>)</strong>.
            الهدف الهندسي الأساسي هو فصل واجهة العرض التفاعلية عن منطق التحقق والأمان، وفصل كلاهما عن محرك استنتاج الذكاء الاصطناعي الثقيل. هذا الفصل يمنح النظام استقراراً كلياً، ويمنع أي انهيار في واجهة المستخدم في حال حدوث أي خطأ في أحد النماذج، ويسمح بالاستفادة القصوى من عتاد المعالجة المتوازي.
        </p>
    </div>

    <h2>1.1 طبقات النظام الثلاث ومسؤولياتها:</h2>
    <ol>
        <li><strong>طبقة العرض والواجهة الأمامية (Frontend Tier):</strong>
            <br>• التقنيات: <span class="en">React 19, TypeScript 5.6, Tailwind CSS</span>.
            <br>• الدور: إدارة حالة التطبيق التفاعلية، وتوفير تجربة المستخدم وفق فلسفة Bento Box، واستقبال أحداث البث اللحظي عبر تقنية الأحداث المرسلة من الخادم (<span class="en">Server-Sent Events - SSE</span>) لتحديث تقدم الاستنتاج خطوة بخطوة أمام المستخدم دون إعادة تحميل الصفحة.
        </li>
        <li><strong>طبقة البوابة والتحكم (API Gateway Tier):</strong>
            <br>• التقنيات: <span class="en">Node.js, Express 5, Contract Schemas</span>.
            <br>• الدور: نقطة الدخول الآمنة الوحيدة؛ تتولى اكتشاف ملحق RetinaScope عبر الشبكة المحلية (mDNS)، والتحقق التام من صحة المدخلات وتشفيرها، وإدارة الجلسات السريرية، والتواصل مع محرك الذكاء الاصطناعي عبر بروتوكول HTTP عالي الكفاءة، مع عزل واجهة العرض عن الاتصال المباشر بنماذج بايثون.
        </li>
        <li><strong>طبقة الاستنتاج الطبي والذكاء الاصطناعي (ML Inference Service):</strong>
            <br>• التقنيات: <span class="en">Python, FastAPI, PyTorch 2.4, Torchvision, Transformers</span>.
            <br>• الدور: تحميل النماذج في ذاكرة المعالج الموحدة، وتنفيذ المعالجة البصرية المسبقة، وتشغيل النماذج بالتوازي عبر تسريع <span class="en">Apple Silicon MPS</span>، وبناء سياق المداولة السريرية للمجلس الطبي عبر استدعاء نموذج Google Gemini 3.8 Flash.
        </li>
    </ol>

    <h2>1.2 رحلة الطلب والاستجابة الشاملة (The End-to-End Request Pipeline):</h2>
    <p>
        عندما تلتقط كاميرا RetinaScope صورة لقاع العين أو يرفعها المستخدم:
        <br>1. <strong>الاستيعاب الذري:</strong> يستقبل Gateway تدفق البايتات ويكتبه في ملف مؤقت ذرّي (<span class="en">.part</span>)، ويولد بصمة SHA-256 للملف للتأكد من سلامته التامة قبل اعتماده.
        <br>2. <strong>البث المباشر (SSE):</strong> يفتح المتصفح قناة أحداث SSE تبدأ في استلام إشعارات حية: <span class="en">"Validating Quality..." -> "Running Retina Pipeline..." -> "Convening Medical Council..."</span>.
        <br>3. <strong>التحليل المتوازي:</strong> يستلم محرك FastAPI الصورة والبيانات الديموغرافية (العمر والجنس)؛ يمرر الصورة أولاً لنموذج EyeQ؛ فإذا اجتازت الجودة، يطلق في نفس اللحظة نماذج EyePACS و YOLO و SegFormer و RETFound بالتوازي على كرت MPS.
        <br>4. <strong>المداولة السريرية:</strong> تجمع مخرجات النماذج في ملف JSON سريري منظم يُرسل إلى Google Gemini لإجراء محاكاة المجلس الطبي واستخراج التقرير التوافقي الموحد.
        <br>5. <strong>الاستجابة النهائية:</strong> تُرسل حزمة البيانات المشتركة الكاملة كاستجابة JSON موحدة تعبئ بطاقات Bento Box بانسيابية تامة.
    </p>

    <div class="fig-container">
        <img class="fig-img" src="{img_landing}" alt="بوابة إدخال البيانات والواجهة التفاعلية">
        <div class="fig-caption">الشكل 1: بوابة إدخال البيانات السريرية وواجهة المستخدم التفاعلية لـ CardioVisionAI المعتمدة على تصميم Apple Bento Box</div>
    </div>

    <!-- الجزء 2 -->
    <h1>{ch_m("ch_2")}الجزء الثاني: أسس الذكاء الاصطناعي والتعلم العميق (CNNs مقابل ViTs)</h1>

    <h2>2.1 الشبكات العصبونية الالتفافية (CNNs) مقابل محولات الرؤية (Vision Transformers):</h2>
    <div class="concept-box">
        <div class="concept-box-title">🧠 المقارنة المعمارية الجوهرية التي يسأل عنها الحكام دائماً:</div>
        <p>
            تستخدم CardioVisionAI كلاً من شبكات CNN ومحولات ViT. لماذا لم نكتفِ بنوع واحد؟
        </p>
        <ul>
            <li><strong>الشبكات الالتفافية (CNNs - مثل ConvNeXt):</strong>
                <br>• <strong>آلية العمل:</strong> تعتمد على مرشحات التفافية تنزلق فوق الصورة لاستخراج ميزات مكانية موضعية (<span class="en">Local Features</span>).
                <br>• <strong>الانحياز الاستقرائي (<span class="en">Inductive Bias</span>):</strong> تمتلك افتراضاً مسبقاً قوياً بثبات الترجمة المكانية والقرب المكاني، مما يجعلها ممتازة جداً في مهام فحص الجودة الموضعية والتصنيف على مجموعات بيانات متوسطة دون الحاجة لمليارات الصور.
            </li>
            <li><strong>محولات الرؤية البصرية (Vision Transformers - مثل RETFound / ViT):</strong>
                <br>• <strong>آلية العمل:</strong> تقسم الصورة إلى رقع صغيرة (<span class="en">Patches</span> بمقاس 16x16 بكسل)، وتعامل كل رقعة كرمز (<span class="en">Token</span>)، وتطبق عليها آلية الانتباه الذاتي الشامل (<span class="en">Multi-Head Self-Attention</span>).
                <br>• <strong>حقل الرؤية الشامل (<span class="en">Global Receptive Field</span>):</strong> تستطيع ربط علاقة شريان في أقصى اليمين بآفة في أقصى اليسار في أول طبقة! تفتقر للانحياز الموضعي، لكنها تتفوق بشكل كاسح عندما تُدرب مسبقاً على ملايين الصور، لأنها تستوعب الأنماط الفسيولوجية الخفية الشاملة التي تعجز عنها شبكات CNN.
            </li>
        </ul>
    </div>

    <h2>2.2 نماذج الأساس والتعلم الذاتي غير الموجه (Foundation Models & SSL):</h2>
    <p>
        <strong>نموذج الأساس (Foundation Model):</strong> نموذج ضخم يُدرب على كميات هائلة من البيانات غير المعنونة عبر <strong>التعلم الخاضع للإشراف الذاتي (<span class="en">Self-Supervised Learning - SSL</span>)</strong> ليتعلم التمثيل البصري الأساسي للمجال، ثم يُكيف بمهام طبية متعددة.
        نموذج <strong>RETFound</strong> الذي نستخدمه بُني بتقنية المشفر التلقائي المقنع (<span class="en">Masked Autoencoder - MAE</span>): يتم إخفاء 75% من رقع صورة قاع العين عشوائياً، ويُطلب من النموذج إعادة بنائها بالكامل. هذا التدريب على 1.6 مليون صورة شبكية أجبر النموذج على فهم تشريح الأوعية والشبكية فهماً رياضياً عميقاً يفوق أي نموذج مدرب فقط على تصنيف الصور العادية.
    </p>

    <h2>2.3 دوال الخسارة والتحسين (Loss Functions & Optimization):</h2>
    <ul>
        <li><strong>خسارة الإنتروبيا الثنائية مع اللوجيتات (<span class="en">BCEWithLogitsLoss</span>):</strong> استخدمت لرؤوس التنبؤ القلبي الثلاثة (CVD, CAD, Stroke) لأن المهمة تصنيف متعدد التسميات (<span class="en">Multi-Label</span>)؛ حيث يمكن للمريض أن يكون مصاباً بالقلب والسكتة معاً دون تنافٍ. تدمج هذه الدالة حساب الـ Sigmoid مع الخسارة في خطوة واحدة لضمان الاستقرار العددي وتفادي تلاشي التدرجات.</li>
        <li><strong>خسارة دايس المتقاطعة (<span class="en">Dice Loss + Cross-Entropy</span>):</strong> استخدمت في نموذج التجزئة SegFormer؛ لأن بكسلات النزف المجهري تمثل أقل من 0.5% من مساحة الصورة، واستخدام الخسارة العادية يؤدي لتجاهل الآفات، بينما تجبر دالة Dice النموذج على التركيز على المساحات الصغيرة المتداخلة.</li>
    </ul>

    <!-- الجزء 3 -->
    <div class="page-break"></div>
    <h1>{ch_m("ch_3")}الجزء الثالث: هندسة ومعالجة مجموعات البيانات الطبية</h1>

    <h2>3.1 خطوات المعالجة المسبقة لصور قاع العين:</h2>
    <ol>
        <li><strong>اقتصاص دائرة حقل الرؤية (<span class="en">Retinal FOV Crop</span>):</strong>
            <br>صور قاع العين تأتي محاطة بإطار أسود دائري ضخم لا يحمل أي معلومة طبية. يقوم النظام عبر قناع لوني وعمليات مورفولوجية بيضاوية بعزل دائرة الشبكية واقتصاص الصندوق المحيط بها لتركيز قوة الحوسبة على نسيج الشبكية الحي.
        </li>
        <li><strong>توحيد الأبعاد والحفاظ على النسب (<span class="en">Aspect Ratio & Resizing</span>):</strong>
            <br>يمنع تشويه نسبة أبعاد الصورة في الطب؛ لذلك يتم تصغير الصورة عبر مرشحات <span class="en">Lanczos / Bilinear</span> ثم إضافة حواف سوداء متناسقة (<span class="en">Square Padding</span>) لتصبح مربعة بأبعاد تناسب مدخلات كل نموذج (مثلاً: 224x224 لـ RETFound، 320x320 لـ EyePACS، 640x640 لـ SegFormer و YOLO).
        </li>
        <li><strong>التطبيع اللوني القياسي (<span class="en">ImageNet Normalization</span>):</strong>
            <br>طرح المتوسط وقسمة الانحراف المعياري لقنوات الألوان (RGB) لتسريع تقارب أوزان الشبكة.
        </li>
    </ol>

    <h2>3.2 منع تسريب البيانات والتحقق المتقاطع الطبقي (Leakage Prevention & Cross-Validation):</h2>
    <div class="system-role-box">
        <div class="system-role-title">🔒 قاعدة الأمان الهندسي ضد تسريب البيانات (Patient-Level Split):</div>
        <p>
            من أخطر الأخطاء الشائعة في أبحاث الذكاء الاصطناعي الطبي تقسيم الصور عشوائياً؛ فإذا كان للمريض صورتان (عين يمنى وعين يسرى)، ووضعت الأولى في التدريب والثانية في الاختبار، يتعرف النموذج على المريض ويحقق دقة زائفة 99%!
            <br>في CardioVisionAI، <strong>تم التقسيم حصراً على مستوى هوية المريض (<span class="en">Patient ID Level</span>)</strong>؛ بحيث يستحيل أن تظهر أي صورة أو معلومة للمريض في التدريب والاختبار معاً.
            <br>كما اعتمدنا <strong>التحقق المتقاطع الطبقي خماسي الطيات (<span class="en">Stratified 5-Fold Cross-Validation</span>)</strong> على فوج RET-Amrita (184 مريضاً)، مما ضمن توزيع نسب الإصابة بالقلب (31.0% CVD, 21.2% CAD, 14.1% Stroke) بالتساوي التام عبر كل الطيات.
        </p>
    </div>

    <!-- الجزء 4 -->
    <div class="page-break"></div>
    <h1>{ch_m("ch_4")}الجزء الرابع: المعمارية العصبونية المتعددة والنماذج التسعة بالتفصيل</h1>

    <p>
        يعتمد CardioVisionAI على <strong>منظومة متعددة النماذج التخصصية (<span class="en">Multi-Model Ensemble</span>)</strong> تعمل بتناغم كامل. إليك التحليل المعماري المفصل لكل منها:
    </p>

    <table>
        <thead>
            <tr>
                <th>#</th>
                <th>النموذج / الخوارزمية</th>
                <th>المعمارية التقنية</th>
                <th>المعاملات (<span class="en">Params</span>)</th>
                <th>المدخلات والمخرجات</th>
                <th>الدور والوظيفة في المنظومة</th>
            </tr>
        </thead>
        <tbody>
            <tr>
                <td>1</td>
                <td><strong>EyeQ Quality Triage</strong></td>
                <td><span class="en">ConvNeXt-Tiny</span></td>
                <td>28.6 مليون</td>
                <td>صورة 256x256 -> 3 فئات (Good, Usable, Reject)</td>
                <td>بوابة فرز الجودة الطبية (AUPRC: 0.9532) لمنع دخول الصور الرديئة للاستنتاج.</td>
            </tr>
            <tr>
                <td>2</td>
                <td><strong>EyePACS DR Classifier</strong></td>
                <td><span class="en">ConvNeXt-Tiny (features[-1])</span></td>
                <td>28.6 مليون</td>
                <td>صورة 320x320 -> 5 درجات سريرية لاعتلال الشبكية</td>
                <td>تصنيف درجات اعتلال الشبكية السكري وتوفير خطاف التفسير الحراري Grad-CAM.</td>
            </tr>
            <tr>
                <td>3</td>
                <td><strong>YOLOv11x Lesion Detector</strong></td>
                <td><span class="en">YOLOv11x (Ultralytics)</span></td>
                <td>56.9 مليون</td>
                <td>صورة 640x640 -> صناديق تحديد الآفات الوعائية</td>
                <td>كشف موضعي فائق السرعة (~175 ملي ثانية) للنزوف وأمهات الدم والنضحات والسبحية الوريدية.</td>
            </tr>
            <tr>
                <td>4</td>
                <td><strong>SegFormer-B0 Segmentation</strong></td>
                <td><span class="en">Mix-Transformer Encoder + MLP</span></td>
                <td>3.7 مليون</td>
                <td>صورة 640x640 -> 4 أقنعة بكسلية (EX, SE, MA, HE)</td>
                <td>تجزئة دلالية للمساحة البكسلية الدقيقة المتضررة بالنزف (Mean IoU: 0.6214).</td>
            </tr>
            <tr>
                <td>5</td>
                <td><strong>Grad-CAM Attribution</strong></td>
                <td><span class="en">Gradient-Weighted Class Activation</span></td>
                <td>محرك تحليلي</td>
                <td>تدرجات الطبقة الالتفافية الأخيرة -> خريطة حرارية</td>
                <td>إثبات تركيز انتباه النموذج على الأقواس الوعائية والقرص البصري (لا يثبت سببية نسيجية).</td>
            </tr>
            <tr>
                <td>6</td>
                <td><strong>Clinical Head MLP</strong></td>
                <td><span class="en">Sequential MLP (Linear 3->8->16->3)</span></td>
                <td>~227 معاملاً فقط</td>
                <td>العمر والجنس فقط -> 3 درجات (CVD, CAD, Stroke)</td>
                <td>الخط الأساسي السريري غير الصوري (المقارن B) لقياس القيمة المضافة للصورة.</td>
            </tr>
            <tr>
                <td>7</td>
                <td><strong>RETFound ViT-Large LoRA</strong></td>
                <td><span class="en">ViT-L/16 + LoRA (rank=8, alpha=16)</span></td>
                <td>304.4M (136,195 مدربة ~0.045%)</td>
                <td>صورة 224x224 -> 3 درجات مستمرة (CVD, CAD, Stroke)</td>
                <td>نموذج الأساس العيني لاستخراج سمات مخاطر القلب والأوعية الدموية.</td>
            </tr>
            <tr>
                <td>8</td>
                <td><strong>Multimodal Fusion Head</strong></td>
                <td><span class="en">Feature Concat + MLP Fusion</span></td>
                <td>1.2 مليون</td>
                <td>سمات RETFound (1024) + العمر والجنس -> 3 درجات</td>
                <td>نموذج دمج الصورة بالبيانات الديموغرافية (موسوم كـ <span class="en">UNAVAILABLE</span>).</td>
            </tr>
            <tr>
                <td>9</td>
                <td><strong>توضيح تحليل الأوعية</strong></td>
                <td>معالجة صور رقمية</td>
                <td>-</td>
                <td>-</td>
                <td>نوضح أن خوارزمية Frangi غير مطبقة؛ بل يُقيم الضرر عبر SegFormer و RETFound.</td>
            </tr>
        </tbody>
    </table>

    <div class="speech-box">
        <div class="speech-title">🗣️ كيف تشرح سبب استخدام منظومة متعددة النماذج بدلاً من نموذج واحد شامل؟</div>
        <p>
            "حضرات الحكام.. في الطب الحقيقي، لا يوجد طبيب يفعل كل شيء بمفرده. إذا دربنا شبكة عصبونية واحدة لتصنيف السكري وكشف الآفات ورسم الأقنعة وتقدير مخاطر القلب، ستعاني من ظاهرة <strong>التداخل الكارثي (<span class="en">Catastrophic Interference</span>)</strong>، حيث يضعف تعلم مهمة معينة أداء مهمة أخرى.
            معماريتنا المتعددة تعتمد على مبدأ <strong>فصل المسؤوليات (<span class="en">Separation of Concerns</span>)</strong>: نموذج متخصص للجودة، وآخر للكشف بالصناديق، وثالث للتجزئة، ونموذج أساس عملاق للقلب. كل نموذج يؤدي ما يتقنه، وتعمل النماذج البصرية بالتوازي في 1.5 إلى 3.5 ثوانٍ على معالجات Apple Silicon (والمنظومة كاملة في أقل من 10 ثوانٍ)، وتتكامل مخرجاتها في مجلس طبي استشاري موحد."
        </p>
    </div>

    <div class="fig-container">
        <img class="fig-img" src="{img_yolo}" alt="كشف الآفات بنموذج YOLOv11x">
        <div class="fig-caption">الشكل 2: مخرجات كشف الآفات الوعائية المجهرية بدقة مكانية باستخدام نموذج YOLOv11x</div>
    </div>
    <div class="fig-container">
        <img class="fig-img" src="{img_segformer}" alt="تجزئة الآفات بنموذج SegFormer">
        <div class="fig-caption">الشكل 3: مخرجات التجزئة النسيجية الدقيقة للآفات عبر نموذج SegFormer-B0 وتحديد مساحات الارتشاح المجهري</div>
    </div>

    <!-- الجزء 5 -->
    <div class="page-break"></div>
    <h1>{ch_m("ch_5")}الجزء الخامس: الغوص العميق في نموذج RETFound وتكييف LoRA</h1>

    <div class="concept-box">
        <div class="concept-box-title">⚡ ما هو RETFound ولماذا هو العمود الفقري القلبي للمشروع؟</div>
        <p>
            نموذج <strong>RETFound</strong> نُشر في دورية <em>Nature</em> في سبتمبر 2023 بواسطة فريق من جامعة كوليدج لندن وجوجل ديب مايند. هو أول نموذج أساس مفتوح المصدر مدرب على 1.6 مليون صورة لشبكية العين البشرية.
            معماريته هي <strong>Vision Transformer Large (ViT-L/16)</strong>:
            <br>• يحتوي على <strong>24 كتلة محول بصري متتالية (<span class="en">Transformer Blocks</span>)</strong>.
            <br>• بُعد التضمين الخفي (<span class="en">Embedding Dimension</span>): 1024 عنصراً.
            <br>• عدد رؤوس الانتباه الذاتي: 16 رأساً في كل كتلة.
            <br>• إجمالي عدد المعاملات: 304 ملايين معامل (<span class="en">304 Million Parameters</span>).
        </p>
    </div>

    <h2>5.1 ما هو تكييف الرتبة المنخفضة (LoRA) ورياضياته؟</h2>
    <p>
        إعادة تدريب نموذج يمتلك 304 ملايين معامل على مجموعة بيانات سريرية صغيرة (184 مريضاً) يؤدي فوراً إلى <strong>فرط التخصيص الكارثي (<span class="en">Catastrophic Overfitting</span>)</strong> وفقدان النموذج لمعرفته المسبقة (النسيان الكارثي).
        الحل الهندسي العبقري كان استخدام تقنية <strong>LoRA (<span class="en">Low-Rank Adaptation</span>)</strong>:
    </p>
    <div class="system-role-box">
        <div class="system-role-title">📐 المعادلة الرياضية لـ LoRA:</div>
        <p>
            بدلاً من تعديل مصفوفة الأوزان الأصلية الضخمة <span class="math">W<sub>0</sub> &isin; &reals;<sup>d &times; k</sup></span> (وهي مجمدة تماماً)، نقوم بتحليل التغير في الوزن <span class="math">&Delta;W</span> إلى مصفوفتين صغيرتين منخفضتي الرتبة:
            <br><br>
            <span class="math" style="font-size: 11pt;">W<sub>new</sub> = W<sub>0</sub> + &Delta;W = W<sub>0</sub> + (&alpha; / r) &middot; (B &times; A)</span>
            <br><br>
            حيث:
            <br>• <span class="math">A &isin; &reals;<sup>r &times; k</sup></span> مصفوفة تضغط الأبعاد إلى رتبة منخفضة <span class="math">r = 8</span>، تبدأ بتهيئة غاوسية عشوائية.
            <br>• <span class="math">B &isin; &reals;<sup>d &times; r</sup></span> مصفوفة توسع الأبعاد مجدداً إلى <span class="math">d = 1024</span>، تبدأ بقيم صفرية (<span class="en">Zero Initialization</span>).
            <br>• <span class="math">&alpha; = 16</span> عامل التحجيم الثابت (<span class="en">Scaling Factor</span>).
        </p>
    </div>

    <h2>5.2 كيف طبقنا LoRA في CardioVisionAI؟</h2>
    <ul>
        <li>قمنا بتجميد الـ 20 كتلة الأولى بالكامل، واقتصر تكييف LoRA على <strong>الكتل الأربع الأخيرة فقط (Blocks 20 to 23)</strong> داخل مصفوفات الانتباه للاستعلام والقيمة والمفتاح (<span class="en">qkv projections</span>).</li>
        <li>أدى ذلك إلى تدريب <strong>136,195 معاملاً فقط (0.045% من إجمالي 304.4 مليون معامل)</strong> عبر مصفوفات LoRA في الكتل 20–23 ورأس التنبؤ الخطي، مع تجميد 99.955% من أوزان النموذج!</li>
        <li>أضفنا رأس تنبؤ خطي يستقبل التضمين المجمع ببعد 1024 ويخرجه إلى 3 لوجيتات مستقلة تمر عبر دالة <span class="en">Sigmoid</span> لاستخراج درجات CVD و CAD و Stroke المستمرة.</li>
    </ul>

    <div class="fig-container">
        <img class="fig-img" src="{img_gradcam}" alt="التفسير البصري عبر خريطة Grad-CAM">
        <div class="fig-caption">الشكل 4: خريطة التفسير البصري التدرجي (Grad-CAM Saliency) وتمركز تدرجات الانتباه حول الأقواس الوعائية والقرص البصري</div>
    </div>

    <!-- الجزء 6 -->
    <h1>{ch_m("ch_6")}الجزء السادس: الدمج متعدد الوسائط والمفارقة الهندسية</h1>

    <h2>6.1 البنية المعمارية للدمج (Multimodal Architecture):</h2>
    <p>
        صممنا مسار دمج هجين يجمع المعلومات البصرية والمعلومات السريرية:
        <br>1. <strong>المسار البصري:</strong> استخراج متجه السمات البصرية عالي الأبعاد (1024 بُعداً) من نموذج RETFound.
        <br>2. <strong>المسار السريري:</strong> معالجة العمر (بعد توحيده معيارياً: المتوسط 56.3 سنة والانحراف 13.3) والجنس البيولوجي عبر طبقة إسقاط MLP.
        <br>3. <strong>طبقة الدمج:</strong> دمج المتجهين بالربط المتسلسل (<span class="en">Concatenation</span>) وتمريرهما عبر طبقات MLP مدمجة مع تسوية <span class="en">Dropout = 0.3</span> ودوال تنشيط <span class="en">GELU</span>.
    </p>

    <h2>6.2 المفارقة الهندسية الموثقة بالأدلة (The Fusion Paradox):</h2>
    <div class="concept-box">
        <div class="concept-box-title">🧩 النتائج التجريبية على فوج RET-Amrita (184 مريضاً):</div>
        <p>
            عند تقييم النماذج عبر التحقق المتقاطع الطبقي خماسي الطيات، واجهنا نتيجة علمية بالغة الأهمية:
            <br>• <strong>السكتة الدماغية (Stroke):</strong> قفزت دقة التمييز AUROC من 0.5235 (للبيانات السريرية وحدها) إلى <strong>0.6760</strong> عند الدمج مع الصورة (+0.1525 زيادة تثبت القيمة البصرية المضافة).
            <br>• <strong>القلب والشرايين التاجية (CVD & CAD):</strong> تراجعت دقة الدمج (0.6397 لـ CVD و 0.6030 لـ CAD) مقارنة بالاعتماد على العمر والجنس وحدهما (التي حققت 0.7516 لـ CVD و 0.7326 لـ CAD)!
        </p>
    </div>

    <h2>6.3 قرار الحوكمة الهندسية الرصين:</h2>
    <div class="system-role-box">
        <div class="system-role-title">⚖️ لماذا وسمنا الدمج بـ UNAVAILABLE في التطبيق؟</div>
        <p>
            <strong>السبب العلمي:</strong> المتجه الصوري الضخم (1024 بُعداً) غمر وأضعف إشارة المتغيرين السريريين على عينة صغيرة الحجم (184 مريضاً)، مما ولد ضجيجاً حسابياً قلل من كفاءة التنبؤ بـ CVD و CAD.
            <br><strong>القرار الهندسي الأخلاقي:</strong> بدلاً من ادعاء دقة زائفة أو نشر ميزة غير مستقرة، اتخذنا قراراً بحجب النموذج مؤقتاً ووسمه في كود النظام وواجهته كـ <strong>UNAVAILABLE</strong> حتى يتم تدريبه على فوج مستقبلي يضم آلاف المرضى.
            <strong>هذا الموقف العلمي والأخلاقي يعكس نضجاً هندسياً فائقاً سيكسبك احترام وإعجاب لجان التحكيم!</strong>
        </p>
    </div>

    <div class="fig-container">
        <img class="fig-img" src="{img_bento}" alt="بطاقة المخاطر القلبية">
        <div class="fig-caption">الشكل 5: بطاقة المخاطر القلبية (Cardiac Risk Card) ومخرجات درجات الارتباط الوعائي المستمرة لنماذج RETFound</div>
    </div>
    <div class="fig-container">
        <img class="fig-img" src="{img_retinal}" alt="بطاقة تقييم الشبكية">
        <div class="fig-caption">الشكل 6: بطاقة تقييم الشبكية (Retinal Assessment Card) وتصنيف اعتلال السكري ICDR ومؤشرات جودة الصورة</div>
    </div>

    <!-- الجزء 7 -->
    <h1>{ch_m("ch_7")}الجزء السابع: هندسة الربط مع RetinaScope ونقل البيانات الآمن</h1>

    <h2>7.1 اكتشاف الخدمة الذاتي عبر شبكة mDNS Bonjour:</h2>
    <p>
        لضمان تشغيل فوري وسلس في العيادات دون الحاجة لإعدادات IP معقدة أو شاشات إقران بلوتوث تالفة، طورنا منظومة اكتشاف آلي عبر بروتوكول <span class="en">Multicast DNS (mDNS Bonjour)</span>:
        <br>• يعلن خادم Gateway عن وجود خدمة مخصصة بالاسم الرمزي: <span class="en">_retinascope._tcp.local</span> على المنفذ 3000.
        <br>• يلتقط المتصفح أو الجهاز هذا الإعلان عبر الشبكة المحلية اللاسلكية فور تشغيله، ويقيم اتصالاً فورياً مع الخادم دون أي تدخل يدوي.
    </p>

    <h2>7.2 المصافحة الآمنة المقاومة لهجمات التوقيت (Timing-Safe Handshake):</h2>
    <p>
        لحماية نقطة الاتصال من الاختراق أو التنصت:
        <br>• يتبادل الطرفان رمز أمان سري (<span class="en">Pre-Shared Pairing Token</span>).
        <br>• مقارنة المفتاح في خادم Node.js تتم باستخدام دالة <span class="en">crypto.timingSafeEqual</span> التي تستهلك وقتاً ثابتاً تماماً بغض النظر عن عدد الأحرف المتطابقة، مما يغلق الباب نهائياً أمام هجمات تحليل التوقيت الجانبية (<span class="en">Timing Attack Mitigation</span>).
    </p>

    <h2>7.3 الاستيعاب الذري والفحص المسبق الآلي (Atomic Ingestion & Pre-flight Gate):</h2>
    <ul>
        <li><strong>الكتابة الذرية:</strong> تُكتب بايتات الصورة القادمة في ملف مؤقت بامتداد <span class="en">.part</span>، ويُحسب تجزئة SHA-256 للملف ومقارنته بما أرسله العميل؛ وعند التأكد الكامل يُعاد تسمية الملف ذرياً إلى <span class="en">original.jpg</span> لمنع قراءة صور منقوصة أو تالفة.</li>
        <li><strong>خوارزمية fundus_prepare.py الذاتية:</strong> قبل إرسال الصورة للاستنتاج، تقوم الخوارزمية بفحص:
            <br>1. تباين حدة لابلاس (<span class="en">Laplacian Variance</span>) والتأكد من تجاوزه عتبة 35.0 (لرفض الصور الضبابية).
            <br>2. كشف الوهج وانعكاسات الإضاءة عبر فحص تشبع قنوات الألوان (رفض الوهج &gt; 60%).
            <br>3. عزل دائرة الشبكية عبر عمليات مورفولوجية بيضاوية واقتصاص الصندوق المحيط بها بدقة.
        </li>
    </ul>

    <!-- الجزء 8 -->
    <div class="page-break"></div>
    <h1>{ch_m("ch_8")}الجزء الثامن: أوركسترا المجلس الطبي الذكي والذكاء الصوتي السريري</h1>

    <div class="fig-container">
        <img class="fig-img" src="{img_council}" alt="لوحة أوركسترا المجلس الطبي وقرار رئيس الأطباء">
        <div class="fig-caption">الشكل 7: لوحة أوركسترا المجلس الطبي الذكي متعدد الوكلاء وقرار رئيس الأطباء التنفيذي (CMO Executive Verdict)</div>
    </div>

    <h2>8.1 تجميع سياق الحالة السريرية المهيكلة (Case Context Assembly):</h2>
    <p>
        المجلس الطبي ليس مجرد نموذج لغوي يطلق إجابات عشوائية؛ بل هو محرك أوركسترا منظم بدقة في بايثون:
        <br>1. يجمع المحرك كافة مخرجات النماذج المتوازية السابقة (درجات مخاطر القلب، مرحلة السكري، عدد النزوف من YOLO، مساحة التجزئة من SegFormer، وخصائص الأوعية).
        <br>2. يبني ملف حالة سريرية موحد بصيغة JSON مهيكلة يمثل الحالة الطبية الرقمية المتكاملة للمريض.
    </p>

    <h2>8.2 تكوين الشخصيات وإدارة المراحل السريرية الثماني عبر Gemini 3.8 Flash:</h2>
    <p>
        عبر استدعاء نموذج <strong>Google Gemini 3.8 Flash</strong> بواسطة حزمة <span class="en">google.genai</span>، يدير النظام آلة حالة حوارية مهيكلة في 8 مراحل إكلينيكية متتابعة بين 5 تخصصات معتمدة برمجياً:
    </p>
    <ol>
        <li><strong>ملخص الحالة والبيانات الأساسية (Case Overview):</strong> تلخيص دقيق لبيانات المريض ومؤشرات جودة الصورة والنتائج الرقمية الأولية.</li>
        <li><strong>المراجعات السريرية المستقلة (Specialist Clinical Reviews):</strong> تقييم سريري مستقل لكل تخصص على حدة (العيون، القلب، الباطنية، الصيدلة).</li>
        <li><strong>الملاحظات المحورية المشتركة (Key Observations):</strong> استخلاص المؤشرات الوعائية الجامعة بين شبكية العين والأوعية القلبية الجهازية.</li>
        <li><strong>مناظرة التحدي الأكاديمي المتبادل (Cross-Examination Debate):</strong> مناقشة علمية رصينة يتحدى فيها الاختصاصيون استنتاجات زملائهم لتمحيص الأدلة.</li>
        <li><strong>الردود العلمية وتوضيح الحجج (Rebuttals):</strong> دفاع كل اختصاصي عن تقييمه مدعوماً بالفسيولوجيا المرضية للأوعية الدموية.</li>
        <li><strong>تسوية الأدلة ومطابقة النتائج (Evidence Reconciliation):</strong> التوفيق بين الدلائل المجهرية للشبكية والمخاطر القلبية العامة.</li>
        <li><strong>الخلاصة التنفيذية لرئيس الأطباء (CMO Synthesis):</strong> قرار سريري توافقي نهائي موحد يتضمن تصنيف مستوى الخطورة وتوصيات الإحالة.</li>
        <li><strong>الاستشارة التفاعلية التكميلية (Ask the Council):</strong> واجهة ذكية تتيح للطبيب الفاحص طرح أسئلة استفسارية على المجلس وتلقي إجابات فورية عبر استدعاء موجه.</li>
    </ol>

    <h2>8.3 معمارية وهندسة الذكاء الصوتي السريري (Google Gemini 3.8 Flash TTS):</h2>
    <div class="system-role-box">
        <div class="system-role-title">🎙️ هندسة التدفق الصوتي السريري (Clinical Audio Streaming Pipeline):</div>
        <p>
            جرى دمج أحدث محرك صوتي <strong>Gemini 3.8 Flash TTS</strong> (<code>gemini-3.8-flash-tts</code>) وفق المعايير التقنية التالية:
            <br>• <strong>المعمارية الصوتية والنموذج:</strong> استدعاء <span class="en">models.generate_content</span> مع ضبط الموجه الصوتي كطبيب استشاري إكلينيكي رصين بصوت <strong>Aoede</strong>.
            <br>• <strong>مواصفات التضمين الصوتي:</strong> تدفق صوتي استوديو بدقة 24 kHz WAV بترميز PCM مباشر دون فقد، متاح باللغتين العربية والإنجليزية.
            <br>• <strong>بنية المسار البرمجي (End-to-End Pipeline):</strong> خادم Gateway يعيد توجيه طلبات الصوت عبر <code>/cardio/tts</code> إلى خدمة ML على المنفذ 8001، مع دعم التخزين المؤقت للتقرير المولد لتقليل زمن الاستجابة إلى الصفر في الاستدعاءات المتكررة.
            <br>• <strong>إدارة الحالة في الواجهة (Client-Side Audio Engine):</strong> خطاف React مخصص <code>useGeminiTTS</code> يدير دورة حياة كائن HTML5 Audio بالكامل (تشغيل، إيقاف مؤقت، استئناف، إنهاء، وتتبع زمني دقيق للمداولة).
            <br>• <strong>المرونة دون اتصال:</strong> في حال انقطاع الشبكة، يتولى المولد الحتمي توليد النص السريري البديل فورياً.
        </p>
    </div>

    <!-- الجزء 9 -->
    <div class="page-break"></div>
    <h1>{ch_m("ch_9")}الجزء التاسع: حوسبة الحافة وتسريع العتاد (Apple Silicon MPS) وأمن البيانات</h1>

    <h2>9.1 تسريع MPS على معالجات Apple Silicon (Metal Performance Shaders):</h2>
    <div class="concept-box">
        <div class="concept-box-title">🚀 لماذا تفوقت معمارية Apple Silicon M-Series في تشغيل CardioVisionAI؟</div>
        <p>
            تعتمد خوادمنا المحلية على شرائح Apple Silicon (M1/M2/M3/M4)، وتستفيد من ميزتين هندسيتين خارقتين:
        </p>
        <ul>
            <li><strong>الذاكرة الموحدة (<span class="en">Unified Memory Architecture - UMA</span>):</strong>
                <br>في الحواسيب التقليدية ذات كروت Nvidia المنفصلة، يجب نسخ الصورة من ذاكرة النظام (RAM) إلى ذاكرة الكرت (VRAM) عبر مسار PCIe البطيء. في معمارية Apple، يشترك المعالج المركزي (CPU) ومعالج الرسوميات (GPU) ومحرك الذكاء الاصطناعي (Neural Engine) في نفس مساحة الذاكرة الموحدة فائقة السرعة؛ مما يعني <strong>انعدام كلفة النسخ تماماً (<span class="en">Zero-Copy Memory Access</span>)</strong>!
            </li>
            <li><strong>محرك Metal Performance Shaders (MPS):</strong>
                <br>مكتبة تسريع مدمجة في PyTorch تحول العمليات الالتفافية والانتباه الذاتي إلى كود رسومي منخفض المستوى يُنفذ مباشرة على نوى GPU، محققة أداءً يضاهي محطات العمل الطبية مع استهلاك طاقة ضئيل للغاية (أقل من 30 واط).
            </li>
            <li><strong>استقرار الحساب بدقة float32:</strong>
                <br>ثبتنا الاستنتاج بدقة 32 بت لتفادي أخطاء الفيض العددي (<span class="en">Numerical Underflow</span>)، محققين زمناً للنماذج البصرية قدره <strong>1.5 إلى 3.5 ثوانٍ محلياً</strong>، وإجمالي تدفق المنظومة بالكامل في أقل من 10 ثوانٍ!
            </li>
        </ul>
    </div>

    <h2>9.2 الأمان والخصوصية والعزل الكامل وتقرير التدقيق الأمني (Security Audit):</h2>
    <p>
        النظام مصمم ليعمل بالكامل داخل العيادة دون الحاجة لرفع صور المرضى أو بياناتهم إلى أي سحابة خارجية؛ حيث تُشفر التقارير عند التخزين محلياً بتقنية AES-256-GCM مع رموز وصول عشوائية 256 بت.
        <br><strong>نتائج التدقيق الأمني المستقل (<span class="en">SECURITY_AUDIT.md</span>):</strong>
        <br>• مسار التشغيل والإنتاج (<span class="en">Production Runtime</span>): صفر ثغرات حرجة (Zero Critical Findings)، مع 7 ملاحظات معتدلة في حزم تابعة للمكتبات الخارجية (<span class="en">protobufjs, qs, ip-address</span>).
        <br>• أدوات التطوير والبناء الشاملة في المستودع: 118 سجلاً في حزم التطوير تم حصرها وتوثيقها بمسؤولية كاملة.
    </p>

    <!-- الجزء 10 -->
    <div class="page-break"></div>
    <h1>{ch_m("ch_10")}الجزء العاشر: تدريب المسابقة المعمارية للقائد التقني وبنك الأسئلة العشرة</h1>

    <h2>10.1 صيغ الإلقاء المعماري والتقني المعتمدة</h2>

    <div class="speech-box">
        <div class="speech-title">💻 العرض التقني المركز (3 دقائق - Technical Pitch)</div>
        <p>
            "مرحباً بحضراتكم.. بصفتي القائد التقني لمنظومة CardioVisionAI، يسعدني أن أطلعكم على البنية المعمارية المتقدمة لنظامنا.
            CardioVisionAI مبني كمنظومة خدمات مصغرة معزولة وموجهة بالأحداث تربط بين واجهة React 19، وبوابة Node.js Express 5، ومحرك استنتاج بايثون فائق السرعة مسرع عبر Apple Silicon MPS.
            <br><br>
            بدلاً من الاعتماد على نموذج أحادي هش، ابتكرنا خط أنابيب متوازي يضم 9 نماذج عصبونية متخصصة: نستخدم ConvNeXt-Tiny لفرز الجودة الطبية وتصنيف اعتلال الشبكية السكري، ونموذج YOLOv11x للكشف الطوبوغرافي عن الآفات بالصناديق، ونموذج SegFormer-B0 للتجزئة الدلالية للبكسل، وتقنية Grad-CAM لضمان التفسير البصري للقرار.
            <br><br>
            أما النواة القلبية، فتعتمد على نموذج الأساس RETFound (وهو محول رؤية عملاق ViT-L/16 يضم 304.4 ملايين معامل)، حيث قمنا بتكييفه بتقنية LoRA منخفضة الرتبة على الكتل الأربع الأخيرة (20 إلى 23) لتدريب 136,195 معاملاً فقط (0.045% من النموذج) وحمايته من فرط التخصيص. مخرجاتنا تتجمع في مجلس طبي ذكي متعدد الوكلاء مدعوم بنموذج Gemini 3.8 Flash يدير مداولة من 4 جولات.. تنهي نماذج الرؤية فحصها محلياً على Apple Silicon في غضون 1.5 إلى 3.5 ثوانٍ، وتكتمل حلقة التحليل والمداولة السريرية والصوتية بأكملها في أقل من 10 ثوانٍ وبأعلى معايير الخصوصية بالتصميم."
        </p>
    </div>

    <div class="speech-box">
        <div class="speech-title">🏆 العرض المعماري الشامل (5 دقائق - Masterclass Presentation)</div>
        <p>
            • <strong>الدقيقة 1: معمارية النظم والتدفق:</strong> شرح بنية الخدمات المصغرة الثلاث، وتدفق البايتات الذري، وتحديثات SSE اللحظية.
            <br>• <strong>الدقيقة 2: المنظومة المتعددة وتكامل النماذج:</strong> استعراض النماذج التسعة، وفلسفة الجمع بين كفاءة CNN الموضعية وقوة ViT الشاملة.
            <br>• <strong>الدقيقة 3: الغوص في RETFound و LoRA:</strong> شرح رياضيات LoRA، والكتل الأربع الأخيرة، وكيف تم حماية المعرفة التأسيسية من الانهيار.
            <br>• <strong>الدقيقة 4: هندسة العتاد وتسريع MPS:</strong> استعراض الذاكرة الموحدة Zero-Copy، واستقرار float32، وعزل البيانات الميداني.
            <br>• <strong>الدقيقة 5: أوركسترا المجلس الطبي وحوكمة البيانات:</strong> شرح ديناميكية وكلاء الذكاء الاصطناعي الخمسة، وموقفنا العلمي الرصين من الدمج متعدد الوسائط.
        </p>
    </div>

    <h2>10.2 بنك الأسئلة التقنية العشرة الكبرى وإجابات القائد التقني الحاسمة</h2>

    <div class="qa-box">
        <div class="qa-q">1. سؤال: "لماذا اخترتم RETFound بالذات بدلاً من تدريب ResNet أو EfficientNet من الصفر؟"</div>
        <div class="qa-a">
            <strong>إجابة القائد التقني:</strong> "تدريب شبكة مثل ResNet أو EfficientNet من الصفر على مجموعة بيانات طبية صغيرة (184 مريضاً) محكوم بالفشل والفرط الكارثي للتخصيص (<span class="en">Severe Overfitting</span>). نموذج RETFound هو أول نموذج أساس مدرب مسبقاً بتقنية المشفر المقنع (MAE) على 1.6 مليون صورة شبكية بشرية؛ فهو يمتلك فهماً مسبقاً عميقاً لهندسة الأوعية والشبكية. استخدامنا له كقاعدة ونقل وزنه عبر LoRA منحنا قوة استخراج سمات تماثل تدريباً على ملايين الصور، وهو ما تعجز عنه أي شبكة تقليدية تُدرب من الصفر."
        </div>
    </div>

    <div class="qa-box">
        <div class="qa-q">2. سؤال: "ما هي الميزة الحسابية لـ LoRA مقارنة بالضبط الدقيق الكامل (Full Fine-Tuning) لنموذج RETFound؟"</div>
        <div class="qa-a">
            <strong>إجابة القائد التقني:</strong> "الضبط الدقيق الكامل لـ 304 ملايين معامل على فوج صغير يؤدي لظاهرة <strong>النسيان الكارثي (<span class="en">Catastrophic Forgetting</span>)</strong>، حيث يمحو النموذج معرفته البصرية التأسيسية ليحفظ العينة الصغيرة حفظاً أعمى. عبر LoRA، جمدنا 99.955% من أوزان النموذج واستبدلنا تحديث الأوزان بمصفوفات رتبة منخفضة (<span class="math">r=8, &alpha;=16</span>) على الكتل الأربع الأخيرة (20 إلى 23) ورأس التصنيف؛ فدربنا 136,195 معاملاً فقط (0.045% من إجمالي 304.4 مليون معامل). هذا وفر استقراراً رياضياً هائلاً، وحمى التمثيل البصري التأسيسي الأصلي، وخفض استهلاك الذاكرة أثناء التدريب والاستنتاج بنسبة تفوق 70%."
        </div>
    </div>

    <div class="qa-box">
        <div class="qa-q">3. سؤال: "ما الذي تثبته خريطة Grad-CAM وما الذي لا تثبته؟"</div>
        <div class="qa-a">
            <strong>إجابة القائد التقني:</strong> "سؤال تقني في غاية العمق. تقنية Grad-CAM <strong>تثبت</strong> أين ركزت الطبقة الالتفافية الأخيرة للنموذج مكانياً لاتخاذ قراره، وتؤكد للطبيب أن القرار اعتمد على مسار الأوعية الدموية وحواف القرص البصري وليس على عيوب الإضاءة أو خلفية الصورة. لكنها <strong>لا تثبت</strong> السببية البيولوجية الحتمية ولا تحدد أي جزيء أو آفة دقيقة بالبكسل كانت مسؤولة بمفردها؛ ولهذا السبب بالذات أضفنا نموذجي YOLOv11x و SegFormer لنحصل على إثبات بكسلي وموضعي متكامل يعوض قصور Grad-CAM الفردي."
        </div>
    </div>

    <div class="qa-box">
        <div class="qa-q">4. سؤال: "لماذا لم تستخدموا نموذجاً مدمجاً متعدد الوسائط (Multimodal Fusion) في الإصدار الحالي؟"</div>
        <div class="qa-a">
            <strong>إجابة القائد التقني:</strong> "لقد بنينا نموذج الدمج ودربناه بالفعل، وأظهرت النتائج أن دمج الصورة مع العمر والجنس رفع دقة السكتة الدماغية إلى 0.6760، لكنه خفض دقة أمراض القلب والشرايين التاجية مقارنة بالعمر والجنس بمفردهما؛ لأن المتجه البصري عالي الأبعاد (1024 عنصراً) غمر الإشارة الديموغرافية البسيطة على عينة 184 مريضاً. انطلاقاً من مسؤوليتنا الأخلاقية وحوكمة الذكاء الاصطناعي الطبي، وسمنا ميزة الدمج كـ UNAVAILABLE في واجهتنا لحين إعادة تدريبها على فوج موسع بآلاف المرضى. الشفافية العلمية عندنا تسبق التسويق التجاري الزائف."
        </div>
    </div>

    <div class="qa-box">
        <div class="qa-q">5. سؤال: "كيف حققتم سرعة فائقة في تشغيل نماذج الذكاء الاصطناعي البصرية محلياً في غضون 1.5 إلى 3.5 ثوانٍ؟"</div>
        <div class="qa-a">
            <strong>إجابة القائد التقني:</strong> "عبر دمج ثلاثة حلول هندسية متقدمة: أولاً، استغلال <strong>الذاكرة الموحدة (Unified Memory)</strong> لمعالجات Apple Silicon التي تلغي كلفة نسخ البيانات بين الرامات وكارت الشاشة (Zero-Copy). ثانياً، تنفيذ النماذج في <strong>خيوط حوسبة متوازية غير متزامنة (<span class="en">Parallel Async Execution</span>)</strong> عبر محرك FastAPI و MPS GPU. ثالثاً، التحميل المسبق لجميع أوزان النماذج في الذاكرة عند تشغيل الخدمة (<span class="en">Pre-warmed Model Caching</span>) مع تثبيت الدقة float32؛ مما يجعل خط الرؤية بالكامل ينهي عمله في 1.5 إلى 3.5 ثوانٍ محلياً، وتستغرق مداولة المجلس السحابية مع الصوت 3 إلى 6 ثوانٍ إضافية مع وجود بديل محلي فوري عند انقطاع الشبكة."
        </div>
    </div>

    <div class="qa-box">
        <div class="qa-q">6. سؤال: "كيف تمنعون تسريب البيانات (Data Leakage) بين التدريب والاختبار؟"</div>
        <div class="qa-a">
            <strong>إجابة القائد التقني:</strong> "عبر تطبيق بروتوكول صارم للتقسيم على مستوى هوية المريض (<span class="en">Patient-ID Level Splitting</span>)؛ بحيث يستحيل أن تظهر عين يمنى في التدريب وعين يسرى لنفس المريض في الاختبار. كما استخدمنا التحقق المتقاطع الطبقي خماسي الطيات (Stratified 5-Fold) للحفاظ على نسب انتشار المرض متماثلة بدقة عبر كافة الطيات."
        </div>
    </div>

    <div class="qa-box">
        <div class="qa-q">7. سؤال: "كيف يعمل بروتوكول اكتشاف العتاد mDNS Bonjour مع RetinaScope؟"</div>
        <div class="qa-a">
            <strong>إجابة القائد التقني:</strong> "يعلن خادم Gateway عبر حزمة برمجية متخصصة عن خدمة شبكية مخصصة باسم _retinascope._tcp على المنفذ 3000. وعندما يدخل الجهاز على نفس الشبكة المحلية، يكتشف الخادم آلياً دون الحاجة لكتابة عناوين IP يدوياً أو إجراء إقران بلوتوث يدوي، وتتم المصافحة برمز سري يُفحص بآلية ثابتة التوقيت crypto.timingSafeEqual لمنع هجمات التوقيت الجانبية."
        </div>
    </div>

    <div class="qa-box">
        <div class="qa-q">8. سؤال: "ما هي إجراءات أمان البيانات وتشفيرها في بيئة الإنتاج؟"</div>
        <div class="qa-a">
            <strong>إجابة القائد التقني:</strong> "نطبق تشفير AES-256-GCM للتقارير السريرية المخزنة على القرص مع متجه تهيئة عشوائي 16 بايت وعلامة مصادقة تمنع التلاعب، وتوليد رمز وصول عشوائي 256 بت لكل تقرير. كما أظهر تدقيق الإنتاج pnpm audit خلو مسار التشغيل الفعلي من أي ثغرات أمنية حرجة (Zero Critical Runtime Vulnerabilities)."
        </div>
    </div>

    <div class="qa-box">
        <div class="qa-q">9. سؤال: "لماذا لم تستخدموا الدقة النصفية float16 لتسريع الاستنتاج بشكل أكبر؟"</div>
        <div class="qa-a">
            <strong>إجابة القائد التقني:</strong> "في التطبيقات الطبية الحرجة، قد يؤدي استخدام float16 إلى أخطاء فيض أو تلاشٍ عددي (Numerical Underflow) في حساب اللوجيتات والمسافات البكسلية الدقيقة، خاصة في نماذج التجزئة ومصفوفات الانتباه الذاتي. ثبتنا الدقة على float32 محققين استقراراً عددياً مطلقاً وزمن استجابة سريعاً للرؤية بلغ 1.5 إلى 3.5 ثوانٍ، وهو أكثر من كافٍ للتطبيق السريري الحي."
        </div>
    </div>

    <div class="qa-box">
        <div class="qa-q">10. سؤال: "ما هي المعمارية البرمجية التي تضمن استمرار عمل التطبيق في حال تعطل أحد النماذج؟"</div>
        <div class="qa-a">
            <strong>إجابة القائد التقني:</strong> "نعتمد مبدأ الفشل الآمن والإغلاق المحكم (Fail-Closed Architecture)؛ فكل نموذج مغلف بكتل معالجة استثناءات مستقلة، وبوابة API Gateway تفصل أخطاء المعالجة عن واجهة React. وفي حال تعطل خدمة Gemini السحابية، يتدخل مولد القواعد السريري المحلي فورياً لصياغة التقرير دون أن يشعر المستخدم بأي توقف للخدمة."
        </div>
    </div>

    <div class="takeaway-box">
        <div class="takeaway-title">🎯 خلاصة النجاح للقائد التقني:</div>
        <p>
            تذكر دائماً: أنت مهندس النظام وصاحب الرؤية المعمارية. الحكام لا يبحثون عن مبرمج يقرأ أسطر الكود؛ بل يبحثون عن <strong>مهندس معماري يدرك سبب كل اختيار تقني، ويفهم موازنات الأداء والسلامة، ويدافع بأمانة علمية رصينة عن قراراته الهندسية</strong>.
            أنت بنيت صرحاً معمارياً متقدماً ومثبتاً.. قف واشرحه بثقة القائد!
        </p>
    </div>

</body>
</html>"""
    return html

def main():
    print("=== GENERATING BOOK 3: TECHNICAL OWNER'S HANDBOOK (ARABIC) ===")
    out_pdf = DOCS_DIR / "03_CardioVisionAI_Engineering_AR.pdf"

    # Pass 1: Initial Render
    print("[Pass 1] Rendering initial Arabic PDF...")
    initial_html = build_owner_ar_html()
    render_arabic_pdf(initial_html, out_pdf, "الدليل الهندسي الشامل لبنية النظام والذكاء الاصطناعي", "صاحب المشروع — القائد التقني", keep_markers=True)

    # Detect exact chapter pages using pypdf
    chapter_keys = [f"ch_{i}" for i in range(1, 11)]
    toc_pages = find_arabic_chapter_pages(out_pdf, chapter_keys, start_page=3)
    print(f"[Pass 1] Detected TOC pages: {toc_pages}")

    # Pass 2: Final Render with Verified TOC
    print("[Pass 2] Rendering final PDF with verified Table of Contents...")
    final_html = build_owner_ar_html(toc_pages)
    render_arabic_pdf(final_html, out_pdf, "الدليل الهندسي الشامل لبنية النظام والذكاء الاصطناعي", "صاحب المشروع — القائد التقني")

    # Backward compatibility copy
    compat_copy = DOCS_DIR / "03_CardioVisionAI_Technical_Owner_Handbook.pdf"
    shutil.copy2(out_pdf, compat_copy)

    final_pages = count_pdf_pages(out_pdf)
    size_mb = out_pdf.stat().st_size / (1024 * 1024)
    print(f"[SUCCESS] Generated {out_pdf.name}: {final_pages} pages, {size_mb:.2f} MB")

if __name__ == "__main__":
    main()
