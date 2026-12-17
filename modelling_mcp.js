/* Blockbench desktop plugin. Load from File once in the Plugins dialog. */
(() => {
  const actions = ['select_all','unselect_all','focus_on_selection','toggle_camera_projection',
    'zoom_in','zoom_out','zoom_reset','timeline_focus','advanced_screenshot','record_model_gif']
  const refs = new Map()
  let timer, busy = false
  const blocked = 'script,style,link,meta,iframe,webview,object,embed,template,noscript,' +
    'input[type=password],input[type=hidden],input[type=file],textarea,[contenteditable=true],'+
    '[autocomplete*=password],#plugin_browser,#settings,#login'
  const visible = el => el.isConnected && (el.getClientRects().length || getComputedStyle(el).display==='contents') &&
    !el.closest(blocked+', [inert]') && getComputedStyle(el).visibility === 'visible'
  function snapshot(a) {
    const roots = document.querySelectorAll(a.selector || 'body')
    if (roots.length !== 1) throw Error('Select exactly one container, found '+roots.length)
    const root = roots[0]
    if (!visible(root)) throw Error('Container unavailable')
    refs.clear()
    const prefix = crypto.randomUUID().slice(0,8)
    const doc = document.implementation.createHTMLDocument('Blockbench UI')
    const meta = doc.createElement('meta')
    meta.httpEquiv = 'Content-Security-Policy'
    meta.content = "default-src 'none'; style-src 'unsafe-inline'"
    doc.head.append(meta)
    const style = doc.createElement('style')
    style.textContent = 'body{background:#20232a;color:#ddd;font:14px system-ui} [data-bb]{display:block;margin:4px;padding-left:8px;border-left:1px solid #596477} [data-bb]::before{content:attr(data-bb) " ";color:#8cc9ff;font:11px monospace}'
    doc.head.append(style)
    function copy(el) {
      if (refs.size >= 12000) throw Error('Use a smaller UI container')
      if (!visible(el)) return
      const tag = el.localName
      const clean = doc.createElement(/^(div|span|section|header|footer|nav|main|button|input|label|ul|ol|li|p|i|select|option|aside|h[1-6])$/.test(tag)?tag:'div')
      const ref = prefix+'-'+refs.size
      refs.set(ref,{el,label:el.getAttribute('title'),id:el.id})
      clean.dataset.bb = ref
      if (tag!==clean.localName) clean.dataset.tag=tag
      for (const attr of ['id','class','title','role','aria-label','aria-checked','aria-selected','disabled','tool','mode']) {
        if (el.hasAttribute(attr)) clean.setAttribute(attr,el.getAttribute(attr).slice(0,256))
      }
      for (const child of el.childNodes) {
        if (child.nodeType===3 && child.textContent.trim()) clean.append(child.textContent.trim().slice(0,300))
        if (child.nodeType===1) {
          const item=copy(child)
          if(item) clean.append(item)
        }
      }
      return clean
    }
    doc.body.append(copy(root))
    return {html:'<!doctype html>'+doc.documentElement.outerHTML,count:refs.size}
  }
  function interact(a) {
    let el
    if (a.ref) {
      const entry = refs.get(a.ref)
      if (!entry || entry.el.id!==entry.id || entry.el.getAttribute('title')!==entry.label) throw Error('Refresh UI references')
      el=entry.el
    } else {
      const matches=Array.from(document.querySelectorAll(a.selector)).filter(visible)
      if (matches.length!==1) throw Error('Expected one visible element, found '+matches.length)
      el=matches[0]
    }
    if (!visible(el) || el.closest('a,dialog,.dialog,.contextMenu,#menu_bar,#title_bar,.disabled,[disabled],[aria-disabled=true],form,[type=submit]') ||
        !el.closest('#interface,#work_screen,#mode_selector,#outliner,#panel_outliner,#panel_textures,#preview') ||
        /delete|remove|close|plugin|developer|account|upload|import|export|save|settings|script|console/i.test([el.id,el.className,el.title,el.closest('[tool]')?.getAttribute('tool')].join(' '))) {
      throw Error('Target unavailable or outside the editor controls')
    }
    const rect=el.getBoundingClientRect()
    const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)
    if(!hit || !el.contains(hit)) throw Error('Target obscured or off screen')
    if(a.operation==='click') el.click()
    else if(a.operation==='focus') el.focus()
    else if(a.operation==='hover') {
      for (const type of ['mouseover','mouseenter']) el.dispatchEvent(new MouseEvent(type,{bubbles:type==='mouseover'}))
    } else if(a.operation==='set' && el.matches('input[type=text],input[type=number],input[type=search],select') && !el.readOnly) {
      if(typeof a.value!=='string'||a.value.length>256)throw Error('Expected a short string')
      el.value=a.value
      for(const type of ['input','change'])el.dispatchEvent(new Event(type,{bubbles:true}))
    } else throw Error('Unsupported operation or field')
    return {operation:a.operation,tag:el.localName,id:el.id}
  }
  async function capture(name,a) {
    const gif=name==='bb_export_gif'
    if (a.target!=='window' && (!Project || !Preview.selected)) throw Error('Open a model first')
    if (document.querySelector('#gif_recording_frame')||Screencam.processing_gif) throw Error('Capture already active')
    const width=a.width??(gif?384:768),height=a.height??width
    const preview=Preview.selected
    if (gif && a.mode==='animation' && (!Animator.open||!Animation.selected?.length)) throw Error('Select an animation in Animate mode')
    const previous=gif?{crop:{...Screencam.gif_crop},position:preview.camera.position.clone(),
      target:preview.controls.target.clone(),speed:preview.controls.autoRotateSpeed,
      auto:preview.controls.autoRotate,time:Timeline.time,playing:Timeline.playing}:null
    let timeout, frame
    try {
      const data=await new Promise((resolve,reject)=>{
        timeout=setTimeout(()=>reject(Error('Capture timed out')),14500)
        if (gif) {
          Screencam.createGif({silent:true,format:'gif',resolution:[width,height],length_mode:'frames',
            length:a.frames??24,fps:a.fps??10,turnspeed:a.mode==='animation'?0:(a.speed??12),
            play:a.mode==='animation',background:a.background},resolve).then(()=>{
              frame=document.querySelector('#gif_recording_frame')
              const start=frame?.querySelector('.gif_record_button')
              if(!start)throw Error('Recorder unavailable')
              start.click()
            }).catch(reject)
        } else if (a.target==='window') Screencam.fullScreen({},resolve)
        else Screencam.advancedScreenshot(preview,{resolution:[width,height],angle_preset:'view',anti_aliasing:'msaa'},resolve).catch(reject)
      })
      return {data}
    } finally {
      clearTimeout(timeout)
      if (previous) {
        if(frame?.isConnected)frame.querySelector('#gif_recording_controls')?.lastElementChild?.click()
        Object.assign(Screencam.gif_crop,previous.crop)
        preview.camera.position.copy(previous.position)
        preview.controls.target.copy(previous.target)
        preview.controls.autoRotateSpeed=previous.speed
        preview.controls.autoRotate=previous.auto
        if (Animator.open) {
          Timeline.setTime(previous.time)
          if(previous.playing)Timeline.start()
        }
      }
    }
  }
  function surface(w,h) {
    const canvas=document.createElement('canvas')
    canvas.width=w
    canvas.height=h
    canvas.getContext('2d').imageSmoothingEnabled=false
    return canvas
  }
  function texturePreview(a) {
    const t=Project?.textures?.[a.index??0]
    if(!t || t.error)throw Error('Texture unavailable')
    const img=t.canvas?.width?t.canvas:t.img
    const scale=a.scale??Math.max(1,Math.floor(768/Math.max(img.width,img.height)))
    const w=img.width*scale,h=img.height*scale
    if(!w||!h||w>4096||h>4096)throw Error('Use a scale producing at most 4096 pixels per side')
    const canvas=surface(w,h)
    canvas.getContext('2d').drawImage(img,0,0,w,h)
    return {tab:Project.uuid,texture:t.name,data:canvas.toDataURL()}
  }
  function exportViews({size=512,padding=10}) {
    if(!Project || Format.image_editor || Timeline.playing || Screencam.processing_gif ||
        document.querySelector('#gif_recording_frame'))throw Error('Open a stationary 3D model first')
    const preview=Screencam.NoAAPreview
    const bounds=new THREE.Box3()
    for(const element of Project.elements){
      const mesh=element.mesh
      if(!mesh?.geometry || element.visibility===false)continue
      let visible=true
      for(let node=mesh;node;node=node.parent)if(!node.visible)visible=false
      if(!visible)continue
      mesh.updateWorldMatrix(true,false)
      mesh.geometry.computeBoundingBox()
      bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld))
    }
    if(bounds.isEmpty())throw Error('No visible geometry')
    const center=bounds.getCenter(new THREE.Vector3())
    const span=bounds.getSize(new THREE.Vector3()).length()
    if(!Number.isFinite(span)||span<=0)throw Error('Invalid model bounds')
    const edge=Math.min(size,320),row=edge+34
    const sheet=surface(edge*4,row*2),ctx=sheet.getContext('2d')
    ctx.fillStyle='#202731'
    ctx.fillRect(0,0,sheet.width,sheet.height)
    ctx.font='bold 15px sans-serif'
    ctx.fillStyle='#e3eaf1'
    ctx.textAlign='center'
    const images={}
    const views={iso:'isometric_right',front:'north',back:'south',left:'east',
      right:'west',top:'top',bottom:'bottom'}
    Canvas.withoutGizmos(()=>{
      preview.setProjectionMode(true)
      preview.setLockedAngle(null)
      preview.resize(size,size)
      const camera=preview.camera
      let i=0
      for(const [label,id] of Object.entries(views)){
        const preset=DefaultCameraPresets.find(p=>p.id===id)
        const direction=new THREE.Vector3().fromArray(preset.position)
          .sub(new THREE.Vector3().fromArray(preset.target)).normalize()
        preview.controls.target.copy(center)
        camera.position.copy(center).addScaledVector(direction,Math.max(512,span*2))
        camera.zoom=(camera.right-camera.left)*(1-padding/50)/span
        camera.updateProjectionMatrix()
        camera.lookAt(center)
        preview.render()
        images[label]=preview.canvas.toDataURL()
        const x=i%4*edge,y=Math.floor(i/4)*row
        ctx.drawImage(preview.canvas,x,y,edge,edge)
        ctx.fillText(label.toUpperCase(),x+edge/2,y+edge+13)
        i++
      }
    })
    ctx.fillText(Project.name.slice(0,32),edge*3.5,row+edge/2-10,edge-20)
    ctx.font='13px sans-serif'
    ctx.fillText(size+' × '+size+' px',edge*3.5,row+edge/2+16)
    images.sheet=sheet.toDataURL()
    return {tab:Project.uuid,images}
  }
  function tabBlocker(tab) {
    if (!tab.save_path) return 'No saved project path'
    if (tab.saved!==true) return 'Unsaved project'
    if (tab.locked || tab.EditSession || tab.undo?.current_save) return 'Locked, shared or editing'
    // Blockbench marks fromDataURL() textures unsaved on initial load.
    // Embedded data must separately match the saved project's PNG bytes.
    if (tab.textures?.some(t=>t.saved===false && (!t.internal || t.path || !t.source?.startsWith('data:image/'))))
      return 'Unsaved external texture'
    for (const items of [tab.animations,tab.animation_controllers]) {
      if (items?.some(item=>item.saved===false)) return 'Unsaved texture or animation'
    }
    return null
  }
  function embedded(tab) {
    return (tab.textures||[]).flatMap((t,index)=>t.saved===false && t.internal
      ? [{index,hash:require('crypto').createHash('sha256').update(t.source||'').digest('hex')}] : [])
  }
  function tabs() {
    return ModelProject.all.map(tab=>({
      id:tab.uuid,name:tab.name,reservation:owner(tab)?{agent:owner(tab).agent,expires:owner(tab).expires}:null,path:tab.save_path||null,active:Project===tab,
      saved:tab.saved===true,embedded:embedded(tab),blocked:tabBlocker(tab)
    }))
  }
  async function replaceTab({tab,source,target,project,verified},deadline) {
    const old=Project
    const path=require('path')
    const same=(a,b)=>!!a && path.relative(a,b)===''
    if (!old || old.uuid!==tab || old.save_path!==source) throw Error('Active tab changed')
    const changed=()=>JSON.stringify(embedded(old))!==JSON.stringify(verified)
    if (tabBlocker(old) || changed()) throw Error(tabBlocker(old)||'Embedded texture changed')
    if (document.querySelector('#gif_recording_frame') || Screencam.processing_gif || Timeline.playing)
      throw Error('Stop playback or recording first')
    if (ModelProject.all.some(p=>p!==old && same(p.save_path,target))) throw Error('Target already open in another tab')
    if (!Object.hasOwn(Formats,project.meta.model_format) || project.editor_state || project.meta.backup)
      throw Error('Unsupported project format or backup')
    const before=new Set(ModelProject.all)
    const count=project.elements.length, textures=project.textures.length
    let next
    try {
      // Use the native project codec so even a same-path reload gets a fresh tab.
      Codecs.project.load(project,{path:target})
      next=Project
      if (!next || before.has(next) || !same(next.save_path,target) ||
          next.elements.length!==count || next.textures.length!==textures ||
          next.format.id!==project.meta.model_format) throw Error('Replacement did not load completely')
      await Promise.all(next.textures.map(t=>t.img?.decode?.()))
      if (Project!==next || !ModelProject.all.includes(old) || old.save_path!==source ||
          old.uuid!==tab || changed() || tabBlocker(old) || tabBlocker(next) || next.textures.some(t=>t.error) ||
          Date.now()>deadline-1000) throw Error('Tab state changed or assets failed to load')
      // No forced close. The editor retains its own save and lock checks.
      if (!await old.close() || ModelProject.all.includes(old)) throw Error('Source tab was not closed')
      if (Project!==next) next.select()
      return {replaced:tab,active:next.uuid}
    } catch (error) {
      if (Project===next && ModelProject.all.includes(old)) old.select()
      throw error
    }
  }
  const mcpEdits=new WeakSet()
  const digest=value=>require('crypto').createHash('sha256').update(value).digest('hex')
  function ensure(condition,message){
    if(!condition)throw Error(message)
  }
  function vec(value,length=3){
    ensure(Array.isArray(value)&&value.length===length&&value.every(n=>Number.isFinite(n)&&Math.abs(n)<=4096),'Invalid vector')
    return value.slice()
  }
  function byId(items,id){
    const item=items.find(v=>v.uuid===id)
    ensure(item,'Unknown ID: '+id)
    return item
  }
  function sceneState(){
    ensure(Project && Format.id==='bedrock','Open a Bedrock model')
    const undo=Project.undo
    const entry=i=>mcpEdits.has(undo.history[i])?undo.history[i].action:null
    const describe=e=>({id:e.uuid,name:e.name,parent:e.parent?.uuid||'root',origin:e.origin,rotation:e.rotation})
    const state={tab:Project.uuid,format:Format.id,mode:Modes.selected?.id,
      resolution:[Project.texture_width,Project.texture_height],
      cubes:Cube.all.map(c=>({...describe(c),from:c.from,to:c.to,uv:c.uv_offset,box:c.box_uv})),
      bones:Group.all.map(describe),
      textures:Project.textures.map(t=>({id:t.uuid,name:t.name,width:t.width,height:t.height,hash:digest(t.source||'')})),
      animations:Project.animations.map(a=>({id:a.uuid,name:a.name,length:a.length,loop:a.loop,
        keys:Object.values(a.animators).flatMap(b=>b.keyframes.map(k=>({bone:b.uuid,channel:k.channel,time:k.time,
          interpolation:k.interpolation,value:k.data_points.map(p=>[p.x,p.y,p.z])}))) })),
      index:undo.index,undo:entry(undo.index-1),redo:entry(undo.index)}
    state.revision=digest(JSON.stringify([state,undo.history[undo.index-1]?.time]))
    return state
  }
  function checkEdit(a){
    const state=sceneState()
    ensure(state.tab===a.tab && state.revision===a.revision,'Stale edit. Refresh bb_scene')
    ensure(!Project.locked&&!Project.EditSession&&!Project.undo.current_save&&!Timeline.playing&&
      !document.querySelector('#gif_recording_frame')&&!Screencam.processing_gif,'Editor busy or locked')
  }
  function history(a){
    checkEdit(a)
    const undo=Project.undo
    const i=a.direction==='undo'?undo.index-1:undo.index
    ensure(['undo','redo'].includes(a.direction)&&mcpEdits.has(undo.history[i]),'Only adjacent MCP edits can be replayed')
    undo[a.direction]()
    Canvas.updateAll()
    return sceneState()
  }
  function pixelColor(color){
    ensure(typeof color==='string'&&/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(color),'Expected #RRGGBB or #RRGGBBAA')
    return color.length===7?color.toLowerCase()+'ff':color.toLowerCase()
  }
  function textureData(index){
    const tex=Project.textures[index??0]
    ensure(tex&&!tex.error&&!tex.layers_enabled&&!tex.sync_to_project,'Expected a loaded flat texture without project sync')
    const ctx=tex.canvas.getContext('2d')
    ensure(tex.canvas.width*tex.canvas.height<=4194304,'Texture exceeds four million pixels')
    return {tex,ctx,pixels:ctx.getImageData(0,0,tex.canvas.width,tex.canvas.height)}
  }
  const rgba=(d,i)=>d[i]*16777216+d[i+1]*65536+d[i+2]*256+d[i+3]
  function palette(a){
    const {pixels,tex}=textureData(a.index)
    const counts=new Map()
    for(let i=0;i<pixels.data.length;i+=4){
      const c=rgba(pixels.data,i)
      counts.set(c,(counts.get(c)||0)+1)
      ensure(counts.size<=65536,'Too many unique colors')
    }
    return {tab:Project.uuid,texture:tex.name,total:counts.size,colors:[...counts].sort((a,b)=>b[1]-a[1]).slice(0,256)
      .map(([color,count])=>({color:'#'+color.toString(16).padStart(8,'0'),count}))}
  }
  function paint(op){
    const {tex,ctx,pixels}=textureData(op.index)
    ensure(tex.internal,'Pixel editing requires an embedded texture')
    const {width,height,data}=pixels
    if(op.type==='pixels'){
      ensure(Array.isArray(op.points)&&op.points.length>0&&op.points.length<=8192,'Provide 1 to 8192 pixels')
      for(const [x,y,color] of op.points){
        ensure(Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<width&&y<height,'Pixel outside texture')
        data.set(pixelColor(color).slice(1).match(/../g).map(c=>parseInt(c,16)),(y*width+x)*4)
      }
    }else{
      const from=parseInt(pixelColor(op.from).slice(1),16)
      const to=pixelColor(op.to).slice(1).match(/../g).map(c=>parseInt(c,16))
      let found=false
      for(let i=0;i<data.length;i+=4)if(rgba(data,i)===from){data.set(to,i);found=true}
      ensure(found,'Source color not found')
    }
    ctx.putImageData(pixels,0,0)
    tex.updateChangesAfterEdit()
  }
  function boxLayout(pack=false,gap=1){
    ensure(Number.isInteger(gap)&&gap>=0&&gap<=16,'Invalid UV gap')
    const w=Project.texture_width,h=Project.texture_height
    ensure(Cube.all.length<=1500 && Project.textures.length<=1,'Expected at most 1500 cubes and one texture')
    const boxes=Cube.all.map(c=>{
      ensure(c.box_uv,'Only Box UV cubes supported')
      const [x,y,z]=c.to.map((n,i)=>n-c.from[i])
      ensure([x,y,z,...c.uv_offset].every(Number.isInteger)&&Math.min(x,y,z)>0,'Use positive integer Box UV dimensions and integer offsets')
      return {id:c.uuid,u:c.uv_offset[0],v:c.uv_offset[1],x,y,z,width:2*(x+z),height:y+z}
    })
    const overlaps=[],outside=[]
    let count=0
    const strips=b=>[[b.u+b.z,b.v,2*b.x,b.z],[b.u,b.v+b.z,b.width,b.y]]
    for(const [i,b] of boxes.entries()){
      if(b.u<0||b.v<0||b.u+b.width>w||b.v+b.height>h)outside.push(b.id)
      for(let j=0;j<i;j++){
        const t=boxes[j]
        if(b.u+b.width<=t.u||t.u+t.width<=b.u||b.v+b.height<=t.v||t.v+t.height<=b.v)continue
        if(strips(b).some(([x,y,w,h])=>strips(t).some(([a,b,c,d])=>x<a+c&&a<x+w&&y<b+d&&b<y+h))){
          count++
          if(overlaps.length<100)overlaps.push([t.id,b.id])
        }
      }
    }
    if(pack){
      ensure(!outside.length,'Fix UV bounds before packing')
      const t=Project.textures.length?textureData(0):null
      if(t)ensure(t.tex.internal&&t.pixels.width===w&&t.pixels.height===h,'Packing requires an embedded texture at UV resolution')
      let u=0,v=0,row=0
      for(const b of boxes.sort((a,b)=>b.height-a.height||b.width-a.width)){
        if(u+b.width>w){u=0;v+=row+gap;row=0}
        ensure(b.width<=w&&v+b.height<=h,'Shelf layout does not fit. Reduce gap or enlarge the texture')
        b.dest=[u,v]
        u+=b.width+gap
        row=Math.max(row,b.height)
      }
      if(t){
        const out=t.ctx.createImageData(w,h)
        for(const b of boxes)for(const [x,y,width,height] of strips(b))for(let j=0;j<height;j++){
          const offset=((y+j)*w+x)*4
          out.data.set(t.pixels.data.subarray(offset,offset+width*4),((b.dest[1]+y-b.v+j)*w+b.dest[0]+x-b.u)*4)
        }
        t.ctx.putImageData(out,0,0)
        t.tex.updateChangesAfterEdit()
      }
      for(const b of boxes)byId(Cube.all,b.id).uv_offset.splice(0,2,...b.dest)
    }
    return {tab:Project.uuid,total:boxes.length,count,overlaps,outside}
  }
  function edit(a){
    checkEdit(a)
    ensure(Array.isArray(a.operations)&&a.operations.length&&a.operations.length<=100,'Expected 1 to 100 operations')
    const ops=a.operations
    const aspects=()=>({
      elements:Project.elements.slice(),groups:Group.all.slice(),outliner:true,
      ...(ops.some(o=>o.type==='keyframe')?{animations:Project.animations.slice()}:{}),
      ...(ops.some(o=>['pixels','recolor','pack_uv'].includes(o.type))?{textures:Project.textures.slice(),bitmap:true}:{})
    })
    const undo=Project.undo,ids=new Map()
    const ref=id=>ids.get(id)||id
    undo.initEdit(aspects())
    try{
      // Native rollback needs a fresh list containing newly created objects.
      for(const op of ops){
        if(op.type==='cube'||op.type==='bone'){
          const bone=op.type==='bone'
          const C=bone?Group:Cube
          const parent=op.parent===undefined||op.parent==='root'?'root':byId(Group.all,ref(op.parent))
          const props={}
          if(op.name!==undefined){
            ensure(typeof op.name==='string'&&/^[A-Za-z0-9_.-]{1,80}$/.test(op.name),'Invalid node name')
            props.name=op.name
          }
          if(bone&&props.name)ensure(!Group.all.some(g=>g.name===props.name&&g.uuid!==ref(op.id)),'Duplicate bone name')
          for(const k of ['origin','rotation'])if(op[k]!==undefined)props[k]=vec(op[k])
          if(!bone){
            for(const k of ['from','to'])if(op[k]!==undefined)props[k]=vec(op[k])
            if(op.uv!==undefined)props.uv_offset=vec(op.uv,2)
          }
          let node
          if(op.id){
            node=byId(C.all,ref(op.id))
            for(let p=parent;p&&p!=='root';p=p.parent)ensure(p!==node,'Cyclic parent')
            node.extend(props)
            if(op.parent!==undefined)node.addTo(parent)
          }else{
            ensure(props.name&&(bone||(props.from&&props.to)),'Creation requires name and cube bounds')
            node=new C(props).addTo(parent).init()
            if(!bone&&Project.textures.length)for(const face of Object.values(node.faces))face.texture=Project.textures[0].uuid
            if(op.as){
              ensure(typeof op.as==='string'&&!ids.has(op.as),'Duplicate alias')
              ids.set(op.as,node.uuid)
            }
          }
          if(op.move){
            const d=vec(op.move)
            for(const key of bone?['origin']:['origin','from','to'])for(let i=0;i<3;i++)node[key][i]+=d[i]
          }
          if(!bone)ensure(node.to.every((n,i)=>n>=node.from[i]),'Reversed cube bounds')
        }else if(op.type==='delete_cube'){
          byId(Cube.all,ref(op.id)).remove(false)
        }else if(op.type==='pixels'||op.type==='recolor'){
          paint(op)
        }else if(op.type==='pack_uv'){
          boxLayout(true,op.gap)
        }else if(op.type==='keyframe'){
          ensure(typeof op.animation==='string'&&/^[a-zA-Z0-9_.-]{1,100}$/.test(op.animation),'Invalid animation name')
          ensure(['rotation','position','scale'].includes(op.channel)&&Number.isFinite(op.time)&&op.time>=0&&op.time<=3600,'Invalid keyframe')
          const bone=byId(Group.all,ref(op.bone))
          const value=op.remove?null:vec(op.value)
          let anim=Project.animations.find(x=>x.name===op.animation)
          if(!anim){
            ensure(!op.remove,'Missing animation')
            anim=new BBAnimation({name:op.animation,length:Math.max(op.time,1),loop:op.loop?'loop':'once'}).add(false)
          }
          const animator=anim.getBoneAnimator(bone)
          const prev=animator[op.channel].find(k=>Math.abs(k.time-op.time)<0.00001)
          if(op.remove)ensure(prev,'Missing keyframe')
          if(prev)prev.remove()
          if(!op.remove){
            const [x,y,z]=value
            animator.addKeyframe({channel:op.channel,time:op.time,interpolation:'linear',data_points:[{x,y,z}]})
            anim.length=Math.max(anim.length,op.time)
          }
          anim.saved=false
        }else throw Error('Unknown operation')
      }
      Canvas.updateAll()
      undo.finishEdit('MCP batch ('+ops.length+')',aspects())
      mcpEdits.add(undo.history[undo.index-1])
    }catch(e){
      if(undo.current_save){
        undo.current_save.aspects=aspects()
        undo.cancelEdit(true)
      }
      throw e
    }
    return {...sceneState(),created:Object.fromEntries(ids)}
  }
  function bedrockExport(){
    ensure(Project&&Format.id==='bedrock','Expected a Bedrock model')
    ensure(Project.textures.every(t=>!t.error),'Fix missing textures before exporting')
    const geometry=Codecs.bedrock.compile({raw:true})
    const animations=Object.create(null)
    for(const anim of Project.animations){
      ensure(!Object.hasOwn(animations,anim.name),'Duplicate animation name')
      animations[anim.name]=typeof AnimationCodec!=='undefined'?AnimationCodec.codecs.bedrock.compileAnimation(anim):anim.compileBedrockAnimation()
    }
    return {tab:Project.uuid,geometry,animation:{format_version:'1.8.0',animations},
      textures:Project.textures.map(t=>t.getDataURL())}
  }
  async function compareImages({images}) {
    const [a,b]=await Promise.all(images.map(async src=>{
      const img=new Image()
      img.src=src
      await img.decode()
      return img
    }))
    const w=a.width,h=a.height
    ensure(w===b.width&&h===b.height&&w*h<=1048576,'Use two equal-size PNG views up to one megapixel')
    const temp=surface(w,h),ctx=temp.getContext('2d')
    function pixels(img){
      ctx.clearRect(0,0,w,h)
      ctx.drawImage(img,0,0)
      return ctx.getImageData(0,0,w,h)
    }
    const l=pixels(a),r=pixels(b),diff=ctx.createImageData(w,h)
    let changed=0
    for(let i=0;i<l.data.length;i+=4){
      if(rgba(l.data,i)===rgba(r.data,i))continue
      changed++
      diff.data.set(!r.data[i+3]?[255,88,105,255]:!l.data[i+3]?[85,229,177,255]:[255,192,79,255],i)
    }
    ctx.putImageData(diff,0,0)
    const out=surface(w*3,h+36),c=out.getContext('2d')
    c.fillStyle='#202731';c.fillRect(0,0,out.width,out.height)
    c.textAlign='center';c.fillStyle='#e3eaf1';c.font='bold 14px sans-serif'
    ;[a,b,temp].forEach((img,i)=>{
      c.drawImage(img,i*w,0)
      c.fillText(['BEFORE','AFTER','CHANGED PIXELS'][i],(i+0.5)*w,h+20,w-4)
    })
    return {data:out.toDataURL(),changed,total:w*h}
  }
  function attachPreview(a){
    ensure(Project&&Format.id==='bedrock','Open a Bedrock model')
    const scene=new THREE.Scene(),held=new THREE.Group()
    const grip=vec(a.grip||[0,0,0]),offset=vec(a.offset||[0,0,0])
    const rotation=vec(a.rotation||[0,0,0])
    const scale=a.scale??1
    ensure(Number.isFinite(scale)&&scale>0&&scale<=8,'Scale must be positive and at most 8')
    const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
    const out=surface(1024,554),ctx=out.getContext('2d')
    const owned=[]
    function part(x,y,z,w,h,d,color){
      const g=new THREE.BoxGeometry(w,h,d),m=new THREE.MeshLambertMaterial({color})
      owned.push(g,m)
      const mesh=new THREE.Mesh(g,m)
      mesh.position.set(x,y,z)
      scene.add(mesh)
      return mesh
    }
    try{
      renderer.setSize(512,512)
      renderer.setClearColor(0x202731)
      scene.add(new THREE.AmbientLight(0xffffff,0.5))
      const key=new THREE.DirectionalLight(0xffffff,0.62)
      key.position.set(8,24,-16)
      scene.add(key)
      for(const c of Project.elements){
        const mesh=c.mesh
        if(!mesh?.geometry||c.visibility===false)continue
        let visible=true
        for(let p=mesh;p;p=p.parent)if(!p.visible)visible=false
        if(!visible)continue
        mesh.updateWorldMatrix(true,false)
        const copy=new THREE.Mesh(mesh.geometry,mesh.material)
        mesh.matrixWorld.decompose(copy.position,copy.quaternion,copy.scale)
        copy.position.sub(new THREE.Vector3(...grip))
        held.add(copy)
      }
      ensure(held.children.length,'No visible geometry')
      held.scale.setScalar(scale)
      held.rotation.set(...rotation.map(n=>n*Math.PI/180))
      scene.add(held)
      const body=[part(0,28,0,8,8,8,0xb3bdc9),part(0,18,0,8,12,4,0x50728e),
        part(-6,18,0,4,12,4,0x7796ab),part(2,6,0,4,12,4,0x46566f),part(-2,6,0,4,12,4,0x46566f)]
      const arm=part(6,21,-5.5,4,4,12,0x7796ab)
      const hand=part(6,21,-11.5,4,4,3,0xb3bdc9)
      function place(x,y,z){
        held.position.set(x+offset[0],y+offset[1],z+offset[2])
      }
      place(6,21,-13)
      const wide=new THREE.OrthographicCamera(-23,23,23,-23,0.1,400)
      wide.position.set(-43,39,-77);wide.lookAt(0,17,-4)
      renderer.render(scene,wide)
      ctx.drawImage(renderer.domElement,0,0)
      body.forEach(p=>p.visible=false)
      arm.rotation.y=0.85;arm.rotation.x=0.35
      arm.position.set(10.5,21.7,-15.3);hand.position.set(6,23,-19)
      place(5,23,-21)
      const pov=new THREE.PerspectiveCamera(70,1,0.1,200)
      pov.position.set(0,28,0);pov.lookAt(0,19,-20)
      renderer.render(scene,pov)
      ctx.drawImage(renderer.domElement,512,0)
      ctx.fillStyle='#17212d';ctx.fillRect(0,512,1024,42)
      ctx.fillStyle='#e4ecff';ctx.textAlign='center';ctx.font='bold 15px sans-serif'
      ctx.fillText('THIRD PERSON  /  SCALE REFERENCE',256,538)
      ctx.fillText('FIRST PERSON  /  APPROXIMATION',768,538)
      return {tab:Project.uuid,data:out.toDataURL()}
    }finally{
      owned.forEach(item=>item.dispose())
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }

  // Reservations are local to this plugin instance. Never return another client's key.
  const leases=new Map()
  function prune(){
    for(const [key,l] of leases){
      if(l.expires<=Date.now()||!ModelProject.all.includes(l.project))leases.delete(key)
    }
  }
  function owner(project){
    return [...leases.values()].find(l=>l.project===project)
  }
  function idle(p){
    return !p||(!p.locked&&!p.EditSession&&!p.undo?.current_save)
  }
  async function route(name,args,deadline){
    prune()
    if(name==='bb_claim'){
      const project=byId(ModelProject.all,args.tab)
      ensure(project.format?.id==='bedrock'&&idle(project),'Expected an idle Bedrock tab')
      const same=p=>p.save_path&&project.save_path&&require('path').relative(p.save_path,project.save_path)===''
      ensure(!owner(project)&&![...leases.values()].some(l=>same(l.project)),'Project already reserved')
      const session=require('crypto').randomBytes(24).toString('hex')
      const minutes=args.minutes??30
      const lease={project,agent:args.agent,duration:minutes*60000,expires:Date.now()+minutes*60000}
      leases.set(session,lease)
      return {session,tab:project.uuid,expires:lease.expires}
    }
    if(name!=='session_request'){
      if(leases.size){
        ensure(!['bb_ui_interact','bb_action'].includes(name),'Global controls paused during reservations')
        ensure(!owner(Project)||['bb_tabs','bb_actions','bb_compare'].includes(name),'Reserved tab requires a session')
        ensure(name!=='replace_saved_project','Tab replacement paused during reservations')
      }
      return dispatch(name,args,deadline)
    }
    const {session,command,params}=args
    const lease=leases.get(session)
    ensure(lease,'Unknown or expired session. Check bb_tabs and claim again')
    const target=lease.project
    if(command==='bb_release'){
      leases.delete(session)
      return {released:true,tab:target.uuid}
    }
    ensure(['bb_scene','bb_edit','bb_history','bb_palette','bb_uv','bb_export_bedrock',
      'bb_export_views','bb_texture_preview','bb_attach_preview','bb_screenshot','bb_export_gif',
      'bb_compare','bb_checkpoint'].includes(command)&&params.target!=='window','Unsupported session operation')
    ensure(!params.tab||params.tab===target.uuid,'Session tab mismatch')
    lease.expires=Date.now()+lease.duration
    if(command==='bb_compare')return compareImages(params)
    const previous=Project
    ensure(idle(previous)&&idle(target)&&!Timeline.playing&&!Screencam.processing_gif&&
      !document.querySelector('#gif_recording_frame')&&!Blockbench.open_dialog,'Editor busy or locked')
    try{
      if(previous!==target){
        target.select()
        await new Promise(resolve=>setTimeout(resolve,32))
      }
      ensure(Project===target&&idle(target)&&!Timeline.playing&&Date.now()<deadline,'Could not activate reserved tab')
      let result
      if(command==='bb_checkpoint'){
        ensure(sceneState().revision===params.revision,'Stale checkpoint. Refresh bb_scene')
        ensure(!target.textures.some(t=>t.error),'Missing texture')
        const model=Codecs.project.compile({raw:true,bitmaps:true,absolute_paths:false})
        for(const t of model.textures){
          ensure(t.source?.startsWith('data:image/'),'Could not embed texture')
          delete t.path
          delete t.relative_path
        }
        result={model,tab:target.uuid}
      }else result=await dispatch(command,params,deadline)
      ensure(Project===target&&ModelProject.all.includes(target),'Tab changed during request. Inspect before retrying')
      return result
    }finally{
      // Leave a user's manual switch alone.
      if(previous&&previous!==target&&Project===target&&ModelProject.all.includes(previous)&&idle(previous)&&idle(target))
        previous.select()
    }
  }

  async function dispatch(name,a,deadline) {
    if(name==='bb_scene')return sceneState()
    if(name==='bb_edit')return edit(a)
    if(name==='bb_history')return history(a)
    if(name==='bb_palette')return palette(a)
    if(name==='bb_uv')return boxLayout()
    if(name==='bb_export_bedrock')return bedrockExport()
    if(name==='bb_compare')return compareImages(a)
    if(name==='bb_attach_preview')return attachPreview(a)
    if(name==='bb_export_views')return exportViews(a)
    if(name==='bb_texture_preview')return texturePreview(a)
    if(name==='bb_tabs') return tabs()
    if(name==='replace_saved_project') return replaceTab(a,deadline)
    if(name==='bb_ui_html') return snapshot(a)
    if(name==='bb_ui_interact') return interact(a)
    if(name==='bb_actions')return {version:Blockbench.version,project:Project?.name,mode:Modes.selected?.id,
      actions:actions.filter(id=>BarItems[id]?.trigger && Condition(BarItems[id].condition))}
    if(name==='bb_action' && actions.includes(a.id) && BarItems[a.id]?.trigger && Condition(BarItems[a.id].condition)) {
      BarItems[a.id].trigger()
      return {triggered:a.id}
    }
    if(name==='bb_screenshot'||name==='bb_export_gif')return capture(name,a)
    throw Error('Action unavailable')
  }
  Plugin.register('modelling_mcp',{
    title:'Modelling MCP', author:'mcbe-dev',version:'1.4.0',variant:'desktop',min_version:'5.2.4',
    description:'Inspect the editor, operate controls and export active previews using a local MCP bridge.',
    onload(){
      const path=require('path')
      const scope=path.join(SystemInfo.appdata_directory,'ModellingBlockbench','live')
      const fs=require('fs',{scope,message:'Exchange local editor requests and capture results with Blockbench MCP.'})
      if(!fs)return
      fs.mkdirSync(scope,{recursive:true})
      const file=name=>path.join(scope,name)
      Blockbench.showQuickMessage('Modelling MCP ready', 1800)
      // Reuse a plugin-created inbox. Some desktop builds only enumerate
      // files created by the plugin in a scoped filesystem.
      const inbox=file('inbox.json')
      if(!fs.existsSync(inbox))fs.writeFileSync(inbox,'')
      let last=''
      timer=setInterval(async()=>{
        if(busy)return
        let req
        try {
          const raw=fs.readFileSync(inbox,'utf8')
          if(!raw||raw===last)return
          req=JSON.parse(raw)
          last=raw
        } catch { return } // The sender may still be writing the envelope.
        const {id,deadline,name,args}=req??{}
        if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||!Number.isFinite(deadline)||Date.now()>deadline)return
        busy=true
        try {
          fs.writeFileSync(inbox,'')
          let reply
          try{reply={result:await route(name,args,deadline)}}catch(e){reply={error:String(e)}}
          if(Date.now()>deadline)return
          fs.writeFileSync(file(id+'.tmp'),JSON.stringify(reply))
          fs.renameSync(file(id+'.tmp'),file(id+'.res'))
        }catch(e){console.warn('Modelling MCP',String(e))}finally{busy=false}
      },160)
    },
    onunload(){clearInterval(timer);refs.clear();leases.clear()}
  })
})()
