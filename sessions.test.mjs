import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {createRequire} from 'node:module'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const root=fs.mkdtempSync(path.join(os.tmpdir(),'bb-sessions-'))
Object.assign(process.env,{APPDATA:root,LOCALAPPDATA:root,BLOCKBENCH_WORKSPACE:root,BLOCKBENCH_DIRECT:'1'})
const {action}=await import('./bridge.mjs')
const run=promisify(execFile)
async function client(name,args){
  const {stdout}=await run(process.execPath,[path.join(import.meta.dirname,'bridge.mjs'),name,JSON.stringify(args)])
  return JSON.parse(stdout).data
}
let plugin,now=Date.now()-61000
function project(uuid){
  return {uuid,name:uuid,format:{id:'bedrock'},saved:true,save_path:path.join(root,uuid+'.bbmodel'),
    undo:{index:0,history:[],initEdit(){},finishEdit(){this.history.push({action:'test'});this.index++}},
    animations:[],textures:[],elements:[],select(){api.Project=this;api.Cube.all=this.elements}}
}
const [user,a,b]=['user','alpha','beta'].map(project)
for(const p of [user,a,b]){
  p.elements.push({uuid:p.uuid+'-cube',name:p.uuid,origin:[0,0,0],from:[0,0,0],to:[1,1,1],extend(props){Object.assign(this,props)}})
}
const api={Plugin:{register(id,p){plugin=p}},require:createRequire(import.meta.url),
  ModelProject:{all:[user,a,b]},Blockbench:{showQuickMessage(){}},SystemInfo:{appdata_directory:root},
  console,setInterval,clearInterval,setTimeout,clearTimeout,Date:{now:()=>now},
  document:{querySelector:()=>null},Screencam:{},Timeline:{},Format:{id:'bedrock'},Modes:{selected:{id:'edit'}},
  Cube:{},Group:{all:[]},Canvas:{updateAll(){}},
  Codecs:{project:{compile(){return {meta:{model_format:'bedrock'},elements:api.Project.elements,textures:[]}}}}}
user.select()
vm.runInNewContext(fs.readFileSync(new URL('./modelling_mcp.js',import.meta.url),'utf8'),api)
const claim=(tab,agent=tab)=>client('bb_claim',{tab,agent,minutes:1})
try{
  plugin.onload()
  const [one,two]=await Promise.all([claim('alpha'),claim('beta')])
  assert.notEqual(one.session,two.session)
  const tabs=await action('bb_tabs')
  assert.equal(tabs[1].reservation.agent,'alpha')
  assert.ok(!JSON.stringify(tabs).includes(one.session))
  await assert.rejects(claim('alpha','intruder'),/already reserved/)
  const keys=[one,two].map(({session})=>({session}))
  const both=(name,f)=>Promise.all(keys.map((key,i)=>client(name,{...key,...f(i)})))
  const scenes=await both('bb_scene',()=>({}))
  assert.deepEqual(scenes.map(s=>s.tab),['alpha','beta'])
  assert.equal(api.Project,user)
  const batch=i=>({tab:scenes[i].tab,revision:scenes[i].revision,operations:[{type:'cube',id:scenes[i].cubes[0].id,move:[i+1,0,0]}]})
  await assert.rejects(action('bb_edit',{...keys[1],...batch(0)}),/mismatch/)
  a.select()
  await assert.rejects(action('bb_edit',batch(0)),/requires a session/)
  await assert.rejects(action('bb_ui_interact',{selector:'button',operation:'click'}),/controls paused/)
  user.select()
  const edited=await both('bb_edit',batch)
  assert.equal(api.Project,user)
  assert.deepEqual([user,a,b].map(p=>p.elements[0].from[0]),[0,1,2])
  await assert.rejects(action('bb_edit',{...keys[0],...batch(0)}),/Stale/)
  assert.equal(api.Project,user)
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  api.Preview={selected:{}}
  const captures=[]
  api.Screencam.advancedScreenshot=async(p,options,done)=>{
    const tab=api.Project.uuid
    await new Promise(resolve=>setTimeout(resolve,80))
    assert.equal(api.Project.uuid,tab)
    captures.push(tab)
    done('data:image/png;base64,'+png)
  }
  const previews=await both('bb_screenshot',()=>({output:'preview.png'}))
  assert.notEqual(previews[0].file,previews[1].file)
  assert.deepEqual(captures.sort(),['alpha','beta'])
  assert.equal(api.Project,user)
  const copy=i=>({revision:edited[i].revision,output:'work.bbmodel'})
  const files=await both('bb_checkpoint',copy)
  assert.notEqual(files[0].file,files[1].file)
  assert.deepEqual(files.map(f=>JSON.parse(fs.readFileSync(f.file)).elements[0].name),['alpha','beta'])
  await assert.rejects(action('bb_checkpoint',{...keys[0],...copy(0)}),/already exists/)
  await assert.rejects(action('bb_screenshot',{...keys[0],target:'window'}),/Unsupported/)
  await action('bb_release',keys[0])
  await assert.rejects(action('bb_scene',keys[0]),/expired/)
  now+=61000
  await assert.rejects(action('bb_scene',keys[1]),/expired/)
  now=Date.now()
  const race=await Promise.allSettled([claim('alpha','first'),claim('alpha','second')])
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
  const winner=race.find(r=>r.status==='fulfilled').value
  api.ModelProject.all.splice(1,1)
  await assert.rejects(action('bb_scene',{session:winner.session}),/expired/)
  assert.equal(api.Project,user)
  console.log('PASS concurrent clients, tab isolation, checkpoint paths, contention, stale edits, release and expiration')
}finally{
  plugin.onunload()
  fs.rmSync(root,{recursive:true,force:true})
}
