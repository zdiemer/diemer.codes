// The picture window: hovering a project opens a small framed screenshot that trails the mouse.
// Mouse only. Keyboard focus opens it beside the row; phones never load the pictures here.
export function startPeek(){
  const rows=[...document.querySelectorAll('[data-peek]')];if(!rows.length||!matchMedia('(hover:hover) and (pointer:fine)').matches)return;
  const calm=matchMedia('(prefers-reduced-motion:reduce)');
  const el=document.createElement('div');el.id='peek';el.setAttribute('aria-hidden','true');
  el.innerHTML='<header><i></i><span></span></header><img alt="" width="320" height="240">';document.body.append(el);
  const img=el.querySelector('img'),name=el.querySelector('span');let on=null,mx=0,my=0,x=0,y=0,raf=0,last=0,warm=false;
  const goal=()=>{const w=el.offsetWidth,h=el.offsetHeight;
    return[mx+28+w>innerWidth-12?Math.max(12,mx-28-w):mx+28,Math.min(Math.max(12,my-h*.45),innerHeight-h-12)]};
  const step=t=>{const dt=Math.min(.05,(t-last)/1000);last=t;const[gx,gy]=goal(),k=calm.matches?1:1-Math.exp(-dt*11),vx=(gx-x)*k;x+=vx;y+=(gy-y)*k;
    el.style.transform=`translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${calm.matches?0:Math.max(-5,Math.min(5,vx*.35)).toFixed(2)}deg)`;
    raf=on?requestAnimationFrame(step):0};
  const show=(r,X,Y)=>{mx=X;my=Y;if(on===r)return;const fresh=!on;on=r;name.textContent=r.dataset.name;img.src=r.dataset.peek;
    if(!warm){warm=true;for(const o of rows)new Image().src=o.dataset.peek}   // the rest, so the next row is instant
    if(fresh){[x,y]=goal();last=performance.now()}
    el.classList.add('on');if(!raf)raf=requestAnimationFrame(step)};
  const hide=()=>{on=null;el.classList.remove('on')};
  for(const r of rows){
    r.addEventListener('pointerenter',e=>show(r,e.clientX,e.clientY));r.addEventListener('pointermove',e=>{mx=e.clientX;my=e.clientY});r.addEventListener('pointerleave',hide);
    r.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible')){const b=r.getBoundingClientRect();show(r,b.right,b.top+b.height/2)}});r.addEventListener('focusout',hide)}
  addEventListener('scroll',hide,{passive:true});
}
