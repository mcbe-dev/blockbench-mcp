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
      id:tab.uuid,name:tab.name,path:tab.save_path||null,active:Project===tab,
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
  async function dispatch(name,a,deadline) {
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
    title:'Modelling MCP', author:'mcbe-dev',version:'1.2.0',variant:'desktop',min_version:'5.2.4',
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
          try{reply={result:await dispatch(name,args,deadline)}}catch(e){reply={error:String(e)}}
          if(Date.now()>deadline)return
          fs.writeFileSync(file(id+'.tmp'),JSON.stringify(reply))
          fs.renameSync(file(id+'.tmp'),file(id+'.res'))
        }catch(e){console.warn('Modelling MCP',String(e))}finally{busy=false}
      },160)
    },
    onunload(){clearInterval(timer);refs.clear()}
  })
})()
