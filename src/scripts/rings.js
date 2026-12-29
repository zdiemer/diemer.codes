// inner pages: the two sets of background rings drift apart a little with the mouse and the scroll, and a click sends out a ripple
const el=document.querySelector('.sheet');
if(el&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
  const MOUSE=16,SCROLL=150;   // px at most; together they stay inside the 200px the rings hang over the window (global.css)
  let tx=0,ty=0,ts=0,x=0,y=0,s=0,raf=0,last=0;
  const draw=()=>{const p=(k,v)=>el.style.setProperty(k,v.toFixed(2)+'px');p('--ax',-x*MOUSE);p('--ay',-y*MOUSE-s);p('--bx',x*MOUSE*.7);p('--by',y*MOUSE*.7+s*.35)};
  const step=t=>{
    const k=1-Math.exp(-Math.min(t-last,50)/160);last=t;x+=(tx-x)*k;y+=(ty-y)*k;s+=(ts-s)*k;
    const on=Math.abs(tx-x)+Math.abs(ty-y)>.004||Math.abs(ts-s)>.1;if(!on){x=tx;y=ty;s=ts}
    draw();raf=on?requestAnimationFrame(step):0;   // nothing runs once it settles
  };
  const go=()=>{if(!raf){last=performance.now();raf=requestAnimationFrame(step)}};
  const scrolled=()=>{const max=document.documentElement.scrollHeight-innerHeight;ts=Math.max(0,Math.min(1,max>0?scrollY/max:0))*Math.min(SCROLL,max*.12)};
  addEventListener('pointermove',e=>{if(e.pointerType!=='mouse')return;tx=e.clientX/innerWidth*2-1;ty=e.clientY/innerHeight*2-1;go()},{passive:true});
  addEventListener('scroll',()=>{scrolled();go()},{passive:true});
  scrolled();s=ts;draw();
  el.addEventListener('click',e=>{
    if(e.target.closest('a,button')||String(getSelection())||el.querySelectorAll(':scope > .ripple').length>3)return;
    const r=document.createElement('i');r.className='ripple';r.ariaHidden='true';r.style.left=e.clientX+'px';r.style.top=e.clientY+'px';el.append(r);
    r.animate([{transform:'scale(.04)',opacity:1},{transform:'scale(1)',opacity:0}],{duration:1500,easing:'cubic-bezier(.15,.6,.35,1)'}).onfinish=()=>r.remove();
  });
}
