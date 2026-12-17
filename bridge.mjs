import {vanillaParticle} from './vanilla-particle.mjs'
import {validateModel} from './validate.mjs'
import {listModels,resolveFile} from './workspace.mjs'
import {registerLive,isLive,runLive,content} from './live.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import net from 'node:net'
import {execFileSync,spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {randomBytes,createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
const config=path.join(import.meta.dirname,'workspace.txt')
const root=fs.realpathSync(process.env.BLOCKBENCH_WORKSPACE ||
  (fs.existsSync(config)?fs.readFileSync(config,'utf8').trim():import.meta.dirname))
const exe=path.join(process.env.LOCALAPPDATA,'Programs','Blockbench','Blockbench.exe')
const pipe=String.raw`\\.\pipe\ModellingBlockbench`
const dir=path.join(process.env.LOCALAPPDATA,'ModellingBlockbench')
const tokenPath=path.join(dir,'key')
function key(){
  fs.mkdirSync(dir,{recursive:true})
  if(!fs.existsSync(tokenPath)) fs.writeFileSync(tokenPath,randomBytes(32).toString('hex'),{flag:'wx'})
  return fs.readFileSync(tokenPath,'utf8')
}
const string={type:'string'}, file={...string,minLength:1,description:'Workspace-relative .bbmodel path from bb_list'}
const tools=[]
function tool(name,description,properties={},required=Object.keys(properties)){
  tools.push({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false}})
}
tool('bb_status','Check Blockbench and relay without opening the application.')
tool('bb_launch','Launch Blockbench in the signed-in desktop session if closed.')
tool('bb_close','Request normal Blockbench window close. Never force quit. Only on explicit request.',{confirm:{type:'boolean',const:true}})
tool('bb_list','List workspace-relative model paths recursively.',{recursive:{type:'boolean',default:true}},[])
tool('bb_replace_tab','Replace the active saved tab after checking its ID and the target file revision. Requires explicit confirmation.',{tab:string,file,revision:string,confirm:{type:'boolean',const:true}})
tool('bb_open','Open a workspace model in Blockbench, launching if needed.',{file})
tool('bb_validate','Check a saved model for cube, UV, ID and texture issues without opening the editor.',{file})
tool('bb_inspect','Read cube positions, texture names, and revision without launching Blockbench.',{file})
tool('bb_variant','Create a new copy with cube offsets and/or an embedded replacement PNG from RP/textures/entity. Does not overwrite.',{file,output:file,revision:string,texture:string,moves:{type:'array',items:{type:'object',properties:{uuid:string,by:{type:'array',items:{type:'number'},minItems:3,maxItems:3}},required:['uuid','by'],additionalProperties:false}}},['file','output','revision'])
tool('bb_vanilla_particle','Resolve a Mojang bedrock-samples particle by release tag and identifier. Returns verified local JSON and PNG paths with provenance. Runs independently of Blockbench.',{version:string,identifier:string,offline:{type:'boolean'}},['version','identifier'])
registerLive(tool)
function model(f,output=false){
  return resolveFile(root,f,'.bbmodel',output)
}
function tabInfo(t){
  const relative=t.path && path.relative(root,t.path).split(path.sep).join('/')
  let file=null
  if(relative){
    try{model(relative); file=relative}catch{}
  }
  let blocked=t.blocked||(!file?'No accessible workspace file':null)
  if(!blocked && t.embedded?.length){
    try{
      const {textures}=JSON.parse(fs.readFileSync(model(file),'utf8'))
      for(const {index,hash} of t.embedded){
        const image=textures[index].source
        if(!image.startsWith('data:image/')||createHash('sha256').update(image).digest('hex')!==hash)
          blocked='Embedded texture differs from disk'
      }
    }catch{blocked='Cannot verify embedded textures'}
  }
  return {id:t.id,name:t.name,file,active:t.active,saved:t.saved,blocked}
}
function windows(close=false){
  const command=String.raw`$p=@(Get-Process -Name Blockbench -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq (Get-Process -Id $PID).SessionId -and $_.Path -eq "$env:LOCALAPPDATA\Programs\Blockbench\Blockbench.exe" -and $_.MainWindowHandle -ne 0 }); ${close?'if ($p.Count -eq 1) { $p[0].CloseMainWindow() } else { "False" }':'$p.Count'}`
  return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8',windowsHide:true,timeout:8000}).trim()
}
export async function action(name,a={},desktop={windows,spawn,exists:fs.existsSync}){
  const t=tools.find(t=>t.name===name)
  if(!t||t.inputSchema.required.some(k=>!Object.hasOwn(a,k))||Object.keys(a).some(k=>!Object.hasOwn(t.inputSchema.properties,k))) throw Error('Invalid tool or arguments')
  if(name==='bb_vanilla_particle')return vanillaParticle(a)
  if(name==='bb_tabs')return (await runLive(root,name,{})).map(tabInfo)
  if(name==='bb_replace_tab'){
    if(a.confirm!==true || typeof a.tab!=='string'||!a.tab)throw Error('Explicit tab ID and confirmation required')
    const tabs=await runLive(root,'bb_tabs',{})
    const source=tabs.find(t=>t.id===a.tab && t.active)
    if(!source) throw Error('Active tab changed. Refresh bb_tabs.')
    const info=tabInfo(source)
    if(info.blocked)throw Error(info.blocked)
    const target=model(a.file)
    const buf=fs.readFileSync(target)
    if(createHash('sha256').update(buf).digest('hex')!==a.revision)throw Error('Stale target revision')
    const project=JSON.parse(buf)
    if(!project?.meta?.model_format||!Array.isArray(project.elements)||!Array.isArray(project.textures)||!Array.isArray(project.outliner))
      throw Error('Invalid Blockbench project')
    const result=await runLive(root,'replace_saved_project',{tab:a.tab,source:source.path,target,project,verified:source.embedded})
    return {...result,file:path.relative(root,target).split(path.sep).join('/')}
  }
  if(isLive(name))return runLive(root,name,a)
  if(name==='bb_list')return listModels(root,a.recursive)
  if(name==='bb_status') return {installed:desktop.exists(exe),windows:Number(desktop.windows()),workspace:root}
  if(name==='bb_close'){
    if(a.confirm!==true) throw Error('Explicit confirmation required')
    return {requested:desktop.windows(true)==='True',note:'Check status. Save prompts must be resolved in Blockbench.'}
  }
  if(name==='bb_launch'||name==='bb_open'){
    const args=name==='bb_open'?[model(a.file)]:[]
    if(args.length&&!fs.existsSync(args[0]))throw Error('Model missing')
    if(!args.length&&Number(desktop.windows()))return {alreadyOpen:true}
    if(!desktop.exists(exe))throw Error('Blockbench missing')
    const p=desktop.spawn(exe,args,{detached:true,stdio:'ignore'})
    await new Promise((yes,no)=>p.once('spawn',yes).once('error',no))
    p.unref()
    return {requested:true,file:a.file}
  }
  const buf=fs.readFileSync(model(a.file))
  if(name==='bb_validate')return validateModel(buf,a.file)
  const revision=createHash('sha256').update(buf).digest('hex')
  const project=JSON.parse(buf)
  if(name==='bb_inspect')return {revision,resolution:project.resolution,textures:project.textures.map(t=>t.name),cubes:project.elements.map(({uuid,name,from,to})=>({uuid,name,from,to}))}
  if(a.revision!==revision)throw Error('Stale revision')
  if(!a.moves?.length&&!a.texture)throw Error('No edits')
  for(const {uuid,by} of a.moves??[]){
    const cube=project.elements.find(c=>c.uuid===uuid&&c.type==='cube')
    if(!cube||!Array.isArray(by)||by.length!==3||!by.every(x=>Number.isFinite(x)&&Math.abs(x)<=256)) throw Error('Invalid cube or offset')
    for(const k of ['from','to','origin']) if(cube[k])cube[k]=cube[k].map((v,i)=>v+by[i])
  }
  if(a.texture){
    if(typeof a.texture!=='string'||!/^[a-zA-Z0-9_-]+\.png$/.test(a.texture)||project.textures.length!==1)throw Error('Expected one PNG texture')
    const f=resolveFile(root,path.join(path.dirname(a.file),'RP','textures','entity',a.texture),'.png')
    if(fs.realpathSync(f)!==f)throw Error('Links not allowed')
    const png=fs.readFileSync(f)
    if(png.toString('hex',0,8)!=='89504e470d0a1a0a'||png.readUInt32BE(16)!==project.resolution.width||png.readUInt32BE(20)!==project.resolution.height) throw Error('PNG resolution mismatch')
    const tex=project.textures[0]
    delete tex.path; delete tex.relative_path
    Object.assign(tex,{name:a.texture,mode:'bitmap',source:'data:image/png;base64,'+png.toString('base64')})
  }
  fs.writeFileSync(model(a.output,true),JSON.stringify(project,null,2)+'\n',{flag:'wx'})
  return {created:a.output}
}
async function agent(){
  const token=key()
  while(true){
    const s=net.connect(pipe+'Agent')
    let served=false
    try{
      for await(const line of createInterface({input:s})){
        try{
          served=true
          const req=JSON.parse(line)
          if(req.token!==token) throw Error('Unauthorized')
          if(req.root!==root) throw Error('Workspace mismatch. Restart the agent or set BLOCKBENCH_DIRECT=1.')
          const result=await action(req.name,req.args)
          s.write(JSON.stringify({result})+'\n')
        }catch(e){s.write(JSON.stringify({error:e.message})+'\n')}
      }
    }catch{}finally{s.destroy()}
    await wait(served?30:1000)
  }
}
async function call(name,args){
  if(name==='bb_vanilla_particle')return {transport:'local',data:await action(name,args)}
  if(process.env.BLOCKBENCH_DIRECT==='1') return {transport:'direct',data:await action(name,args)}
  const token=key()
  for(let i=0;i<20;i++){
    const s=net.connect(pipe+'Client')
    let sent=false
    try{
      s.setTimeout(26000,()=>s.destroy(Error('Relay timeout')))
      s.once('connect',()=>{sent=true;s.write(JSON.stringify({token,name,args,root})+'\n')})
      for await(const line of createInterface({input:s})){
        s.write('ok\n')
        const msg=JSON.parse(line)
        if(msg.error)throw Error(msg.error)
        return {transport:'service',data:msg.result}
      }
      throw Error('Relay disconnected')
    }catch(e){
      if(!sent&&e.code==='ENOENT'&&i>=2)return {transport:'direct',data:await action(name,args)}
      // A sign-out can leave the previous agent connected until the first
      // write. Only replay reads when that stale connection breaks.
      const retryRead=sent && i<2 && ['bb_status','bb_list','bb_inspect'].includes(name)
        && (['EPIPE','ECONNRESET'].includes(e.code)||e.message==='Relay disconnected')
      if(!retryRead&&(sent||!['EBUSY','ENOENT'].includes(e.code)))throw e
      await wait(200)
    }finally{s.destroy()}
  }
  throw Error('Relay busy')
}
async function stdio(){
  for await(const line of createInterface({input:process.stdin})){
    let id=null
    const reply=obj=>console.log(JSON.stringify({jsonrpc:'2.0',id,...obj}))
    try{
      const req=JSON.parse(line)
      if(!Object.hasOwn(req,'id'))continue
      id=req.id
      switch(req.method){
        case 'initialize':reply({result:{protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(req.params.protocolVersion)?req.params.protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'modelling-blockbench',version:'1.4.1'}}});break
        case 'ping':reply({result:{}});break
        case 'tools/list':reply({result:{tools}});break
        case 'tools/call':
          try{reply({result:{content:content(root,req.params.name,await call(req.params.name,req.params.arguments??{}))}})}
          catch(e){reply({result:{isError:true,content:[{type:'text',text:e.message}]}})}
          break
        default:reply({error:{code:-32601,message:'Unknown method'}})
      }
    }catch(e){reply({error:{code:-32600,message:e.message}})}
  }
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  if(process.argv[2]==='--agent')await agent()
  else if(process.argv[2])console.log(JSON.stringify(await call(process.argv[2],JSON.parse(process.argv[3]??'{}'))))
  else await stdio()
}
