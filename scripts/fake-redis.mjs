// Just enough Redis for local use and tests.
export function fakeRedis(initial = {}, save = () => {}) {
  const data = new Map(Object.entries(initial))
  const live = key => {
    const entry = data.get(key)
    if (entry?.until && entry.until < Date.now()) { data.delete(key); return undefined }
    return entry
  }
  return ([name, key, ...rest]) => {
    let result
    if (name === 'GET') return live(key)?.value ?? null
    if (name === 'SET') {
      if (rest.includes('NX') && live(key)) return null
      const ex = rest.indexOf('EX')
      data.set(key, {value: String(rest[0]), until: ex > 0 ? Date.now() + Number(rest[ex + 1]) * 1000 : 0})
      result = 'OK'
    } else if (name === 'INCR') {
      const entry = live(key) || {until: 0}
      result = Number(entry.value || 0) + 1
      data.set(key, {...entry, value: String(result)})
    } else if (name === 'EXPIRE') {
      const entry = live(key)
      if (entry) entry.until = Date.now() + Number(rest[0]) * 1000
      result = entry ? 1 : 0
    } else if (name === 'DEL') result = data.delete(key) ? 1 : 0
    else throw new Error('Unsupported command ' + name)
    save(Object.fromEntries(data))
    return result
  }
}
