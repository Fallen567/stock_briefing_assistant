import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import constellationSource from '@/lib/ascii/magic/psx-constellation.js?raw'
import igniteSource from '@/lib/ascii/magic/psx-ignite.js?raw'
import { beforeEach } from 'vitest'
import { describe, expect, it } from 'vitest'
import { AsciiArt } from '@/components/ascii/AsciiArt'
import { EmptyState } from '@/components/EmptyState'
import { LETTERING } from '@/lib/ascii/lettering'
import { SCENES } from '@/lib/ascii/scenes'
import { ShieldCheck } from 'lucide-react'
import { reloadAppSettings, SETTINGS_KEY } from '@/lib/appSettings'
import { PIECES, PIECE_NOTES } from '@/lib/ascii/magic/catalog'

const artStyle = (art: string) => {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({ art }))
  reloadAppSettings()
}
beforeEach(() => {
  localStorage.clear()
  reloadAppSettings()
})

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

  it('art style Off: the empty state shows its plain icon and no art', () => {
    artStyle('off')
    const { container } = render(
      <EmptyState icon={ShieldCheck} art="calm" title="Nothing unusual today.">
        All checks ran.
      </EmptyState>,
    )
    expect(container.querySelector('pre')).toBeNull()
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('art style Expressive: an animated scene on a panel, hidden from screen readers, with a Pause button', async () => {
    artStyle('expressive')
    render(
      <EmptyState icon={ShieldCheck} art="calm" title="Nothing unusual today.">
        All checks ran.
      </EmptyState>,
    )
    const panel = screen.getByTestId('magic-calm')
    expect(panel).toHaveAttribute('data-piece', 'moonlit-sea')
    expect(panel.querySelector('pre')).toHaveAttribute('aria-hidden', 'true')
    const pause = screen.getByRole('button', { name: 'Pause the animation' })
    await userEvent.click(pause)
    expect(screen.getByRole('button', { name: 'Play the animation' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { name: 'Nothing unusual today.' })).toBeInTheDocument()
  })
})

describe('ascii-magic-art scenes', () => {
  it('every scene loads, fits the catalogue and has a description', async () => {
    for (const [name, load] of Object.entries(PIECES)) {
      const mod = await load()
      expect(mod.meta.cols, name).toBeGreaterThan(0)
      expect(typeof mod.default, name).toBe('function')
      expect(PIECE_NOTES[name as keyof typeof PIECES].length, name).toBeGreaterThan(10)
    }
  })

  it('the changed copies keep the MIT notice, and draw no words other than PSX', async () => {
    for (const [f, src] of [['psx-constellation', constellationSource], ['psx-ignite', igniteSource]]) {
      expect(src, f).toContain('MIT licence')
      expect(src, f).toContain('Copyright (c) 2026 ASCII Magic')
      expect(src, f).not.toContain('"CHART "')
    }
    const { default: create } = await PIECES['psx-constellation']()
    const frame = create()(6) as { text: string }
    expect(frame.text).not.toMatch(/[A-Z]{2,}/)
  })
})

