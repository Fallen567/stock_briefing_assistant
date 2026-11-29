/** Hard rule (CLAUDE.md): decision support, not financial advice. Visible on every page. */
export function Disclaimer() {
  return (
    <footer className="mt-10 border-t border-border pt-4 text-xs text-muted">
      <p>
        <strong className="font-semibold text-foreground">Information only, not investment advice.</strong> This app shows facts and
        context about your holdings. It never tells you what to buy, sell or hold. The decision is yours.
      </p>
      <p className="mt-1">Prices come from the public Pakistan Stock Exchange data portal and may be delayed.</p>
    </footer>
  )
}
