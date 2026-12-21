// The package ships no types: these describe the parts the app uses (see types.ts).
declare module 'ascii-magic-art/runtime/player.js' {
  import type { PieceModule, PlayOptions } from '@/lib/ascii/magic/types'
  export function play(pre: HTMLPreElement, mod: PieceModule, opts?: PlayOptions): () => void
}
declare module 'ascii-magic-art/pieces/*' {
  import type { PieceMeta } from '@/lib/ascii/magic/types'
  export const meta: PieceMeta
  const create: (...args: unknown[]) => (t: number) => unknown
  export default create
}
