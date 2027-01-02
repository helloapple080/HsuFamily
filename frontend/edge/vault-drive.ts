import { z } from 'zod'

export interface DriveSecrets {
  DRIVE_CLIENT_ID?: string
  DRIVE_CLIENT_SECRET?: string
  DRIVE_REFRESH_TOKEN?: string
  DRIVE_FOLDER_ID?: string
}
const api='https://www.googleapis.com'
const scope='https://www.googleapis.com/auth/drive.file'
const owner=z.object({
  ownedByMe:z.literal(true),shared:z.literal(false),trashed:z.literal(false),
  permissions:z.tuple([z.object({role:z.literal('owner'),type:z.literal('user')})]),
})
const fields='id,name,mimeType,sha256Checksum,size,parents,ownedByMe,shared,trashed,permissions(type,role)'
const identifier=z.string().regex(/^[a-zA-Z0-9_-]+$/)
const number=z.string().regex(/^\d+$/).transform(Number).pipe(z.int().nonnegative())
const blocked=()=>new Error('異地備援核對失敗')

export async function replicate(env:DriveSecrets, item:{name:string;digest:string;bytes:number}, payload:string, request=fetch) {
  const {DRIVE_CLIENT_ID:client_id,DRIVE_CLIENT_SECRET:client_secret,DRIVE_REFRESH_TOKEN:refresh_token}=env
  const folder=identifier.parse(env.DRIVE_FOLDER_ID)
  if (!client_id || !client_secret || !refresh_token ||
    !/^(day\/\d{4}-\d\d-\d\d|(?:gallery|original)\/[a-f0-9-]{36})$/.test(item.name)) throw blocked()
  const auth=await request('https://oauth2.googleapis.com/token',{
    method:'POST',redirect:'error',body:new URLSearchParams({client_id,client_secret,refresh_token,grant_type:'refresh_token'}),
  })
  if (!auth.ok) throw blocked()
  const token=z.object({access_token:z.string().min(1),scope:z.literal(scope)}).parse(await auth.json())
  async function send(path:string, init:RequestInit={}) {
    const response=await request(api+path,{...init,redirect:'error',
      headers:{Authorization:'Bearer '+token.access_token,...init.headers}})
    if (!response.ok) throw blocked()
    return response
  }
  const get=async (path:string)=>(await send('/drive/v3/'+path)).json()
  owner.extend({mimeType:z.literal('application/vnd.google-apps.folder')})
    .parse(await get('files/'+folder+'?fields='+fields))
  const quota=z.object({storageQuota:z.object({limit:number,usage:number})})
    .parse(await get('about?fields=storageQuota')).storageQuota
  const total=quota.limit
  const free=total-quota.usage
  if (free<0) throw blocked()
  const name=item.name.replace('/','-')+'.jwe'
  const saved=owner.extend({id:identifier,name:z.literal(name),parents:z.tuple([z.literal(folder)]),
    sha256Checksum:z.literal(item.digest),size:z.literal(String(item.bytes))})
  const q="trashed=false and '"+folder+"' in parents and name='"+name+"'"
  const query=new URLSearchParams({q,fields:'nextPageToken,incompleteSearch,files('+fields+')',pageSize:'2'})
  const list=z.object({files:z.array(saved).max(1),nextPageToken:z.never().optional(),incompleteSearch:z.literal(false).optional()})
    .parse(await get('files?'+query))
  let file=list.files[0]
  if(!file) {
    // 不申請額外容量，保留至少 100 MB。只建立新物件，不更新、不刪除。
    if(free-item.bytes<100_000_000) throw blocked()
    const start=await send('/upload/drive/v3/files?uploadType=resumable&fields='+fields,{
      method:'POST',body:JSON.stringify({name,parents:[folder],mimeType:'application/octet-stream'}),
      headers:{'Content-Type':'application/json','X-Upload-Content-Length':String(item.bytes)},
    })
    const url=new URL(start.headers.get('location')??'')
    if(url.origin!==api || url.pathname!=='/upload/drive/v3/files' || !url.searchParams.has('upload_id')) throw blocked()
    const result=await send(url.pathname+url.search,{method:'PUT',body:payload,headers:{'Content-Type':'application/octet-stream'}})
    file=saved.parse(await result.json())
  }
  const copy=await send('/drive/v3/files/'+file.id+'?alt=media')
  if(await copy.text()!==payload) throw blocked()
  return {free:free-(list.files.length?0:item.bytes),total}
}
