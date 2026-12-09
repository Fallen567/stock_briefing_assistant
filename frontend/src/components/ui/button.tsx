import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import type { ButtonHTMLAttributes, Ref } from 'react'
import { cn } from '@/lib/utils'

/*
  Size rules (Fitts's law): nothing interactive is smaller than 44px tall; the two primary actions
  use `xl` (56px). Only `primary` is accent-filled, so the main action is the one that stands out.
*/
const button = cva(
  'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition duration-[120ms] ease-out active:scale-[0.97] ' +
    'disabled:opacity-50 disabled:pointer-events-none select-none cursor-pointer',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-accent-foreground hover:brightness-110 active:brightness-95',
        secondary: 'bg-surface text-foreground border border-border hover:bg-surface-muted',
        ghost: 'text-foreground hover:bg-surface-muted',
      },
      size: {
        md: 'min-h-11 px-4 text-sm',
        lg: 'min-h-12 px-5 text-base',
        xl: 'min-h-14 px-6 text-base',
        icon: 'min-h-11 min-w-11 p-0',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
)

type Props = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button> & { asChild?: boolean; ref?: Ref<HTMLButtonElement> }

export function Button({ className, variant, size, asChild, ...props }: Props) {
  const Comp = asChild ? Slot : 'button'
  return <Comp className={cn(button({ variant, size }), className)} {...props} />
}
