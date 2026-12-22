import { readonly, shallowRef } from 'vue'

interface Toast {
  message: string
  isError: boolean
  action?: { label: string, run: () => void }
}

const current = shallowRef<Toast | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined

function dismiss() {
  clearTimeout(timer)
  current.value = null
}

function show(message: string, options: Partial<Omit<Toast, 'message'>> = {}) {
  clearTimeout(timer)
  current.value = { message, isError: false, ...options }
  timer = setTimeout(dismiss, options.isError ? 10_000 : 4_000)
}

/** One short message at the bottom of the screen. A new one replaces the old one. */
export const useToast = () => ({ toast: readonly(current), show, dismiss })
