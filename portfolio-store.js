/* Local drafts and media for the portfolio editor. Shared by the public preview and the studio. */
(() => {
  'use strict'
  const databaseName = 'abdullah-karim-studio'
  const draftKey = 'portfolio'
  const mediaUrls = new Map()
  let databasePromise
  const clone = value => JSON.parse(JSON.stringify(value))

  function connect() {
    if (databasePromise) return databasePromise
    databasePromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(databaseName, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        db.createObjectStore('settings')
        db.createObjectStore('uploads')
      }
      req.onsuccess = () => {
        const db = req.result
        db.onversionchange = () => {
          db.close()
          databasePromise = undefined
        }
        resolve(db)
      }
      req.onerror = () => {
        databasePromise = undefined
        reject(req.error)
      }
    })
    return databasePromise
  }

  async function readEntry(table, key) {
    const db = await connect()
    return new Promise((resolve, reject) => {
      const req = db.transaction(table, 'readonly').objectStore(table).get(key)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }

  function mergeDefaults(source) {
    const base = clone(window.PORTFOLIO || {})
    const result = { ...base, ...source }
    result.profile = { ...(base.profile || {}), ...(source?.profile || {}) }
    result.showreel = { ...(base.showreel || {}), ...(source?.showreel || {}) }
    for (const key of ['projects','experience','gallery','honors','services']) {
      if (!Array.isArray(result[key])) result[key] = []
    }
    return result
  }

  async function readDraft() {
    let row
    try { row = await readEntry('settings', draftKey) } catch {}
    if (row?.data) return {data: mergeDefaults(row.data), revision: row.revision}
    return {data: mergeDefaults({}), revision: 0}
  }

  async function getBlob(token) {
    if (!String(token).startsWith('upload:')) return undefined
    return readEntry('uploads', token)
  }

  async function mediaUrl(value, pending) {
    if (!value || typeof value !== 'string') return ''
    if (!value.startsWith('upload:')) {
      try {
        // Restrict links to web addresses and paths relative to this portfolio.
        const url = new URL(value, document.baseURI)
        if (['https:','http:'].includes(url.protocol)) return value
        if (location.protocol === 'file:' && !/^[a-z][\w+.-]*:/i.test(value)) return value
      } catch {}
      return ''
    }
    if (mediaUrls.has(value)) return mediaUrls.get(value)
    const file = pending?.get(value) || await getBlob(value)
    if (!file) return ''
    const resolved = URL.createObjectURL(file)
    mediaUrls.set(value, resolved)
    return resolved
  }

  async function resolveData(value) {
    if (typeof value === 'string') return value.startsWith('upload:') ? mediaUrl(value) : value
    if (Array.isArray(value)) return Promise.all(value.map(resolveData))
    if (value && typeof value === 'object') {
      const entries = await Promise.all(Object.entries(value).map(async ([key,item]) => [key,await resolveData(item)]))
      return Object.fromEntries(entries)
    }
    return value
  }

  async function load() {
    const draft = await readDraft()
    return resolveData(draft.data)
  }

  async function saveDraft(data, pendingFiles, expectedRevision) {
    const db = await connect()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['settings','uploads'], 'readwrite')
      const settings = tx.objectStore('settings')
      const request = settings.get(draftKey)
      let errorMessage
      let revision
      request.onsuccess = () => {
        const actual = request.result?.revision || 0
        if (actual !== expectedRevision) {
          errorMessage = 'A newer draft was saved in another tab. Reload this page before saving again.'
          tx.abort()
          return
        }
        const uploads = tx.objectStore('uploads')
        // Drop obsolete blobs in the same transaction as the draft that stops referencing them.
        const tokens = new Set()
        const walk = item => {
          if (typeof item === 'string' && item.startsWith('upload:')) tokens.add(item)
          else if (item && typeof item === 'object') Object.values(item).forEach(walk)
        }
        walk(data)
        for (const [token,blob] of pendingFiles) if (tokens.has(token)) uploads.put(blob, token)
        const cursor = uploads.openKeyCursor()
        cursor.onsuccess = () => {
          const item = cursor.result
          if (!item) return
          if (!tokens.has(item.key)) uploads.delete(item.key)
          item.continue()
        }
        revision = actual + 1
        settings.put({data: clone(data), revision}, draftKey)
      }
      tx.oncomplete = () => resolve(revision)
      tx.onabort = () => reject(new Error(errorMessage || (tx.error?.name === 'QuotaExceededError'
        ? 'This browser has run out of media storage. Use a hosted media link or a smaller upload.'
        : 'The browser could not save the draft. Your current changes are still open.')))
    })
  }

  function isLocalMediaUrl(value) {
    return typeof value === 'string' && [...mediaUrls.values()].includes(value)
  }
  window.PortfolioStore = {load,readDraft,saveDraft,getBlob,mediaUrl,isLocalMediaUrl}
})()
