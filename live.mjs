import {resolveFile} from './workspace.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {randomBytes,createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'

const str=(maxLength=256)=>({type:'string',minLength:1,maxLength})
const choice=(...values)=>({type:'string',enum:values})
const int=(minimum,maximum)=>({type:'integer',minimum,maximum})
const filename=ext=>({...str(90),pattern:'^[a-zA-Z0-9_-]+[.]'+ext+'$'})
const size=max=>({width:int(64,max),height:int(64,max)})
const vector={type:'array',items:{type:'number'},minItems:3,maxItems:3}
const session={type:'string',pattern:'^[a-f0-9]{48}$',description:'Private key from bb_claim. Routes to the reserved tab and isolates output files.'}
const live={
  bb_claim:['Reserve an open Bedrock tab by UUID from bb_tabs. Use one session per artwork. Each request renews the idle timeout.',{tab:str(),agent:{...str(64),pattern:'^[a-zA-Z0-9_-]+$'},minutes:int(1,120)},['tab','agent']],
  bb_release:['Release a reservation without saving or closing the project.',{session},['session']],
  bb_checkpoint:['Create an embedded editable project copy in this session output folder. Use a fresh bb_scene revision.',{session,revision:str(),output:filename('bbmodel')},['session','revision','output']],
  bb_scene:['Read the active Bedrock tab, live node UUIDs, transforms, keyframes, history and edit revision.',{}],
  bb_edit:['Apply one undoable Bedrock edit. Use tab and revision from bb_scene. Operations: cube, bone, delete_cube, pixels, recolor, pack_uv, keyframe. IDs may reference an earlier creation alias.',{
    tab:str(),revision:str(),operations:{type:'array',minItems:1,maxItems:100,items:{type:'object',additionalProperties:false,required:['type'],properties:{
      type:choice('cube','bone','delete_cube','pixels','recolor','pack_uv','keyframe'),id:str(),as:str(),name:str(),parent:str(),
      origin:vector,rotation:vector,move:vector,from:{anyOf:[vector,str()]},to:{anyOf:[vector,str()]},
      uv:{type:'array',items:{type:'number'},minItems:2,maxItems:2},gap:int(0,16),index:int(0,1023),
      points:{type:'array',maxItems:8192,items:{type:'array',minItems:3,maxItems:3},description:'[x,y,#RRGGBBAA] tuples'},
      animation:str(),bone:str(),channel:choice('position','rotation','scale'),time:{type:'number'},value:vector,loop:{type:'boolean'},remove:{type:'boolean'}
    }}}},['tab','revision','operations']],
  bb_history:['Undo or redo one adjacent MCP batch on the active tab. Requires fresh bb_scene state.',{tab:str(),revision:str(),direction:choice('undo','redo')},['tab','revision','direction']],
  bb_palette:['Count RGBA colors in a flat editor texture. Use bb_edit recolor for exact palette swaps.',{index:int(0,1023)}],
  bb_uv:['Report overlapping Box UV face strips and out-of-bounds cubes in the active single-texture model.',{}],
  bb_export_bedrock:['Write Bedrock geometry, animations and texture PNGs to a new exports directory.',{bundle:{...str(72),pattern:'^[a-zA-Z0-9_-]+$'}}],
  bb_attach_preview:['Render an approximate two-camera hand fit with a 32-unit mannequin. Grip is the local hand anchor, rotation is XYZ degrees.',{grip:vector,rotation:vector,offset:vector,scale:{type:'number',minimum:0.01,maximum:8},output:filename('png')}],
  bb_compare:['Compare two equal-sized PNGs under exports. Use paths such as before/iso.png. Returns before, after and a pixel change mask.',{before:str(),after:str(),output:filename('png')},['before','after']],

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
for(const name of ['bb_scene','bb_edit','bb_history','bb_palette','bb_uv','bb_export_bedrock',
  'bb_export_views','bb_texture_preview','bb_attach_preview','bb_screenshot','bb_export_gif','bb_compare']){
  live[name][1].session=session
}
function namespace(key){
  return 'session-'+createHash('sha256').update(key).digest('hex').slice(0,32)
}
export function registerLive(tool){
  for(const [name,[description,properties,required=[]]] of Object.entries(live))
    tool(name,description,properties,required)
}
export const isLive=name=>Object.hasOwn(live,name)
const fields={
  cube:'id as name parent origin rotation move from to uv',
  bone:'id as name parent origin rotation move',
  delete_cube:'id', pixels:'index points', recolor:'index from to',
  pack_uv:'gap', keyframe:'animation bone channel time value loop remove'
}
function valid(p,v){
  if(p.anyOf)return p.anyOf.some(q=>valid(q,v))
  if(p.type==='array')return Array.isArray(v)&&!(v.length<p.minItems||v.length>p.maxItems)&&(!p.items||v.every(x=>valid(p.items,x)))
  if(p.type==='number'||p.type==='integer')return Number.isFinite(v)&&(p.type==='number'||Number.isInteger(v))&&!(v<p.minimum||v>p.maximum)
  if(p.type==='boolean')return typeof v==='boolean'
  return typeof v==='string'&&!(v.length<p.minLength||v.length>p.maxLength)&&(!p.enum||p.enum.includes(v))&&(!p.pattern||new RegExp(p.pattern).test(v))
}
function validate(name,args){
  const [,props,required=[]]=live[name]
  if(!args||required.some(k=>!Object.hasOwn(args,k)))throw Error('Missing arguments')
  for(const [k,v] of Object.entries(args)){
    const p=props[k]
    if(!Object.hasOwn(props,k))throw Error('Unknown '+k)
    if(k!=='operations'){
      if(!valid(p,v))throw Error('Invalid '+k)
      continue
    }
    if(!Array.isArray(v)||v.length<p.minItems||v.length>p.maxItems)throw Error('Invalid operations')
    for(const op of v){
      if(!op||!p.items.properties.type.enum.includes(op.type))throw Error('Invalid operation')
      const allowed=fields[op.type].split(' ')
      for(const [key,value] of Object.entries(op)){
        if(key!=='type'&&(!allowed.includes(key)||!valid(p.items.properties[key],value)))throw Error('Invalid operation field '+key)
      }
      if(op.id&&op.as)throw Error('Use aliases only on creation')
      if(op.points?.some(([x,y,c])=>!Number.isInteger(x)||!Number.isInteger(y)||typeof c!=='string'))throw Error('Invalid pixel')
    }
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
  const key=args.session
  const relativeDir=key?'exports/'+namespace(key):'exports'
  function outputs(){
    const base=folder(path.join(root,'exports'))
    return key?folder(path.join(base,namespace(key))):base
  }
  const ext={bb_checkpoint:'bbmodel',bb_compare:'png',bb_attach_preview:'png',bb_texture_preview:'png',bb_screenshot:'png',bb_export_gif:'gif',bb_ui_html:'html'}[name]
  const file=ext&&path.join(outputs(),args.output||name+'-'+id.slice(0,12)+'.'+ext)
  if(file&&fs.existsSync(file))throw Error('Output already exists')
  const bundle=['bb_export_views','bb_export_bedrock'].includes(name)&&path.join(outputs(),args.bundle||'views-'+id.slice(0,12))
  if(bundle&&fs.existsSync(bundle))throw Error('Bundle already exists')
  if(name==='bb_compare'){
    args={images:[args.before,args.after].map(relative=>{
      const f=resolveFile(root,relativeDir+'/'+relative,'.png')
      if(fs.statSync(f).size>8000000)throw Error('PNG too large')
      const data=fs.readFileSync(f)
      if(data.length<24||data.toString('hex',0,8)!=='89504e470d0a1a0a'||data.readUInt32BE(16)*data.readUInt32BE(20)>1048576)throw Error('Expected a PNG up to one megapixel')
      return 'data:image/png;base64,'+data.toString('base64')
    })}
  }
  const waitUntil=Date.now()+((key||name==='bb_claim'||name==='bb_tabs')?16000:0)
  const mailbox=path.join(inbox,'inbox.json')
  const lock=path.join(inbox,'writer.lock')
  if(!fs.existsSync(mailbox))throw Error('Install or reload the Modelling MCP plugin in Blockbench')
  for(;;){
    try{fs.writeFileSync(lock,id,{flag:'wx'});break}catch(e){
      if(e.code!=='EEXIST')throw e
      const stat=fs.statSync(lock,{throwIfNoEntry:false})
      if(stat&&Date.now()-stat.mtimeMs>30000){
        fs.rmSync(lock,{force:true})
        continue
      }
      if(Date.now()>=waitUntil)throw Error('Editor busy. Retry after the current capture.')
      await wait(50+Math.random()*80)
    }
  }
  try{
    const deadline=Date.now()+((bundle||ext==='gif')?17000:6500)
    // An older plugin must reject the envelope instead of silently using the foreground tab.
    const request=key?{name:'session_request',args:{session:key,command:name,params:args}}:{name,args}
    fs.writeFileSync(mailbox,JSON.stringify({id,deadline,...request}))
    while(!fs.existsSync(base+'.res')){
      if(Date.now()>deadline)throw Error('No editor reply. Open Blockbench, load modelling_mcp.js, allow the live folder and keep the window visible. Check the editor before retrying.')
      await wait(65)
    }
    const {result,error}=JSON.parse(fs.readFileSync(base+'.res','utf8'))
    if(error)throw Error(String(error))
    if(bundle){
      const bedrock=name==='bb_export_bedrock'
      const names=bedrock?result.textures.map((_,i)=>'texture_'+i):['front','back','left','right','top','bottom','iso','sheet']
      const images=names.map((key,i)=>{
        const url=bedrock?result.textures[i]:result.images?.[key]
        if(!url?.startsWith('data:image/png;base64,'))throw Error('Missing view: '+key)
        const bytes=Buffer.from(url.split(',')[1],'base64')
        if(bytes.toString('hex',0,8)!=='89504e470d0a1a0a')throw Error('Invalid PNG: '+key)
        return [path.join(bundle,key+'.png'),bytes]
      })
      if(bedrock){
        if(!result.geometry?.['minecraft:geometry']?.length||!result.animation?.animations)throw Error('Incomplete Bedrock export')
        for(const [key,data] of [['model.geo.json',result.geometry],['model.animation.json',result.animation]])
          images.push([path.join(bundle,key),Buffer.from(JSON.stringify(data,null,2)+'\n')])
      }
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
      if(bedrock)return {source:'editor',tab:result.tab,bundle,files:images.map(([f])=>f)}
      const [sheet,bytes]=images.at(-1)
      return {source:'editor',tab:result.tab,bundle,views:images.slice(0,-1).map(([dest])=>dest),
        file:sheet,bytes:bytes.length,mimeType:'image/png'}
    }
    if(name==='bb_checkpoint'){
      if(result.model?.meta?.model_format!=='bedrock'||!Array.isArray(result.model.elements))throw Error('Invalid checkpoint')
      fs.writeFileSync(file,JSON.stringify(result.model,null,2)+'\n',{flag:'wx'})
      return {tab:result.tab,file,workspaceFile:relativeDir+'/'+args.output}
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
    return {file,bytes:bytes.length,mimeType:'image/'+ext,...(name==='bb_compare'?{changed:result.changed,total:result.total}:name==='bb_attach_preview'?{tab:result.tab,approximate:true}:name==='bb_texture_preview'?{source:'editor',tab:result.tab,texture:result.texture}:{})}
  }finally{
    fs.rmSync(base+'.res',{force:true})
    if(fs.readFileSync(lock,'utf8')===id)fs.unlinkSync(lock)
  }
}
// Resolve image bytes after the relay returns to stay below its 1 MiB line limit.
export function content(root,name,reply){
  const parts=[{type:'text',text:JSON.stringify(reply)}]
  const {file,bytes,mimeType}=reply.data??{}
  const ext=['bb_attach_preview','bb_compare','bb_export_views','bb_texture_preview','bb_screenshot'].includes(name)?'png':name==='bb_export_gif'?'gif':null
  const dir=file&&(name==='bb_export_views'?path.dirname(path.dirname(file)):path.dirname(file))
  const base=path.join(root,'exports')
  const allowed=dir===base||(dir&&path.dirname(dir)===base&&/^session-[a-f0-9]{32}$/.test(path.basename(dir)))
  if(ext && mimeType==='image/'+ext && bytes<=3000000 &&
    allowed && (name!=='bb_export_views'||path.basename(file)==='sheet.png') && fs.realpathSync(file)===file &&
    path.extname(file)==='.'+ext && fs.statSync(file).size===bytes){
    parts.push({type:'image',mimeType,data:fs.readFileSync(file).toString('base64')})
  }
  return parts
}
