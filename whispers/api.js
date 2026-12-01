import { InputError, newRoom, view, change } from './game.js'

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
const digest = async key => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))), n => n.toString(16).padStart(2,'0')).join('')

export async function api(request, database) {
  try {
    const url = new URL(request.url)
    const match = /^\/api\/rooms\/([a-f0-9]{32})$/.exec(url.pathname)
    if (!match) return json({error: 'Комната не найдена.'}, 404)
    if (!['GET','POST'].includes(request.method)) return json({error:'Метод недоступен.'},405)
    const token = /^Bearer ([a-f0-9]{48})$/.exec(request.headers.get('Authorization') || '')?.[1]
    if (!token) return json({error:'Требуется ключ входа.'},403)
    const secret = await digest(token)
    const id = match[1]
    let input = null
    if (request.method === 'POST') {
      const body = await request.text()
      if (body.length > 8000) return json({error:'Запись слишком большая.'},413)
      try { input = JSON.parse(body) } catch { throw new InputError('Некорректная запись.') }
      if (!input || typeof input !== 'object') throw new InputError('Некорректная запись.')
    }
    if (input?.type === 'create') {
      const room = newRoom(secret, input.title, input.rule ?? '')
      await database.create(id, JSON.stringify(room))
    }
    for (let attempt = 0; attempt < 12; attempt++) {
      const row = await database.read(id)
      if (!row) return json({error:'Игра не найдена. Проверьте ссылку у ведущего.'},404)
      const room = JSON.parse(row.data)
      if (input?.type === 'create' && room.host !== secret) return json({error:'Адрес уже занят.'},409)
      if (input && input.type !== 'create') {
        change(room, secret, input)
        if (!await database.save(id, row.rev, JSON.stringify(room))) continue
      }
      const selected = url.searchParams.get('day')
      return json(view(room, secret, selected ? Number(selected) : undefined), input?.type === 'create' ? 201 : 200)
    }
    return json({error:'Стол обновляется. Повторите ещё раз.'},409)
  } catch (e) {
    if (e instanceof InputError) return json({error:e.message},e.status)
    console.error('Room request failed:', e.name)
    return json({error:'Не удалось сохранить данные. Повторите попытку.'},500)
  }
}
