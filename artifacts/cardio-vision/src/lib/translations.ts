export type Language = "ar" | "en";

const englishStrings = {
  // General / Layout
  dir: "ltr",
  fontFamily: "Inter, sans-serif",
  appTitle: "Cardio Vision AI",
  home: "Home",

  // Hero Section
  heroTitle: "Cardio Vision AI",
  heroSubtitle: "Retinal analysis and exploratory cardiovascular associations",

  // Upload Section
  uploadTitle: "Click to upload image",
  uploadPlaceholder: "or drag & drop retinal fundus image here",
  uploadBtn: "Start Retinal Research Analysis",
  uploadLimits: "Supports JPG, PNG up to 10MB",
  uploading: "Uploading and analyzing image...",
  
  // Results Panel
  retinalAnalysis: "Retinal Analysis",
  adjustScan: "Adjust Scan 🔄",
  newScan: "New Scan 🔄",
  confidence: "Model Confidence",
  heartRisk: "Exploratory CVD Association Index",
  clinicalAnalysis: "Clinical Analysis",
  cardioLink: "Exploratory Cardiovascular Associations",
  recommendation: "Medical Recommendation",
  generatingInsights: "Generating clinical report...",
  
  // Chat Panel
  chatTitle: "Smart Medical Chat",
  chatSubtitle: "Consult the ophthalmology & cardiology expert about your case",
  chatPlaceholder: "Ask the medical assistant...",
  chatSend: "Send",
  chatWriting: "Writing...",
  chatWelcome: "Hello. I am your Cardio Vision AI consultant. How can I help you today?",
  chatDisclaimer: "Notice: This consultation is for guidance only and does not replace specialized medical advice.",

  // Live Voice Assistant
  voiceTitle: "Live Voice Assistant",
  voiceSubtitle: "Speak verbally with the virtual cardiologist",
  voiceIdle: "Click to talk",
  voiceListening: "Speak now...",
  voiceSpeaking: "Assistant speaking...",
  voiceProcessing: "Processing audio...",
  voiceReady: "Connected and ready to talk",
  
  // Toast Messages
  invalidImage: "Unsupported Image",
  invalidImageDesc: "Sorry, the uploaded image does not match retinal fundus (Fundus) criteria.",
  analysisSuccess: "Analysis completed successfully",
  checkResultsBelow: "View results below.",
  analysisFailed: "Analysis failed",
  errorTitle: "Error",
  readImageError: "Failed to read image file",
  
  // Status Indicators
  cardiacRisk: "EXPLORATORY CARDIOVASCULAR ASSOCIATIONS",
};

export const translations = {
  en: englishStrings,
  ar: englishStrings,
};
