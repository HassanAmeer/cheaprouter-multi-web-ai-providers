export type SttRegion =
  | 'South Asia'
  | 'Middle East'
  | 'Europe'
  | 'Americas'
  | 'East Asia'
  | 'Southeast Asia'
  | 'Oceania'
  | 'Africa'

export interface SttLanguageItem {
  code: string
  label: string
  native: string
  country: string
  flag: string
  region: SttRegion
  rtl?: boolean
}

export const STT_REGIONS: SttRegion[] = [
  'South Asia',
  'Middle East',
  'Europe',
  'Americas',
  'East Asia',
  'Southeast Asia',
  'Oceania',
  'Africa',
]

// Comprehensive list of BCP-47 locales supported by Chrome & Edge Web Speech API
export const CHROME_STT_LANGUAGES: SttLanguageItem[] = [
  // ── South Asia ────────────────────────────────────────────────
  { code: 'ur-PK', label: 'Urdu (Pakistan)', native: 'اردو', country: 'Pakistan', flag: '🇵🇰', region: 'South Asia', rtl: true },
  { code: 'ur-IN', label: 'Urdu (India)', native: 'اردو', country: 'India', flag: '🇮🇳', region: 'South Asia', rtl: true },
  { code: 'pa-PK', label: 'Punjabi (Shahmukhi)', native: 'پنجابی', country: 'Pakistan', flag: '🇵🇰', region: 'South Asia', rtl: true },
  { code: 'pa-Guru-IN', label: 'Punjabi (Gurmukhi)', native: 'ਪੰਜਾਬੀ', country: 'India', flag: '🇮🇳', region: 'South Asia' },
  { code: 'hi-IN', label: 'Hindi', native: 'हिन्दी', country: 'India', flag: '🇮🇳', region: 'South Asia' },
  { code: 'en-IN', label: 'English (India)', native: 'English', country: 'India', flag: '🇮🇳', region: 'South Asia' },
  { code: 'bn-BD', label: 'Bengali (Bangladesh)', native: 'বাংলা', country: 'Bangladesh', flag: '🇧🇩', region: 'South Asia' },
  { code: 'bn-IN', label: 'Bengali (India)', native: 'বাংলা', country: 'India', flag: '🇮🇳', region: 'South Asia' },
  { code: 'ta-IN', label: 'Tamil (India)', native: 'தமிழ்', country: 'India', flag: '🇮🇳', region: 'South Asia' },
  { code: 'ta-LK', label: 'Tamil (Sri Lanka)', native: 'தமிழ்', country: 'Sri Lanka', flag: '🇱🇰', region: 'South Asia' },
  { code: 'te-IN', label: 'Telugu', native: 'తెలుగు', country: 'India', flag: '🇮🇳', region: 'South Asia' },
  { code: 'mr-IN', label: 'Marathi', native: 'मराठी', country: 'India', flag: '🇮🇳', region: 'South Asia' },
  { code: 'gu-IN', label: 'Gujarati', native: 'ગુજરાતી', country: 'India', flag: '🇮🇳', region: 'South Asia' },
  { code: 'kn-IN', label: 'Kannada', native: 'ಕನ್ನಡ', country: 'India', flag: '🇮🇳', region: 'South Asia' },
  { code: 'ml-IN', label: 'Malayalam', native: 'മലയാളം', country: 'India', flag: '🇮🇳', region: 'South Asia' },
  { code: 'ne-NP', label: 'Nepali', native: 'नेपाली', country: 'Nepal', flag: '🇳🇵', region: 'South Asia' },
  { code: 'si-LK', label: 'Sinhala', native: 'සිංහල', country: 'Sri Lanka', flag: '🇱🇰', region: 'South Asia' },

  // ── Middle East ───────────────────────────────────────────────
  { code: 'ar-SA', label: 'Arabic (Saudi Arabia)', native: 'العربية', country: 'Saudi Arabia', flag: '🇸🇦', region: 'Middle East', rtl: true },
  { code: 'ar-AE', label: 'Arabic (UAE)', native: 'العربية', country: 'United Arab Emirates', flag: '🇦🇪', region: 'Middle East', rtl: true },
  { code: 'ar-EG', label: 'Arabic (Egypt)', native: 'العربية', country: 'Egypt', flag: '🇪🇬', region: 'Middle East', rtl: true },
  { code: 'ar-QA', label: 'Arabic (Qatar)', native: 'العربية', country: 'Qatar', flag: '🇶🇦', region: 'Middle East', rtl: true },
  { code: 'ar-KW', label: 'Arabic (Kuwait)', native: 'العربية', country: 'Kuwait', flag: '🇰🇼', region: 'Middle East', rtl: true },
  { code: 'ar-BH', label: 'Arabic (Bahrain)', native: 'العربية', country: 'Bahrain', flag: '🇧🇭', region: 'Middle East', rtl: true },
  { code: 'ar-OM', label: 'Arabic (Oman)', native: 'العربية', country: 'Oman', flag: '🇴🇲', region: 'Middle East', rtl: true },
  { code: 'ar-JO', label: 'Arabic (Jordan)', native: 'العربية', country: 'Jordan', flag: '🇯🇴', region: 'Middle East', rtl: true },
  { code: 'ar-LB', label: 'Arabic (Lebanon)', native: 'العربية', country: 'Lebanon', flag: '🇱🇧', region: 'Middle East', rtl: true },
  { code: 'ar-IQ', label: 'Arabic (Iraq)', native: 'العربية', country: 'Iraq', flag: '🇮🇶', region: 'Middle East', rtl: true },
  { code: 'ar-YE', label: 'Arabic (Yemen)', native: 'العربية', country: 'Yemen', flag: '🇾🇪', region: 'Middle East', rtl: true },
  { code: 'ar-PS', label: 'Arabic (Palestine)', native: 'العربية', country: 'Palestine', flag: '🇵🇸', region: 'Middle East', rtl: true },
  { code: 'ar-IL', label: 'Arabic (Israel)', native: 'العربية', country: 'Israel', flag: '🇮🇱', region: 'Middle East', rtl: true },
  { code: 'fa-IR', label: 'Persian (Farsi)', native: 'فارسی', country: 'Iran', flag: '🇮🇷', region: 'Middle East', rtl: true },
  { code: 'tr-TR', label: 'Turkish', native: 'Türkçe', country: 'Türkiye', flag: '🇹🇷', region: 'Middle East' },
  { code: 'he-IL', label: 'Hebrew', native: 'עברית', country: 'Israel', flag: '🇮🇱', region: 'Middle East', rtl: true },
  { code: 'hy-AM', label: 'Armenian', native: 'Հայերեն', country: 'Armenia', flag: '🇦🇲', region: 'Middle East' },
  { code: 'ka-GE', label: 'Georgian', native: 'ქართული', country: 'Georgia', flag: '🇬🇪', region: 'Middle East' },
  { code: 'az-AZ', label: 'Azerbaijani', native: 'Azərbaycan', country: 'Azerbaijan', flag: '🇦🇿', region: 'Middle East' },

  // ── Americas ──────────────────────────────────────────────────
  { code: 'en-US', label: 'English (US)', native: 'English', country: 'United States', flag: '🇺🇸', region: 'Americas' },
  { code: 'en-CA', label: 'English (Canada)', native: 'English', country: 'Canada', flag: '🇨🇦', region: 'Americas' },
  { code: 'fr-CA', label: 'French (Canada)', native: 'Français', country: 'Canada', flag: '🇨🇦', region: 'Americas' },
  { code: 'es-MX', label: 'Spanish (Mexico)', native: 'Español', country: 'Mexico', flag: '🇲🇽', region: 'Americas' },
  { code: 'es-US', label: 'Spanish (US)', native: 'Español', country: 'United States', flag: '🇺🇸', region: 'Americas' },
  { code: 'es-AR', label: 'Spanish (Argentina)', native: 'Español', country: 'Argentina', flag: '🇦🇷', region: 'Americas' },
  { code: 'es-BO', label: 'Spanish (Bolivia)', native: 'Español', country: 'Bolivia', flag: '🇧🇴', region: 'Americas' },
  { code: 'es-CL', label: 'Spanish (Chile)', native: 'Español', country: 'Chile', flag: '🇨🇱', region: 'Americas' },
  { code: 'es-CO', label: 'Spanish (Colombia)', native: 'Español', country: 'Colombia', flag: '🇨🇴', region: 'Americas' },
  { code: 'es-CR', label: 'Spanish (Costa Rica)', native: 'Español', country: 'Costa Rica', flag: '🇨🇷', region: 'Americas' },
  { code: 'es-DO', label: 'Spanish (Dominican Rep.)', native: 'Español', country: 'Dominican Republic', flag: '🇩🇴', region: 'Americas' },
  { code: 'es-EC', label: 'Spanish (Ecuador)', native: 'Español', country: 'Ecuador', flag: '🇪🇨', region: 'Americas' },
  { code: 'es-SV', label: 'Spanish (El Salvador)', native: 'Español', country: 'El Salvador', flag: '🇸🇻', region: 'Americas' },
  { code: 'es-GT', label: 'Spanish (Guatemala)', native: 'Español', country: 'Guatemala', flag: '🇬🇹', region: 'Americas' },
  { code: 'es-HN', label: 'Spanish (Honduras)', native: 'Español', country: 'Honduras', flag: '🇭🇳', region: 'Americas' },
  { code: 'es-NI', label: 'Spanish (Nicaragua)', native: 'Español', country: 'Nicaragua', flag: '🇳🇮', region: 'Americas' },
  { code: 'es-PA', label: 'Spanish (Panama)', native: 'Español', country: 'Panama', flag: '🇵🇦', region: 'Americas' },
  { code: 'es-PY', label: 'Spanish (Paraguay)', native: 'Español', country: 'Paraguay', flag: '🇵🇾', region: 'Americas' },
  { code: 'es-PE', label: 'Spanish (Peru)', native: 'Español', country: 'Peru', flag: '🇵🇪', region: 'Americas' },
  { code: 'es-PR', label: 'Spanish (Puerto Rico)', native: 'Español', country: 'Puerto Rico', flag: '🇵🇷', region: 'Americas' },
  { code: 'es-UY', label: 'Spanish (Uruguay)', native: 'Español', country: 'Uruguay', flag: '🇺🇾', region: 'Americas' },
  { code: 'es-VE', label: 'Spanish (Venezuela)', native: 'Español', country: 'Venezuela', flag: '🇻🇪', region: 'Americas' },
  { code: 'pt-BR', label: 'Portuguese (Brazil)', native: 'Português', country: 'Brazil', flag: '🇧🇷', region: 'Americas' },

  // ── Europe ────────────────────────────────────────────────────
  { code: 'en-GB', label: 'English (UK)', native: 'English', country: 'United Kingdom', flag: '🇬🇧', region: 'Europe' },
  { code: 'en-IE', label: 'English (Ireland)', native: 'English', country: 'Ireland', flag: '🇮🇪', region: 'Europe' },
  { code: 'fr-FR', label: 'French (France)', native: 'Français', country: 'France', flag: '🇫🇷', region: 'Europe' },
  { code: 'fr-BE', label: 'French (Belgium)', native: 'Français', country: 'Belgium', flag: '🇧🇪', region: 'Europe' },
  { code: 'fr-CH', label: 'French (Switzerland)', native: 'Français', country: 'Switzerland', flag: '🇨🇭', region: 'Europe' },
  { code: 'de-DE', label: 'German (Germany)', native: 'Deutsch', country: 'Germany', flag: '🇩🇪', region: 'Europe' },
  { code: 'de-AT', label: 'German (Austria)', native: 'Deutsch', country: 'Austria', flag: '🇦🇹', region: 'Europe' },
  { code: 'de-CH', label: 'German (Switzerland)', native: 'Deutsch', country: 'Switzerland', flag: '🇨🇭', region: 'Europe' },
  { code: 'es-ES', label: 'Spanish (Spain)', native: 'Español', country: 'Spain', flag: '🇪🇸', region: 'Europe' },
  { code: 'it-IT', label: 'Italian (Italy)', native: 'Italiano', country: 'Italy', flag: '🇮🇹', region: 'Europe' },
  { code: 'it-CH', label: 'Italian (Switzerland)', native: 'Italiano', country: 'Switzerland', flag: '🇨🇭', region: 'Europe' },
  { code: 'pt-PT', label: 'Portuguese (Portugal)', native: 'Português', country: 'Portugal', flag: '🇵🇹', region: 'Europe' },
  { code: 'nl-NL', label: 'Dutch (Netherlands)', native: 'Nederlands', country: 'Netherlands', flag: '🇳🇱', region: 'Europe' },
  { code: 'nl-BE', label: 'Dutch (Belgium)', native: 'Nederlands', country: 'Belgium', flag: '🇧🇪', region: 'Europe' },
  { code: 'ru-RU', label: 'Russian', native: 'Русский', country: 'Russia', flag: '🇷🇺', region: 'Europe' },
  { code: 'uk-UA', label: 'Ukrainian', native: 'Українська', country: 'Ukraine', flag: '🇺🇦', region: 'Europe' },
  { code: 'pl-PL', label: 'Polish', native: 'Polski', country: 'Poland', flag: '🇵🇱', region: 'Europe' },
  { code: 'cs-CZ', label: 'Czech', native: 'Čeština', country: 'Czechia', flag: '🇨🇿', region: 'Europe' },
  { code: 'sk-SK', label: 'Slovak', native: 'Slovenčina', country: 'Slovakia', flag: '🇸🇰', region: 'Europe' },
  { code: 'sl-SI', label: 'Slovenian', native: 'Slovenščina', country: 'Slovenia', flag: '🇸🇮', region: 'Europe' },
  { code: 'hr-HR', label: 'Croatian', native: 'Hrvatski', country: 'Croatia', flag: '🇭🇷', region: 'Europe' },
  { code: 'sr-RS', label: 'Serbian', native: 'Српски', country: 'Serbia', flag: '🇷🇸', region: 'Europe' },
  { code: 'bg-BG', label: 'Bulgarian', native: 'Български', country: 'Bulgaria', flag: '🇧🇬', region: 'Europe' },
  { code: 'ro-RO', label: 'Romanian', native: 'Română', country: 'Romania', flag: '🇷🇴', region: 'Europe' },
  { code: 'hu-HU', label: 'Hungarian', native: 'Magyar', country: 'Hungary', flag: '🇭🇺', region: 'Europe' },
  { code: 'el-GR', label: 'Greek', native: 'Ελληνικά', country: 'Greece', flag: '🇬🇷', region: 'Europe' },
  { code: 'sv-SE', label: 'Swedish', native: 'Svenska', country: 'Sweden', flag: '🇸🇪', region: 'Europe' },
  { code: 'nb-NO', label: 'Norwegian Bokmål', native: 'Norsk', country: 'Norway', flag: '🇳🇴', region: 'Europe' },
  { code: 'da-DK', label: 'Danish', native: 'Dansk', country: 'Denmark', flag: '🇩🇰', region: 'Europe' },
  { code: 'fi-FI', label: 'Finnish', native: 'Suomi', country: 'Finland', flag: '🇫🇮', region: 'Europe' },
  { code: 'is-IS', label: 'Icelandic', native: 'Íslenska', country: 'Iceland', flag: '🇮🇸', region: 'Europe' },
  { code: 'ca-ES', label: 'Catalan', native: 'Català', country: 'Spain', flag: '🇪🇸', region: 'Europe' },
  { code: 'eu-ES', label: 'Basque', native: 'Euskara', country: 'Spain', flag: '🇪🇸', region: 'Europe' },
  { code: 'gl-ES', label: 'Galician', native: 'Galego', country: 'Spain', flag: '🇪🇸', region: 'Europe' },
  { code: 'et-EE', label: 'Estonian', native: 'Eesti', country: 'Estonia', flag: '🇪🇪', region: 'Europe' },
  { code: 'lv-LV', label: 'Latvian', native: 'Latviešu', country: 'Latvia', flag: '🇱🇻', region: 'Europe' },
  { code: 'lt-LT', label: 'Lithuanian', native: 'Lietuvių', country: 'Lithuania', flag: '🇱🇹', region: 'Europe' },
  { code: 'mk-MK', label: 'Macedonian', native: 'Македонски', country: 'North Macedonia', flag: '🇲🇰', region: 'Europe' },
  { code: 'sq-AL', label: 'Albanian', native: 'Shqip', country: 'Albania', flag: '🇦🇱', region: 'Europe' },
  { code: 'bs-BA', label: 'Bosnian', native: 'Bosanski', country: 'Bosnia', flag: '🇧🇦', region: 'Europe' },

  // ── East Asia ─────────────────────────────────────────────────
  { code: 'zh-CN', label: 'Chinese (Mandarin)', native: '中文 (简体)', country: 'China', flag: '🇨🇳', region: 'East Asia' },
  { code: 'zh-TW', label: 'Chinese (Traditional)', native: '中文 (繁體)', country: 'Taiwan', flag: '🇹🇼', region: 'East Asia' },
  { code: 'zh-HK', label: 'Cantonese (Hong Kong)', native: '粵語', country: 'Hong Kong', flag: '🇭🇰', region: 'East Asia' },
  { code: 'ja-JP', label: 'Japanese', native: '日本語', country: 'Japan', flag: '🇯🇵', region: 'East Asia' },
  { code: 'ko-KR', label: 'Korean', native: '한국어', country: 'South Korea', flag: '🇰🇷', region: 'East Asia' },
  { code: 'mn-MN', label: 'Mongolian', native: 'Монгол', country: 'Mongolia', flag: '🇲🇳', region: 'East Asia' },
  { code: 'kk-KZ', label: 'Kazakh', native: 'Қазақша', country: 'Kazakhstan', flag: '🇰🇿', region: 'East Asia' },
  { code: 'uz-UZ', label: 'Uzbek', native: 'Oʻzbek', country: 'Uzbekistan', flag: '🇺🇿', region: 'East Asia' },

  // ── Southeast Asia ────────────────────────────────────────────
  { code: 'id-ID', label: 'Indonesian', native: 'Bahasa Indonesia', country: 'Indonesia', flag: '🇮🇩', region: 'Southeast Asia' },
  { code: 'ms-MY', label: 'Malay', native: 'Bahasa Melayu', country: 'Malaysia', flag: '🇲🇾', region: 'Southeast Asia' },
  { code: 'fil-PH', label: 'Filipino', native: 'Filipino', country: 'Philippines', flag: '🇵🇭', region: 'Southeast Asia' },
  { code: 'th-TH', label: 'Thai', native: 'ไทย', country: 'Thailand', flag: '🇹🇭', region: 'Southeast Asia' },
  { code: 'vi-VN', label: 'Vietnamese', native: 'Tiếng Việt', country: 'Vietnam', flag: '🇻🇳', region: 'Southeast Asia' },
  { code: 'km-KH', label: 'Khmer', native: 'ខ្មែរ', country: 'Cambodia', flag: '🇰🇭', region: 'Southeast Asia' },
  { code: 'lo-LA', label: 'Lao', native: 'ລາວ', country: 'Laos', flag: '🇱🇦', region: 'Southeast Asia' },
  { code: 'my-MM', label: 'Burmese', native: 'မြန်မာ', country: 'Myanmar', flag: '🇲🇲', region: 'Southeast Asia' },
  { code: 'en-SG', label: 'English (Singapore)', native: 'English', country: 'Singapore', flag: '🇸🇬', region: 'Southeast Asia' },
  { code: 'ta-SG', label: 'Tamil (Singapore)', native: 'தமிழ்', country: 'Singapore', flag: '🇸🇬', region: 'Southeast Asia' },
  { code: 'ta-MY', label: 'Tamil (Malaysia)', native: 'தமிழ்', country: 'Malaysia', flag: '🇲🇾', region: 'Southeast Asia' },
  { code: 'jv-ID', label: 'Javanese', native: 'Basa Jawa', country: 'Indonesia', flag: '🇮🇩', region: 'Southeast Asia' },
  { code: 'su-ID', label: 'Sundanese', native: 'Basa Sunda', country: 'Indonesia', flag: '🇮🇩', region: 'Southeast Asia' },

  // ── Oceania ───────────────────────────────────────────────────
  { code: 'en-AU', label: 'English (Australia)', native: 'English', country: 'Australia', flag: '🇦🇺', region: 'Oceania' },
  { code: 'en-NZ', label: 'English (New Zealand)', native: 'English', country: 'New Zealand', flag: '🇳🇿', region: 'Oceania' },

  // ── Africa ────────────────────────────────────────────────────
  { code: 'ar-MA', label: 'Arabic (Morocco)', native: 'العربية', country: 'Morocco', flag: '🇲🇦', region: 'Africa', rtl: true },
  { code: 'ar-DZ', label: 'Arabic (Algeria)', native: 'العربية', country: 'Algeria', flag: '🇩🇿', region: 'Africa', rtl: true },
  { code: 'ar-TN', label: 'Arabic (Tunisia)', native: 'العربية', country: 'Tunisia', flag: '🇹🇳', region: 'Africa', rtl: true },
  { code: 'en-ZA', label: 'English (South Africa)', native: 'English', country: 'South Africa', flag: '🇿🇦', region: 'Africa' },
  { code: 'en-NG', label: 'English (Nigeria)', native: 'English', country: 'Nigeria', flag: '🇳🇬', region: 'Africa' },
  { code: 'en-KE', label: 'English (Kenya)', native: 'English', country: 'Kenya', flag: '🇰🇪', region: 'Africa' },
  { code: 'en-GH', label: 'English (Ghana)', native: 'English', country: 'Ghana', flag: '🇬🇭', region: 'Africa' },
  { code: 'sw-KE', label: 'Swahili (Kenya)', native: 'Kiswahili', country: 'Kenya', flag: '🇰🇪', region: 'Africa' },
  { code: 'sw-TZ', label: 'Swahili (Tanzania)', native: 'Kiswahili', country: 'Tanzania', flag: '🇹🇿', region: 'Africa' },
  { code: 'af-ZA', label: 'Afrikaans', native: 'Afrikaans', country: 'South Africa', flag: '🇿🇦', region: 'Africa' },
  { code: 'zu-ZA', label: 'Zulu', native: 'isiZulu', country: 'South Africa', flag: '🇿🇦', region: 'Africa' },
  { code: 'am-ET', label: 'Amharic', native: 'አማርኛ', country: 'Ethiopia', flag: '🇪🇹', region: 'Africa' },
]

// Deduplicated country flags for the animated multi-row bottom marquee
export const STT_MARQUEE_FLAGS: Array<{ country: string; flag: string; code: string; label: string }> = (() => {
  const seen = new Set<string>()
  const out: Array<{ country: string; flag: string; code: string; label: string }> = []
  for (const l of CHROME_STT_LANGUAGES) {
    const key = l.country
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ country: l.country, flag: l.flag, code: l.code, label: l.label })
  }
  return out
})()
