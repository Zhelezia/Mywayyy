import { pagesTable } from './table.js'
import { realtime } from './relay.js'
import siteConfig from '../botc-web/js/site-config.js'

const table=pagesTable({storage:localStorage,bus:realtime(siteConfig.supabaseUrl,siteConfig.supabaseAnonKey),
  lock:(name,fn)=>navigator.locks.request(name,fn)})
const root = document.querySelector('#app')
const dialog = document.querySelector('#dialog')
const modal = document.querySelector('#modal')
const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), v => v.toString(16).padStart(2,'0')).join('')
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const labels = {confirmed:'Подтверждено',pending:'Ждём ответ',disputed:'Расхождение'}
const roomId = value => /^[a-f0-9]{32}$/.test(value || '')
let room = new URLSearchParams(location.hash.slice(1)).get('room')
let token = roomId(room) ? localStorage.getItem('wl-key-' + room) : null
let model, selectedDay, person = '', filter = '', busy = false, generation = 0, noticeTimer
let screenLock
async function keepHostAwake() {
  if(model?.me!=='st'||document.hidden||!navigator.wakeLock||screenLock) return
  try {
    screenLock=await navigator.wakeLock.request('screen')
    screenLock.addEventListener('release',()=>{screenLock=null},{once:true})
  } catch { /* The host can still keep the tab open with system sleep disabled. */ }
}
const name = id => model.players.find(p => p.id === id)?.name || 'Игрок'
const title = (kicker, label, lead='') => `<section class="hero"><p class="kicker">${esc(kicker)}</p><h1>${esc(label)}</h1>${lead ? '<p class="lede">'+esc(lead)+'</p>' : ''}</section>`
const button = (action,text,primary=false) => `<button type="button" data-action="${action}" class="${primary?'primary':''}">${esc(text)}</button>`
const href = (id,share=false) => {
  const u = new URL(share && window.WHISPER_PUBLIC ? window.WHISPER_PUBLIC : location.href)
  u.search = ''; u.hash = new URLSearchParams({room:id,key:table.publicKey(id)}).toString()
  return u.href
}
function notice(message) {
  const target = document.querySelector('#notice')
  clearTimeout(noticeTimer); target.textContent = message
  if (message) noticeTimer = setTimeout(()=> {target.textContent=''}, 6000)
}
function alertText(message) {
  const target = (dialog.open ? modal : root).querySelector('[role="alert"]')
  if (target) target.textContent = message
  else notice(message)
}
function remember() {
  localStorage.setItem('wl-key-'+room,token)
  const recent = JSON.parse(localStorage.getItem('wl-recent') || '[]').filter(r=>r.id !== room)
  recent.unshift({id:room,title:model.title,who:model.me === 'st'?'Ведущий':name(model.me)})
  localStorage.setItem('wl-recent', JSON.stringify(recent.slice(0,12)))
}
async function request(payload=null,day=selectedDay) {
  return table.request(room,token,payload,day)
}
function accept(next) {
  const changed = JSON.stringify(model) !== JSON.stringify(next)
  model = next
  if (changed) render()
  keepHostAwake()
  const sync = document.querySelector('#sync')
  if (sync) sync.textContent = 'Синхронизировано'
}
function friendly(error) {return error.status ? error.message : 'Нет связи с журналом. Проверьте подключение.'}
async function mutate(payload, close=true) {
  if (busy) return false
  busy=true; generation++
  const key = 'wl-outbox-'+room
  let prior = sessionStorage.getItem(key)
  if (prior) {
    const old = JSON.parse(prior)
    if (JSON.stringify(old.payload) !== JSON.stringify(payload)) {
      try {
        await request({...old.payload,tx:old.tx},null)
        sessionStorage.removeItem(key)
        prior=null
      } catch (e) {
        if (e.status && e.status<500) sessionStorage.removeItem(key)
        busy=false; alertText(friendly(e));return false
      }
    }
  }
  const tx = prior ? JSON.parse(prior).tx : hex(16)
  sessionStorage.setItem(key,JSON.stringify({payload,tx}))
  const changedButtons=[...(dialog.open?dialog:root).querySelectorAll('button:not(:disabled)')]
  changedButtons.forEach(b=>b.disabled=true)
  try {
    let next
    try { next = await request({...payload,tx},payload.type==='advance'?null:selectedDay) }
    catch (e) {
      if (e.status && e.status<500) throw e
      next = await request({...payload,tx},payload.type==='advance'?null:selectedDay)
    }
    sessionStorage.removeItem(key)
    if (payload.type==='advance') selectedDay=undefined
    if (close && dialog.open) dialog.close()
    accept(next); remember()
    return true
  } catch (e) {
    if (e.status && e.status<500) sessionStorage.removeItem(key)
    alertText(friendly(e))
    return false
  } finally {busy=false;changedButtons.forEach(b=>b.disabled=false)}
}
let polling=false
async function refresh(force=false) {
  if (!roomId(room)||!token||busy||(!force && document.hidden)) return
  if(polling && !force) return
  polling=true
  const seq=++generation
  try {
    const next=await request()
    if (seq!==generation || busy) return
    accept(next)
  } catch (e) {
    if (seq!==generation || busy) return
    const sync=document.querySelector('#sync')
    if (sync) sync.textContent = friendly(e)
    else alertText(friendly(e))
  } finally {polling=false}
}
function home() {
  const recent = JSON.parse(localStorage.getItem('wl-recent')||'[]')
  root.innerHTML=title('Blood on the Clocktower','Журнал шёпота','Игроки отмечают, с кем говорили. Ведущий получает сводку по каждому дню.')+`
  <div class="landing"><section class="panel"><h2>Открыть стол</h2><form id="create">
  <label class="field">Название игры<input name="title" value="New World Chaos" maxlength="64" required></label>
  <label class="field">Что считать беседой <small>По желанию. Правило увидит весь стол.</small><textarea name="rule" maxlength="300" placeholder="Например, учитываем только разговоры один на один."></textarea></label>
  <p class="error" role="alert"></p><button class="primary">Создать игру</button></form></section>
  <section class="guide"><h2>За столом</h2>
  <p><strong>Вход по одному QR-коду</strong>Каждый открывает ссылку на своём телефоне и вводит игровое имя.</p>
  <p><strong>Две стороны разговора</strong>Достаточно выбрать собеседника. Он увидит запрос и сможет подтвердить или поправить запись.</p>
  <p><strong>Сводка для ведущего</strong>Держите игру открытой на своём устройстве. В этом браузере сохраняются отчёты, к которым можно вернуться после игры.</p>
  </section></div>`+(recent.length?`<section class="report"><h2>Ваши игры</h2><div class="actions members">${recent.map(r=>`<a class="button" href="${esc(href(r.id))}">${esc(r.title)} · ${esc(r.who)}</a>`).join('')}</div></section>`:'')
}
function joinScreen() {
  root.innerHTML=title('New World Chaos','Вход в игру','Откройте ссылку в том браузере, которым будете пользоваться за столом.')+`
  <div class="landing"><section class="panel"><h2>Как вас записать?</h2><form id="join">
  <label class="field">Игровое имя<input name="name" maxlength="32" autocomplete="off" placeholder="Имя за столом" required></label>
  <p class="error" role="alert"></p><button class="primary">Присоединиться</button></form></section></div>`
}
function dayBar(st) {
  const days = model.current
  return `<div class="bar"><label>Игровой день <select aria-label="Игровой день" id="day">${Array.from({length:days},(_,i)=>`<option value="${i+1}" ${model.day===i+1?'selected':''}>День ${i+1}</option>`).join('')}</select></label>
  <div class="actions">${st ? button('invite','Пригласить игроков',true) : button('log','Записать беседу',true)}</div></div>
  ${model.rule ? '<p class="rule"><strong>Правило стола.</strong> '+esc(model.rule)+'</p>' : ''}`
}
function answerLabel(entry,id) {
  const vote=entry.answers[id]?.vote
  if (vote==='yes') return 'подтверждает'
  if (vote==='no') return 'оспаривает'
  if (entry.omitted.includes(id)) return 'сдал журнал без этой записи'
  return 'пока без ответа'
}
function entryCard(e,st) {
  const mine=e.answers[model.me]
  const others = e.members.filter(id=>id!==model.me)
  const people = (st?e.members:others).map(p=>esc(name(p))).join(', ')
  const at=new Date(e.time).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})
  return `<article class="entry ${e.status}" data-entry="${e.id}"><div class="rowhead"><h3>${people}</h3><span class="pill">${labels[e.status]}</span></div>
  <p class="meta">${e.members.length>2?'Группа':'Тет-а-тет'} · Беседа ${e.occurrence} в этом составе · Внесена в ${at}</p>
  <p class="meta">${e.members.map(p=>esc(name(p))+' — '+answerLabel(e,p)).join(' · ')}</p>
  ${Object.entries(e.answers).filter(([,a])=>a.note).map(([id,a])=>`<p class="note"><b>${esc(name(id))} ведущему.</b> ${esc(a.note)}</p>`).join('')}
  ${st?'':`<div class="actions">${mine?.vote!=='yes'?button('yes','Подтвердить',true):''}${mine?.vote!=='no'?button('no',mine?.vote==='yes'?'Отозвать запись':'Такой беседы не было'):''}${button('edit','Исправить')}</div>`}</article>`
}
function render() {
  if (!model) return
  const st = model.me==='st', entries=model.entries
  const list=entries.filter(e=>(!person||e.members.includes(person)) && (!filter||e.status===filter))
  const wait=model.players.filter(p=>!model.done.includes(p.id))
  const counts=Object.fromEntries(Object.keys(labels).map(k=>[k,entries.filter(e=>e.status===k).length]))
  const metrics=`<div class="metrics">${[['confirmed','Подтверждено'],['pending','Ждём ответ'],['disputed','Расхождения']].map(([k,l])=>`<div class="metric"><b>${counts[k]}</b><small>${l}</small></div>`).join('')}</div>`
  let controls = ''
  if (st) {
    controls = `<div class="members"><b>Журнал сдали ${model.done.length} из ${model.players.length}.</b> ${wait.length?'Ещё заполняют: '+wait.map(p=>esc(p.name)).join(', ')+'.':''}</div>
    <div class="rowhead"><h2>Беседы за день</h2>${button('export','Скачать отчёт')}</div>
    <div class="filters"><label>Игрок <select id="person"><option value="">Весь стол</option>${model.players.map(p=>`<option value="${p.id}" ${person===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label>
    <label>Статус <select id="filter"><option value="">Все записи</option>${Object.entries(labels).map(([k,l])=>`<option value="${k}" ${filter===k?'selected':''}>${l}</option>`).join('')}</select></label></div>`
    if (person) {
      const contacts=new Set(entries.filter(e=>e.status==='confirmed'&&e.members.includes(person)).flatMap(e=>e.members.filter(p=>p!==person)))
      controls+=`<p class="summary"><b>${esc(name(person))} · подтверждённые собеседники</b><br>${contacts.size?[...contacts].map(p=>esc(name(p))).join(', '):'Пока никого'}</p>`
    }
  } else {
    const done=model.done.includes(model.me)
    controls=`<div class="rowhead"><h2>Мои беседы</h2>${button('finish',done?'Открыть журнал снова':'Я записал все беседы')}</div>
    <p class="summary">${done?'Журнал сдан. Вы ещё можете поправить запись.':'Отметьте, когда запишете все беседы за день. Даже если не было ни одной.'}</p>`
  }
  root.innerHTML=title(st?'Стол ведущего':'Журнал игрока · '+name(model.me),model.title,st?'Держите эту вкладку открытой, пока игроки вносят беседы.':'')+dayBar(st)+metrics+controls+
    (list.length?list.slice().sort((a,b)=>({disputed:0,pending:1,confirmed:2}[a.status]-{disputed:0,pending:1,confirmed:2}[b.status])||a.time-b.time).map(e=>entryCard(e,st)).join(''):`<p class="empty">${entries.length?'По этим условиям записей нет.':st?'Пока нет записей. Покажите игрокам QR-код, чтобы начать.':'За этот день бесед пока нет.'}</p>`)+
    (st&&model.day===model.current?`<div class="newday">${button('advance','Начать следующий день')}</div>`:'')+
    `<p class="sub members" id="sync">Синхронизировано</p><p role="alert" class="error"></p>`
}
function openModal(html) {
  modal.innerHTML=html+'<p class="error" role="alert"></p>'
  if (!dialog.open) dialog.showModal()
}
function editor(entry) {
  if (model.players.length<2) {openModal('<h2 id="modal-title">Пока вы один за столом</h2><p>Когда второй игрок присоединится по ссылке ведущего, здесь появится его имя.</p>');return}
  openModal(`<h2 id="modal-title">${entry?'Исправить запись':'Записать беседу'}</h2><form id="entry-form" data-id="${entry?.id||''}" data-day="${model.day}"><fieldset class="choices"><legend>С кем вы говорили?</legend>${model.players.filter(p=>p.id!==model.me).map(p=>`<label class="choice"><input type="checkbox" name="others" value="${p.id}" ${entry?.members.includes(p.id)?'checked':''}>${esc(p.name)}</label>`).join('')}</fieldset>
  <label class="field">Заметка ведущему <small>По желанию. Другие игроки её не увидят.</small><textarea name="note" maxlength="1000">${esc(entry?.answers[model.me]?.note||'')}</textarea></label>
  <button class="primary">Сохранить</button></form>`)
}
function invite() {
  const link=href(room,true)
  const qr=qrcode(0,'M');qr.addData(link);qr.make()
  openModal(`<div class="qr"><h2 id="modal-title">Вход для игроков</h2>${qr.createSvgTag({cellSize:6,margin:24,scalable:true})}</div>
  <label class="field">Ссылка на этот стол<input class="invite" readonly value="${esc(link)}"></label>${button('copy','Скопировать ссылку',true)}`)
}
function download() {
  const lines=[model.title+' · День '+model.day,'','Журнал сдали: '+(model.done.map(name).join(', ')||'никто'),
    'Ещё заполняют: '+(model.players.filter(p=>!model.done.includes(p.id)).map(p=>p.name).join(', ')||'никто'),'','СВОДКА ПО ИГРОКАМ']
  for (const p of model.players) {
    const chats=model.entries.filter(e=>e.members.includes(p.id))
    const contacts=new Set(chats.filter(e=>e.status==='confirmed').flatMap(e=>e.members.filter(id=>id!==p.id)))
    lines.push(p.name+' — '+([...contacts].map(name).join(', ')||'нет подтверждённых собеседников')+'; на сверке: '+chats.filter(e=>e.status!=='confirmed').length)
  }
  lines.push('','ВСЕ БЕСЕДЫ')
  for (const e of model.entries) {
    lines.push('',e.members.map(name).join(', ')+' · №'+e.occurrence+' · '+labels[e.status]+' · внесена '+new Date(e.time).toLocaleTimeString('ru'))
    for(const id of e.members) lines.push('  '+name(id)+' — '+answerLabel(e,id)+(e.answers[id]?.note?' | '+e.answers[id].note:''))
  }
  const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.join('\n')],{type:'text/plain;charset=utf-8'}))
  const a=document.createElement('a');a.href=url;a.download='whispers-day-'+model.day+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
document.addEventListener('submit',async ev=>{
  ev.preventDefault()
  const form=ev.target,f=new FormData(form)
  if (form.id==='create') {
    if (!roomId(room)) {
      if(form.dataset.creating) return
      form.dataset.creating='1'
      try {room=await table.createId();token=hex(24)}
      catch {alertText('Для создания игры откройте страницу в современном браузере по HTTPS.');return}
      finally {delete form.dataset.creating}
    }
    localStorage.setItem('wl-key-'+room,token)
    if (await mutate({type:'create',title:f.get('title'),rule:f.get('rule')})) history.replaceState(null,'',href(room))
  } else if (form.id==='join') {
    if (!token) token=hex(24)
    localStorage.setItem('wl-key-'+room,token)
    await mutate({type:'join',name:f.get('name')})
  } else if (form.id==='entry-form') {
    const others=f.getAll('others')
    if (!others.length) {alertText('Выберите хотя бы одного собеседника.');return}
    const edit=form.dataset.id
    if (await mutate({type:edit?'correct':'log',day:Number(form.dataset.day),...(edit?{entry:edit}:{}),others,note:f.get('note')})) notice('Запись сохранена.')
  }
})
document.addEventListener('click',async ev=>{
  if (ev.target.closest('.modal-close')) {dialog.close();return}
  const b=ev.target.closest('[data-action]')
  if (!b || busy) return
  const action=b.dataset.action
  const entry=model?.entries.find(e=>e.id===b.closest('[data-entry]')?.dataset.entry)
  if(action==='invite') invite()
  if(action==='copy') {
    const input=modal.querySelector('input');input.select()
    try {await navigator.clipboard.writeText(input.value);b.textContent='Скопировано'} catch {b.textContent='Ссылка выделена для копирования'}
  }
  if(action==='log'||action==='edit') editor(entry)
  if(action==='yes'||action==='no') await mutate({type:'answer',entry:entry.id,vote:action,day:model.day},false)
  if(action==='finish') await mutate({type:'finish',done:!model.done.includes(model.me),day:model.day},false)
  if(action==='export') download()
  if(action==='advance') openModal('<h2 id="modal-title">Начать день '+(model.current+1)+'?</h2><p class="summary">Записи предыдущих дней останутся доступны для сверки.</p>'+button('advance-ok','Начать день',true))
  if(action==='advance-ok') await mutate({type:'advance',day:model.day})
})
document.addEventListener('change',ev=>{
  if(ev.target.id==='person'){person=ev.target.value;render()}
  if(ev.target.id==='filter'){filter=ev.target.value;render()}
  if(ev.target.id==='day'){selectedDay=Number(ev.target.value);refresh(true)}
})
window.addEventListener('hashchange',()=>location.reload())
document.addEventListener('visibilitychange',()=>{if(!document.hidden) {keepHostAwake();refresh(true)}})
async function start() {
  if (!roomId(room)) {home();return}
  joinScreen()
  const pin=new URLSearchParams(location.hash.slice(1)).get('key')
  if(pin) {
    try {await table.pin(room,pin)} catch(e) {alertText(e.message);root.querySelector('button').disabled=true;return}
  }
  if(token) {
    const out=sessionStorage.getItem('wl-outbox-'+room)
    if(out && await mutate(JSON.parse(out).payload)) return
    await refresh(true)
  }
}
start()
setInterval(()=>refresh(),4500)
