/**
 * Which word of the on-screen sentence is being spoken right now?
 *
 * The browser reports a character position inside the SPOKEN text ("K S E 100 rose, up 0.35 percent"), but the
 * screen shows the written text ("KSE-100 rose, up 0.35%"). The two differ a little, so we scale the position
 * and snap it to a word. It can be off by a word near the symbols; that is why the whole sentence is also
 * highlighted, and why browsers without word events (they only give sentence timing) still work.
 */
export function karaokeRange(text: string, speech: string, charIndex: number | null): [number, number] | null {
  if (charIndex === null || speech.length === 0 || text.length === 0) return null
  const at = text === speech ? charIndex : Math.floor((charIndex / speech.length) * text.length)
  const words = [...text.matchAll(/\S+/g)]
  if (words.length === 0) return null
  const hit = words.find((w) => at < w.index + w[0].length) ?? words[words.length - 1]
  return [hit.index, hit.index + hit[0].length]
}
