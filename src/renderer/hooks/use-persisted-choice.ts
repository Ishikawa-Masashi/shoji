import { useEffect, useState } from 'react'

/**
 * useState persisted to localStorage, constrained to a known set of choices.
 *
 * A stored value outside `choices` (an older build's option, a hand-edited
 * entry) falls back rather than putting the UI in an unrenderable state.
 */
export function usePersistedChoice<T extends string>(
  storageKey: string,
  choices: readonly T[],
  fallback: T
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = window.localStorage?.getItem(storageKey)
      return choices.includes(saved as T) ? (saved as T) : fallback
    } catch {
      return fallback
    }
  })

  useEffect(() => {
    try {
      window.localStorage?.setItem(storageKey, value)
    } catch {
      // Ignore localStorage access failures in restricted environments.
    }
  }, [storageKey, value])

  return [value, setValue]
}
