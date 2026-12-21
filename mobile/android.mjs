// Prepare the Android build from a real hosted manifest. No signing material belongs in Git.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const output = fileURLToPath(new URL('./dist/android/', import.meta.url))
function check(manifest) {
  if (manifest.start_url !== '/welcome' || manifest.display !== 'standalone' ||
      !manifest.icons?.some(icon => icon.sizes === '512x512' && icon.purpose === 'maskable')) {
    throw new Error('Expected the PSX Briefing standalone manifest and maskable icon.')
  }
}

const local = new URL('../frontend/public/manifest.webmanifest', import.meta.url)
check(JSON.parse(readFileSync(local, 'utf8')))
const [command, site] = process.argv.slice(2)
if (command === 'check') {
  console.log('Local Android manifest check passed.')
} else if (command === 'build') {
  const url = new URL(site)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      url.pathname !== '/' || url.port || !/^[a-z0-9.-]+$/.test(url.hostname)) {
    throw new Error('Supply the HTTPS origin of the deployed site without a path or port.')
  }
  async function get(path) {
    const response = await fetch(new URL(path, url), { redirect: 'error', signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw new Error('Site check failed for ' + path)
    return response
  }
  const manifest = await (await get('/manifest.webmanifest')).json()
  check(manifest)
  if (!(await (await get('/api/holdings')).json()).public_portfolios) {
    throw new Error('Enable PUBLIC_PORTFOLIOS on the hosted backend before building.')
  }
  await get('/welcome')
  await get('/sw.js')
  for (const icon of manifest.icons) {
    if (new URL(icon.src, url).origin !== url.origin) throw new Error('Expected same-site icons')
    const result = await get(icon.src)
    if (!result.headers.get('content-type')?.startsWith('image/')) throw new Error('Missing app icon')
  }
  function run(args) {
    const result = spawnSync('bubblewrap', args, { cwd:output, stdio:'inherit', shell:process.platform === 'win32' })
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error('Bubblewrap failed. Check SDK setup and signing settings.')
  }
  mkdirSync(output, {recursive:true})
  const configPath = new URL('./dist/android/twa-manifest.json', import.meta.url)
  if (!existsSync(configPath)) run(['init', '--manifest=' + url.origin + '/manifest.webmanifest'])
  const config = JSON.parse(readFileSync(configPath, 'utf8'))
  if (config.host !== url.hostname || config.startUrl !== '/welcome') {
    throw new Error('Check host and startUrl in the Android project before signing.')
  }
  run(['build'])
} else {
  throw new Error('Use node mobile/android.mjs check or node mobile/android.mjs build https://your-domain')
}
