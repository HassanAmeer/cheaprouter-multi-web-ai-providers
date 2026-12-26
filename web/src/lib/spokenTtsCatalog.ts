export interface SpokenTtsVoice {
  id: string
  lang: string
  variety: string
  gender: 'Male' | 'Female'
  label: string
}

export const SPOKEN_TTS_LANGUAGES: string[] = [
  'ur', 'en', 'hi', 'ar', 'fa', 'bn', 'tr', 'fr', 'de', 'es', 'it', 'pt', 'ru', 'zh', 'yue', 'ja', 'ko', 'cs', 'uk', 'id', 'pl', 'nl', 'vi', 'sv', 'th',
]

export const SPOKEN_TTS_LANGUAGE_NAMES: Record<string, string> = {
  ur: 'Urdu',
  en: 'English',
  hi: 'Hindi',
  ar: 'Arabic',
  fa: 'Persian',
  bn: 'Bengali',
  tr: 'Turkish',
  fr: 'French',
  de: 'German',
  es: 'Spanish',
  it: 'Italian',
  pt: 'Portuguese',
  ru: 'Russian',
  zh: 'Chinese',
  yue: 'Cantonese',
  ja: 'Japanese',
  ko: 'Korean',
  cs: 'Czech',
  uk: 'Ukrainian',
  id: 'Indonesian',
  pl: 'Polish',
  nl: 'Dutch',
  vi: 'Vietnamese',
  sv: 'Swedish',
  th: 'Thai',
}

export const SPOKEN_TTS_REGION_NAMES: Record<string, string> = {
  'en-US': 'United States - en-US',
  'en-GB': 'United Kingdom - en-GB',
  'en-AU': 'Australia - en-AU',
  'pt-BR': 'Brazil - pt-BR',
  'pt-PT': 'Portugal - pt-PT',
  'ar-MSA': 'Modern Standard Arabic - ar-MSA',
  'ar-EG': 'Egyptian Arabic - ar-EG',
  'ar-LEV': 'Levantine Arabic - ar-LEV',
  'ar-GLF': 'Gulf Arabic - ar-GLF',
  'ar-MAG': 'Maghrebi Arabic - ar-MAG',
}

