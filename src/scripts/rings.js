// inner pages: two sets of contour rings behind the text drift apart a little with the mouse and the scroll, and a click sends out a ripple.
// The rings sit in a sticky layer, so the compositor keeps them in place while the page scrolls (they used to be position:fixed under a
// clip-path, which iOS WebKit re-syncs on the main thread, so they trailed the finger). The scroll drift is a CSS scroll-driven animation
// where the browser has one (global.css); the mouse drift sets `translate` on the two layers directly, never a variable the whole page inherits.
const el=document.querySelector('.sheet');
if(el){
  const box=document.createElement('div');box.className='rings';box.ariaHidden='true';
  const view=document.createElement('div'),A=document.createElement('i'),B=document.createElement('i');
  view.append(A,B);box.append(view);el.prepend(box);el.classList.add('rung');
  const MOUSE=16,SCROLL=150;   // px at most; together they stay inside the 200px the rings hang over the window (global.css)
  const scrollMax=()=>Math.max(0,document.documentElement.scrollHeight-innerHeight);
  const span=()=>Math.min(SCROLL,scrollMax()*.12);   // how far the scroll moves the rings over the whole page
  const setSpan=()=>box.style.setProperty('--sd',span().toFixed(1)+'px');
  setSpan();addEventListener('resize',setSpan);new ResizeObserver(setSpan).observe(el);
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
    const css=CSS.supports('animation-timeline: scroll()');
    // without scroll timelines the scroll drift is done here, but only with a mouse: on touch it would lag the finger again
    const jsScroll=!css&&matchMedia('(hover: hover) and (pointer: fine)').matches;
    let tx=0,ty=0,ts=0,x=0,y=0,s=0,raf=0,last=0;
    const draw=()=>{const ax=-x*MOUSE,ay=-y*MOUSE-s,bx=x*MOUSE*.7,by=y*MOUSE*.7+s*.35;A.style.translate=`${ax.toFixed(2)}px ${ay.toFixed(2)}px`;B.style.translate=`${bx.toFixed(2)}px ${by.toFixed(2)}px`};
    const step=t=>{
      const k=1-Math.exp(-Math.min(t-last,50)/160);last=t;x+=(tx-x)*k;y+=(ty-y)*k;s+=(ts-s)*k;
      const on=Math.abs(tx-x)+Math.abs(ty-y)>.004||Math.abs(ts-s)>.1;if(!on){x=tx;y=ty;s=ts}
      draw();raf=on?requestAnimationFrame(step):0;   // nothing runs once it settles
    };
    const go=()=>{if(!raf){last=performance.now();raf=requestAnimationFrame(step)}};
    addEventListener('pointermove',e=>{if(e.pointerType!=='mouse')return;tx=e.clientX/innerWidth*2-1;ty=e.clientY/innerHeight*2-1;go()},{passive:true});
    if(jsScroll){
      const scrolled=()=>{const m=scrollMax();ts=Math.max(0,Math.min(1,m>0?scrollY/m:0))*span()};
      addEventListener('scroll',()=>{scrolled();go()},{passive:true});
      scrolled();s=ts;draw();
    }
    el.addEventListener('click',e=>{
      if(e.target.closest('a,button')||String(getSelection())||view.querySelectorAll('.ripple').length>3)return;
      const v=view.getBoundingClientRect(),r=document.createElement('b');r.className='ripple';
      r.style.left=(e.clientX-v.left)+'px';r.style.top=(e.clientY-v.top)+'px';view.append(r);
      r.animate([{transform:'scale(.04)',opacity:1},{transform:'scale(1)',opacity:0}],{duration:1500,easing:'cubic-bezier(.15,.6,.35,1)'}).onfinish=()=>r.remove();
    });
  }
}
