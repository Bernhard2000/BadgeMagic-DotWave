import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Minus, Plus, X, type LucideIcon } from 'lucide-react'
import { saveFile, errorText } from '../core/host'

export type Notify = (message:string, error?:boolean) => void
export function Button({icon: Icon,label,children,className='',...rest}: ButtonHTMLAttributes<HTMLButtonElement> &
  {icon?:LucideIcon, label?:string}) {
  return <button type="button" aria-label={label} title={label} className={'button '+(!children ? 'icon-only ' : '')+className} {...rest}>
    {Icon && <Icon aria-hidden="true" size={18}/>} {children}
  </button>
}
export function Stepper({label,value,min,max,onChange,unit=''}:{label:string,value:number,min:number,max:number,onChange:(n:number)=>void,unit?:string}) {
  return <div className="stepper">
    <Button label={'Decrease '+label} disabled={value<=min} icon={Minus} onClick={()=>onChange(value-1)}/>
    <output aria-label={label}>{value}{unit}</output>
    <Button label={'Increase '+label} disabled={value>=max} icon={Plus} onClick={()=>onChange(value+1)}/>
  </div>
}
export function Select<T extends string | number>({label,value,options,change,disabled=false}:{
  label:string, value:T, options:readonly (readonly [T,string])[], change:(n:T)=>void,disabled?:boolean
}) {
  return <div className="select"><select aria-label={label} value={value} disabled={disabled}
    onChange={event=>change(options.find(x=>String(x[0])===event.currentTarget.value)![0])}>
    {options.map(([id,text])=><option key={id} value={id}>{text}</option>)}
  </select><ChevronDown size={16}/></div>
}

type Option = {text:string,icon:LucideIcon,run:()=>void,disabled?:boolean,danger?:boolean,shortcut?:string}
export function Menu({children, label, options, className='', icon}: {
  children?:ReactNode, label:string, options:(Option|null)[], className?:string,icon?:LucideIcon
}) {
  const [pos,set] = useState<{x:number,y:number}|null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if (!pos) return
    const dismiss = (e:Event) => {if (!ref.current?.contains(e.target as Node)) set(null)}
    const key = (e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();set(null)}}
    const close = ()=>set(null)
    document.addEventListener('pointerdown',dismiss,true)
    document.addEventListener('keydown',key)
    window.addEventListener('resize',close)
    window.addEventListener('scroll',dismiss,true)
    ref.current?.querySelector('button')?.focus({preventScroll:true})
    return ()=>{
      document.removeEventListener('pointerdown',dismiss,true)
      document.removeEventListener('keydown',key)
      window.removeEventListener('resize',close)
      window.removeEventListener('scroll',dismiss,true)
    }
  },[pos])
  return <>
    <Button icon={icon} label={label} className={className} aria-haspopup="true" aria-expanded={!!pos} onClick={e=>{
      const r=e.currentTarget.getBoundingClientRect()
      const h=options.length*43+16
      set(pos?null:{x:Math.max(8,Math.min(innerWidth-248,r.left)),y:Math.max(8,Math.min(innerHeight-h-8,r.bottom+6))})
    }}>{children}</Button>
    {pos && createPortal(<div className="popup" data-popup ref={ref} style={{left:pos.x,top:pos.y}}>
      {options.map((entry,i)=>entry?<Button key={i} className={entry.danger?'danger':''} disabled={entry.disabled}
        icon={entry.icon} onClick={()=>{set(null);entry.run()}}>{entry.text}{entry.shortcut && <kbd>{entry.shortcut}</kbd>}</Button>:<hr key={i}/>)}
    </div>,document.body)}
  </>
}

export function Dialog({title,icon: Icon,children,close,wide=false,locked=false,className=''}:{
  title:string,icon?:LucideIcon,children:ReactNode,close:()=>void,wide?:boolean,locked?:boolean,className?:string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(()=>{
    const d = ref.current!
    d.showModal()
    const previous = window.dotwaveBack
    window.dotwaveBack = () => {d.dispatchEvent(new Event('cancel',{cancelable:true}));return true}
    return () => {d.close();window.dotwaveBack=previous}
  },[])
  return createPortal(<dialog ref={ref} aria-labelledby={id} className={(wide?'wide ':'')+className}
    onCancel={e=>{e.stopPropagation();e.preventDefault();if(!locked)close()}}
    onClick={e=>{if(e.target===ref.current && !locked) close()}}>
    <div className="modal-wrap">
      <header className="dialog-heading"><h2 id={id}>{Icon && <Icon size={21}/>} {title}</h2>
        <Button label="Close" icon={X} disabled={locked} onClick={close}/></header>
      {children}
    </div>
  </dialog>,document.body)
}

export type Ask = {title:string,description?:string,initial?:string,accept:string,danger?:boolean,action:(value:string)=>void}
export function Prompt({ask,close}:{ask:Ask,close:()=>void}) {
  const [value,set] = useState(ask.initial || '')
  const input = useRef<HTMLInputElement>(null)
  useEffect(()=>{input.current?.focus(); input.current?.select()},[])
  return <Dialog title={ask.title} close={close}><form onSubmit={e=>{e.preventDefault();close();ask.action(value.trim())}}>
    <section>{ask.description && <p>{ask.description}</p>}{ask.initial!==undefined &&
      <input ref={input} aria-label="Name" className="field" placeholder="Name" required value={value} onChange={e=>set(e.target.value)} maxLength={80}/>}</section>
    <footer><Button onClick={close}>Cancel</Button>
      <button type="submit" className={'button '+(ask.danger?'destructive':'primary')} disabled={ask.initial!==undefined&&!value.trim()}>{ask.accept}</button></footer>
  </form></Dialog>
}
export function Toggle({label,active,change,icon: Icon}:{label:string,active:boolean,change:()=>void,icon?:LucideIcon}) {
  return <button type="button" role="switch" aria-checked={active} className="toggle" onClick={change}>
    {Icon && <Icon size={16}/>}{label}<span className="switch"><i/></span></button>
}
export async function save(name:string,blob:Blob,notify:Notify) {
  try {if (await saveFile(name,blob)) notify('Saved '+name)}
  catch(e) {notify(errorText(e),true)}
}
export function FileButton({label,accept,open,icon,className='',children}:{
  label:string,accept:string,open:(file:File)=>void,icon?:LucideIcon,className?:string,children?:ReactNode
}) {
  const ref = useRef<HTMLInputElement>(null)
  return <>
    <input type="file" ref={ref} accept={accept} hidden aria-label={label+' file'} onChange={e=>{
      const file = e.target.files?.[0]; e.target.value=''
      if(file)open(file)
    }}/>
    <Button icon={icon} className={className} label={label} onClick={()=>ref.current?.click()}>{children}</Button>
  </>
}

export function Choice({title,description,active,onClick,disabled=false}:{
  title:string,description?:string,active:boolean,onClick:()=>void,disabled?:boolean
}) {
  return <button type="button" className="choice" aria-pressed={active} disabled={disabled} onClick={onClick}>
    <span><b>{title}</b>{description&&<small>{description}</small>}</span>
    <span className="choice-mark">{active&&<Check size={14}/>}</span></button>
}
