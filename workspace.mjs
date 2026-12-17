import fs from 'node:fs'
import path from 'node:path'

const reserved=/^(con|prn|aux|nul|com[0-9]|lpt[0-9])([.]|$)/i
const excluded=new Set(['node_modules','.git','.svn','.hg'])
function valid(part){
  return part.length>0 && !reserved.test(part) && !excluded.has(part.toLowerCase()) &&
    !/[. ]$|[<>:"/\\|?*\x00-\x1f]/.test(part)
}

export function resolveFile(root,relative,extension,output=false){
  if(typeof relative!=='string')throw Error('Expected a workspace-relative filename')
  const parts=relative.split(/[\\/]/)
  if(!parts.every(valid)||!parts.at(-1).toLowerCase().endsWith(extension))throw Error('Invalid workspace path')
  let current=root
  for(const [i,part] of parts.entries()){
    current=path.join(current,part)
    const final=i===parts.length-1
    const stat=fs.lstatSync(current,{throwIfNoEntry:false})
    if(!stat && output && final) return current
    if(!stat || stat.isSymbolicLink() || (final?!stat.isFile():!stat.isDirectory()))
      throw Error('Missing file, link or invalid directory')
    if(path.relative(current,fs.realpathSync.native(current))!=='')throw Error('Path alias not allowed')
  }
  return current
}

export function listModels(root,recursive=true){
  if(typeof recursive!=='boolean')throw Error('Expected recursive boolean')
  const files=[]
  function visit(dir,base){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      const name=entry.name
      if(!valid(name)||entry.isSymbolicLink())continue
      if(entry.isDirectory() && recursive)visit(path.join(dir,name),base+name+'/')
      if(entry.isFile() && name.toLowerCase().endsWith('.bbmodel'))files.push(base+name)
    }
  }
  visit(root,'')
  return files.sort()
}
