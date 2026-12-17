import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
const root=fs.mkdtempSync(path.join(os.tmpdir(),'blockbench-test-'))
const textures=path.join(root,'RP','textures','entity')
fs.mkdirSync(textures,{recursive:true})
fs.writeFileSync(path.join(textures,'sample.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'))
fs.writeFileSync(path.join(root,'sample.bbmodel'),JSON.stringify({
  elements:[{uuid:'example',type:'cube',from:[0,0,0],to:[1,1,1]}],
  resolution:{width:1,height:1},textures:[{name:'original.png'}]
}))
const proc=spawn(process.execPath,[path.join(import.meta.dirname,'bridge.mjs')],{env:{...process.env,BLOCKBENCH_DIRECT:'1',BLOCKBENCH_WORKSPACE:root},stdio:['pipe','pipe','inherit']})
const iter=createInterface({input:proc.stdout})[Symbol.asyncIterator]()
let id=0
async function rpc(method,params={}){
  proc.stdin.write(JSON.stringify({jsonrpc:'2.0',method,id:++id,params})+'\n')
  const msg=JSON.parse((await iter.next()).value)
  assert.equal(msg.id,id)
  assert.ok(!msg.error)
  return msg.result
}
async function call(name,args={},fail=false){
  const result=await rpc('tools/call',{name,arguments:args})
  assert.equal(Boolean(result.isError),fail,result.content[0].text)
  if(!fail)return JSON.parse(result.content[0].text)
}
const file='sample.bbmodel',output='test_'+randomBytes(10).toString('hex')+'.bbmodel'

try{
  assert.equal((await rpc('initialize',{protocolVersion:'2025-06-18'})).protocolVersion,'2025-06-18')
  assert.equal((await rpc('tools/list')).tools.length,29)
  if(!process.env.BLOCKBENCH_TEST_OFFLINE)console.log(await call('bb_status'))
  assert.ok((await call('bb_list')).data.includes(file))
  const nested='pack one/models/sample.bbmodel'
  const folder=path.join(root,'pack one','models')
  fs.mkdirSync(folder,{recursive:true})
  fs.copyFileSync(path.join(root,file),path.join(root,nested))
  fs.mkdirSync(path.join(folder,'RP','textures','entity'),{recursive:true})
  fs.copyFileSync(path.join(textures,'sample.png'),path.join(folder,'RP','textures','entity','sample.png'))
  fs.symlinkSync(folder,path.join(root,'alias'),'junction')
  assert.deepEqual((await call('bb_list')).data,[nested,file])
  assert.deepEqual((await call('bb_list',{recursive:false})).data,[file])
  for(const bad of ['alias/sample.bbmodel','/sample.bbmodel','folder/../sample.bbmodel','C:/sample.bbmodel','sample.bbmodel:stream.bbmodel']){
    await call('bb_inspect',{file:bad},true)
  }
  const {revision,cubes}= (await call('bb_inspect',{file})).data
  const validation=(await call('bb_validate',{file:nested})).data
  assert.equal(validation.revision,revision)
  assert.equal(validation.cubes,1)
  assert.ok(validation.issues.some(issue=>issue.code==='project'))
  const args={file,output,revision,texture:'sample.png',moves:[{uuid:cubes[0].uuid,by:[1,0,0]}]}
  await call('bb_inspect',{file:'../sample.bbmodel'},true)
  await call('bb_close',{confirm:false},true)
  await call('bb_variant',{...args,revision:'bad'},true)
  await call('bb_variant',{...args,file:nested,output:'alias/bad.bbmodel'},true)
  await call('bb_variant',{...args,file:nested,output:'pack one/models/copy.bbmodel'})
  assert.ok(fs.existsSync(path.join(folder,'copy.bbmodel')))
  await call('bb_variant',args)

  assert.equal((await call('bb_inspect',{file:output})).data.cubes[0].from[0],cubes[0].from[0]+1)
  await call('bb_variant',args,true)
  assert.equal((await call('bb_inspect',{file})).data.revision,revision)
  console.log('PASS MCP, inspect, variant, safety checks')
}finally{
  proc.stdin.end()
  fs.rmSync(root,{recursive:true,force:true})
}
