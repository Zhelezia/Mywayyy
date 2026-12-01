import { api } from './api.js'
import { identity, roomIdFor, channelKey, seal, unseal } from './room-link.js'

const problem = (message,status=503) => Object.assign(new Error(message),{status})
const waitMessage = 'Ведущий пока недоступен. Пусть откроет эту игру на своём устройстве. После этого повторите отправку.'
const field = (room,kind) => 'wl-pages-'+room+'-'+kind

// Each device listens on its own inbox. Only the two endpoints have the
// key that opens a particular response, even if a third device learns its topic.
export function pagesTable({storage, bus, lock}) {
  let active
  const read = (id,kind) => JSON.parse(storage.getItem(field(id,kind)) || 'null')
  const save = (id,kind,obj) => storage.setItem(field(id,kind),JSON.stringify(obj))
  async function createId() {
    const own = await identity(), id = await roomIdFor(own.publicId)
    save(id,'key',own);save(id,'pin',own.publicId)
    return id
  }
  async function pin(id,publicId) {
    if (await roomIdFor(publicId)!==id) throw problem('Ссылка на стол повреждена.',400)
    save(id,'pin',publicId)
  }
  const publicKey = id => read(id,'pin')

  async function local(id, token, body, day) {
    const db = {
      read:()=>read(id,'data'),
      create:(_,data)=>{if (!read(id,'data')) save(id,'data',{rev:0,data})},
      save:(_,rev,data)=>{
        if (read(id,'data')?.rev!==rev) return false
        save(id,'data',{rev:rev+1,data});return true
      }
    }
    const url='https://table.invalid/api/rooms/'+id+(day?'?day='+day:'')
    return lock('wl-room-'+id,async()=>{
      const request=new Request(url,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token},
        ...(body?{body:JSON.stringify(body)}:{})})
      const response=await api(request,db)
      return {code:response.status,body:await response.json()}
    })
  }
  async function open(id) {
    const host=read(id,'key')
    const own=host || await identity()
    const hostPin=publicKey(id)
    if (!hostPin) throw problem('Откройте полную ссылку или ещё раз отсканируйте QR-код ведущего.',400)
    const base='whispers-v1-'+id, inbox=base+'-host'
    const clientTopic=key=>base+'-'+key
    const pending=new Map(), keys=new Map()
    const remoteKey=host?null:await channelKey(own,hostPin)
    async function receive(packet) {
      try {
        if (!packet || !/^[\da-f-]{36}$/.test(packet.ref)) return
        const ctx=id+'/'+packet.ref
        if(host) {
          if(!/^[\w-]{87}$/.test(packet.from)||packet.box?.data?.length>20000) return
          let key=keys.get(packet.from)
          if(!key) {
            key=await channelKey(own,packet.from)
            if(keys.size>96) keys.clear()
            keys.set(packet.from,key)
          }
          const q=await unseal(key,ctx+'/request',packet.box)
          if(q.body?.type==='create') return
          const reply=await local(id,q.token,q.body,q.day)
          await bus.send(clientTopic(packet.from),{ref:packet.ref,box:await seal(key,ctx+'/reply',reply)})
        } else {
          const job=pending.get(packet.ref)
          if (job) job.resolve(await unseal(remoteKey,ctx+'/reply',packet.box))
        }
      } catch { /* Invalid messages on a public relay cannot affect the game. */ }
    }
    const subscription=await bus.listen(host?inbox:clientTopic(own.publicId),receive)
    return {
      async call(token,body,day) {
        if (!subscription.online()) throw problem('Нет связи со столом. Проверьте подключение и повторите.')
        if(host) return local(id,token,body,day)
        const ref=crypto.randomUUID()
        const box=await seal(remoteKey,id+'/'+ref+'/request',{token,body,day})
        return new Promise((resolve,reject)=>{
          const finish=(fn,v)=>{clearTimeout(timer);pending.delete(ref);fn(v)}
          const timer=setTimeout(()=>finish(reject,problem(waitMessage)),9000)
          pending.set(ref,{resolve:v=>finish(resolve,v)})
          bus.send(inbox,{from:own.publicId,ref,box}).catch(()=>finish(reject,problem('Не удалось связаться с ведущим. Проверьте сеть.')))
        })
      }
    }
  }
  async function request(id,token,body,day) {
    if(!active || active.id!==id) {
      const ready=open(id)
      active={id,ready}
      ready.catch(()=>{if(active?.ready===ready) active=null})
    }
    const session=await active.ready
    const answer=await session.call(token,body,day)
    if(answer.code>=400) throw problem(answer.body.error,answer.code)
    return answer.body
  }
  return {createId,pin,publicKey,request}
}
