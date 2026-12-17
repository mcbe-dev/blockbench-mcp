import {validateModel} from './validate.mjs'
import assert from 'node:assert/strict'

const cube={type:'cube',uuid:'one',from:[0,0,0],to:[2,3,4],uv_offset:[0,0],faces:{north:{texture:0}}}
const texture={source:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}
function check(elements,extra={}){
  return validateModel(Buffer.from(JSON.stringify({meta:{box_uv:true,model_format:'bedrock'},
    resolution:{width:16,height:16},textures:[texture],elements,...extra})),'sample.bbmodel')
}
const good=check([cube])
assert.equal(good.errors,0)
assert.equal(good.warnings,1)
assert.equal(good.issues[0].code,'texture_scale')
const issues=check([cube,{...cube,uv_offset:[10,10],origin:[1],faces:{north:{texture:4}}},
  {...cube,uuid:'two',to:[1,-1,0]}, {...cube,uuid:'three',box_uv:false,faces:{west:{uv:[0,0,30,40]}}}],
  {textures:[{source:'data:image/png;base64,aaaa'}]}).issues
for(const id of ['png_header','texture_reference','pivot','element_id','box_uv_range','face_uv_range','inverted_cube','flat_cube']){
  assert.ok(issues.some(i=>i.code===id),id)
}
assert.equal(check(Array(200).fill(cube)).truncated,true)
console.log('PASS cube geometry, UV, reference and texture diagnostics')
