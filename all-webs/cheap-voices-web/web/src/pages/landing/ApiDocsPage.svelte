<script lang="ts">
  import Logo from '../../components/Logo.svelte'
  import type { UserProfile } from '../../lib/api'

  let {
    theme = 'dark',
    user = null,
    initialEngine = 'tts',
    backLabel = '← Studio',
    onToggleTheme,
    onBackHome,
    onOpenAuth,
    onOpenDashboard,
    onManageKeys,
    onOpenContact,
  }: {
    theme?: 'dark' | 'light'
    user?: UserProfile | null
    initialEngine?: 'tts' | 'stt'
    backLabel?: string
    onToggleTheme: () => void
    onBackHome: () => void
    onOpenAuth: (mode: 'login' | 'register') => void
    onOpenDashboard: () => void
    onManageKeys?: () => void
    onOpenContact: () => void
  } = $props()

  type Engine = 'tts' | 'stt'
  type CodeLang = 'curl' | 'js' | 'python'
  type AiPromptScope = 'endpoint' | 'tts' | 'stt' | 'all'

  interface ParamRow {
    name: string
    type: string
    required: boolean
    defaultVal: string
    desc: string
  }

  interface EndpointDoc {
    id: string
    category: string
    label: string
    method: 'POST' | 'GET' | 'WSS'
    path: string
    title: string
    summary: string
    contentType: string
    outputFormat: string
    latency: string
    rateLimit: string
    headers: Array<{ key: string; value: string; note: string }>
    params: ParamRow[]
    snippets: Record<CodeLang, string>
    responseTitle: string
    responseCode: string
    notes: string[]
  }

  const BASE_URL = 'https://api.cheapvoices.com/v1'

  const TTS_ENDPOINTS: EndpointDoc[] = [
    {
      id: 'tts-synthesize',
      category: 'Synthesis',
      label: 'Synthesis (REST)',
      method: 'POST',
      path: '/tts/synthesize',
      title: 'Text-to-Speech Synthesis',
      summary: 'Convert text into natural, studio-grade speech audio in MP3, WAV, or OGG format using built-in or cloned voices.',
      contentType: 'application/json',
      outputFormat: 'audio/mpeg • wav • ogg',
      latency: '~220 ms',
      rateLimit: '120 req/min',
      headers: [
        { key: 'Authorization', value: 'Bearer sk_live_your_api_key', note: 'Required API key from User Dashboard' },
        { key: 'Content-Type', value: 'application/json', note: 'JSON request body' },
      ],
      params: [
        { name: 'text', type: 'string', required: true, defaultVal: '—', desc: 'Input script to synthesize (up to 5,000 chars per request).' },
        { name: 'voice_id', type: 'string', required: false, defaultVal: '"cv_aria"', desc: 'Built-in voice ID or your cloned voice ID.' },
        { name: 'model', type: 'string', required: false, defaultVal: '"cheap-voices-v1"', desc: 'Synthesis engine model identifier.' },
        { name: 'format', type: 'string', required: false, defaultVal: '"mp3"', desc: 'Output audio container: mp3, wav, ogg, or pcm.' },
        { name: 'speed', type: 'number', required: false, defaultVal: '1.0', desc: 'Speaking rate multiplier from 0.5x to 2.0x.' },
        { name: 'language', type: 'string', required: false, defaultVal: '"auto"', desc: 'ISO code (en, ur, ar, hi, es, fr) or auto-detect.' },
      ],
      snippets: {
        curl: `curl -X POST ${BASE_URL}/tts/synthesize \\
  -H "Authorization: Bearer sk_live_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "text": "Welcome to Cheap Voices Studio. Your voice API is live.",
    "voice_id": "cv_aria",
    "model": "cheap-voices-v1",
    "format": "mp3",
    "speed": 1.0
  }' \\
  --output speech.mp3`,
        js: `const res = await fetch("${BASE_URL}/tts/synthesize", {
  method: "POST",
  headers: {
    "Authorization": "Bearer sk_live_your_api_key",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    text: "Welcome to Cheap Voices Studio. Your voice API is live.",
    voice_id: "cv_aria",
    model: "cheap-voices-v1",
    format: "mp3",
    speed: 1.0,
  }),
});

const audioBuffer = await res.arrayBuffer();
console.log("Bytes received:", audioBuffer.byteLength);`,
        python: `import requests

response = requests.post(
    "${BASE_URL}/tts/synthesize",
    headers={
        "Authorization": "Bearer sk_live_your_api_key",
        "Content-Type": "application/json",
    },
    json={
        "text": "Welcome to Cheap Voices Studio. Your voice API is live.",
        "voice_id": "cv_aria",
        "model": "cheap-voices-v1",
        "format": "mp3",
        "speed": 1.0,
    },
)

with open("speech.mp3", "wb") as f:
    f.write(response.content)`,
      },
      responseTitle: '200 OK — Binary Audio Stream Headers',
      responseCode: `HTTP/1.1 200 OK
Content-Type: audio/mpeg
X-CheapVoices-Request-Id: req_tts_91f4b0c2
X-Characters-Used: 52
X-Latency-Ms: 218

<binary audio/mpeg bytes>`,
      notes: [
        'Best for audiobooks, IVR prompts, narration, and downloadable assets.',
        'Characters billed are returned in the X-Characters-Used response header.',
        'Endpoint specification is ready to bind to your live TTS provider URL.',
      ],
    },
    {
      id: 'tts-stream',
      category: 'Streaming',
      label: 'Real-time Streaming',
      method: 'POST',
      path: '/tts/stream',
      title: 'Low-Latency Audio Streaming',
      summary: 'Stream speech chunks as they are generated for real-time voice agents, live chat bots, and interactive apps.',
      contentType: 'application/json',
      outputFormat: 'chunked audio/mpeg',
      latency: '~95 ms TTFA',
      rateLimit: '90 streams/min',
      headers: [
        { key: 'Authorization', value: 'Bearer sk_live_your_api_key', note: 'Required API key' },
        { key: 'Content-Type', value: 'application/json', note: 'JSON payload' },
        { key: 'Accept', value: 'audio/mpeg', note: 'Chunked transfer stream' },
      ],
      params: [
        { name: 'text', type: 'string', required: true, defaultVal: '—', desc: 'Sentence or token chunk to stream immediately.' },
        { name: 'voice_id', type: 'string', required: false, defaultVal: '"cv_aria"', desc: 'Voice identifier for streaming output.' },
        { name: 'sample_rate', type: 'number', required: false, defaultVal: '24000', desc: 'Audio sample rate: 16000, 24000, or 44100 Hz.' },
        { name: 'optimize_latency', type: 'boolean', required: false, defaultVal: 'true', desc: 'Prioritizes ultra-low time-to-first-audio (TTFA).' },
      ],
      snippets: {
        curl: `curl -N -X POST ${BASE_URL}/tts/stream \\
  -H "Authorization: Bearer sk_live_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "text": "Streaming natural voice with ultra-low latency.",
    "voice_id": "cv_aria",
    "sample_rate": 24000,
    "optimize_latency": true
  }' --output live_stream.mp3`,
        js: `const res = await fetch("${BASE_URL}/tts/stream", {
  method: "POST",
  headers: {
    "Authorization": "Bearer sk_live_your_api_key",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    text: "Streaming natural voice with ultra-low latency.",
    voice_id: "cv_aria",
    sample_rate: 24000,
    optimize_latency: true,
  }),
});

const reader = res.body.getReader();
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  // Push chunk (Uint8Array) directly to MediaSource / Web Audio API
  console.log("Chunk size:", value.byteLength);
}`,
        python: `import requests

with requests.post(
    "${BASE_URL}/tts/stream",
    headers={
        "Authorization": "Bearer sk_live_your_api_key",
        "Content-Type": "application/json",
    },
    json={
        "text": "Streaming natural voice with ultra-low latency.",
        "voice_id": "cv_aria",
        "sample_rate": 24000,
        "optimize_latency": True,
    },
    stream=True,
) as r:
    for chunk in r.iter_content(chunk_size=1024):
        if chunk:
            print("Received audio chunk:", len(chunk))`,
      },
      responseTitle: '200 OK — Transfer-Encoding: chunked',
      responseCode: `HTTP/1.1 200 OK
Content-Type: audio/mpeg
Transfer-Encoding: chunked
X-TTFA-Ms: 92
X-Stream-Id: str_tts_48ad12e9

<streamed audio frames...>`,
      notes: [
        'Use chunked streaming for conversational AI agents and call centers.',
        'Starts playback before the full sentence finishes synthesizing.',
      ],
    },
    {
      id: 'tts-clone',
      category: 'Cloning',
      label: 'Voice Cloning',
      method: 'POST',
      path: '/tts/clone',
      title: 'Zero-Shot Voice Cloning',
      summary: 'Upload a short 5–30 second clean audio sample to create a reusable custom voice ID for any TTS request.',
      contentType: 'multipart/form-data',
      outputFormat: 'application/json',
      latency: '~1.4 s',
      rateLimit: '20 req/min',
      headers: [
        { key: 'Authorization', value: 'Bearer sk_live_your_api_key', note: 'Required API key' },
        { key: 'Content-Type', value: 'multipart/form-data', note: 'Form upload with reference sample' },
      ],
      params: [
        { name: 'sample', type: 'file', required: true, defaultVal: '—', desc: 'Clean reference audio (WAV, MP3, M4A, max 15 MB).' },
        { name: 'name', type: 'string', required: true, defaultVal: '—', desc: 'Friendly label for the cloned voice.' },
        { name: 'remove_noise', type: 'boolean', required: false, defaultVal: 'true', desc: 'Automatically denoise background hiss before cloning.' },
        { name: 'description', type: 'string', required: false, defaultVal: '""', desc: 'Optional notes about tone, accent, or use case.' },
      ],
      snippets: {
        curl: `curl -X POST ${BASE_URL}/tts/clone \\
  -H "Authorization: Bearer sk_live_your_api_key" \\
  -F "name=Studio Host Voice" \\
  -F "remove_noise=true" \\
  -F "sample=@reference.wav"`,
        js: `const form = new FormData();
form.append("name", "Studio Host Voice");
form.append("remove_noise", "true");
form.append("sample", audioFile); // File or Blob

const res = await fetch("${BASE_URL}/tts/clone", {
  method: "POST",
  headers: { "Authorization": "Bearer sk_live_your_api_key" },
  body: form,
});

const data = await res.json();
console.log("New voice ID:", data.voice_id);`,
        python: `import requests

with open("reference.wav", "rb") as f:
    res = requests.post(
        "${BASE_URL}/tts/clone",
        headers={"Authorization": "Bearer sk_live_your_api_key"},
        files={"sample": ("reference.wav", f, "audio/wav")},
        data={"name": "Studio Host Voice", "remove_noise": "true"},
    )

print(res.json())`,
      },
      responseTitle: '200 OK — Cloned Voice Created',
      responseCode: `{
  "ok": true,
  "voice_id": "clone_7b9f22c1",
  "name": "Studio Host Voice",
  "duration_sec": 12.4,
  "sample_rate": 24000,
  "status": "ready"
}`,
      notes: [
        'Use the returned voice_id inside /tts/synthesize or /tts/stream.',
        'Clone quotas are tracked per plan in your User Dashboard.',
      ],
    },
    {
      id: 'tts-voices',
      category: 'Voices',
      label: 'Voices & Models',
      method: 'GET',
      path: '/tts/voices',
      title: 'List Voices & Models',
      summary: 'Fetch all available studio voices, supported languages, preview URLs, and your private cloned voices.',
      contentType: 'application/json',
      outputFormat: 'application/json',
      latency: '~45 ms',
      rateLimit: '300 req/min',
      headers: [
        { key: 'Authorization', value: 'Bearer sk_live_your_api_key', note: 'Required API key' },
      ],
      params: [
        { name: 'language', type: 'string', required: false, defaultVal: '"all"', desc: 'Filter voices by ISO language code (e.g. en, ur, ar).' },
        { name: 'type', type: 'string', required: false, defaultVal: '"all"', desc: 'Filter by "prebuilt", "cloned", or "all".' },
      ],
      snippets: {
        curl: `curl -X GET "${BASE_URL}/tts/voices?type=all" \\
  -H "Authorization: Bearer sk_live_your_api_key"`,
        js: `const res = await fetch("${BASE_URL}/tts/voices?type=all", {
  headers: { "Authorization": "Bearer sk_live_your_api_key" },
});
const { voices } = await res.json();
console.log(voices);`,
        python: `import requests

res = requests.get(
    "${BASE_URL}/tts/voices",
    params={"type": "all"},
    headers={"Authorization": "Bearer sk_live_your_api_key"},
)
print(res.json()["voices"])`,
      },
      responseTitle: '200 OK — Voices Catalog',
      responseCode: `{
  "ok": true,
  "model": "cheap-voices-v1",
  "voices": [
    {
      "voice_id": "cv_aria",
      "name": "Aria",
      "type": "prebuilt",
      "languages": ["en", "ur", "hi"],
      "style": "Warm & conversational"
    },
    {
      "voice_id": "clone_7b9f22c1",
      "name": "Studio Host Voice",
      "type": "cloned",
      "languages": ["en", "ur"]
    }
  ]
}`,
      notes: [
        'Cache this response in your client to populate voice selector dropdowns quickly.',
      ],
    },
  ]

  const STT_ENDPOINTS: EndpointDoc[] = [
    {
      id: 'stt-transcribe',
      category: 'Transcription',
      label: 'File Transcription',
      method: 'POST',
      path: '/stt/transcribe',
      title: 'Audio File Transcription',
      summary: 'Transcribe uploaded audio or video files into accurate punctuated text with automatic language detection.',
      contentType: 'multipart/form-data',
      outputFormat: 'application/json • srt • vtt',
      latency: '~480 ms',
      rateLimit: '120 req/min',
      headers: [
        { key: 'Authorization', value: 'Bearer sk_live_your_api_key', note: 'Required API key' },
        { key: 'Content-Type', value: 'multipart/form-data', note: 'Audio file upload' },
      ],
      params: [
        { name: 'file', type: 'file', required: true, defaultVal: '—', desc: 'Audio file: MP3, WAV, M4A, WEBM, OGG, or FLAC (max 50 MB).' },
        { name: 'model', type: 'string', required: false, defaultVal: '"cheap-voices-stt-v2"', desc: 'Recognition model identifier.' },
        { name: 'language', type: 'string', required: false, defaultVal: '"auto"', desc: 'Force ISO language code or leave "auto".' },
        { name: 'response_format', type: 'string', required: false, defaultVal: '"json"', desc: 'Output format: json, text, srt, or vtt.' },
        { name: 'punctuate', type: 'boolean', required: false, defaultVal: 'true', desc: 'Add smart punctuation and casing.' },
      ],
      snippets: {
        curl: `curl -X POST ${BASE_URL}/stt/transcribe \\
  -H "Authorization: Bearer sk_live_your_api_key" \\
  -F "file=@recording.mp3" \\
  -F "language=auto" \\
  -F "punctuate=true"`,
        js: `const form = new FormData();
form.append("file", audioBlob, "recording.mp3");
form.append("language", "auto");
form.append("punctuate", "true");

const res = await fetch("${BASE_URL}/stt/transcribe", {
  method: "POST",
  headers: { "Authorization": "Bearer sk_live_your_api_key" },
  body: form,
});

const result = await res.json();
console.log(result.text);`,
        python: `import requests

with open("recording.mp3", "rb") as f:
    res = requests.post(
        "${BASE_URL}/stt/transcribe",
        headers={"Authorization": "Bearer sk_live_your_api_key"},
        files={"file": ("recording.mp3", f, "audio/mpeg")},
        data={"language": "auto", "punctuate": "true"},
    )

print(res.json()["text"])`,
      },
      responseTitle: '200 OK — Transcription Result',
      responseCode: `{
  "ok": true,
  "language": "ur",
  "duration_sec": 6.8,
  "text": "Welcome to Cheap Voices. Your speech recognition API is ready.",
  "confidence": 0.984,
  "request_id": "req_stt_54c9e01a"
}`,
      notes: [
        'Supports Urdu, English, Arabic, Hindi, Spanish, and 40+ languages.',
        'Use response_format="srt" or "vtt" for instant video subtitles.',
      ],
    },
    {
      id: 'stt-stream',
      category: 'Live Stream',
      label: 'Real-time Stream',
      method: 'WSS',
      path: '/stt/stream',
      title: 'Live WebSocket Transcription',
      summary: 'Stream live microphone audio over WebSocket and receive partial + final transcript events in real time.',
      contentType: 'audio/pcm (16kHz)',
      outputFormat: 'JSON WebSocket events',
      latency: '~110 ms interim',
      rateLimit: '60 sockets/min',
      headers: [
        { key: 'Sec-WebSocket-Protocol', value: 'bearer.sk_live_your_api_key', note: 'Auth token passed during handshake' },
      ],
      params: [
        { name: 'sample_rate', type: 'query', required: false, defaultVal: '16000', desc: 'PCM 16-bit mono sample rate.' },
        { name: 'language', type: 'query', required: false, defaultVal: '"auto"', desc: 'Optional language hint for faster lock.' },
        { name: 'interim_results', type: 'query', required: false, defaultVal: 'true', desc: 'Emit partial tokens before utterance ends.' },
      ],
      snippets: {
        curl: `# Connect with websocat or wscat
websocat "wss://api.cheapvoices.com/v1/stt/stream?sample_rate=16000&interim_results=true" \\
  -H "Authorization: Bearer sk_live_your_api_key"`,
        js: `const ws = new WebSocket(
  "wss://api.cheapvoices.com/v1/stt/stream?sample_rate=16000&interim_results=true",
  ["bearer.sk_live_your_api_key"]
);

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  console.log(msg.is_final ? "FINAL:" : "LIVE:", msg.transcript);
};

// Send binary PCM audio frames from microphone
// ws.send(pcmInt16Buffer);`,
        python: `import asyncio, json, websockets

async def stream_stt():
    url = "wss://api.cheapvoices.com/v1/stt/stream?sample_rate=16000"
    headers = {"Authorization": "Bearer sk_live_your_api_key"}
    async with websockets.connect(url, extra_headers=headers) as ws:
        async for raw in ws:
            print(json.loads(raw))

asyncio.run(stream_stt())`,
      },
      responseTitle: 'WebSocket Event Payload',
      responseCode: `{
  "event": "transcript",
  "is_final": true,
  "transcript": "Book a meeting for tomorrow at 10 AM.",
  "confidence": 0.97,
  "start": 1.24,
  "end": 3.85
}`,
      notes: [
        'Ideal for live captions, voice assistants, and real-time meeting notes.',
        'Send {"event":"flush"} before closing to receive the final trailing utterance.',
      ],
    },
    {
      id: 'stt-diarize',
      category: 'Diarization',
      label: 'Diarization & Timestamps',
      method: 'POST',
      path: '/stt/diarize',
      title: 'Speaker Diarization & Word Timings',
      summary: 'Detect multiple speakers automatically and return speaker-labeled segments with precise word-level timestamps.',
      contentType: 'multipart/form-data',
      outputFormat: 'application/json',
      latency: '~950 ms',
      rateLimit: '60 req/min',
      headers: [
        { key: 'Authorization', value: 'Bearer sk_live_your_api_key', note: 'Required API key' },
        { key: 'Content-Type', value: 'multipart/form-data', note: 'Audio upload' },
      ],
      params: [
        { name: 'file', type: 'file', required: true, defaultVal: '—', desc: 'Multi-speaker audio (podcasts, calls, interviews).' },
        { name: 'speakers', type: 'number', required: false, defaultVal: 'auto', desc: 'Optional expected speaker count (2–12).' },
        { name: 'word_timestamps', type: 'boolean', required: false, defaultVal: 'true', desc: 'Include start/end timestamps per word.' },
      ],
      snippets: {
        curl: `curl -X POST ${BASE_URL}/stt/diarize \\
  -H "Authorization: Bearer sk_live_your_api_key" \\
  -F "file=@podcast.wav" \\
  -F "word_timestamps=true"`,
        js: `const form = new FormData();
form.append("file", podcastFile);
form.append("word_timestamps", "true");

const res = await fetch("${BASE_URL}/stt/diarize", {
  method: "POST",
  headers: { "Authorization": "Bearer sk_live_your_api_key" },
  body: form,
});
const { segments } = await res.json();
console.log(segments);`,
        python: `import requests

with open("podcast.wav", "rb") as f:
    res = requests.post(
        "${BASE_URL}/stt/diarize",
        headers={"Authorization": "Bearer sk_live_your_api_key"},
        files={"file": f},
        data={"word_timestamps": "true"},
    )
for seg in res.json()["segments"]:
    print(f"[{seg['speaker']}] {seg['text']}")`,
      },
      responseTitle: '200 OK — Speaker Segments',
      responseCode: `{
  "ok": true,
  "speakers_detected": 2,
  "segments": [
    { "speaker": "Speaker 1", "start": 0.0, "end": 3.4, "text": "Welcome back to the show." },
    { "speaker": "Speaker 2", "start": 3.6, "end": 6.1, "text": "Thanks for having me today!" }
  ]
}`,
      notes: [
        'Great for interview transcripts, sales call analytics, and podcast show notes.',
      ],
    },
    {
      id: 'stt-translate',
      category: 'Translation',
      label: 'Audio Translation',
      method: 'POST',
      path: '/stt/translate',
      title: 'Speech-to-Text Translation',
      summary: 'Transcribe audio spoken in any supported language and translate the output directly into your target language.',
      contentType: 'multipart/form-data',
      outputFormat: 'application/json',
      latency: '~620 ms',
      rateLimit: '80 req/min',
      headers: [
        { key: 'Authorization', value: 'Bearer sk_live_your_api_key', note: 'Required API key' },
        { key: 'Content-Type', value: 'multipart/form-data', note: 'Audio upload' },
      ],
      params: [
        { name: 'file', type: 'file', required: true, defaultVal: '—', desc: 'Source speech recording.' },
        { name: 'target_language', type: 'string', required: false, defaultVal: '"en"', desc: 'Destination text language ISO code.' },
        { name: 'include_original', type: 'boolean', required: false, defaultVal: 'true', desc: 'Return both source transcript and translation.' },
      ],
      snippets: {
        curl: `curl -X POST ${BASE_URL}/stt/translate \\
  -H "Authorization: Bearer sk_live_your_api_key" \\
  -F "file=@urdu_clip.mp3" \\
  -F "target_language=en" \\
  -F "include_original=true"`,
        js: `const form = new FormData();
form.append("file", audioFile);
form.append("target_language", "en");
form.append("include_original", "true");

const res = await fetch("${BASE_URL}/stt/translate", {
  method: "POST",
  headers: { "Authorization": "Bearer sk_live_your_api_key" },
  body: form,
});
console.log(await res.json());`,
        python: `import requests

with open("urdu_clip.mp3", "rb") as f:
    res = requests.post(
        "${BASE_URL}/stt/translate",
        headers={"Authorization": "Bearer sk_live_your_api_key"},
        files={"file": f},
        data={"target_language": "en", "include_original": "true"},
    )
print(res.json())`,
      },
      responseTitle: '200 OK — Translated Transcript',
      responseCode: `{
  "ok": true,
  "source_language": "ur",
  "target_language": "en",
  "original_text": "Yeh API bohot fast aur clear kaam karti hai.",
  "translated_text": "This API works very fast and clearly."
}`,
      notes: [
        'Combine with /tts/synthesize to build end-to-end multilingual voice dubbing.',
      ],
    },
  ]

  const ERROR_CODES = [
    { code: '400', title: 'Bad Request', desc: 'Missing required parameter or unsupported audio format.' },
    { code: '401', title: 'Unauthorized', desc: 'Invalid or missing Bearer API key in Authorization header.' },
    { code: '402', title: 'Quota Exceeded', desc: 'Monthly characters or clone quota reached — upgrade plan.' },
    { code: '429', title: 'Rate Limited', desc: 'Too many requests per minute. Back off and retry with jitter.' },
    { code: '500', title: 'Server Error', desc: 'Upstream engine issue — retry or contact support chat.' },
  ]

  let engine = $state<Engine>(initialEngine)
  let selectedId = $state<string>(initialEngine === 'stt' ? 'stt-transcribe' : 'tts-synthesize')
  let codeLang = $state<CodeLang>('curl')
  let aiPromptScope = $state<AiPromptScope>('all')
  let aiPromptExpanded = $state(false)
  let copiedKey = $state('')
  let mobileSidebarOpen = $state(false)

  $effect(() => {
    engine = initialEngine
    selectedId = initialEngine === 'stt' ? 'stt-transcribe' : 'tts-synthesize'
  })

  $effect(() => {
    if (typeof document === 'undefined') return
    if (mobileSidebarOpen) {
      const prevOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
      return () => {
        document.body.style.overflow = prevOverflow
      }
    }
  })

  const endpoints = $derived(engine === 'tts' ? TTS_ENDPOINTS : STT_ENDPOINTS)
  const activeDoc = $derived(endpoints.find((e) => e.id === selectedId) || endpoints[0])
  const isLight = $derived(theme === 'light')

  const TTS_GROUPS = [
    { group: 'Audio Generation', ids: ['tts-synthesize', 'tts-stream'] },
    { group: 'Voice Management', ids: ['tts-clone', 'tts-voices'] },
  ]
  const STT_GROUPS = [
    { group: 'Transcription', ids: ['stt-transcribe', 'stt-stream'] },
    { group: 'Analysis & Language', ids: ['stt-diarize', 'stt-translate'] },
  ]
  const activeGroups = $derived.by(() => {
    const defs = engine === 'tts' ? TTS_GROUPS : STT_GROUPS
    return defs.map((g) => ({
      group: g.group,
      items: g.ids
        .map((id) => endpoints.find((e) => e.id === id))
        .filter((e): e is EndpointDoc => Boolean(e)),
    }))
  })

  function formatEndpointForPrompt(ep: EndpointDoc, engineLabel: string): string {
    const protocolBase = ep.method === 'WSS' ? BASE_URL.replace(/^https:/, 'wss:') : BASE_URL
    const fullUrl = `${protocolBase}${ep.path}`
    const paramLines = ep.params.map(
      (p) =>
        `  - ${p.name} (${p.type}${p.required ? ', REQUIRED' : `, optional, default: ${p.defaultVal}`}): ${p.desc}`,
    )
    const headerLines = ep.headers.map((h) => `  - ${h.key}: ${h.value} (${h.note})`)
    return [
      `### [${engineLabel}] ${ep.category} — ${ep.title}`,
      `- Method & URL: ${ep.method} ${fullUrl}`,
      `- Content-Type: ${ep.contentType}`,
      `- Output: ${ep.outputFormat} | Avg Latency: ${ep.latency} | Rate Limit: ${ep.rateLimit}`,
      `- Summary: ${ep.summary}`,
      `- Headers:\n${headerLines.join('\n')}`,
      `- Parameters:\n${paramLines.join('\n')}`,
      `- Example Notes:\n${ep.notes.map((n) => `  - ${n}`).join('\n')}`,
    ].join('\n')
  }

  function buildAiPrompt(scope: AiPromptScope): string {
    const errorLines = ERROR_CODES.map((e) => `- ${e.code} (${e.title}): ${e.desc}`).join('\n')
    const headerBlock = [
      `You are integrating the Cheap Voices API (v1.0) into my project.`,
      ``,
      `## Core Connection Info`,
      `- Base URL (REST): ${BASE_URL}`,
      `- Base URL (WebSocket): ${BASE_URL.replace(/^https:/, 'wss:')}`,
      `- Authentication: Authorization: Bearer YOUR_API_KEY (unified key works for both TTS and STT)`,
      `- Docs Reference: https://cheapvoices.com/#docs`,
      ``,
    ]

    if (scope === 'endpoint') {
      return [
        ...headerBlock,
        `## Target Endpoint`,
        formatEndpointForPrompt(activeDoc, engine.toUpperCase()),
        ``,
        `## Reference cURL`,
        '```bash',
        activeDoc.snippets.curl,
        '```',
        ``,
        `## Error Handling`,
        errorLines,
        ``,
        `Please write clean, production-ready integration code with proper error handling and environment variable loading for the API key.`,
      ].join('\n')
    }

    const sections: string[] = []
    if (scope === 'tts' || scope === 'all') {
      sections.push(`## Text-to-Speech (TTS) Endpoints`)
      for (const ep of TTS_ENDPOINTS) {
        sections.push(formatEndpointForPrompt(ep, 'TTS'))
        sections.push('')
      }
    }
    if (scope === 'stt' || scope === 'all') {
      sections.push(`## Speech-to-Text (STT) Endpoints`)
      for (const ep of STT_ENDPOINTS) {
        sections.push(formatEndpointForPrompt(ep, 'STT'))
        sections.push('')
      }
    }

    return [
      ...headerBlock,
      ...sections,
      `## Standard Error Codes`,
      errorLines,
      ``,
      `Please integrate the endpoints above cleanly using my project's language/framework, read the API key from an environment variable (e.g. CHEAP_VOICES_API_KEY), and handle errors & streaming gracefully.`,
    ].join('\n')
  }

  const aiPromptText = $derived(buildAiPrompt(aiPromptScope))

  const aiPromptEstTokens = $derived(Math.ceil(aiPromptText.length / 4))

  function switchEngine(next: Engine) {
    engine = next
    selectedId = next === 'tts' ? TTS_ENDPOINTS[0].id : STT_ENDPOINTS[0].id
    mobileSidebarOpen = false
  }

  function copyText(text: string, key: string) {
    navigator.clipboard?.writeText(text).catch(() => {})
    copiedKey = key
    setTimeout(() => {
      if (copiedKey === key) copiedKey = ''
    }, 1800)
  }

  function methodBadgeCls(method: EndpointDoc['method']) {
    if (method === 'GET') {
      return isLight
        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
        : 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
    }
    if (method === 'WSS') {
      return isLight
        ? 'border-sky-300 bg-sky-50 text-sky-700'
        : 'border-sky-400/35 bg-sky-500/15 text-sky-300'
    }
    return isLight
      ? 'border-zinc-900 bg-zinc-900 text-white'
      : 'border-white/25 bg-gradient-to-br from-[#fafafa] via-[#e4e4e7] to-[#b4b4bd] text-[#111]'
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape' && mobileSidebarOpen) mobileSidebarOpen = false
  }}
