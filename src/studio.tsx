import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Bluetooth, Check, ChevronDown, Download, FilePlus2, FolderOpen, HelpCircle, Images, Layers3, Pencil, PencilLine, Redo2, Send, SlidersHorizontal, Type, Undo2, Unplug, Usb, X } from 'lucide-react'
import { Button, Menu, Prompt, save, type Ask } from './ui/common'
import { readSetting, useEditor, writeSetting } from './ui/useEditor'
import { cleanName, jsonBlob, parseProject, readJson } from './core/files'
import { artMessage, newProject, textMessage } from './core/project'
import { DeviceDialog, useBadges } from './ui/Devices'
import { errorText } from './core/host'
import { Preview, usePlayback, colors, type Hue } from './ui/Matrix'
import { Sidebar } from './ui/Sidebar'
import { Reader } from './ui/Reader'
import { Codes } from './ui/Codes'
import { Library } from './ui/Library'
import { insertStamp, MotionTools, TextTools } from './ui/TextTools'
import { defaultBrush, type Brush, type Pixels } from './core/matrix'
import './studio.css'

const tabs = [
  ['text','Text',Type], ['draw','Draw',Pencil], ['art','Clipart',Images],
  ['frames','Animate',Layers3], ['motion','Motion',SlidersHorizontal]
] as const
type Tab = typeof tabs[number][0]

