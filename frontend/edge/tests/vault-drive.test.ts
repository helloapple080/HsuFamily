// @vitest-environment node
import { expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { replicate } from '../vault-drive'

const payload='private-ciphertext'
const file={name:'day/2027-01-02',bytes:payload.length,digest:createHash('sha256').update(payload).digest('hex')}
const secret={DRIVE_CLIENT_ID:'fake',DRIVE_CLIENT_SECRET:'fake',DRIVE_REFRESH_TOKEN:'fake',DRIVE_FOLDER_ID:'folder'}
const owner={ownedByMe:true,shared:false,trashed:false,permissions:[{role:'owner',type:'user'}]}
function fixture(mode:string) {
  const calls:string[]=[]
  const fetcher:typeof fetch=async (input,options)=>{
    const url=new URL(String(input))
    const path=url.pathname
    calls.push(options?.method+' '+path)
    expect(options?.redirect).toBe('error')
    if(url.host==='oauth2.googleapis.com') return Response.json({access_token:'dummy',scope:mode==='broad'?'full':'https://www.googleapis.com/auth/drive.file'})
    expect(url.origin).toBe('https://www.googleapis.com')
    if(path.endsWith('/about'))return Response.json({storageQuota:{usage:'5',limit:mode==='full'?'6':'200000000'}})
    if(path.endsWith('/folder'))return Response.json({...owner,shared:mode==='shared',mimeType:'application/vnd.google-apps.folder'})
    const saved={...owner,id:'file',name:'day-2027-01-02.jwe',parents:['folder'],size:String(payload.length),sha256Checksum:file.digest}
    if(path==='/drive/v3/files')return Response.json({files:mode==='duplicate'?[saved,saved]:mode==='exists'?[saved]:[]})
    if(path==='/upload/drive/v3/files' && options?.method==='POST')return new Response(null,{headers:{Location:mode==='redirect'?'https://example.invalid/':'https://www.googleapis.com/upload/drive/v3/files?upload_id=test'}})
    if(options?.method==='PUT') {
      expect(options.body).toBe(payload)
      return Response.json(saved)
    }
    if(path.endsWith('/file'))return new Response(mode==='corrupt'?'bad':payload)
    throw new Error()
  }
  return {calls,run:()=>replicate(secret,file,payload,fetcher)}
}
it('只有私人專用資料夾能接收；重試會重讀核對，不會覆寫',async()=>{
  for(const mode of ['new','exists']){
    const {calls,run}=fixture(mode)
    expect((await run()).total).toEqual(200000000)
    expect(calls.filter(c=>c.startsWith('PUT'))).toHaveLength(mode==='new'?1:0)
  }
})
it('授權過寬、非私人、額度不足、重名、轉址與回讀不符，均不得標記成功',async()=>{
  for(const mode of ['broad','shared','full','duplicate','redirect','corrupt']){
    const {calls,run}=fixture(mode)
    await expect(run()).rejects.toThrow()
    if(mode!=='corrupt')expect(calls.some(c=>c.startsWith('PUT'))).toBe(false)
  }
})
