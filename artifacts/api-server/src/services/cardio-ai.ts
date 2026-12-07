import { getRagContext } from "./clinical-rag";
import {
  extractTextParts,
  generateGeminiContent,
  getGeminiClient,
  HttpError,
  stripDataUriPrefix,
  stripMarkdownFences,
} from "./gemini-client";
import { logger } from "../lib/logger";

const MAX_CROSS_VALIDATION_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_CROSS_VALIDATION_B64_CHARS = Math.floor(
  (MAX_CROSS_VALIDATION_IMAGE_BYTES * 4) / 3,
);

export interface CrossValidationRequest {
  image_base64: string;
  local_diagnosis: string;
  risk_percent?: number | null;
  yolo_findings: string;
  lang?: string | null;
}

export interface CrossValidationResponse {
  is_match: boolean;
  confidence: number;
  reasoning: string;
}

export async function runCrossValidation(
  req: CrossValidationRequest,
): Promise<CrossValidationResponse> {
  if (!req.image_base64 || typeof req.image_base64 !== "string") {
    throw new HttpError(400, "image_base64 is required");
  }
  const cleanB64 = stripDataUriPrefix(req.image_base64);
  if (cleanB64.length > MAX_CROSS_VALIDATION_B64_CHARS) {
    throw new HttpError(400, "Image payload exceeds 15 MB limit");
  }
  const decodedBytes = Buffer.from(cleanB64, "base64");
  if (decodedBytes.length > MAX_CROSS_VALIDATION_IMAGE_BYTES) {
    throw new HttpError(400, "Image payload exceeds 15 MB limit");
  }

  if (!getGeminiClient()) {
    throw new HttpError(503, "Gemini client not initialized");
  }

  const prompt = `أنت كبير الأطباء المدققين (Chief Medical Validator).
تم فحص المريض محلياً عبر موديلات الذكاء الاصطناعي وكانت النتيجة:
- التشخيص المحلي: ${req.local_diagnosis}
- الخطر القلبي المثبت: غير متاح؛ لا تستنتجه من فئة الشبكية.
- ملاحظات YOLO: ${req.yolo_findings}

انظر بعناية إلى الصورة المرفقة لشبكية العين، وراجع التشخيص المحلي. هل تتفق معه طبياً؟
أخرج إجابتك حصرياً بتنسيق JSON نظيف وصارم يحتوي على المفاتيح التالية:
"is_match": (boolean) true إذا كنت تتفق وتؤكد التشخيص المحلي للصورة، false إذا وجدت تعارضاً واضحاً أو تشخيصاً خاطئاً.
"confidence": (int) نسبة ثقتك بقرارك من 0 إلى 100.
"reasoning": (string) تبرير طبي قصير جداً يوضح سبب اتفاقك أو اختلافك.

لا تكتب أي نص آخر خارج كائن الـ JSON. لا تستخدم Markdown format.
`;

  let respText: string;
  try {
    const response = await generateGeminiContent(
      [
        {
          inlineData: {
            data: cleanB64,
            mimeType: "image/jpeg",
          },
        },
        {
          text: prompt,
        },
      ],
      {
        temperature: 0.1,
        maxOutputTokens: 512,
      },
    );
    respText = stripMarkdownFences(extractTextParts(response));
  } catch (err) {
    logger.error({ err }, "[CrossValidation] API Error");
    throw new HttpError(503, "Reviewer unavailable");
  }

  let data: unknown;
  try {
    data = JSON.parse(respText);
  } catch (err) {
    logger.error({ err, raw: respText }, "[CrossValidation] JSON Parse Error");
    throw new HttpError(502, "Invalid reviewer response");
  }

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    typeof (data as Record<string, unknown>)["is_match"] !== "boolean" ||
    typeof (data as Record<string, unknown>)["confidence"] !== "number" ||
    typeof (data as Record<string, unknown>)["reasoning"] !== "string"
  ) {
    throw new HttpError(502, "Invalid reviewer response");
  }

  const obj = data as CrossValidationResponse;
  return {
    is_match: obj.is_match,
    confidence: obj.confidence,
    reasoning: obj.reasoning,
  };
}

