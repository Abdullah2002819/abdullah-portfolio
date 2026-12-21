(async () => {
  'use strict'
  const byId = id => document.getElementById(id)
  const all = selector => document.querySelectorAll(selector)
  const make = (tag, className, value) => {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (value != null) node.textContent = value
    return node
  }
  const previewDraft = new URLSearchParams(location.search).get('draft') === '1'
  const data = previewDraft ? await window.PortfolioStore.load().catch(() => window.PORTFOLIO) : window.PORTFOLIO
  const {profile, showreel = {}} = data
  const projects = data.projects || []
  const list = value => (Array.isArray(value) ? value : String(value || '').split(/[,•]/)).map(s => s.trim()).filter(Boolean)
  const safeMedia = value => {
    if (!value) return ''
    if (window.PortfolioStore.isLocalMediaUrl(value)) return value
    try {
      const resolved = new URL(value, document.baseURI)
      if (['https:', 'http:'].includes(resolved.protocol)) return resolved.href
      if (resolved.protocol === 'file:' && location.protocol === 'file:' && !/^[a-z][\w+.-]*:/i.test(value)) return value
    } catch {}
    return ''
  }

  // Identity and contact details
  const name = (profile.name || '').trim() || 'Abdullah Karim'
  const first = name.split(/\s+/)[0]
  const title = (profile.title || '').trim() || 'Video editor'
  const digits = String(profile.phone || '').replace(/\D/g, '')
  const phone = /^91\d{10}$/.test(digits) ? '+91 ' + digits.slice(2, 7) + ' ' + digits.slice(7) : '+' + digits
  document.title = name + ' | ' + title + (profile.location ? ' in ' + profile.location.split(',').slice(0, 2).join(',') : '')
  all('[data-name]').forEach(el => { el.textContent = name })
  all('[data-first]').forEach(el => { el.textContent = first })
  all('[data-location]').forEach(el => { el.textContent = profile.location || '' })
  all('[data-phone]').forEach(el => { el.textContent = phone })
  all('[data-tel]').forEach(el => { el.href = 'tel:+' + digits; el.hidden = !digits })
  all('[data-wa]').forEach(el => { el.href = 'https://wa.me/' + digits; el.hidden = !digits })
  byId('headline').textContent = profile.headline || ''
  byId('job').textContent = title.toLowerCase()
  byId('copyright').textContent = '© ' + new Date().getFullYear()
  byId('bio').replaceChildren(...String(profile.bio || '').split(/\n+/).filter(Boolean).map(text => make('p', '', text)))
  const facts = [['Languages', list(profile.languages).join(', ')], ['Works in', list(profile.specialties).join(', ')], ['Experience', profile.experienceLabel]]
  byId('facts').replaceChildren(...facts.filter(row => row[1]).flatMap(([term, value]) => [make('dt', '', term), make('dd', '', value)]))
  const portrait = safeMedia(profile.portrait)
  if (portrait) {
    const img = make('img')
    img.src = portrait
    img.alt = name
    byId('portrait').classList.add('filled')
    byId('portrait').replaceChildren(img)
  } else {
    byId('portrait').classList.remove('filled')
    byId('portrait').replaceChildren(make('span', '', first + '’s photo goes here'))
  }
  const cv = safeMedia(profile.resume)
  byId('resume').hidden = !cv
  if (cv) byId('resume').href = cv
  const links = []
  if (profile.email) links.push([profile.email.trim(), 'mailto:' + profile.email.trim()])
  for (const [key, label] of [['instagram', 'Instagram'], ['youtube', 'YouTube'], ['linkedin', 'LinkedIn']]) {
    if (/^https?:\/\//i.test(profile[key] || '')) links.push([label, profile[key]])
  }
  byId('links').hidden = !links.length
  byId('links').replaceChildren(...links.map(([label, href]) => {
    const a = make('a', '', label)
    a.href = href
    if (!href.startsWith('mailto:')) { a.target = '_blank'; a.rel = 'noopener noreferrer' }
    return a
  }))

  // The clock and the window both follow Bengaluru time.
  function tick() {
    const now = new Date()
    const time = now.toLocaleTimeString('en-IN', {timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true})
    const hour = Number(now.toLocaleString('en-GB', {timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23'}))
    byId('now').textContent = 'It’s ' + time + ' here in ' + (profile.location || 'Bengaluru').split(',')[0]
    byId('scene').dataset.sky = hour >= 7 && hour < 17 ? 'day' : hour >= 19 || hour < 5 ? 'night' : 'dusk'
  }
  tick()
  setInterval(tick, 20000)
  let wave = ''
  for (let x = 318; x < 650; x += 4) {
    const h = 3 + Math.abs(Math.sin(x * .21) * Math.sin(x * .047)) * 10
    wave += 'M' + x + ' ' + (421 - h).toFixed(1) + 'v' + (h * 2).toFixed(1)
  }
  byId('wave').setAttribute('d', wave)

  const viewer = byId('viewer')
  const video = byId('video')
  const credit = make('p', 'viewer-credit')
  byId('viewer-description').after(credit)
  const controls = make('div', 'frame-controls')
  const time = make('output', 'frame-position')
  time.setAttribute('aria-label', 'Current frame')
  time.setAttribute('aria-live', 'off')
  const previous = make('button', '', '−1 frame')
  const next = make('button', '', '+1 frame')
  previous.type = next.type = 'button'
  previous.setAttribute('aria-label', 'Step back one frame')
  next.setAttribute('aria-label', 'Step forward one frame')
  controls.setAttribute('role','group')
  controls.setAttribute('aria-label','Frame controls')
  controls.append(time, previous, next)
  byId('viewer-description').before(controls)
  const companion = make('button', 'companion-clip')
  companion.type = 'button'
  credit.after(companion)
  let mate
  companion.addEventListener('click', () => {
    if (mate) openViewer(mate)
  })
  const chapterSelect = byId('chapter-select')
  function setChapters(item, isReel) {
    let entries = []
    if (isReel && item.chapterSource === item.video && Array.isArray(item.chapters)) {
      entries = item.chapters.filter(part => part.title && Number.isFinite(part.start) && part.start >= 0)
    }
    byId('chapter-label').hidden = entries.length === 0
    chapterSelect.replaceChildren(...entries.map(part => new Option(part.title, String(part.start))))
  }
  let fps = 0
  function frameState() {
    if (!fps || !Number.isFinite(video.duration) || !video.duration || video.readyState < 1) return
    const last = Math.max(0, Math.round(video.duration * fps) - 1)
    const current = Math.min(last, Math.floor(video.currentTime * fps + 0.0001))
    return {current, last}
  }
  function reflectFrame() {
    if (controls.hidden) return
    const state = frameState()
    time.textContent = state ? 'Frame ' + String(state.current + 1).padStart(3, '0') : 'Frame —'
    previous.disabled = !state || !state.current
    next.disabled = !state || state.current >= state.last
  }
  function stepFrame(direction) {
    const state = frameState()
    if (!state) return
    video.pause()
    const target = Math.max(0, Math.min(state.last, state.current + direction))
    // Seek to the middle of the frame to avoid rounding across its boundary.
    video.currentTime = Math.min((target + 0.5) / fps, video.duration)
    reflectFrame()
  }
  previous.addEventListener('click', () => stepFrame(-1))
  next.addEventListener('click', () => stepFrame(1))
  for (const name of ['loadedmetadata','timeupdate','seeked','durationchange']) video.addEventListener(name, reflectFrame)
  function openViewer(item, imageOnly = false, isReel = false) {
    mate = !imageOnly && item.companionId ? projects.find(candidate => candidate.id === item.companionId && candidate.id !== item.id) : null
    companion.hidden = !mate
    companion.textContent = mate ? (mate.sourceFootage ? 'View source footage' : 'Watch finished cut') : ''
    viewer.dataset.aspect = imageOnly ? 'still' : item.aspect || 'landscape'
    const requestedRate = Number(item.fps)
    fps = requestedRate >= 1 && requestedRate <= 240 ? requestedRate : 0
    controls.hidden = imageOnly || !fps
    previous.disabled = next.disabled = true
    time.textContent = 'Frame —'
    credit.hidden = !item.credit
    credit.textContent = item.credit || ''
    byId('viewer-title').textContent = item.title
    byId('viewer-category').textContent = [item.category || (imageOnly ? 'Gallery' : 'Showreel'), item.demo ? 'Demo' : ''].filter(Boolean).join(' / ')
    byId('viewer-description').textContent = item.description || ''
    byId('viewer-status').textContent = ''
    byId('still-view').hidden = !imageOnly
    video.hidden = imageOnly
    setChapters(item, isReel)
    if (viewer.open) {
      viewer.querySelector('.close').focus({preventScroll: true})
    } else {
      viewer.showModal()
    }
    viewer.scrollTop = 0
    if (imageOnly) {
      byId('still-view').src = safeMedia(item.image)
      byId('still-view').alt = item.alt || item.title
    } else {
      video.poster = safeMedia(item.poster)
      if (!item.video) return
      video.src = safeMedia(item.video)
      video.play().catch(() => {})
    }
  }
  video.addEventListener('loadedmetadata', () => {
    viewer.dataset.aspect = video.videoHeight > video.videoWidth ? 'portrait' : 'landscape'
  })
  video.addEventListener('timeupdate', () => {
    if (byId('chapter-label').hidden || document.activeElement === chapterSelect) return
    const parts = Array.from(chapterSelect.options)
    const selected = parts.filter(option => Number(option.value) <= video.currentTime).at(-1)
    if (selected) chapterSelect.value = selected.value
  })
  byId('chapter-select').addEventListener('change', event => {video.currentTime = Number(event.target.value)})
  video.addEventListener('error', () => {
    if (viewer.open && video.hasAttribute('src')) byId('viewer-status').textContent = 'This film didn’t load. Try again in a moment, or message me and I’ll send it to you.'
  })
  viewer.addEventListener('close', () => {
    video.pause()
    video.removeAttribute('src')
    video.load()
    mate = null
    byId('still-view').removeAttribute('src')
  })
  viewer.addEventListener('click', event => {
    if (event.target !== viewer) return
    const bounds = viewer.getBoundingClientRect()
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) viewer.close()
  })
  // While videosPaused is true in projects.js, covers show but nothing plays.
  const paused = data.videosPaused === true
  function lockFrame(frame) {
    // No cover image either: an empty player that says the video isn't available.
    const still = make('div', 'frame locked')
    still.setAttribute('role', 'img')
    still.setAttribute('aria-label', 'Video unavailable')
    const message = make('span', 'soon')
    message.append(make('span', 'mark', '!'), make('b', '', 'Video unavailable'), make('small', '', 'This video isn’t available right now.'))
    still.append(message)
    frame.replaceWith(still)
  }
  byId('showreel').hidden = !showreel.video || paused
  byId('showreel').addEventListener('click', () => openViewer(showreel, false, true))

  // Films. Until some are added, marked empty frames hold their place.
  const ratio = item => item.ratio || (item.aspect === 'portrait' ? .5625 : 1.778)
  function filmCard(item, still) {
    const card = make('article', 'film')
    card.style.setProperty('--r', ratio(item))
    const frame = make('button', 'frame')
    frame.type = 'button'
    frame.setAttribute('aria-label', (still ? 'View ' : 'Play ') + item.title)
    const src = safeMedia(still ? item.image : item.poster)
    if (src) {
      const img = make('img')
      img.src = src
      img.alt = still ? item.alt || item.title : ''
      img.loading = 'lazy'
      // Covers uploaded through the studio have no stored shape, so read it from the image.
      if (!item.aspect) img.addEventListener('load', () => card.style.setProperty('--r', Math.max(.5625, Math.min(1.778, img.naturalWidth / img.naturalHeight))))
      frame.append(img)
    }
    if (!still) frame.append(make('span', 'play', ['Play', item.duration].filter(Boolean).join(' ')))
    frame.addEventListener('click', () => openViewer(item, still, item === showreel))
    card.append(frame, make('h3', '', item.title))
    const note = still ? '' : [item.category, item.demo ? 'Demo' : ''].filter(Boolean).join(', ')
    if (note) card.append(make('p', '', item.stock ? item.credit : note))
    if (paused && !still) lockFrame(frame)
    return card
  }
  // A linked video: plays in its own site's player and always names who made it.
  function embedUrl(link) {
    const vimeo = /^https:\/\/vimeo\.com\/(\d+)(?:\/([0-9a-f]+))?$/.exec(link)
    if (vimeo) return 'https://player.vimeo.com/video/' + vimeo[1] + '?autoplay=1&dnt=1' + (vimeo[2] ? '&h=' + vimeo[2] : '')
    const youtube = /^https:\/\/www\.youtube\.com\/(?:watch\?v=|shorts\/)([\w-]{11})$/.exec(link)
    if (youtube) return 'https://www.youtube-nocookie.com/embed/' + youtube[1] + '?autoplay=1&playsinline=1'
    return /^https:\/\/www\.instagram\.com\/(?:reel|p|tv)\/[\w-]+\/$/.test(link) ? link + 'embed/' : ''
  }
  let player
  function openLinked(item, site) {
    openViewer({title: item.title, category: site, aspect: site === 'Instagram' ? 'instagram' : item.ratio < 1 ? 'portrait' : 'landscape', description: item.note,
      credit: (item.section === 'work' ? 'Edited by ' : 'By ') + item.by})
    video.hidden = true
    player = make('iframe', 'player')
    player.src = embedUrl(item.link)
    player.title = item.title + ' by ' + item.by
    player.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media'
    player.referrerPolicy = 'strict-origin-when-cross-origin'
    player.allowFullscreen = true
    player.style.setProperty('--r', item.ratio || 1.778)
    video.after(player)
  }
  viewer.addEventListener('close', () => player?.remove())
  function linkCard(item) {
    const site = item.link.includes('vimeo') ? 'Vimeo' : item.link.includes('instagram') ? 'Instagram' : 'YouTube'
    const card = make('article', 'film')
    card.style.setProperty('--r', item.ratio || 1.778)
    const frame = make('button', 'frame')
    frame.type = 'button'
    frame.setAttribute('aria-label', 'Play ' + item.title + ' by ' + item.by)
    if (item.thumb) {
      const img = make('img')
      img.src = safeMedia(item.thumb)
      img.alt = ''
      img.loading = 'lazy'
      img.addEventListener('error', () => img.remove())
      frame.append(img)
    }
    frame.append(make('span', 'play', 'Play'))
    frame.addEventListener('click', () => openLinked(item, site))
    const credit = make('p', '', (item.section === 'work' ? 'Edited by ' : 'By ') + item.by + '. ')
    const source = make('a', '', 'Watch on ' + site)
    source.href = item.link
    source.target = '_blank'
    source.rel = 'noopener'
    credit.append(source)
    card.append(frame, make('h3', '', item.title), credit)
    if (item.note) card.append(make('p', '', item.note))
    if (paused) lockFrame(frame)
    return card
  }
  const films = showreel.video ? [showreel, ...projects] : projects
  let linked = []
  const allGroups = () => [
    ['Finished edits', [...linked, ...films.filter(item => !item.sourceFootage && !item.demo && !item.stock)]],
    ['Source footage', films.filter(item => item.sourceFootage && !item.demo)],
    ['Demo clips', films.filter(item => item.demo)],
    ['Practice footage (raw stock clips)', films.filter(item => item.stock)]
  ].filter(group => group[1].length)
  const spots = [['Brand film goes here', 'Landscape, 16:9', 1.778, '#f9bccb'], ['Reel goes here', 'Vertical, 9:16', .5625, '#ffc53d'], ['Podcast clip goes here', 'Vertical, 9:16', .5625, '#efe4ec']]
  function emptyCard([label, shape, r, bg]) {
    const card = make('div', 'film empty')
    card.style.setProperty('--r', r)
    card.style.setProperty('--bg', bg)
    const frame = make('div', 'frame')
    const text = make('b', '', label)
    text.append(make('small', '', shape))
    frame.append(text)
    card.append(frame)
    return card
  }
  let filter = 'All'
  const categories = [...new Set(films.map(item => item.category).filter(Boolean))]
  function renderFilms() {
    const groups = allGroups()
    const shown = filter === 'All' ? groups : [['', films.filter(item => item.category === filter)]]
    byId('films').replaceChildren(...(films.length || linked.length ? shown.flatMap(([heading, items]) => [
      ...(heading && groups.length > 1 ? [make('h3', 'group', heading)] : []),
      ...items.map(item => item.link ? linkCard(item) : filmCard(item, false))
    ]) : spots.map(emptyCard)))
    for (const button of byId('filters').children) button.setAttribute('aria-pressed', String(button.textContent === filter))
  }
  byId('filters').hidden = categories.length < 2
  byId('filters').replaceChildren(...['All', ...categories].map(label => {
    const button = make('button', '', label)
    button.type = 'button'
    button.addEventListener('click', () => { filter = label; renderFilms() })
    return button
  }))
  function renderWork() {
    if (films.length || linked.length) byId('work-note').textContent = paused ? 'Message me and I’ll send you the full films.' : 'Press play and turn the sound on.'
    renderFilms()
  }
  renderWork()

  // Videos added in the admin page. The built-in list shows if that service can't be reached.
  function renderFavourites(items) {
    const shown = items.filter(item => item.by && embedUrl(item.link))
    byId('favourites').hidden = !shown.length
    byId('fav-list').replaceChildren(...shown.map(linkCard))
  }
  if (location.protocol === 'file:') renderFavourites(data.favourites || [])
  else {
    fetch('/api/site?action=videos', {signal: AbortSignal.timeout(8000)})
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Unavailable')))
      .then(({videos}) => {
        renderFavourites(videos.filter(item => item.section === 'favourites'))
        linked = videos.filter(item => item.section === 'work' && embedUrl(item.link))
        if (linked.length) renderWork()
      })
      .catch(() => renderFavourites(data.favourites || []))
  }

  const services = data.services || []
  byId('service-list').replaceChildren(...services.map(item => {
    const row = make('li')
    row.append(make('h3', '', item.title), make('p', '', item.description))
    return row
  }))
  if (!services.length) {
    byId('services').hidden = true
    document.querySelector('#nav a[href="#services"]').hidden = true
  }
  for (const key of ['experience', 'honors']) {
    const rows = data[key] || []
    byId(key).hidden = !rows.length
    byId(key + '-list').replaceChildren(...rows.map(item => {
      const row = make('div')
      const main = make('div')
      main.append(make('h3', '', item.title), make('p', '', item.organization || ''))
      row.append(make('p', '', item.period || ''), main, make('p', '', item.description || ''))
      return row
    }))
  }
  byId('nav-experience').hidden = byId('experience').hidden
  const stills = data.gallery || []
  byId('gallery').hidden = !stills.length
  byId('stills').replaceChildren(...stills.map(item => filmCard(item, true)))

  // Brief builder: writes a WhatsApp message on this page and sends nothing itself.
  const kinds = [...services.map(item => item.title), 'Not sure yet']
  byId('b-kind').replaceChildren(...kinds.map((kind, i) => {
    const label = make('label')
    const input = make('input')
    input.type = 'radio'
    input.name = 'kind'
    input.id = 'kind-' + i
    input.value = kind
    label.append(input, document.createTextNode(kind))
    return label
  }))
  function message() {
    const value = id => byId(id).value.trim()
    const kind = document.querySelector('#b-kind input:checked')?.value
    return [
      'Hi ' + first + (value('b-name') ? ', this is ' + value('b-name') : '') + '. I found you through your website.',
      kind === 'Not sure yet' ? 'I have a video in mind but I’m not sure what kind yet.' : kind ? 'I need help with: ' + kind + '.' : 'I’d like to talk about a video.',
      value('b-when') && 'When I need it: ' + value('b-when'),
      value('b-more')
    ].filter(Boolean).join('\n')
  }
  const reflect = () => { byId('preview').textContent = message() }
  byId('brief').addEventListener('input', reflect)
  byId('brief').addEventListener('submit', event => {
    event.preventDefault()
    window.open('https://wa.me/' + digits + '?text=' + encodeURIComponent(message()), '_blank', 'noopener')
  })
  byId('brief').hidden = !digits
  reflect()

  const nav = byId('nav')
  const menu = byId('menu')
  const setMenu = open => {
    nav.classList.toggle('open', open)
    menu.setAttribute('aria-expanded', String(open))
    menu.textContent = open ? 'Close' : 'Menu'
  }
  menu.addEventListener('click', () => setMenu(!nav.classList.contains('open')))
  nav.addEventListener('click', event => { if (event.target.closest('a')) setMenu(false) })
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && nav.classList.contains('open')) { setMenu(false); menu.focus() }
  })
  const moved = () => byId('mast').classList.toggle('moved', scrollY > 40)
  window.addEventListener('scroll', moved, {passive: true})
  moved()
})()