function Studio() {
  const [toast,setToast] = useState<{message:string,error:boolean}|null>(null)
  const notify=useCallback((message:string,error=false)=>setToast({message,error}),[])
  useEffect(()=>{if(toast){const t=setTimeout(()=>setToast(null),toast.error?6500:3000);return ()=>clearTimeout(t)}},[toast])
  const ed = useEditor(notify)
  const {project,message,compiled,active,frame,patch,edit,select,add,history}=ed
  const [tab,setTab]=useState<Tab>(message.content.kind==='text'?'text':'draw')
  const [ask,setAsk] = useState<Ask|null>(null)
  const [expanded,setExpanded]=useState(false)
  const [hue,setHue]=useState<Hue>(()=>{const h=readSetting('hue','Amber');return Object.hasOwn(colors,h)?h as Hue:'Amber'})
  const [brush,setBrush]=useState<Brush>(defaultBrush)
  const [dialog,setDialog]=useState<'art'|'qr'|'reader'|'send'|'device'|null>(null)
  const close=()=>setDialog(null)
  const color=colors[hue]
  const caret=useRef<{start:number,end:number}|null>(null)
  const projectFile=useRef<HTMLInputElement>(null)
  const player=usePlayback(compiled[active])
  const badges=useBadges()
  const {device}=badges
  useEffect(()=>{caret.current=null;setTab(message.content.kind==='text'?'text':'draw')},[message.id])
  const reset = (demo:boolean) => setAsk({title:demo?'Load the demo?':'Start a new badge?',description:'The current messages will be replaced. Your clipart library stays here. You can undo this change.',accept:demo?'Load demo':'New badge',action:()=>edit({...newProject(demo),library:project.library},'',0,0)})
  const saveProject=()=>save(cleanName(project.name)+'.dotwave.json',jsonBlob(project),notify)
  async function loadProject(file:File) {
    try {const p=parseProject(await readJson(file));edit(p,'',0,0);notify('Opened '+p.name)}
    catch(e){notify(errorText(e),true)}
  }
  function changeFrame(p:Pixels) {
    const frames = message.content.kind==='art'?[...message.content.frames]:[compiled[active].frames[0]]
    frames[frame]=p
    patch({content:{kind:'art',frames}})
  }
  function openTab(t:Tab) {
    if(t==='art'){setDialog('art');return}
    if(t==='text'&&message.content.kind!=='text'){add(textMessage());return}
    setTab(t)
    player.play(false);player.seek(null)
  }
  const shortcuts=(e:KeyboardEvent)=>{
    if(document.querySelector('dialog[open]'))return
    const ctrl=e.ctrlKey||e.metaKey
    if(e.key==='Escape')setExpanded(false)
    if(ctrl&&e.key.toLowerCase()==='s'){e.preventDefault();void saveProject()}
    if(ctrl&&e.key.toLowerCase()==='o'){e.preventDefault();projectFile.current?.click()}
    if((e.target as HTMLElement)?.matches('input,textarea,select'))return
    if(ctrl&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();history(e.shiftKey||e.key.toLowerCase()==='y')}
    if(e.key===' '&&!(e.target as HTMLElement)?.closest('button')){e.preventDefault();player.play(!player.running)}
  }
  useEffect(()=>{window.addEventListener('keydown',shortcuts);return()=>window.removeEventListener('keydown',shortcuts)})
  const next=()=>add(textMessage())
  const [seed,setSeed]=useState<string>()
  const showReader=()=>{setSeed(undefined);setDialog('reader')}
  const connect=()=>setDialog('device')
  return <div className="app-shell">
    <header className="app-header">
      <div className="brand"><img src="./icon.svg" alt=""/><span>Dotwave</span></div>
      <input type="file" ref={projectFile} hidden accept=".json,application/json" aria-label="Project file" onChange={e=>{
        const file=e.target.files?.[0];e.target.value='';if(file)void loadProject(file)
      }}/>
      <Menu label="Project menu" className="project-title" options={[
        {text:'Rename project',icon:PencilLine,run:()=>setAsk({title:'Rename project',initial:project.name,accept:'Rename',action:name=>edit({...project,name})})},
        {text:'New project',icon:FilePlus2,run:()=>reset(false)},
        {text:'Open project',icon:FolderOpen,run:()=>projectFile.current?.click(),shortcut:'Ctrl O'},
        {text:'Export project',icon:Download,run:saveProject,shortcut:'Ctrl S'},null,
        {text:'Load demo',icon:HelpCircle,run:()=>reset(true)}
      ]}><span>{project.name}</span><ChevronDown size={16}/></Menu>
      <span className="spacer"/>
      {!ed.saved&&<span className="warning">Export to save</span>}
      <div className="history">
        <Button label="Undo" icon={Undo2} disabled={!ed.canUndo} onClick={()=>history()}/>
        <Button label="Redo" icon={Redo2} disabled={!ed.canRedo} onClick={()=>history(true)}/>
      </div>
      <Button className="connection" icon={device?badges.kind==='usb'?Usb:Bluetooth:Unplug} label="Connect badge" onClick={connect}>
        <span>{device?device.name.replace('wch.cn ',''):'Connect'}</span><i className={device?.writable?'ready':device?'locked':''}/><ChevronDown size={15}/></Button>
      <Button className="primary send" icon={Send} onClick={()=>setDialog('send')}><span>Send<span className="desktop"> to badge</span></span></Button>
    </header>
    <div className="workspace">
      <Sidebar ed={ed} select={select} color={color} add={next} showReader={showReader} showQr={()=>setDialog('qr')} ask={setAsk}/>
      <main>
        <Preview ed={ed} hue={hue} setHue={h=>{setHue(h);writeSetting('hue',h)}} player={player}
          brush={tab==='draw'?brush:undefined} onEdit={changeFrame} expanded={expanded} setExpanded={setExpanded}/>
        <div className="desk">
          <div className="editor-body">
            <nav className="tabs" aria-label="Editing tools">
              {tabs.map(([id,text,Icon])=><button type="button" className={'tab tab-'+id}
                key={id} aria-pressed={tab===id} onClick={()=>openTab(id)}><Icon size={17}/>{text}</button>)}
            </nav>
            {tab==='text'&&<TextTools ed={ed} caret={caret} showLibrary={()=>openTab('art')} toReader={()=>{if(message.content.kind==='text'){setSeed(message.content.text);setDialog('reader')}}}/>}
            {tab==='draw'&&<Button icon={Pencil} onClick={()=>add(artMessage())}>New drawing</Button>}
            {tab==='motion'&&<MotionTools ed={ed}/>}
          </div>
          <div className="inspector"><h2><SlidersHorizontal size={17}/>Playback</h2><MotionTools ed={ed}/></div>
        </div>
      </main>
    </div>
    {(dialog==='send'||dialog==='device')&&<DeviceDialog b={badges} ed={ed} send={dialog==='send'} color={color} close={close} notify={notify}/>}
    {dialog==='reader'&&<Reader ed={ed} b={badges} color={color} close={close} seed={seed}/>}
    {dialog==='qr'&&<Codes close={close} color={color} notify={notify} full={project.messages.length===8}
      add={(name,f)=>{if(add(artMessage([f],name)))close()}}/>}
    {dialog==='art'&&<Library ed={ed} color={color} close={close} notify={notify}
      insert={id=>{
        if(message.content.kind!=='text')return
        patch({content:insertStamp(message.content,id,caret)});close();setTab('text')
      }}
      stamp={stamp=>{setBrush({...defaultBrush,tool:'stamp',stamp});openTab('draw');close()}}/>}
    {ask&&<Prompt ask={ask} close={()=>setAsk(null)}/>}
    {toast&&<div className={'toast'+(toast.error?' error':'')} role="status">{toast.error?<X size={18}/>:<Check size={18}/>} {toast.message}</div>}
  </div>
}

createRoot(document.getElementById('root')!).render(<Studio/>)
