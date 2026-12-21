(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const make = (tag, cls, text) => {
    const node = document.createElement(tag)
    if (cls) node.className = cls
    if (text != null) node.textContent = text
    return node
  }
  const sectionDefs = {
    profile: {
      label:'Profile', help:'Your identity, contact details, portrait, and résumé.',
      fields:[
        ['name','Display name'],['title','Professional title'],['headline','Opening headline'],
        ['location','Location'],['phone','Phone and WhatsApp (with country code)','tel'],['bio','Biography','textarea'],['specialties','Specialties (separate with commas)','long'],
        ['experienceLabel','Experience badge'],['languages','Languages (separate with commas)','long'],['email','Enquiry email','email'],
        ['instagram','Instagram link','social'],['linkedin','LinkedIn link','social'],['youtube','YouTube link','social'],
        ['portrait','Portrait','image'],['resume','Résumé','pdf']
      ]
    },
    showreel:{
      label:'Showreel',help:'The featured video visitors can play from the opening section.',
      fields:[['title','Reel title'],['duration','Duration (mm:ss)'],['description','Reel notes','textarea'],['credit','Your credit'],['fps','Frame rate (optional)','fps'],['video','Showreel video','video'],['poster','Poster image','image'],['demo','Label as demo footage','boolean']]
    },
    projects:{
      label:'Projects', singular:'project',help:'Add work, change the order, and set a cover and video for each edit.',
      fields:[['title','Project title'],['category','Category','category'],['duration','Duration (mm:ss)'],['description','Edit notes','textarea'],['credit','Your credit'],['fps','Frame rate (optional)','fps'],['companionId','Paired clip (optional)','companion'],['sourceFootage','This clip is source footage','boolean'],['video','Video','video'],['poster','Poster image','image'],['demo','Label as demo footage','boolean']]
    },
    services:{label:'Services',singular:'service',help:'Set the editing services shown on your homepage.',fields:[['title','Service name'],['description','What you offer','textarea']]},
    experience:{
      label:'Experience',singular:'entry',help:'Use the order controls to arrange your work and education history.',
      fields:[['title','Role or qualification'],['organization','Studio, client, or institution'],['period','Dates'],['description','Details','textarea']]
    },
    gallery:{
      label:'Stills',singular:'still',help:'Add stills, behind-the-scenes shots, or frames from your edits.',
      fields:[['title','Caption'],['description','Image description','textarea'],['image','Gallery image','image']]
    },
    honors:{
      label:'Credentials',singular:'credential',help:'List course completions, professional certifications, screenings or awards.',
      fields:[['title','Credential or award'],['organization','Awarding organization'],['period','Year or date'],['description','Details','textarea']]
    }
  }
  const categories = ['Commercial','Podcast','Cinematic short','Source footage','Motion graphics','Reel editing','Advertisements','Cinematic shorts']
  const pendingFiles = new Map()
  const mediaTypes = {
    image:{accept:'image/jpeg,image/png,image/webp,image/avif,image/gif',extension:/\.(jpe?g|png|webp|avif|gif)$/i},
    video:{accept:'video/mp4,video/webm,video/quicktime,video/ogg',extension:/\.(mp4|m4v|webm|mov|og[gv])$/i},
    pdf:{accept:'application/pdf',extension:/\.pdf$/i}
  }
  let config
  let revision = 0
  let section = 'profile'
  const selected = {}
  let dirty = false
  let busy = false
  const announce = text => { $('feedback').textContent = text }
  const state = text => { $('state').textContent = text }
  function modified() {
    dirty = true
    state('Unsaved changes')
    announce('')
  }
  function setBusy(value) {
    busy = value
    $('save').disabled = value
    $('export').disabled = value
    $('editor').inert = value
    $('collection').inert = value
    $('sections').inert = value
  }
  function rowForCurrentSection() {
    if (!sectionDefs[section].singular) return config[section]
    return config[section][selected[section] || 0]
  }
  function button(text, action, cls) {
    const el = make('button', cls, text)
    el.type = 'button'
    el.addEventListener('click',action)
    return el
  }
  function renderNav() {
    $('sections').replaceChildren(...Object.entries(sectionDefs).map(([key,def]) => {
      const node = button(def.label, () => {
        section = key
        render()
      })
      if (key === section) node.setAttribute('aria-current','page')
      return node
    }))
  }
  function renderCollection(def) {
    const parent = $('collection')
    parent.replaceChildren()
    if (!def.singular) return
    const items = config[section]
    const index = Math.max(0,Math.min(selected[section] || 0,items.length - 1))
    selected[section] = index
    const controls = make('div','compact')
    const label = make('label',null,'Choose '+def.singular)
    const select = make('select')
    if (!items.length) select.append(new Option('No entries yet',''))
    items.forEach((row,i) => select.append(new Option((i+1)+'. '+(row.title || 'Untitled'),String(i))))
    select.disabled = !items.length
    select.value = items.length ? String(index) : ''
    select.addEventListener('change', () => {
      selected[section] = Number(select.value)
      render()
    })
    label.append(select)
    const add = button('Add '+def.singular, () => {
      const item = Object.fromEntries(def.fields.map(([key,,type]) => [key,type === 'boolean' ? false : '']))
      item.title = 'Untitled '+def.singular
      item.id = 'item-'+crypto.randomUUID()
      if (section === 'projects') item.category = categories[0]
      items.push(item)
      selected[section] = items.length - 1
      modified()
      render()
      $('field-title')?.select()
    })
    function reorder(step) {
      const target = index + step
      if (target < 0 || target >= items.length) return
      const moved = items.splice(index,1)[0]
      items.splice(target,0,moved)
      selected[section] = target
      modified()
      render()
    }
    const earlier = button('Earlier',() => reorder(-1))
    const later = button('Later',() => reorder(1))
    earlier.disabled = index <= 0
    later.disabled = index >= items.length - 1
    const deleteControls = make('div','delete-controls')
    const remove = button('Remove',() => {
      const confirm = button('Remove entry',() => {
        items.splice(index,1)
        selected[section] = Math.max(0,index-1)
        modified()
        render()
      },'danger')
      const cancel = button('Cancel',() => {
        deleteControls.replaceChildren(remove)
        remove.focus()
      })
      deleteControls.replaceChildren(confirm,cancel)
      cancel.focus()
    })
    remove.disabled = !items.length
    deleteControls.append(remove)
    controls.append(label,add,earlier,later,deleteControls)
    parent.append(controls)
  }
  function normalizedLink(raw, allowLocal) {
    if (!raw) return true
    if (allowLocal && raw.startsWith('upload:')) return true
    try {
      if (!allowLocal) return ['http:','https:'].includes(new URL(raw).protocol)
      const url = new URL(raw, document.baseURI)
      if (['https:','http:'].includes(url.protocol)) return true
      return location.protocol === 'file:' && !/^[a-z][\w+.\-]*:/i.test(raw)
    } catch { return false }
  }
  function setPreview(container, value, type) {
    const marker = String(value || '')
    container.dataset.value = marker
    container.replaceChildren()
    if (!marker || !normalizedLink(marker,true)) return
    window.PortfolioStore.mediaUrl(marker,pendingFiles).then(url => {
      if (!url || container.dataset.value !== marker) return
      if (type === 'pdf') {
        const link = make('a',null,'Open résumé preview')
        link.href = url
        link.target = '_blank'
        link.rel = 'noopener'
        container.replaceChildren(link)
        return
      }
      const preview = make(type === 'image' ? 'img' : 'video')
      if (type === 'image') preview.alt = 'Selected image preview'
      else { preview.controls = true; preview.playsInline = true; preview.preload = 'metadata' }
      preview.addEventListener('error',() => {
        if (container.dataset.value === marker) container.replaceChildren(make('p','help','Preview unavailable. Check the address and file format.'))
      })
      preview.src = url
      container.replaceChildren(preview)
    }).catch(() => {
      if (container.dataset.value === marker) container.textContent = 'Preview unavailable in this browser.'
    })
  }
  function mediaField(row, key, title, type) {
    const field = make('div','field wide media')
    const caption = make('label',null,title)
    caption.htmlFor = 'field-'+key
    const url = make('input')
    url.id = caption.htmlFor
    url.type = 'text'
    url.placeholder = type === 'video' ? 'Direct video URL or assets/edit.mp4' : 'Web address or asset path'
    const current = row[key] || ''
    const uploaded = current.startsWith('upload:')
    url.value = uploaded ? '' : current
    const desc = make('p','help',uploaded ? 'Uploaded file: '+current.split('/').pop() : type === 'video' ? 'Use a playable media file such as MP4 (H.264).' : '')
    const preview = make('div','media-preview')
    const ops = make('div','media-ops')
    const fileLabel = make('label','upload','Choose file')
    const file = make('input')
    file.type = 'file'
    file.accept = mediaTypes[type].accept
    file.setAttribute('aria-label','Upload '+title)
    file.addEventListener('change',() => {
      const source = file.files[0]
      if (!source) return
      if (!mediaTypes[type].extension.test(source.name) || !source.size) {
        announce('Choose a supported '+type+' file that contains data.')
        file.value = ''
        return
      }
      const filename = source.name.replace(/[^a-zA-Z0-9._-]+/g,'-').replace(/^[.-]+/,'').slice(-110) || 'media'
      const token = 'upload:'+crypto.randomUUID()+'/'+filename
      pendingFiles.set(token, source)
      row[key] = token
      modified()
      render()
    })
    fileLabel.append(file)
    const remove = button('Clear',() => {
      row[key] = ''
      modified()
      render()
    },'media-remove')
    remove.disabled = !current
    ops.append(fileLabel,remove)
    url.addEventListener('input',() => {
      row[key] = url.value.trim()
      desc.textContent = ''
      remove.disabled = !row[key]
      modified()
    })
    url.addEventListener('change',() => setPreview(preview,row[key],type))
    field.append(caption,url,ops,desc,preview)
    setPreview(preview,current,type)
    return field
  }
  function fieldFor(row,[key,title,type]) {
    if (mediaTypes[type]) return mediaField(row,key,title,type)
    const container = make('div','field'+(['textarea','long','boolean'].includes(type) ? ' wide' : ''))
    const label = make('label',null,title)
    let input
    const id = 'field-'+key
    if (type === 'boolean') {
      label.className = 'check'
      input = make('input')
      input.type = 'checkbox'
      input.checked = !!row[key]
      input.addEventListener('change',() => { row[key] = input.checked; modified() })
      label.prepend(input)
      container.append(label)
      return container
    } else if (type === 'companion') {
      input = make('select')
      input.append(new Option('None', ''))
      config.projects.filter(item => item.id && item !== row).forEach(item => input.append(new Option(item.title, item.id)))
    } else if (type === 'category') {
      input = make('select')
      const options = [...new Set([...categories,row[key]].filter(Boolean))]
      options.forEach(c => input.append(new Option(c,c)))
    } else if (type === 'textarea') {
      input = make('textarea')
      input.rows = 3
    } else {
      input = make('input')
      input.type = type === 'email' ? 'email' : type === 'tel' ? 'tel' : type === 'fps' ? 'number' : 'text'
      if (type === 'fps') {
        input.min = '1'
        input.max = '240'
        input.step = 'any'
        input.placeholder = 'For frame stepping, e.g. 24'
      }
      if (key === 'credit') input.placeholder = 'e.g. Editing and color by Abdullah Karim'
    }
    input.id = id
    label.htmlFor = id
    input.value = Array.isArray(row[key]) ? row[key].join(', ') : (row[key] || '')
    input.addEventListener('input',() => {
      row[key] = input.value
      if (key === 'title' && sectionDefs[section].singular) {
        const choice = $('collection').querySelector('select')
        if (choice.selectedOptions[0]) choice.selectedOptions[0].textContent = (choice.selectedIndex+1)+'. '+(input.value || 'Untitled')
      }
      modified()
    })
    container.append(label,input)
    return container
  }
  function render() {
    renderNav()
    const def = sectionDefs[section]
    $('section-name').textContent = def.label
    $('section-help').textContent = def.help
    renderCollection(def)
    const row = rowForCurrentSection()
    const content = row ? def.fields.map(field => fieldFor(row,field)) : [make('p','empty wide','This section has no entries yet.')]
    $('fields').replaceChildren(...content)
  }
  function validate() {
    for (const [key,def] of Object.entries(sectionDefs)) {
      const group = def.singular ? config[key] : [config[key]]
      for (let i=0;i<group.length;i++) {
        const row = group[i]
        for (const [prop,title,type] of def.fields) {
          const value = row[prop]
          const message = type === 'fps' && value && !(Number(value) >= 1 && Number(value) <= 240) ? 'Use the source frame rate between 1 and 240.'
            : (type === 'social' && !normalizedLink(value,false)) ? 'Enter a full web address.'
            : (mediaTypes[type] && !normalizedLink(value,true)) ? 'Use a web address, asset path, or uploaded file.'
            : (type === 'tel' && value.replace(/\D/g,'').length < 11) ? 'Enter the number with its country code, such as +91 followed by ten digits.'
            : (type === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) ? 'Enter a valid email address.'
            : ''
          if (message) {
            section = key
            selected[key] = i
            render()
            $('field-'+prop)?.focus()
            throw new Error(def.label+' / '+title+'. '+message)
          }
        }
      }
    }
  }
  async function save() {
    validate()
    if (dirty) {
      revision = await window.PortfolioStore.saveDraft(config,pendingFiles,revision)
      pendingFiles.clear()
      dirty = false
    }
    state('Saved locally')
  }
  async function perform(action) {
    if (busy) return
    setBusy(true)
    try { await action() }
    catch (error) { announce(error?.message || 'The operation could not finish.') }
    finally { setBusy(false) }
  }
  $('editor').addEventListener('submit',event => {
    event.preventDefault()
    $('save').click()
  })
  $('save').addEventListener('click',() => perform(async () => {
    await save()
    announce('Draft saved. Choose Preview portfolio to see it. The public homepage shows the published version.')
  }))
  $('export').addEventListener('click',() => perform(async () => {
    await save()
    const blob = await window.PortfolioZip.exportSite(config,{
      getBlob:window.PortfolioStore.getBlob,
      onProgress:announce
    })
    const link = make('a')
    const url = URL.createObjectURL(blob)
    link.href = url
    link.download = 'abdullah-karim-portfolio.zip'
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url),60000)
    announce('Website ZIP downloaded. Extract and deploy its files to publish this version.')
  }))
  window.addEventListener('beforeunload', event => {
    if (dirty) {event.preventDefault();event.returnValue = ''}
  })
  window.PortfolioStore.readDraft().then(draft => {
    config = draft.data
    revision = draft.revision
    state(revision ? 'Saved locally' : 'Site version')
    render()
  }).catch(() => announce('This browser could not open the portfolio settings. Reload to try again.'))
})()
