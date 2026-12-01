export class InputError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

function need(value, message, status = 400) {
  if (!value) throw new InputError(message, status)
}

function field(value, limit, required = false) {
  need(typeof value === 'string', 'Проверьте текстовое поле.')
  const clean = value.trim()
  need(clean.length <= limit && (!required || clean.length > 0), 'Проверьте длину текста.')
  return clean
}

function newDay() {
  return { entries: [], done: [] }
}

export function newRoom(host, title, rule) {
  return { host, title: field(title, 64, true), rule: field(rule, 300),
    players: [], days: [newDay()], receipts: [] }
}

function identify(room, secret) {
  if (secret === room.host) return 'st'
  return room.players.find(p => p.secret === secret)?.id
}

function status(entry, day) {
  if (entry.members.every(p => entry.answers[p]?.vote === 'yes')) return 'confirmed'
  if (entry.members.some(p => entry.answers[p]?.vote === 'no' ||
      (!entry.answers[p] && day.done.includes(p)))) return 'disputed'
  return 'pending'
}

export function view(room, secret, dayNumber = room.days.length) {
  const me = identify(room, secret)
  need(me, 'Сначала войдите в игру.', 403)
  const day = room.days[dayNumber - 1]
  need(Number.isInteger(dayNumber) && day, 'Такого дня нет.')
  const entries = day.entries.filter(e => (me === 'st' || e.members.includes(me)) &&
    Object.values(e.answers).some(a => a.vote === 'yes')).map(e => ({
    id: e.id, members: e.members, occurrence: e.occurrence, time: e.time,
    status: status(e, day), omitted: e.members.filter(p => !e.answers[p] && day.done.includes(p)),
    answers: Object.fromEntries(Object.entries(e.answers).map(([id, a]) =>
      [id, me === 'st' || me === id ? a : { vote: a.vote }]))
  }))
  return { title: room.title, rule: room.rule, me, day: dayNumber,
    current: room.days.length, players: room.players.map(p => ({id: p.id, name: p.name})),
    done: me === 'st' ? day.done : day.done.filter(p => p === me), entries }
}

function sortedMembers(room, me, others) {
  need(Array.isArray(others) && others.length > 0 &&
    others.every(id => id !== me && room.players.some(p => p.id === id)), 'Выберите собеседника.')
  return [...new Set([me, ...others])].sort()
}

function logEntry(room, day, me, others, note) {
  const members = sortedMembers(room, me, others)
  const family = day.entries.filter(e => e.members.join('/') === members.join('/'))
  let e = family.find(x => x.answers[me]?.vote !== 'yes' &&
    Object.values(x.answers).some(a => a.vote === 'yes'))
  if (!e) {
    need(day.entries.length < 400, 'Журнал этого дня заполнен.')
    e = { id: crypto.randomUUID(), time: Date.now(), members, occurrence: 1 + (family.at(-1)?.occurrence || 0), answers: {} }
    day.entries.push(e)
  }
  e.answers[me] = { vote: 'yes', note: field(note ?? '', 1000) }
}

export function change(room, secret, input) {
  const me = identify(room, secret)
  const type = input.type
  need(typeof input.tx === 'string' && /^[a-f0-9]{32}$/.test(input.tx), 'Некорректный номер операции.')
  const receipt = secret + '.' + input.tx
  if (room.receipts.includes(receipt)) return
  if (type === 'join') {
    if (me) return
    const name = field(input.name, 32, true).normalize('NFC')
    need(!room.players.some(p => p.name.toLocaleLowerCase() === name.toLocaleLowerCase()), 'Это имя уже занято. Откройте прежний браузер или выберите другое имя.', 409)
    need(room.players.length < 32, 'В игре уже 32 игрока.')
    room.players.push({ id: crypto.randomUUID(), name, secret })
  } else {
    need(me, 'Вход в эту игру не найден.', 403)
    const day = room.days[input.day - 1]
    need(Number.isInteger(input.day) && day, 'Такого дня нет.')
    if (type === 'advance') {
      need(me === 'st', 'Только для ведущего.', 403)
      need(input.day === room.days.length, 'Новый день уже начался.', 409)
      need(room.days.length < 30, 'Достигнут предел дней.')
      room.days.push(newDay())
    } else {
      need(me !== 'st', 'Ответ может дать только участник.', 403)
      if (type === 'log') logEntry(room, day, me, input.others, input.note)
      else if (type === 'finish') {
        need(typeof input.done === 'boolean', 'Неизвестный ответ.')
        day.done = day.done.filter(id => id !== me)
        if (input.done) day.done.push(me)
      } else {
        const entry = day.entries.find(e => e.id === input.entry)
        need(entry?.members.includes(me), 'Запись недоступна.', 403)
        if (type === 'answer') {
          need(['yes','no'].includes(input.vote), 'Выберите ответ.')
          entry.answers[me] = { vote: input.vote, note: field(input.note ?? entry.answers[me]?.note ?? '', 1000) }
        } else if (type === 'correct') {
          const members = sortedMembers(room, me, input.others)
          if (members.join('/') !== entry.members.join('/')) {
            entry.answers[me] = { vote: 'no', note: '' }
            logEntry(room, day, me, input.others, input.note)
          } else entry.answers[me] = { vote:'yes', note: field(input.note ?? '', 1000) }
        } else throw new InputError('Неизвестная операция.')
      }
    }
  }
  room.receipts.push(receipt)
}
