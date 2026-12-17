import {createHash} from 'node:crypto'

const vector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite)
export function validateModel(buf,file){
  const project=JSON.parse(buf)
  const issues=[]
  let errors=0,warnings=0
  function report(level,code,element,detail){
    level==='error'?errors++:warnings++
    if(issues.length<150)issues.push({level,code,element,detail})
  }
  const error=(...args)=>report('error',...args)
  const warn=(...args)=>report('warning',...args)
  const elements=Array.isArray(project?.elements)?project.elements:[]
  const textures=Array.isArray(project?.textures)?project.textures:[]
  const {width,height}=project?.resolution??{}
  const resolution=[width,height].every(n=>Number.isInteger(n)&&n>0)
  if(!project?.meta?.model_format||!Array.isArray(project?.elements))error('project',null,'Missing model format or elements')
  if(!resolution)error('resolution',null,'Expected positive integer UV dimensions')
  if(!textures.length)warn('textures',null,'No textures')
  const textureIds=new Set()
  for(const [i,t] of textures.entries()){
    if(t?.uuid)textureIds.add(t.uuid)
    if(!t?.source?.startsWith?.('data:image/png;base64,')){
      warn('unverified_texture',i,'External or non-PNG texture')
      continue
    }
    const png=Buffer.from(t.source.split(',')[1],'base64')
    if(png.length<33||png.toString('hex',0,8)!=='89504e470d0a1a0a'||png.toString('ascii',12,16)!=='IHDR'){
      error('png_header',i,'Invalid embedded PNG header')
    }else{
      const w=png.readUInt32BE(16),h=png.readUInt32BE(20)
      if(resolution&&(w!==width||h!==height))warn('texture_scale',i,'PNG '+w+'x'+h+' differs from UV resolution')
    }
  }
  const ids=new Set()
  let cubes=0
  for(const [i,e] of elements.entries()){
    if(!e?.uuid||ids.has(e.uuid))error('element_id',i,'Missing or duplicate element UUID')
    else ids.add(e.uuid)
    if(e?.type!=='cube')continue
    cubes++
    if(!vector(e.from,3)||!vector(e.to,3)){error('bounds',i,'Invalid coordinates');continue}
    const size=e.to.map((n,j)=>n-e.from[j])
    if(size.some(n=>n<0))error('inverted_cube',i,'Reversed bounds')
    if(size.includes(0))warn('flat_cube',i,'Zero thickness may be intentional')
    if(e.origin!==undefined&&!vector(e.origin,3))error('pivot',i,'Invalid pivot')
    const box=e.box_uv??project.meta?.box_uv
    if(box){
      const [x,y,z]=size.map(Math.abs)
      if(!vector(e.uv_offset,2))error('uv_offset',i,'Invalid Box UV offset')
      else{
        const [u,v]=e.uv_offset
        if(resolution&&(u<0||v<0||u+2*(x+z)>width||v+y+z>height))warn('box_uv_range',i,'Box UV envelope extends outside the texture')
      }
    }
    for(const [face,data] of Object.entries(e.faces??{})){
      const ref=data?.texture
      if(ref===null||ref===false)continue
      if(ref!==undefined&&!textureIds.has(ref)&&!(Number.isInteger(ref)&&ref>=0&&ref<textures.length))
        error('texture_reference',i,face+' references a missing texture')
      if(!box){
        if(!vector(data?.uv,4))error('face_uv',i,face+' has invalid coordinates')
        else if(resolution&&data.uv.some((n,k)=>n<0||n>(k%2?height:width)))warn('face_uv_range',i,face+' extends outside the texture')
      }
    }
  }
  if(cubes<elements.length)warn('coverage',null,'Only cube geometry is checked')
  return {source:'disk',file,revision:createHash('sha256').update(buf).digest('hex'),
    format:project?.meta?.model_format,resolution:{width,height},cubes,textures:textures.length,
    errors,warnings,ok:errors===0,issues,truncated:errors+warnings>issues.length}
}
