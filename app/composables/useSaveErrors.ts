import { useI18n } from 'vue-i18n'
import { useToast } from './useToast'

/** Runs a change and says so when it could not be saved. Resolves to whether it worked. */
export function useSaveErrors() {
  const { t } = useI18n()
  const { show } = useToast()

  return async function attempt(change: () => Promise<unknown>, message = t('error.notSaved')): Promise<boolean> {
    try {
      await change()
      return true
    } catch (error) {
      console.error(error)
      show(message, { isError: true, action: { label: t('error.tryAgain'), run: () => attempt(change, message) } })
      return false
    }
  }
}