export const SPOKEN_TTS_NATIVE_VOICES: SpokenTtsVoice[] = [
  { id: 'en-us-f', lang: 'en', variety: 'en-US', gender: 'Female', label: 'English (US) - (Female)' },
  { id: 'en-us-f2', lang: 'en', variety: 'en-US', gender: 'Female', label: 'English (US) - (Female 2)' },
  { id: 'en-us-m', lang: 'en', variety: 'en-US', gender: 'Male', label: 'English (US) - (Male)' },
  { id: 'en-us-m2', lang: 'en', variety: 'en-US', gender: 'Male', label: 'English (US/CA) - (Male 2)' },
  { id: 'en-gb-m', lang: 'en', variety: 'en-GB', gender: 'Male', label: 'English (UK) - (Male)' },
  { id: 'en-gb-f', lang: 'en', variety: 'en-GB', gender: 'Female', label: 'English (UK) - (Female)' },
  { id: 'en-gb-m2', lang: 'en', variety: 'en-GB', gender: 'Male', label: 'English (UK) - (Male 2)' },
  { id: 'en-gb-m3', lang: 'en', variety: 'en-GB', gender: 'Male', label: 'English (UK) - (Male 3)' },
  { id: 'en-au-m', lang: 'en', variety: 'en-AU', gender: 'Male', label: 'English (Australia) - (Male)' },
  { id: 'en-intl-f', lang: 'en', variety: 'en-US', gender: 'Female', label: 'English (International) - (Female)' },
  { id: 'en-intl-m', lang: 'en', variety: 'en-US', gender: 'Male', label: 'English (International) - (Male)' },
  { id: 'fr', lang: 'fr', variety: '', gender: 'Female', label: 'French - (Female)' },
  { id: 'de', lang: 'de', variety: '', gender: 'Male', label: 'German - (Male)' },
  { id: 'es', lang: 'es', variety: '', gender: 'Female', label: 'Spanish - (Female)' },
  { id: 'es-m', lang: 'es', variety: '', gender: 'Male', label: 'Spanish - (Male)' },
  { id: 'it', lang: 'it', variety: '', gender: 'Female', label: 'Italian - (Female)' },
  { id: 'pt', lang: 'pt', variety: '', gender: 'Male', label: 'Portuguese - (Male)' },
  { id: 'ru', lang: 'ru', variety: '', gender: 'Male', label: 'Russian - (Male)' },
  { id: 'ru-f', lang: 'ru', variety: '', gender: 'Female', label: 'Russian - (Female)' },
  { id: 'ar', lang: 'ar', variety: 'ar-MSA', gender: 'Female', label: 'Arabic - (Female)' },
  { id: 'zh', lang: 'zh', variety: '', gender: 'Female', label: 'Mandarin Chinese - (Female)' },
  { id: 'ja', lang: 'ja', variety: '', gender: 'Male', label: 'Japanese - (Male)' },
  { id: 'ja-f', lang: 'ja', variety: '', gender: 'Female', label: 'Japanese - (Female)' },
  { id: 'ko', lang: 'ko', variety: '', gender: 'Male', label: 'Korean - (Male)' },
  { id: 'ko-f', lang: 'ko', variety: '', gender: 'Female', label: 'Korean - (Female)' },
  { id: 'hi', lang: 'hi', variety: '', gender: 'Female', label: 'Hindi - (Female)' },
  { id: 'hi-m', lang: 'hi', variety: '', gender: 'Male', label: 'Hindi - (Male)' },
  { id: 'cs', lang: 'cs', variety: '', gender: 'Female', label: 'Czech - (Female)' },
  { id: 'uk', lang: 'uk', variety: '', gender: 'Female', label: 'Ukrainian - (Female)' },
  { id: 'fa', lang: 'fa', variety: '', gender: 'Female', label: 'Persian - (Female)' },
  { id: 'tr', lang: 'tr', variety: '', gender: 'Male', label: 'Turkish - (Male)' },
  { id: 'id', lang: 'id', variety: '', gender: 'Male', label: 'Indonesian - (Male)' },
  { id: 'pl', lang: 'pl', variety: '', gender: 'Male', label: 'Polish - (Male)' },
  { id: 'nl', lang: 'nl', variety: '', gender: 'Male', label: 'Dutch - (Male)' },
  { id: 'vi', lang: 'vi', variety: '', gender: 'Male', label: 'Vietnamese - (Male)' },
  { id: 'yue', lang: 'yue', variety: '', gender: 'Male', label: 'Cantonese - (Male)' },
  { id: 'sv', lang: 'sv', variety: '', gender: 'Male', label: 'Swedish - (Male)' },
  { id: 'ur', lang: 'ur', variety: '', gender: 'Female', label: 'Urdu - (Female)' },
  { id: 'th', lang: 'th', variety: '', gender: 'Female', label: 'Thai - (Female)' },
  { id: 'bn', lang: 'bn', variety: '', gender: 'Female', label: 'Bengali - (Female)' },
]

