import { useSyncExternalStore } from 'react'

export const LIST = 'sessions'

/** What comes after the # in the address: `sessions`, the path of a log, or nothing. */
export function useRoute(): string {
  const read = () => decodeURIComponent(location.hash.slice(1).replace(/^\//, ''))
  return useSyncExternalStore((listener) => {
    addEventListener('hashchange', listener)
    return () => removeEventListener('hashchange', listener)
  }, read)
}

export const linkTo = (path: string) => `#/${path.split('/').map(encodeURIComponent).join('/')}`
