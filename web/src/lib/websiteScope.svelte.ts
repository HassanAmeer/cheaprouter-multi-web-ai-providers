import { api, type ResellerUser } from '../api/client'

// Global reactive state for website scoping across the entire dashboard
let selectedWebsiteId = $state<string>('all')
let websites = $state<ResellerUser[]>([])
let isLoading = $state(false)
let isAddModalOpen = $state(false)

export function getWebsiteScope() {
  return {
    get selectedWebsiteId(): string {
      return selectedWebsiteId
    },
    set selectedWebsiteId(id: string) {
      selectedWebsiteId = id
      if (typeof window !== 'undefined') {
        localStorage.setItem('cheaprouter_selected_website', id)
      }
    },
    get websites(): ResellerUser[] {
      return websites
    },
    get activeWebsite(): ResellerUser | null {
      if (selectedWebsiteId === 'all') return null
      return websites.find((w) => w.id === selectedWebsiteId) || null
    },
    get isLoading(): boolean {
      return isLoading
    },
    get isAddModalOpen(): boolean {
      return isAddModalOpen
    },
    set isAddModalOpen(val: boolean) {
      isAddModalOpen = val
    },
    async loadWebsites() {
      isLoading = true
      try {
        const res = await api.getResellerUsers()
        const allRows = res.users || []
        // Projects are website/domain rows (userEmail has no '@'); end-users have '@' in userEmail
        websites = allRows.filter((u) => !u.userEmail || !u.userEmail.includes('@'))
        // Restore from localStorage if valid
        if (typeof window !== 'undefined') {
          const stored = localStorage.getItem('cheaprouter_selected_website')
          if (stored && (stored === 'all' || websites.some((w) => w.id === stored))) {
            selectedWebsiteId = stored
          }
        }
      } catch (err) {
        console.error('Failed to load websites:', err)
      } finally {
        isLoading = false
      }
    },
    async removeWebsite(id: string) {
      await api.deleteResellerUser(id)
      websites = websites.filter((w) => w.id !== id)
      if (selectedWebsiteId === id) {
        selectedWebsiteId = 'all'
        if (typeof window !== 'undefined') {
          localStorage.setItem('cheaprouter_selected_website', 'all')
        }
      }
    },
    isModelAllowed(modelId: string): boolean {
      if (selectedWebsiteId === 'all') return true
      const active = websites.find((w) => w.id === selectedWebsiteId)
      let allowedModels = ''
      try {
        if (active?.planSetup) {
          const parsed = (typeof active.planSetup === 'string' ? JSON.parse(active.planSetup) : active.planSetup) as Record<string, unknown>
          if (typeof parsed?.allowedModels === 'string') allowedModels = parsed.allowedModels
        }
      } catch {
        allowedModels = ''
      }
      if (!active || !allowedModels || allowedModels.trim() === '*' || allowedModels.trim() === '') {
        return true
      }
      const patterns = allowedModels.split(',').map((p) => p.trim().toLowerCase())
      const m = modelId.toLowerCase()
      return patterns.some((p) => {
        if (p === '*' || p === m) return true
        if (p.endsWith('*')) return m.startsWith(p.slice(0, -1))
        return m.includes(p)
      })
    }
  }
}
