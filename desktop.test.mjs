import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'bb-desktop-test-'))
process.on('exit',()=>fs.rmSync(temp,{recursive:true,force:true}))
process.env.BLOCKBENCH_WORKSPACE=temp
fs.writeFileSync(path.join(temp,'sample.bbmodel'),'{}')
const {action}=await import('./bridge.mjs')
import {EventEmitter} from 'node:events'
import assert from 'node:assert/strict'
let count=0, launches=0
const desktop={
  exists:()=>true,
  windows(close){
    if(!close)return String(count)
    if(count!==1)return 'False'
    count=0
    return 'True'
  },
  spawn(exe,args){
    assert.match(exe,/Blockbench[.]exe$/)
    if(args.length)assert.match(args[0],/sample[.]bbmodel$/)
    launches++
    count=1
    const p=new EventEmitter()
    p.unref=()=>{}
    queueMicrotask(()=>p.emit('spawn'))
    return p
  }
}
assert.ok((await action('bb_launch',{},desktop)).requested)
assert.ok((await action('bb_launch',{},desktop)).alreadyOpen)
assert.equal(launches,1)
await assert.rejects(action('bb_close',{confirm:false},desktop))
assert.ok((await action('bb_close',{confirm:true},desktop)).requested)
assert.equal(count,0)
await action('bb_open',{file:'sample.bbmodel'},desktop)
assert.equal(launches,2)
count=2
assert.equal((await action('bb_close',{confirm:true},desktop)).requested,false)
console.log('PASS simulated launch, open, duplicate, close and ambiguous target')