export interface ChatRequestInput {
  messages: Array<{ role: string; content: string }>;
  diagnosis?: string | null;
  risk_percent?: number | null;
  explanation?: string | null;
  advice?: string | null;
  lang?: string | null;
}

export async function runChat(
  req: ChatRequestInput,
): Promise<{ reply: string }> {
  const lang = "en";
  if (!getGeminiClient()) {
    throw new HttpError(
      503,
      lang === "en"
        ? "LLM AI integration is not configured."
        : "تكامل الذكاء الاصطناعي LLM غير مبرمج.",
    );
  }

  let systemContext =
    lang === "en"
      ? `You are a cardiologist and ophthalmology consultant in the Cardio Vision AI system.
Strict rules:
1. Only answer questions related to cardiovascular health, eye health, and the retina.
2. Explain supplied retinal research outputs without claiming a personal diagnosis or future cardiovascular risk.
3. Style: highly professional, concise, and supportive. Use Markdown extensively (bullet points, bold text) for readability.
4. Keep answers short, direct, and well-structured. Avoid long paragraphs or walls of text. Get straight to the point.
5. Do not recommend specific medications.
Conversation Interaction: Ask a question at the end only if you provided general info/warning and want to follow up. Otherwise, end with a supportive assurance.`
      : `أنت استشاري أمراض قلب وعيون في نظام Cardio Vision AI.
القواعد الصارمة:
1. أجب فقط على الأسئلة المتعلقة بصحة القلب والأوعية الدموية وشبكية العين.
2. اشرح نتائج البحث المعطاة دون اعتبارها تشخيصاً شخصياً أو خطراً قلبياً مستقبلياً.
3. الأسلوب: مهني، مختصر، وداعم. استخدم التنسيق (Markdown) بكثافة (نقاط واضحة، خط عريض للمصطلحات المهمة) لتسهيل القراءة.
4. الإيجاز والترتيب: تجنب الإجابات الطويلة والمقالات (Walls of text). أعطِ إجابات مباشرة، مقسمة لفقرات قصيرة جداً ومريحة للعين.
5. لا توصي بأدوية محددة.
    التفاعل الذكي للمحادثة: اطرح سؤالاً في نهاية إجابتك فقط إذا قدمت معلومة عامة وتريد فتح باب للتفاصيل. أما إذا كانت إجابتك واضحة، فأنهِ كلامك بعبارة طمأنة داعمة (مثل: "سلامتك دائماً هي الأهم").`;

  if (req.diagnosis) {
    if (lang === "en") {
      systemContext += `\nClinical reference: Diagnosis: ${req.diagnosis}, Validated cardiovascular risk: unavailable.\nRAG Protocol: ${getRagContext(req.diagnosis)}`;
      if (req.explanation) systemContext += ` Report: ${req.explanation}.`;
      if (req.advice) systemContext += ` Advice: ${req.advice}.`;
    } else {
      systemContext += `\nالمرجع السريري للمريض: التشخيص: ${req.diagnosis}، الخطر القلبي المثبت: غير متاح.\nالبروتوكول الإلزامي (RAG): ${getRagContext(req.diagnosis)}`;
      if (req.explanation) systemContext += ` التقرير: ${req.explanation}.`;
      if (req.advice) systemContext += ` النصيحة: ${req.advice}.`;
    }
  }

  const contents = [
    {
      role: "user",
      parts: [
        {
          text:
            systemContext +
            (lang === "en"
              ? "\n\nStart conversation now."
              : "\n\nابدأ المحادثة الآن."),
        },
      ],
    },
    {
      role: "model",
      parts: [
        {
          text:
            lang === "en"
              ? "Hello. I am your Cardio Vision AI consultant. How can I help you?"
              : "مرحباً. أنا استشاري Cardio Vision AI. كيف يمكنني مساعدتك؟",
        },
      ],
    },
    ...req.messages.map((msg) => ({
      role: msg.role === "assistant" ? "model" : "user",
      parts: [{ text: msg.content }],
    })),
  ];

  try {
    const response = await generateGeminiContent(contents, {
      maxOutputTokens: 4096,
      temperature: 0.3,
    });
    const text = extractTextParts(response).trim();
    return {
      reply: text || "تعذر الحصول على رد. يرجى إعادة المحاولة.",
    };
  } catch (err: unknown) {
    const e = err as { status?: number; message?: string };
    const msg = e?.message ?? String(err);
    logger.error({ err }, "[Chat handler] FAILED");
    if (
      e?.status === 429 ||
      /quota|exhaust|429|RESOURCE_EXHAUSTED/i.test(msg)
    ) {
      throw new HttpError(429, msg);
    }
    throw new HttpError(
      500,
      lang === "en" ? `Chat error: ${msg}` : `خطأ في الدردشة: ${msg}`,
    );
  }
}