export const SPOKEN_TTS_SAMPLE_TEXTS: Record<string, string> = {
  ur: 'السلام علیکم! یہ ٹیکسٹ ٹو اسپیچ ماڈل فائنل راؤٹر کے بلٹ ان پرووائیڈر سے چل رہا ہے۔ آپ اس آواز کا معیار اور رفتار ابھی لائیو ٹیسٹ کر سکتے ہیں۔',
  en: 'Hello! This is the spoken-tts-25 model running through the API gateway. You can test voice quality, natural tone, pauses, and live streaming right here.',
  hi: 'नमस्ते! यह टेक्स्ट-टू-स्पीच मॉडल फाइनल राउटर के एपीआई गेटवे से चल रहा है। आप यहाँ आवाज़ की गुणवत्ता और गति लाइव टेस्ट कर सकते हैं।',
  ar: 'مرحباً! يعمل نموذج تحويل النص إلى كلام عبر بوابة API مباشرةً. يمكنك اختبار جودة الصوت وسرعة التوليد الآن.',
  fa: 'سلام! این مدل تبدیل متن به گفتار از طریق درگاه API اجرا می‌شود. می‌توانید کیفیت صدا و سرعت آن را همین‌جا آزمایش کنید.',
  bn: 'হ্যালো! এই টেক্সট-টু-স্পিচ মডেলটি এপিআই গেটওয়ে থেকে চলছে। আপনি এখানে কণ্ঠের মান ও গতি লাইভ পরীক্ষা করতে পারবেন।',
  tr: 'Merhaba! Bu metin-konuşma modeli API ağ geçidi üzerinden çalışıyor. Ses kalitesini ve hızını burada canlı olarak test edebilirsiniz.',
  fr: 'Bonjour ! Ce modèle de synthèse vocale fonctionne via la passerelle API. Vous pouvez tester la qualité et la rapidité de la voix en direct.',
  de: 'Hallo! Dieses Sprachmodell läuft direkt über das API-Gateway. Sie können Klangqualität und Geschwindigkeit hier live testen.',
  es: '¡Hola! Este modelo de texto a voz se ejecuta desde la puerta de enlace API. Puedes probar la calidad y velocidad de la voz en vivo aquí.',
  it: 'Ciao! Questo modello di sintesi vocale funziona tramite il gateway API. Puoi testare la qualità e la velocità della voce dal vivo qui.',
  pt: 'Olá! Este modelo de texto para fala está sendo executado pelo gateway API. Você pode testar a qualidade e a velocidade da voz ao vivo aqui.',
  ru: 'Привет! Эта модель синтеза речи работает через API-шлюз. Вы можете проверить качество и скорость голоса прямо сейчас.',
  zh: '你好！这是通过 API 网关运行的语音合成模型。你可以在这里实时测试语音质量和生成速度。',
  yue: '你好！呢個係透過 API 網關運行嘅語音合成模型。你可以喺度即時測試語音質素同速度。',
  ja: 'こんにちは！これは API ゲートウェイ経由で動作する音声合成モデルです。ここで音質と速度をライブテストできます。',
  ko: '안녕하세요! 이 음성 합성 모델은 API 게이트웨이에서 실행됩니다. 여기에서 음질과 속도를 실시간으로 테스트할 수 있습니다.',
  cs: 'Ahoj! Tento hlasový model běží přes API bránu. Kvalitu a rychlost hlasu si můžete otestovat živě přímo zde.',
  uk: 'Привіт! Ця модель синтезу мовлення працює через API-шлюз. Ви можете перевірити якість та швидкість голосу прямо зараз.',
  id: 'Halo! Model text-to-speech ini berjalan melalui gateway API. Anda dapat menguji kualitas suara dan kecepatannya secara langsung di sini.',
  pl: 'Cześć! Ten model syntezy mowy działa przez bramkę API. Możesz tutaj na żywo przetestować jakość i szybkość głosu.',
  nl: 'Hallo! Dit tekst-naar-spraakmodel draait via de API-gateway. Je kunt de stemkwaliteit en snelheid hier live testen.',
  vi: 'Xin chào! Mô hình chuyển văn bản thành giọng nói này chạy qua cổng API. Bạn có thể kiểm tra chất lượng giọng nói và tốc độ trực tiếp tại đây.',
  sv: 'Hej! Den här röstmodellen körs via API-gatewayen. Du kan testa röstkvalitet och hastighet live här.',
  th: 'สวัสดี! โมเดลแปลงข้อความเป็นเสียงนี้ทำงานผ่าน API เกตเวย์ คุณสามารถทดสอบคุณภาพเสียงและความเร็วได้แบบสดๆ ที่นี่',
}

export const SPOKEN_TTS_STREAM_CHUNK_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Auto (Recommended)' },
  { value: '40', label: 'Small (40 tokens · Fastest start)' },
  { value: '80', label: 'Medium (80 tokens · Balanced)' },
  { value: '120', label: 'Large (120 tokens · Smoother)' },
  { value: '180', label: 'Extra Large (180 tokens)' },
]

