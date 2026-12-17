import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'

const repo='Mojang/bedrock-samples'
const api='https://api.github.com/repos/'+repo
const raw='https://raw.githubusercontent.com/'+repo+'/'
const tagPattern=/^v\d+\.\d+\.\d+(?:\.\d+)?(?:-[a-zA-Z0-9.-]+)?$/
const idPattern=/^minecraft:[a-z0-9_.-]+$/
const shaPattern=/^[0-9a-f]{40}$/
const base=path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'.cache'),'ModellingBlockbench','bedrock-samples')
function check(ok,message){if(!ok)throw Error(message)}
function save(file,data){
  fs.mkdirSync(path.dirname(file),{recursive:true})
  const temp=file+'.'+randomUUID()+'.tmp'
  try{
    fs.writeFileSync(temp,data,{flag:'wx'})
    fs.renameSync(temp,file)
  }finally{fs.rmSync(temp,{force:true})}
}
async function download(url){
  for(let attempt=0;attempt<3;attempt++){
    const response=await fetch(url,{signal:AbortSignal.timeout(25000)})
    if(response.status>=500&&attempt<2)continue
    check(response.ok,'GitHub HTTP '+response.status+' for '+url)
    return Buffer.from(await response.arrayBuffer())
  }
}
async function catalog(folder,version,offline){
  const file=path.join(folder,'catalog.json')
  if(fs.existsSync(file))return JSON.parse(fs.readFileSync(file,'utf8'))
  check(!offline,'No cached catalog for '+version)
  const json=async url=>JSON.parse(await download(url))
  let ref=(await json(api+'/git/ref/tags/'+version)).object
  if(ref.type==='tag')ref=(await json(api+'/git/tags/'+ref.sha)).object
  check(ref.type==='commit'&&shaPattern.test(ref.sha),'Expected a commit for '+version)
  const listing=await json(api+'/git/trees/'+ref.sha+'?recursive=1')
  check(!listing.truncated,'Incomplete GitHub file tree')
  const files=listing.tree.filter(t=>t.type==='blob'&&/^resource_pack\/(particles\/.+\.json|textures\/.+\.png)$/i.test(t.path))
    .map(t=>[t.path,t.sha])
  const data={version,commit:ref.sha,files}
  save(file,JSON.stringify(data))
  return data
}
function parseParticle(bytes){
  // Some samples contain comments or trailing commas. Preserve strings and the original file.
  const clean=bytes.toString('utf8').replace(/^\uFEFF/,'')
    .replace(/"(?:\\.|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,s=>s.startsWith('"')?s:' ')
    .replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g,s=>s===','?'':s)
  return JSON.parse(clean)
}
function references(node,images,children){
  if(!node||typeof node!=='object')return
  for(const [key,v] of Object.entries(node)){
    if(key==='texture'&&typeof v==='string'&&v.startsWith('textures/'))images.add(v.replace(/\.png$/i,'')+'.png')
    if(key==='particle_effect'&&typeof v?.effect==='string')children.add(v.effect)
    references(v,images,children)
  }
}
export async function vanillaParticle({version,identifier,offline=false},{cacheDir=base}={}){
  check(typeof version==='string'&&version.length<=80&&tagPattern.test(version),'Expected a release tag such as v1.21.90.3')
  check(typeof identifier==='string'&&identifier.length<=160&&idPattern.test(identifier),'Expected a minecraft: particle identifier')
  check(typeof offline==='boolean','Expected boolean offline')
  const folder=path.resolve(cacheDir,version)
  const {commit,files,version:tag}=await catalog(folder,version,offline)
  check(tag===version&&shaPattern.test(commit),'Invalid cached catalog')
  const index=new Map(files)
  const names=files.map(([p])=>p).filter(p=>p.startsWith('resource_pack/particles/'))
  const sha=data=>createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex')
  async function asset(relative){
    const hash=index.get(relative)
    check(shaPattern.test(hash)&&/^resource_pack\/(particles|textures)\//.test(relative)&&
      relative.split('/').every(s=>/^[a-zA-Z0-9_ -][a-zA-Z0-9_ .-]*$/.test(s)&&!/[ .]$/.test(s)),'Unsupported or missing sample path '+relative)
    const file=path.join(folder,commit,relative)
    const url=raw+commit+'/'+relative.split('/').map(encodeURIComponent).join('/')
    let bytes=fs.existsSync(file)?fs.readFileSync(file):null
    if(!bytes||sha(bytes)!==hash){
      check(!offline,'Missing or corrupt cached sample '+relative)
      bytes=await download(url)
      check(sha(bytes)===hash,'Git blob mismatch for '+relative)
      save(file,bytes)
    }
    return {bytes,source:{file,url,path:relative,gitBlob:hash,sha256:createHash('sha256').update(bytes).digest('hex')}}
  }
  const parsed=new Map()
  async function read(p){
    if(!parsed.has(p)){
      const {bytes,source}=await asset(p)
      const effect=parseParticle(bytes).particle_effect
      parsed.set(p,{source,identifier:effect?.description?.identifier,effect})
    }
    return parsed.get(p)
  }
  async function find(id){
    check(idPattern.test(id),'Unsupported child particle '+id)
    const needle=id.slice(10)
    const weights=new Map(names.map(p=>[p,score(p)]))
    const ranked=[...names].sort((a,b)=>weights.get(b)-weights.get(a))
    function score(p){
      const name=path.posix.basename(p,'.json')
      const overlap=name.split('_').filter(part=>needle.split('_').includes(part)).length
      return (name===needle?100:name.includes(needle)?20:overlap)+(fs.existsSync(path.join(folder,commit,p))?10:0)
    }
    for(let i=0;i<ranked.length;){
      const count=i===0||weights.get(ranked[i])>=10?1:6
      const batch=ranked.slice(i,i+count)
      i+=count
      const results=await Promise.all(batch.map(async p=>{
        if(offline&&!fs.existsSync(path.join(folder,commit,p)))return
        try{return await read(p)}catch(e){if(e instanceof SyntaxError)return;throw e}
      }))
      const match=results.find(item=>item?.identifier===id)
      if(match)return match
    }
    throw Error('Particle '+id+' not found in '+version+(offline?' cache':''))
  }
  const queue=new Set([identifier]),particles=[],textures=new Map()
  for(const id of queue){
    const {source,effect}=await find(id)
    const images=new Set(),children=new Set()
    references(effect,images,children)
    for(const child of children)queue.add(child)
    const sheets=[]
    for(const image of images){
      const relative='resource_pack/'+image
      if(!textures.has(relative)){
        const {bytes,source}=await asset(relative)
        check(bytes.length>=24&&bytes.toString('hex',0,8)==='89504e470d0a1a0a','Invalid PNG '+image)
        textures.set(relative,{...source,width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)})
      }
      sheets.push(textures.get(relative).file)
    }
    particles.push({...source,identifier:id,sheets,children:[...children]})
  }
  return {version,identifier,repository:'https://github.com/'+repo,commit,json:particles[0].file,particles,textures:[...textures.values()]}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [version,identifier,flag]=process.argv.slice(2)
  check(!flag||flag==='--offline','Usage: node vanilla-particle.mjs VERSION IDENTIFIER [--offline]')
  console.log(JSON.stringify(await vanillaParticle({version,identifier,offline:flag==='--offline'}),null,2))
}