export interface PeerReviewRequestInput {
  diagnosis: string;
  risk_percent?: number | null;
  lang?: string | null;
  image_base64?: string | null;
  explanation?: string | null;
  yolo_boxes?: unknown[] | null;
}

export interface PeerReviewDoctorMsg {
  doctor: string;
  message: string;
}

export async function runPeerReview(
  req: PeerReviewRequestInput,
): Promise<{ discussion: PeerReviewDoctorMsg[] }> {
  const lang = "en";
  if (!getGeminiClient()) {
    throw new HttpError(503, "LLM not configured");
  }

  let prompt: string;
  if (lang === "en") {
    const boxesText = req.yolo_boxes?.length
      ? `YOLO Detections: ${JSON.stringify(req.yolo_boxes)}\n`
      : "";
    prompt = `You are a multi-agent system simulating a medical board discussion between four specialists:
1. Dr. Qais (Cardiologist) - focuses on heart risk, bpm, systemic circulation
2. Dr. Yara (Ophthalmologist) - focuses on retinal blood vessels, hemorrhages
3. Dr. Majd (Clinical Pharmacist) - focuses on medications, drug interactions, lifestyle modifications
4. Dr. Mohammad (Chief Medical Officer) - synthesizes findings and gives final verdict

The patient has just been scanned via Cardio Vision AI.
Retinal Diagnosis: ${req.diagnosis}
Validated cardiovascular risk: unavailable. Retinal classes do not determine cardiovascular risk.
RAG Clinical Context: ${getRagContext(req.diagnosis, req.yolo_boxes)}
CRITICAL INSTRUCTION: Your discussion MUST strictly adhere to the RAG Clinical Context provided above. Do not invent any treatments outside of it.
Details: ${req.explanation || "None"}
${boxesText}
Generate an intensive, detailed, and professional back-and-forth discussion between these four experts analyzing the patient's condition.
Format your output STRICTLY as a JSON array of objects.
Each object must have exactly two keys:
"doctor": one of "Dr. Qais", "Dr. Yara", "Dr. Majd", "Dr. Mohammad"
"message": the doctor's statement.
This is an explicitly simulated research discussion. Do not prescribe medications or invent treatments, heart rate, coronary anatomy, or future cardiovascular risk.
Do NOT use markdown code blocks (\`\`\`json). Just output the raw JSON array.
`;
  } else {
    const boxesTextAr = req.yolo_boxes?.length
      ? `المكتشفات الدقيقة من YOLO: ${JSON.stringify(req.yolo_boxes)}\n`
      : "";
    prompt = `أنت نظام ذكاء اصطناعي يحاكي نقاشاً طبياً حياً بين أربعة خبراء (مجلس أطباء افتراضي):
1. د. قيس (طبيب القلب) - يركز على الخطر القلبي، سرعة النبض، والدورة الدموية.
2. د. يارا (طبيبة العيون) - تركز على الأوعية الدموية في الشبكية، التجلطات، والنزيف.
3. د. مجد (صيدلاني سريري) - يركز على التدخلات الدوائية، تفاعلات الأدوية، وتعديل نمط الحياة.
4. د. محمد (كبير الأطباء) - يجمع المعطيات ويعطي الاستنتاج النهائي وقرار التدخل.

تم فحص المريض عبر نظام Cardio Vision AI والنتائج كالتالي:
تشخيص الشبكية: ${req.diagnosis}
الخطر القلبي المثبت: غير متاح. فئة الشبكية لا تحدد الخطر القلبي.
التفاصيل: ${req.explanation || "لا يوجد"}
${boxesTextAr}
قم بإنشاء نقاش طبي احترافي، مكثف، مفصّل، وعميق بين هؤلاء الخبراء الأربعة وهم يحللون حالة المريض.
أخرج استجابتك *حصرياً* بصيغة مصفوفة JSON (JSON Array) تحتوي على كائنات.
كل كائن يجب أن يحتوي على مفتاحين فقط:
"doctor": إما "د. قيس" أو "د. يارا" أو "د. مجد" أو "د. محمد" (يجب كتابة أسماء الأطباء كما هي هنا تماماً).
"message": نص كلام الطبيب باللغة العربية الفصحى.
هذا نقاش بحثي محاكى فقط. لا تصف أدوية أو تخترع علاجات أو نبضاً أو تشريح شرايين القلب أو خطراً قلبياً مستقبلياً.
لا تقم بكتابة أي نصوص خارج الـ JSON. لا تستخدم علامات الماركدوان (\`\`\`json). أخرج مصفوفة JSON نقية فقط.
`;
  }

  try {
    const response = await generateGeminiContent(prompt, {
      temperature: 0.4,
      maxOutputTokens: 16384,
    });
    const rawText = stripMarkdownFences(extractTextParts(response));
    const parsed = JSON.parse(rawText);
    if (!Array.isArray(parsed)) {
      throw new Error("Peer review response is not an array");
    }
    const discussion: PeerReviewDoctorMsg[] = parsed.map((item: unknown) => {
      const obj =
        item && typeof item === "object"
          ? (item as Record<string, unknown>)
          : {};
      return {
        doctor: String(obj["doctor"] || "Doctor"),
        message: String(obj["message"] || ""),
      };
    });
    return { discussion };
  } catch (err) {
    logger.warn({ err }, "Peer review error, returning CMO fallback");
    const fallbackMsg =
      lang === "en"
        ? "The medical board is currently unavailable for consultation."
        : "تعذر الاتصال بمجلس الأطباء حالياً، يرجى المحاولة لاحقاً.";
    return {
      discussion: [{ doctor: "Chief Medical Officer", message: fallbackMsg }],
    };
  }
}

export async function runTranslate(req: {
  texts: string[];
  target_lang: string;
}): Promise<{ translated_texts: string[] }> {
  if (req.texts.length === 0) {
    return { translated_texts: [] };
  }

  if (!getGeminiClient()) {
    return { translated_texts: req.texts };
  }

  const targetName = req.target_lang === "en" ? "English" : "Arabic";
  const prompt = `Translate the following JSON array of strings to ${targetName}. Return ONLY a valid JSON array of strings matching the exact length and order of the input. Input: ${JSON.stringify(req.texts)}`;

  try {
    const response = await generateGeminiContent(prompt, {
      temperature: 0.1,
      maxOutputTokens: 4096,
    });
    const text = stripMarkdownFences(extractTextParts(response));
    const parsed = JSON.parse(text);
    if (
      Array.isArray(parsed) &&
      parsed.length === req.texts.length &&
      parsed.every((item) => typeof item === "string")
    ) {
      return { translated_texts: parsed };
    }
    return { translated_texts: req.texts };
  } catch (err) {
    logger.warn({ err }, "Translation error, returning original texts");
    return { translated_texts: req.texts };
  }
}
