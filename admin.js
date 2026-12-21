(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const make = (tag, className, text) => {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text != null) node.textContent = text
    return node
  }
  const names = {youtube: 'YouTube', vimeo: 'Vimeo', instagram: 'Instagram'}
  let videos = []
  let found = null
  let checked = ''
  let editing = ''
  let timer

  function say(text, bad = false) {
    clearTimeout(timer)
    $('message').textContent = text
    $('message').classList.toggle('bad', bad)
    if (text) timer = setTimeout(() => say(''), bad ? 9000 : 4000)
  }
  async function call(action, body) {
    let response
    try {
      response = await fetch('/api/site?action=' + action, body
        ? {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)}
        : {cache: 'no-store'})
    } catch { throw new Error('No connection. Check your internet and try again.') }
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      const error = new Error(data.error || 'Something went wrong. Try again.')
      error.status = response.status
      throw error
    }
    return data
  }
  // Runs one request with its button switched off, and reports any problem.
  async function run(button, task) {
    if (button?.disabled) return
    if (button) button.disabled = true
    try { await task() }
    catch (error) {
      if (error.status === 401 && !$('panel').hidden) show('login')
      say(error.message, true)
    } finally { if (button) button.disabled = false }
  }
  function show(view) {
    $('loading').hidden = true
    $('login').hidden = view !== 'login'
    $('panel').hidden = $('logout').hidden = view !== 'panel'
    if (view === 'login') $('password').focus()
  }

  function field(id, label, value, limit, hint) {
    const box = make('div')
    const caption = make('label', '', label)
    const input = make('input')
    caption.htmlFor = input.id = id
    input.maxLength = limit
    input.value = value || ''
    input.autocomplete = 'off'
    box.append(caption, input)
    if (hint) input.placeholder = hint
    return {box, input}
  }
  // The same fields serve adding and editing.
  function detailsForm(prefix, video) {
    const node = make('div')
    const title = field(prefix + '-title', 'Title', video.title, 120)
    const by = field(prefix + '-by', 'Who made it', video.section === 'work' ? '' : video.by, 80, 'Person or channel name')
    const note = field(prefix + '-note', 'Short note (optional)', video.note, 200)
    const set = make('fieldset')
    set.append(make('legend', '', 'Where should it go?'))
    const radios = [['favourites', 'Edits I love: made by someone else'], ['work', 'My work: edited by Abdullah Karim']].map(([value, text]) => {
      const label = make('label', 'pick')
      const input = make('input')
      input.type = 'radio'
      input.name = prefix + '-section'
      input.value = value
      input.checked = (video.section || 'favourites') === value
      label.append(input, text)
      set.append(label)
      return input
    })
    const mineLabel = make('label', 'pick')
    const mine = make('input')
    mine.type = 'checkbox'
    mine.checked = video.section === 'work'
    mineLabel.append(mine, 'Yes, Abdullah edited this video himself')
    const section = () => radios.find(input => input.checked).value
    const reflect = () => {
      mineLabel.hidden = section() !== 'work'
      by.box.hidden = section() === 'work'
    }
    set.addEventListener('change', reflect)
    node.append(set, mineLabel, title.box, by.box, note.box)
    reflect()
    return {node, read: () => ({section: section(), mine: mine.checked, title: title.input.value, by: by.input.value, note: note.input.value})}
  }
  function thumb(video) {
    if (!video.thumb) return make('div', 'thumb', names[video.provider])
    const img = make('img', 'thumb')
    img.src = video.thumb
    img.alt = ''
    return img
  }

  function button(text, className, action) {
    const node = make('button', className, text)
    node.type = 'button'
    node.addEventListener('click', () => action(node))
    return node
  }
  const change = (node, action, body, done) => run(node, async () => {
    videos = (await call(action, body)).videos
    editing = ''
    render()
    say(done)
  })
  function item(video, index, siblings) {
    const row = make('li', video.hidden ? 'off' : '')
    const top = make('div', 'item')
    const text = make('div')
    const link = make('a', '', names[video.provider])
    link.href = video.link
    link.target = '_blank'
    link.rel = 'noopener'
    const by = make('p', '', 'By ' + video.by + '. ')
    by.append(link)
    if (video.hidden) by.append(' ', make('span', 'tag', 'Hidden'))
    text.append(make('h3', '', video.title), by)
    top.append(thumb(video), text)
    row.append(top)
    const tools = make('div', 'tools')
    if (editing === video.id) {
      const form = detailsForm('edit', video)
      tools.append(
        button('Save changes', 'solid', node => change(node, 'edit', {id: video.id, ...form.read()}, 'Changes saved.')),
        button('Cancel', '', () => { editing = ''; render() }))
      row.append(form.node, tools)
      return row
    }
    const up = button('Move up', '', node => change(node, 'move', {id: video.id, step: -1}, 'Order saved.'))
    const down = button('Move down', '', node => change(node, 'move', {id: video.id, step: 1}, 'Order saved.'))
    up.disabled = index === 0
    down.disabled = index === siblings.length - 1
    const remove = button('Remove', 'danger', () => {
      const yes = button('Yes, remove it', 'danger', node => change(node, 'remove', {id: video.id}, 'Video removed.'))
      tools.replaceChildren(yes, button('Keep it', '', () => render()))
      yes.focus()
    })
    tools.append(
      button('Edit', '', () => { editing = video.id; render(); $('edit-title').focus() }),
      button(video.hidden ? 'Show on site' : 'Hide', '', node => change(node, 'hide', {id: video.id, hidden: !video.hidden}, video.hidden ? 'Video is showing again.' : 'Video hidden.')),
      up, down, remove)
    for (const node of tools.children) node.setAttribute('aria-label', node.textContent + ': ' + video.title)
    row.append(tools)
    return row
  }
  function render() {
    for (const section of ['work', 'favourites']) {
      const rows = videos.filter(video => video.section === section)
      $('list-' + section).replaceChildren(...(rows.length ? rows.map(item) : [make('li', 'none', 'No videos here yet. Paste a link above to add one.')]))
    }
  }

  let addForm
  function closeFound() {
    found = null
    $('found').hidden = true
    $('fields').replaceChildren()
  }
  const check = () => run($('check'), async () => {
    const link = $('link').value.trim()
    if (!link) throw new Error('Paste a video link first.')
    closeFound()
    checked = link
    const {video} = await call('preview', {link})
    if ($('link').value.trim() !== link) return
    found = video
    const text = make('div')
    text.append(make('h3', '', video.title || names[video.provider] + ' video'), make('p', 'hint', video.title ? (video.by ? 'By ' + video.by : '') : 'Instagram doesn’t share the details, so add the title and name yourself.'))
    $('preview').replaceChildren(thumb(video), text)
    addForm = detailsForm('add', video)
    $('fields').replaceChildren(addForm.node)
    $('found').hidden = false
  })
  $('check').addEventListener('click', check)
  $('link').addEventListener('paste', () => setTimeout(check))
  $('link').addEventListener('input', () => { if (found && $('link').value.trim() !== checked) closeFound() })
  $('cancel').addEventListener('click', () => { closeFound(); $('link').value = '' })
  $('add').addEventListener('submit', event => {
    event.preventDefault()
    if (!found) return check()
    run($('save'), async () => {
      videos = (await call('add', {link: checked, ...addForm.read()})).videos
      closeFound()
      $('link').value = ''
      render()
      say('Added. It will be on the site within a few seconds.')
    })
  })

  async function load() {
    videos = (await call('admin')).videos
    show('panel')
    render()
  }
  $('login').addEventListener('submit', event => {
    event.preventDefault()
    run($('login').querySelector('button'), async () => {
      await call('login', {password: $('password').value})
      $('password').value = ''
      say('')
      await load()
    })
  })
  $('logout').addEventListener('click', () => run($('logout'), async () => {
    await call('logout', {})
    videos = []
    closeFound()
    render()
    show('login')
  }))
  load().catch(error => {
    show('login')
    if (error.status !== 401) say(error.message, true)
  })
})()
