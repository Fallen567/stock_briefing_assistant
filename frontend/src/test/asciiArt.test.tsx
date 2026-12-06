import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AsciiArt } from '@/components/ascii/AsciiArt'
import { EmptyState } from '@/components/EmptyState'
import { LETTERING } from '@/lib/ascii/lettering'
import { SCENES } from '@/lib/ascii/scenes'
import { ShieldCheck } from 'lucide-react'

describe('ASCII art', () => {
  it('hides the characters from screen readers and reads the label instead', () => {
    const { container } = render(<AsciiArt lines={LETTERING.wordmark.lines} label="PSX Briefing" reveal={false} />)
    const pre = container.querySelector('pre')!
    expect(pre).toHaveAttribute('aria-hidden', 'true')
    expect(pre.textContent).toContain('╔═╗')
    expect(screen.getByText('PSX Briefing')).toHaveClass('sr-only')
  })

  it('shows the whole picture at once without the reveal (as with reduced motion)', () => {
    const { container } = render(<AsciiArt lines={SCENES.calm.lines} reveal={false} />)
    expect(container.querySelector('pre')!.textContent).toBe(SCENES.calm.lines.join('\n'))
  })

  it('block lettering uses line height 1 so its rows join; plain ASCII keeps room between lines', () => {
    const { container, rerender } = render(<AsciiArt lines={LETTERING.notFound.lines} reveal={false} />)
    expect(container.querySelector('pre')).toHaveClass('leading-none')
    rerender(<AsciiArt lines={SCENES.lost.lines} reveal={false} />)
    expect(container.querySelector('pre')).not.toHaveClass('leading-none')
  })

  it('every scene fits a phone: at most 30 columns, no words inside the art', () => {
    for (const [name, scene] of Object.entries(SCENES)) {
      for (const line of scene.lines) expect([...line].length, name).toBeLessThanOrEqual(30)
      expect(scene.lines.join(' '), name).not.toMatch(/[a-z]{3,}/i)
      expect(scene.description.length, name).toBeGreaterThan(5)
    }
  })

  it('the generated lettering is what figlet makes (run scripts/make-ascii.mjs after changing it)', async () => {
    const { default: figlet } = await import('figlet')
    for (const piece of Object.values(LETTERING)) {
      const fresh = figlet.textSync(piece.text, { font: piece.font as never }).split('\n').map((l: string) => l.replace(/\s+$/, ''))
      expect(fresh.join('\n').trim()).toBe(piece.lines.join('\n').trim())
    }
  })

  it('an empty state with art shows the scene instead of the icon, and keeps its heading', () => {
    render(
      <EmptyState icon={ShieldCheck} art="calm" title="Nothing unusual today.">
        All checks ran.
      </EmptyState>,
    )
    expect(screen.getByRole('heading', { name: 'Nothing unusual today.' })).toBeInTheDocument()
    expect(screen.getByTestId('ascii-calm').querySelector('pre')).toHaveAttribute('aria-hidden', 'true')
  })
})
