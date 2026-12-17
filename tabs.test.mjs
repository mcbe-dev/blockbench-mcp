import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'

const root=fs.mkdtempSync(path.join(os.tmpdir(),'bb-tabs-'))
process.env.BLOCKBENCH_WORKSPACE=root
process.env.APPDATA=root
const {action}=await import('./bridge.mjs')
const source=path.join(root,'model.bbmodel')
const file='nested/model.bbmodel'
const model={meta:{model_format:'bedrock'},elements:[],textures:[],outliner:[]}
fs.mkdirSync(path.join(root,'nested'))
for(const f of [source,path.join(root,file)])fs.writeFileSync(f,JSON.stringify(model))
const {revision}=await action('bb_inspect',{file})
let plugin,closed=0,fail=false
const old={uuid:'source',saved:true,save_path:source,textures:[],
  select(){api.Project=this},
  async close(force){
    assert.equal(force,undefined)
    assert.notEqual(api.Project,this)
    closed++
    api.ModelProject.all.splice(api.ModelProject.all.indexOf(this),1)
    return true
  }}
const api={Plugin:{register(id,p){plugin=p}},require:createRequire(import.meta.url),
  Project:old,ModelProject:{all:[old]},Blockbench:{showQuickMessage(){}},
  SystemInfo:{appdata_directory:root},console,setInterval,clearInterval,
  document:{querySelector:()=>null},Screencam:{},Timeline:{},Formats:{bedrock:{}},
  Codecs:{project:{load(data,{path}){
    if(fail)throw Error('Codec failure')
    api.Project={uuid:'target',save_path:path,saved:true,elements:[],textures:[],format:{id:'bedrock'}}
    api.ModelProject.all.push(api.Project)
  }}}}
vm.runInNewContext(fs.readFileSync(new URL('./modelling_mcp.js',import.meta.url),'utf8'),api)
const replace=overrides=>action('bb_replace_tab',{file,revision,tab:'source',confirm:true,...overrides})
try{
  plugin.onload()
  await assert.rejects(replace({confirm:false}),/confirmation/)
  await assert.rejects(replace({tab:'stale'}),/Active tab/)
  await assert.rejects(replace({revision:'stale'}),/revision/)
  old.saved=false
  await assert.rejects(replace(),/Unsaved/)
  old.saved=true
  old.locked=true
  await assert.rejects(replace(),/Locked/)
  old.locked=false
  old.textures=[{saved:false,internal:true,source:'data:image/png;base64,changed'}]
  await assert.rejects(replace(),/embedded/i)
  old.textures=[]
  old.animations=[{saved:false}]
  await assert.rejects(replace(),/Unsaved/)
  old.animations=[]
  api.ModelProject.all.push({uuid:'other',saved:true,save_path:path.join(root,file)})
  await assert.rejects(replace(),/already open/)
  api.ModelProject.all.pop()
  fail=true
  await assert.rejects(replace(),/Codec failure/)
  assert.equal(api.Project,old)
  assert.equal(closed,0)
  fail=false
  assert.equal((await replace()).active,'target')
  assert.equal(closed,1)
  assert.equal(api.ModelProject.all.length,1)
  console.log('PASS stale, dirty, locked, duplicate, failed load and verified replacement')
} finally {
  plugin.onunload()
  fs.rmSync(root,{recursive:true,force:true})
}
