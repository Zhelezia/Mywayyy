const curve = {name:'ECDH', namedCurve:'P-256'}
const utf8 = new TextEncoder()
const decode = new TextDecoder()
export function encode(bytes) {
  const array = new Uint8Array(bytes)
  let binary = ''
  for (let i=0; i<array.length; i+=8192) binary += String.fromCharCode(...array.subarray(i,i+8192))
  return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
}
const bytes = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0))
export async function identity() {
  const pair = await crypto.subtle.generateKey(curve,true,['deriveKey'])
  const publicId = encode(await crypto.subtle.exportKey('raw',pair.publicKey))
  return {publicId, privateJwk:await crypto.subtle.exportKey('jwk',pair.privateKey)}
}
export async function roomIdFor(publicId) {
  if (!/^[\w-]{87}$/.test(publicId || '')) throw new Error('В ссылке нет ключа комнаты.')
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(publicId)))
  return Array.from(hash.subarray(0,16),v=>v.toString(16).padStart(2,'0')).join('')
}
export async function channelKey(own, publicId) {
  const priv = await crypto.subtle.importKey('jwk',own.privateJwk,curve,false,['deriveKey'])
  const pub = await crypto.subtle.importKey('raw',bytes(publicId),curve,false,[])
  return crypto.subtle.deriveKey({name:'ECDH',public:pub},priv,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export async function seal(key, context, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8.encode(context)},key,utf8.encode(JSON.stringify(value)))
  return {iv:encode(iv),data:encode(data)}
}
export async function unseal(key, context, value) {
  const clear = await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(value.iv),additionalData:utf8.encode(context)},key,bytes(value.data))
  return JSON.parse(decode.decode(clear))
}
