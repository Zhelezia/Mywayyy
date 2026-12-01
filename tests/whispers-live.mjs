import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import config from '../botc-web/js/site-config.js'
import { realtime } from '../whispers/relay.js'
import { pagesTable } from '../whispers/table.js'

// Each device has its own temporary storage and connection. The test only
// sends ephemeral broadcasts. It never writes to the community stats database.
const rand = n => randomBytes(n).toString('hex')
function device() {
  const data = new Map()
  return pagesTable({
    storage: { getItem: k => data.get(k), setItem: (k,v) => data.set(k,v) },
    lock: (_,fn) => fn(),
    bus: realtime(config.supabaseUrl,config.supabaseAnonKey)
  })
}

async function play() {
  const [host,a,b] = Array.from({length:3},device)
  const [st,ta,tb] = Array.from({length:3},()=>rand(24))
  const id = await host.createId()
  await host.request(id,st,{type:'create',title:'Relay check',rule:''})
  for (const player of [a,b]) await player.pin(id,host.publicKey(id))
  await a.request(id,ta,{type:'join',name:'A',tx:rand(16)})
  const bob = await b.request(id,tb,{type:'join',name:'B',tx:rand(16)})
  const logged = await a.request(id,ta,{type:'log',day:1,others:[bob.me],note:'Host only',tx:rand(16)})
  assert.equal(logged.entries[0].status,'pending')
  const idOfChat = logged.entries[0].id
  await b.request(id,tb,{type:'answer',entry:idOfChat,day:1,vote:'no',tx:rand(16)})
  assert.equal((await host.request(id,st)).entries[0].status,'disputed')
  const settled = await b.request(id,tb,{type:'answer',entry:idOfChat,day:1,vote:'yes',tx:rand(16)})
  assert.equal(settled.entries[0].status,'confirmed')
  assert.equal(settled.entries[0].answers[logged.me].note,undefined)
  assert.equal((await host.request(id,st)).entries[0].answers[logged.me].note,'Host only')
}

const deadline=setTimeout(()=>{console.error('Live relay check timed out');process.exit(1)},55000)
try {
  await play()
  console.log('Verified live host and player joins, private notes, disputed entry, and player correction.')
  clearTimeout(deadline)
  process.exit(0) // The three test sockets maintain heartbeats.
} catch(e) {
  console.error('Live relay check failed:',e.message)
  process.exit(1)
}
