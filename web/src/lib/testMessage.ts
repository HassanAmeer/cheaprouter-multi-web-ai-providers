export const DEFAULT_TEST_BUTTON_MESSAGE = 'how are you'
export const TEST_BUTTON_MESSAGE_STORAGE_KEY = 'cheaprouter_default_test_button_message'

export function getDefaultTestButtonMessage(): string {
  if (typeof localStorage === 'undefined') return DEFAULT_TEST_BUTTON_MESSAGE
  try {
    const saved = localStorage.getItem(TEST_BUTTON_MESSAGE_STORAGE_KEY)
    if (saved && saved.trim()) return saved.trim()
  } catch {
    // ignore storage errors
  }
  return DEFAULT_TEST_BUTTON_MESSAGE
}

export function setDefaultTestButtonMessage(message: string): string {
  const next = message.trim() || DEFAULT_TEST_BUTTON_MESSAGE
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(TEST_BUTTON_MESSAGE_STORAGE_KEY, next)
    } catch {
      // ignore storage errors
    }
  }
  return next
}
