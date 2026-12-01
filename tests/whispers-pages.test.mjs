import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { pagesTable } from '../whispers/table.js'
import { realtime } from '../whispers/relay.js'
const random=n=>randomBytes(n).toString('hex')

test('host and independent players reconcile private reports through the Pages transport',async()=>{
  const inboxes=new Map(),wire=[]
  const network={async listen(topic,fn){inboxes.set(topic,fn);return {online:()=>true}},
    async send(topic,msg){wire.push(msg);queueMicrotask(()=>inboxes.get(topic)?.(structuredClone(msg)))}}
  const device=(data=new Map())=>pagesTable({storage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},bus:network,lock:(_,fn)=>fn()})
  const saved=new Map(),host=device(saved),p=device(),q=device(),third=device()
  const room=await host.createId(),hostToken=random(24),a=random(24),b=random(24),c=random(24)
  await host.request(room,hostToken,{type:'create',title:'Game',rule:''})
  await Promise.all([p,q,third].map(d=>d.pin(room,host.publicKey(room))))
  await assert.rejects(p.pin('0'.repeat(32),host.publicKey(room)))
  const join=(d,t,n)=>d.request(room,t,{type:'join',name:n,tx:random(16)})
  const alice=await join(p,a,'Alice'),bob=await join(q,b,'Bob')
  await join(third,c,'Third')
  const submit=(d,t,body)=>d.request(room,t,{day:1,tx:random(16),...body})
  const payload={type:'log',others:[bob.me],note:'a private thought',tx:random(16)}
  const pair=(await submit(p,a,payload)).entries[0]
  assert.equal((await submit(p,a,payload)).entries.length,1)
  assert.equal(pair.status,'pending')
  assert.equal((await q.request(room,b)).entries[0].answers[alice.me].note,undefined)
  assert.equal((await third.request(room,c)).entries.length,0)
  assert.equal((await submit(q,b,{type:'finish',done:true})).entries[0].status,'disputed')
  assert.equal((await submit(q,b,{type:'answer',entry:pair.id,vote:'yes'})).entries[0].status,'confirmed')
  const restored=device(saved)
  assert.equal((await restored.request(room,hostToken)).entries[0].answers[alice.me].note,'a private thought')
  await restored.request(room,hostToken,{type:'advance',day:1,tx:random(16)})
  assert.equal((await p.request(room,a)).day,2)
  assert.equal((await p.request(room,a,null,1)).entries.length,1)
  for(const secret of ['Alice','Bob','a private thought',hostToken,a,b,c]) assert.ok(!JSON.stringify(wire).includes(secret))
})

test('relay subscribes to the correct inbox and posts standard batch broadcasts',async t=>{
  const sockets=[],messages=[],posts=[]
  const oldSocket=globalThis.WebSocket,oldFetch=globalThis.fetch
  t.after(()=>{globalThis.WebSocket=oldSocket;globalThis.fetch=oldFetch})
  globalThis.WebSocket=class {
    constructor(url){this.url=new URL(url);sockets.push(this);queueMicrotask(()=>this.onopen())}
    send(json){const m=JSON.parse(json);messages.push(m)
      if(m.event==='phx_join')queueMicrotask(()=>this.onmessage({data:JSON.stringify({topic:m.topic,event:'phx_reply',ref:m.ref,payload:{status:'ok'}})}))}
  }
  globalThis.fetch=async (url,options)=>{posts.push({url:String(url),options});return new Response(null,{status:202})}
  const clock=t.mock.timers
  clock.enable({apis:['setInterval','setTimeout']})
  const bus=realtime('https://example.supabase.co/','test-anon'),received=[]
  const subscription=await bus.listen('example-topic',v=>received.push(v))
  assert.equal(sockets[0].url.href,'wss://example.supabase.co/realtime/v1/websocket?apikey=test-anon&vsn=1.0.0')
  assert.equal(subscription.online(),true)
  assert.equal(messages[0].payload.config.private,false)
  sockets[0].onmessage({data:JSON.stringify({topic:'realtime:example-topic',event:'broadcast',payload:{event:'packet',payload:{abc:123}}})})
  assert.deepEqual(received,[{abc:123}])
  await bus.send('another-topic',{box:'ciphertext'})
  assert.equal(posts[0].url,'https://example.supabase.co/realtime/v1/api/broadcast')
  assert.equal(JSON.parse(posts[0].options.body).messages[0].topic,'another-topic')
  clock.tick(25000)
  assert.equal(messages[1].event,'heartbeat')
})
