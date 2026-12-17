import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import {createRequire} from 'node:module'
import {runLive,content} from './live.mjs'

const root=fs.mkdtempSync(path.join(os.tmpdir(),'bb-live-'))
process.env.APPDATA=root
let plugin,zoom=0,clicked=0
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const gif='R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
const point={clone(){return this},copy(){}}
const el={isConnected:true,id:'test',className:'',getClientRects:()=>[{}],
  closest:s=>s.startsWith('#interface')?{}:null,
  contains:x=>x===el,getBoundingClientRect:()=>({x:0,y:0,width:10,height:10}),
  click(){clicked++},getAttribute:()=>null,hasAttribute:()=>false,localName:'button',childNodes:[]}
let start
const doc={createElement:()=>({dataset:{},append(){}}),head:{append(){}},body:{append(){}},
  documentElement:{outerHTML:'<html><body>Mock editor</body></html>'}}
// Blockbench can omit client-created request files from scoped directory
// listings. The plugin must create the shared inbox before the client writes.
const requireModule=createRequire(import.meta.url)
const scopedFs={...fs,readdirSync:()=>[]}
const api={
  Plugin:{register(id,p){plugin=p}},SystemInfo:{appdata_directory:root},require:id=>id==='fs'?scopedFs:requireModule(id),
  document:{hasFocus:()=>true,querySelectorAll:s=>s==='duplicate'?[el,el]:[el],
    querySelector:s=>s==='#gif_recording_frame'&&start?{querySelector:()=>({click:start})}:null,
    elementFromPoint:()=>el,implementation:{createHTMLDocument:()=>doc}},
  BarItems:{zoom_in:{trigger(){zoom++}}},Condition:()=>true,Project:{name:'sample'},
  Blockbench:{version:'fixture',showQuickMessage(){}},Modes:{selected:{id:'edit'}},getComputedStyle:()=>({visibility:'visible'}),
  Screencam:{gif_crop:{},async advancedScreenshot(p,opts,cb){cb('data:image/png;base64,'+png)},
    async createGif(opts,cb){start=()=>cb('data:image/gif;base64,'+gif)}},
  Preview:{selected:{camera:{position:point},controls:{target:point}}},
  Timeline:{},Animator:{open:false},crypto,console,setInterval,clearInterval,setTimeout,clearTimeout
}
vm.runInNewContext(fs.readFileSync(new URL('./modelling_mcp.js',import.meta.url),'utf8'),api)
const call=(name,args={})=>runLive(root,name,args)
try{
  plugin.onload()
  assert.ok(fs.existsSync(path.join(root,'ModellingBlockbench','live','inbox.json')))
  const first=call('bb_actions')
  await assert.rejects(call('bb_actions'),/Editor busy/)
  assert.deepEqual((await first).actions,['zoom_in'])
  assert.equal(fs.readFileSync(path.join(root,'ModellingBlockbench','live','inbox.json'),'utf8'),'')
  await call('bb_action',{id:'zoom_in'})
  assert.equal(zoom,1)
  await assert.rejects(call('bb_action',{id:'delete'}))
  const html=await call('bb_ui_html')
  assert.equal(html.count,1)
  assert.equal(fs.readFileSync(html.file,'utf8'),html.html)
  await call('bb_ui_interact',{selector:'#test',operation:'click'})
  assert.equal(clicked,1)
  await assert.rejects(call('bb_ui_interact',{selector:'duplicate',operation:'click'}))
  await assert.rejects(call('bb_ui_interact',{ref:'missing',operation:'click'}))
  for(const [name,output,expected] of [['bb_screenshot','image.png',png],['bb_export_gif','test.gif',gif]]){
    const data=await call(name,{output})
    assert.equal(content(root,name,{data})[1].data,expected)
    await assert.rejects(call(name,{output}),/already exists/)
    await assert.rejects(call(name,{output:'../'+output}))
  }
  await assert.rejects(call('bb_export_views',{bundle:'../escape'}))
  await assert.rejects(call('bb_export_views',{size:2048}))
  await assert.rejects(call('bb_texture_preview',{scale:0}))
  const ctx={drawImage(){},fillRect(){},fillText(){}}
  const canvas={getContext:()=>ctx,toDataURL:()=>'data:image/png;base64,'+png}
  api.document.createElement=()=>canvas
  api.Project.textures=[{name:'test.png',canvas:{width:16,height:16}}]
  const preview=await call('bb_texture_preview',{scale:8})
  assert.equal(canvas.width,128)
  assert.equal(ctx.imageSmoothingEnabled,false)
  assert.equal(content(root,'bb_texture_preview',{data:preview})[1].data,png)
  await assert.rejects(call('bb_texture_preview',{index:1}))
  start=undefined
  api.Format={}
  api.Canvas={withoutGizmos:cb=>cb()}
  api.Project.elements=[]
  api.THREE={Box3:class{isEmpty(){return false}getCenter(){return {}}getSize(){return {length:()=>16}}},
    Vector3:class{fromArray(){return this}sub(){return this}normalize(){return this}}}
  api.DefaultCameraPresets=['isometric_right','north','south','east','west','top','bottom'].map(id=>({id}))
  api.Screencam.NoAAPreview={setProjectionMode(){},setLockedAngle(){},resize(){},render(){},canvas,
    controls:{target:point},camera:{position:{copy:()=>({addScaledVector(){}})},updateProjectionMatrix(){},lookAt(){}}}
  const views=await call('bb_export_views',{bundle:'views'})
  assert.equal(views.views.length,7)
  assert.ok(views.views.every(f=>fs.existsSync(f)))
  assert.equal(content(root,'bb_export_views',{data:views})[1].data,png)
  await assert.rejects(call('bb_export_views',{bundle:'views'}),/already exists/)
  await assert.rejects(call('bb_export_gif',{fps:2,frames:72}))
  await assert.rejects(call('bb_ui_interact',{selector:'body',operation:'set'}))
  api.Format.id='bedrock'
  api.Group={all:[]}
  const box={box_uv:true,from:[0,0,0],to:[2,2,2],uv_offset:[0,0]}
  api.Cube={all:[{...box,uuid:'one'},{...box,uuid:'two'},{...box,uuid:'three',uv_offset:[12,0]}]}
  Object.assign(api.Project,{uuid:'fixture',undo:{history:[],index:0},animations:[],texture_width:16,texture_height:16})
  const uv=await call('bb_uv')
  assert.equal(uv.count,1)
  assert.deepEqual(uv.outside,['three'])
  const {tab,revision}=await call('bb_scene')
  const batch={tab,revision,operations:[{type:'pack_uv'}]}
  await assert.rejects(call('bb_edit',{...batch,tab:'other'}),/Stale edit/)
  await assert.rejects(call('bb_history',{tab,revision,direction:'undo'}),/adjacent MCP/)
  api.Cube.all[0].uv_offset=[1,0]
  await assert.rejects(call('bb_edit',batch),/Stale edit/)
  for(const op of [{type:'cube',move:[0]},{type:'keyframe',remove:'false'},{type:'pixels',points:[[0,null,'red']]},{type:'delete_cube',name:'all'}]){
    await assert.rejects(call('bb_edit',{...batch,operations:[op]}),/Invalid/)
  }
  api.Codecs={bedrock:{compile:()=>({'minecraft:geometry':[{}]})}}
  api.Project.textures[0].getDataURL=()=>canvas.toDataURL()
  const exported=await call('bb_export_bedrock',{bundle:'native'})
  assert.equal(exported.files.length,3)
  assert.ok(exported.files.every(f=>fs.existsSync(f)))
  await assert.rejects(call('bb_export_bedrock',{bundle:'native'}),/already exists/)
  await assert.rejects(call('bb_compare',{before:'../image.png',after:'image.png'}))
  await assert.rejects(call('bb_attach_preview',{scale:0}))
  console.log('PASS scene revisions, history guards, UV diagnostics, native export and edit inputs')
  console.log('PASS plugin request loop, HTML, interaction, actions, capture transport and limits (mock editor)')
}finally{
  plugin.onunload()
  fs.rmSync(root,{recursive:true,force:true})
}
