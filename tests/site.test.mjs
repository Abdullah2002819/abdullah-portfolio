import test, {beforeEach} from 'node:test'
import assert from 'node:assert/strict'
import {fakeRedis} from '../scripts/fake-redis.mjs'
import site, {parseLink} from '../api/site.mjs'

const password = 'only-for-these-tests'
let store, lookups, cookie
beforeEach(() => {
  Object.assign(process.env, {ADMIN_PASSWORD: password, SESSION_SECRET: 's'.repeat(40), KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't'})
  store = fakeRedis()
  lookups = {status: 200, body: {title: 'A film', author_name: 'A Maker', width: 1920, height: 1080, thumbnail_url: 'https://i.vimeocdn.com/video/1.jpg'}}
  cookie = ''
  globalThis.fetch = async (url, options) => String(url) === 'https://redis.test'
    ? Response.json({result: store(JSON.parse(options.body))})
    : Response.json(lookups.body, {status: lookups.status})
})
const get = (action, headers = {}) => site.fetch(new Request('https://site.test/api/site?action=' + action, {headers: {cookie, ...headers}}))
const post = (action, body, headers = {}) => site.fetch(new Request('https://site.test/api/site?action=' + action, {
  method: 'POST', headers: {'content-type': 'application/json', origin: 'https://site.test', host: 'site.test', cookie, ...headers}, body: JSON.stringify(body)
}))
async function signIn() {
  const response = await post('login', {password})
  assert.equal(response.status, 200)
  const header = response.headers.get('set-cookie')
  for (const part of ['__Host-admin=', 'HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(header.includes(part))
  cookie = header.split(';')[0]
}
const film = {link: 'https://vimeo.com/123456789', section: 'favourites', title: 'A film', by: 'A Maker'}

test('reads the supported link styles', () => {
  const cases = {
    'https://youtu.be/3Q3eITC01Fg?si=x': 'https://www.youtube.com/watch?v=3Q3eITC01Fg',
    'youtube.com/watch?t=9&v=3Q3eITC01Fg': 'https://www.youtube.com/watch?v=3Q3eITC01Fg',
    'https://m.youtube.com/shorts/3Q3eITC01Fg': 'https://www.youtube.com/shorts/3Q3eITC01Fg',
    'https://vimeo.com/channels/staffpicks/129171397': 'https://vimeo.com/129171397',
    'https://vimeo.com/129171397/abcdef1234?share=copy': 'https://vimeo.com/129171397/abcdef1234',
    'https://player.vimeo.com/video/129171397?h=abcdef1234': 'https://vimeo.com/129171397/abcdef1234',
    'https://www.instagram.com/someone/reel/C1abcDEF_-9/?igsh=1': 'https://www.instagram.com/reel/C1abcDEF_-9/'
  }
  for (const [raw, link] of Object.entries(cases)) assert.equal(parseLink(raw).link, link)
})
test('refuses other links', () => {
  for (const raw of ['', 'javascript:alert(1)', 'https://evil.test/watch?v=3Q3eITC01Fg', 'https://youtube.com.evil.test/watch?v=3Q3eITC01Fg', 'https://www.youtube.com/@channel', 'https://vimeo.com/showcase/3835262', 'http://169.254.169.254/', 'https://www.instagram.com/someone/']) {
    assert.throws(() => parseLink(raw), /Paste a link/)
  }
})
test('visitors get the starting list without signing in', async () => {
  const response = await get('videos')
  assert.equal(response.status, 200)
  assert.equal((await response.json()).videos.length, 6)
})
test('nothing can be read or changed in the admin without signing in', async () => {
  assert.equal((await get('admin')).status, 401)
  for (const action of ['preview', 'add', 'edit', 'hide', 'remove', 'move']) assert.equal((await post(action, film)).status, 401)
})
test('forged, altered and expired sessions are refused', async () => {
  await signIn()
  const good = cookie
  assert.equal((await get('admin')).status, 200)
  const [expiry, nonce, signature] = good.split('=')[1].split('.')
  for (const bad of [`${Number(expiry) + 999}.${nonce}.${signature}`, `${expiry}.${nonce}.x`, 'a.b.c', '']) {
    cookie = '__Host-admin=' + bad
    assert.equal((await get('admin')).status, 401)
  }
  cookie = good
  const now = Date.now
  Date.now = () => now() + 8 * 864e5
  try { assert.equal((await get('admin')).status, 401) } finally { Date.now = now }
  process.env.ADMIN_PASSWORD = 'a-completely-new-one'
  assert.equal((await get('admin')).status, 401)
})
test('password guessing is limited per address', async () => {
  const from = ip => ({'x-vercel-forwarded-for': ip})
  for (let i = 0; i < 6; i++) assert.equal((await post('login', {password: 'wrong'}, from('1.1.1.1'))).status, 401)
  assert.equal((await post('login', {password}, from('1.1.1.1'))).status, 429)
  assert.equal((await post('login', {password}, from('2.2.2.2'))).status, 200)
})
test('login stays closed when it is not set up or storage is missing', async () => {
  process.env.ADMIN_PASSWORD = 'short'
  assert.equal((await post('login', {password: 'short'})).status, 503)
  process.env.ADMIN_PASSWORD = password
  delete process.env.KV_REST_API_URL
  assert.equal((await post('login', {password})).status, 503)
})
test('requests from other sites are refused', async () => {
  await signIn()
  assert.equal((await post('add', film, {origin: 'https://evil.test'})).status, 403)
  assert.equal((await post('add', film, {'content-type': 'text/plain'})).status, 403)
})
test('add, edit, hide, move and remove', async () => {
  await signIn()
  let {videos} = await (await post('add', film)).json()
  assert.equal(videos.length, 7)
  const {id} = videos[0]
  assert.equal((await post('add', film)).status, 409)
  await post('edit', {id, section: 'favourites', title: ' New \n title ', by: 'Someone', note: 'Nice'})
  await post('move', {id, step: 1})
  videos = (await (await get('videos')).json()).videos
  assert.deepEqual([videos[1].title, videos[1].by, videos[1].note], ['New title', 'Someone', 'Nice'])
  await post('hide', {id, hidden: true})
  assert.equal((await (await get('videos')).json()).videos.length, 6)
  assert.equal((await (await get('admin')).json()).videos.length, 7)
  await post('remove', {id})
  assert.equal((await (await get('admin')).json()).videos.length, 6)
  assert.equal((await post('remove', {id})).status, 404)
})
test('other people’s videos need a name, and own work needs confirming', async () => {
  await signIn()
  assert.equal((await post('add', {...film, by: ' '})).status, 400)
  assert.equal((await post('add', {...film, section: 'work'})).status, 400)
  const {videos} = await (await post('add', {...film, section: 'work', mine: true})).json()
  assert.equal(videos[0].by, 'Abdullah Karim')
})
test('explains private, missing and unreachable videos', async () => {
  await signIn()
  for (const [status, pattern] of [[403, /doesn’t allow/], [404, /No video found/], [500, /didn’t answer/]]) {
    lookups.status = status
    assert.match((await (await post('preview', {link: film.link})).json()).error, pattern)
  }
})
test('two changes at once are both kept', async () => {
  await signIn()
  const results = await Promise.all(['111111111', '222222222', '333333333'].map(vid => post('add', {...film, link: 'https://vimeo.com/' + vid})))
  assert.deepEqual(results.map(r => r.status), [200, 200, 200])
  assert.equal((await (await get('admin')).json()).videos.length, 9)
})
