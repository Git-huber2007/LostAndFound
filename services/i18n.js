/**
 * Lightweight server-side i18n helpers for English (en), Kannada (kn), Hindi (hi), and Telugu (te).
 */
export const SUPPORTED_LOCALES = ['en', 'kn', 'hi', 'te'];

const LANGUAGE_NAMES = {
  en: 'English',
  kn: 'Kannada',
  hi: 'Hindi',
  te: 'Telugu',
};

/**
 * Normalizes an Accept-Language header or locale string to one of en | kn | hi | te.
 * @param {string | undefined | null} header
 * @returns {'en' | 'kn' | 'hi' | 'te'}
 */
export function normalizeLocale(header) {
  const raw = String(header || '').toLowerCase();
  for (const part of raw.split(',')) {
    const code = part.trim().split(';')[0].split('-')[0];
    if (SUPPORTED_LOCALES.includes(code)) {
      return /** @type {'en' | 'kn' | 'hi' | 'te'} */ (code);
    }
  }
  return 'en';
}

/**
 * Returns the human-readable English name of a supported locale.
 * @param {string} locale
 * @returns {string}
 */
export function getLanguageName(locale) {
  return LANGUAGE_NAMES[normalizeLocale(locale)] || 'English';
}

/**
 * Builds a Gemini prompt instruction to respond in the requested user language.
 * @param {string} locale
 * @returns {string}
 */
export function buildLanguageInstruction(locale) {
  const code = normalizeLocale(locale);
  if (code === 'en') return '';
  return `Write all user-facing questions, reasoning, and messages strictly in ${LANGUAGE_NAMES[code]} (${code}), using natural campus-friendly phrasing.`;
}

/**
 * Localized fallback verification question templates when Gemini is unavailable.
 * @param {string} categoryLabel
 * @param {string} locale
 * @returns {[string, string, string]}
 */
export function getLocalizedFallbackQuestions(categoryLabel, locale = 'en') {
  const code = normalizeLocale(locale);
  const templates = {
    en: [
      `What specific sticker, mark, engraving, or customization is on your ${categoryLabel}?`,
      `Can you describe any wear, damage, or unique physical detail on this ${categoryLabel}?`,
      `What extra item, text, or distinguishing feature is inside or attached to it?`,
    ],
    kn: [
      `ನಿಮ್ಮ ${categoryLabel} ಮೇಲೆ ಯಾವ ವಿಶೇಷ ಸ್ಟಿಕ್ಕರ್, ಗುರುತು ಅಥವಾ ಬದಲಾವಣೆ ಇದೆ?`,
      `ಈ ${categoryLabel} ಮೇಲಿನ ಯಾವುದೇ ಗೀರು, ಹಾನಿ ಅಥವಾ ವಿಶಿಷ್ಟ ಭೌತಿಕ ವಿವರವನ್ನು ವಿವರಿಸಬಹುದೇ?`,
      `ಇದರ ಒಳಗೆ ಅಥವಾ ಜೊತೆಗೆ ಯಾವ ಹೆಚ್ಚುವರಿ ವಸ್ತು, ಪಠ್ಯ ಅಥವಾ ಗುರುತು ಇದೆ?`,
    ],
    hi: [
      `आपके ${categoryLabel} पर कौन-सा खास स्टिकर, निशान या पहचान है?`,
      `क्या आप इस ${categoryLabel} पर किसी खरोंच, टूट-फूट या अनोखी बनावट का विवरण दे सकते हैं?`,
      `इसके अंदर या साथ में कौन-सी अतिरिक्त चीज़, लिखावट या पहचान जुड़ी है?`,
    ],
    te: [
      `మీ ${categoryLabel} పై ఏ ప్రత్యేక స్టిక్కర్, గుర్తు లేదా మార్పు ఉంది?`,
      `ఈ ${categoryLabel} పై ఉన్న ఏదైనా గీత, నష్టం లేదా ప్రత్యేక భౌతిక వివరాలను వివరించగలరా?`,
      `దీని లోపల లేదా దానికి జతచేసి ఉన్న అదనపు వస్తువు, రాత లేదా గుర్తు ఏమిటి?`,
    ],
  };
  return /** @type {[string, string, string]} */ (templates[code] || templates.en);
}

/**
 * Localized notification templates for key lifecycle milestones (with English fallback).
 * @param {'CLAIM_VERIFIED' | 'MATCH_FOUND' | 'ITEM_RECOVERED'} key
 * @param {{ title?: string, score?: number, location?: string }} vars
 * @param {string} [locale]
 * @returns {string}
 */
export function formatLocalizedNotification(key, vars = {}, locale = 'en') {
  const code = normalizeLocale(locale);
  const title = vars.title || 'your item';
  const score = vars.score ?? '';
  const location = vars.location || 'Security Desk (Main Gate)';

  const dict = {
    en: {
      CLAIM_VERIFIED: `Ownership VERIFIED for "${title}"! Choose a Security Desk handover slot to get your pickup code.`,
      MATCH_FOUND: `Match (${score}%) found for "${title}"! Review and verify ownership.`,
      ITEM_RECOVERED: `"${title}" has been safely RECOVERED at ${location}!`,
    },
    kn: {
      CLAIM_VERIFIED: `"${title}" ಮಾಲೀಕತ್ವ ದೃಢೀಕರಿಸಲಾಗಿದೆ! ಪಿಕ್ಅಪ್ ಕೋಡ್ ಪಡೆಯಲು ಸೆಕ್ಯುರಿಟಿ ಡೆಸ್ಕ್ ಸಮಯ ಆಯ್ಕೆಮಾಡಿ.`,
      MATCH_FOUND: `"${title}" ಗೆ ${score}% ಹೊಂದಾಣಿಕೆ ಕಂಡುಬಂದಿದೆ! ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಮಾಲೀಕತ್ವ ದೃಢೀಕರಿಸಿ.`,
      ITEM_RECOVERED: `"${title}" ${location} ನಲ್ಲಿ ಸುರಕ್ಷಿತವಾಗಿ ಮರಳಿ ಪಡೆಯಲಾಗಿದೆ!`,
    },
    hi: {
      CLAIM_VERIFIED: `"${title}" का स्वामित्व सत्यापित हो गया! पिकअप कोड पाने के लिए सिक्योरिटी डेस्क स्लॉट चुनें।`,
      MATCH_FOUND: `"${title}" के लिए ${score}% मिलान मिला है! जाँच करें और स्वामित्व सत्यापित करें।`,
      ITEM_RECOVERED: `"${title}" ${location} पर सुरक्षित रूप से वापस मिल गया है!`,
    },
    te: {
      CLAIM_VERIFIED: `"${title}" యాజమాన్యం ధృవీకరించబడింది! పికప్ కోడ్ పొందడానికి సెక్యూరిటీ డెస్క్ సమయాన్ని ఎంచుకోండి.`,
      MATCH_FOUND: `"${title}" కు ${score}% మ్యాచ్ దొరికింది! పరిశీలించి యాజమాన్యాన్ని ధృవీకరించండి.`,
      ITEM_RECOVERED: `"${title}" ${location} వద్ద సురక్షితంగా తిరిగి పొందబడింది!`,
    },
  };

  return dict[code]?.[key] || dict.en[key] || '';
}
