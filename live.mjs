import path from 'node:path'
import fs from 'node:fs'
import {randomBytes} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'

const str=(maxLength=256)=>({type:'string',minLength:1,maxLength})
const choice=(...values)=>({type:'string',enum:values})
const int=(minimum,maximum)=>({type:'integer',minimum,maximum})
const filename=ext=>({...str(90),pattern:'^[a-zA-Z0-9_-]+[.]'+ext+'$'})
const size=max=>({width:int(64,max),height:int(64,max)})
const live={
  bb_export_views:['Export seven auto-framed model views and a contact sheet from the active tab. The optional bundle is a new directory under exports.',
    {bundle:{...str(72),pattern:'^[a-zA-Z0-9_-]+$'},size:int(128,1024),padding:int(2,30)}],
  bb_texture_preview:['Enlarge one active project texture without smoothing. Index starts at zero.',{index:int(0,1023),scale:int(1,64),output:filename('png')}],
  bb_tabs:['List live project IDs, workspace paths and unsaved or locked state.',{}],
  bb_actions:['List available editor actions, project and mode.',{}],
  bb_action:['Trigger one available action from bb_actions.',{id:str(64)},['id']],
  bb_ui_html:['Save inert editor HTML and return a fragment with data-bb references. Use a unique CSS selector to narrow the snapshot.',
    {selector:str(),output:filename('html'),offset:int(0,8000000),limit:int(100,40000)}],
  bb_ui_interact:['Operate a visible editor control by snapshot ref or unique CSS selector. Use set for short text, number or select values.',
    {selector:str(),ref:str(32),operation:choice('click','focus','hover','set'),value:{type:'string',maxLength:256}},['operation']],
  bb_screenshot:['Save a PNG of the model viewport (default) or the entire Blockbench window. Width and height apply to the model.',
    {target:choice('model','window'),output:filename('png'),...size(2048)}],
  bb_export_gif:['Save a turntable or current animation GIF. Defaults to 384 px, 24 frames at 10 fps. Maximum recording time is six seconds.',
    {mode:choice('turntable','animation'),output:filename('gif'),...size(640),frames:int(2,72),fps:int(2,24),speed:int(1,100),background:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'}}]
}
export function registerLive(tool){
  for(const [name,[description,properties,required=[]]] of Object.entries(live))
    tool(name,description,properties,required)
}
export const isLive=name=>Object.hasOwn(live,name)
function validate(name,args){
  const [,props,required=[]]=live[name]
  if(!args||required.some(k=>!Object.hasOwn(args,k)))throw Error('Missing arguments')
  for(const [k,v] of Object.entries(args)){
    const p=props[k]
    if(!Object.hasOwn(props,k)|| (p.type==='integer'
      ? !Number.isInteger(v)||v<p.minimum||v>p.maximum
      : typeof v!=='string'||v.length<p.minLength||v.length>p.maxLength||
        (p.enum&&!p.enum.includes(v))||(p.pattern&&!new RegExp(p.pattern).test(v))))
      throw Error('Invalid '+k)
  }
  if(name==='bb_ui_interact' && (Boolean(args.selector)===Boolean(args.ref) ||
      (args.operation==='set')!==Object.hasOwn(args,'value')))throw Error('Use one target and supply value only for set')
  if(name==='bb_export_gif'){
    const frames=args.frames??24
    if(frames/(args.fps??10)>6 || frames*(args.width??384)*(args.height??args.width??384)>15000000)
      throw Error('Limit the GIF to 6 seconds and 15 million total pixels')
  }
  if(args.target==='window'&&(args.width||args.height))throw Error('Window capture uses native resolution')
  if(args.bundle&&/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(args.bundle))throw Error('Reserved bundle name')
  if(args.output&&/^(con|prn|aux|nul|com[0-9]|lpt[0-9])[.]/i.test(args.output))throw Error('Reserved output name')
}
function folder(dir){
  fs.mkdirSync(dir,{recursive:true})
  if(fs.realpathSync(dir)!==dir)throw Error('Unexpected directory link')
  return dir
}
export async function runLive(root,name,args){
  if(name!=='replace_saved_project')validate(name,args)
  const inbox=folder(path.join(process.env.APPDATA,'ModellingBlockbench','live'))
  const id=randomBytes(16).toString('hex')
  const base=path.join(inbox,id)
  const ext={bb_texture_preview:'png',bb_screenshot:'png',bb_export_gif:'gif',bb_ui_html:'html'}[name]
  const file=ext&&path.join(folder(path.join(root,'exports')),args.output||name+'-'+id.slice(0,12)+'.'+ext)
  if(file&&fs.existsSync(file))throw Error('Output already exists')
  const bundle=name==='bb_export_views'&&path.join(folder(path.join(root,'exports')),args.bundle||'views-'+id.slice(0,12))
  if(bundle&&fs.existsSync(bundle))throw Error('Bundle already exists')
  const deadline=Date.now()+((bundle||ext==='gif')?17000:6500)
  const mailbox=path.join(inbox,'inbox.json')
  const lock=path.join(inbox,'writer.lock')
  if(!fs.existsSync(mailbox))throw Error('Install or reload the Modelling MCP plugin in Blockbench')
  if(fs.existsSync(lock)&&Date.now()-fs.statSync(lock).mtimeMs>30000)fs.rmSync(lock,{force:true})
  try{fs.writeFileSync(lock,id,{flag:'wx'})}catch{throw Error('Editor busy. Retry after the current capture.')}
  try{
    fs.writeFileSync(mailbox,JSON.stringify({id,deadline,name,args}))
    while(!fs.existsSync(base+'.res')){
      if(Date.now()>deadline)throw Error('No editor reply. Open Blockbench, load modelling_mcp.js, allow the live folder and keep the window visible. Check the editor before retrying.')
      await wait(65)
    }
    const {result,error}=JSON.parse(fs.readFileSync(base+'.res','utf8'))
    if(error)throw Error(String(error))
    if(bundle){
      const names=['front','back','left','right','top','bottom','iso','sheet']
      const images=names.map(key=>{
        const url=result.images?.[key]
        if(!url?.startsWith('data:image/png;base64,'))throw Error('Missing view: '+key)
        const bytes=Buffer.from(url.split(',')[1],'base64')
        if(bytes.toString('hex',0,8)!=='89504e470d0a1a0a')throw Error('Invalid PNG: '+key)
        return [path.join(bundle,key+'.png'),bytes]
      })
      const written=[]
      fs.mkdirSync(bundle)
      try{
        for(const [dest,bytes] of images){
          fs.writeFileSync(dest,bytes,{flag:'wx'})
          written.push(dest)
        }
      }catch(e){
        for(const dest of written)fs.rmSync(dest,{force:true})
        fs.rmdirSync(bundle)
        throw e
      }
      const [sheet,bytes]=images.at(-1)
      return {source:'editor',tab:result.tab,bundle,views:images.slice(0,-1).map(([dest])=>dest),
        file:sheet,bytes:bytes.length,mimeType:'image/png'}
    }
    if(!ext)return result
    if(ext==='html'){
      const {html,count}=result
      const offset=args.offset??0,limit=args.limit??12000
      if(typeof html!=='string'||!html.startsWith('<!doctype html>'))throw Error('Invalid snapshot')
      fs.writeFileSync(file,html,{flag:'wx'})
      return {file,count,length:html.length,html:html.slice(offset,offset+limit),truncated:html.length>offset+limit}
    }
    if(!result.data?.startsWith('data:image/'+ext+';base64,'))throw Error('Invalid capture')
    const bytes=Buffer.from(result.data.split(',')[1],'base64')
    if(ext==='png'?bytes.toString('hex',0,8)!=='89504e470d0a1a0a':!/^GIF8[79]a/.test(bytes.toString('ascii',0,6)))throw Error('Invalid media signature')
    fs.writeFileSync(file,bytes,{flag:'wx'})
    return {file,bytes:bytes.length,mimeType:'image/'+ext,...(name==='bb_texture_preview'?{source:'editor',tab:result.tab,texture:result.texture}:{})}
  }finally{
    fs.rmSync(base+'.res',{force:true})
    if(fs.readFileSync(lock,'utf8')===id)fs.unlinkSync(lock)
  }
}
// Resolve image bytes after the relay returns to stay below its 1 MiB line limit.
export function content(root,name,reply){
  const parts=[{type:'text',text:JSON.stringify(reply)}]
  const {file,bytes,mimeType}=reply.data??{}
  const ext=['bb_export_views','bb_texture_preview','bb_screenshot'].includes(name)?'png':name==='bb_export_gif'?'gif':null
  if(ext && mimeType==='image/'+ext && bytes<=3000000 &&
    (name==='bb_export_views'?path.dirname(path.dirname(file))===path.join(root,'exports')&&path.basename(file)==='sheet.png':path.dirname(file)===path.join(root,'exports')) && fs.realpathSync(file)===file &&
    path.extname(file)==='.'+ext && fs.statSync(file).size===bytes){
    parts.push({type:'image',mimeType,data:fs.readFileSync(file).toString('base64')})
  }
  return parts
}
