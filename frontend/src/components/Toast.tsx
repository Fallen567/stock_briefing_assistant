import { AnimatePresence, motion } from 'motion/react'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { DURATION, EASE } from '@/lib/motion'

interface Options {
  action?: { label: string; onClick: () => void }
  /** Move keyboard focus to the action button (used after a delete, whose own button has gone). */
  focusAction?: boolean
}
type Notify = (message: string, options?: Options) => void
const ToastContext = createContext<Notify>(() => {})

const PLAIN_MS = 4000
const ACTION_MS = 10000

interface Item extends Options {
  id: number
  message: string
}

function ToastItem({ item, close }: { item: Item; close: (id: number) => void }) {
  const [paused, setPaused] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const { id, action, focusAction } = item

  // The countdown stops while the pointer or keyboard focus is on the toast (enough time to act).
  useEffect(() => {
    if (paused) return
    const t = window.setTimeout(() => close(id), action ? ACTION_MS : PLAIN_MS)
    return () => window.clearTimeout(t)
  }, [paused, id, action, close])

  useEffect(() => {
    if (focusAction) button.current?.focus({ preventScroll: true })
  }, [focusAction])

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: DURATION.base, ease: EASE }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto flex max-w-md items-center gap-3 rounded-xl bg-foreground py-1.5 pl-4 pr-1.5 text-sm font-medium text-background shadow-card"
    >
      <span className="py-1.5">{item.message}</span>
      {action ? (
        <button
          type="button"
          ref={button}
          onClick={() => {
            close(id)
            action.onClick()
          }}
          className="min-h-11 shrink-0 cursor-pointer rounded-lg border border-background/40 px-4 font-bold hover:bg-background/15"
        >
          {action.label}
        </button>
      ) : (
        <span className="w-2" />
      )}
    </motion.div>
  )
}

/** Immediate feedback for every action (Norman), with Undo where it matters. Announced via aria-live. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([])
  const nextId = useRef(0)
  const notify = useCallback<Notify>((message, options) => {
    const id = ++nextId.current
    setItems((list) => [...list.slice(-2), { id, message, ...options }])
  }, [])
  const close = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), [])

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div
        aria-live="polite"
        role="status"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--dock-h,5.5rem)+4.5rem)] z-50 flex flex-col items-center gap-2 px-4 md:bottom-[calc(var(--dock-h,5.5rem)+0.5rem)] md:pl-64"
      >
        <AnimatePresence>
          {items.map((item) => (
            <ToastItem key={item.id} item={item} close={close} />
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export const useToast = () => useContext(ToastContext)
