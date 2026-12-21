// The site's one server function: admin login and the list of linked videos.
// Settings come from environment variables; see README.md.
import {createHmac, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto'

const KEY = 'site:videos'
const COOKIE = '__Host-admin'
const SESSION_SECONDS = 60 * 60 * 24 * 7
const MAX_VIDEOS = 100
const OWNER = 'Abdullah Karim'

class Problem extends Error {
  constructor(status, message) { super(message); this.status = status }
}

// Shown until the first change is made in the admin page.
const DEFAULTS = [
  ['d1', 'vimeo', '108018156', 'Watchtower of Turkey', 'Leonardo Dalessandri', 'https://i.vimeocdn.com/video/491616871-7e3841ae9f24660351fdf93b86ea71b263522b88b4332dec727e8686d699b61f-d_1280?region=us'],
  ['d2', 'vimeo', '166929892', 'Hong Kong Strong', 'Brandon Li', 'https://i.vimeocdn.com/video/571124179-094ed4967c12160490b97f0dec573bb494fac6b82bdb200e022cc0748bae9b4b-d_1280?region=us'],
  ['d3', 'youtube', '77czO8sxABI', 'INCREDIBLE INDIA | A cinematic journey by India & You', 'Antoine Janssens', 'https://i.ytimg.com/vi/77czO8sxABI/hqdefault.jpg'],
  ['d4', 'vimeo', '307578337', 'In a Nutshell', 'YK Animation', 'https://i.vimeocdn.com/video/747567936-07a3f027080d392d02551772220ea8fb6b120e7c83fab8e317a42a72c8fbb5ac-d_1280?region=us'],
  ['d5', 'vimeo', '79541061', 'Tim Horton\'s "Coffee Art" (dir. cut)', 'Alan Poon csc', 'https://i.vimeocdn.com/video/455256393-94a230d9aaa755143fa7efec5dfe5cb70d50bcc3403ca48f300a7bcc0aabc10e-d_1280?region=us'],
  ['d6', 'youtube', '3Q3eITC01Fg', 'How Does an Editor Think and Feel?', 'Every Frame a Painting', 'https://i.ytimg.com/vi/3Q3eITC01Fg/hqdefault.jpg']
].map(([id, provider, vid, title, by, thumb]) => ({
  id, section: 'favourites', provider, vid, title, by, note: '', thumb, ratio: 1.778, hidden: false,
  link: provider === 'vimeo' ? 'https://vimeo.com/' + vid : 'https://www.youtube.com/watch?v=' + vid
}))

// ---------- storage (Upstash Redis over HTTPS) ----------
async function redis(...command) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
  if (!url || !token) throw new Problem(503, 'Storage isn’t connected yet. Add Upstash Redis to the project in Vercel, then redeploy.')
  let body
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {authorization: 'Bearer ' + token, 'content-type': 'application/json'},
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(5000)
    })
    body = await response.json()
    if (!response.ok || body.error) throw new Error(body.error || 'HTTP ' + response.status)
  } catch (error) {
    console.error('Storage request failed:', command[0], error.message)
    throw new Problem(503, 'The video list can’t be reached right now. Try again in a minute.')
  }
  return body.result
}
async function readVideos() {
  const stored = await redis('GET', KEY)
  return stored ? JSON.parse(stored) : structuredClone(DEFAULTS)
}
// One change at a time, so two open tabs can't overwrite each other.
async function changeVideos(change) {
  const lock = KEY + ':lock'
  const owner = randomUUID()
  for (let tries = 0; await redis('SET', lock, owner, 'NX', 'EX', '15') !== 'OK'; tries++) {
    if (tries === 9) throw new Problem(409, 'Another change is being saved. Try again.')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  try {
    const videos = await readVideos()
    change(videos)
    await redis('SET', KEY, JSON.stringify(videos))
    return videos
  } finally {
    if (await redis('GET', lock).catch(() => '') === owner) await redis('DEL', lock).catch(() => {})
  }
}

// ---------- login ----------
function settings() {
  const password = process.env.ADMIN_PASSWORD || ''
  const secret = process.env.SESSION_SECRET || ''
  if (password.length < 12 || secret.length < 32) {
    throw new Problem(503, 'Admin login isn’t set up yet. In Vercel, set ADMIN_PASSWORD (12 characters or more) and SESSION_SECRET (32 or more), then redeploy.')
  }
  return {password, secret}
}
const mac = (key, value) => createHmac('sha256', key).update(value).digest()
// The password is part of the signing key, so changing it signs everyone out.
function sign(value) {
  const {password, secret} = settings()
  return mac(mac(secret, 'session:' + password), value).toString('base64url')
}
function newSession() {
  const value = Math.floor(Date.now() / 1000) + SESSION_SECONDS + '.' + randomBytes(12).toString('base64url')
  return value + '.' + sign(value)
}
function signedIn(request) {
  const cookie = (request.headers.get('cookie') || '').split(/;\s*/).find(part => part.startsWith(COOKIE + '='))
  const parts = cookie ? cookie.slice(COOKIE.length + 1).split('.') : []
  if (parts.length !== 3) return false
  const given = Buffer.from(parts[2])
  const expected = Buffer.from(sign(parts[0] + '.' + parts[1]))
  return given.length === expected.length && timingSafeEqual(given, expected) && Number(parts[0]) > Date.now() / 1000
}
const setCookie = (value, age) => ({'set-cookie': `${COOKIE}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`})

async function login(request) {
  const {password, secret} = settings()
  const {password: given} = await readBody(request)
  const ip = request.headers.get('x-vercel-forwarded-for') || request.headers.get('x-real-ip') || 'local'
  const key = 'site:login:' + mac(secret, ip).toString('base64url').slice(0, 22)
  // Count before checking, so parallel guesses can't slip past the limit.
  await redis('SET', key, '0', 'NX', 'EX', '900')
  const tries = await redis('INCR', key)
  if (tries === 1) await redis('EXPIRE', key, '900')
  if (tries > 6) throw new Problem(429, 'Too many tries. Wait 15 minutes, then try again.')
  if (typeof given !== 'string' || !timingSafeEqual(mac(secret, given), mac(secret, password))) {
    throw new Problem(401, 'That password isn’t right.')
  }
  await redis('DEL', key)
  return reply({ok: true}, 200, setCookie(newSession(), SESSION_SECONDS))
}

// ---------- links ----------
export function parseLink(raw) {
  let url
  try { url = new URL(/^https?:\/\//i.test(String(raw).trim()) ? String(raw).trim() : 'https://' + String(raw).trim()) } catch { url = null }
  const host = url?.hostname.toLowerCase().replace(/^(www|m|music)\./, '')
  const path = url?.pathname.split('/').filter(Boolean) || []
  if (host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') {
    const named = ['shorts', 'embed', 'live'].includes(path[0])
    const vid = host === 'youtu.be' ? path[0] : named ? path[1] : path[0] === 'watch' ? url.searchParams.get('v') : ''
    if (/^[\w-]{11}$/.test(vid || '')) {
      const short = path[0] === 'shorts'
      return {provider: 'youtube', vid, ratio: short ? .5625 : 1.778, link: short ? 'https://www.youtube.com/shorts/' + vid : 'https://www.youtube.com/watch?v=' + vid}
    }
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const at = path.findIndex(part => /^\d{5,12}$/.test(part))
    if (at >= 0 && !['showcase', 'album', 'user'].includes(path[at - 1])) {
      const key = [path[at + 1], url.searchParams.get('h')].find(part => /^[0-9a-f]{8,12}$/.test(part || ''))
      return {provider: 'vimeo', vid: path[at], ratio: 1.778, link: 'https://vimeo.com/' + path[at] + (key ? '/' + key : '')}
    }
  }
  if (host === 'instagram.com') {
    const at = path.findIndex(part => ['reel', 'reels', 'p', 'tv'].includes(part))
    if (at >= 0 && at < 2 && /^[\w-]{5,40}$/.test(path[at + 1] || '')) {
      const kind = path[at] === 'reels' ? 'reel' : path[at]
      return {provider: 'instagram', vid: path[at + 1], ratio: .5625, link: `https://www.instagram.com/${kind}/${path[at + 1]}/`}
    }
  }
  throw new Problem(400, 'Paste a link to one YouTube, Vimeo or Instagram video.')
}
const clean = (value, limit) => String(value ?? '').replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, limit)

async function lookUp(raw) {
  const found = {...parseLink(raw), title: '', by: '', thumb: ''}
  if (found.provider === 'instagram') return found
  const api = found.provider === 'vimeo' ? 'https://vimeo.com/api/oembed.json?width=1280&url=' : 'https://www.youtube.com/oembed?format=json&url='
  let response
  try { response = await fetch(api + encodeURIComponent(found.link), {signal: AbortSignal.timeout(7000)}) }
  catch { throw new Problem(502, 'That site didn’t answer. Try again in a minute.') }
  if (response.status === 401 || response.status === 403) throw new Problem(400, 'The owner of this video doesn’t allow it on other websites, or it’s private.')
  if (response.status === 400 || response.status === 404) throw new Problem(400, 'No video found at that link. Check that it’s public.')
  if (!response.ok) throw new Problem(502, 'That site didn’t answer. Try again in a minute.')
  const info = await response.json().catch(() => ({}))
  found.title = clean(info.title, 120)
  found.by = clean(info.author_name, 80)
  if (found.provider === 'youtube') found.thumb = 'https://i.ytimg.com/vi/' + found.vid + '/hqdefault.jpg'
  else {
    if (/^https:\/\/i\.vimeocdn\.com\//.test(info.thumbnail_url || '')) found.thumb = info.thumbnail_url
    if (info.width > 0 && info.height > 0) found.ratio = Math.round(Math.max(.5625, Math.min(1.778, info.width / info.height)) * 1000) / 1000
  }
  return found
}

// ---------- changes ----------
function details(input) {
  const section = input.section === 'work' ? 'work' : input.section === 'favourites' ? 'favourites' : ''
  if (!section) throw new Problem(400, 'Choose where the video should go.')
  if (section === 'work' && input.mine !== true) throw new Problem(400, `Tick the box to confirm ${OWNER} edited this video.`)
  const title = clean(input.title, 120)
  const by = section === 'work' ? OWNER : clean(input.by, 80)
  if (!title) throw new Problem(400, 'Add a title.')
  if (!by) throw new Problem(400, 'Add the name of the person or channel who made it.')
  return {section, title, by, note: clean(input.note, 200)}
}
function find(videos, id) {
  const index = videos.findIndex(video => video.id === id)
  if (index < 0) throw new Problem(404, 'That video is no longer in the list. Reload the page.')
  return index
}
const actions = {
  async add(input) {
    const fields = details(input)
    const found = await lookUp(input.link)
    return changeVideos(videos => {
      if (videos.length >= MAX_VIDEOS) throw new Problem(400, `The list is full (${MAX_VIDEOS} videos). Remove one first.`)
      if (videos.some(video => video.provider === found.provider && video.vid === found.vid)) throw new Problem(409, 'That video is already in the list.')
      videos.unshift({...found, ...fields, id: randomUUID(), hidden: false})
    })
  },
  edit(input) {
    const fields = details(input)
    return changeVideos(videos => Object.assign(videos[find(videos, input.id)], fields))
  },
  hide: input => changeVideos(videos => { videos[find(videos, input.id)].hidden = input.hidden === true }),
  remove: input => changeVideos(videos => { videos.splice(find(videos, input.id), 1) }),
  move: input => changeVideos(videos => {
    const from = find(videos, input.id)
    const step = input.step === -1 ? -1 : 1
    let to = from + step
    while (videos[to] && videos[to].section !== videos[from].section) to += step
    if (videos[to]) [videos[from], videos[to]] = [videos[to], videos[from]]
  })
}

// ---------- requests ----------
function reply(data, status = 200, headers = {}) {
  return Response.json(data, {status, headers: {'cache-control': 'no-store', ...headers}})
}
async function readBody(request) {
  const text = await request.text()
  if (text.length > 10000) throw new Problem(413, 'That’s too long.')
  try {
    const body = JSON.parse(text)
    if (body && typeof body === 'object' && !Array.isArray(body)) return body
  } catch {}
  throw new Problem(400, 'The request couldn’t be read.')
}
// Only this site's own pages may make changes.
function sameSite(request) {
  const origin = request.headers.get('origin')
  let host = ''
  try { host = new URL(origin).host } catch {}
  const own = request.headers.get('x-forwarded-host') || request.headers.get('host') || new URL(request.url).host
  return Boolean(host) && host === own && (request.headers.get('content-type') || '').startsWith('application/json')
}
async function handle(request) {
  const action = new URL(request.url, 'http://localhost').searchParams.get('action') || ''
  if (request.method === 'GET' && action === 'videos') {
    const videos = (await readVideos()).filter(video => !video.hidden).map(({hidden, ...video}) => video)
    return reply({videos}, 200, {'cache-control': 'public, max-age=0, s-maxage=10'})
  }
  if (request.method === 'GET' && action === 'admin') {
    if (!signedIn(request)) throw new Problem(401, 'Sign in to continue.')
    return reply({videos: await readVideos()})
  }
  if (request.method !== 'POST') throw new Problem(action ? 405 : 404, 'Not found.')
  if (!sameSite(request)) throw new Problem(403, 'This request didn’t come from the site.')
  if (action === 'login') return login(request)
  if (action === 'logout') return reply({ok: true}, 200, setCookie('', 0))
  if (!signedIn(request)) throw new Problem(401, 'Your session has ended. Sign in again.')
  const input = await readBody(request)
  if (action === 'preview') return reply({video: await lookUp(input.link)})
  if (Object.hasOwn(actions, action)) return reply({videos: await actions[action](input)})
  throw new Problem(404, 'Not found.')
}

export default {
  async fetch(request) {
    try { return await handle(request) }
    catch (error) {
      if (error instanceof Problem) return reply({error: error.message}, error.status)
      console.error(error)
      return reply({error: 'Something went wrong. Try again.'}, 500)
    }
  }
}
