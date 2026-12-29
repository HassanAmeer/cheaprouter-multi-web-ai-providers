<script lang="ts">
  import { onMount } from 'svelte'
  import {
    apiFetch,
    CHAT_IMAGE_ACCEPT,
    DEFAULT_SITE_SETTINGS,
    getStoredToken,
    isExternalHref,
    REF_CODE_STORAGE_KEY,
    safeHref,
    setStoredToken,
    uploadChatImage,
    validateChatImageFile,
    type AdItem,
    type SiteConfigResponse,
    type SiteSettings,
    type UserProfile,
  } from './lib/api'
  import ContactSheet from './components/ContactSheet.svelte'
  import FaqSection from './components/FaqSection.svelte'
  import FooterWaveBridge from './components/FooterWaveBridge.svelte'
  import SiteIcons from './components/SiteIcons.svelte'
  import AuthPage from './pages/landing/AuthPage.svelte'
  import Logo from './components/Logo.svelte'
  import UserDashboard from './pages/user/UserDashboard.svelte'
  import AdminDashboard from './pages/admin/AdminDashboard.svelte'
  import AdminLoginPage from './pages/admin/AdminLoginPage.svelte'
  import ApiDocsPage from './pages/landing/ApiDocsPage.svelte'
  import VoiceShowcase from './components/VoiceShowcase.svelte'
  import TtsPage from './pages/landing/TtsPage.svelte'
  import SttPage from './pages/landing/SttPage.svelte'

  // ── Isolated User & Admin Sessions + Path-Based Routing ──────────
  type AppView = 'home' | 'tts' | 'stt' | 'auth' | 'dashboard' | 'admin-login' | 'admin' | 'docs'
  let currentUser = $state<UserProfile | null>(null)
  let currentAdmin = $state<UserProfile | null>(null)
  let appView = $state<AppView>('home')
  let authMode = $state<'login' | 'register'>('login')
  let docsEngine = $state<'tts' | 'stt'>('tts')
  let dashboardInitialTab = $state<'analytics' | 'profile' | 'keys' | 'plans' | 'docs'>('analytics')
  let docsReturnView = $state<'home' | 'tts' | 'stt' | 'dashboard' | 'admin'>('home')
  let ttsInitialScroll = $state<'cloning' | 'step-generate' | null>(null)
  let ttsInitialVoice = $state<{ id: string; lang: string; region: string } | null>(null)
  let contactSheetOpen = $state(false)
  let mobileMenuOpen = $state(false)

  // ── Live Site Settings & Ads (managed from Admin Dashboard) ──────
  let siteSettings = $state<SiteSettings>(DEFAULT_SITE_SETTINGS)
  let siteAds = $state<AdItem[]>([])
  let dismissedAdIds = $state<string[]>([])

  const headerAds = $derived(siteAds.filter((a) => a.placement === 'header' && a.active && !dismissedAdIds.includes(a.id)))
  const bannerAds = $derived(siteAds.filter((a) => a.placement === 'banner' && a.active && !dismissedAdIds.includes(a.id)))
  const bottomAds = $derived(siteAds.filter((a) => a.placement === 'bottom' && a.active && !dismissedAdIds.includes(a.id)))
  const activeHeaderAd = $derived(headerAds[0] ?? null)
  const activeBottomAd = $derived(bottomAds[0] ?? null)

  const footerSocialLinks = $derived(siteSettings.social_links.filter((s) => s.enabled !== false && s.show_footer !== false))
  const headerContactButtons = $derived(siteSettings.contact_buttons.filter((c) => c.enabled !== false && c.show_header))
  const footerContactButtons = $derived(siteSettings.contact_buttons.filter((c) => c.enabled !== false && c.show_footer))
  const chatContactButtons = $derived(siteSettings.contact_buttons.filter((c) => c.enabled !== false && c.show_chat))
  const headerNavLinks = $derived(siteSettings.nav_links.filter((n) => n.enabled !== false && n.show_header))
  const footerNavLinks = $derived(siteSettings.nav_links.filter((n) => n.enabled !== false && n.show_footer))

  async function loadSiteConfig() {
    try {
      const res = await fetch('/api/site-config')
      if (!res.ok) return
      const data = (await res.json()) as SiteConfigResponse
      if (data?.settings) {
        siteSettings = {
          social_links: Array.isArray(data.settings.social_links) ? data.settings.social_links : [],
          contact_buttons: Array.isArray(data.settings.contact_buttons) ? data.settings.contact_buttons : [],
          nav_links: Array.isArray(data.settings.nav_links) ? data.settings.nav_links : [],
          updated_at: data.settings.updated_at,
        }
      }
      if (Array.isArray(data?.ads)) {
        siteAds = data.ads
      }
    } catch {}
  }

  function dismissAd(id: string) {
    if (!dismissedAdIds.includes(id)) {
      dismissedAdIds = [...dismissedAdIds, id]
    }
  }

  function navigateHref(rawUrl: string, e?: Event, label?: string) {
    const href = safeHref(rawUrl)
    const isSttLabel = (label || '').trim().toLowerCase() === 'stt'
    if (isSttLabel || href === '/stt' || href === '#stt') {
      e?.preventDefault()
      openStt()
    } else if (href === '/docs' || href === '/docs/tts') {
      e?.preventDefault()
      openDocs('tts', appView === 'dashboard' || appView === 'admin' ? appView : 'home')
    } else if (href === '/docs/stt') {
      e?.preventDefault()
      openDocs('stt', appView === 'dashboard' || appView === 'admin' ? appView : 'home')
    } else if (href === '/login') {
      e?.preventDefault()
      openAuth('login')
    } else if (href === '/signup') {
      e?.preventDefault()
      openAuth('register')
    } else if (href === '/tts' || href === '#tts' || href === '#studio' || href === '#cloning' || href === '#step-generate') {
      e?.preventDefault()
      openTts(href === '#cloning' ? 'cloning' : href === '#step-generate' ? 'step-generate' : null)
    } else if (href === '/dashboard') {
      e?.preventDefault()
      openView('dashboard')
    }
  }

  function pushPath(path: string, replace = false) {
    try {
      const current = window.location.pathname
      if (current !== path || window.location.hash) {
        if (replace) history.replaceState(null, '', path)
        else history.pushState(null, '', path)
      }
    } catch {}
  }

  function openTts(target: 'cloning' | 'step-generate' | null = null, voice: { id: string; lang: string; region: string } | null = null, replace = false) {
    ttsInitialScroll = target
    if (voice) ttsInitialVoice = voice
    appView = 'tts'
    window.scrollTo({ top: 0, behavior: 'smooth' })
    pushPath('/tts', replace)
  }

  function openStt(replace = false) {
    appView = 'stt'
    window.scrollTo({ top: 0, behavior: 'smooth' })
    pushPath('/stt', replace)
  }

  function openDocs(engine: 'tts' | 'stt' = 'tts', fromView?: 'home' | 'tts' | 'stt' | 'dashboard' | 'admin') {
    docsEngine = engine
    docsReturnView = fromView ?? (appView === 'dashboard' || appView === 'admin' || appView === 'tts' || appView === 'stt' ? appView : 'home')
    appView = 'docs'
    window.scrollTo({ top: 0, behavior: 'smooth' })
    pushPath(engine === 'stt' ? '/docs/stt' : '/docs')
  }

  function openAuth(mode: 'login' | 'register' = 'login', replace = false) {
    authMode = mode
    appView = 'auth'
    window.scrollTo({ top: 0, behavior: 'smooth' })
    pushPath(mode === 'register' ? '/signup' : '/login', replace)
  }

  function openAdminLogin(replace = false) {
    appView = 'admin-login'
    window.scrollTo({ top: 0, behavior: 'smooth' })
    pushPath('/admin/login', replace)
  }

  function openView(next: AppView, replace = false) {
    if (next === 'dashboard' && !currentUser) {
      openAuth('login', replace)
      return
    }
    if (next === 'admin' && !currentAdmin) {
      openAdminLogin(replace)
      return
    }
    appView = next
    window.scrollTo({ top: 0, behavior: 'smooth' })
    const pathMap: Record<AppView, string> = {
      home: '/',
      tts: '/tts',
      stt: '/stt',
      auth: authMode === 'register' ? '/signup' : '/login',
      dashboard: '/dashboard',
      'admin-login': '/admin/login',
      admin: '/admin',
      docs: docsEngine === 'stt' ? '/docs/stt' : '/docs',
    }
    pushPath(pathMap[next], replace)
  }

  async function handleLogout() {
    try { await apiFetch('/api/auth/logout', { method: 'POST' }, 'user') } catch {}
    setStoredToken('', 'user')
    currentUser = null
    if (appView === 'dashboard') openView('home', true)
  }

  async function handleAdminLogout() {
    try { await apiFetch('/api/admin/auth/logout', { method: 'POST' }, 'admin') } catch {}
    setStoredToken('', 'admin')
    currentAdmin = null
    if (appView === 'admin') openAdminLogin(true)
  }

  function handleAuthenticated(u: UserProfile) {
    currentUser = u
    appView = 'dashboard'
    pushPath('/dashboard', true)
  }

  function handleAdminAuthenticated(admin: UserProfile) {
    currentAdmin = admin
    appView = 'admin'
    pushPath('/admin', true)
  }

  function syncRouteFromLocation() {
    const pathname = (window.location.pathname || '/').replace(/\/+$/, '') || '/'
    const hash = window.location.hash

    if (pathname === '/admin/login' || hash === '#admin-login') {
      appView = currentAdmin ? 'admin' : 'admin-login'
      if (currentAdmin) pushPath('/admin', true)
      return
    }
    if (pathname === '/admin' || pathname.startsWith('/admin/') || hash === '#admin') {
      if (currentAdmin) appView = 'admin'
      else openAdminLogin(true)
      return
    }
    if (pathname === '/dashboard' || pathname.startsWith('/dashboard/') || hash === '#dashboard') {
      if (currentUser) appView = 'dashboard'
      else openAuth('login', true)
      return
    }
    if (pathname === '/login' || pathname === '/auth' || hash === '#login' || hash === '#auth') {
      authMode = 'login'
      appView = 'auth'
      return
    }
    if (pathname === '/signup' || pathname === '/register' || hash === '#signup' || hash === '#register') {
      authMode = 'register'
      appView = 'auth'
      return
    }
    if (pathname === '/docs/stt' || hash === '#docs-stt') {
      docsEngine = 'stt'
      appView = 'docs'
      return
    }
    if (pathname === '/docs' || pathname === '/docs/tts' || hash === '#docs' || hash === '#docs-tts') {
      docsEngine = 'tts'
      appView = 'docs'
      return
    }
    if (pathname === '/stt' || pathname.startsWith('/stt/') || hash === '#stt') {
      appView = 'stt'
      return
    }
    if (pathname === '/tts' || pathname.startsWith('/tts/') || hash === '#tts' || hash === '#studio' || hash === '#cloning' || hash === '#step-generate') {
      ttsInitialScroll = hash === '#cloning' ? 'cloning' : hash === '#step-generate' ? 'step-generate' : null
      appView = 'tts'
      return
    }
    appView = 'home'
  }

  onMount(async () => {
    try {
      const refCode = (new URLSearchParams(window.location.search).get('ref') || '').trim().toUpperCase()
      if (refCode) localStorage.setItem(REF_CODE_STORAGE_KEY, refCode)
    } catch {}
    const pathname = (window.location.pathname || '/').replace(/\/+$/, '') || '/'
    const hash = window.location.hash

    // Restore BOTH isolated sessions independently so user & admin can be logged in simultaneously
    const userToken = getStoredToken('user')
    const adminToken = getStoredToken('admin')

    await Promise.all([
      loadSiteConfig(),
      userToken
        ? apiFetch<{ user: UserProfile }>('/api/auth/me', {}, 'user')
            .then((res) => { currentUser = res.user })
            .catch(() => { setStoredToken('', 'user'); currentUser = null })
        : Promise.resolve(),
      adminToken
        ? apiFetch<{ user: UserProfile }>('/api/admin/auth/me', {}, 'admin')
            .then((res) => { currentAdmin = res.user })
            .catch(() => { setStoredToken('', 'admin'); currentAdmin = null })
        : Promise.resolve(),
    ])

    // Initial route resolution with strict session guards
    if (pathname === '/admin/login' || hash === '#admin-login') {
      appView = currentAdmin ? 'admin' : 'admin-login'
      if (currentAdmin) pushPath('/admin', true)
    } else if (pathname === '/admin' || pathname.startsWith('/admin/') || hash === '#admin') {
      if (currentAdmin) appView = 'admin'
      else openAdminLogin(true)
    } else if (pathname === '/dashboard' || pathname.startsWith('/dashboard/') || hash === '#dashboard') {
      if (currentUser) appView = 'dashboard'
      else openAuth('login', true)
    } else {
      syncRouteFromLocation()
    }

    const onPop = () => syncRouteFromLocation()
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  })


  // ── Theme Toggle (Dark Crimson Obsidian <-> Light Pearl Rose) ───
  let theme = $state<'dark' | 'light'>('dark')

  function toggleTheme() {
    theme = theme === 'dark' ? 'light' : 'dark'
    try { localStorage.setItem('cheap_voices_theme', theme) } catch {}
  }

  const AMBIENT_PARTICLES = Array.from({ length: 150 }, (_, i) => {
    const s = ['h-1 w-1', 'h-1.5 w-1.5', 'h-1 w-1', 'h-1.5 w-1.5 blur-[1px]', 'h-2 w-2 blur-[1px]'][i % 5]
    const c = ['bg-zinc-100', 'bg-zinc-200', 'bg-zinc-300', 'bg-zinc-400', 'bg-rose-100'][(i * 3) % 5]
    const l = `${((i * 37.3 + (i % 7) * 4.1) % 97) + 1.5}%`
    const t = `${((i * 19.7 + Math.floor(i / 10) * 2.3) % 96) + 2}%`
    const d = `${(7.0 + ((i * 17) % 45) / 10).toFixed(1)}s`
    const dl = `${(((i * 13) % 36) / 10).toFixed(1)}s`
    const dr = `${((i % 2 === 0 ? 1 : -1) * (8 + (i % 9)))}px`
    const o = (0.24 + ((i * 7) % 28) / 100).toFixed(2)
    return { l, t, s, c, d, dl, dr, o }
  })

  // ── Left-Edge Vertical Dock State (scroll-triggered past hero) ──
  let activeBottomTab = $state<'clone' | 'generate' | 'stream' | 'api'>('clone')
  let showLeftDock = $state(false)
  let apiCopied = $state(false)
  let aiPromptCopied = $state(false)
  let activeApiEndpoint = $state<'speech' | 'stream' | 'clone'>('speech')

  const apiEndpoints: Array<{
    id: 'speech' | 'stream' | 'clone'
    method: 'POST'
    path: string
    title: string
    desc: string
    snippet: string
  }> = [
    {
      id: 'speech',
      method: 'POST',
      path: '/v1/audio/speech',
      title: 'Generate Speech (WAV)',
      desc: 'Generate full lossless WAV audio with any built-in or cloned voice.',
      snippet: `curl -X POST https://api.cheapvoices.com/v1/audio/speech \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"cheap-voices-v1","voice":"en-us-f","input":"Hello world!"}' \\
  --output speech.wav`,
    },
    {
      id: 'stream',
      method: 'POST',
      path: '/v1/audio/stream',
      title: 'Live Stream (NDJSON)',
      desc: 'Low-latency chunk-by-chunk NDJSON audio streaming for real-time apps.',
      snippet: `curl -N -X POST https://api.cheapvoices.com/v1/audio/stream \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"cheap-voices-v1","voice":"en-us-m","input":"Streaming live audio!","chunk_size":"auto"}'`,
    },
    {
      id: 'clone',
      method: 'POST',
      path: '/v1/voices/clone',
      title: 'Clone Voice Profile',
      desc: 'Upload a clean 5-10s audio clip to create a reusable cloned voice.',
      snippet: `curl -X POST https://api.cheapvoices.com/v1/voices/clone \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -F "name=My Custom Voice" \\
  -F "language=en" \\
  -F "sample=@reference.wav"`,
    },
  ]

  const selectedApiEndpoint = $derived(
    apiEndpoints.find((e) => e.id === activeApiEndpoint) ?? apiEndpoints[0]
  )

  const pricingPlans = [
    {
      name: 'Free',
      price: '$0',
      period: '/mo',
      tagline: 'For trying voices & personal projects',
      featured: false,
      cta: 'Start Free',
      features: [
        '10,000 characters / month',
        'Access to Cheap Voices models',
        'Standard WAV downloads',
        '2 saved voice clones',
        'Community support',
      ],
    },
    {
      name: 'Pro',
      price: '$19',
      period: '/mo',
      tagline: 'For creators, podcasts & live apps',
      featured: true,
      badge: 'Most Popular',
      cta: 'Get Pro',
      features: [
        '500,000 characters / month',
        'Priority NDJSON live streaming',
        'Unlimited voice clones',
        'Full REST API & Bearer keys',
        'Commercial usage license',
      ],
    },
    {
      name: 'Enterprise',
      price: '$99',
      period: '/mo',
      tagline: 'For teams scaling production audio',
      featured: false,
      cta: 'Contact Sales',
      features: [
        '5,000,000 characters / month',
        'Dedicated low-latency cluster',
        'Custom voice model training',
        'Team seats & usage analytics',
        '99.9% uptime SLA & support',
      ],
    },
  ]

  function handleBottomTab(tab: 'clone' | 'generate' | 'stream' | 'api') {
    activeBottomTab = tab
    if (tab === 'clone') {
      openTts('cloning')
    } else if (tab === 'generate' || tab === 'stream') {
      openTts('step-generate')
    } else if (tab === 'api') {
      document.getElementById('api')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  function copyApiSnippet() {
    try {
      navigator.clipboard?.writeText(selectedApiEndpoint.snippet)
      apiCopied = true
      setTimeout(() => (apiCopied = false), 1800)
    } catch {}
  }

  function copyFullAiPrompt() {
    const prompt = `Integrate Cheap Voices API (model: cheap-voices-v1) into my project.

Base URL: https://api.cheapvoices.com
Auth Header: Authorization: Bearer YOUR_API_KEY

Endpoints:
1. POST /v1/audio/speech — Generate full lossless WAV audio.
2. POST /v1/audio/stream — Real-time NDJSON chunk-by-chunk audio streaming.
3. POST /v1/voices/clone — Upload a 5-10s sample to create a reusable cloned voice.

Active Example (${selectedApiEndpoint.path}):
${selectedApiEndpoint.snippet}`
    try {
      navigator.clipboard?.writeText(prompt)
      aiPromptCopied = true
      setTimeout(() => (aiPromptCopied = false), 2000)
    } catch {}
  }

  // ── Floating Bottom-Right Contact Support / Live Chat Sheet ──────
  type SupportMsg = { id: string | number; from: 'user' | 'support'; text: string; imageUrl?: string | null; time: string }
  let supportOpen = $state(false)
  let supportOnline = $state(false)
  let supportReplyEta = $state('We will contact you within 2 hours')
  let supportDraft = $state('')
  let supportImageFile = $state<File | null>(null)
  let supportImagePreview = $state('')
  let supportImageError = $state('')
  let supportUploading = $state(false)
  let supportLightboxUrl = $state('')
  let supportFileInputEl = $state<HTMLInputElement | null>(null)
  let supportScrollEl = $state<HTMLDivElement | null>(null)
  let supportMessages = $state<SupportMsg[]>([
    {
      id: 1,
      from: 'support',
      text: 'Hi! Need help with Voice Cloning, languages, or audio export? Drop a message or screenshot here.',
      time: 'Now',
    },
  ])

  function pickSupportImage(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    const validationErr = validateChatImageFile(file)
    if (validationErr) {
      supportImageError = validationErr
      return
    }
    supportImageError = ''
    if (supportImagePreview) {
      try { URL.revokeObjectURL(supportImagePreview) } catch {}
    }
    supportImageFile = file
    supportImagePreview = URL.createObjectURL(file)
  }

  function clearSupportImage() {
    if (supportImagePreview) {
      try { URL.revokeObjectURL(supportImagePreview) } catch {}
    }
    supportImageFile = null
    supportImagePreview = ''
    supportImageError = ''
  }

  async function syncSupportMessages() {
    if (!currentUser) return
    try {
      const res = await apiFetch<{ messages: Array<{ id: string; message: string; image_url?: string | null; sender_role?: string; created_at: string }> }>('/api/contact/my')
      if (Array.isArray(res.messages) && res.messages.length > 0) {
        const mapped: SupportMsg[] = res.messages.map((m) => ({
          id: m.id,
          from: m.sender_role === 'admin' ? 'support' : 'user',
          text: m.message || '',
          imageUrl: m.image_url || null,
          time: (() => {
            try { return new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) } catch { return 'Now' }
          })(),
        }))
        supportMessages = [
          {
            id: 'welcome',
            from: 'support',
            text: 'Hi! Need help with Voice Cloning, languages, or audio export? Drop a message or screenshot here.',
            time: '',
          },
          ...mapped,
        ]
      }
    } catch {}
  }

  async function fetchSupportStatus() {
    try {
      const res = await fetch('/api/support/status')
      if (!res.ok) return
      const data = await res.json()
      supportOnline = Boolean(data?.online)
      supportReplyEta = String(
        data?.reply_eta ||
          (supportOnline
            ? 'Typically replies in a few minutes'
            : 'We will contact you within 2 hours'),
      )
    } catch {
      supportOnline = false
      supportReplyEta = 'We will contact you within 2 hours'
    }
  }

  $effect(() => {
    if (appView === 'admin' || appView === 'admin-login') {
      supportOpen = false
      return
    }
    if (supportOpen) {
      void fetchSupportStatus()
      void loadSiteConfig()
      if (currentUser) void syncSupportMessages()
      const statusTimer = setInterval(() => {
        void fetchSupportStatus()
      }, 30000)
      const msgTimer = currentUser
        ? setInterval(() => {
            void syncSupportMessages()
          }, 8000)
        : null
      return () => {
        clearInterval(statusTimer)
        if (msgTimer) clearInterval(msgTimer)
      }
    }
  })

  function nowTimeLabel(): string {
    try {
      return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    } catch {
      return 'Now'
    }
  }

  function saveSupportDraft(val: string) {
    try {
      if (val.trim()) {
        localStorage.setItem('cheap_voices_support_draft', val)
      } else {
        localStorage.removeItem('cheap_voices_support_draft')
      }
    } catch {}
  }

  async function sendSupportMessage(preset?: string) {
    const content = (preset ?? supportDraft).trim()
    const pendingFile = preset ? null : supportImageFile
    if (!content && !pendingFile) return

    // Save draft to localStorage & redirect to login if user is not authenticated
    if (!currentUser) {
      supportDraft = content
      saveSupportDraft(content)
      supportOpen = false
      openAuth('login')
      return
    }

    supportUploading = true
    let uploadedUrl: string | null = null
    try {
      if (pendingFile) {
        uploadedUrl = await uploadChatImage(pendingFile)
      }
      const next: SupportMsg[] = [
        ...supportMessages,
        { id: Date.now(), from: 'user', text: content, imageUrl: uploadedUrl, time: nowTimeLabel() },
      ]
      supportMessages = next
      supportDraft = ''
      saveSupportDraft('')
      clearSupportImage()
      try { localStorage.setItem('cheap_voices_support_chat', JSON.stringify(next.slice(-40))) } catch {}

      await apiFetch('/api/contact', {
        method: 'POST',
        body: JSON.stringify({
          name: currentUser.name,
          email: currentUser.email,
          subject: 'Live Support Chat',
          message: content,
          image_url: uploadedUrl,
          account_id: currentUser.id,
        }),
      })
      void syncSupportMessages()
    } catch (err) {
      const msgText =
        err instanceof Error && err.message
          ? err.message
          : 'Could not upload/send right now. Please try again.'
      const ack: SupportMsg = {
        id: Date.now() + 1,
        from: 'support',
        text: msgText,
        time: nowTimeLabel(),
      }
      supportMessages = [...supportMessages, ack]
    } finally {
      supportUploading = false
    }
  }

  $effect(() => {
    const val = supportDraft
    try {
      if (val) {
        localStorage.setItem('cheap_voices_support_draft', val)
      }
    } catch {}
  })

  $effect(() => {
    const _len = supportMessages.length
    if (supportOpen && supportScrollEl) {
      queueMicrotask(() => {
        if (supportScrollEl) supportScrollEl.scrollTop = supportScrollEl.scrollHeight
      })
    }
  })


  onMount(() => {
    try {
      const savedTheme = localStorage.getItem('cheap_voices_theme')
      if (savedTheme === 'light' || savedTheme === 'dark') theme = savedTheme
      const savedChat = localStorage.getItem('cheap_voices_support_chat')
      if (savedChat) {
        const parsed = JSON.parse(savedChat)
        if (Array.isArray(parsed) && parsed.length > 0) supportMessages = parsed
      }
      const savedDraft = localStorage.getItem('cheap_voices_support_draft')
      if (savedDraft) supportDraft = savedDraft
    } catch {}
    const onScroll = () => {
      showLeftDock = window.scrollY > 420
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      clearInterval(tick)
      window.removeEventListener('scroll', onScroll)
    }
  })

  const features = [
    { title: '25+ Languages', desc: 'Native Urdu, English, Hindi, Arabic, Persian, Turkish, Spanish, Chinese, and more with regional accents.' },
    { title: '10s Voice Cloning', desc: 'Record straight from your mic or upload any clean sample to create your own reusable cloned voice instantly.' },
    { title: 'Real-Time Streaming', desc: 'Chunk-by-chunk NDJSON PCM audio streaming starts playing within milliseconds before generation finishes.' },
    { title: '100% Free & Unlimited', desc: 'Zero per-character billing, zero subscription walls, and free lossless WAV downloads for every clip.' },
    { title: 'Full Control', desc: 'Tune Male/Female voices, regional accents, temperature, speed, sentence pause, and paragraph pause.' },
    { title: 'Creator Ready', desc: 'Built for YouTube narration, Facebook reels, TikTok voiceovers, Threads audio clips, and podcasts.' },
  ]
</script>

<div class="tts-gradient-page min-h-screen overflow-x-clip text-rose-50" data-theme={theme}>
{#if appView === 'auth'}
  <AuthPage
    {theme}
    initialMode={authMode}
    onAuthenticated={handleAuthenticated}
    onBackHome={() => openView('home')}
  />
{:else if appView === 'admin-login'}
  <AdminLoginPage
    {theme}
    onAuthenticated={handleAdminAuthenticated}
    onBackHome={() => openView('home')}
  />
{:else if appView === 'tts'}
  <TtsPage
    {theme}
    user={currentUser}
    navLinks={headerNavLinks}
    contactButtons={headerContactButtons}
    initialVoice={ttsInitialVoice}
    initialScrollTarget={ttsInitialScroll}
    onToggleTheme={toggleTheme}
    onBackHome={() => openView('home')}
    onOpenAuth={openAuth}
    onOpenDashboard={() => {
      dashboardInitialTab = 'analytics'
      openView('dashboard')
    }}
    onOpenAdmin={() => openView('admin')}
    onOpenDocs={(eng) => openDocs(eng || 'tts', 'tts')}
    onOpenStt={() => openStt()}
    onOpenContact={() => (supportOpen = true)}
    onClaimOffer={() => {
      if (currentUser) {
        dashboardInitialTab = 'plans'
        openView('dashboard')
      } else {
        openAuth('register')
      }
    }}
    onNavigateHref={navigateHref}
    onScrollHandled={() => { ttsInitialScroll = null }}
  />
{:else if appView === 'stt'}
  <SttPage
    {theme}
    user={currentUser}
    contactButtons={headerContactButtons}
    onToggleTheme={toggleTheme}
    onBackHome={() => openView('home')}
    onOpenTts={() => openTts(null)}
    onOpenAuth={openAuth}
    onOpenDashboard={() => { dashboardInitialTab = 'analytics'; openView('dashboard') }}
    onOpenAdmin={() => openView('admin')}
    onOpenDocs={(eng) => openDocs(eng || 'stt', 'stt')}
    onOpenContact={() => (supportOpen = true)}
    onNavigateHref={navigateHref}
  />
{:else if appView === 'docs'}
  <ApiDocsPage
    {theme}
    user={currentUser}
    initialEngine={docsEngine}
    backLabel={docsReturnView === 'dashboard' ? '← Dashboard' : docsReturnView === 'admin' ? '← Admin' : docsReturnView === 'tts' ? '← TTS Studio' : docsReturnView === 'stt' ? '← STT Studio' : '← Home'}
    onToggleTheme={toggleTheme}
    onBackHome={() => openView(docsReturnView)}
    onOpenAuth={openAuth}
    onOpenDashboard={() => {
      if (docsReturnView === 'admin' && currentAdmin) {
        openView('admin')
        return
      }
      dashboardInitialTab = 'analytics'
      openView('dashboard')
    }}
    onManageKeys={() => {
      if (!currentUser) {
        openAuth('login')
        return
      }
      dashboardInitialTab = 'keys'
      openView('dashboard')
    }}
    onOpenContact={() => (supportOpen = true)}
  />
{:else if appView === 'dashboard' && currentUser}
  <UserDashboard
    user={currentUser}
    {theme}
    initialTab={dashboardInitialTab}
    onUserUpdate={(u) => (currentUser = u)}
    onLogout={handleLogout}
    onBackHome={() => openView('home')}
    onOpenContact={() => (supportOpen = true)}
    onOpenDocs={(eng) => openDocs(eng || 'tts', 'dashboard')}
  />
{:else if appView === 'admin' && currentAdmin}
  <AdminDashboard
    admin={currentAdmin}
    {theme}
    onLogout={handleAdminLogout}
    onBackHome={() => { void loadSiteConfig(); openView('home') }}
  />
{:else}
  <!-- ══════════ FULL-BLEED HERO + SEAMLESS NAVBAR (Zoes Style) ══════════ -->
  <section id="top" class="tts-hero w-full">
    <div class="tts-hero-grid" aria-hidden="true"></div>
    <div class="tts-hero-glow" aria-hidden="true"></div>

    <!-- Admin-Controlled Header Ad Bar (Same color as Navbar + Mascot felt/hair texture + subtle divider) -->
    {#if activeHeaderAd}
      <div
        class="relative z-30 w-full overflow-hidden border-b {theme === 'light'
          ? 'border-zinc-900/10 bg-transparent text-zinc-900'
          : 'border-[#94a3ff]/15 bg-transparent text-slate-100'}"
      >
        <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-70" aria-hidden="true"></div>
        <div class="relative z-10 mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2 text-xs sm:gap-3 sm:px-6">
          <div class="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
            {#if activeHeaderAd.image_url}
              <img src={activeHeaderAd.image_url} alt={activeHeaderAd.title} class="h-6 w-6 shrink-0 rounded-md border object-cover {theme === 'light' ? 'border-zinc-300' : 'border-white/15'}" />
            {:else if activeHeaderAd.icon_key !== 'none'}
              <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border {theme === 'light' ? 'border-zinc-300/70 bg-white/60 text-zinc-800' : 'border-white/15 bg-white/[0.06] text-slate-200'}">
                <SiteIcons name={activeHeaderAd.icon_key} cls="h-3.5 w-3.5" />
              </span>
            {/if}
            {#if activeHeaderAd.badge}
              <span class="hidden shrink-0 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider sm:inline-flex {theme === 'light' ? 'border-zinc-400/50 bg-white/70 text-zinc-800' : 'border-white/15 bg-white/[0.07] text-slate-200'}">
                {activeHeaderAd.badge}
              </span>
            {/if}
            <span class="truncate font-semibold">{activeHeaderAd.title}</span>
            {#if activeHeaderAd.subtitle}
              <span class="hidden truncate md:inline {theme === 'light' ? 'text-zinc-600' : 'text-slate-300/75'}">· {activeHeaderAd.subtitle}</span>
            {/if}
          </div>
          <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {#if activeHeaderAd.cta_text && activeHeaderAd.cta_url}
              <a
                href={safeHref(activeHeaderAd.cta_url)}
                target={isExternalHref(activeHeaderAd.cta_url) ? '_blank' : undefined}
                rel={isExternalHref(activeHeaderAd.cta_url) ? 'noopener noreferrer' : undefined}
                onclick={(e) => navigateHref(activeHeaderAd.cta_url, e)}
                class="whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors sm:px-3.5 {theme === 'light'
                  ? 'bg-zinc-900 text-white hover:bg-black'
                  : 'bg-white text-[#070a16] hover:bg-slate-200'}"
              >
                {activeHeaderAd.cta_text}
              </a>
            {/if}
            <button
              type="button"
              onclick={() => dismissAd(activeHeaderAd.id)}
              aria-label="Dismiss announcement"
              class="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border text-[11px] transition-colors {theme === 'light'
                ? 'border-zinc-400/50 text-zinc-700 hover:bg-black/10'
                : 'border-white/15 text-slate-300 hover:bg-white/10 hover:text-white'}"
            >✕</button>
          </div>
        </div>
      </div>
    {/if}

    <!-- Seamless Floating Navbar (zero separate bar, blends straight into hero gradient) -->
    <header class="relative z-20 w-full bg-transparent">
      <div class="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-4 sm:gap-4 sm:px-6 sm:py-5">
        <a href="#top" class="flex shrink-0 items-center">
          <Logo size="md" {theme} />
        </a>
        <nav class="hidden items-center gap-3.5 text-sm font-medium text-white/80 whitespace-nowrap md:flex lg:gap-5">
          {#if headerNavLinks.length > 0}
            {#each headerNavLinks as nl (nl.id)}
              <a
                href={safeHref(nl.url)}
                target={isExternalHref(nl.url) ? '_blank' : undefined}
                rel={isExternalHref(nl.url) ? 'noopener noreferrer' : undefined}
                onclick={(e) => navigateHref(nl.url, e, nl.label)}
                class="hover:text-rose-300 transition-colors"
              >{nl.label}</a>
            {/each}
          {:else}
            <a href="/tts" onclick={(e) => { e.preventDefault(); openTts('step-generate') }} class="hover:text-rose-300 transition-colors">TTS</a>
            <a href="/tts#cloning" onclick={(e) => { e.preventDefault(); openTts('cloning') }} class="hover:text-rose-300 transition-colors">Clone</a>
            <a href="/stt" onclick={(e) => { e.preventDefault(); openStt() }} class="hover:text-rose-300 transition-colors">STT</a>
            <a href="/tts#step-generate" onclick={(e) => { e.preventDefault(); openTts('step-generate') }} class="hover:text-rose-300 transition-colors">Stream</a>
          {/if}
          <button
            type="button"
            onclick={() => openDocs('tts', 'home')}
            class="cursor-pointer hover:text-rose-300 transition-colors"
          >API Docs</button>
          <button
            type="button"
            onclick={() => (supportOpen = true)}
            class="cursor-pointer hover:text-rose-300 transition-colors"
          >Contact</button>
        </nav>
        <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {#each headerContactButtons.slice(0, 2) as cb (cb.id)}
            <a
              href={safeHref(cb.url)}
              target={isExternalHref(cb.url) ? '_blank' : undefined}
              rel={isExternalHref(cb.url) ? 'noopener noreferrer' : undefined}
              onclick={(e) => navigateHref(cb.url, e)}
              class="hidden lg:inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-white/90 backdrop-blur-md transition-all hover:border-white/40 hover:bg-white/15 hover:text-white"
            >
              <SiteIcons name={cb.type} cls="h-3.5 w-3.5" />
              <span>{cb.label}</span>
            </a>
          {/each}
          <button
            type="button"
            onclick={toggleTheme}
            aria-label="Toggle light and dark theme"
            class="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 text-xs font-medium text-white backdrop-blur-md hover:border-rose-300/60 hover:bg-rose-500/20 cursor-pointer transition-all sm:h-auto sm:px-3 sm:py-1.5"
          >
            {#if theme === 'dark'}
              <svg class="h-3.5 w-3.5 text-rose-200" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="4"></circle>
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>
              </svg>
              <span class="hidden sm:inline">Light</span>
            {:else}
              <svg class="h-3.5 w-3.5 text-rose-200" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
              </svg>
              <span class="hidden sm:inline">Dark</span>
            {/if}
          </button>

          {#if currentUser}
            <button
              type="button"
              onclick={() => openView('dashboard')}
              class="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-rose-400/40 bg-rose-500/20 px-2.5 text-xs font-semibold text-white backdrop-blur-sm hover:bg-rose-500/35 transition-colors sm:h-auto sm:px-3.5 sm:py-1.5"
            >
              <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"></span>
              <span>Dashboard</span>
            </button>
            {#if currentUser.role === 'admin'}
              <button
                type="button"
                onclick={() => openView('admin')}
                class="hidden sm:inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-400/40 bg-amber-500/20 px-3.5 py-1.5 text-xs font-semibold text-amber-100 backdrop-blur-sm hover:bg-amber-500/35 transition-colors"
              >
                <span>Admin</span>
              </button>
            {/if}
          {:else}
            <button
              type="button"
              onclick={() => openAuth('login')}
              class="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-rose-500 px-3 text-xs font-bold text-white shadow-[0_6px_18px_rgba(225,29,72,0.35)] hover:bg-rose-400 transition-colors sm:h-auto sm:px-4 sm:py-1.5"
            >
              <span>Sign In</span>
            </button>
          {/if}

          <button
            type="button"
            onclick={() => (mobileMenuOpen = !mobileMenuOpen)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-white/10 text-white backdrop-blur-md transition-colors hover:border-rose-300/60 hover:bg-rose-500/20 md:hidden"
          >
            {#if mobileMenuOpen}
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            {:else}
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                <line x1="4" y1="7" x2="20" y2="7" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="17" x2="20" y2="17" />
              </svg>
            {/if}
          </button>
        </div>
      </div>

      {#if mobileMenuOpen}
        <div class="mx-4 mb-2 rounded-2xl border p-3 backdrop-blur-xl md:hidden {theme === 'light'
          ? 'border-zinc-900/10 bg-white/95 text-zinc-900 shadow-lg'
          : 'border-white/15 bg-[#0d0714]/95 text-white shadow-2xl'}">
          <nav class="flex flex-col gap-1 text-sm font-medium">
            {#if headerNavLinks.length > 0}
              {#each headerNavLinks as nl (nl.id)}
                <a
                  href={safeHref(nl.url)}
                  target={isExternalHref(nl.url) ? '_blank' : undefined}
                  rel={isExternalHref(nl.url) ? 'noopener noreferrer' : undefined}
                  onclick={(e) => { mobileMenuOpen = false; navigateHref(nl.url, e, nl.label) }}
                  class="rounded-xl px-3 py-2 transition-colors {theme === 'light' ? 'hover:bg-rose-50 hover:text-rose-700' : 'hover:bg-white/10 hover:text-rose-200'}"
                >{nl.label}</a>
              {/each}
            {:else}
              <a href="/stt" onclick={(e) => { e.preventDefault(); mobileMenuOpen = false; openStt() }} class="rounded-xl px-3 py-2 transition-colors {theme === 'light' ? 'hover:bg-rose-50 hover:text-rose-700' : 'hover:bg-white/10 hover:text-rose-200'}">STT</a>
              <a href="#step-generate" onclick={() => (mobileMenuOpen = false)} class="rounded-xl px-3 py-2 transition-colors {theme === 'light' ? 'hover:bg-rose-50 hover:text-rose-700' : 'hover:bg-white/10 hover:text-rose-200'}">TTS</a>
              <a href="#cloning" onclick={() => (mobileMenuOpen = false)} class="rounded-xl px-3 py-2 transition-colors {theme === 'light' ? 'hover:bg-rose-50 hover:text-rose-700' : 'hover:bg-white/10 hover:text-rose-200'}">Clone</a>
              <a href="#step-generate" onclick={(e) => { e.preventDefault(); mobileMenuOpen = false; handleBottomTab('stream') }} class="rounded-xl px-3 py-2 transition-colors {theme === 'light' ? 'hover:bg-rose-50 hover:text-rose-700' : 'hover:bg-white/10 hover:text-rose-200'}">Stream</a>
            {/if}
            <button
              type="button"
              onclick={() => { mobileMenuOpen = false; openDocs('tts', 'home') }}
              class="cursor-pointer rounded-xl px-3 py-2 text-left transition-colors {theme === 'light' ? 'hover:bg-rose-50 hover:text-rose-700' : 'hover:bg-white/10 hover:text-rose-200'}"
            >API Docs</button>
            <button
              type="button"
              onclick={() => { mobileMenuOpen = false; supportOpen = true }}
              class="cursor-pointer rounded-xl px-3 py-2 text-left transition-colors {theme === 'light' ? 'hover:bg-rose-50 hover:text-rose-700' : 'hover:bg-white/10 hover:text-rose-200'}"
            >Contact</button>
            {#if currentUser && currentUser.role === 'admin'}
              <button
                type="button"
                onclick={() => { mobileMenuOpen = false; openView('admin') }}
                class="cursor-pointer rounded-xl px-3 py-2 text-left font-semibold transition-colors {theme === 'light' ? 'text-amber-700 hover:bg-amber-50' : 'text-amber-200 hover:bg-amber-500/15'}"
              >Admin Panel</button>
            {/if}
            {#if headerContactButtons.length > 0}
              <div class="mt-2 flex flex-wrap gap-2 border-t pt-2.5 {theme === 'light' ? 'border-zinc-900/10' : 'border-white/10'}">
                {#each headerContactButtons.slice(0, 2) as cb (cb.id)}
                  <a
                    href={safeHref(cb.url)}
                    target={isExternalHref(cb.url) ? '_blank' : undefined}
                    rel={isExternalHref(cb.url) ? 'noopener noreferrer' : undefined}
                    onclick={(e) => { mobileMenuOpen = false; navigateHref(cb.url, e) }}
                    class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium {theme === 'light'
                      ? 'border-zinc-300 bg-zinc-50 text-zinc-800'
                      : 'border-white/20 bg-white/[0.08] text-white/90'}"
                  >
                    <SiteIcons name={cb.type} cls="h-3.5 w-3.5" />
                    <span>{cb.label}</span>
                  </a>
                {/each}
              </div>
            {/if}
          </nav>
        </div>
      {/if}
    </header>

    <!-- Floating Centered Headline Above Artwork Horizon -->
    <div class="relative z-10 mx-auto max-w-4xl px-4 pt-4 pb-5 text-center sm:px-5 sm:pt-7 sm:pb-8">
      <h1 class="text-[2.15rem] font-extrabold tracking-tight text-white sm:text-6xl md:text-[64px] leading-[1.08] sm:leading-[1.06] drop-shadow-[0_6px_28px_rgba(0,0,0,0.65)]">
        Your voices.
        <span class="block relative mx-auto w-fit bg-gradient-to-r from-rose-300 via-red-200 to-rose-400 bg-clip-text text-transparent pb-1.5">
          One studio.
          <svg class="absolute -bottom-0.5 left-0 w-full h-3 text-rose-400/80" viewBox="0 0 320 14" fill="none" preserveAspectRatio="none">
            <path d="M3 10.5C88 2.5 232 2.5 317 9.5" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" />
          </svg>
        </span>
      </h1>

      <p class="mx-auto mt-3.5 max-w-xl text-sm text-rose-50/80 sm:text-base leading-relaxed drop-shadow-[0_2px_14px_rgba(0,0,0,0.7)]">
        Generate lifelike speech, stream live audio, and clone any voice in 10 seconds — 100% free.
      </p>

      <div class="mt-5 flex flex-col items-center justify-center gap-2.5 sm:flex-row sm:flex-wrap sm:gap-3">
        <a
          href="/tts"
          onclick={(e) => { e.preventDefault(); openTts('step-generate') }}
          class="inline-flex w-full max-w-[260px] items-center justify-center gap-2 rounded-full bg-rose-400 px-6 py-2.5 text-xs sm:w-auto sm:max-w-none sm:text-sm font-bold text-[#1a0508] shadow-[0_8px_30px_rgba(225,29,72,0.45)] hover:bg-rose-300 transition-colors"
        >
          <span>Start Generating Free</span>
        </a>
        <a
          href="/tts#cloning"
          onclick={(e) => { e.preventDefault(); openTts('cloning') }}
          class="inline-flex w-full max-w-[260px] items-center justify-center gap-2 rounded-full border border-white/20 bg-black/40 px-6 py-2.5 text-xs sm:w-auto sm:max-w-none sm:text-sm font-semibold text-white backdrop-blur-md hover:border-rose-300/60 hover:bg-black/60 transition-colors"
        >
          <span class="text-rose-300">▸</span>
          <span>Clone a Voice</span>
        </a>
      </div>
    </div>

    <!-- Full-Width Uncropped 16:9 Artwork Blending Seamlessly Into Top & Bottom -->
    <div class="tts-hero-artwork">
      <img
        src={theme === 'light' ? '/hero-tts-light.jpg' : '/hero-tts.jpg?v=dark2'}
        alt="Cheap Voices AI voice streaming and cloning studio"
        width="1024"
        height="576"
        loading="eager"
      />
      <div class="tts-hero-red-tint" aria-hidden="true"></div>
      <div class="tts-hero-artwork-fade" aria-hidden="true"></div>
    </div>

    <!-- Concave smile-curve bridge matching the hero table bottom arc -->
    <div class="hero-curve-bridge pointer-events-none absolute inset-x-0 -bottom-px z-10 w-full leading-none" aria-hidden="true">
      <svg class="block h-16 w-full sm:h-24 lg:h-32" viewBox="0 0 1440 150" preserveAspectRatio="none">
        <defs>
          <linearGradient id="tableCurveRim" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color={theme === 'light' ? 'rgba(225,29,72,0)' : 'rgba(244,63,94,0)'} />
            <stop offset="22%" stop-color={theme === 'light' ? 'rgba(225,29,72,0.22)' : 'rgba(244,63,94,0.34)'} />
            <stop offset="50%" stop-color={theme === 'light' ? 'rgba(225,29,72,0.42)' : 'rgba(251,113,133,0.68)'} />
            <stop offset="78%" stop-color={theme === 'light' ? 'rgba(225,29,72,0.22)' : 'rgba(244,63,94,0.34)'} />
            <stop offset="100%" stop-color={theme === 'light' ? 'rgba(225,29,72,0)' : 'rgba(244,63,94,0)'} />
          </linearGradient>
        </defs>
        <!-- Filled curved lip lifting left/right sides UP and dipping center DOWN -->
        <path
          class="hero-curve-fill"
          d="M 0,10 Q 720,264 1440,10 L 1440,150 L 0,150 Z"
          fill={theme === 'light' ? '#f1e6ec' : '#0f0003'}
        />
        <!-- Soft glowing rim echoing the curved table LED edge -->
        <path
          d="M 0,10 Q 720,264 1440,10"
          fill="none"
          stroke="url(#tableCurveRim)"
          stroke-width={theme === 'light' ? '2' : '2.2'}
        />
      </svg>
    </div>
  </section>

  <!-- Shared concave curve clip for the mascot felt lip (matches hero table arc) -->
  <svg width="0" height="0" class="absolute" aria-hidden="true" focusable="false">
    <defs>
      <clipPath id="feltCurveClip" clipPathUnits="objectBoundingBox">
        <path d="M 0,0.08 Q 0.5,1.82 1,0.08 L 1,1 L 0,1 Z" />
      </clipPath>
    </defs>
  </svg>

  <!-- ══════════ FULL-WIDTH LOWER CANVAS WITH CONTINUOUS AMBIENT PARTICLES ══════════ -->
  <div class="lower-themed-surface relative w-full overflow-x-clip">
    <!-- Mascot felt lip following the hero's concave curve up to its glowing rim -->
    <div class="plush-curved-top pointer-events-none absolute inset-x-0 z-[11] {theme === 'light' ? 'plush-curved-top-light' : ''}" aria-hidden="true"></div>
    <!-- Plush velvet / micro-felt fiber layer matching the mascot table surface -->
    <div class="plush-felt-layer pointer-events-none absolute inset-0 z-0" aria-hidden="true"></div>
    <!-- Full-section drifting ambient particles spanning 100% width down to footer (150 particles · 4x speed) -->
    <div class="pointer-events-none absolute inset-0 z-0" aria-hidden="true">
      {#each AMBIENT_PARTICLES as pt, idx (idx)}
        <span
          class="ambient-particle {pt.s} {pt.c}"
          style="left: {pt.l}; top: {pt.t}; --p-dur: {pt.d}; --p-delay: {pt.dl}; --p-drift: {pt.dr}; --p-opacity: {pt.o};"
        ></span>
      {/each}
    </div>

  <!-- ══════════ ADMIN-CONTROLLED BANNER AD SLOT ══════════ -->
  {#if bannerAds.length > 0}
    <div class="relative z-10 mx-auto max-w-6xl space-y-3 px-4 pt-10 sm:px-16 sm:pt-14">
      {#each bannerAds as ad (ad.id)}
        <div
          class="relative overflow-hidden rounded-2xl border px-4 py-4 backdrop-blur-md sm:px-6 {theme === 'light'
            ? 'border-zinc-300 bg-white/95 text-zinc-900 shadow-sm'
            : 'border-white/12 bg-gradient-to-br from-[#18181b]/95 via-[#0f0f11]/95 to-[#09090b]/95 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-35" aria-hidden="true"></div>
          <div class="relative z-10 flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div class="flex min-w-0 items-start gap-3 sm:items-center sm:gap-3.5">
              {#if ad.image_url}
                <img src={ad.image_url} alt={ad.title} class="h-11 w-11 shrink-0 rounded-xl border object-cover {theme === 'light' ? 'border-zinc-200' : 'border-white/15'}" />
              {:else if ad.icon_key !== 'none'}
                <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border sm:h-11 sm:w-11 {theme === 'light' ? 'border-zinc-200 bg-zinc-100 text-zinc-800' : 'border-white/12 bg-white/[0.06] text-zinc-100'}">
                  <SiteIcons name={ad.icon_key} cls="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                </span>
              {/if}
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  {#if ad.badge}
                    <span class="rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider {theme === 'light' ? 'border-zinc-300 bg-zinc-100 text-zinc-700' : 'border-white/15 bg-white/[0.07] text-zinc-300'}">
                      {ad.badge}
                    </span>
                  {/if}
                  <h3 class="text-sm font-bold tracking-tight sm:text-base">{ad.title}</h3>
                </div>
                {#if ad.subtitle}
                  <p class="mt-0.5 text-xs leading-relaxed {theme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}">{ad.subtitle}</p>
                {/if}
              </div>
            </div>
            <div class="flex shrink-0 items-center justify-end gap-2 sm:gap-2.5">
              {#if ad.cta_text && ad.cta_url}
                <a
                  href={safeHref(ad.cta_url)}
                  target={isExternalHref(ad.cta_url) ? '_blank' : undefined}
                  rel={isExternalHref(ad.cta_url) ? 'noopener noreferrer' : undefined}
                  onclick={(e) => navigateHref(ad.cta_url, e)}
                  class="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs font-bold transition-colors sm:flex-none {theme === 'light'
                    ? 'bg-zinc-900 text-white hover:bg-black'
                    : 'bg-white text-black hover:bg-zinc-200'}"
                >
                  {ad.cta_text} →
                </a>
              {/if}
              <button
                type="button"
                onclick={() => dismissAd(ad.id)}
                aria-label="Dismiss banner"
                class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border text-xs transition-colors sm:h-7 sm:w-7 {theme === 'light'
                  ? 'border-zinc-300 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
                  : 'border-white/15 text-zinc-400 hover:bg-white/10 hover:text-white'}"
              >✕</button>
            </div>
          </div>
        </div>
      {/each}
    </div>
  {/if}

  <!-- ══════════ SUPPORTED VOICES BY LANGUAGE (AUDIO PREVIEWS) ══════════ -->
  <VoiceShowcase
    {theme}
    selectedVoice={ttsInitialVoice?.id || 'en-us-f'}
    onUseVoice={(v) => {
      openTts('step-generate', { id: v.id, lang: v.lang, region: v.variety || '' })
    }}
    onClaimOffer={() => {
      if (currentUser) {
        appView = 'dashboard'
        pushPath('/dashboard', false)
      } else {
        openAuth('register')
      }
    }}
  />


  <!-- ══════════ DEDICATED API SECTION ══════════ -->
  <section id="api" class="relative z-10 mx-auto max-w-6xl px-4 py-12 sm:px-5 sm:py-14">
    <div class="mb-8 text-center">
      <p class="text-[11px] font-mono font-semibold uppercase tracking-[0.2em] text-rose-300/85">Developer API</p>
      <h2 class="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">Build with the Cheap Voices API</h2>
      <p class="mx-auto mt-2.5 max-w-xl text-sm text-zinc-400">
        Integrate free text-to-speech, real-time NDJSON streaming, and cloned voices into any app using <code class="font-mono text-rose-200">Cheap Voices</code>.
      </p>
    </div>

    <!-- Outer relative wrapper so organic root/branch tendrils extend OUTSIDE the card into the background -->
    <div class="relative">
      <!-- FULL-WIDTH REALISTIC LAVA / LIGHTNING CRACKS (feTurbulence + feDisplacementMap matching reference) -->
      <svg
        class="api-lava-veins pointer-events-none absolute left-1/2 -top-28 -bottom-[520px] z-0 hidden h-[calc(100%+640px)] w-screen -translate-x-1/2 sm:block"
        viewBox="0 0 1920 1120"
        preserveAspectRatio="none"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <!-- Realistic organic jagged crack displacement -->
          <filter id="lavaCrack" x="-15%" y="-15%" width="130%" height="130%">
            <feTurbulence type="fractalNoise" baseFrequency="0.022 0.038" numOctaves="4" seed="7" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="26" xChannelSelector="R" yChannelSelector="G" result="displaced" />
            <feGaussianBlur in="displaced" stdDeviation="4.5" result="glowWide" />
            <feGaussianBlur in="displaced" stdDeviation="1.4" result="glowTight" />
            <feMerge>
              <feMergeNode in="glowWide" />
              <feMergeNode in="glowTight" />
              <feMergeNode in="displaced" />
            </feMerge>
          </filter>
          <!-- Subtle ambient ember haze behind burst points -->
          <radialGradient id="emberLeft" cx="0.28" cy="0.42" r="0.34">
            <stop offset="0%" stop-color="#dc2626" stop-opacity="0.34" />
            <stop offset="55%" stop-color="#7f1d1d" stop-opacity="0.14" />
            <stop offset="100%" stop-color="#000000" stop-opacity="0" />
          </radialGradient>
          <radialGradient id="emberRight" cx="0.72" cy="0.42" r="0.34">
            <stop offset="0%" stop-color="#dc2626" stop-opacity="0.34" />
            <stop offset="55%" stop-color="#7f1d1d" stop-opacity="0.14" />
            <stop offset="100%" stop-color="#000000" stop-opacity="0" />
          </radialGradient>
          <linearGradient id="lavaGradLeft" x1="1" y1="0.5" x2="0" y2="0.3">
            <stop offset="0%" stop-color="#ef4444" stop-opacity="1" />
            <stop offset="32%" stop-color="#dc2626" stop-opacity="0.92" />
            <stop offset="72%" stop-color="#991b1b" stop-opacity="0.52" />
            <stop offset="100%" stop-color="#450a0a" stop-opacity="0" />
          </linearGradient>
          <linearGradient id="lavaGradRight" x1="0" y1="0.5" x2="1" y2="0.3">
            <stop offset="0%" stop-color="#ef4444" stop-opacity="1" />
            <stop offset="32%" stop-color="#dc2626" stop-opacity="0.92" />
            <stop offset="72%" stop-color="#991b1b" stop-opacity="0.52" />
            <stop offset="100%" stop-color="#450a0a" stop-opacity="0" />
          </linearGradient>
          <linearGradient id="lavaGradDown" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ef4444" stop-opacity="0.95" />
            <stop offset="48%" stop-color="#b91c1c" stop-opacity="0.68" />
            <stop offset="100%" stop-color="#450a0a" stop-opacity="0" />
          </linearGradient>
        </defs>

        <!-- Ambient crimson ember clouds flanking card -->
        <rect x="0" y="0" width="960" height="1120" fill="url(#emberLeft)" />
        <rect x="960" y="0" width="960" height="1120" fill="url(#emberRight)" />

        <!-- ALL LAVA / LIGHTNING CRACKS WITH REAL FRACTAL DISPLACEMENT -->
        <g filter="url(#lavaCrack)" stroke-linecap="round" stroke-linejoin="round">
          <!-- ── LEFT TOP BURST (bursting up-left from top-left edge of card) ── -->
          <path d="M515 290 L445 215 L360 175 L255 110 L170 40 L95 -10" stroke="url(#lavaGradLeft)" stroke-width="4.2" />
          <path d="M515 290 L445 215 L360 175 L255 110 L170 40 L95 -10" stroke="#090204" stroke-width="1.8" stroke-dasharray="14 26" class="api-lava-flow" opacity="0.72" />
          <!-- Forked hairline veins -->
          <path d="M445 215 L390 120 L315 55 L260 5" stroke="url(#lavaGradLeft)" stroke-width="1.9" opacity="0.88" />
          <path d="M360 175 L290 210 L215 225 L140 205" stroke="url(#lavaGradLeft)" stroke-width="1.7" opacity="0.78" />
          <path d="M255 110 L175 135 L95 120 L25 90" stroke="url(#lavaGradLeft)" stroke-width="1.4" opacity="0.7" />
          <path d="M495 365 L405 338 L315 352 L225 322" stroke="url(#lavaGradLeft)" stroke-width="2.1" opacity="0.8" />
          <path d="M555 242 L512 162 L448 102 L410 42" stroke="url(#lavaGradLeft)" stroke-width="1.6" opacity="0.74" />

          <!-- ── LEFT LOWER BURST (bursting down-left & running past Pricing cards) ── -->
          <path d="M505 510 L425 568 L342 645 L242 745 L145 835 L40 935" stroke="url(#lavaGradLeft)" stroke-width="4.2" />
          <path d="M505 510 L425 568 L342 645 L242 745 L145 835 L40 935" stroke="#090204" stroke-width="1.8" stroke-dasharray="14 26" class="api-lava-flow-slow" opacity="0.72" />
          <!-- Forked lower veins -->
          <path d="M425 568 L330 562 L225 588 L110 572 L20 605" stroke="url(#lavaGradLeft)" stroke-width="1.8" opacity="0.76" />
          <path d="M342 645 L395 740 L372 845 L402 955 L348 1065" stroke="url(#lavaGradDown)" stroke-width="2.6" />
          <path d="M342 645 L395 740 L372 845 L402 955 L348 1065" stroke="#dc2626" stroke-width="1.5" stroke-dasharray="12 28" class="api-lava-flow" opacity="0.9" />
          <path d="M242 745 L155 772 L75 760 L15 805" stroke="url(#lavaGradLeft)" stroke-width="1.35" opacity="0.62" />

          <!-- ── RIGHT TOP BURST (bursting up-right from top-right edge of card) ── -->
          <path d="M1405 290 L1475 215 L1560 175 L1665 110 L1750 40 L1825 -10" stroke="url(#lavaGradRight)" stroke-width="4.2" />
          <path d="M1405 290 L1475 215 L1560 175 L1665 110 L1750 40 L1825 -10" stroke="#090204" stroke-width="1.8" stroke-dasharray="14 26" class="api-lava-flow-rev" opacity="0.72" />
          <!-- Forked hairline veins -->
          <path d="M1475 215 L1530 120 L1605 55 L1660 5" stroke="url(#lavaGradRight)" stroke-width="1.9" opacity="0.88" />
          <path d="M1560 175 L1630 210 L1705 225 L1780 205" stroke="url(#lavaGradRight)" stroke-width="1.7" opacity="0.78" />
          <path d="M1665 110 L1745 135 L1825 120 L1895 90" stroke="url(#lavaGradRight)" stroke-width="1.4" opacity="0.7" />
          <path d="M1425 365 L1515 338 L1605 352 L1695 322" stroke="url(#lavaGradRight)" stroke-width="2.1" opacity="0.8" />
          <path d="M1365 242 L1408 162 L1472 102 L1510 42" stroke="url(#lavaGradRight)" stroke-width="1.6" opacity="0.74" />

          <!-- ── RIGHT LOWER BURST (bursting down-right & running past Pricing cards) ── -->
          <path d="M1415 510 L1495 568 L1578 645 L1678 745 L1775 835 L1880 935" stroke="url(#lavaGradRight)" stroke-width="4.2" />
          <path d="M1415 510 L1495 568 L1578 645 L1678 745 L1775 835 L1880 935" stroke="#090204" stroke-width="1.8" stroke-dasharray="14 26" class="api-lava-flow-slow-rev" opacity="0.72" />
          <!-- Forked lower veins -->
          <path d="M1495 568 L1590 562 L1695 588 L1810 572 L1900 605" stroke="url(#lavaGradRight)" stroke-width="1.8" opacity="0.76" />
          <path d="M1578 645 L1525 740 L1548 845 L1518 955 L1572 1065" stroke="url(#lavaGradDown)" stroke-width="2.6" />
          <path d="M1578 645 L1525 740 L1548 845 L1518 955 L1572 1065" stroke="#dc2626" stroke-width="1.5" stroke-dasharray="12 28" class="api-lava-flow-rev" opacity="0.9" />
          <path d="M1678 745 L1765 772 L1845 760 L1905 805" stroke="url(#lavaGradRight)" stroke-width="1.35" opacity="0.62" />

          <!-- ── CENTER DOWNWARD FISSURE flowing behind Pro Pricing card ── -->
          <path d="M960 620 L942 708 L982 798 L948 898 L978 998 L954 1095" stroke="url(#lavaGradDown)" stroke-width="3" opacity="0.82" />
          <path d="M960 620 L942 708 L982 798 L948 898 L978 998 L954 1095" stroke="#090204" stroke-width="1.6" stroke-dasharray="14 26" class="api-lava-flow" opacity="0.78" />
          <path d="M948 898 L815 925 L678 892 L542 938 L402 955" stroke="url(#lavaGradDown)" stroke-width="1.6" opacity="0.56" />
          <path d="M948 898 L1085 925 L1222 892 L1358 938 L1518 955" stroke="url(#lavaGradDown)" stroke-width="1.6" opacity="0.56" />
        </g>
      </svg>

    <div class="generated-voices-card api-showcase-card relative z-10 overflow-hidden rounded-3xl">
      <!-- Full edge-to-edge felt texture & ambient radial glow -->
      <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
      <div class="gv-card-glow pointer-events-none absolute inset-0" aria-hidden="true"></div>
      <div class="api-ambient-grid pointer-events-none absolute inset-0" aria-hidden="true"></div>

      <!-- Inner content (padding inside, while blur/fade/SVG layers span FULL card edge-to-edge) -->
      <div class="relative z-10 px-4 pt-5 pb-60 sm:px-8 sm:pt-8 sm:pb-60">
        <!-- Header Bar: Model pill + Auth pill + Copy AI Prompt -->
        <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            <span class="api-meta-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1">
              <span class="h-1.5 w-1.5 rounded-full bg-rose-400"></span>
              Model: Cheap Voices
            </span>
            <span class="api-meta-pill-muted inline-flex items-center gap-1.5 rounded-full px-3 py-1">
              <svg class="h-3 w-3 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="7.5" cy="15.5" r="5.5"></circle>
                <path d="m21 2-9.6 9.6"></path>
                <path d="m15.5 7.5 3 3L22 7l-3-3"></path>
              </svg>
              Bearer API Key
            </span>
          </div>

          <button
            type="button"
            onclick={copyFullAiPrompt}
            class="api-prompt-btn inline-flex cursor-pointer items-center gap-2 rounded-full px-4 py-1.5 font-mono text-[11px] font-semibold transition-all hover:-translate-y-0.5"
          >
            <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
            <span>{aiPromptCopied ? 'AI Prompt Copied!' : 'Copy AI Prompt'}</span>
          </button>
        </div>

        <!-- 2-Column Endpoints (each with its own unique SVG flow icon) & Syntax-Highlighted Payload -->
        <div class="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
          <!-- Left: 3 distinct flow cards -->
          <div class="min-w-0 space-y-3">
            {#each apiEndpoints as ep (ep.id)}
              <button
                type="button"
                onclick={() => (activeApiEndpoint = ep.id)}
                class="api-endpoint-card group flex w-full cursor-pointer items-start gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all sm:gap-3.5 sm:px-4 sm:py-3.5 {activeApiEndpoint === ep.id ? 'api-endpoint-active' : 'border-white/[0.09] bg-black/30 hover:border-rose-300/30 hover:bg-black/40'}"
              >
                <!-- Unique animated SVG icon per API flow -->
                <span class="api-flow-icon mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl {activeApiEndpoint === ep.id ? 'api-flow-icon-active' : ''}">
                  {#if ep.id === 'speech'}
                    <!-- Speech WAV Flow SVG -->
                    <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true">
                      <line class="api-mini-wave" x1="4" y1="10" x2="4" y2="14" style="animation-delay:0s" />
                      <line class="api-mini-wave" x1="8" y1="6" x2="8" y2="18" style="animation-delay:0.15s" />
                      <line class="api-mini-wave" x1="12" y1="3" x2="12" y2="21" style="animation-delay:0.3s" />
                      <line class="api-mini-wave" x1="16" y1="7" x2="16" y2="17" style="animation-delay:0.45s" />
                      <line class="api-mini-wave" x1="20" y1="10" x2="20" y2="14" style="animation-delay:0.6s" />
                    </svg>
                  {:else if ep.id === 'stream'}
                    <!-- Live NDJSON Stream Flow SVG -->
                    <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="2.2" fill="currentColor"></circle>
                      <path class="api-ring-pulse" d="M16.2 7.8a6 6 0 0 1 0 8.4"></path>
                      <path class="api-ring-pulse" d="M7.8 16.2a6 6 0 0 1 0-8.4"></path>
                      <path class="api-ring-pulse-delay" d="M19.1 4.9a10 10 0 0 1 0 14.2"></path>
                      <path class="api-ring-pulse-delay" d="M4.9 19.1a10 10 0 0 1 0-14.2"></path>
                    </svg>
                  {:else}
                    <!-- Voice Clone Profile Flow SVG -->
                    <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"></path>
                      <path d="M19 10v1a7 7 0 0 1-14 0v-1"></path>
                      <path class="api-ring-pulse" d="M8 21h8"></path>
                      <line x1="12" y1="18" x2="12" y2="21"></line>
                    </svg>
                  {/if}
                </span>

                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                      <span class="rounded-md bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-rose-300">{ep.method}</span>
                      <span class="font-mono text-xs font-semibold break-all text-white/95 sm:break-normal">{ep.path}</span>
                    </div>
                    <span class="font-mono text-[10px] text-rose-200/75">{ep.title}</span>
                  </div>
                  <p class="mt-1 text-xs leading-relaxed text-zinc-400">{ep.desc}</p>
                </div>
              </button>
            {/each}
          </div>

          <!-- Right: Syntax-highlighted cURL / Payload terminal card -->
          <div class="api-code-card flex min-w-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0d0508]/85 shadow-[0_18px_40px_-20px_rgba(0,0,0,0.8)]">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.025] px-3 py-2 sm:px-4 sm:py-2.5">
              <div class="flex min-w-0 items-center gap-2 sm:gap-2.5">
                <span class="flex shrink-0 items-center gap-1.5" aria-hidden="true">
                  <span class="h-2.5 w-2.5 rounded-full bg-rose-500/75"></span>
                  <span class="h-2.5 w-2.5 rounded-full bg-amber-400/55"></span>
                  <span class="h-2.5 w-2.5 rounded-full bg-zinc-500/55"></span>
                </span>
                <span class="shrink-0 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">cURL</span>
                <span class="truncate rounded bg-rose-500/12 px-1.5 py-0.5 font-mono text-[10px] text-rose-200/90">{selectedApiEndpoint.path}</span>
              </div>
              <button
                type="button"
                onclick={copyApiSnippet}
                class="cursor-pointer rounded-full border border-rose-300/25 bg-rose-500/15 px-3 py-1 font-mono text-[10px] font-semibold text-rose-100 hover:bg-rose-500/25 transition-colors"
              >
                {apiCopied ? 'Copied!' : 'Copy'}
              </button>
            </div>
            <pre class="api-code-scroll overflow-x-auto p-4 font-mono text-[11.5px] leading-[1.7] text-zinc-200"><code>{#if activeApiEndpoint === 'speech'}<span class="api-tok-cmd">curl</span> -X POST <span class="api-tok-url">https://api.cheapvoices.com/v1/audio/speech</span> \
  -H <span class="api-tok-str">"Authorization: Bearer YOUR_API_KEY"</span> \
  -H <span class="api-tok-str">"Content-Type: application/json"</span> \
  -d <span class="api-tok-str">'&#123;"model":"cheap-voices-v1","voice":"en-us-f","input":"Hello!"&#125;'</span> \
  --output <span class="api-tok-flag">speech.wav</span>{:else if activeApiEndpoint === 'stream'}<span class="api-tok-cmd">curl</span> -N -X POST <span class="api-tok-url">https://api.cheapvoices.com/v1/audio/stream</span> \
  -H <span class="api-tok-str">"Authorization: Bearer YOUR_API_KEY"</span> \
  -H <span class="api-tok-str">"Content-Type: application/json"</span> \
  -d <span class="api-tok-str">'&#123;"model":"cheap-voices-v1","voice":"en-us-m","chunk_size":"auto"&#125;'</span>{:else}<span class="api-tok-cmd">curl</span> -X POST <span class="api-tok-url">https://api.cheapvoices.com/v1/voices/clone</span> \
  -H <span class="api-tok-str">"Authorization: Bearer YOUR_API_KEY"</span> \
  -F <span class="api-tok-str">"name=My Custom Voice"</span> \
  -F <span class="api-tok-str">"language=en"</span> \
  -F <span class="api-tok-flag">"sample=@reference.wav"</span>{/if}</code></pre>
          </div>
        </div>
      </div>

      <!-- FULL EDGE-TO-EDGE GRADIENT BLUR & FADE (ZERO SEAM) -->
      <div class="api-edge-blur pointer-events-none absolute inset-x-0 bottom-0 top-[28%] z-20" aria-hidden="true"></div>
      <div class="api-edge-fade pointer-events-none absolute inset-x-0 bottom-0 top-[18%] z-20" aria-hidden="true"></div>

      <!-- LARGE BACKGROUND VECTOR SCENE: Devices (Mobile + Laptop Left) + AI (Right) + Lava Connections -->
      <svg class="api-vault-bg pointer-events-none absolute inset-x-0 bottom-0 z-30 h-[285px] w-full" viewBox="0 0 1120 285" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
        <!-- ── LEFT GROUP: LAPTOP + MOBILE PHONE VECTORS ("Use in devices") ── -->
        <g class="api-bg-device" stroke="currentColor">
          <!-- Laptop wireframe (back-left) -->
          <g transform="translate(52 72) rotate(-3 95 62)">
            <rect x="14" y="0" width="162" height="104" rx="11" stroke-width="1.8" opacity="0.5" fill="currentColor" fill-opacity="0.04" />
            <rect x="22" y="10" width="146" height="84" rx="6" stroke-width="1.1" opacity="0.34" fill="currentColor" fill-opacity="0.03" />
            <circle cx="95" cy="5.5" r="1.8" fill="currentColor" opacity="0.48" />
            <path d="M0 109 L190 109 L177 123 L13 123 Z" stroke-width="1.8" stroke-linejoin="round" opacity="0.5" fill="currentColor" fill-opacity="0.05" />
            <line x1="76" y1="115" x2="114" y2="115" stroke-width="1.8" stroke-linecap="round" opacity="0.45" />
            <!-- Voice waveform inside laptop screen -->
            <g stroke-width="2.8" stroke-linecap="round" opacity="0.72">
              <line class="api-mini-wave" x1="48" y1="42" x2="48" y2="62" style="animation-delay:0.1s" />
              <line class="api-mini-wave" x1="62" y1="30" x2="62" y2="74" style="animation-delay:0.32s" />
              <line class="api-mini-wave" x1="76" y1="38" x2="76" y2="66" style="animation-delay:0s" />
              <line class="api-mini-wave" x1="90" y1="24" x2="90" y2="80" style="animation-delay:0.45s" />
              <line class="api-mini-wave" x1="104" y1="36" x2="104" y2="68" style="animation-delay:0.2s" />
              <line class="api-mini-wave" x1="118" y1="28" x2="118" y2="76" style="animation-delay:0.55s" />
              <line class="api-mini-wave" x1="132" y1="40" x2="132" y2="64" style="animation-delay:0.15s" />
              <line class="api-mini-wave" x1="146" y1="45" x2="146" y2="59" style="animation-delay:0.38s" />
            </g>
          </g>

          <!-- Smartphone wireframe (front-right of laptop) -->
          <g transform="translate(208 104) rotate(5 42 70)">
            <rect x="0" y="0" width="84" height="140" rx="16" stroke-width="1.9" opacity="0.62" fill="#18050b" fill-opacity="0.78" />
            <rect x="7" y="14" width="70" height="110" rx="9" stroke-width="1.1" opacity="0.38" fill="currentColor" fill-opacity="0.04" />
            <line x1="30" y1="7.5" x2="54" y2="7.5" stroke-width="2" stroke-linecap="round" opacity="0.48" />
            <line x1="28" y1="131" x2="56" y2="131" stroke-width="1.8" stroke-linecap="round" opacity="0.42" />
            <!-- Voice waveform inside phone screen -->
            <g stroke-width="2.6" stroke-linecap="round" opacity="0.82">
              <line class="api-mini-wave" x1="20" y1="60" x2="20" y2="78" style="animation-delay:0s" />
              <line class="api-mini-wave" x1="31" y1="46" x2="31" y2="92" style="animation-delay:0.2s" />
              <line class="api-mini-wave" x1="42" y1="38" x2="42" y2="100" style="animation-delay:0.36s" />
              <line class="api-mini-wave" x1="53" y1="50" x2="53" y2="88" style="animation-delay:0.14s" />
              <line class="api-mini-wave" x1="64" y1="62" x2="64" y2="76" style="animation-delay:0.44s" />
            </g>
          </g>

          <!-- Subtle label below left device pair -->
          <text x="172" y="264" text-anchor="middle" fill="currentColor" stroke="none" font-family="ui-monospace, SFMono-Regular, monospace" font-size="11.5" font-weight="600" letter-spacing="1.8" opacity="0.72">USE IN DEVICES</text>
        </g>

        <!-- ── RIGHT GROUP: AI ROBOT WITH RADIATING NODES ("Use in AI") ── -->
        <g class="api-bg-device" transform="translate(815 44)" stroke="currentColor">
          <!-- Neural node spokes radiating directly from the AI robot (no hexagon) -->
          <g stroke-width="1.45" stroke-linecap="round" opacity="0.48">
            <!-- Cardinal nodes -->
            <line x1="115" y1="54" x2="115" y2="28" />
            <line x1="115" y1="158" x2="115" y2="180" />
            <line x1="72" y1="108" x2="25" y2="108" />
            <line x1="158" y1="108" x2="192" y2="108" />
            <!-- Diagonal circuit-style neural branches -->
            <polyline points="82,78 66,62 52,62" fill="none" />
            <polyline points="148,78 164,62 178,62" fill="none" />
            <polyline points="82,138 66,154 52,154" fill="none" />
            <polyline points="148,138 164,154 178,154" fill="none" />
            <!-- Secondary fine side branches -->
            <polyline points="74,94 56,84 44,84" fill="none" opacity="0.7" />
            <polyline points="156,94 174,84 186,84" fill="none" opacity="0.7" />
            <polyline points="74,124 56,134 44,134" fill="none" opacity="0.7" />
            <polyline points="156,124 174,134 186,134" fill="none" opacity="0.7" />
          </g>

          <!-- Outer glowing satellite AI nodes -->
          <circle cx="115" cy="28" r="4.6" fill="currentColor" stroke="none" class="api-node-pulse" />
          <circle cx="192" cy="108" r="4.6" fill="currentColor" stroke="none" class="api-node-pulse-delay" />
          <circle cx="115" cy="180" r="4.6" fill="currentColor" stroke="none" class="api-node-pulse" />
          <circle cx="52" cy="62" r="3.6" fill="currentColor" stroke="none" class="api-node-pulse-delay" />
          <circle cx="178" cy="62" r="3.6" fill="currentColor" stroke="none" class="api-node-pulse" />
          <circle cx="52" cy="154" r="3.6" fill="currentColor" stroke="none" class="api-node-pulse" />
          <circle cx="178" cy="154" r="3.6" fill="currentColor" stroke="none" class="api-node-pulse-delay" />
          <circle cx="44" cy="84" r="2.6" fill="currentColor" stroke="none" class="api-node-pulse" />
          <circle cx="186" cy="84" r="2.6" fill="currentColor" stroke="none" class="api-node-pulse-delay" />
          <circle cx="44" cy="134" r="2.6" fill="currentColor" stroke="none" class="api-node-pulse-delay" />
          <circle cx="186" cy="134" r="2.6" fill="currentColor" stroke="none" class="api-node-pulse" />

          <!-- Proper AI Robot Figure -->
          <g class="api-aura-breathe">
            <!-- Top Antenna & Beacon -->
            <line x1="115" y1="73" x2="115" y2="59" stroke-width="2.4" stroke-linecap="round" />
            <circle cx="115" cy="56" r="4.2" fill="currentColor" fill-opacity="0.9" stroke-width="1.2" class="api-node-pulse" />

            <!-- Side Ear / Audio Sensor Pods -->
            <rect x="74" y="92" width="8" height="22" rx="4" fill="currentColor" fill-opacity="0.22" stroke-width="1.8" />
            <line x1="78" y1="98" x2="78" y2="108" stroke-width="1.4" stroke-linecap="round" opacity="0.85" />
            <rect x="148" y="92" width="8" height="22" rx="4" fill="currentColor" fill-opacity="0.22" stroke-width="1.8" />
            <line x1="152" y1="98" x2="152" y2="108" stroke-width="1.4" stroke-linecap="round" opacity="0.85" />

            <!-- Sculpted Robot Head -->
            <rect x="82" y="73" width="66" height="52" rx="18" fill="currentColor" fill-opacity="0.14" stroke-width="2.2" />
            <!-- Forehead seam / highlight -->
            <path d="M98 78 Q115 74 132 78" fill="none" stroke-width="1.4" stroke-linecap="round" opacity="0.55" />

            <!-- Dark Glass Visor Screen -->
            <rect x="90" y="83" width="50" height="26" rx="10" fill="#0d0306" fill-opacity="0.78" stroke-width="1.5" opacity="0.95" />

            <!-- Expressive Glowing Robot Eyes -->
            <rect x="100" y="91" width="10" height="10" rx="5" fill="currentColor" stroke="none" class="api-node-pulse" />
            <circle cx="103.5" cy="94.5" r="1.8" fill="#ffffff" stroke="none" opacity="0.9" />
            <rect x="120" y="91" width="10" height="10" rx="5" fill="currentColor" stroke="none" class="api-node-pulse" />
            <circle cx="123.5" cy="94.5" r="1.8" fill="#ffffff" stroke="none" opacity="0.9" />

            <!-- Friendly Speaking Smile / Audio Waveform Mouth -->
            <path d="M104 115.5 Q115 121 126 115.5" fill="none" stroke-width="2.2" stroke-linecap="round" opacity="0.9" />

            <!-- Robot Neck -->
            <rect x="106" y="125" width="18" height="7" rx="2.5" fill="currentColor" fill-opacity="0.24" stroke-width="1.6" />

            <!-- Robot Shoulders / Torso Collar -->
            <path d="M84 152 C84 137 94 132 115 132 C136 132 146 137 146 152 L146 156 C146 158.5 144 160 141.5 160 L88.5 160 C86 160 84 158.5 84 156 Z" fill="currentColor" fill-opacity="0.14" stroke-width="2.1" stroke-linejoin="round" />
            <!-- Chest AI Core Emblem -->
            <rect x="103" y="140" width="24" height="14" rx="5" fill="#0d0306" fill-opacity="0.65" stroke-width="1.3" opacity="0.9" />
            <text x="115" y="150.5" text-anchor="middle" fill="currentColor" stroke="none" font-family="ui-monospace, SFMono-Regular, monospace" font-size="9" font-weight="800" letter-spacing="0.8">AI</text>
          </g>
          <text x="115" y="220" text-anchor="middle" fill="currentColor" stroke="none" font-family="ui-monospace, SFMono-Regular, monospace" font-size="11.5" font-weight="600" letter-spacing="1.8" opacity="0.72">USE IN AI</text>
        </g>

        <!-- ── CLEAN SINGLE CONNECTIONS: Globe -> Devices (Left) & Globe -> AI (Right) ── -->
        <g stroke="currentColor" stroke-linecap="round">
          <!-- Single clean glowing line: Globe -> Devices (Phone & Laptop) -->
          <path d="M522 104 C432 110, 368 148, 294 152" stroke-width="2" opacity="0.4" />
          <path d="M522 104 C432 110, 368 148, 294 152" stroke-width="2.2" stroke-dasharray="8 8" class="api-root-flow" />
          <circle cx="294" cy="152" r="4.2" fill="currentColor" class="api-node-pulse" />

          <!-- Single clean glowing line: Globe -> AI Core -->
          <path d="M598 104 C692 110, 762 148, 840 152" stroke-width="2" opacity="0.4" />
          <path d="M598 104 C692 110, 762 148, 840 152" stroke-width="2.2" stroke-dasharray="8 8" class="api-root-flow-rev" />
          <circle cx="840" cy="152" r="4.2" fill="currentColor" class="api-node-pulse-delay" />
        </g>

        <!-- Clean lava-crack lead-outs exiting past left & right card borders -->
        <g stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" opacity="0.72">
          <path d="M52 152 L28 144 L12 164 L0 158" stroke-width="1.8" stroke-dasharray="10 10" class="api-root-flow" />
          <path d="M1018 152 L1058 144 L1092 164 L1120 158" stroke-width="1.8" stroke-dasharray="10 10" class="api-root-flow-rev" />
        </g>
      </svg>

      <!-- CENTERED HUB FLOATING OVER THE BACKGROUND VECTOR SCENE (NO SIDE BOXES!) -->
      <div class="absolute inset-x-0 bottom-0 z-40 flex flex-col items-center justify-end px-6 pb-8 text-center sm:pb-10">
        <div class="relative flex items-center justify-center">
          <!-- Static Globe Sphere -->
          <div class="api-globe-hub relative z-10 flex h-16 w-16 items-center justify-center rounded-full">
            <svg class="api-globe-svg h-11 w-11" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
              <circle cx="24" cy="24" r="19" opacity="0.92" />
              <ellipse cx="24" cy="24" rx="8.5" ry="19" opacity="0.72" />
              <line x1="5" y1="24" x2="43" y2="24" opacity="0.72" />
              <path d="M8 14.5 C15 17.5, 33 17.5, 40 14.5" opacity="0.6" />
              <path d="M8 33.5 C15 30.5, 33 30.5, 40 33.5" opacity="0.6" />
            </svg>
          </div>
        </div>

        <h3 class="mt-4 text-xl font-bold tracking-tight text-white sm:text-2xl">Ready to Use in Your Projects</h3>
        <span class="api-paid-pill mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-medium">
          <span class="h-1.5 w-1.5 rounded-full bg-rose-400 animate-pulse"></span>
          Required paid plans
        </span>

        <button
          type="button"
          onclick={() => document.getElementById('pricing')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          class="api-unlock-btn mt-4 inline-flex cursor-pointer items-center gap-2 rounded-full px-8 py-2.5 text-sm font-semibold transition-all hover:-translate-y-0.5"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
            <path d="M7 11V7a5 5 0 0 1 9.9-1"></path>
          </svg>
          <span>Unlock</span>
        </button>
      </div>
    </div>
    </div>
  </section>

  <!-- ══════════ PRICING SECTION (3 PLANS) ══════════ -->
  <section id="pricing" class="relative z-10 mx-auto max-w-6xl px-4 py-12 sm:px-5 sm:py-14">
    <div class="mb-10 text-center">
      <p class="text-[11px] font-mono font-semibold uppercase tracking-[0.2em] text-rose-300/85">Pricing</p>
      <h2 class="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">Simple, Transparent Pricing</h2>
      <p class="mx-auto mt-2.5 max-w-xl text-sm text-zinc-400">
        Start free with <code class="font-mono text-rose-200">Cheap Voices</code> and scale seamlessly as your audio workflow grows.
      </p>
    </div>

    <div class="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 md:items-stretch">
      {#each pricingPlans as plan (plan.name)}
        <div
          class="pricing-card relative flex flex-col overflow-hidden rounded-3xl p-6 sm:p-7 md:last:col-span-2 lg:last:col-span-1 {plan.featured ? 'pricing-card-featured' : ''}"
        >
          {#if plan.featured}
            <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
            <div class="gv-card-glow pointer-events-none absolute inset-0" aria-hidden="true"></div>
          {/if}

          <div class="relative z-10 flex h-full flex-col">
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-lg font-bold tracking-tight text-white">{plan.name}</h3>
              {#if plan.badge}
                <span class="rounded-full border border-rose-300/35 bg-rose-500/20 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-rose-100">
                  {plan.badge}
                </span>
              {/if}
            </div>

            <p class="mt-1.5 text-xs text-zinc-400">{plan.tagline}</p>

            <div class="mt-6 flex items-baseline gap-1">
              <span class="text-4xl font-extrabold tracking-tight text-white">{plan.price}</span>
              <span class="text-sm font-medium text-zinc-400">{plan.period}</span>
            </div>

            <ul class="mt-6 flex-1 space-y-3 text-sm text-zinc-300">
              {#each plan.features as feat (feat)}
                <li class="flex items-start gap-2.5">
                  <svg class="mt-0.5 h-4 w-4 shrink-0 text-rose-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="20 6 9 17 4 12"></polyline>
                  </svg>
                  <span class="leading-snug">{feat}</span>
                </li>
              {/each}
            </ul>

            <button
              type="button"
              onclick={() => {
                if (plan.name === 'Enterprise') {
                  supportOpen = true
                } else {
                  document.getElementById('api')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }
              }}
              class="pricing-cta mt-7 w-full cursor-pointer rounded-full px-5 py-3 text-sm font-semibold transition-all {plan.featured ? 'pricing-cta-featured' : 'pricing-cta-default'}"
            >
              {plan.cta}
            </button>
          </div>
        </div>
      {/each}
    </div>
  </section>

  <!-- ══════════ WHAT YOU CAN DO SHOWCASE (WITH ANIMATED VECTORS) ══════════ -->
  <section id="what-you-can-do" class="relative z-10 mx-auto max-w-6xl px-4 pt-10 pb-8 sm:px-5">
    <div class="mb-8 text-center">
      <p class="text-[11px] font-mono font-semibold uppercase tracking-[0.22em] text-rose-200">What You Can Do</p>
      <h2 class="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">Create, Clone &amp; Stream Without Limits</h2>
    </div>
    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <!-- 01 -->
      <div class="side-glass-card group relative overflow-hidden flex flex-col justify-between gap-5 rounded-3xl p-6 transition-all duration-200 hover:-translate-y-1 hover:border-rose-400/35">
        <svg class="gen-bg-vector -right-4 -bottom-4 h-24 w-24" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
          <circle class="vec-aura-pulse" cx="50" cy="50" r="34" />
          <circle class="vec-aura-pulse-delay" cx="50" cy="50" r="20" />
        </svg>
        <div class="relative z-10 flex items-center justify-between">
          <span class="social-icon-box h-11 w-11 text-rose-200">
            <svg class="relative z-10 h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path>
              <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
              <line x1="12" y1="19" x2="12" y2="23"></line>
            </svg>
          </span>
          <span class="font-mono text-[11px] font-semibold text-zinc-500">01</span>
        </div>
        <div class="relative z-10 space-y-1.5">
          <h3 class="text-sm font-semibold text-white">Clone Iconic Voices</h3>
          <p class="text-xs leading-relaxed text-zinc-400">Clone voices like <strong class="font-semibold text-zinc-200">Obama, Elon Musk</strong> &amp; custom creators in seconds.</p>
        </div>
      </div>

      <!-- 02 -->
      <div class="side-glass-card group relative overflow-hidden flex flex-col justify-between gap-5 rounded-3xl p-6 transition-all duration-200 hover:-translate-y-1 hover:border-rose-400/35">
        <svg class="gen-bg-vector -right-3 -bottom-3 h-24 w-24" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
          <circle class="vec-radar-pulse" cx="50" cy="54" r="24" />
          <path d="M50 22v40m-14-14 14 14 14-14" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <div class="relative z-10 flex items-center justify-between">
          <span class="social-icon-box h-11 w-11 text-rose-200">
            <svg class="relative z-10 h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
              <polyline points="7 10 12 15 17 10"></polyline>
              <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
          </span>
          <span class="font-mono text-[11px] font-semibold text-zinc-500">02</span>
        </div>
        <div class="relative z-10 space-y-1.5">
          <h3 class="text-sm font-semibold text-white">Download WAV Free</h3>
          <p class="text-xs leading-relaxed text-zinc-400"><strong class="font-semibold text-zinc-200">Download WAV</strong> audio directly with zero cost and full quality.</p>
        </div>
      </div>

      <!-- 03 -->
      <div class="side-glass-card group relative overflow-hidden flex flex-col justify-between gap-5 rounded-3xl p-6 transition-all duration-200 hover:-translate-y-1 hover:border-rose-400/35">
        <svg class="gen-bg-vector -right-4 -bottom-4 h-24 w-24" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">
          <g class="vec-globe-spin">
            <circle cx="50" cy="50" r="36" />
            <ellipse cx="50" cy="50" rx="16" ry="36" />
            <line x1="14" y1="50" x2="86" y2="50" />
          </g>
        </svg>
        <div class="relative z-10 flex items-center justify-between">
          <span class="social-icon-box h-11 w-11 text-rose-200">
            <svg class="relative z-10 h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="4" y1="21" x2="4" y2="14"></line>
              <line x1="4" y1="10" x2="4" y2="3"></line>
              <line x1="12" y1="21" x2="12" y2="12"></line>
              <line x1="12" y1="8" x2="12" y2="3"></line>
              <line x1="20" y1="21" x2="20" y2="16"></line>
              <line x1="20" y1="12" x2="20" y2="3"></line>
            </svg>
          </span>
          <span class="font-mono text-[11px] font-semibold text-zinc-500">03</span>
        </div>
        <div class="relative z-10 space-y-1.5">
          <h3 class="text-sm font-semibold text-white">Voice &amp; Pacing Control</h3>
          <p class="text-xs leading-relaxed text-zinc-400"><strong class="font-semibold text-zinc-200">Choose voice path,</strong> language, region, speed &amp; pauses.</p>
        </div>
      </div>

      <!-- 04 -->
      <div class="side-glass-card group relative overflow-hidden flex flex-col justify-between gap-5 rounded-3xl p-6 transition-all duration-200 hover:-translate-y-1 hover:border-rose-400/35">
        <svg class="gen-bg-vector right-2 bottom-2 h-14 w-28" viewBox="0 0 112 56" fill="currentColor" aria-hidden="true">
          <rect class="vec-eq-bar" x="8" y="20" width="5" height="30" rx="2.5" style="animation-delay:0s;" />
          <rect class="vec-eq-bar" x="22" y="10" width="5" height="40" rx="2.5" style="animation-delay:0.25s;" />
          <rect class="vec-eq-bar" x="36" y="18" width="5" height="32" rx="2.5" style="animation-delay:0.5s;" />
          <rect class="vec-eq-bar" x="50" y="6" width="5" height="44" rx="2.5" style="animation-delay:0.15s;" />
          <rect class="vec-eq-bar" x="64" y="16" width="5" height="34" rx="2.5" style="animation-delay:0.65s;" />
          <rect class="vec-eq-bar" x="78" y="12" width="5" height="38" rx="2.5" style="animation-delay:0.35s;" />
          <rect class="vec-eq-bar" x="92" y="22" width="5" height="28" rx="2.5" style="animation-delay:0.8s;" />
        </svg>
        <div class="relative z-10 flex items-center justify-between">
          <span class="social-icon-box h-11 w-11 text-rose-200">
            <svg class="relative z-10 h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M2 12h3l2-6 4 12 3-9 2 3h6"></path>
            </svg>
          </span>
          <span class="font-mono text-[11px] font-semibold text-zinc-500">04</span>
        </div>
        <div class="relative z-10 space-y-1.5">
          <h3 class="text-sm font-semibold text-white">Real-Time Live Stream</h3>
          <p class="text-xs leading-relaxed text-zinc-400">Stream live audio chunks with ultra-low latency straight to your browser.</p>
        </div>
      </div>
    </div>
  </section>

  <!-- ══════════ FEATURES & CREATORS (OBS -> BLACK) ══════════ -->
  <section id="features" class="mx-auto max-w-6xl px-4 py-12 sm:px-5 sm:py-16">
    <div class="mb-10 text-center">
      <p class="text-[11px] font-semibold uppercase tracking-[0.2em] text-zinc-400">Capabilities</p>
      <h2 class="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">Everything You Need for Voice AI</h2>
    </div>
    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {#each features as f (f.title)}
        <div class="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-6 space-y-2.5 hover:border-white/15 hover:bg-white/[0.04] transition-colors">
          <div class="h-1.5 w-6 rounded-full bg-gradient-to-r from-zinc-300 to-zinc-600"></div>
          <h3 class="text-base font-semibold text-white">{f.title}</h3>
          <p class="text-sm text-zinc-400 leading-relaxed">{f.desc}</p>
        </div>
      {/each}
    </div>
  </section>

  <section id="creators" class="mx-auto max-w-5xl px-4 pb-16 pt-6 text-center sm:px-5 sm:pb-24">
    <p class="text-[11px] font-semibold uppercase tracking-[0.2em] text-zinc-500">Built for Every Platform</p>
    <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
      {#each ['YouTube', 'Facebook', 'TikTok', 'Threads', 'Clips', 'Podcasts', 'Video Editing'] as platform (platform)}
        <span class="rounded-full border border-white/10 bg-white/[0.03] px-5 py-2 text-xs font-medium text-zinc-300">
          {platform}
        </span>
      {/each}
    </div>
  </section>

  <!-- ══════════ ADMIN-CONTROLLED BOTTOM AD BAR ══════════ -->
  {#if activeBottomAd}
    <section class="relative z-10 mx-auto max-w-6xl px-4 pb-10 sm:px-16">
      <div
        class="relative overflow-hidden rounded-2xl border px-4 py-4 backdrop-blur-md sm:px-6 {theme === 'light'
          ? 'border-zinc-300 bg-white text-zinc-900 shadow-sm'
          : 'border-white/12 bg-gradient-to-br from-[#18181b]/95 via-[#0f0f11]/95 to-[#09090b]/95 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'}"
      >
        <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-35" aria-hidden="true"></div>
        <div class="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex min-w-0 items-start gap-3 sm:items-center">
            {#if activeBottomAd.image_url}
              <img src={activeBottomAd.image_url} alt={activeBottomAd.title} class="h-10 w-10 shrink-0 rounded-xl border object-cover {theme === 'light' ? 'border-zinc-200' : 'border-white/15'}" />
            {:else if activeBottomAd.icon_key !== 'none'}
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {theme === 'light' ? 'border-zinc-200 bg-zinc-100 text-zinc-800' : 'border-white/12 bg-white/[0.06] text-zinc-100'}">
                <SiteIcons name={activeBottomAd.icon_key} cls="h-4.5 w-4.5" />
              </span>
            {/if}
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                {#if activeBottomAd.badge}
                  <span class="rounded-full border px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider {theme === 'light' ? 'border-zinc-300 bg-zinc-100 text-zinc-700' : 'border-white/15 bg-white/[0.07] text-zinc-300'}">
                    {activeBottomAd.badge}
                  </span>
                {/if}
                <span class="text-sm font-bold leading-snug">{activeBottomAd.title}</span>
              </div>
              {#if activeBottomAd.subtitle}
                <p class="mt-0.5 text-xs leading-relaxed {theme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}">{activeBottomAd.subtitle}</p>
              {/if}
            </div>
          </div>
          <div class="flex shrink-0 items-center justify-end gap-2">
            {#if activeBottomAd.cta_text && activeBottomAd.cta_url}
              <a
                href={safeHref(activeBottomAd.cta_url)}
                target={isExternalHref(activeBottomAd.cta_url) ? '_blank' : undefined}
                rel={isExternalHref(activeBottomAd.cta_url) ? 'noopener noreferrer' : undefined}
                onclick={(e) => navigateHref(activeBottomAd.cta_url, e)}
                class="flex-1 whitespace-nowrap rounded-full px-4 py-1.5 text-center text-xs font-bold transition-colors sm:flex-none {theme === 'light'
                  ? 'bg-zinc-900 text-white hover:bg-black'
                  : 'bg-white text-black hover:bg-zinc-200'}"
              >
                {activeBottomAd.cta_text}
              </a>
            {/if}
            <button
              type="button"
              onclick={() => dismissAd(activeBottomAd.id)}
              aria-label="Dismiss bottom promotion"
              class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border text-xs transition-colors sm:h-7 sm:w-7 {theme === 'light'
                ? 'border-zinc-300 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
                : 'border-white/15 text-zinc-400 hover:bg-white/10 hover:text-white'}"
            >✕</button>
          </div>
        </div>
      </div>
    </section>
  {/if}

  <!-- ══════════ FAQ SECTION ══════════ -->
  <FaqSection
    {theme}
    onOpenDocs={() => openDocs('tts', 'home')}
    onOpenSupport={() => (supportOpen = true)}
  />

  <!-- ══════════ PURE BLACK FOOTER ══════════ -->
  <footer class="relative z-10 bg-black overflow-hidden">
    <!-- Whisper-soft centered gradient hairline instead of a harsh full-width seam -->
    <div
      class="pointer-events-none mx-auto h-px w-full max-w-6xl {theme === 'light'
        ? 'bg-gradient-to-r from-transparent via-rose-500/20 to-transparent'
        : 'bg-gradient-to-r from-transparent via-rose-500/30 to-transparent'}"
      aria-hidden="true"
    ></div>
    <FooterWaveBridge {theme} />
    <div class="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-4 pb-12 pt-8 sm:grid-cols-2 sm:gap-10 sm:px-5 sm:pb-14 sm:pt-10 md:grid-cols-4">
      <div class="sm:col-span-2 space-y-4">
        <div class="flex items-center gap-2.5 text-base font-bold tracking-tight text-white">
          <span class="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 border border-white/15 text-zinc-200">
            <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
              <path d="M4 12v0M8 8v8M12 4v16M16 8v8M20 12v0" />
            </svg>
          </span>
          <span>Cheap <span class="text-zinc-200">Voices</span></span>
        </div>
        <p class="max-w-sm text-sm text-zinc-500 leading-relaxed">
          Free AI Text-to-Speech, Live Audio Streaming, and 10-Second Voice Cloning powered by Go + Svelte and <code class="font-mono text-zinc-300">Cheap Voices</code>.
        </p>

        {#if footerSocialLinks.length > 0}
          <div class="flex flex-wrap items-center gap-2 pt-1">
            {#each footerSocialLinks as soc (soc.id)}
              <a
                href={safeHref(soc.url)}
                target={isExternalHref(soc.url) ? '_blank' : undefined}
                rel={isExternalHref(soc.url) ? 'noopener noreferrer' : undefined}
                aria-label={soc.label}
                title={soc.label}
                class="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-all hover:border-white/35 hover:bg-white/15 hover:text-white"
              >
                <SiteIcons name={soc.platform} cls="h-3.5 w-3.5" />
                <span>{soc.label}</span>
              </a>
            {/each}
          </div>
        {/if}

        {#if footerContactButtons.length > 0}
          <div class="flex flex-wrap items-center gap-2 pt-1">
            {#each footerContactButtons as cb (cb.id)}
              <a
                href={safeHref(cb.url)}
                target={isExternalHref(cb.url) ? '_blank' : undefined}
                rel={isExternalHref(cb.url) ? 'noopener noreferrer' : undefined}
                onclick={(e) => navigateHref(cb.url, e)}
                class="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition-all hover:border-white/35 hover:bg-white/12 hover:text-white"
              >
                <SiteIcons name={cb.type} cls="h-3.5 w-3.5 shrink-0" />
                <span class="truncate">{cb.label}</span>
              </a>
            {/each}
          </div>
        {/if}
      </div>
      <div class="space-y-2.5 text-sm">
        <div class="text-xs font-semibold uppercase tracking-[0.14em] text-zinc-300">Studio</div>
        {#if footerNavLinks.length > 0}
          {#each footerNavLinks as nl (nl.id)}
            <a
              href={safeHref(nl.url)}
              target={isExternalHref(nl.url) ? '_blank' : undefined}
              rel={isExternalHref(nl.url) ? 'noopener noreferrer' : undefined}
              onclick={(e) => navigateHref(nl.url, e)}
              class="block text-zinc-500 hover:text-white transition-colors"
            >{nl.label}</a>
          {/each}
        {:else}
          <a href="/tts" onclick={(e) => { e.preventDefault(); openTts('step-generate') }} class="block text-zinc-500 hover:text-white transition-colors">Generate Speech</a>
          <a href="/tts#step-generate" onclick={(e) => { e.preventDefault(); openTts('step-generate') }} class="block text-zinc-500 hover:text-white transition-colors">Live Streaming</a>
          <a href="/tts#cloning" onclick={(e) => { e.preventDefault(); openTts('cloning') }} class="block text-zinc-500 hover:text-white transition-colors">Voice Cloning</a>
        {/if}
      </div>
      <div class="space-y-2.5 text-sm">
        <div class="text-xs font-semibold uppercase tracking-[0.14em] text-zinc-300">Resources</div>
        <a href="#features" class="block text-zinc-500 hover:text-white transition-colors">25+ Languages</a>
        <a href="#creators" class="block text-zinc-500 hover:text-white transition-colors">Social Creators</a>
        <button
          type="button"
          onclick={() => openDocs('tts', 'home')}
          class="block cursor-pointer text-zinc-500 hover:text-white transition-colors"
        >API Docs</button>
        <span class="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200">
          <span class="h-1.5 w-1.5 rounded-full bg-zinc-200"></span>
          100% Free · $0 Cost
        </span>
      </div>
    </div>
    <div class="border-t border-white/[0.06] px-4 py-6 text-center text-xs text-zinc-600">
      © {new Date().getFullYear()} Cheap Voices · Built with Go + Svelte · Free Forever
    </div>
  </footer>

  <!-- ══════════ STATIC LEFT-EDGE HALF-CIRCLE VERTICAL DOCK ══════════ -->
  <aside
    class="left-edge-dock fixed left-0 top-1/2 z-40 hidden -translate-y-1/2 flex-col gap-1.5 sm:flex {showLeftDock ? 'left-dock-visible' : 'left-dock-hidden'}"
    aria-label="Vertical quick studio navigation"
    aria-hidden={!showLeftDock}
  >
    <button
      type="button"
      onclick={() => handleBottomTab('clone')}
      class="left-half-btn group relative flex cursor-pointer items-center overflow-hidden rounded-r-full py-3 pl-3.5 pr-4 {activeBottomTab === 'clone' ? 'left-half-btn-active' : ''}"
      aria-label="Clone"
    >
      <div class="left-half-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
      <svg class="relative z-10 h-4.5 w-4.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <path d="M12 19v3" />
      </svg>
      <span class="left-half-label relative z-10 text-xs font-semibold whitespace-nowrap">Clone</span>
    </button>

    <button
      type="button"
      onclick={() => handleBottomTab('generate')}
      class="left-half-btn group relative flex cursor-pointer items-center overflow-hidden rounded-r-full py-3 pl-3.5 pr-4 {activeBottomTab === 'generate' ? 'left-half-btn-active' : ''}"
      aria-label="Generate Speech"
    >
      <div class="left-half-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
      <svg class="relative z-10 h-4.5 w-4.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M4 12v0M8 8v8M12 4v16M16 8v8M20 12v0" />
      </svg>
      <span class="left-half-label relative z-10 text-xs font-semibold whitespace-nowrap">Generate Speech</span>
    </button>

    <button
      type="button"
      onclick={() => handleBottomTab('stream')}
      class="left-half-btn group relative flex cursor-pointer items-center overflow-hidden rounded-r-full py-3 pl-3.5 pr-4 {activeBottomTab === 'stream' ? 'left-half-btn-active' : ''}"
      aria-label="Stream"
    >
      <div class="left-half-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
      <svg class="relative z-10 h-4.5 w-4.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="2" fill="currentColor" />
        <path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49" />
      </svg>
      <span class="left-half-label relative z-10 text-xs font-semibold whitespace-nowrap">Stream</span>
    </button>

    <button
      type="button"
      onclick={() => handleBottomTab('api')}
      class="left-half-btn group relative flex cursor-pointer items-center overflow-hidden rounded-r-full py-3 pl-3.5 pr-4 {activeBottomTab === 'api' ? 'left-half-btn-active' : ''}"
      aria-label="Get API"
    >
      <div class="left-half-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
      <svg class="relative z-10 h-4.5 w-4.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="7.5" cy="15.5" r="5.5" />
        <path d="m21 2-9.6 9.6M15.5 7.5l3 3" />
      </svg>
      <span class="left-half-label relative z-10 text-xs font-semibold whitespace-nowrap">Get API</span>
    </button>
  </aside>
  </div>
{/if}

<!-- ══════════ SHARED FLOATING BOTTOM-RIGHT LIVE CHAT SHEET (Landing & User Only — hidden on Admin) ══════════ -->
{#if appView !== 'admin' && appView !== 'admin-login'}
<div class="fixed bottom-3 right-3 z-50 flex flex-col items-end gap-2.5 sm:bottom-5 sm:right-5 sm:gap-3">
  {#if supportOpen}
    <section
      class="support-sheet relative flex h-[520px] max-h-[calc(100dvh-5.5rem)] w-[calc(100vw-1.5rem)] max-w-[460px] flex-col overflow-hidden rounded-2xl sm:h-[560px] sm:max-h-[calc(100vh-6.5rem)] sm:rounded-3xl"
      aria-label="Contact Support live chat"
    >
      <!-- Exact plush felt table texture -->
      <div class="support-sheet-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
      <div class="support-sheet-glow pointer-events-none absolute inset-0" aria-hidden="true"></div>

      <!-- Header -->
      <div class="support-sheet-header relative z-10 flex items-center justify-between gap-2 px-4 py-3.5">
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="relative flex h-2.5 w-2.5 shrink-0">
            {#if supportOnline}
              <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
              <span class="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400"></span>
            {:else}
              <span class="relative inline-flex h-2.5 w-2.5 rounded-full bg-zinc-400/80"></span>
            {/if}
          </span>
          <div class="min-w-0 leading-tight">
            <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h3 class="support-title text-sm font-bold text-white">Contact Support</h3>
              <span
                class="inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider {supportOnline
                  ? theme === 'light'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                    : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                  : theme === 'light'
                    ? 'border-zinc-300 bg-zinc-100 text-zinc-600'
                    : 'border-white/15 bg-white/[0.06] text-zinc-300'}"
              >
                {supportOnline ? 'Admin Online' : 'Offline'}
              </span>
            </div>
            <p class="support-sub mt-0.5 truncate text-[10px] font-medium text-rose-200/80">
              {supportReplyEta}
            </p>
          </div>
        </div>
        <button
          type="button"
          onclick={() => (supportOpen = false)}
          class="support-close-btn flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors"
          aria-label="Close support chat"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      <!-- Quick Contact / WhatsApp / Email / Join Buttons inside Chat Popup -->
      {#if chatContactButtons.length > 0}
        <div class="relative z-10 flex flex-wrap items-center gap-1.5 border-b border-white/10 bg-black/25 px-3.5 py-2">
          {#each chatContactButtons as cb (cb.id)}
            <a
              href={safeHref(cb.url)}
              target={isExternalHref(cb.url) ? '_blank' : undefined}
              rel={isExternalHref(cb.url) ? 'noopener noreferrer' : undefined}
              onclick={(e) => navigateHref(cb.url, e)}
              class="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[10.5px] font-medium text-zinc-100 transition-colors hover:border-white/30 hover:bg-white/[0.14]"
            >
              <SiteIcons name={cb.type} cls="h-3 w-3 shrink-0" />
              <span class="truncate">{cb.label}</span>
            </a>
          {/each}
        </div>
      {/if}

      <!-- Messages thread -->
      <div
        bind:this={supportScrollEl}
        class="support-messages relative z-10 flex flex-1 flex-col gap-2.5 overflow-y-auto px-4 py-3"
      >
        {#each supportMessages as msg (msg.id)}
          <div class="flex flex-col {msg.from === 'user' ? 'items-end' : 'items-start'}">
            <div
              class="max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed {msg.from === 'user' ? 'support-msg-user' : 'support-msg-bot'}"
            >
              {#if msg.imageUrl}
                <button
                  type="button"
                  onclick={() => (supportLightboxUrl = msg.imageUrl || '')}
                  class="relative z-10 block cursor-zoom-in overflow-hidden rounded-xl border border-white/15 {msg.text ? 'mb-2' : ''}"
                >
                  <img src={msg.imageUrl} alt="Chat attachment" class="max-h-48 w-auto max-w-full rounded-xl object-cover" />
                </button>
              {/if}
              {#if msg.text}
                <span class="relative z-10">{msg.text}</span>
              {/if}
            </div>
            {#if msg.time}
              <span class="support-time mt-1 px-1 text-[9.5px] font-mono opacity-60">{msg.time}</span>
            {/if}
          </div>
        {/each}

        {#if supportMessages.length === 1}
          <div class="mt-1 flex flex-wrap gap-1.5">
            {#each ['Voice Cloning help', 'Audio download issue', 'Request a language'] as chip (chip)}
              <button
                type="button"
                onclick={() => sendSupportMessage(chip)}
                class="support-chip cursor-pointer rounded-full px-2.5 py-1 text-[10.5px] font-medium transition-colors"
              >
                {chip}
              </button>
            {/each}
          </div>
        {/if}
      </div>

      <!-- Image attachment error banner -->
      {#if supportImageError}
        <div class="relative z-10 flex items-center justify-between gap-2 border-t border-rose-400/30 bg-rose-950/70 px-4 py-2 text-[11px] text-rose-200">
          <span>{supportImageError}</span>
          <button
            type="button"
            onclick={() => (supportImageError = '')}
            class="cursor-pointer font-mono text-[10px] font-bold opacity-80 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      {/if}

      <!-- Image attachment preview strip -->
      {#if supportImagePreview}
        <div class="relative z-10 flex items-center gap-3 border-t border-white/10 bg-black/45 px-4 py-2">
          <img src={supportImagePreview} alt="Selected preview" class="h-12 w-12 rounded-lg border border-white/20 object-cover" />
          <div class="min-w-0 flex-1">
            <div class="truncate text-xs font-medium text-white">{supportImageFile?.name || 'Image attached'}</div>
            <div class="text-[10px] opacity-60">Ready to send</div>
          </div>
          <button
            type="button"
            onclick={clearSupportImage}
            aria-label="Remove image"
            class="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-white/10 text-xs text-white hover:bg-rose-500/40"
          >
            ✕
          </button>
        </div>
      {/if}

      <!-- Input bar (image & send icon buttons INSIDE the input field) -->
      <form
        onsubmit={(e) => {
          e.preventDefault()
          sendSupportMessage()
        }}
        class="support-input-bar relative z-10 px-3.5 py-3"
      >
        <input
          bind:this={supportFileInputEl}
          type="file"
          accept={CHAT_IMAGE_ACCEPT}
          onchange={pickSupportImage}
          class="hidden"
        />
        <div class="support-input-wrap flex items-center gap-1.5 rounded-2xl px-2 py-1.5">
          <button
            type="button"
            onclick={() => supportFileInputEl?.click()}
            disabled={supportUploading}
            class="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-rose-200 transition-colors hover:bg-rose-500/15 hover:text-rose-100 disabled:opacity-45"
            aria-label="Attach image"
            title="Attach image"
          >
            <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="3" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <path d="m21 15-5-5L5 21" />
            </svg>
          </button>

          <textarea
            rows="1"
            bind:value={supportDraft}
            onkeydown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                sendSupportMessage()
              }
            }}
            placeholder={currentUser ? 'Write a message...' : 'Write a message (draft auto-saved)...'}
            class="support-input min-h-[38px] max-h-[110px] min-w-0 flex-1 resize-none px-1.5 py-2 text-base leading-snug sm:text-sm"
            aria-label="Support message"
          ></textarea>

          <button
            type="submit"
            disabled={supportUploading || (!supportDraft.trim() && !supportImageFile)}
            class="support-send-btn flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
            aria-label="Send message"
          >
            <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="m22 2-7 20-4-9-9-4 20-7z" />
            </svg>
          </button>
        </div>
      </form>
    </section>
  {/if}

  <!-- Floating Trigger Button -->
  <button
    type="button"
    onclick={() => (supportOpen = !supportOpen)}
    class="support-fab relative flex h-13 w-13 cursor-pointer items-center justify-center overflow-hidden rounded-full transition-transform hover:scale-105 active:scale-95"
    aria-label="Open Contact Support Chat"
    title="Contact Support"
  >
    <div class="support-sheet-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
    <span class="relative z-10 flex items-center justify-center">
      {#if supportOpen}
        <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      {:else}
        <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      {/if}
    </span>
    <span class="absolute top-2.5 right-2.5 z-20 h-2 w-2 rounded-full bg-rose-400 ring-2 ring-[#16070c]"></span>
  </button>
</div>
{/if}

{#if supportLightboxUrl}
  <div class="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-3 backdrop-blur-md sm:p-6" role="dialog" aria-modal="true" aria-label="Image preview">
    <button
      type="button"
      onclick={() => (supportLightboxUrl = '')}
      aria-label="Close image preview"
      class="fixed top-3 right-3 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-black/70 text-lg text-white hover:bg-white/20 sm:top-5 sm:right-5"
    >
      ✕
    </button>
    <img src={supportLightboxUrl} alt="Full attachment preview" class="max-h-[88vh] max-w-[92vw] rounded-2xl border border-white/20 object-contain shadow-2xl" />
  </div>
{/if}
</div>
