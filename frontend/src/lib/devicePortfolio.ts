/** Persist only the inputs. Quotes and totals always come from Python. */
import type { Lot } from './api'

type Input = Pick<Lot, 'id' | 'symbol' | 'shares' | 'buy_price' | 'buy_date' | 'is_sample' | 'price_basis'> & { deleted?: boolean }
interface Snapshot { version: number; rows: Input[] }
export const onDevice = import.meta.env.VITE_PORTFOLIO_STORAGE !== 'server'
const unavailable = 'Cannot save holdings in this browser. Allow site storage and try again.'
let opening: Promise<IDBDatabase> | undefined
let undo: Snapshot | undefined

function database() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error(unavailable))
      return
    }
    const req = indexedDB.open('psx-portfolio', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('portfolio')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(new Error(unavailable))
  })
}

export async function readPortfolio(): Promise<Snapshot> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const req = db.transaction('portfolio').objectStore('portfolio').get('current')
    req.onsuccess = () => {
      const data: Snapshot = req.result ?? {version: 0, rows: []}
      if (undo?.version === data.version) data.rows.push(...undo.rows)
      resolve(data)
    }
    req.onerror = () => reject(new Error(unavailable))
  })
}

export async function storePortfolio(version: number, rows: Input[]) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('portfolio', 'readwrite')
    const store = tx.objectStore('portfolio')
    const req = store.get('current')
    req.onsuccess = () => {
      // Never silently overwrite another tab's changes.
      if ((req.result?.version ?? 0) !== version) {
        reject(new Error('Your holdings changed in another tab. Reload and try again.'))
        tx.abort()
        return
      }
      store.put({version: version + 1, rows: rows.filter(r => !r.deleted)}, 'current')
    }
    tx.oncomplete = () => {
      undo = {version: version + 1, rows: rows.filter(r => r.deleted).slice(-10)}
      resolve()
    }
    tx.onabort = () => reject(new Error(unavailable))
  })
}

export function exportCsv(lots: Lot[]) {
  const csv = ['symbol,shares,buy_price,buy_date', ...lots.filter(l => !l.is_sample)
    .map(l => [l.symbol, l.shares, l.buy_price, l.buy_date].join(','))].join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], {type:'text/csv'}))
  const a = document.createElement('a')
  a.href = url
  a.download = 'psx-portfolio.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
