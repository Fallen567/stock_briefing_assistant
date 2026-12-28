// Vite embeds the API origin into the public bundle at build time.
const api = process.env.VITE_API_URL
if (!api || !URL.canParse(api) || new URL(api).origin !== api ||
    !api.startsWith('https://') || ['localhost', '127.0.0.1', '[::1]'].includes(new URL(api).hostname)) {
  throw new Error('Set VITE_API_URL to the public HTTPS API origin without a path or trailing slash.')
}
if (process.env.VITE_PORTFOLIO_STORAGE === 'server') {
  throw new Error('Vercel deployments require browser portfolio storage.')
}
