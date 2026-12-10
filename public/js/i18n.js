/**
 * Lightweight frontend i18n dictionary (en, kn, hi, te) persisted in localStorage.
 */
const STORAGE_KEY = 'findit_locale';

export const LOCALES = [
  { code: 'en', label: 'EN', speechLang: 'en-IN' },
  { code: 'kn', label: 'ಕನ್ನಡ', speechLang: 'kn-IN' },
  { code: 'hi', label: 'हिन्दी', speechLang: 'hi-IN' },
  { code: 'te', label: 'తెలుగు', speechLang: 'te-IN' },
];

const DICT = {
  en: {
    'nav.home': 'Desk',
    'nav.browse': 'Open cases',
    'nav.reportLost': 'Report lost',
    'nav.reportFound': 'Report found',
    'nav.myCases': 'My cases',
    'nav.kiosk': 'QR Kiosk',
    'nav.admin': 'Security desk',
    'nav.signIn': 'Sign in',
    'nav.notifications': 'Notifications',
    'nav.viewAll': 'View all',
    'form.title': 'Short title',
    'form.category': 'Category',
    'form.description': 'Public description',
    'form.voiceInput': 'Voice input',
    'form.listening': 'Listening…',
    'form.zone': 'Campus zone',
    'form.continue': 'Continue',
    'form.back': 'Back',
    'form.cancel': 'Cancel',
    'form.submit': 'File the report',
  },
  kn: {
    'nav.home': 'ಡೆಸ್ಕ್',
    'nav.browse': 'ತೆರೆದ ಪ್ರಕರಣಗಳು',
    'nav.reportLost': 'ಕಳೆದ ವಸ್ತು ವರದಿ',
    'nav.reportFound': 'ಸಿಕ್ಕ ವಸ್ತು ವರದಿ',
    'nav.myCases': 'ನನ್ನ ಪ್ರಕರಣಗಳು',
    'nav.kiosk': 'QR ಕಿಯೋಸ್ಕ್',
    'nav.admin': 'ಭದ್ರತಾ ಡೆಸ್ಕ್',
    'nav.signIn': 'ಸೈನ್ ಇನ್',
    'nav.notifications': 'ಸೂಚನೆಗಳು',
    'nav.viewAll': 'ಎಲ್ಲಾ ನೋಡಿ',
    'form.title': 'ಸಂಕ್ಷಿಪ್ತ ಶೀರ್ಷಿಕೆ',
    'form.category': 'ವರ್ಗ',
    'form.description': 'ಸಾರ್ವಜನಿಕ ವಿವರಣೆ',
    'form.voiceInput': 'ಧ್ವನಿ ಇನ್‌ಪುಟ್',
    'form.listening': 'ಕೇಳುತ್ತಿದೆ…',
    'form.zone': 'ಕ್ಯಾಂಪಸ್ ವಲಯ',
    'form.continue': 'ಮುಂದುವರಿಸಿ',
    'form.back': 'ಹಿಂದೆ',
    'form.cancel': 'ರದ್ದುಮಾಡಿ',
    'form.submit': 'ವರದಿ ಸಲ್ಲಿಸಿ',
  },
  hi: {
    'nav.home': 'डेस्क',
    'nav.browse': 'खुले मामले',
    'nav.reportLost': 'खोया सामान रिपोर्ट',
    'nav.reportFound': 'मिला सामान रिपोर्ट',
    'nav.myCases': 'मेरे मामले',
    'nav.kiosk': 'QR कियोस्क',
    'nav.admin': 'सुरक्षा डेस्क',
    'nav.signIn': 'साइन इन',
    'nav.notifications': 'सूचनाएँ',
    'nav.viewAll': 'सभी देखें',
    'form.title': 'संक्षिप्त शीर्षक',
    'form.category': 'श्रेणी',
    'form.description': 'सार्वजनिक विवरण',
    'form.voiceInput': 'आवाज़ इनपुट',
    'form.listening': 'सुन रहा है…',
    'form.zone': 'कैंपस ज़ोन',
    'form.continue': 'आगे बढ़ें',
    'form.back': 'पीछे',
    'form.cancel': 'रद्द करें',
    'form.submit': 'रिपोर्ट दर्ज करें',
  },
  te: {
    'nav.home': 'డెస్క్',
    'nav.browse': 'ఓపెన్ కేసులు',
    'nav.reportLost': 'పోయిన వస్తువు నివేదిక',
    'nav.reportFound': 'దొరికిన వస్తువు నివేదిక',
    'nav.myCases': 'నా కేసులు',
    'nav.kiosk': 'QR కియోస్క్',
    'nav.admin': 'సెక్యూరిటీ డెస్క్',
    'nav.signIn': 'సైన్ ఇన్',
    'nav.notifications': 'నోటిఫికేషన్లు',
    'nav.viewAll': 'అన్నీ చూడండి',
    'form.title': 'చిన్న శీర్షిక',
    'form.category': 'వర్గం',
    'form.description': 'పబ్లిక్ వివరణ',
    'form.voiceInput': 'వాయిస్ ఇన్‌పుట్',
    'form.listening': 'వింటోంది…',
    'form.zone': 'క్యాంపస్ జోన్',
    'form.continue': 'కొనసాగించు',
    'form.back': 'వెనుకకు',
    'form.cancel': 'రద్దు చేయండి',
    'form.submit': 'నివేదిక సమర్పించండి',
  },
};

/**
 * Returns the active UI locale ('en' | 'kn' | 'hi' | 'te').
 * @returns {string}
 */
export function getLocale() {
  const saved = localStorage.getItem(STORAGE_KEY) || 'en';
  return DICT[saved] ? saved : 'en';
}

/**
 * Persists the selected locale and updates <html lang>.
 * @param {string} code
 */
export function setLocale(code) {
  const valid = DICT[code] ? code : 'en';
  localStorage.setItem(STORAGE_KEY, valid);
  document.documentElement.lang = valid;
}

/**
 * Returns the BCP-47 speech recognition locale for the active language.
 * @returns {string}
 */
export function getSpeechLocale() {
  const code = getLocale();
  return LOCALES.find((l) => l.code === code)?.speechLang || 'en-IN';
}

/**
 * Translates a UI key in the active locale with automatic English fallback.
 * @param {string} key
 * @returns {string}
 */
export function t(key) {
  const code = getLocale();
  return DICT[code]?.[key] || DICT.en[key] || key;
}
