// Supabase Realtime v1. The websocket only subscribes to this browser's
// inbox. Outgoing broadcasts use the documented JSON batch HTTP endpoint.
export function realtime(url,anonKey) {
  const endpoint=new URL('realtime/v1/',url.replace(/\/?$/,'/'))
  const wsURL=new URL('websocket',endpoint)
  wsURL.protocol='wss:'
  wsURL.search=new URLSearchParams({apikey:anonKey,vsn:'1.0.0'})
  async function send(topic,payload) {
    const response=await fetch(new URL('api/broadcast',endpoint),{method:'POST',
      headers:{apikey:anonKey,'Authorization':'Bearer '+anonKey,'Content-Type':'application/json'},
      body:JSON.stringify({messages:[{topic,event:'packet',payload,private:false}]}),signal:AbortSignal.timeout(8000)})
    if(!response.ok) throw new Error('Не удалось передать запись.')
  }
  function listen(inbox,receive) {
    const topic='realtime:'+inbox
    let up=false,started=false,stopped=false,delay=500
    return new Promise((resolve,reject)=>{
      function connect() {
        if(stopped) return
        let socket,joinTimer,heartbeat,lastReply=Date.now(),counter=1
        function close() {try {socket.close()} catch {}}
        try {socket=new WebSocket(wsURL)} catch (e) {reject(e);return}
        const push=(channel,event,payload,ref,join_ref=null)=>socket.send(JSON.stringify({topic:channel,event,payload,ref,join_ref}))
        joinTimer=setTimeout(close,10000)
        socket.onopen=()=>push(topic,'phx_join',{config:{broadcast:{self:false,ack:false},presence:{enabled:false},postgres_changes:[],private:false},access_token:anonKey},'1','1')
        socket.onmessage=({data})=>{
          let m
          try{m=JSON.parse(data)}catch{return}
          if(m.topic==='phoenix' && m.event==='phx_reply') lastReply=Date.now()
          if(m.topic!==topic) return
          if(m.event==='phx_reply' && m.ref==='1'){
            if(m.payload.status!=='ok') {close();return}
            clearTimeout(joinTimer);up=true;started=true;delay=500
            heartbeat=setInterval(()=>{
              if(Date.now()-lastReply>65000) {close();return}
              push('phoenix','heartbeat',{},String(++counter))
            },25000)
            resolve({online:()=>up})
          }
          if(m.event==='phx_error'||m.event==='phx_close') close()
          if(m.event==='broadcast'&&m.payload.event==='packet') receive(m.payload.payload)
        }
        socket.onerror=()=>close()
        socket.onclose=()=>{
          up=false;clearTimeout(joinTimer);clearInterval(heartbeat)
          if(!started){stopped=true;reject(Object.assign(new Error('Нет связи с сервером игры. Проверьте подключение и повторите.'),{status:503}));return}
          setTimeout(connect,delay);delay=Math.min(delay*2,10000)
        }
      }
      connect()
    })
  }
  return {send,listen}
}
