import { motion, type Variants } from 'motion/react'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import type { ReactNode } from 'react'
import { DURATION, EASE, STAGGER } from '@/lib/motion'
import { cn } from '@/lib/utils'

const list: Variants = { hidden: {}, shown: { transition: { staggerChildren: STAGGER } } }
const item: Variants = {
  hidden: { opacity: 0, y: 8 },
  shown: { opacity: 1, y: 0, transition: { duration: DURATION.base, ease: EASE } },
}

/** Cards arrive one after another (40 ms apart). With reduced motion they are simply there. */
export function Stagger({ children, className }: { children: ReactNode; className?: string }) {
  const reduced = useReducedMotion('transitions')
  return (
    <motion.div className={className} variants={list} initial={reduced ? false : 'hidden'} animate="shown">
      {children}
    </motion.div>
  )
}

export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div className={cn("min-w-0", className)} variants={item}>
      {children}
    </motion.div>
  )
}
