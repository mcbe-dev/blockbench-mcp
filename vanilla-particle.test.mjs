import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {vanillaParticle} from './vanilla-particle.mjs'

const version='v1.21.90.3'
const cacheDir=fs.mkdtempSync(path.join(os.tmpdir(),'bb-samples-'))
const commit='a'.repeat(40)
const fixture=new Map()
function effect(file,id,child,texture){
  const particle_effect={
    description:{identifier:'minecraft:'+id,basic_render_parameters:{texture:'textures/particle/'+texture}},
    events:{burst:{sequence:[{particle_effect:{effect:'minecraft:'+child}}]}}
  }
  fixture.set('resource_pack/particles/'+file+'.json',Buffer.from('// comment\n{"particle_effect":'+JSON.stringify(particle_effect)+',}'))
}
effect('other_name','dust','child','first')
effect('child','child','dust','second')
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
for(const n of ['first','second'])fixture.set('resource_pack/textures/particle/'+n+'.png',png)
const tree=[...fixture].map(([path,data])=>({path,type:'blob',sha:createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex')}))
const real=globalThis.fetch
let calls=0
const load=(options={})=>vanillaParticle({identifier:'minecraft:dust',version,...options},{cacheDir})
try{
  globalThis.fetch=async url=>{
    calls++
    if(url.endsWith('/git/ref/tags/'+version))return Response.json({object:{sha:commit,type:'commit'}})
    if(url.endsWith('/git/trees/'+commit+'?recursive=1'))return Response.json({tree,truncated:false})
    const name=url.split('/'+commit+'/')[1]
    assert.ok(fixture.has(name))
    return new Response(fixture.get(name))
  }
  await assert.rejects(load({identifier:'../invalid'}))
  await assert.rejects(load({version:'../bad'}))
  await assert.rejects(load({offline:true}),/No cached/)
  assert.equal(calls,0)
  const result=await load()
  assert.equal(result.particles.length,2)
  assert.equal(result.textures.length,2)
  assert.equal(result.particles[0].sheets[0],result.textures[0].file)
  assert.deepEqual(fs.readFileSync(result.json),fixture.get('resource_pack/particles/other_name.json'))
  const count=calls
  assert.deepEqual(await load({offline:true}),result)
  fs.writeFileSync(result.textures[0].file,'bad')
  await assert.rejects(load({offline:true}),/corrupt/)
  assert.equal(calls,count)
  assert.deepEqual(await load(),result)
  assert.equal(calls,count+1)
  await assert.rejects(load({identifier:'minecraft:absent'}),/not found/)
  console.log('PASS indirect sheets, cyclic references, original JSON, offline cache, repair and validation')
}finally{
  globalThis.fetch=real
  fs.rmSync(cacheDir,{recursive:true,force:true})
}
if(process.argv.includes('--online')){
  const options={version,identifier:'minecraft:falling_dust'}
  const actual=await vanillaParticle(options)
  const effect=JSON.parse(fs.readFileSync(actual.json)).particle_effect
  assert.equal(effect.description.identifier,options.identifier)
  assert.equal(actual.textures[0].path,'resource_pack/textures/particle/particles.png')
  assert.equal(actual.textures[0].width,128)
  assert.equal(actual.textures[0].height,128)
  assert.equal(effect.components['minecraft:particle_appearance_billboard'].uv.flipbook.max_frame,8)
  assert.deepEqual(await vanillaParticle({...options,offline:true}),actual)
  const other=await vanillaParticle({...options,identifier:'minecraft:huge_explosion_emitter'})
  assert.equal(other.particles[0].path,'resource_pack/particles/huge_explosion_level.json')
  console.log('PASS real falling_dust and huge_explosion_emitter at '+actual.commit)
}
