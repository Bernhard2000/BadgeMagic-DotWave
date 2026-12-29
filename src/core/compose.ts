import { blank, clamp, HEIGHT, MASK, shiftY, viewport, WIDTH, type Pixels } from './matrix'

export type LayerMode = 'add' | 'cut' | 'toggle' | 'replace'
export function composite(base:Pixels, source:Pixels, x:number, y:number, mode:LayerMode) {
  return base.map((n,i)=>{
    const col = i-x
    if(col<0||col>=source.length)return n
    const p = shiftY(source[col],y)
    switch(mode){
      case 'add':return n | p
      case 'cut':return n & ~p
      case 'toggle':return n ^ p
      case 'replace':return p
    }
  })
}
export function centerInk(frame:Pixels) {
  let left=WIDTH,right=-1,top=HEIGHT,bottom=-1
  frame.forEach((v,x)=>{
    for(let y=0;y<HEIGHT;y++) if(v&(1<<y)){
      left=Math.min(x,left);right=Math.max(x,right)
      top=Math.min(y,top);bottom=Math.max(y,bottom)
    }
  })
  if(right<left)return blank()
  const dx=Math.floor((WIDTH-1-left-right)/2)
  const dy=Math.floor((HEIGHT-1-top-bottom)/2)
  return viewport(frame,-dx).map(n=>shiftY(n,dy))
}
export function outline(frame:Pixels) {
  return frame.map((v,x)=>((v<<1|v>>1|frame[x-1]|frame[x+1]) & ~v) & MASK)
}
export function switchFrame(frames:Pixels[],index:number,direction:number) {
  const result=[...frames]
  result.splice(clamp(index+direction,0,frames.length-1),0,...result.splice(index,1))
  return result
}
export function pingPong(frames:Pixels[]) {return frames.concat(frames.slice(1,-1).reverse())}
export function scrollFilm(strip:Pixels,limit=122) {
  const count=Math.min(limit,Math.ceil((strip.length+WIDTH)/2)*2)
  return Array.from({length:count},(_,i)=>viewport(strip,Math.round((strip.length+WIDTH)*i/count)-WIDTH))
}