/>

<div class="min-h-screen w-full overflow-x-clip flex flex-col {isLight ? 'bg-[#f4f4f5] text-zinc-900' : 'bg-[#070708] text-zinc-100'}">
  <!-- ══════════ TOP NAVBAR (Mascot Black/Charcoal Hair Theme) ══════════ -->
  <header
    class="sticky top-0 z-30 w-full border-b backdrop-blur-xl {isLight
      ? 'border-zinc-300/80 bg-white/85'
      : 'border-white/10 bg-[#0b0b0d]/85'}"
  >
    <div class="mx-auto flex max-w-[1440px] items-center justify-between gap-2 sm:gap-4 px-3 py-3 sm:px-6 sm:py-3.5">
      <div class="flex min-w-0 items-center gap-2 sm:gap-3">
        <button
          type="button"
          onclick={() => (mobileSidebarOpen = !mobileSidebarOpen)}
          aria-label="Toggle docs menu"
          aria-expanded={mobileSidebarOpen}
          class="lg:hidden shrink-0 cursor-pointer rounded-lg border p-2 transition-colors {isLight ? 'border-zinc-300 hover:bg-zinc-100' : 'border-white/15 hover:bg-white/5'}"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        <button type="button" onclick={onBackHome} class="flex min-w-0 cursor-pointer items-center text-left">
          <span class="sm:hidden"><Logo size="sm" subtitle="API Docs" {theme} /></span>
          <span class="hidden sm:inline-flex"><Logo size="md" subtitle="API Docs" {theme} /></span>
        </button>

        <span class="hidden md:inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest {isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-700' : 'border-white/15 bg-white/[0.04] text-zinc-300'}">
          v1.0
        </span>
      </div>

      <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onclick={onBackHome}
          class="hidden md:inline-flex whitespace-nowrap cursor-pointer items-center gap-1.5 rounded-full border px-3 lg:px-3.5 py-1.5 text-xs font-semibold transition-all {isLight ? 'border-zinc-300 text-zinc-700 hover:bg-zinc-100' : 'border-white/15 text-zinc-300 hover:bg-white/10'}"
        >
          {backLabel}
        </button>

        <button
          type="button"
          onclick={onOpenContact}
          class="hidden md:inline-flex whitespace-nowrap cursor-pointer items-center rounded-full border px-3 lg:px-3.5 py-1.5 text-xs font-semibold transition-all {isLight ? 'border-zinc-300 text-zinc-700 hover:bg-zinc-100' : 'border-white/15 text-zinc-300 hover:bg-white/10'}"
        >
          Contact
        </button>

        <button
          type="button"
          onclick={onToggleTheme}
          aria-label="Toggle theme"
          class="whitespace-nowrap cursor-pointer rounded-full border px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-medium transition-all {isLight ? 'border-zinc-300 bg-white hover:bg-zinc-100' : 'border-white/15 bg-white/[0.04] hover:bg-white/10'}"
        >
          {isLight ? 'Dark' : 'Light'}
        </button>

        {#if user}
          <button
            type="button"
            onclick={onOpenDashboard}
            class="api-unlock-btn whitespace-nowrap cursor-pointer rounded-full px-3 sm:px-4 py-1.5 text-[11px] sm:text-xs font-bold transition-all"
          >
            Dashboard
          </button>
        {:else}
          <button
            type="button"
            onclick={() => onOpenAuth('login')}
            class="hidden sm:inline-flex whitespace-nowrap cursor-pointer rounded-full border px-3 lg:px-3.5 py-1.5 text-xs font-semibold transition-all {isLight ? 'border-zinc-300 hover:bg-zinc-100' : 'border-white/15 hover:bg-white/10'}"
          >
            Sign In
          </button>
          <button
            type="button"
            onclick={() => onOpenAuth('register')}
            class="api-unlock-btn whitespace-nowrap cursor-pointer rounded-full px-3 sm:px-4 py-1.5 text-[11px] sm:text-xs font-bold transition-all"
          >
            Get API Key
          </button>
        {/if}
      </div>
    </div>
  </header>

  <!-- ══════════ HERO HEADER (Dark Grey / Black Mascot Hair + Felt Texture + Animated SVG) ══════════ -->
  <section
    class="relative w-full overflow-hidden border-b {isLight
      ? 'border-zinc-300/80 bg-gradient-to-br from-[#f4f4f5] via-[#e4e4e7] to-[#d4d4d8]'
      : 'border-white/10 bg-gradient-to-br from-[#202024] via-[#111113] to-[#050506]'}"
  >
    <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
    <div
      class="pointer-events-none absolute inset-0 {isLight
        ? 'bg-[radial-gradient(ellipse_60%_100%_at_80%_50%,rgba(255,255,255,0.5),transparent_70%)]'
        : 'bg-[radial-gradient(ellipse_60%_100%_at_80%_50%,rgba(255,255,255,0.08),transparent_70%)]'}"
      aria-hidden="true"
    ></div>

    <!-- Animated Vector Illustration on Right (Soundwave -> TTS/STT -> API -> Laptop / Mobile / AI) -->
    <svg
      class="pointer-events-none absolute right-4 xl:right-6 top-1/2 -translate-y-1/2 hidden lg:block h-40 w-[380px] xl:h-44 xl:w-[480px] opacity-85"
      viewBox="0 0 480 168"
      fill="none"
      aria-hidden="true"
    >
      <!-- Subtle blueprint grid arcs around API Hub -->
      <circle cx="290" cy="84" r="56" stroke={isLight ? '#52525b' : '#ffffff'} stroke-opacity="0.14" stroke-dasharray="4 6" class="docs-spin" />
      <circle cx="290" cy="84" r="38" stroke={isLight ? '#52525b' : '#ffffff'} stroke-opacity="0.22" stroke-dasharray="8 4" class="docs-spin-rev" />

      <!-- Flowing connector rails: Equalizer -> TTS/STT -> API -->
      <path d="M18 84 H110 C140 84, 152 48, 184 48 H234" stroke={isLight ? '#3f3f46' : '#e4e4e7'} stroke-opacity="0.45" stroke-width="1.3" stroke-dasharray="4 4" class="docs-dash" />
      <path d="M18 84 H110 C140 84, 152 120, 184 120 H234" stroke={isLight ? '#3f3f46' : '#a1a1aa'} stroke-opacity="0.45" stroke-width="1.3" stroke-dasharray="4 4" class="docs-dash" />
      <path d="M234 48 L290 84 L234 120" stroke={isLight ? '#3f3f46' : '#fafafa'} stroke-opacity="0.4" stroke-width="1.2" />

      <!-- Flowing connector rails: API Hub -> Laptop / Mobile / AI (vertical stack) -->
      <path d="M311 84 C346 84, 358 30, 398 30" stroke={isLight ? '#3f3f46' : '#e4e4e7'} stroke-opacity="0.5" stroke-width="1.3" stroke-dasharray="4 4" class="docs-dash" />
      <path d="M311 84 H398" stroke={isLight ? '#3f3f46' : '#fafafa'} stroke-opacity="0.5" stroke-width="1.3" stroke-dasharray="4 4" class="docs-dash" />
      <path d="M311 84 C346 84, 358 138, 398 138" stroke={isLight ? '#3f3f46' : '#a1a1aa'} stroke-opacity="0.5" stroke-width="1.3" stroke-dasharray="4 4" class="docs-dash" />

      <!-- Live animated equalizer bars -->
      <g transform="translate(24, 66)">
        <rect x="0" y="10" width="4" height="16" rx="2" fill={isLight ? '#18181b' : '#fafafa'} class="docs-eq docs-eq-1" />
        <rect x="10" y="4" width="4" height="28" rx="2" fill={isLight ? '#3f3f46' : '#d4d4d8'} class="docs-eq docs-eq-2" />
        <rect x="20" y="0" width="4" height="36" rx="2" fill={isLight ? '#18181b' : '#fafafa'} class="docs-eq docs-eq-3" />
        <rect x="30" y="7" width="4" height="22" rx="2" fill={isLight ? '#52525b' : '#a1a1aa'} class="docs-eq docs-eq-4" />
        <rect x="40" y="2" width="4" height="32" rx="2" fill={isLight ? '#18181b' : '#e4e4e7'} class="docs-eq docs-eq-2" />
        <rect x="50" y="9" width="4" height="18" rx="2" fill={isLight ? '#52525b' : '#d4d4d8'} class="docs-eq docs-eq-1" />
        <rect x="60" y="12" width="4" height="12" rx="2" fill={isLight ? '#3f3f46' : '#fafafa'} class="docs-eq docs-eq-3" />
      </g>

      <!-- TTS / STT pills -->
      <rect x="172" y="34" width="62" height="26" rx="13" fill={isLight ? '#18181b' : '#09090b'} stroke={isLight ? '#18181b' : 'rgba(255,255,255,0.35)'} />
      <text x="203" y="51" text-anchor="middle" fill="#fafafa" font-size="10" font-family="monospace" font-weight="700">TTS</text>

      <rect x="172" y="106" width="62" height="26" rx="13" fill={isLight ? '#3f3f46' : '#18181b'} stroke={isLight ? '#3f3f46' : 'rgba(255,255,255,0.28)'} />
      <text x="203" y="123" text-anchor="middle" fill="#fafafa" font-size="10" font-family="monospace" font-weight="700">STT</text>

      <!-- Central API Core Hub -->
      <circle cx="290" cy="84" r="21" fill={isLight ? '#18181b' : '#000'} stroke={isLight ? '#18181b' : 'rgba(255,255,255,0.55)'} stroke-width="1.5" />
      <text x="290" y="88" text-anchor="middle" fill="#fafafa" font-size="10" font-family="monospace" font-weight="800">API</text>

      <!-- 1. Laptop Node (top) -->
      <g transform="translate(398, 12)">
        <rect x="0" y="0" width="36" height="36" rx="10" fill={isLight ? '#18181b' : '#0b0b0e'} stroke={isLight ? '#18181b' : 'rgba(255,255,255,0.38)'} stroke-width="1.2" />
        <rect x="9" y="10" width="18" height="12" rx="1.8" stroke="#fafafa" stroke-width="1.4" />
        <line x1="6" y1="25" x2="30" y2="25" stroke="#fafafa" stroke-width="1.4" stroke-linecap="round" />
        <line x1="13" y1="15" x2="23" y2="15" stroke="#a1a1aa" stroke-width="1.2" stroke-linecap="round" />
        <text x="44" y="21" fill={isLight ? '#18181b' : '#e4e4e7'} font-size="9.5" font-family="monospace" font-weight="700">LAPTOP</text>
      </g>

      <!-- 2. Mobile Device Node (middle) -->
      <g transform="translate(398, 66)">
        <rect x="0" y="0" width="36" height="36" rx="10" fill={isLight ? '#27272a' : '#0b0b0e'} stroke={isLight ? '#27272a' : 'rgba(255,255,255,0.38)'} stroke-width="1.2" />
        <rect x="12" y="7" width="12" height="22" rx="2.4" stroke="#fafafa" stroke-width="1.4" />
        <circle cx="18" cy="25.5" r="1" fill="#fafafa" />
        <line x1="15.5" y1="10.5" x2="20.5" y2="10.5" stroke="#a1a1aa" stroke-width="1.2" stroke-linecap="round" />
        <text x="44" y="21" fill={isLight ? '#18181b' : '#e4e4e7'} font-size="9.5" font-family="monospace" font-weight="700">MOBILE</text>
      </g>

      <!-- 3. AI Agent / Robot Node (bottom) -->
      <g transform="translate(398, 120)">
        <rect x="0" y="0" width="36" height="36" rx="10" fill={isLight ? '#18181b' : '#0b0b0e'} stroke={isLight ? '#18181b' : 'rgba(255,255,255,0.38)'} stroke-width="1.2" />
        <!-- Antenna -->
        <line x1="18" y1="7" x2="18" y2="11" stroke="#fafafa" stroke-width="1.3" stroke-linecap="round" />
        <circle cx="18" cy="6.2" r="1.4" fill="#fafafa" />
        <!-- Robot head -->
        <rect x="9.5" y="11" width="17" height="14" rx="3.5" stroke="#fafafa" stroke-width="1.4" />
        <!-- Eyes -->
        <circle cx="14.5" cy="17.5" r="1.5" fill="#fafafa" />
        <circle cx="21.5" cy="17.5" r="1.5" fill="#fafafa" />
        <!-- Side ears -->
        <line x1="7" y1="16" x2="7" y2="20" stroke="#a1a1aa" stroke-width="1.4" stroke-linecap="round" />
        <line x1="29" y1="16" x2="29" y2="20" stroke="#a1a1aa" stroke-width="1.4" stroke-linecap="round" />
        <!-- Mouth line -->
        <line x1="14.5" y1="21.5" x2="21.5" y2="21.5" stroke="#d4d4d8" stroke-width="1.1" stroke-linecap="round" />
        <text x="44" y="21" fill={isLight ? '#18181b' : '#e4e4e7'} font-size="9.5" font-family="monospace" font-weight="700">AI BOT</text>
      </g>

      <!-- Traveling signal pulses: Left -> API Hub -->
      <circle r="2.6" fill={isLight ? '#18181b' : '#ffffff'}>
        <animateMotion dur="2.8s" repeatCount="indefinite" path="M110 84 C140 84, 152 48, 184 48 H234 L290 84" />
      </circle>
      <circle r="2.6" fill={isLight ? '#52525b' : '#d4d4d8'}>
        <animateMotion dur="3.1s" begin="0.8s" repeatCount="indefinite" path="M110 84 C140 84, 152 120, 184 120 H234 L290 84" />
      </circle>

      <!-- Traveling signal pulses: API Hub -> Laptop / Mobile / AI -->
      <circle r="2.4" fill={isLight ? '#18181b' : '#fafafa'}>
        <animateMotion dur="2.2s" begin="0.3s" repeatCount="indefinite" path="M311 84 C346 84, 358 30, 398 30" />
      </circle>
      <circle r="2.4" fill={isLight ? '#3f3f46' : '#ffffff'}>
        <animateMotion dur="1.9s" begin="0.9s" repeatCount="indefinite" path="M311 84 H398" />
      </circle>
      <circle r="2.4" fill={isLight ? '#52525b' : '#d4d4d8'}>
        <animateMotion dur="2.3s" begin="1.4s" repeatCount="indefinite" path="M311 84 C346 84, 358 138, 398 138" />
      </circle>
    </svg>

    <div class="relative z-10 mx-auto max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8">
      <div class="max-w-2xl lg:max-w-lg xl:max-w-2xl">
        <div class="inline-flex items-center gap-2 rounded-lg border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.16em] sm:tracking-[0.18em] {isLight ? 'border-zinc-900 bg-zinc-950 text-white' : 'border-white/20 bg-black text-zinc-100'}">
          <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 animate-pulse"></span>
          Developer Reference • TTS &amp; STT
        </div>
        <h1 class="mt-3 text-2xl sm:text-4xl font-extrabold tracking-tight {isLight ? 'text-zinc-950' : 'text-white'}">
          Cheap Voices API Docs
        </h1>
        <p class="mt-2 text-sm leading-relaxed {isLight ? 'text-zinc-700' : 'text-zinc-300/85'}">
          Explore structured REST &amp; WebSocket endpoints for Text-to-Speech synthesis, real-time streaming, voice cloning, and Speech-to-Text transcription. Connect your live model providers anytime using the same schema.
        </p>

        <!-- Base URL Copy Bar + Quick AI Prompt Button -->
        <div class="mt-4 flex flex-wrap items-center gap-2.5">
          <div class="inline-flex max-w-full min-w-0 flex-wrap items-center gap-2 rounded-xl border px-3 py-1.5 {isLight ? 'border-zinc-300 bg-white/85' : 'border-white/15 bg-black/60'}">
            <span class="shrink-0 font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Base URL</span>
            <code class="min-w-0 break-all sm:break-normal font-mono text-xs font-semibold">{BASE_URL}</code>
            <button
              type="button"
              onclick={() => copyText(BASE_URL, 'base')}
              class="shrink-0 cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold transition-all {isLight ? 'border-zinc-300 hover:bg-zinc-100' : 'border-white/20 hover:bg-white/10'}"
            >
              {copiedKey === 'base' ? 'Copied' : 'Copy'}
            </button>
          </div>

          <a
            href="#sec-ai-prompt"
            onclick={() => (aiPromptScope = 'all')}
            class="inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {isLight
              ? 'border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800'
              : 'border-white/25 bg-white/[0.08] text-white hover:bg-white hover:text-[#111]'}"
          >
            <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
            </svg>
            <span>AI Prompt</span>
          </a>
        </div>
      </div>
    </div>
  </section>

  <!-- ══════════ 3-COLUMN DOCS WORKSPACE ══════════ -->
  <div class="mx-auto flex w-full max-w-[1440px] flex-1 flex-col lg:flex-row">
    <!-- Mobile/Tablet Drawer Backdrop -->
    {#if mobileSidebarOpen}
      <button
        type="button"
        aria-label="Close docs menu"
        onclick={() => (mobileSidebarOpen = false)}
        class="fixed inset-0 z-40 cursor-pointer bg-black/60 backdrop-blur-[2px] lg:hidden"
      ></button>
    {/if}

    <!-- ── LEFT SIDEBAR: Mobile/Tablet Slide-Over Drawer (< lg) + Sticky Column (lg+) ── -->
    <aside
      aria-label="API documentation navigation"
      class="docs-scroll fixed top-0 bottom-0 left-0 z-50 w-[min(288px,86vw)] shrink-0 overflow-y-auto border-r p-5 shadow-2xl transition-transform duration-200 ease-out lg:visible lg:sticky lg:top-16 lg:bottom-auto lg:left-auto lg:z-auto lg:max-h-[calc(100vh-4rem)] lg:w-64 lg:translate-x-0 lg:shadow-none lg:pointer-events-auto {isLight
        ? 'border-zinc-300/80 bg-[#fafafa] lg:bg-white/60'
        : 'border-white/10 bg-[#0b0b0d] lg:bg-[#0b0b0d]/90'} {mobileSidebarOpen
        ? 'visible translate-x-0 pointer-events-auto'
        : 'invisible -translate-x-full pointer-events-none'}"
    >
      <!-- Mobile/Tablet Drawer Header -->
      <div class="mb-5 flex items-center justify-between gap-2 border-b pb-4 lg:hidden {isLight ? 'border-zinc-200' : 'border-white/10'}">
        <Logo size="sm" subtitle="API Docs" {theme} />
        <button
          type="button"
          onclick={() => (mobileSidebarOpen = false)}
          aria-label="Close docs menu"
          class="shrink-0 cursor-pointer rounded-lg border p-1.5 transition-colors {isLight ? 'border-zinc-300 hover:bg-zinc-200/70' : 'border-white/15 hover:bg-white/10'}"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      <p class="text-[10px] font-mono font-bold uppercase tracking-[0.2em] opacity-55">API Engines</p>

      <!-- Main Engine Switch Tabs (TTS / STT) -->
      <div class="mt-2.5 flex flex-col gap-1.5">
        <button
          type="button"
          onclick={() => switchEngine('tts')}
          class="flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition-all {engine === 'tts'
            ? 'bg-gradient-to-br from-[#fafafa] via-[#e4e4e7] to-[#b4b4bd] text-[#111114] border-white/60 font-bold shadow-[0_6px_20px_rgba(255,255,255,0.12)]'
            : isLight
              ? 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 font-semibold'
              : 'border-white/10 bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07] font-semibold'}"
        >
          <span class="flex items-center gap-2.5">
            <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
            <span>TTS API</span>
          </span>
          <span class="font-mono text-[10px] opacity-70">{TTS_ENDPOINTS.length}</span>
        </button>

        <button
          type="button"
          onclick={() => switchEngine('stt')}
          class="flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition-all {engine === 'stt'
            ? 'bg-gradient-to-br from-[#fafafa] via-[#e4e4e7] to-[#b4b4bd] text-[#111114] border-white/60 font-bold shadow-[0_6px_20px_rgba(255,255,255,0.12)]'
            : isLight
              ? 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 font-semibold'
              : 'border-white/10 bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07] font-semibold'}"
        >
          <span class="flex items-center gap-2.5">
            <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8" />
            </svg>
            <span>STT API</span>
          </span>
          <span class="font-mono text-[10px] opacity-70">{STT_ENDPOINTS.length}</span>
        </button>
      </div>

      <!-- Grouped Category-wise Endpoint List for Active Engine -->
      <div class="mt-6 space-y-5">
        {#each activeGroups as grp (grp.group)}
          <div>
            <p class="text-[10px] font-mono font-bold uppercase tracking-[0.2em] opacity-55">
              {grp.group}
            </p>
            <nav class="mt-2 flex flex-col gap-1">
              {#each grp.items as ep (ep.id)}
                <button
                  type="button"
                  onclick={() => { selectedId = ep.id; mobileSidebarOpen = false }}
                  class="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-all {activeDoc.id === ep.id
                    ? isLight
                      ? 'bg-zinc-900 text-white font-bold'
                      : 'bg-white/12 text-white font-bold border border-white/15'
                    : isLight
                      ? 'text-zinc-700 hover:bg-zinc-200/70'
                      : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-100'}"
                >
                  <span class="truncate">{ep.category}</span>
                  <span class="shrink-0 font-mono text-[9px] font-bold opacity-75">{ep.method}</span>
                </button>
              {/each}
            </nav>
          </div>
        {/each}
      </div>

      <!-- Auth Quick Card -->
      <div class="mt-6 rounded-2xl border p-4 {isLight ? 'border-zinc-300 bg-zinc-100/80' : 'border-white/10 bg-black/50'}">
        <p class="text-[10px] font-mono font-bold uppercase tracking-widest opacity-60">Authentication</p>
        <p class="mt-1.5 text-[11px] leading-relaxed opacity-75">
          Pass your secret key on every request using <code class="font-mono font-semibold">Bearer sk_live_...</code>
        </p>
        <button
          type="button"
          onclick={() => {
            mobileSidebarOpen = false
            if (onManageKeys) onManageKeys()
            else if (user) onOpenDashboard()
            else onOpenAuth('login')
          }}
          class="mt-3 w-full cursor-pointer rounded-lg border px-3 py-1.5 text-[11px] font-bold transition-all {isLight ? 'border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800' : 'border-white/20 bg-white/[0.06] text-white hover:bg-white/[0.12]'}"
        >
          Manage API Keys →
        </button>
      </div>

      <!-- Mobile/Tablet Navigation Links (hidden when shown in top header) -->
      <div class="mt-5 flex flex-col gap-2 border-t pt-4 md:hidden {isLight ? 'border-zinc-200' : 'border-white/10'}">
        <button
          type="button"
          onclick={() => { mobileSidebarOpen = false; onBackHome() }}
          class="w-full cursor-pointer rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-all {isLight ? 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100' : 'border-white/15 bg-white/[0.03] text-zinc-200 hover:bg-white/10'}"
        >
          {backLabel}
        </button>
        <button
          type="button"
          onclick={() => { mobileSidebarOpen = false; onOpenContact() }}
          class="w-full cursor-pointer rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-all {isLight ? 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100' : 'border-white/15 bg-white/[0.03] text-zinc-200 hover:bg-white/10'}"
        >
          Contact Support
        </button>
        {#if !user}
          <button
            type="button"
            onclick={() => { mobileSidebarOpen = false; onOpenAuth('login') }}
            class="sm:hidden w-full cursor-pointer rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-all {isLight ? 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100' : 'border-white/15 bg-white/[0.03] text-zinc-200 hover:bg-white/10'}"
          >
            Sign In
          </button>
        {/if}
      </div>
    </aside>

    <!-- ── CENTER: Category Tabs + Active Endpoint Documentation ── -->
    <main class="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
      <!-- Horizontal Category-Wise Tabs Bar inside Active Engine -->
      <div class="flex flex-wrap items-center gap-2 border-b pb-4 {isLight ? 'border-zinc-300' : 'border-white/10'}">
        <span class="mr-1 font-mono text-[10px] font-bold uppercase tracking-[0.18em] opacity-55">
          {engine === 'tts' ? 'TTS:' : 'STT:'}
        </span>
        {#each endpoints as ep (ep.id)}
          <button
            type="button"
            onclick={() => (selectedId = ep.id)}
            class="whitespace-nowrap cursor-pointer rounded-full border px-3 sm:px-4 py-1.5 text-xs font-bold transition-all {activeDoc.id === ep.id
              ? 'bg-gradient-to-br from-[#fafafa] via-[#e4e4e7] to-[#b4b4bd] text-[#111] border-white/60 shadow-sm'
              : isLight
                ? 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100'
                : 'border-white/12 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'}"
          >
            {ep.label}
          </button>
        {/each}
      </div>

      <!-- Endpoint Overview Section -->
      <section id="sec-overview" class="mt-6">
        <div
          class="relative overflow-hidden rounded-2xl sm:rounded-3xl border p-4 sm:p-6 {isLight
            ? 'border-zinc-300 bg-white shadow-sm'
            : 'border-white/12 bg-gradient-to-br from-[#1b1b1f] via-[#101012] to-[#08080a] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
          <div class="relative z-10">
            <div class="flex flex-wrap items-center gap-2 sm:gap-2.5">
              <span class="shrink-0 rounded-md border px-2.5 py-1 font-mono text-[11px] font-extrabold uppercase tracking-wider {methodBadgeCls(activeDoc.method)}">
                {activeDoc.method}
              </span>
              <code class="max-w-full break-all sm:break-normal rounded-md border px-2.5 sm:px-3 py-1 font-mono text-xs font-semibold {isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-900' : 'border-white/15 bg-black/60 text-zinc-100'}">
                {activeDoc.path}
              </code>
              <button
                type="button"
                onclick={() => copyText(`${BASE_URL}${activeDoc.path}`, 'endpoint')}
                class="shrink-0 cursor-pointer rounded-md border px-2.5 py-1 font-mono text-[10px] font-bold transition-all {isLight ? 'border-zinc-300 hover:bg-zinc-100' : 'border-white/15 bg-white/[0.04] hover:bg-white/10'}"
              >
                {copiedKey === 'endpoint' ? 'Copied' : 'Copy URL'}
              </button>
            </div>

            <h2 class="mt-4 text-xl sm:text-2xl font-extrabold tracking-tight">
              {activeDoc.title}
            </h2>
            <p class="mt-2 max-w-3xl text-sm leading-relaxed opacity-75">
              {activeDoc.summary}
            </p>

            <!-- Compact Specs Strip (visible below xl when right summary sidebar is hidden) -->
            <div class="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 border-t pt-4 text-[11px] xl:hidden {isLight ? 'border-zinc-200' : 'border-white/10'}">
              <div class="min-w-0 rounded-lg border px-2.5 py-2 {isLight ? 'border-zinc-200 bg-zinc-50' : 'border-white/10 bg-black/40'}">
                <p class="font-mono text-[9px] uppercase tracking-wider opacity-55">Input</p>
                <p class="mt-0.5 truncate font-mono font-semibold">{activeDoc.contentType}</p>
              </div>
              <div class="min-w-0 rounded-lg border px-2.5 py-2 {isLight ? 'border-zinc-200 bg-zinc-50' : 'border-white/10 bg-black/40'}">
                <p class="font-mono text-[9px] uppercase tracking-wider opacity-55">Output</p>
                <p class="mt-0.5 truncate font-mono font-semibold">{activeDoc.outputFormat}</p>
              </div>
              <div class="min-w-0 rounded-lg border px-2.5 py-2 {isLight ? 'border-zinc-200 bg-zinc-50' : 'border-white/10 bg-black/40'}">
                <p class="font-mono text-[9px] uppercase tracking-wider opacity-55">Avg Latency</p>
                <p class="mt-0.5 truncate font-mono font-bold text-emerald-400">{activeDoc.latency}</p>
              </div>
              <div class="min-w-0 rounded-lg border px-2.5 py-2 {isLight ? 'border-zinc-200 bg-zinc-50' : 'border-white/10 bg-black/40'}">
                <p class="font-mono text-[9px] uppercase tracking-wider opacity-55">Rate Limit</p>
                <p class="mt-0.5 truncate font-mono font-semibold">{activeDoc.rateLimit}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Headers Section -->
      <section id="sec-headers" class="mt-7">
        <h3 class="text-sm font-bold uppercase tracking-wider opacity-85">Request Headers</h3>
        <div class="docs-scroll mt-3 w-full max-w-full overflow-x-auto rounded-2xl border {isLight ? 'border-zinc-300 bg-white' : 'border-white/10 bg-[#0d0d10]'}">
          <table class="w-full min-w-[460px] text-left text-xs">
            <thead class="border-b font-mono text-[10px] uppercase tracking-wider opacity-60 {isLight ? 'border-zinc-200 bg-zinc-100' : 'border-white/10 bg-white/[0.03]'}">
              <tr>
                <th class="px-4 py-2.5 whitespace-nowrap">Header</th>
                <th class="px-4 py-2.5 whitespace-nowrap">Value</th>
                <th class="px-4 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody class="divide-y {isLight ? 'divide-zinc-200' : 'divide-white/5'}">
              {#each activeDoc.headers as h}
                <tr>
                  <td class="px-4 py-3 align-top font-mono font-bold whitespace-nowrap">{h.key}</td>
                  <td class="px-4 py-3 align-top font-mono opacity-80 whitespace-nowrap">{h.value}</td>
                  <td class="px-4 py-3 align-top opacity-65">{h.note}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </section>

      <!-- Parameters Section -->
      <section id="sec-params" class="mt-7">
        <h3 class="text-sm font-bold uppercase tracking-wider opacity-85">Parameters</h3>
        <div class="docs-scroll mt-3 w-full max-w-full overflow-x-auto rounded-2xl border {isLight ? 'border-zinc-300 bg-white' : 'border-white/10 bg-[#0d0d10]'}">
          <table class="w-full min-w-[560px] text-left text-xs">
            <thead class="border-b font-mono text-[10px] uppercase tracking-wider opacity-60 {isLight ? 'border-zinc-200 bg-zinc-100' : 'border-white/10 bg-white/[0.03]'}">
              <tr>
                <th class="px-4 py-2.5 whitespace-nowrap">Name</th>
                <th class="px-4 py-2.5 whitespace-nowrap">Type</th>
                <th class="px-4 py-2.5 whitespace-nowrap">Default</th>
                <th class="px-4 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody class="divide-y {isLight ? 'divide-zinc-200' : 'divide-white/5'}">
              {#each activeDoc.params as p}
                <tr>
                  <td class="px-4 py-3 align-top whitespace-nowrap">
                    <span class="font-mono font-bold">{p.name}</span>
                    {#if p.required}
                      <span class="ml-1.5 rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-white dark:bg-white/15 dark:text-zinc-100">req</span>
                    {/if}
                  </td>
                  <td class="px-4 py-3 align-top font-mono opacity-75 whitespace-nowrap">{p.type}</td>
                  <td class="px-4 py-3 align-top font-mono opacity-65 whitespace-nowrap">{p.defaultVal}</td>
                  <td class="px-4 py-3 align-top opacity-80">{p.desc}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </section>

      <!-- Code Example Section -->
      <section id="sec-code" class="mt-7">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-bold uppercase tracking-wider opacity-85">Code Example</h3>
          <div class="docs-scroll flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border p-1 {isLight ? 'border-zinc-300 bg-white' : 'border-white/12 bg-black/50'}">
            {#each (['curl', 'js', 'python'] as CodeLang[]) as lang}
              <button
                type="button"
                onclick={() => (codeLang = lang)}
                class="shrink-0 whitespace-nowrap cursor-pointer rounded-lg px-2.5 sm:px-3 py-1 font-mono text-[10px] sm:text-[11px] font-bold uppercase transition-all {codeLang === lang
                  ? isLight
                    ? 'bg-zinc-900 text-white'
                    : 'bg-white/15 text-white'
                  : 'opacity-60 hover:opacity-100'}"
              >
                {lang === 'js' ? 'JavaScript' : lang}
              </button>
            {/each}
          </div>
        </div>

        <div class="mt-3 min-w-0 max-w-full overflow-hidden rounded-2xl border border-white/12 bg-[#09090b] text-zinc-100">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 sm:px-4 py-2.5">
            <span class="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              {codeLang === 'curl' ? 'cURL' : codeLang === 'js' ? 'Fetch / Node.js' : 'Python requests'}
            </span>
            <button
              type="button"
              onclick={() => copyText(activeDoc.snippets[codeLang], 'code')}
              class="shrink-0 cursor-pointer rounded-md border border-white/20 bg-white/[0.06] px-2.5 py-0.5 font-mono text-[10px] font-bold text-white hover:bg-white/[0.14]"
            >
              {copiedKey === 'code' ? 'Copied' : 'Copy Code'}
            </button>
          </div>
          <pre class="docs-scroll overflow-x-auto p-3 sm:p-4 font-mono text-[11px] sm:text-xs leading-relaxed text-zinc-200"><code>{activeDoc.snippets[codeLang]}</code></pre>
        </div>
      </section>

      <!-- Response Example Section -->
      <section id="sec-response" class="mt-7">
        <h3 class="text-sm font-bold uppercase tracking-wider opacity-85">Response</h3>
        <div class="mt-3 min-w-0 max-w-full overflow-hidden rounded-2xl border border-white/12 bg-[#09090b] text-zinc-100">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 sm:px-4 py-2.5">
            <span class="inline-flex min-w-0 items-center gap-2 font-mono text-[10px] font-semibold text-emerald-300">
              <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"></span>
              <span class="break-words">{activeDoc.responseTitle}</span>
            </span>
            <button
              type="button"
              onclick={() => copyText(activeDoc.responseCode, 'resp')}
              class="shrink-0 cursor-pointer rounded-md border border-white/20 bg-white/[0.06] px-2.5 py-0.5 font-mono text-[10px] font-bold text-white hover:bg-white/[0.14]"
            >
              {copiedKey === 'resp' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre class="docs-scroll overflow-x-auto p-3 sm:p-4 font-mono text-[11px] sm:text-xs leading-relaxed text-zinc-200"><code>{activeDoc.responseCode}</code></pre>
        </div>
      </section>

      <!-- Implementation Notes -->
      <section class="mt-6 rounded-2xl border p-4 {isLight ? 'border-zinc-300 bg-zinc-100/80' : 'border-white/10 bg-white/[0.03]'}">
        <p class="text-[10px] font-mono font-bold uppercase tracking-widest opacity-60">Notes</p>
        <ul class="mt-2 space-y-1.5 text-xs opacity-80">
          {#each activeDoc.notes as note}
            <li class="flex items-start gap-2">
              <span class="mt-1.5 h-1 w-1 shrink-0 rounded-full {isLight ? 'bg-zinc-900' : 'bg-zinc-300'}"></span>
              <span>{note}</span>
            </li>
          {/each}
        </ul>
      </section>

      <!-- Error Codes Section -->
      <section id="sec-errors" class="mt-7">
        <h3 class="text-sm font-bold uppercase tracking-wider opacity-85">Error Codes</h3>
        <div class="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {#each ERROR_CODES as err}
            <div class="rounded-xl border p-3.5 {isLight ? 'border-zinc-300 bg-white' : 'border-white/10 bg-[#0d0d10]'}">
              <div class="flex items-center gap-2">
                <span class="rounded border px-2 py-0.5 font-mono text-[10px] font-extrabold {isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-900' : 'border-white/15 bg-white/[0.06] text-zinc-100'}">
                  {err.code}
                </span>
                <span class="text-xs font-bold">{err.title}</span>
              </div>
              <p class="mt-1.5 text-[11px] opacity-65">{err.desc}</p>
            </div>
          {/each}
        </div>
      </section>

      <!-- AI Integration Prompt Section (Base URL + Links + Endpoints + Error Codes) -->
      <section id="sec-ai-prompt" class="mt-8 pb-8">
        <div
          class="relative overflow-hidden rounded-2xl sm:rounded-3xl border p-4 sm:p-6 {isLight
            ? 'border-zinc-300 bg-gradient-to-br from-[#fafafc] via-[#f0f0f4] to-[#e7e7ee] shadow-sm'
            : 'border-white/15 bg-gradient-to-br from-[#202024] via-[#111113] to-[#070708] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
          <div
            class="pointer-events-none absolute inset-x-10 top-0 h-px {isLight
              ? 'bg-gradient-to-r from-transparent via-white to-transparent'
              : 'bg-gradient-to-r from-transparent via-white/35 to-transparent'}"
            aria-hidden="true"
          ></div>

          <div class="relative z-10 flex flex-col sm:flex-row sm:flex-wrap sm:items-start sm:justify-between gap-3">
            <div class="flex min-w-0 items-start gap-3">
              <span
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {isLight
                  ? 'border-zinc-300 bg-white text-zinc-900 shadow-sm'
                  : 'border-white/15 bg-black/70 text-[#fda4af] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'}"
              >
                <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
                  <path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z" />
                </svg>
              </span>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="text-base font-extrabold tracking-tight">AI Integration Prompt</h3>
                  <span class="rounded-md border px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-300 bg-white text-zinc-700' : 'border-white/15 bg-black/60 text-zinc-300'}">
                    ~{aiPromptEstTokens} tokens
                  </span>
                </div>
                <p class="mt-0.5 text-xs opacity-65">
                  Copy this structured prompt into ChatGPT, Claude, Cursor, or Copilot — includes Base URL, links, headers, endpoints, params &amp; error codes.
                </p>
              </div>
            </div>

            <button
              type="button"
              onclick={() => copyText(aiPromptText, 'ai-prompt')}
              class="api-unlock-btn w-full sm:w-auto shrink-0 cursor-pointer rounded-full px-5 py-2 text-center font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all hover:-translate-y-0.5"
            >
              {copiedKey === 'ai-prompt' ? 'Copied Prompt ✓' : 'Copy AI Prompt'}
            </button>
          </div>

          <!-- Scope Selector Tabs -->
          <div class="relative z-10 mt-4 flex flex-wrap items-center justify-between gap-2">
            <div class="flex w-full sm:w-auto sm:inline-flex flex-wrap items-center gap-1 rounded-xl border p-1 {isLight ? 'border-zinc-300 bg-white/85' : 'border-white/12 bg-black/60'}">
              {#each [
                { id: 'all', label: 'Full API (TTS + STT)' },
                { id: 'tts', label: 'All TTS (4)' },
                { id: 'stt', label: 'All STT (4)' },
                { id: 'endpoint', label: 'This Endpoint' },
              ] as sc (sc.id)}
                <button
                  type="button"
                  onclick={() => (aiPromptScope = sc.id as AiPromptScope)}
                  class="whitespace-nowrap cursor-pointer rounded-lg px-2.5 sm:px-3 py-1.5 font-mono text-[10px] sm:text-[10.5px] font-bold transition-all {aiPromptScope === sc.id
                    ? isLight
                      ? 'bg-zinc-900 text-white'
                      : 'bg-gradient-to-br from-[#fafafa] to-[#c4c4cc] text-[#111]'
                    : 'opacity-65 hover:opacity-100'}"
                >
                  {sc.label}
                </button>
              {/each}
            </div>

            <button
              type="button"
              onclick={() => (aiPromptExpanded = !aiPromptExpanded)}
              class="cursor-pointer rounded-lg border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {isLight
                ? 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100'
                : 'border-white/15 bg-white/[0.04] text-zinc-300 hover:bg-white/10'}"
            >
              {aiPromptExpanded ? 'Collapse ▲' : 'Expand Full ▼'}
            </button>
          </div>

          <!-- Prompt Preview Box -->
          <div class="relative z-10 mt-3 min-w-0 max-w-full overflow-hidden rounded-2xl border border-white/12 bg-[#09090b] text-zinc-200">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 sm:px-4 py-2 font-mono text-[10px] text-zinc-400">
              <span class="min-w-0 break-all sm:break-normal">{BASE_URL} • {aiPromptScope === 'all' ? '8 endpoints' : aiPromptScope === 'endpoint' ? activeDoc.path : `${aiPromptScope.toUpperCase()} · 4 endpoints`}</span>
              <span class="shrink-0">{aiPromptText.length} chars</span>
            </div>
            <pre
              class="docs-scroll overflow-auto p-3 sm:p-4 font-mono text-[11px] sm:text-[11.5px] leading-relaxed text-zinc-200 transition-all {aiPromptExpanded ? 'max-h-[560px]' : 'max-h-[220px]'}"
            ><code>{aiPromptText}</code></pre>
          </div>
        </div>
      </section>
    </main>

    <!-- ── RIGHT SIDEBAR: Active API Summary Labels + On This Page ── -->
    <aside
      class="hidden xl:block w-72 shrink-0 border-l p-5 {isLight
        ? 'border-zinc-300/80 bg-white/50'
        : 'border-white/10 bg-[#0b0b0d]/70'}"
    >
      <div class="sticky top-24 flex flex-col gap-5">
        <!-- Active API Summary Card -->
        <div
          class="relative overflow-hidden rounded-2xl border p-4 {isLight
            ? 'border-zinc-300 bg-white'
            : 'border-white/15 bg-gradient-to-br from-[#1f1f23] via-[#101012] to-[#08080a]'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-35" aria-hidden="true"></div>
          <div class="relative z-10">
            <p class="text-[10px] font-mono font-bold uppercase tracking-[0.2em] opacity-55">Viewing Summary</p>
            <div class="mt-2 flex items-center gap-2">
              <span class="rounded-md border px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase {methodBadgeCls(activeDoc.method)}">
                {activeDoc.method}
              </span>
              <span class="text-xs font-bold uppercase tracking-wide opacity-80">
                {engine.toUpperCase()} • {activeDoc.category}
              </span>
            </div>
            <p class="mt-2 text-sm font-bold leading-snug">{activeDoc.title}</p>

            <div class="mt-4 space-y-2 border-t pt-3 text-[11px] {isLight ? 'border-zinc-200' : 'border-white/10'}">
              <div class="flex items-center justify-between gap-2">
                <span class="opacity-60">Endpoint</span>
                <code class="truncate font-mono font-semibold">{activeDoc.path}</code>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="opacity-60">Input</span>
                <span class="font-mono font-medium truncate">{activeDoc.contentType}</span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="opacity-60">Output</span>
                <span class="font-mono font-medium truncate">{activeDoc.outputFormat}</span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="opacity-60">Avg Latency</span>
                <span class="font-mono font-bold text-emerald-400">{activeDoc.latency}</span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="opacity-60">Rate Limit</span>
                <span class="font-mono font-medium">{activeDoc.rateLimit}</span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="opacity-60">Status</span>
                <span class="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-emerald-300">
                  Spec Ready
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- On This Page Anchors -->
        <div class="px-1">
          <p class="text-[10px] font-mono font-bold uppercase tracking-[0.2em] opacity-55">On This Page</p>
          <ul class="mt-2.5 space-y-1.5 border-l pl-3 text-xs {isLight ? 'border-zinc-300' : 'border-white/15'}">
            <li><a href="#sec-overview" class="block opacity-75 hover:opacity-100 transition-opacity">Overview</a></li>
            <li><a href="#sec-headers" class="block opacity-75 hover:opacity-100 transition-opacity">Request Headers</a></li>
            <li><a href="#sec-params" class="block opacity-75 hover:opacity-100 transition-opacity">Parameters ({activeDoc.params.length})</a></li>
            <li><a href="#sec-code" class="block opacity-75 hover:opacity-100 transition-opacity">Code Examples</a></li>
            <li><a href="#sec-response" class="block opacity-75 hover:opacity-100 transition-opacity">Response Format</a></li>
            <li><a href="#sec-errors" class="block opacity-75 hover:opacity-100 transition-opacity">Error Codes</a></li>
            <li><a href="#sec-ai-prompt" class="block opacity-75 hover:opacity-100 transition-opacity">AI Prompt</a></li>
          </ul>
        </div>

        <!-- Quick AI Prompt Copy Card -->
        <div
          class="relative overflow-hidden rounded-2xl border p-4 {isLight
            ? 'border-zinc-300 bg-white'
            : 'border-white/12 bg-gradient-to-br from-[#1f1f23] via-[#101012] to-[#08080a]'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-30" aria-hidden="true"></div>
          <div class="relative z-10">
            <p class="text-[10px] font-mono font-bold uppercase tracking-[0.2em] opacity-55">For AI Assistants</p>
            <p class="mt-1.5 text-[11px] leading-relaxed opacity-75">
              Copy Base URL, links &amp; all {engine.toUpperCase()} endpoints as a ready-to-paste prompt.
            </p>
            <button
              type="button"
              onclick={() => { aiPromptScope = 'all'; copyText(buildAiPrompt('all'), 'ai-prompt-side') }}
              class="mt-3 w-full cursor-pointer rounded-xl border px-3 py-2 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {isLight
                ? 'border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800'
                : 'border-white/25 bg-white/[0.08] text-white hover:bg-white hover:text-[#111]'}"
            >
              {copiedKey === 'ai-prompt-side' ? 'Copied Full Prompt ✓' : 'Copy Full AI Prompt'}
            </button>
          </div>
        </div>

        <!-- Quick Switch & Support -->
        <div class="flex flex-col gap-2 px-1">
          <button
            type="button"
            onclick={() => switchEngine(engine === 'tts' ? 'stt' : 'tts')}
            class="cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-bold transition-all {isLight ? 'border-zinc-300 bg-white hover:bg-zinc-100' : 'border-white/15 bg-white/[0.04] hover:bg-white/[0.09]'}"
          >
            Switch to {engine === 'tts' ? 'STT' : 'TTS'} APIs →
          </button>
          <button
            type="button"
            onclick={onOpenContact}
            class="cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-semibold opacity-80 hover:opacity-100 transition-all {isLight ? 'border-zinc-300 hover:bg-zinc-100' : 'border-white/10 hover:bg-white/5'}"
          >
            Need API help? Chat Support
          </button>
        </div>
      </div>
    </aside>
  </div>
</div>

<style>
  @keyframes docs-spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
  @keyframes docs-dash {
    to { stroke-dashoffset: -24; }
  }
  @keyframes docs-eq {
    0%, 100% { transform: scaleY(0.45); }
    50% { transform: scaleY(1); }
  }
  .docs-spin {
    transform-origin: 290px 84px;
    animation: docs-spin 22s linear infinite;
  }
  .docs-spin-rev {
    transform-origin: 290px 84px;
    animation: docs-spin 16s linear infinite reverse;
  }
  .docs-dash {
    animation: docs-dash 2.2s linear infinite;
  }
  .docs-eq {
    transform-box: fill-box;
    transform-origin: center;
  }
  .docs-eq-1 { animation: docs-eq 1.1s ease-in-out infinite; }
  .docs-eq-2 { animation: docs-eq 0.9s ease-in-out infinite 0.15s; }
  .docs-eq-3 { animation: docs-eq 1.3s ease-in-out infinite 0.3s; }
  .docs-eq-4 { animation: docs-eq 0.85s ease-in-out infinite 0.45s; }

  /* Theme-matched sleek scrollbars */
  .docs-scroll {
    scrollbar-width: thin;
    scrollbar-color: rgba(161, 161, 170, 0.32) transparent;
  }
  .docs-scroll::-webkit-scrollbar {
    width: 7px;
    height: 7px;
  }
  .docs-scroll::-webkit-scrollbar-track {
    background: transparent;
  }
  .docs-scroll::-webkit-scrollbar-thumb {
    background: rgba(161, 161, 170, 0.28);
    border-radius: 999px;
    border: 2px solid transparent;
    background-clip: content-box;
  }
  .docs-scroll::-webkit-scrollbar-thumb:hover {
    background: rgba(212, 212, 216, 0.55);
    background-clip: content-box;
  }
  .docs-scroll::-webkit-scrollbar-corner {
    background: transparent;
  }
</style>
