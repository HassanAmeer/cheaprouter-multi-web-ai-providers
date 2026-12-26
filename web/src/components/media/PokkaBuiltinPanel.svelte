<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import Badge from '../../lib/ui/Badge.svelte'
  import CustomSelect, { type SelectOption } from '../../lib/ui/CustomSelect.svelte'
  import Toggle from '../../lib/ui/Toggle.svelte'

  interface PokkaClone {
    name: string
    id: string
    scope: 'project' | 'global'
    projectId: string | null
    lang?: string
    showInDropdown?: boolean
    sizeKB: number
    updatedAt: string
  }

  interface PokkaConfig {
    model: string
    variant: string
    host: string
    port: number
    defaultLang: string
    defaultVoice: string
    temp: number
    seed: number
    pauseSeconds: number
    paragraphPauseSeconds: number
    trimSilence: boolean
    splitBySentence: boolean
    maxRefSeconds: number
    pricePer1kCharsUsd: number
    externalDemoPath: string
    parallelWorkers?: number
    allowedLanguages?: string[]
    allowedGenders?: string[]
    allowedVoices?: string[]
    apiCapabilities?: {
      allowClones: boolean
      allowTempOverride: boolean
      allowSeedOverride: boolean
      allowPauseOverride: boolean
      allowStreaming: boolean
    }
  }

  interface PokkaStatus {
    ok: boolean
    installed: boolean
    weightsDownloaded: boolean
    installInProgress: boolean
    installError: string
    installLogs: string[]
    loaded: boolean
    activeWorkers?: number
    workerPool?: Array<{ port: number; pid: number | null; backend: string | null; rssMB: number }>
    starting: boolean
    managedPid: number | null
    lastError: string
    workerLogs: string[]
    baseUrl: string
    demoExists: boolean
    demoUrl: string
    externalDemoPath: string
    backend: string | null
    sampleRate: number
    uptimeSeconds: number
    loadTimeS: number | null
    memory: { rssBytes: number; rssMB: number; vmsBytes: number; vmsMB: number; peakRssMB: number }
    disk: {
      providerFolderPath: string
      providerFolderMB: number
      clonesFolderMB: number
      modelCachePath: string
      modelWeightsMB: number
      weightsDownloaded: boolean
      packageInstalled: boolean
      packagePath: string
      packageMB: number
      totalRomMB: number
    }
    metrics: {
      generations: number
      totalAudioSeconds: number
      totalGenSeconds: number
      totalChars: number
      avgRt: number
      avgTtfaMs: number
      lastGen: {
        lang: string
        voice: string
        chars: number
        durationS: number
        genS: number
        rt: number
        ttfaMs: number
        chunks: number
        charsPerSec: number
        timestamp: string
      } | null
    }
    clones: PokkaClone[]
    config: PokkaConfig
  }

  let status = $state<PokkaStatus | null>(null)
  let loadingStatus = $state(true)
  let actionBusy = $state<string | null>(null)
  let actionMessage = $state('')
  let actionError = $state('')
  let pollTimer: ReturnType<typeof setInterval> | null = null

  // Project isolation filter for voice clones
  let activeProjectId = $state('')

  // Clone upload state
  let cloneName = $state('')
  let cloneLang = $state('')
  let cloneShowInDropdown = $state(true)
  let cloneScope = $state<'global' | 'project'>('global')
  let cloneFile = $state<File | null>(null)
  let clonePreviewUrl = $state('')
  let cloneRecording = $state(false)
  let cloneRecSeconds = $state(0)
  let cloneMediaRecorder: MediaRecorder | null = null
  let cloneRecTimer: ReturnType<typeof setInterval> | null = null
  let cloneRecStream: MediaStream | null = null
  let cloneRecChunks: BlobPart[] = []
  let cloneFileInputEl = $state<HTMLInputElement | null>(null)
  let cloneMaxRef = $state(10.0)
  const CLONE_MAX_RECORD_SECONDS = 10
  let cloneBusy = $state(false)
  let cloneMsg = $state('')
  let cloneErr = $state('')

  const CLONE_LANG_OPTIONS = [
    { value: 'ur', label: 'ur — Urdu' },
    { value: 'en', label: 'en — English' },
    { value: 'hi', label: 'hi — Hindi' },
    { value: 'ar', label: 'ar — Arabic' },
    { value: 'fa', label: 'fa — Persian' },
    { value: 'bn', label: 'bn — Bengali' },
    { value: 'tr', label: 'tr — Turkish' },
    { value: 'fr', label: 'fr — French' },
    { value: 'de', label: 'de — German' },
    { value: 'es', label: 'es — Spanish' },
    { value: 'all', label: 'All Languages' },
  ]

  // Native model metadata (lazy-loaded when Use tab opens while worker is loaded)
  const POKKA_LANGUAGES = [
    'ur', 'en', 'hi', 'ar', 'fa', 'bn', 'tr', 'fr', 'de', 'es', 'it', 'pt', 'ru', 'zh', 'yue', 'ja', 'ko', 'cs', 'uk', 'id', 'pl', 'nl', 'vi', 'sv', 'th',
  ]
  const POKKA_LANGUAGE_NAMES: Record<string, string> = {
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
  const POKKA_REGIONS = [
    'en-US', 'en-GB', 'en-AU', 'pt-BR', 'pt-PT', 'ar-MSA', 'ar-EG', 'ar-LEV', 'ar-GLF', 'ar-MAG',
  ]
  const POKKA_REGION_NAMES: Record<string, string> = {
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
  const POKKA_NATIVE_VOICES: Array<{ id: string; lang: string; variety: string; gender: string; label: string; hint: string }> = [
    { id: 'en-us-f', lang: 'en', variety: 'en-US', gender: 'Female', label: 'English (US) - (Female)', hint: 'English (US) — Female (Kyutai 3973)' },
    { id: 'en-us-f2', lang: 'en', variety: 'en-US', gender: 'Female', label: 'English (US) - (Female 2)', hint: 'English (US) — Female 2 (VCTK p339)' },
    { id: 'en-us-m', lang: 'en', variety: 'en-US', gender: 'Male', label: 'English (US) - (Male)', hint: 'English (US) — Male (LibriSpeech 5105)' },
    { id: 'en-us-m2', lang: 'en', variety: 'en-US', gender: 'Male', label: 'English (US/CA) - (Male 2)', hint: 'English (US/CA) — Male 2 (VCTK p363)' },
    { id: 'en-gb-m', lang: 'en', variety: 'en-GB', gender: 'Male', label: 'English (UK) - (Male)', hint: 'English (UK) — Male (VCTK p226)' },
    { id: 'en-gb-f', lang: 'en', variety: 'en-GB', gender: 'Female', label: 'English (UK) - (Female)', hint: 'English (UK) — Female (VCTK p229)' },
    { id: 'en-gb-m2', lang: 'en', variety: 'en-GB', gender: 'Male', label: 'English (UK) - (Male 2)', hint: 'English (UK) — Male 2 (Stuart Bell)' },
    { id: 'en-gb-m3', lang: 'en', variety: 'en-GB', gender: 'Male', label: 'English (UK) - (Male 3)', hint: 'English (UK) — Male 3 (Hi-Fi TTS 9017)' },
    { id: 'en-au-m', lang: 'en', variety: 'en-AU', gender: 'Male', label: 'English (Australia) - (Male)', hint: 'English (AU) — Male (VCTK p374)' },
    { id: 'en-intl-f', lang: 'en', variety: 'en-US', gender: 'Female', label: 'English (International) - (Female)', hint: 'English (Intl) — Female (Kyutai 4b70)' },
    { id: 'en-intl-m', lang: 'en', variety: 'en-US', gender: 'Male', label: 'English (International) - (Male)', hint: 'English (Intl) — Male (Kyutai Jeffrey)' },
    { id: 'fr', lang: 'fr', variety: '', gender: 'Female', label: 'French - (Female)', hint: 'French — Female (SIWIS)' },
    { id: 'de', lang: 'de', variety: '', gender: 'Male', label: 'German - (Male)', hint: 'German — Male (Thorsten)' },
    { id: 'es', lang: 'es', variety: '', gender: 'Female', label: 'Spanish - (Female)', hint: 'Spanish — Female (FLEURS-R 1540)' },
    { id: 'es-m', lang: 'es', variety: '', gender: 'Male', label: 'Spanish - (Male)', hint: 'Spanish — Male (FLEURS-R 1551)' },
    { id: 'it', lang: 'it', variety: '', gender: 'Female', label: 'Italian - (Female)', hint: 'Italian — Female (FLEURS-R 1587)' },
    { id: 'pt', lang: 'pt', variety: '', gender: 'Male', label: 'Portuguese - (Male)', hint: 'Portuguese — Male (FLEURS-R 1516)' },
    { id: 'ru', lang: 'ru', variety: '', gender: 'Male', label: 'Russian - (Male)', hint: 'Russian — Male (FLEURS-R 1564)' },
    { id: 'ru-f', lang: 'ru', variety: '', gender: 'Female', label: 'Russian - (Female)', hint: 'Russian — Female (FLEURS-R 1597)' },
    { id: 'ar', lang: 'ar', variety: 'ar-MSA', gender: 'Female', label: 'Arabic - (Female)', hint: 'Arabic — Female (FLEURS-R 1555)' },
    { id: 'zh', lang: 'zh', variety: '', gender: 'Female', label: 'Mandarin Chinese - (Female)', hint: 'Mandarin — Female (AISHELL-3)' },
    { id: 'ja', lang: 'ja', variety: '', gender: 'Male', label: 'Japanese - (Male)', hint: 'Japanese — Male (FLEURS-R 1615)' },
    { id: 'ja-f', lang: 'ja', variety: '', gender: 'Female', label: 'Japanese - (Female)', hint: 'Japanese — Female (Lux 96kHz Studio)' },
    { id: 'ko', lang: 'ko', variety: '', gender: 'Male', label: 'Korean - (Male)', hint: 'Korean — Male (FLEURS-R 1574)' },
    { id: 'ko-f', lang: 'ko', variety: '', gender: 'Female', label: 'Korean - (Female)', hint: 'Korean — Female (FLEURS-R 1572)' },
    { id: 'hi', lang: 'hi', variety: '', gender: 'Female', label: 'Hindi - (Female)', hint: 'Hindi — Female (SYSPIN)' },
    { id: 'hi-m', lang: 'hi', variety: '', gender: 'Male', label: 'Hindi - (Male)', hint: 'Hindi — Male (SYSPIN)' },
    { id: 'cs', lang: 'cs', variety: '', gender: 'Female', label: 'Czech - (Female)', hint: 'Czech — Female (Audiobooks b02)' },
    { id: 'uk', lang: 'uk', variety: '', gender: 'Female', label: 'Ukrainian - (Female)', hint: 'Ukrainian — Female (OpenTTS)' },
    { id: 'fa', lang: 'fa', variety: '', gender: 'Female', label: 'Persian - (Female)', hint: 'Persian — Female (Mana-TTS)' },
    { id: 'tr', lang: 'tr', variety: '', gender: 'Male', label: 'Turkish - (Male)', hint: 'Turkish — Male (FLEURS-R 1571)' },
    { id: 'id', lang: 'id', variety: '', gender: 'Male', label: 'Indonesian - (Male)', hint: 'Indonesian — Male (FLEURS-R 1792)' },
    { id: 'pl', lang: 'pl', variety: '', gender: 'Male', label: 'Polish - (Male)', hint: 'Polish — Male (FLEURS-R 1634)' },
    { id: 'nl', lang: 'nl', variety: '', gender: 'Male', label: 'Dutch - (Male)', hint: 'Dutch — Male (FLEURS-R 1597)' },
    { id: 'vi', lang: 'vi', variety: '', gender: 'Male', label: 'Vietnamese - (Male)', hint: 'Vietnamese — Male (FLEURS-R 1559)' },
    { id: 'yue', lang: 'yue', variety: '', gender: 'Male', label: 'Cantonese - (Male)', hint: 'Cantonese — Male (FLEURS-R 1608)' },
    { id: 'sv', lang: 'sv', variety: '', gender: 'Male', label: 'Swedish - (Male)', hint: 'Swedish — Male (FLEURS-R 1597)' },
    { id: 'ur', lang: 'ur', variety: '', gender: 'Female', label: 'Urdu - (Female)', hint: 'Urdu — Female (FLEURS-R 1594)' },
    { id: 'th', lang: 'th', variety: '', gender: 'Female', label: 'Thai - (Female)', hint: 'Thai — Female (FLEURS-R 1522)' },
    { id: 'bn', lang: 'bn', variety: '', gender: 'Female', label: 'Bengali - (Female)', hint: 'Bengali — Female (Rasa)' },
  ]
  const POKKA_VOICE_MAP = new Map(POKKA_NATIVE_VOICES.map((v) => [v.id, v]))
  function formatVoiceGender(g?: string): string {
    const low = (g || '').toLowerCase()
    if (low === 'm' || low === 'male') return 'Male'
    if (low === 'f' || low === 'female') return 'Female'
    return ''
  }
  const POKKA_SAMPLE_TEXTS: Record<string, string> = {
    ur: 'السلام علیکم! یہ پوکا ٹی ٹی ایس ماڈل فائنل راؤٹر کے بلٹ ان پرووائیڈر سے چل رہا ہے۔ آپ اس آواز کا معیار اور رفتار ابھی لائیو ٹیسٹ کر سکتے ہیں۔',
    en: 'Hello! This is the Pokka text-to-speech model running inside the FinalRouter built-in provider. You can test voice quality, natural tone, and speed live right here.',
    hi: 'नमस्ते! यह पोका टेक्स्ट-टू-स्पीच मॉडल फाइनल राउटर के बिल्ट-इन प्रोवाइडर से चल रहा है। आप यहाँ आवाज़ की गुणवत्ता और गति लाइव टेस्ट कर सकते हैं।',
    ar: 'مرحباً! يعمل نموذج بوكا لتحويل النص إلى كلام مباشرةً عبر المزود المدمج. يمكنك اختبار جودة الصوت وسرعة التوليد الآن.',
    fa: 'سلام! این مدل تبدیل متن به گفتار پوکا از طریق ارائه‌دهنده داخلی فاینال روتر اجرا می‌شود. می‌توانید کیفیت صدا و سرعت آن را همین‌جا آزمایش کنید.',
    bn: 'হ্যালো! এই পোকা টেক্সট-টু-স্পিচ মডেলটি ফাইনাল রাউটারের বিল্ট-ইন প্রোভাইডার থেকে চলছে। আপনি এখানে কণ্ঠের মান ও গতি লাইভ পরীক্ষা করতে পারবেন।',
    tr: 'Merhaba! Bu Pokka metin-konuşma modeli FinalRouter yerleşik sağlayıcısı üzerinden çalışıyor. Ses kalitesini ve hızını burada canlı olarak test edebilirsiniz.',
    fr: 'Bonjour ! Ce modèle de synthèse vocale Pokka fonctionne directement depuis le fournisseur intégré. Vous pouvez tester la qualité et la rapidité de la voix en direct.',
    de: 'Hallo! Dieses Pokka-Sprachmodell läuft direkt über den integrierten Anbieter von FinalRouter. Sie können Klangqualität und Geschwindigkeit hier live testen.',
    es: '¡Hola! Este modelo de texto a voz Pokka se ejecuta desde el proveedor integrado de FinalRouter. Puedes probar la calidad y velocidad de la voz en vivo aquí.',
    it: 'Ciao! Questo modello di sintesi vocale Pokka funziona dal provider integrato di FinalRouter. Puoi testare la qualità e la velocità della voce dal vivo qui.',
    pt: 'Olá! Este modelo de texto para fala Pokka está sendo executado pelo provedor integrado. Você pode testar a qualidade e a velocidade da voz ao vivo aqui.',
    ru: 'Привет! Эта модель синтеза речи Pokka работает через встроенный провайдер FinalRouter. Вы можете проверить качество и скорость голоса прямо сейчас.',
    zh: '你好！这是在 FinalRouter 内置提供商中运行的 Pokka 语音合成模型。你可以在这里实时测试语音质量和生成速度。',
    yue: '你好！呢個係喺 FinalRouter 內置供應商入面運行嘅 Pokka 語音合成模型。你可以喺度即時測試語音質素同速度。',
    ja: 'こんにちは！これは FinalRouter の内蔵プロバイダーで動作する Pokka 音声合成モデルです。ここで音質と速度をライブテストできます。',
    ko: '안녕하세요! 이 Pokka 음성 합성 모델은 FinalRouter 내장 공급자에서 실행됩니다. 여기에서 음질과 속도를 실시간으로 테스트할 수 있습니다.',
    cs: 'Ahoj! Tento hlasový model Pokka běží přímo přes vestavěného poskytovatele FinalRouter. Kvalitu a rychlost hlasu si můžete otestovat živě přímo zde.',
    uk: 'Привіт! Ця модель синтезу мовлення Pokka працює через вбудований провайдер FinalRouter. Ви можете перевірити якість та швидкість голосу прямо зараз.',
    id: 'Halo! Model text-to-speech Pokka ini berjalan melalui penyedia bawaan FinalRouter. Anda dapat menguji kualitas suara dan kecepatannya secara langsung di sini.',
    pl: 'Cześć! Ten model syntezy mowy Pokka działa bezpośrednio przez wbudowanego dostawcę FinalRouter. Możesz tutaj na żywo przetestować jakość i szybkość głosu.',
    nl: 'Hallo! Dit Pokka tekst-naar-spraakmodel draait via de ingebouwde provider van FinalRouter. Je kunt de stemkwaliteit en snelheid hier live testen.',
    vi: 'Xin chào! Mô hình chuyển văn bản thành giọng nói Pokka này chạy qua nhà cung cấp tích hợp sẵn. Bạn có thể kiểm tra chất lượng giọng nói và tốc độ trực tiếp tại đây.',
    sv: 'Hej! Den här Pokka-röstmodellen körs via den inbyggda leverantören i FinalRouter. Du kan testa röstkvalitet och hastighet live här.',
    th: 'สวัสดี! โมเดลแปลงข้อความเป็นเสียง Pokka นี้ทำงานผ่านผู้ให้บริการในตัวของ FinalRouter คุณสามารถทดสอบคุณภาพเสียงและความเร็วได้แบบสดๆ ที่นี่',
  }

  function handleSelectTestLang(lang: string) {
    testLang = lang
    const sample = POKKA_SAMPLE_TEXTS[lang]
    if (sample) testText = sample
    if (useRegionFilter && useRegionFilter.split('-')[0] !== lang) {
      useRegionFilter = ''
    }
    const matching = POKKA_NATIVE_VOICES.filter((v) => v.lang === lang)
    if (matching.length && !matching.some((v) => v.id === testVoice)) {
      testVoice = matching[0].id
    }
  }
  function handleSelectTestRegion(val: string) {
    useRegionFilter = val
    if (val) {
      const lang = val.split('-')[0]
      if (lang !== testLang) {
        testLang = lang
        const sample = POKKA_SAMPLE_TEXTS[lang]
        if (sample) testText = sample
      }
      const raw = useMeta?.voices?.length ? useMeta.voices : POKKA_NATIVE_VOICES
      const byRegion = raw.filter((v) => v.lang === lang && v.variety === val)
      if (byRegion.length && !byRegion.some((v) => v.id === testVoice)) {
        testVoice = byRegion[0].id
      }
    }
  }
  let useMeta = $state<{
    languages: string[]
    varieties: string[]
    voices: Array<{ id: string; gender?: string; lang?: string; variety?: string }>
  } | null>(null)
  let useMetaLoaded = $state(false)
  let useRegionFilter = $state('')

  const PARALLEL_WORKER_OPTIONS: SelectOption[] = [
    { value: '1', label: '1 (Sequential · ~627 MB RAM)' },
    { value: '2', label: '2 Parallel (~1.25 GB RAM)' },
    { value: '3', label: '3 Parallel (~1.88 GB RAM)' },
    { value: '4', label: '4 Parallel (~2.51 GB RAM)' },
    { value: '5', label: '5 Parallel (~3.14 GB RAM)' },
  ]
  const CLONE_SCOPE_OPTIONS: SelectOption[] = [
    { value: 'global', label: 'Global (All projects)' },
    { value: 'project', label: 'Project-isolated' },
  ]
  const cloneLangSelectOptions = $derived<SelectOption[]>(
    CLONE_LANG_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
  )
  const useLangSelectOptions = $derived<SelectOption[]>(
    (useMeta?.languages || POKKA_LANGUAGES).map((lg) => ({
      value: lg,
      label: `${POKKA_LANGUAGE_NAMES[lg] || lg} - ${lg}`,
    })),
  )
  const useRegionSelectOptions = $derived.by<SelectOption[]>(() => {
    const allRegions = useMeta?.varieties?.length ? useMeta.varieties : POKKA_REGIONS
    const langRegions = allRegions.filter((reg) => reg.split('-')[0] === testLang)
    if (langRegions.length === 0) {
      return [{ value: '', label: 'Default (No regional variants)' }]
    }
    return [
      { value: '', label: `All regions (${langRegions.length})` },
      ...langRegions.map((reg) => ({
        value: reg,
        label: POKKA_REGION_NAMES[reg] || reg,
      })),
    ]
  })
  const useVoiceSelectOptions = $derived<SelectOption[]>([
    ...useAvailableVoices.map((v) => {
      const known = POKKA_VOICE_MAP.get(v.id)
      const g = formatVoiceGender(v.gender) || known?.gender || ''
      const langFull = POKKA_LANGUAGE_NAMES[v.lang || known?.lang || testLang] || v.lang || testLang
      return {
        value: v.id,
        label: known?.label || `${langFull}${g ? ` - (${g})` : ` - ${v.id}`}`,
        hint: known?.hint || v.id,
      }
    }),
    ...(status?.clones || [])
      .filter((c) => {
        if (c.showInDropdown === false) return false
        const cl = (c.lang || 'all').toLowerCase()
        return cl === 'all' || cl === testLang
      })
      .map((c, idx) => {
        const cl = (c.lang || 'all').toLowerCase()
        const langLabel = cl === 'all' ? 'All' : (POKKA_LANGUAGE_NAMES[cl] || cl)
        return {
          value: c.id,
          label: `★ ${c.name} - (${langLabel})`,
          hint: `Custom clone (${c.scope})`,
          ...(idx === 0 ? { divider: 'by cloned voices' } : {}),
        }
      }),
  ])
  const sheetLangSelectOptions = $derived<SelectOption[]>(
    POKKA_LANGUAGES.slice(0, 10).map((lg) => ({
      value: lg,
      label: `${POKKA_LANGUAGE_NAMES[lg] || lg} - ${lg}`,
    })),
  )
  const sheetVoiceSelectOptions = $derived.by<SelectOption[]>(() => {
    const matching = POKKA_NATIVE_VOICES.filter((v) => v.lang === testLang)
    return [
      { value: '', label: '(auto for language)' },
      ...matching.map((v) => ({
        value: v.id,
        label: v.label,
        hint: v.hint,
      })),
      ...(status?.clones || [])
        .filter((c) => {
          if (c.showInDropdown === false) return false
          const cl = (c.lang || 'all').toLowerCase()
          return cl === 'all' || cl === testLang
        })
        .map((c, idx) => {
          const cl = (c.lang || 'all').toLowerCase()
          const langLabel = cl === 'all' ? 'All' : (POKKA_LANGUAGE_NAMES[cl] || cl)
          return {
            value: c.id,
            label: `★ ${c.name} - (${langLabel})`,
            hint: `Custom clone (${c.scope})`,
            ...(idx === 0 ? { divider: 'by cloned voices' } : {}),
          }
        }),
    ]
  })

  let useAvailableVoices = $derived.by(() => {
    const raw = useMeta?.voices?.length ? useMeta.voices : POKKA_NATIVE_VOICES
    const enriched = raw.map((v) => {
      const known = POKKA_VOICE_MAP.get(v.id)
      return {
        id: v.id,
        gender: v.gender || known?.gender || '',
        lang: v.lang || known?.lang || '',
        variety: v.variety || known?.variety || '',
      }
    })
    const byLang = enriched.filter((v) => v.lang === testLang)
    if (useRegionFilter) {
      const byRegion = byLang.filter((v) => v.variety === useRegionFilter)
      return byRegion.length ? byRegion : byLang
    }
    return byLang
  })

  async function openUseTab() {
    activeTab = 'use'
    if (useMetaLoaded || !status?.loaded) return
    try {
      const res = await fetch('/api/media-providers/builtin/pokka/meta')
      if (res.ok) {
        const data = await safeJson(res)
        if (data && (data.voices || data.languages)) {
          useMeta = {
            languages: Array.isArray(data.languages) ? data.languages : POKKA_LANGUAGES,
            varieties: Array.isArray(data.varieties) ? data.varieties : POKKA_REGIONS,
            voices: Array.isArray(data.voices)
              ? data.voices.map((v: any) => {
                  const id = typeof v === 'string' ? v : String(v.id || v.name || '')
                  const known = POKKA_VOICE_MAP.get(id)
                  return typeof v === 'string'
                    ? {
                        id,
                        gender: known?.gender || '',
                        lang: known?.lang || '',
                        variety: known?.variety || '',
                      }
                    : {
                        id,
                        gender: String(v.gender || known?.gender || ''),
                        lang: String(v.lang || v.language || known?.lang || ''),
                        variety: String(v.variety || v.region || known?.variety || ''),
                      }
                })
              : [],
          }
          useMetaLoaded = true
        }
      }
    } catch {
      // fallback to static defaults
    }
  }

  // Main detail-page connected tabs: Setup | Analytics | Use (includes Customize & Edit)
  let activeTab = $state<'setup' | 'analytics' | 'use'>('setup')

  // Lazy-loaded collapsible logs (only fetched when user expands logs)
  let logsExpanded = $state(false)
  let logsLoading = $state(false)
  let logsLines = $state<string[]>([])
  let logsError = $state('')

  async function loadLogsOnce() {
    logsLoading = true
    logsError = ''
    try {
      const res = await fetch('/api/media-providers/builtin/pokka/logs')
      const data = await safeJson(res)
      if (!res.ok) throw new Error(data.error || 'Failed to load logs')
      logsLines = [...(data.installLogs || []), ...(data.workerLogs || [])]
    } catch (err) {
      logsError = err instanceof Error ? err.message : String(err)
    } finally {
      logsLoading = false
    }
  }

  function toggleLogs() {
    logsExpanded = !logsExpanded
    if (logsExpanded) void loadLogsOnce()
  }

  // Right-side Edit & Test sheet state
  let sheetOpen = $state(false)
  let sheetTab = $state<'edit' | 'test'>('edit')
  let showAddCloneForm = $state(false)
  let editCfg = $state<PokkaConfig | null>(null)
  let savingCfg = $state(false)
  let cfgSavedMsg = $state('')

  // Allowed API voices & capabilities (saved to config.json, enforced on /v1/audio/speech)
  const STUDIO_VOICE_OPTIONS = [
    { id: 'ur', label: 'ur — Urdu (Female)' },
    { id: 'hi-m', label: 'hi-m — Hindi (Male)' },
    { id: 'hi', label: 'hi — Hindi (Female)' },
    { id: 'en-gb-m2', label: 'en-gb-m2 — English GB' },
  ]
  let allowedLanguages = $state<string[]>([])
  let allowedGenders = $state<string[]>(['male', 'female'])
  let allowedVoices = $state<string[]>([])
  let apiCapabilities = $state({
    allowClones: true,
    allowTempOverride: true,
    allowSeedOverride: true,
    allowPauseOverride: true,
    allowStreaming: true,
  })
  let savingCaps = $state(false)
  let capsSavedMsg = $state('')
  let parallelWorkers = $state(1)
  let savingWorkers = $state(false)

  async function handleParallelWorkersChange(next: number) {
    parallelWorkers = Math.max(1, Math.min(8, next))
    savingWorkers = true
    actionError = ''
    try {
      const res = await fetch('/api/media-providers/builtin/pokka/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parallelWorkers }),
      })
      if (!res.ok) throw new Error('Failed to save parallel workers')
      actionMessage = `Parallel workers set to ${parallelWorkers} (estimated RAM: ~${(parallelWorkers * 0.63).toFixed(2)} GB). Reload toggle OFF→ON to apply.`
      await fetchStatus(true)
    } catch (err) {
      actionError = err instanceof Error ? err.message : String(err)
    } finally {
      savingWorkers = false
    }
  }

  function toggleAllowedLanguage(lang: string) {
    if (allowedLanguages.includes(lang)) {
      allowedLanguages = allowedLanguages.filter((l) => l !== lang)
    } else {
      allowedLanguages = [...allowedLanguages, lang]
    }
    capsSavedMsg = ''
  }

  function toggleAllowedGender(gender: 'male' | 'female') {
    if (allowedGenders.includes(gender)) {
      allowedGenders = allowedGenders.filter((g) => g !== gender)
    } else {
      allowedGenders = [...allowedGenders, gender]
    }
    capsSavedMsg = ''
  }

  function toggleAllowedVoice(voiceId: string) {
    if (allowedVoices.includes(voiceId)) {
      allowedVoices = allowedVoices.filter((v) => v !== voiceId)
    } else {
      allowedVoices = [...allowedVoices, voiceId]
    }
    capsSavedMsg = ''
  }

  async function safeJson(res: Response): Promise<any> {
    const text = await res.text()
    if (!text.trim()) {
      throw new Error(`Empty response from server (HTTP ${res.status})`)
    }
    try {
      return JSON.parse(text)
    } catch {
      throw new Error(`Invalid JSON from server (HTTP ${res.status}): ${text.slice(0, 120)}`)
    }
  }

  async function handleSaveAllowedOptions() {
    savingCaps = true
    capsSavedMsg = ''
    actionError = ''
    try {
      const res = await fetch('/api/media-providers/builtin/pokka/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allowedLanguages, allowedGenders, allowedVoices, apiCapabilities }),
      })
      const data = await safeJson(res)
      if (!res.ok) throw new Error(data.error || 'Failed to save allowed options')
      capsSavedMsg = `Saved (${allowedLanguages.length || 'all'} languages · ${allowedGenders.length === 2 ? 'Male & Female' : allowedGenders.join('/') || 'none'} · ${allowedVoices.length || 'all'} voices).`
      await fetchStatus(true)
    } catch (err) {
      actionError = err instanceof Error ? err.message : String(err)
    } finally {
      savingCaps = false
    }
  }

  // Test TTS state (used inside RightSheet)
  let testText = $state('السلام علیکم! یہ پوکا ماڈل فائنل راؤٹر کے بلٹ ان پرووائیڈر سے چل رہا ہے۔')
  let testLang = $state('ur')
  let testVoice = $state('ur')
  let testTemp = $state(0.25)
  let testSeed = $state(470)
  let testPauseSeconds = $state(0.22)
  let testParagraphPauseSeconds = $state(0.45)
  let testPlaybackSpeed = $state(1.0)
  let step3AudioEl = $state<HTMLAudioElement | null>(null)
  let testStreamChunkTokens = $state('')

  $effect(() => {
    if (step3AudioEl) {
      step3AudioEl.playbackRate = testPlaybackSpeed
    }
  })
  const STREAM_CHUNK_OPTIONS: SelectOption[] = [
    { value: '', label: 'Auto (Recommended)' },
    { value: '40', label: 'Small (40 tokens · Fastest start)' },
    { value: '80', label: 'Medium (80 tokens · Balanced)' },
    { value: '120', label: 'Large (120 tokens · Smoother)' },
    { value: '180', label: 'Extra Large (180 tokens)' },
  ]
  let testRunning = $state(false)
  let testElapsedMs = $state(0)
  let testLastGenMs = $state(0)
  let testStreaming = $state(false)
  let streamStatus = $state('')
  let streamChunks = $state<Array<{ index: number; durationMs: number; elapsedMs: number; bytes: number; text?: string }>>([])
  let streamSegments = $state<Array<{ index: number; text: string; tokens: number; seconds: number; elapsedMs: number }>>([])
  let streamTotalDurationMs = $state(0)
  let streamTtfaMs = $state(0)
  let streamDoneMs = $state(0)
  let testErr = $state('')
  let testAudioUrl = $state('')
  let testStats = $state<{
    duration_s: number
    gen_s: number
    rt: number
    ttfa_ms: number
    chunks: number
    chars_per_sec?: number
    backend?: string
    memory?: { rssMB: number }
  } | null>(null)

  async function fetchStatus(silent = false) {
    if (!silent) loadingStatus = true
    try {
      const qs = activeProjectId.trim() ? `?projectId=${encodeURIComponent(activeProjectId.trim())}` : ''
      const res = await fetch(`/api/media-providers/builtin/pokka/status${qs}`)
      const data = (await safeJson(res)) as PokkaStatus
      if (!res.ok) throw new Error((data as any)?.error || `Status HTTP ${res.status}`)
      status = data
      if (!editCfg && data?.config) {
        editCfg = { ...data.config }
        testLang = data.config.defaultLang || 'ur'
        testVoice = data.config.defaultVoice || 'ur'
        testTemp = data.config.temp ?? 0.25
        testSeed = data.config.seed ?? 470
        testPauseSeconds = data.config.pauseSeconds ?? 0.22
        testParagraphPauseSeconds = data.config.paragraphPauseSeconds ?? 0.45
        parallelWorkers = Math.max(1, Math.min(8, Number(data.config.parallelWorkers) || 1))
        allowedLanguages = Array.isArray(data.config.allowedLanguages) ? [...data.config.allowedLanguages] : []
        allowedGenders = Array.isArray(data.config.allowedGenders) && data.config.allowedGenders.length > 0 ? [...data.config.allowedGenders] : ['male', 'female']
        allowedVoices = Array.isArray(data.config.allowedVoices) ? [...data.config.allowedVoices] : []
        if (data.config.apiCapabilities) {
          apiCapabilities = { ...apiCapabilities, ...data.config.apiCapabilities }
        }
      }
    } catch (err) {
      actionError = err instanceof Error ? err.message : String(err)
    } finally {
      loadingStatus = false
    }
  }

  let analyticsLoading = $state(false)

  async function openAnalyticsTab() {
    activeTab = 'analytics'
    analyticsLoading = true
    try {
      await fetchStatus(true)
    } finally {
      analyticsLoading = false
    }
  }

  async function refreshAnalytics() {
    analyticsLoading = true
    try {
      await fetchStatus(true)
    } finally {
      analyticsLoading = false
    }
  }

  onMount(() => {
    void fetchStatus()
    pollTimer = setInterval(() => {
      if (status?.starting || status?.installInProgress) {
        void fetchStatus(true)
      }
    }, 2500)
  })

  onDestroy(() => {
    if (pollTimer) clearInterval(pollTimer)
    if (testAudioUrl) URL.revokeObjectURL(testAudioUrl)
  })

  async function handleInstall() {
    actionBusy = 'install'
    actionError = ''
    actionMessage = 'Installing pokka package & downloading model weights…'
    try {
      const res = await fetch('/api/media-providers/builtin/pokka/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ downloadWeights: true }),
      })
      const data = await safeJson(res)
      if (!res.ok) throw new Error(data.error || 'Install failed')
      actionMessage = 'Install / download started — check logs below.'
      await fetchStatus(true)
    } catch (err) {
      actionError = err instanceof Error ? err.message : String(err)
    } finally {
      actionBusy = null
    }
  }

  async function handleLoad() {
    actionBusy = 'load'
    actionError = ''
    actionMessage = 'Loading Pokka model into memory…'
    try {
      const res = await fetch('/api/media-providers/builtin/pokka/load', { method: 'POST' })
      const data = await safeJson(res)
      if (!res.ok) throw new Error(data.error || 'Load failed')
      actionMessage = data.status === 'already_loaded' ? 'Pokka is already loaded and ready.' : 'Loading started (~5–20s)…'
      await fetchStatus(true)
    } catch (err) {
      actionError = err instanceof Error ? err.message : String(err)
    } finally {
      actionBusy = null
    }
  }

  async function handleUnload() {
    actionBusy = 'unload'
    actionError = ''
    actionMessage = 'Stopping Pokka worker & freeing RAM…'
    try {
      const res = await fetch('/api/media-providers/builtin/pokka/unload', { method: 'POST' })
      const data = await safeJson(res)
      if (!res.ok) throw new Error(data.error || 'Unload failed')
      actionMessage = 'Pokka worker stopped and RAM freed.'
      await fetchStatus(true)
    } catch (err) {
      actionError = err instanceof Error ? err.message : String(err)
    } finally {
      actionBusy = null
    }
  }

  function openSheet(tab: 'edit' | 'test' = 'edit') {
    if (status?.config) editCfg = { ...status.config }
    sheetTab = tab
    cfgSavedMsg = ''
    sheetOpen = true
  }

  async function handleSaveConfig() {
    if (!editCfg) return
    savingCfg = true
    cfgSavedMsg = ''
    actionError = ''
    try {
      const res = await fetch('/api/media-providers/builtin/pokka/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editCfg),
      })
      const data = await safeJson(res)
      if (!res.ok) throw new Error(data.error || 'Failed to save config')
      editCfg = { ...data.config }
      cfgSavedMsg = 'Configuration saved to providers/media-providers/built-in/pokka/config.json'
      await fetchStatus(true)
    } catch (err) {
      actionError = err instanceof Error ? err.message : String(err)
    } finally {
      savingCfg = false
    }
  }

  function fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => {
        const res = String(r.result || '')
        resolve(res.includes(',') ? res.split(',')[1] : res)
      }
      r.onerror = reject
      r.readAsDataURL(file)
    })
  }

  function setCloneAudioFile(file: File | null) {
    if (clonePreviewUrl) {
      URL.revokeObjectURL(clonePreviewUrl)
      clonePreviewUrl = ''
    }
    cloneFile = file
    if (file) {
      clonePreviewUrl = URL.createObjectURL(file)
    }
  }

  function clearCloneAudio() {
    setCloneAudioFile(null)
    if (cloneFileInputEl) cloneFileInputEl.value = ''
  }

  async function convertBlobToWavFile(blob: Blob): Promise<File> {
    try {
      const arrayBuf = await blob.arrayBuffer()
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      const ctx = new AudioCtx()
      try {
        const decoded = await ctx.decodeAudioData(arrayBuf.slice(0))
        const len = decoded.length
        const chCount = decoded.numberOfChannels
        const mono = new Float32Array(len)
        for (let c = 0; c < chCount; c++) {
          const data = decoded.getChannelData(c)
          for (let i = 0; i < len; i++) mono[i] += data[i] / chCount
        }
        const i16 = new Int16Array(len)
        for (let i = 0; i < len; i++) {
          const s = Math.max(-1, Math.min(1, mono[i]))
          i16[i] = s < 0 ? s * 0x8000 : s * 0x7fff
        }
        const wavBlob = pcm16ChunksToWavBlob([i16], decoded.sampleRate)
        return new File([wavBlob], `recorded_${Date.now()}.wav`, { type: 'audio/wav' })
      } finally {
        void ctx.close()
      }
    } catch {
      const ext = blob.type.includes('ogg') ? 'ogg' : 'webm'
      return new File([blob], `recorded_${Date.now()}.${ext}`, { type: blob.type || 'audio/webm' })
    }
  }

  async function startCloneRecording() {
    cloneErr = ''
    cloneMsg = ''
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      cloneErr = 'Microphone recording is not supported in this browser.'
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      cloneRecStream = stream
      cloneRecChunks = []
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
          ? 'audio/ogg;codecs=opus'
          : ''
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream)
      cloneMediaRecorder = recorder
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) cloneRecChunks.push(e.data)
      }
      recorder.onstop = async () => {
        if (cloneRecTimer) {
          clearInterval(cloneRecTimer)
          cloneRecTimer = null
        }
        cloneRecording = false
        if (cloneRecStream) {
          cloneRecStream.getTracks().forEach((t) => t.stop())
          cloneRecStream = null
        }
        const rawBlob = new Blob(cloneRecChunks, { type: recorder.mimeType || 'audio/webm' })
        cloneRecChunks = []
        if (rawBlob.size > 0) {
          const wavFile = await convertBlobToWavFile(rawBlob)
          setCloneAudioFile(wavFile)
        }
      }
      recorder.start()
      cloneRecording = true
      cloneRecSeconds = 0
      const t0 = performance.now()
      cloneRecTimer = setInterval(() => {
        const elapsed = (performance.now() - t0) / 1000
        if (elapsed >= CLONE_MAX_RECORD_SECONDS) {
          cloneRecSeconds = CLONE_MAX_RECORD_SECONDS
          stopCloneRecording()
        } else {
          cloneRecSeconds = elapsed
        }
      }, 100)
    } catch (err) {
      cloneErr = err instanceof Error ? err.message : 'Microphone permission denied.'
      cloneRecording = false
    }
  }

  function stopCloneRecording() {
    if (cloneMediaRecorder && cloneMediaRecorder.state !== 'inactive') {
      cloneMediaRecorder.stop()
    }
  }

  async function handleSaveClone() {
    cloneErr = ''
    cloneMsg = ''
    const name = cloneName.trim()
    if (!name) {
      cloneErr = 'Please enter a voice name first.'
      return
    }
    if (!cloneLang) {
      cloneErr = 'Please select a language (Urdu, English, etc.) first.'
      return
    }
    if (!cloneFile) {
      cloneErr = 'Choose an audio file or record your voice first.'
      return
    }
    cloneBusy = true
    try {
      const audio_b64 = await fileToBase64(cloneFile)
      const res = await fetch('/api/media-providers/builtin/pokka/clone/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          lang: cloneLang,
          showInDropdown: cloneShowInDropdown,
          audio_b64,
          filename: cloneFile.name,
          max_ref_seconds: cloneMaxRef,
          scope: 'global',
          projectId: null,
        }),
      })
      const data = await safeJson(res)
      if (!res.ok) throw new Error(data.error || 'Failed to save clone')
      cloneName = ''
      cloneLang = ''
      cloneShowInDropdown = true
      clearCloneAudio()
      cloneMsg = `Saved '${data.name}' (${data.scope}${data.projectId ? `: ${data.projectId}` : ''}) in ${data.encode_ms} ms.`
      await fetchStatus(true)
    } catch (err) {
      cloneErr = err instanceof Error ? err.message : String(err)
    } finally {
      cloneBusy = false
    }
  }

  let playingCloneKey = $state<string | null>(null)
  let clonePlaybackAudio: HTMLAudioElement | null = null

  function cloneRowKey(clone: PokkaClone): string {
    return `${clone.scope}:${clone.projectId || ''}:${clone.name}`
  }

  function cloneAudioUrl(clone: PokkaClone): string {
    const q = new URLSearchParams({ name: clone.name, scope: clone.scope })
    if (clone.projectId) q.set('projectId', clone.projectId)
    return `/api/media-providers/builtin/pokka/clone/audio?${q.toString()}`
  }

  function stopClonePlayback() {
    if (clonePlaybackAudio) {
      clonePlaybackAudio.pause()
      clonePlaybackAudio.currentTime = 0
      clonePlaybackAudio = null
    }
    playingCloneKey = null
  }

  function togglePlayClone(clone: PokkaClone) {
    const key = cloneRowKey(clone)
    if (playingCloneKey === key) {
      stopClonePlayback()
      return
    }
    stopClonePlayback()
    const audio = new Audio(cloneAudioUrl(clone))
    clonePlaybackAudio = audio
    playingCloneKey = key
    audio.onended = () => {
      if (playingCloneKey === key) stopClonePlayback()
    }
    audio.onerror = () => {
      if (playingCloneKey === key) {
        cloneErr = `Could not play audio for "${clone.name}".`
        stopClonePlayback()
      }
    }
    audio.play().catch((err) => {
      if (playingCloneKey === key) {
        cloneErr = err instanceof Error ? err.message : String(err)
        stopClonePlayback()
      }
    })
  }

  async function handleToggleCloneDropdown(clone: PokkaClone, next: boolean) {
    try {
      await fetch('/api/media-providers/builtin/pokka/clone/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: clone.name,
          scope: clone.scope,
          projectId: clone.projectId || activeProjectId.trim() || null,
          lang: clone.lang || 'all',
          showInDropdown: next,
        }),
      })
      await fetchStatus(true)
    } catch (err) {
      cloneErr = err instanceof Error ? err.message : String(err)
    }
  }

  async function handleDeleteClone(clone: PokkaClone) {
    if (!confirm(`Delete cloned voice "${clone.name}" (${clone.scope})?`)) return
    if (playingCloneKey === cloneRowKey(clone)) stopClonePlayback()
    try {
      await fetch('/api/media-providers/builtin/pokka/clone/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: clone.name,
          scope: clone.scope,
          projectId: clone.projectId || activeProjectId.trim() || null,
        }),
      })
      await fetchStatus(true)
    } catch (err) {
      cloneErr = err instanceof Error ? err.message : String(err)
    }
  }

  async function handleRunTest() {
    testErr = ''
    testStats = null
    if (!testText.trim()) return
    testRunning = true
    testElapsedMs = 0
    testLastGenMs = 0
    const t0 = performance.now()
    const timer = setInterval(() => {
      testElapsedMs = Math.round(performance.now() - t0)
    }, 50)
    try {
      const res = await fetch('/api/media-providers/builtin/pokka/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: testText.trim(),
          lang: testLang,
          voice: testVoice || null,
          temp: testTemp,
          seed: testSeed,
          pause_seconds: testPauseSeconds,
          paragraph_pause_seconds: testParagraphPauseSeconds,
          projectId: activeProjectId.trim() || null,
        }),
      })
      const data = await safeJson(res)
      if (!res.ok || !data.audio_b64) throw new Error(data.error || 'Generation failed')
      const bytes = Uint8Array.from(atob(data.audio_b64), (c) => c.charCodeAt(0))
      const blob = new Blob([bytes], { type: 'audio/wav' })
      if (testAudioUrl) URL.revokeObjectURL(testAudioUrl)
      testAudioUrl = URL.createObjectURL(blob)
      testLastGenMs = Math.round(performance.now() - t0)
      testStats = {
        duration_s: data.duration_s,
        gen_s: data.gen_s,
        rt: data.rt,
        ttfa_ms: data.ttfa_ms,
        chunks: data.chunks,
        chars_per_sec: data.chars_per_sec,
        backend: data.backend,
        memory: data.memory,
      }
      await fetchStatus(true)
    } catch (err) {
      testErr = err instanceof Error ? err.message : String(err)
      testLastGenMs = 0
    } finally {
      clearInterval(timer)
      testRunning = false
    }
  }

  function pcm16ChunksToWavBlob(chunks: Int16Array[], sampleRate: number): Blob {
    let totalSamples = 0
    for (const c of chunks) totalSamples += c.length
    const dataBytes = totalSamples * 2
    const buf = new ArrayBuffer(44 + dataBytes)
    const view = new DataView(buf)
    const writeStr = (off: number, s: string) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i))
    }
    writeStr(0, 'RIFF')
    view.setUint32(4, 36 + dataBytes, true)
    writeStr(8, 'WAVE')
    writeStr(12, 'fmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true)
    view.setUint16(22, 1, true)
    view.setUint32(24, sampleRate, true)
    view.setUint32(28, sampleRate * 2, true)
    view.setUint16(32, 2, true)
    view.setUint16(34, 16, true)
    writeStr(36, 'data')
    view.setUint32(40, dataBytes, true)
    const out = new Int16Array(buf, 44, totalSamples)
    let offset = 0
    for (const c of chunks) {
      out.set(c, offset)
      offset += c.length
    }
    return new Blob([buf], { type: 'audio/wav' })
  }

  async function handleRunStream() {
    if (!testText.trim()) return
    testStreaming = true
    testErr = ''
    streamStatus = 'Connecting stream…'
    streamChunks = []
    streamSegments = []
    streamTotalDurationMs = 0
    streamTtfaMs = 0
    streamDoneMs = 0
    testStats = null
    if (testAudioUrl) {
      URL.revokeObjectURL(testAudioUrl)
      testAudioUrl = ''
    }
    let audioCtx: AudioContext | null = null
    try {
      const res = await fetch('/api/media-providers/builtin/pokka/proxy/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: testText.trim(),
          lang: testLang,
          voice: testVoice || null,
          variety: useRegionFilter || null,
          temp: testTemp,
          seed: testSeed,
          pause_seconds: testPauseSeconds,
          paragraph_pause_seconds: testParagraphPauseSeconds,
          max_tokens_per_chunk: testStreamChunkTokens ? Number(testStreamChunkTokens) : null,
          projectId: activeProjectId.trim() || null,
        }),
      })
      if (!res.ok || !res.body) {
        const errData = await safeJson(res)
        throw new Error((errData as any)?.error || `Stream HTTP ${res.status}`)
      }
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      audioCtx = new AudioCtx()
      let nextPlayTime = audioCtx.currentTime
      let sampleRate = 24000
      let ttfaMs = 0
      let chunkCount = 0
      let totalDurationMs = 0
      const allChunks: Int16Array[] = []
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''
        for (const raw of lines) {
          const line = raw.trim()
          if (!line) continue
          let msg: any
          try {
            msg = JSON.parse(line)
          } catch {
            continue
          }
          if (msg.type === 'error') throw new Error(msg.error || 'Stream error')
          if (msg.type === 'chunk' && msg.pcm16_b64) {
            chunkCount += 1
            sampleRate = Number(msg.sample_rate) || 24000
            if (chunkCount === 1) {
              ttfaMs = Number(msg.elapsed_ms) || 0
              streamTtfaMs = ttfaMs
            }
            const durMs = Number(msg.duration_ms) || 0
            const elapMs = Number(msg.elapsed_ms) || 0
            totalDurationMs += durMs
            streamTotalDurationMs = totalDurationMs
            const bin = atob(msg.pcm16_b64)
            const bytes = new Uint8Array(bin.length)
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
            const i16 = new Int16Array(bytes.buffer)
            allChunks.push(i16)
            streamChunks = [
              ...streamChunks,
              {
                index: chunkCount,
                durationMs: durMs,
                elapsedMs: elapMs,
                bytes: bytes.length,
                text: msg.text ? String(msg.text) : undefined,
              },
            ]
            const f32 = new Float32Array(i16.length)
            for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 32768.0
            const audioBuf = audioCtx.createBuffer(1, f32.length, sampleRate)
            audioBuf.copyToChannel(f32, 0)
            const src = audioCtx.createBufferSource()
            src.buffer = audioBuf
            src.playbackRate.value = testPlaybackSpeed
            src.connect(audioCtx.destination)
            const startAt = Math.max(audioCtx.currentTime, nextPlayTime)
            src.start(startAt)
            nextPlayTime = startAt + audioBuf.duration / testPlaybackSpeed
            streamStatus = `Streaming chunk #${chunkCount} · TTFA ${(ttfaMs / 1000).toFixed(2)}s / ${Math.round(ttfaMs)} ms`
          } else if (msg.type === 'segment') {
            const segIdx = Number(msg.index) || streamSegments.length + 1
            const segText = String(msg.text || '')
            streamSegments = [
              ...streamSegments,
              {
                index: segIdx,
                text: segText,
                tokens: Number(msg.tokens) || 0,
                seconds: Number(msg.seconds) || 0,
                elapsedMs: Number(msg.elapsed_ms) || 0,
              },
            ]
            if (segText) {
              streamChunks = streamChunks.map((ch) =>
                ch.index === segIdx && !ch.text ? { ...ch, text: segText } : ch,
              )
            }
          } else if (msg.type === 'done') {
            if (Array.isArray(msg.segments) && msg.segments.length > streamSegments.length) {
              streamSegments = msg.segments.map((s: any, i: number) => ({
                index: Number(s.index) || i + 1,
                text: String(s.text || ''),
                tokens: Number(s.tokens) || 0,
                seconds: Number(s.seconds) || 0,
                elapsedMs: Number(msg.total_ms) || 0,
              }))
              streamChunks = streamChunks.map((ch) => {
                if (ch.text) return ch
                const match = streamSegments.find((s) => s.index === ch.index)
                return match?.text ? { ...ch, text: match.text } : ch
              })
            }
            streamDoneMs = Number(msg.total_ms) || 0
            const genS = streamDoneMs / 1000
            const durS = totalDurationMs / 1000
            testStats = {
              duration_s: Number(durS.toFixed(2)),
              gen_s: Number(genS.toFixed(2)),
              rt: durS > 0 ? Number((genS / durS).toFixed(2)) : 0,
              ttfa_ms: Math.round(ttfaMs),
              chunks: chunkCount,
              chars_per_sec: genS > 0 ? Math.round(testText.trim().length / genS) : 0,
            }
          }
        }
      }
      if (allChunks.length > 0) {
        testAudioUrl = URL.createObjectURL(pcm16ChunksToWavBlob(allChunks, sampleRate))
      }
      streamStatus = ''
    } catch (err) {
      testErr = err instanceof Error ? err.message : String(err)
      streamStatus = ''
    } finally {
      testStreaming = false
      if (audioCtx) {
        setTimeout(() => audioCtx?.close().catch(() => {}), 5000)
      }
    }
  }

  function fmtMB(mb: number | undefined): string {
    if (!mb || mb <= 0) return '0 MB'
    if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`
    return `${mb.toFixed(1)} MB`
  }
</script>

<div class="pokka-panel flex flex-col">
  <!-- Connected Folder Tabs -->
  <div class="flex items-end gap-1.5 px-2 -mb-px relative z-10" role="tablist" aria-label="Pokka sections">
    <button
      type="button"
      role="tab"
      aria-selected={activeTab === 'setup'}
      onclick={() => (activeTab = 'setup')}
      class="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-t-xl border transition-colors cursor-pointer {activeTab === 'setup'
        ? 'bg-surface text-text-main border-border-subtle border-b-surface'
        : 'bg-sidebar/60 text-text-muted border-transparent hover:text-text-main hover:bg-surface-2/60'}"
    >
      <span class="material-symbols-outlined text-sm">build</span>
      Setup
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={activeTab === 'analytics'}
      onclick={() => void openAnalyticsTab()}
      class="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-t-xl border transition-colors cursor-pointer {activeTab === 'analytics'
        ? 'bg-surface text-text-main border-border-subtle border-b-surface'
        : 'bg-sidebar/60 text-text-muted border-transparent hover:text-text-main hover:bg-surface-2/60'}"
    >
      <span class="material-symbols-outlined text-sm">monitoring</span>
      Analytics
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={activeTab === 'use'}
      onclick={() => void openUseTab()}
      class="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-t-xl border transition-colors cursor-pointer {activeTab === 'use'
        ? 'bg-surface text-text-main border-border-subtle border-b-surface'
        : 'bg-sidebar/60 text-text-muted border-transparent hover:text-text-main hover:bg-surface-2/60'}"
    >
      <span class="material-symbols-outlined text-sm">tune</span>
      Use
    </button>
  </div>

  <!-- Seamless Connected Panel Body -->
  <div class="bg-surface border border-border-subtle rounded-b-[14px] rounded-tr-[14px] shadow-[var(--shadow-soft)] p-6 flex flex-col gap-6">
    {#if activeTab === 'setup'}
      <!-- SETUP TAB -->
      <div class="flex flex-col gap-4">
        <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div class="min-w-0">
            <h2 class="text-lg font-semibold text-text-main tracking-tight">Built-in Setup &amp; Runtime</h2>
            <p class="text-xs text-text-muted font-mono truncate mt-0.5" title={status?.disk.providerFolderPath}>
              {status?.disk.providerFolderPath || 'providers/media-providers/built-in/pokka'}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <div class="inline-flex items-center gap-2 h-8 px-3 rounded-lg border border-border bg-surface-2">
              <span class="text-xs font-medium {actionBusy === 'unload' ? 'text-amber-600 dark:text-amber-400' : (actionBusy === 'load' || status?.starting) ? 'text-primary' : status?.loaded ? 'text-emerald-600 dark:text-emerald-400' : 'text-text-muted'}">
                {actionBusy === 'unload'
                  ? 'Stopping…'
                  : (actionBusy === 'load' || status?.starting)
                    ? 'Loading…'
                    : status?.loaded
                      ? 'Enabled (Loaded)'
                      : 'Disabled (Idle)'}
              </span>
              <Toggle
                size="sm"
                checked={actionBusy === 'unload' ? false : Boolean(status?.loaded || status?.starting || actionBusy === 'load')}
                disabled={actionBusy === 'load' || actionBusy === 'unload' || Boolean(status?.starting)}
                onChange={(next) => {
                  if (next) void handleLoad()
                  else void handleUnload()
                }}
              />
              {#if actionBusy === 'load' || actionBusy === 'unload' || status?.starting}
                <span
                  class="inline-block w-3.5 h-3.5 rounded-full border-2 border-primary/30 border-t-primary animate-spin shrink-0"
                  role="status"
                  aria-label="Working"
                ></span>
              {/if}
            </div>
          </div>
        </div>

        {#if actionMessage}
          <div class="text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2">
            {actionMessage}
          </div>
        {/if}
        {#if actionError || status?.lastError || status?.installError}
          <div class="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
            {actionError || status?.installError || status?.lastError}
          </div>
        {/if}

        <!-- Model Specifications & Capabilities -->
        <div class="rounded-xl border border-border bg-sidebar/30 p-4 flex flex-col gap-3">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h3 class="text-xs font-semibold text-text-main uppercase tracking-wider flex items-center gap-1.5">
              <span class="material-symbols-outlined text-sm text-primary">info</span>
              Model Specifications
            </h3>
            <div class="flex items-center gap-1.5 flex-wrap">
              <a
                href="https://pokka.bgub.dev/demo"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-border bg-surface hover:bg-surface-2 text-text-main text-[11px] font-medium transition-colors"
                title="Open official online Pokka live demo"
              >
                <span class="material-symbols-outlined text-xs text-primary">open_in_new</span>
                Live Online Demo
              </a>
              <Badge variant="default" size="sm">pokka-tts v1.0.5</Badge>
              <Badge tone="primary" size="sm">bgub/pokka</Badge>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-surface/60">
              <span class="text-text-muted">Languages</span>
              <span class="font-semibold text-text-main">25 supported</span>
            </div>
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-surface/60">
              <span class="text-text-muted">Voices</span>
              <span class="font-semibold text-text-main">40 (21 Male · 19 Female)</span>
            </div>
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-surface/60">
              <span class="text-text-muted">Region / Accent Control</span>
              <span class="font-semibold text-emerald-600 dark:text-emerald-400">Yes (10 varieties)</span>
            </div>
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-surface/60">
              <span class="text-text-muted">Voice Cloning</span>
              <span class="font-semibold text-emerald-600 dark:text-emerald-400">Yes (5s zero-shot)</span>
            </div>
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-surface/60">
              <span class="text-text-muted">Expected RAM</span>
              <span class="font-mono text-text-main">~627 MB – 1.2 GB</span>
            </div>
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-surface/60">
              <span class="text-text-muted">Expected ROM / Disk</span>
              <span class="font-mono text-text-main">~498 MB – 750 MB</span>
            </div>
          </div>

          <div class="flex flex-col gap-1.5 text-[11px] pt-2 border-t border-border/60">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <strong class="text-text-main uppercase tracking-wider text-[10px]">Need Tools</strong>
              <span class="text-text-muted">Deps: ~69 MB · Weights: ~474 MB · Total: ~543 MB</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              <div class="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-border bg-surface/60">
                <span class="text-text-muted">Python 3.14.4 (System)</span>
                <span class="font-mono text-emerald-600 dark:text-emerald-400">Pre-installed (~50 MB)</span>
              </div>
              <div class="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-border bg-surface/60">
                <span class="text-text-muted">pokka-tts + pokka_rs</span>
                <span class="font-mono text-text-main tabular-nums">~22.8 MB</span>
              </div>
              <div class="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-border bg-surface/60">
                <span class="text-text-muted">numpy</span>
                <span class="font-mono text-text-main tabular-nums">~39.1 MB</span>
              </div>
              <div class="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-border bg-surface/60">
                <span class="text-text-muted">huggingface_hub</span>
                <span class="font-mono text-text-main tabular-nums">~7.0 MB</span>
              </div>
              <div class="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-border bg-surface/60">
                <span class="text-text-muted">soundfile (libsndfile)</span>
                <span class="font-mono text-text-main tabular-nums">~0.1 MB</span>
              </div>
              <div class="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-border bg-surface/60">
                <span class="text-text-muted">Model Weights (HF)</span>
                <span class="font-mono text-text-main tabular-nums">~474.2 MB</span>
              </div>
            </div>
            <p class="text-[10px] text-text-muted mt-0.5">
              Requirements: Python 3.10+ (<code class="font-mono">/usr/bin/python3</code>), <code class="font-mono">pip</code>, <code class="font-mono">libsndfile</code>, and optional GPU/wgpu driver (auto CPU fallback).
            </p>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] pt-1 border-t border-border/60">
            <div class="flex flex-col gap-0.5 min-w-0">
              <span class="text-text-muted">Runtime &amp; Clones Path</span>
              <code class="font-mono text-text-main truncate" title={status?.disk.providerFolderPath}>{status?.disk.providerFolderPath || 'providers/media-providers/built-in/pokka'}</code>
            </div>
            <div class="flex flex-col gap-0.5 min-w-0">
              <span class="text-text-muted">Model Weights Cache Path: Automatically Clear</span>
              <code class="font-mono text-text-main truncate" title={status?.disk.modelCachePath}>{status?.disk.modelCachePath || '~/.cache/huggingface/hub/models--bgub--pokka'}</code>
            </div>
          </div>

          <div class="flex flex-col gap-1.5 text-[11px] text-text-muted pt-1 border-t border-border/60">
            <div>
              <strong class="text-text-main">Languages (25):</strong>
              ur, en, hi, ar, fa, bn, tr, fr, de, es, it, pt, ru, zh, yue, ja, ko, cs, uk, id, pl, nl, vi, sv, th
            </div>
            <div>
              <strong class="text-text-main">Region Varieties (10):</strong>
              en-US, en-GB, en-AU, pt-BR, pt-PT, ar-MSA, ar-EG, ar-LEV, ar-GLF, ar-MAG
            </div>
            <div>
              <strong class="text-text-main">Controls:</strong>
              Temperature, Seed, Sentence &amp; Paragraph Pauses, Trim Silence, Split by Sentence, Live Streaming (no native speed param or STT).
            </div>
          </div>
        </div>

        <!-- Estimated Latency & Streaming Breakdown -->
        <div class="rounded-xl border border-border bg-sidebar/30 p-4 flex flex-col gap-2.5">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h3 class="text-xs font-semibold text-text-main uppercase tracking-wider flex items-center gap-1.5">
              <span class="material-symbols-outlined text-sm text-emerald-500">speed</span>
              Response Speed &amp; Streaming
            </h3>
            <span class="text-[10px] font-mono text-text-muted">Measured on wgpu (~0.47× Real-Time)</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <div class="flex flex-col gap-0.5 px-3 py-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5">
              <span class="text-text-muted text-[11px]">Streaming (First Chunk)</span>
              <span class="font-mono font-semibold text-emerald-600 dark:text-emerald-400">~1.0 – 1.5s</span>
              <span class="text-[10px] text-text-muted">Starts playing live</span>
            </div>
            <div class="flex flex-col gap-0.5 px-3 py-2 rounded-lg border border-border bg-surface/60">
              <span class="text-text-muted text-[11px]">~10 words (Full wait)</span>
              <span class="font-mono font-semibold text-text-main">~1.5 – 2s</span>
              <span class="text-[10px] text-text-muted">~3–4s audio</span>
            </div>
            <div class="flex flex-col gap-0.5 px-3 py-2 rounded-lg border border-border bg-surface/60">
              <span class="text-text-muted text-[11px]">~20 words (Full wait)</span>
              <span class="font-mono font-semibold text-text-main">~3 – 4s</span>
              <span class="text-[10px] text-text-muted">~6–8s audio</span>
            </div>
            <div class="flex flex-col gap-0.5 px-3 py-2 rounded-lg border border-border bg-surface/60">
              <span class="text-text-muted text-[11px]">Paragraph (~50 words)</span>
              <span class="font-mono font-semibold text-text-main">~8 – 10s</span>
              <span class="text-[10px] text-text-muted">~18–20s audio</span>
            </div>
          </div>
        </div>

        <!-- Aligned Status Strip (above Logs) -->
        <div class="flex flex-col gap-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="inline-flex items-center gap-2 text-xs">
              <span class="text-text-muted font-medium">Parallel Workers:</span>
              <CustomSelect
                value={String(parallelWorkers)}
                options={PARALLEL_WORKER_OPTIONS}
                disabled={savingWorkers}
                ariaLabel="Parallel Workers"
                minWidth="14rem"
                class="w-56"
                onChange={(val) => handleParallelWorkersChange(Number(val))}
              />
            </div>
            <button
              type="button"
              onclick={handleInstall}
              disabled={actionBusy === 'install' || status?.installInProgress}
              class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-surface-2 hover:bg-surface text-text-main text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
            >
              <span class="material-symbols-outlined text-sm">{status?.installInProgress ? 'progress_activity' : 'download'}</span>
              {status?.installInProgress ? 'Installing…' : status?.installed ? 'Verify / Download' : 'Install & Download'}
            </button>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-sidebar/40">
            <span class="text-text-muted">State</span>
            {#if status?.loaded}
              <Badge variant="success" size="sm" dot>Loaded</Badge>
            {:else if status?.starting}
              <Badge tone="primary" size="sm" dot>Loading…</Badge>
            {:else if status?.installed}
              <Badge variant="default" size="sm">Stopped</Badge>
            {:else}
              <Badge variant="error" size="sm">Not Installed</Badge>
            {/if}
          </div>
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-sidebar/40">
            <span class="text-text-muted">Backend</span>
            <span class="font-mono font-semibold text-text-main">{status?.loaded ? (status.backend || 'cpu') : '—'}</span>
          </div>
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-sidebar/40">
            <span class="text-text-muted">Weights</span>
            {#if status?.weightsDownloaded}
              <Badge variant="success" size="sm">Verified</Badge>
            {:else}
              <Badge variant="default" size="sm">Missing</Badge>
            {/if}
          </div>
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-sidebar/40">
            <span class="text-text-muted">Sample Rate</span>
            <span class="font-mono font-semibold text-text-main tabular-nums">{status?.sampleRate ?? 24000} Hz</span>
          </div>
          </div>
        </div>

        <!-- Lazy Collapsible Logs (Only fetched when expanded) -->
        <div class="rounded-xl border border-border bg-sidebar/30 overflow-hidden">
          <button
            type="button"
            onclick={toggleLogs}
            class="w-full flex items-center justify-between gap-2 px-4 py-2.5 text-xs font-semibold text-text-main hover:bg-surface-2/60 transition-colors cursor-pointer"
          >
            <span class="inline-flex items-center gap-1.5">
              <span class="material-symbols-outlined text-sm text-text-muted">{logsExpanded ? 'expand_more' : 'chevron_right'}</span>
              Worker &amp; Install Logs
              <span class="text-[10px] font-normal text-text-muted">(loads only when opened)</span>
            </span>
            <span class="text-[11px] font-normal text-text-muted">{logsExpanded ? 'Hide' : 'Show'}</span>
          </button>

          {#if logsExpanded}
            <div class="border-t border-border p-3 flex flex-col gap-2">
              <div class="flex items-center justify-between">
                <span class="text-[11px] text-text-muted">Showing latest install &amp; worker output</span>
                <button
                  type="button"
                  onclick={loadLogsOnce}
                  disabled={logsLoading}
                  class="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-surface text-[11px] text-text-main hover:bg-surface-2 cursor-pointer disabled:opacity-50"
                >
                  <span class="material-symbols-outlined text-xs">refresh</span>
                  {logsLoading ? 'Loading…' : 'Refresh'}
                </button>
              </div>
              {#if logsError}
                <p class="text-xs text-red-500">{logsError}</p>
              {:else if logsLines.length === 0}
                <p class="text-xs text-text-muted italic py-2">No managed worker logs recorded yet (click Refresh after Load or Install).</p>
              {:else}
                <pre class="max-h-52 overflow-auto rounded-lg bg-black/85 text-zinc-200 p-3 text-[11px] font-mono leading-relaxed">{logsLines.join('\n')}</pre>
              {/if}
            </div>
          {/if}
        </div>
      </div>
    {/if}

    {#if activeTab === 'analytics'}
      <!-- ANALYTICS TAB -->
      <div class="flex flex-col gap-4">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="min-w-0">
            <h2 class="text-lg font-semibold text-text-main tracking-tight">Resource Analytics</h2>
            <p class="text-xs text-text-muted mt-0.5">Exact OS RAM across active workers (loaded only when this tab opens).</p>
          </div>
          <button
            type="button"
            onclick={() => void refreshAnalytics()}
            disabled={analyticsLoading}
            class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-surface-2 hover:bg-surface text-text-main text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
          >
            {#if analyticsLoading}
              <span class="inline-block w-3 h-3 rounded-full border-2 border-primary/30 border-t-primary animate-spin"></span>
              Refreshing…
            {:else}
              <span class="material-symbols-outlined text-sm">refresh</span>
              Refresh
            {/if}
          </button>
        </div>
        <!-- Properly Aligned Resource Cards -->
  <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
    <!-- RAM -->
    <div class="rounded-xl border border-border bg-sidebar/50 p-4 flex flex-col justify-between gap-3">
      <div>
        <div class="flex items-center justify-between gap-2 mb-1.5">
          <span class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">RAM Usage</span>
          <span class="material-symbols-outlined text-base text-primary">memory</span>
        </div>
        <div class="text-2xl font-semibold text-text-main tabular-nums">
          {status?.loaded ? fmtMB(status.memory.rssMB) : '0 MB'}
        </div>
        <span class="inline-block mt-1.5 px-2 py-0.5 rounded bg-surface-2 text-text-muted text-[10px] font-medium">
          {parallelWorkers > 1
            ? `Can use: ~${(parallelWorkers * 0.63).toFixed(2)} GB (${parallelWorkers} workers)`
            : 'Can use: ~627 MB – 1.2 GB RAM'}
        </span>
      </div>
      <div class="flex flex-col gap-1 pt-2 border-t border-border/60 text-[11px]">
        <div class="flex items-center justify-between">
          <span class="text-text-muted">Active Workers</span>
          <span class="font-mono text-text-main tabular-nums">{status?.activeWorkers ?? (status?.loaded ? 1 : 0)} / {parallelWorkers}</span>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-text-muted">Peak RSS</span>
          <span class="font-mono text-text-main tabular-nums">{status?.loaded ? fmtMB(status.memory.peakRssMB) : '—'}</span>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-text-muted">Virtual (VMS)</span>
          <span class="font-mono text-text-main tabular-nums">{status?.loaded ? fmtMB(status.memory.vmsMB) : '—'}</span>
        </div>
        {#if status?.workerPool && status.workerPool.length > 1}
          <div class="flex flex-wrap gap-1 pt-1 border-t border-border/40 text-[10px] text-text-muted font-mono">
            {#each status.workerPool as wp}
              <span class="px-1.5 py-0.5 rounded bg-surface-2">:{wp.port} {fmtMB(wp.rssMB)}</span>
            {/each}
          </div>
        {/if}
      </div>
    </div>

    <!-- ROM / Disk -->
    <div class="rounded-xl border border-border bg-sidebar/50 p-4 flex flex-col justify-between gap-3">
      <div>
        <div class="flex items-center justify-between gap-2 mb-1.5">
          <span class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">ROM / Disk</span>
          <span class="material-symbols-outlined text-base text-blue-500">hard_drive</span>
        </div>
        <div class="text-2xl font-semibold text-text-main tabular-nums">
          {loadingStatus ? '…' : fmtMB(status?.disk.totalRomMB)}
        </div>
        <span class="inline-block mt-1.5 px-2 py-0.5 rounded bg-surface-2 text-text-muted text-[10px] font-medium">
          Can use: ~500 MB – 750 MB ROM
        </span>
      </div>
      <div class="flex flex-col gap-1 pt-2 border-t border-border/60 text-[11px]">
        <div class="flex items-center justify-between">
          <span class="text-text-muted">Model Weights</span>
          <span class="font-mono text-text-main tabular-nums">{fmtMB(status?.disk.modelWeightsMB)}</span>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-text-muted">Package / Folder</span>
          <span class="font-mono text-text-main tabular-nums">{fmtMB(status?.disk.packageMB)} / {fmtMB(status?.disk.providerFolderMB)}</span>
        </div>
      </div>
    </div>

    <!-- Speed -->
    {#if true}
    {@const hasGen = Boolean(status?.metrics.generations)}
    {@const avgRt = hasGen ? Number(status?.metrics.avgRt || 0) : 0}
    {@const speedPct = hasGen ? Math.min(100, Math.max(6, Math.round((avgRt / 1.5) * 100))) : 0}
    {@const speedLabel = !hasGen ? 'No test yet' : avgRt <= 0.5 ? 'Fast (>2× real-time)' : avgRt <= 1.0 ? 'Real-time' : 'Slower than real-time'}
    {@const speedBarClass = !hasGen ? 'bg-border' : avgRt <= 0.5 ? 'bg-emerald-500' : avgRt <= 1.0 ? 'bg-amber-500' : 'bg-rose-500'}
    {@const speedTextClass = !hasGen ? 'text-text-muted' : avgRt <= 0.5 ? 'text-emerald-600 dark:text-emerald-400' : avgRt <= 1.0 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}
    <div class="rounded-xl border border-border bg-sidebar/50 p-4 flex flex-col justify-between gap-3">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">Speed</span>
          <span class="material-symbols-outlined text-base text-emerald-500">speed</span>
        </div>
        <div class="flex items-baseline justify-between gap-2">
          <div class="text-2xl font-semibold text-text-main tabular-nums">
            {hasGen ? `${avgRt}× RT` : '—'}
          </div>
          <span class="text-[10px] font-medium {speedTextClass}">{speedLabel}</span>
        </div>
        <div
          class="group relative h-2 w-full rounded-full bg-surface-2 overflow-visible cursor-help"
          title={hasGen ? `Avg ${avgRt}× Real-Time (lower is faster; 0.5× = 2s audio in 1s)` : 'Run a test generation to measure live speed'}
        >
          <div class="h-full rounded-full transition-all duration-300 {speedBarClass}" style="width: {speedPct}%"></div>
          <div class="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-surface px-2 py-0.5 text-[10px] font-mono text-text-main shadow-lg z-20">
            {hasGen ? `${avgRt}× RT · ${speedLabel}` : 'Run a test first'}
          </div>
        </div>
        <div class="flex items-center justify-between text-[9px] text-text-muted font-mono">
          <span>0× (Faster)</span>
          <span>1.0× RT</span>
          <span>1.5×</span>
        </div>
      </div>
      <div class="flex flex-col gap-1 pt-2 border-t border-border/60 text-[11px]">
        <div class="flex items-center justify-between">
          <span class="text-text-muted">Avg TTFA</span>
          <span class="font-mono text-text-main tabular-nums">{hasGen ? `${status?.metrics.avgTtfaMs} ms` : '—'}</span>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-text-muted">Throughput</span>
          <span class="font-mono text-text-main tabular-nums">{status?.metrics.lastGen ? `${status.metrics.lastGen.charsPerSec} ch/s` : '—'}</span>
        </div>
      </div>
    </div>
    {/if}

    <!-- Clones -->
    <div class="rounded-xl border border-border bg-sidebar/50 p-4 flex flex-col justify-between gap-3">
      <div>
        <div class="flex items-center justify-between gap-2 mb-1.5">
          <span class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">Voice Clones</span>
          <span class="material-symbols-outlined text-base text-amber-500">record_voice_over</span>
        </div>
        <div class="text-2xl font-semibold text-text-main tabular-nums">
          {status?.clones?.length ?? 0}
        </div>
      </div>
      <div class="flex flex-col gap-1 pt-2 border-t border-border/60 text-[11px]">
        <div class="flex items-center justify-between">
          <span class="text-text-muted">Storage</span>
          <span class="font-mono text-text-main tabular-nums">{fmtMB(status?.disk.clonesFolderMB)}</span>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-text-muted">Generations</span>
          <span class="font-mono text-text-main tabular-nums">{status?.metrics.generations ?? 0}</span>
        </div>
      </div>
    </div>
  </div>

  <!-- Custom Voice Clones List + Inline Add Form -->
  </div>
    {/if}

    {#if activeTab === 'use'}
      <!-- USE TAB (Step 1: Allowed Rules | Step 2: Custom Voice Clones | Divider | Step 3: Original Options & Live Test) -->
      <div class="flex flex-col gap-6">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-border-subtle pb-4">
          <div class="min-w-0">
            <h2 class="text-lg font-semibold text-text-main tracking-tight">Use &amp; Customize</h2>
            <p class="text-xs text-text-muted mt-0.5">Step 1: Set allowed rules. Step 2: Add custom clones. Step 3: Test live audio. Step 4: Manage cloned audio list &amp; API visibility.</p>
          </div>
        </div>

        <!-- Connected Node Workflow: Step 1 → Step 2 → Step 3 -->
        <div class="flex flex-col">
          <!-- STEP 1 NODE -->
          <div class="flex gap-4">
            <div class="flex flex-col items-center shrink-0 w-10">
              <div class="w-10 h-10 rounded-full border-2 border-text-muted/50 bg-surface text-text-main/80 text-base font-bold flex items-center justify-center shrink-0">
                1
              </div>
              <div class="w-[2px] flex-1 bg-border my-2 rounded-full"></div>
            </div>
            <div class="flex-1 min-w-0 flex flex-col gap-3 pb-8">
              <h3 class="h-10 flex items-center text-base font-semibold text-text-muted/70 tracking-tight">
                Step 1&nbsp;<span class="text-sm font-normal text-text-muted/60">(Optional)</span>
              </h3>
              <div class="rounded-xl border border-border bg-surface/60 p-4 flex flex-col gap-3">
                <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h4 class="text-sm font-semibold text-text-main">Allowed Languages, Genders, Voices &amp; Overrides</h4>
                    <p class="text-xs text-text-muted">Control what callers can use. Leave languages/voices unchecked to allow all.</p>
                  </div>
                  <button
                    type="button"
                    onclick={handleSaveAllowedOptions}
                    disabled={savingCaps}
                    class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <span class="material-symbols-outlined text-sm">check</span>
                    {savingCaps ? 'Saving…' : 'Save Rules'}
                  </button>
                </div>

          <div class="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
            <!-- Allowed Languages -->
            <div class="rounded-xl border border-border bg-sidebar/40 p-3.5 flex flex-col gap-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">Allowed Languages</span>
                <span class="text-[10px] text-text-muted">{allowedLanguages.length === 0 ? 'All 25 allowed' : `${allowedLanguages.length} selected`}</span>
              </div>
              <div class="flex flex-wrap gap-1.5">
                {#each POKKA_LANGUAGES as lg (lg)}
                  <button
                    type="button"
                    onclick={() => toggleAllowedLanguage(lg)}
                    class="px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors {allowedLanguages.includes(lg)
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-border bg-surface text-text-muted hover:text-text-main'}"
                  >
                    {allowedLanguages.includes(lg) ? '✓ ' : ''}{POKKA_LANGUAGE_NAMES[lg] || lg} - <span class="font-mono opacity-75">{lg}</span>
                  </button>
                {/each}
              </div>
            </div>

            <!-- Allowed Genders & Overrides -->
            <div class="rounded-xl border border-border bg-sidebar/40 p-3.5 flex flex-col gap-3">
              <div class="flex flex-col gap-2">
                <span class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">Allowed Genders</span>
                <div class="flex flex-wrap gap-4">
                  <label class="inline-flex items-center gap-2 text-text-main cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowedGenders.includes('male')}
                      onchange={() => toggleAllowedGender('male')}
                    />
                    Male (21 voices)
                  </label>
                  <label class="inline-flex items-center gap-2 text-text-main cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowedGenders.includes('female')}
                      onchange={() => toggleAllowedGender('female')}
                    />
                    Female (19 voices)
                  </label>
                </div>
              </div>
              <div class="flex flex-col gap-2 pt-2 border-t border-border/60">
                <span class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">Allowed Overrides &amp; Clones</span>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label class="flex items-start gap-2 text-text-main cursor-pointer">
                    <input type="checkbox" class="mt-0.5" bind:checked={apiCapabilities.allowClones} />
                    <span class="flex flex-col gap-0.5">
                      <span>Custom voice clones allowed</span>
                      <span class="text-[10px] text-text-muted leading-snug">Allow requests to use saved custom cloned voices.</span>
                    </span>
                  </label>
                  <label class="flex items-start gap-2 text-text-main cursor-pointer">
                    <input type="checkbox" class="mt-0.5" bind:checked={apiCapabilities.allowTempOverride} />
                    <span class="flex flex-col gap-0.5">
                      <span>Temperature override</span>
                      <span class="text-[10px] text-text-muted leading-snug">Let requests adjust voice variation &amp; expressiveness.</span>
                    </span>
                  </label>
                  <label class="flex items-start gap-2 text-text-main cursor-pointer">
                    <input type="checkbox" class="mt-0.5" bind:checked={apiCapabilities.allowSeedOverride} />
                    <span class="flex flex-col gap-0.5">
                      <span>Seed override</span>
                      <span class="text-[10px] text-text-muted leading-snug">Let requests set a seed for consistent, repeatable tone.</span>
                    </span>
                  </label>
                  <label class="flex items-start gap-2 text-text-main cursor-pointer">
                    <input type="checkbox" class="mt-0.5" bind:checked={apiCapabilities.allowPauseOverride} />
                    <span class="flex flex-col gap-0.5">
                      <span>Pause / silence override</span>
                      <span class="text-[10px] text-text-muted leading-snug">Let requests control pause length between sentences.</span>
                    </span>
                  </label>
                  <label class="flex items-start gap-2 text-text-main cursor-pointer">
                    <input type="checkbox" class="mt-0.5" bind:checked={apiCapabilities.allowStreaming} />
                    <span class="flex flex-col gap-0.5">
                      <span>Live streaming</span>
                      <span class="text-[10px] text-text-muted leading-snug">Send audio chunks live as soon as they are generated.</span>
                    </span>
                  </label>
                </div>
              </div>
            </div>
          </div>

          {#if capsSavedMsg}
            <p class="text-xs text-emerald-600 dark:text-emerald-400">{capsSavedMsg}</p>
          {/if}
              </div>
            </div>
          </div>

          <!-- STEP 2 NODE -->
          <div class="flex gap-4">
            <div class="flex flex-col items-center shrink-0 w-10">
              <div class="w-10 h-10 rounded-full border-2 border-text-muted/50 bg-surface text-text-main/80 text-base font-bold flex items-center justify-center shrink-0">
                2
              </div>
              <div class="w-[2px] flex-1 bg-border my-2 rounded-full"></div>
            </div>
            <div class="flex-1 min-w-0 flex flex-col gap-2 pb-6">
              <h3 class="h-10 flex items-center text-base font-semibold text-text-muted/70 tracking-tight">
                Step 2&nbsp;<span class="text-sm font-normal text-text-muted/60">(Optional)</span>
              </h3>
              <div class="rounded-2xl border border-border/80 bg-surface/70 backdrop-blur-sm overflow-hidden divide-y divide-border/60">
                <!-- Header Row -->
                <div class="px-3.5 py-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div class="min-w-0 flex items-center gap-2 flex-wrap">
                    <h4 class="text-[13px] font-semibold text-text-main tracking-tight leading-tight">Custom Voice Clones</h4>
                    <Badge variant="default" size="sm">{status?.clones?.length || 0} {(status?.clones?.length || 0) === 1 ? 'voice' : 'voices'}</Badge>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onclick={() => (showAddCloneForm = !showAddCloneForm)}
                      class="inline-flex items-center gap-1 h-7 px-3 rounded-full {showAddCloneForm ? 'bg-surface-2 text-text-main border border-border/80' : 'bg-primary text-white'} text-[11px] font-semibold cursor-pointer transition-colors"
                    >
                      <span class="material-symbols-outlined text-[13px]">{showAddCloneForm ? 'close' : 'add'}</span>
                      {showAddCloneForm ? 'Close' : 'Add Clone'}
                    </button>
                  </div>
                </div>

                <!-- Compact Cupertino Add Clone Form -->
                {#if showAddCloneForm}
                  <div class="px-3.5 py-3 bg-sidebar/30 flex flex-col gap-2.5 text-xs">
                    <!-- Row 1: Reference Audio (Clean Choose File & Record Buttons) -->
                    <div class="flex flex-col gap-1.5">
                      <span class="text-[10px] font-medium text-text-muted px-0.5">Reference Audio <span class="text-red-500">*</span> <span class="text-text-muted/70 font-normal">(max {CLONE_MAX_RECORD_SECONDS}s)</span></span>
                      <div class="flex flex-wrap items-center gap-2">
                        <label class="inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-xl border border-border bg-surface hover:bg-surface-2 hover:border-primary/40 text-text-main text-xs font-medium cursor-pointer shadow-xs transition-all">
                          <span class="material-symbols-outlined text-[15px] text-primary">upload_file</span>
                          <span>Choose File</span>
                          <input
                            bind:this={cloneFileInputEl}
                            type="file"
                            accept="audio/*"
                            onchange={(e) => {
                              const input = e.currentTarget as HTMLInputElement
                              setCloneAudioFile(input.files?.[0] || null)
                            }}
                            class="sr-only"
                          />
                        </label>
                        {#if !cloneRecording}
                          <button
                            type="button"
                            onclick={() => void startCloneRecording()}
                            disabled={cloneBusy}
                            class="inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/15 text-red-600 dark:text-red-400 text-xs font-medium cursor-pointer disabled:opacity-50 transition-all"
                          >
                            <span class="material-symbols-outlined text-[15px]">mic</span>
                            <span>Record</span>
                          </button>
                        {:else}
                          <button
                            type="button"
                            onclick={stopCloneRecording}
                            class="inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer shadow-xs transition-all"
                          >
                            <span class="inline-block w-2 h-2 rounded-full bg-white animate-pulse"></span>
                            <span class="tabular-nums">Stop {cloneRecSeconds.toFixed(1)}s / {CLONE_MAX_RECORD_SECONDS}s</span>
                          </button>
                        {/if}
                        {#if cloneFile}
                          <span class="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl bg-surface border border-border/80 text-[11px] font-mono text-text-muted max-w-[230px]">
                            <span class="truncate" title={cloneFile.name}>{cloneFile.name}</span>
                            <span class="shrink-0 opacity-70">{Math.max(1, Math.round(cloneFile.size / 1024))} KB</span>
                            <button
                              type="button"
                              onclick={clearCloneAudio}
                              class="shrink-0 text-text-muted hover:text-red-500 cursor-pointer leading-none"
                              title="Remove audio"
                            >
                              <span class="material-symbols-outlined text-[14px] align-middle">close</span>
                            </button>
                          </span>
                        {/if}
                      </div>
                    </div>
                    {#if clonePreviewUrl}
                      <audio controls src={clonePreviewUrl} class="w-full h-8 rounded-full"></audio>
                    {/if}

                    <!-- Row 2: Voice Name + Language + Save -->
                    <div class="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
                      <label class="flex flex-col gap-0.5">
                        <span class="text-[10px] font-medium text-text-muted px-0.5">Voice Name <span class="text-red-500">*</span></span>
                        <input
                          type="text"
                          required
                          bind:value={cloneName}
                          placeholder="e.g. hasan_urdu"
                          class="h-8 px-2.5 text-xs rounded-xl border border-border/80 bg-background text-text-main focus:outline-none focus:border-primary/60"
                        />
                      </label>
                      <div class="flex flex-col gap-0.5">
                        <span class="text-[10px] font-medium text-text-muted px-0.5">Language <span class="text-red-500">*</span></span>
                        <CustomSelect
                          bind:value={cloneLang}
                          options={cloneLangSelectOptions}
                          placeholder="Select language…"
                          ariaLabel="Clone language"
                          minWidth="100%"
                        />
                      </div>
                      <button
                        type="button"
                        onclick={handleSaveClone}
                        disabled={cloneBusy || cloneRecording}
                        class="h-8 px-4 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
                      >
                        {cloneBusy ? 'Saving…' : 'Save Clone'}
                      </button>
                    </div>

                    <!-- Row 3: Feedback -->
                    {#if cloneMsg || cloneErr}
                      <div class="flex flex-wrap items-center justify-end gap-2 pt-0.5">
                        {#if cloneMsg}
                          <span class="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">{cloneMsg}</span>
                        {/if}
                        {#if cloneErr}
                          <span class="text-[11px] text-red-500 font-medium">{cloneErr}</span>
                        {/if}
                      </div>
                    {/if}
                  </div>
                {/if}

                <!-- Saved Clones List (also visible in Step 2) -->
                {#if !status?.clones?.length}
                  <p class="px-3.5 py-2.5 text-[11px] text-text-muted italic">No cloned voices yet.</p>
                {:else}
                  <div class="divide-y divide-border/50">
                    {#each status.clones as clone (`step2:${clone.scope}:${clone.projectId || ''}:${clone.name}`)}
                      <div class="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-surface-2/40 transition-colors text-xs">
                        <div class="flex items-center gap-2 min-w-0">
                          <span class="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                            <span class="material-symbols-outlined text-[13px]">mic</span>
                          </span>
                          <span class="font-medium text-text-main truncate">{clone.name}</span>
                          <Badge variant="default" size="sm">{(clone.lang || 'all').toUpperCase()}</Badge>
                          {#if clone.scope === 'project' && clone.projectId}
                            <Badge variant="default" size="sm">project:{clone.projectId}</Badge>
                          {/if}
                          <span class="text-[10px] font-mono text-text-muted tabular-nums shrink-0">{clone.sizeKB} KB</span>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onclick={() => togglePlayClone(clone)}
                            class="inline-flex items-center gap-1 h-6 pl-1.5 pr-2.5 rounded-full border text-[10px] font-semibold cursor-pointer transition-colors {playingCloneKey === cloneRowKey(clone)
                              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'border-border/80 bg-surface hover:bg-surface-2 text-text-main'}"
                            title={playingCloneKey === cloneRowKey(clone) ? 'Stop audio' : 'Play cloned audio'}
                          >
                            <span class="material-symbols-outlined text-[13px]">{playingCloneKey === cloneRowKey(clone) ? 'stop' : 'play_arrow'}</span>
                            {playingCloneKey === cloneRowKey(clone) ? 'Stop' : 'Play'}
                          </button>
                          <button
                            type="button"
                            onclick={() => {
                              if (clone.lang && clone.lang !== 'all') handleSelectTestLang(clone.lang)
                              testVoice = clone.id
                              document.getElementById('pokka-step-3')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                            }}
                            class="h-6 px-2.5 rounded-full bg-primary/10 hover:bg-primary/20 text-primary text-[10px] font-semibold cursor-pointer transition-colors"
                          >
                            Test
                          </button>
                          <button
                            type="button"
                            onclick={() => handleDeleteClone(clone)}
                            class="w-6 h-6 rounded-full inline-flex items-center justify-center text-text-muted hover:text-red-500 hover:bg-red-500/10 cursor-pointer transition-colors"
                            title="Delete clone"
                          >
                            <span class="material-symbols-outlined text-[14px]">delete</span>
                          </button>
                        </div>
                      </div>
                    {/each}
                  </div>
                {/if}
              </div>
            </div>
          </div>

          <!-- STEP 3 NODE -->
          <div class="flex gap-4">
            <div class="flex flex-col items-center shrink-0 w-10">
              <div class="w-10 h-10 rounded-full border-2 border-text-muted/50 bg-surface text-text-main/80 text-base font-bold flex items-center justify-center shrink-0">
                3
              </div>
              <div class="w-[2px] flex-1 bg-border my-2 rounded-full"></div>
            </div>
            <div class="flex-1 min-w-0 flex flex-col gap-3 pb-8">
              <h3 class="h-10 flex items-center text-base font-semibold text-text-muted/70 tracking-tight">
                Step 3&nbsp;<span class="text-sm font-normal text-text-muted/60">(Optional)</span>
              </h3>
              <!-- STEP 3: Original Model Options & Live Test -->
              <div id="pokka-step-3" class="rounded-xl border border-border bg-sidebar/30 p-4 flex flex-col gap-4">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <div class="flex items-center gap-2.5">
                    <h4 class="text-sm font-semibold text-text-main flex items-center gap-1.5">
                      <span class="material-symbols-outlined text-base text-primary">graphic_eq</span>
                      Original Model Options &amp; Live Test
                    </h4>
                  </div>
              <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
                <Badge variant="default" size="sm">{(useMeta?.languages || POKKA_LANGUAGES).length} Languages</Badge>
                <Badge variant="default" size="sm">{(useMeta?.varieties || POKKA_REGIONS).length} Regions</Badge>
                <Badge tone="primary" size="sm">40 Voices (21M · 19F)</Badge>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div class="flex flex-col gap-1">
                <span class="text-text-muted font-medium">Language</span>
                <CustomSelect
                  bind:value={testLang}
                  options={useLangSelectOptions}
                  ariaLabel="Language"
                  minWidth="100%"
                  onChange={handleSelectTestLang}
                />
              </div>
              <div class="flex flex-col gap-1">
                <span class="text-text-muted font-medium">Region / Accent</span>
                <CustomSelect
                  bind:value={useRegionFilter}
                  options={useRegionSelectOptions}
                  ariaLabel="Region or accent"
                  minWidth="100%"
                  onChange={handleSelectTestRegion}
                />
              </div>
              <div class="flex flex-col gap-1">
                <span class="text-text-muted font-medium">Voice</span>
                <CustomSelect
                  bind:value={testVoice}
                  options={useVoiceSelectOptions}
                  placeholder="Select voice…"
                  ariaLabel="Voice"
                  minWidth="100%"
                />
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <label class="sm:col-span-3 flex flex-col gap-1">
                <span class="text-text-muted font-medium">Paragraph / Test Text</span>
                <textarea
                  rows="3"
                  bind:value={testText}
                  dir={testLang === 'ur' || testLang === 'ar' || testLang === 'fa' ? 'rtl' : 'ltr'}
                  placeholder="Type any sentence or paragraph to test…"
                  class="p-2.5 rounded-lg border border-border bg-surface text-text-main resize-y"
                ></textarea>
              </label>
              <div class="flex flex-col justify-between gap-2">
                <div class="grid grid-cols-2 gap-2">
                  <label class="flex flex-col gap-1">
                    <span class="text-text-muted font-medium">Temp</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      bind:value={testTemp}
                      class="h-8 px-2 rounded-lg border border-border bg-surface text-text-main font-mono"
                    />
                  </label>
                  <label class="flex flex-col gap-1">
                    <span class="text-text-muted font-medium">Seed</span>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      bind:value={testSeed}
                      class="h-8 px-2 rounded-lg border border-border bg-surface text-text-main font-mono"
                    />
                  </label>
                  <label class="flex flex-col gap-1">
                    <span class="text-text-muted font-medium">Sentence Pause (s)</span>
                    <input
                      type="number"
                      step="0.02"
                      min="0"
                      max="3"
                      bind:value={testPauseSeconds}
                      class="h-8 px-2 rounded-lg border border-border bg-surface text-text-main font-mono"
                    />
                  </label>
                  <label class="flex flex-col gap-1">
                    <span class="text-text-muted font-medium">Paragraph Pause (s)</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="5"
                      bind:value={testParagraphPauseSeconds}
                      class="h-8 px-2 rounded-lg border border-border bg-surface text-text-main font-mono"
                    />
                  </label>
                  <div class="col-span-2 flex flex-col gap-1.5 pt-1">
                    <div class="flex items-center justify-between text-[11px]">
                      <span class="text-text-muted font-medium">Playback Speed</span>
                      <span class="font-mono font-semibold text-primary tabular-nums">{testPlaybackSpeed.toFixed(2)}×</span>
                    </div>
                    <div class="group relative flex items-center h-5">
                      <div class="h-1.5 w-full rounded-full bg-surface-2 overflow-hidden">
                        <div
                          class="h-full rounded-full bg-primary transition-all duration-75"
                          style="width: {Math.round(((testPlaybackSpeed - 0.5) / 1.5) * 100)}%"
                        ></div>
                      </div>
                      <input
                        type="range"
                        min="0.5"
                        max="2"
                        step="0.05"
                        bind:value={testPlaybackSpeed}
                        aria-label="Playback speed"
                        title="{testPlaybackSpeed.toFixed(2)}× speed"
                        class="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                      />
                      <div
                        class="pointer-events-none absolute -translate-x-1/2 flex flex-col items-center"
                        style="left: {Math.round(((testPlaybackSpeed - 0.5) / 1.5) * 100)}%"
                      >
                        <span class="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity absolute -top-7 whitespace-nowrap rounded-md border border-border bg-surface px-1.5 py-0.5 text-[10px] font-mono text-text-main shadow-md">
                          {testPlaybackSpeed.toFixed(2)}×
                        </span>
                        <span class="w-3.5 h-3.5 rounded-full border-2 border-primary bg-surface shadow-sm"></span>
                      </div>
                    </div>
                    <div class="flex items-center justify-between text-[9px] font-mono text-text-muted">
                      <span>0.5×</span>
                      <button type="button" onclick={() => (testPlaybackSpeed = 1.0)} class="hover:text-primary cursor-pointer">1.0× (Normal)</button>
                      <span>2.0×</span>
                    </div>
                  </div>
                </div>
                <div class="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onclick={() => void handleRunTest()}
                    disabled={testRunning || testStreaming || !status?.loaded}
                    class="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {#if testRunning}
                      <span class="inline-block w-3.5 h-3.5 rounded-full border-2 border-white/40 border-t-white animate-spin"></span>
                      <span class="tabular-nums">Generating… {(testElapsedMs / 1000).toFixed(1)}s</span>
                    {:else}
                      <span class="material-symbols-outlined text-sm">play_arrow</span>
                      <span>{status?.loaded ? (testLastGenMs > 0 ? `Test Audio · ${(testLastGenMs / 1000).toFixed(2)}s` : 'Test Audio') : 'Load Model First'}</span>
                    {/if}
                  </button>
                  <div class="flex flex-col gap-1 pt-1.5 border-t border-border/60">
                    <span class="text-[10px] text-text-muted font-medium">Stream Chunk Size</span>
                    <CustomSelect
                      bind:value={testStreamChunkTokens}
                      options={STREAM_CHUNK_OPTIONS}
                      ariaLabel="Stream chunk size"
                      minWidth="100%"
                    />
                  </div>
                  <button
                    type="button"
                    onclick={() => void handleRunStream()}
                    disabled={testRunning || testStreaming || !status?.loaded}
                    class="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-primary hover:bg-primary/90 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    title="Stream audio live chunk-by-chunk as it generates"
                  >
                    {#if testStreaming}
                      <span class="inline-block w-3.5 h-3.5 rounded-full border-2 border-white/40 border-t-white animate-spin"></span>
                      Streaming…
                    {:else}
                      <span class="material-symbols-outlined text-sm">podcasts</span>
                      {status?.loaded ? 'Stream Live' : 'Load Model First'}
                    {/if}
                  </button>
                  {#if streamStatus}
                    <span class="text-[10px] font-mono text-primary text-center">{streamStatus}</span>
                  {/if}
                </div>
              </div>
            </div>

            {#if testErr}
              <p class="text-xs text-red-500">{testErr}</p>
            {/if}
            {#if testAudioUrl}
              <div class="flex flex-col gap-2 pt-2 border-t border-border/60">
                <audio
                  bind:this={step3AudioEl}
                  controls
                  src={testAudioUrl}
                  onplay={(e) => {
                    ;(e.currentTarget as HTMLAudioElement).playbackRate = testPlaybackSpeed
                  }}
                  onloadedmetadata={(e) => {
                    ;(e.currentTarget as HTMLAudioElement).playbackRate = testPlaybackSpeed
                  }}
                  class="w-full h-9"
                ></audio>
                {#if testStats}
                  <div class="flex flex-wrap gap-3 text-[11px] text-text-muted font-mono">
                    <span>Audio: {testStats.duration_s}s</span>
                    <span>Gen: {testStats.gen_s}s</span>
                    <span>Speed: {testStats.rt}× RT</span>
                    <span>TTFA: {(testStats.ttfa_ms / 1000).toFixed(2)}s / {testStats.ttfa_ms} ms</span>
                    {#if testStats.chunks}<span>Chunks: {testStats.chunks}</span>{/if}
                  </div>
                {/if}
              </div>
            {/if}
            {#if testStreaming || streamChunks.length > 0}
              {@const totalWords = testText.trim() ? testText.trim().split(/\s+/).length : 0}
              {@const totalChars = testText.trim().length}
              <div class="rounded-xl border border-primary/25 bg-primary/5 p-3 flex flex-col gap-2.5">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <div class="flex items-center gap-2 text-xs font-semibold text-text-main">
                    {#if testStreaming}
                      <span class="inline-block w-2 h-2 rounded-full bg-primary animate-pulse"></span>
                    {:else}
                      <span class="inline-block w-2 h-2 rounded-full bg-emerald-500"></span>
                    {/if}
                    Live Stream Monitor
                  </div>
                  <Badge tone={testStreaming ? 'primary' : 'success'} size="sm">
                    {testStreaming ? 'Streaming…' : `Completed in ${(streamDoneMs / 1000).toFixed(2)}s`}
                  </Badge>
                </div>
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div class="rounded-lg border border-border/70 bg-surface/80 px-2.5 py-1.5 flex flex-col">
                    <span class="text-[10px] text-text-muted">Chunks Loaded</span>
                    <span class="font-mono font-semibold text-text-main tabular-nums">{streamChunks.length}</span>
                  </div>
                  <div class="rounded-lg border border-border/70 bg-surface/80 px-2.5 py-1.5 flex flex-col">
                    <span class="text-[10px] text-text-muted">Input Text</span>
                    <span class="font-mono font-semibold text-text-main tabular-nums">{totalWords} words · {totalChars} ch</span>
                  </div>
                  <div class="rounded-lg border border-border/70 bg-surface/80 px-2.5 py-1.5 flex flex-col">
                    <span class="text-[10px] text-text-muted">First Chunk (TTFA)</span>
                    <span class="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">{streamTtfaMs ? `${(streamTtfaMs / 1000).toFixed(2)}s / ${Math.round(streamTtfaMs)} ms` : 'Waiting…'}</span>
                  </div>
                  <div class="rounded-lg border border-border/70 bg-surface/80 px-2.5 py-1.5 flex flex-col">
                    <span class="text-[10px] text-text-muted">Streamed Audio</span>
                    <span class="font-mono font-semibold text-text-main tabular-nums">{(streamTotalDurationMs / 1000).toFixed(2)}s</span>
                  </div>
                </div>
                {#if streamSegments.length > 0}
                  {@const isRtlLang = testLang === 'ur' || testLang === 'ar' || testLang === 'fa'}
                  <div class="flex flex-col gap-1.5 pt-1 border-t border-border/60">
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-[10px] font-semibold text-text-muted uppercase tracking-wider">Text Segments (Exact from Pokka)</span>
                      <span class="text-[10px] font-mono text-text-muted tabular-nums">{streamSegments.length} {streamSegments.length === 1 ? 'segment' : 'segments'} → {streamChunks.length} audio chunks</span>
                    </div>
                    <div
                      dir={isRtlLang ? 'rtl' : 'ltr'}
                      class="rounded-lg border border-border/70 bg-surface px-3 py-2 text-xs leading-relaxed text-text-main"
                    >
                      {#each streamSegments as seg, i (seg.index)}
                        <span
                          class="{i === streamSegments.length - 1 && testStreaming ? 'bg-primary/15 text-primary rounded px-1' : ''}"
                          title="Segment #{seg.index} · {seg.tokens} tok · {seg.seconds}s"
                        >{seg.text}</span>{#if i < streamSegments.length - 1}{' '}{/if}
                      {/each}
                      {#if testStreaming}
                        <span class="inline-block w-1.5 h-3.5 align-middle bg-primary animate-pulse ml-1"></span>
                      {/if}
                    </div>
                  </div>
                {/if}
                {#if streamChunks.length > 0}
                  {@const isRtlLang = testLang === 'ur' || testLang === 'ar' || testLang === 'fa'}
                  {@const fullWords = testText.trim() ? testText.trim().split(/\s+/) : []}
                  {@const totalDur = streamTotalDurationMs || 1}
                  {@const hasExactPerChunk = streamSegments.length >= streamChunks.length && streamChunks.length > 0}
                  <div class="flex flex-col gap-1.5 pt-1 border-t border-border/60">
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                      <span class="text-[10px] font-semibold text-text-muted uppercase tracking-wider">Chunks &amp; Words</span>
                      {#if !hasExactPerChunk && streamChunks.length > 1}
                        <span class="text-[10px] text-text-muted">Pokka 1 segment se {streamChunks.length} audio chunks banata hai (words ~est. timing se dikhaye hain)</span>
                      {/if}
                    </div>
                    <div class="flex flex-col gap-1.5 max-h-48 overflow-y-auto custom-scrollbar">
                      {#each streamChunks as ch, idx (ch.index)}
                        {@const prevDur = streamChunks.slice(0, idx).reduce((sum, c) => sum + c.durationMs, 0)}
                        {@const startRatio = prevDur / totalDur}
                        {@const endRatio = (prevDur + ch.durationMs) / totalDur}
                        {@const startIdx = Math.floor(startRatio * fullWords.length)}
                        {@const endIdx = Math.max(startIdx, Math.ceil(endRatio * fullWords.length))}
                        {@const exactText = hasExactPerChunk ? (ch.text || streamSegments[idx]?.text || '') : ''}
                        {@const estWords = !hasExactPerChunk && fullWords.length > 0 ? fullWords.slice(startIdx, Math.min(fullWords.length, endIdx)).join(' ') : ''}
                        {@const chunkText = exactText || estWords}
                        <div
                          class="flex items-start gap-2 px-2.5 py-1.5 rounded-md border text-[11px] {testStreaming && ch.index === streamChunks.length ? 'border-primary/50 bg-primary/15 text-primary' : 'border-border bg-surface text-text-muted'}"
                          title={chunkText || `Chunk #${ch.index}`}
                        >
                          <span class="shrink-0 font-mono font-semibold text-text-main tabular-nums">#{ch.index}</span>
                          <span class="shrink-0 font-mono text-[10px] tabular-nums">{(ch.durationMs / 1000).toFixed(2)}s</span>
                          <span class="shrink-0 font-mono text-[10px] opacity-70 tabular-nums">@{(ch.elapsedMs / 1000).toFixed(2)}s</span>
                          {#if chunkText}
                            <span class="shrink-0 opacity-60">—</span>
                            <span
                              dir={isRtlLang ? 'rtl' : 'ltr'}
                              class="text-text-main break-words min-w-0 flex-1"
                            >{chunkText}</span>
                            {#if !hasExactPerChunk}
                              <span class="shrink-0 text-[9px] font-mono text-text-muted/80 px-1 py-0.5 rounded bg-surface-2">~est</span>
                            {/if}
                          {/if}
                        </div>
                      {/each}
                    </div>
                  </div>
                {/if}
              </div>
            {/if}
              </div>
            </div>
          </div>

          <!-- STEP 4 NODE -->
          <div class="flex gap-4">
            <div class="flex flex-col items-center shrink-0 w-10">
              <div class="w-10 h-10 rounded-full border-2 border-text-muted/50 bg-surface text-text-main/80 text-base font-bold flex items-center justify-center shrink-0">
                4
              </div>
            </div>
            <div class="flex-1 min-w-0 flex flex-col gap-2">
              <h3 class="h-10 flex items-center text-base font-semibold text-text-muted/70 tracking-tight">
                Step 4&nbsp;<span class="text-sm font-normal text-text-muted/60">(Optional)</span>
              </h3>
              <div class="rounded-2xl border border-border/80 bg-surface/70 backdrop-blur-sm overflow-hidden divide-y divide-border/60">
                <div class="px-3.5 py-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div class="min-w-0 flex items-center gap-2 flex-wrap">
                    <h4 class="text-[13px] font-semibold text-text-main tracking-tight leading-tight">Cloned Audio List</h4>
                    <Badge variant="default" size="sm">{status?.clones?.length || 0} {(status?.clones?.length || 0) === 1 ? 'voice' : 'voices'}</Badge>
                  </div>
                  <input
                    type="text"
                    bind:value={activeProjectId}
                    onchange={() => fetchStatus(true)}
                    placeholder="Filter Project ID"
                    class="h-7 px-2.5 text-[11px] rounded-full border border-border/80 bg-background/80 text-text-main w-40 focus:outline-none focus:border-primary/60"
                  />
                </div>

                {#if !status?.clones?.length}
                  <p class="px-3.5 py-3 text-[11px] text-text-muted italic">No cloned voices yet. Add one in Step 2 above.</p>
                {:else}
                  <div class="divide-y divide-border/50">
                    {#each status.clones as clone (`${clone.scope}:${clone.projectId || ''}:${clone.name}`)}
                      {@const inApiList = clone.showInDropdown !== false}
                      <div class="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-surface-2/40 transition-colors text-xs">
                        <div class="flex items-center gap-2 min-w-0">
                          <span class="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                            <span class="material-symbols-outlined text-[13px]">mic</span>
                          </span>
                          <span class="font-medium text-text-main truncate">{clone.name}</span>
                          <Badge variant="default" size="sm">{(clone.lang || 'all').toUpperCase()}</Badge>
                          {#if clone.scope === 'project' && clone.projectId}
                            <Badge variant="default" size="sm">project:{clone.projectId}</Badge>
                          {/if}
                          <span class="text-[10px] font-mono text-text-muted tabular-nums shrink-0">{clone.sizeKB} KB</span>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={inApiList}
                            onclick={() => handleToggleCloneDropdown(clone, !inApiList)}
                            class="inline-flex items-center gap-1.5 h-6 pl-1 pr-2.5 rounded-full border text-[10.5px] font-medium cursor-pointer transition-all {inApiList
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15'
                              : 'border-border/80 bg-surface-2/60 text-text-muted hover:border-border hover:text-text-main'}"
                            title="Toggle whether this cloned voice appears in the API list"
                          >
                            <span
                              class="w-4 h-4 rounded-full flex items-center justify-center transition-all {inApiList
                                ? 'bg-emerald-500 text-white shadow-xs'
                                : 'border-[1.5px] border-text-muted/50 bg-background'}"
                            >
                              {#if inApiList}
                                <svg class="w-2.5 h-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">
                                  <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
                                </svg>
                              {/if}
                            </span>
                            <span>Show in API list</span>
                          </button>
                          <button
                            type="button"
                            onclick={() => togglePlayClone(clone)}
                            class="inline-flex items-center gap-1 h-6 pl-1.5 pr-2.5 rounded-full border text-[10px] font-semibold cursor-pointer transition-colors {playingCloneKey === cloneRowKey(clone)
                              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'border-border/80 bg-surface hover:bg-surface-2 text-text-main'}"
                            title={playingCloneKey === cloneRowKey(clone) ? 'Stop audio' : 'Play cloned audio'}
                          >
                            <span class="material-symbols-outlined text-[13px]">{playingCloneKey === cloneRowKey(clone) ? 'stop' : 'play_arrow'}</span>
                            {playingCloneKey === cloneRowKey(clone) ? 'Stop' : 'Play'}
                          </button>
                          <button
                            type="button"
                            onclick={() => {
                              if (clone.lang && clone.lang !== 'all') handleSelectTestLang(clone.lang)
                              testVoice = clone.id
                              document.getElementById('pokka-step-3')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                            }}
                            class="h-6 px-2.5 rounded-full bg-primary/10 hover:bg-primary/20 text-primary text-[10px] font-semibold cursor-pointer transition-colors"
                          >
                            Test
                          </button>
                          <button
                            type="button"
                            onclick={() => handleDeleteClone(clone)}
                            class="w-6 h-6 rounded-full inline-flex items-center justify-center text-text-muted hover:text-red-500 hover:bg-red-500/10 cursor-pointer transition-colors"
                            title="Delete clone"
                          >
                            <span class="material-symbols-outlined text-[14px]">delete</span>
                          </button>
                        </div>
                      </div>
                    {/each}
                  </div>
                {/if}
              </div>
            </div>
          </div>
        </div>
      </div>
    {/if}
  </div>
</div>

<style>
  /* Custom styled dropdowns across Pokka panel */
  .pokka-panel :global(select),
  :global(.pokka-sheet-body select) {
    appearance: none;
    -webkit-appearance: none;
    padding-right: 2rem;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.25' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 0.55rem center;
    background-size: 0.95rem 0.95rem;
    border-radius: 0.55rem;
    transition: border-color 150ms ease, box-shadow 150ms ease, background-color 150ms ease;
    cursor: pointer;
  }

  .pokka-panel :global(select:hover:not(:disabled)),
  :global(.pokka-sheet-body select:hover:not(:disabled)) {
    border-color: var(--color-primary, #6366f1);
  }

  .pokka-panel :global(select:focus),
  :global(.pokka-sheet-body select:focus) {
    outline: none;
    border-color: var(--color-primary, #6366f1);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary, #6366f1) 18%, transparent);
  }

  .pokka-panel :global(select:disabled),
  :global(.pokka-sheet-body select:disabled) {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .pokka-panel :global(select option),
  .pokka-panel :global(select optgroup),
  :global(.pokka-sheet-body select option),
  :global(.pokka-sheet-body select optgroup) {
    background-color: var(--color-surface, #111827);
    color: var(--color-text-main, #f8fafc);
  }

  /* Custom styled checkboxes across Pokka panel */
  .pokka-panel :global(input[type='checkbox']),
  :global(.pokka-sheet-body input[type='checkbox']) {
    appearance: none;
    -webkit-appearance: none;
    width: 1rem;
    height: 1rem;
    min-width: 1rem;
    border-radius: 0.35rem;
    border: 1.5px solid var(--color-border, #475569);
    background-color: var(--color-surface, transparent);
    display: inline-grid;
    place-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease, transform 100ms ease;
  }

  .pokka-panel :global(input[type='checkbox']:hover:not(:disabled)),
  :global(.pokka-sheet-body input[type='checkbox']:hover:not(:disabled)) {
    border-color: var(--color-primary, #6366f1);
  }

  .pokka-panel :global(input[type='checkbox']:checked),
  :global(.pokka-sheet-body input[type='checkbox']:checked) {
    background-color: var(--color-primary, #6366f1);
    border-color: var(--color-primary, #6366f1);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='white' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.5 8.5 6.5 11.5 12.5 4.5'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: center;
    background-size: 0.72rem 0.72rem;
  }

  .pokka-panel :global(input[type='checkbox']:active:not(:disabled)),
  :global(.pokka-sheet-body input[type='checkbox']:active:not(:disabled)) {
    transform: scale(0.92);
  }

  .pokka-panel :global(input[type='checkbox']:focus-visible),
  :global(.pokka-sheet-body input[type='checkbox']:focus-visible) {
    outline: none;
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary, #6366f1) 24%, transparent);
  }

  .pokka-panel :global(input[type='checkbox']:disabled),
  :global(.pokka-sheet-body input[type='checkbox']:disabled) {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
