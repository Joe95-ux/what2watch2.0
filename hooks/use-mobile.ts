import * as React from "react"

const MOBILE_BREAKPOINT = 768

export function useIsMobile() {
  const getSnapshot = React.useCallback(() => {
    if (typeof window === "undefined") return false
    return window.innerWidth < MOBILE_BREAKPOINT
  }, [])

  const subscribe = React.useCallback((onStoreChange: () => void) => {
    if (typeof window === "undefined") return () => {}
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
    mql.addEventListener("change", onStoreChange)
    return () => mql.removeEventListener("change", onStoreChange)
  }, [])

  return React.useSyncExternalStore(subscribe, getSnapshot, () => false)
}

/**
 * Same breakpoint as useIsMobile, but the value updates on the next frame.
 * useIsMobile updates inside the matchMedia callback. Swapping a Radix menu
 * for a Vaul drawer in that callback unmounts the portal mid-resize and throws.
 */
export function useDeferredIsMobile() {
  const isMobile = useIsMobile()
  const [deferred, setDeferred] = React.useState(false)

  React.useEffect(() => {
    if (deferred === isMobile) return
    const id = requestAnimationFrame(() => setDeferred(isMobile))
    return () => cancelAnimationFrame(id)
  }, [deferred, isMobile])

  return deferred
}
