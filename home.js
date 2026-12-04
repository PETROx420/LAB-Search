(() => {
  const root = document.querySelector("#product-carousel");
  if (!root) return;
  const slides = [
    {key:"ryber",name:"РЫБЕР",title:"Лови рыбу.<br>Дави лыбу.",lead:"Сценарий на крючок — монтажная последовательность в Premiere.",cta:"ЗАПУСТИТЬ РЫБЕР",href:"ryber/index.html",image:"ryber-poster-alpha.webp",alt:"Рыбак вытягивает из штормовой воды киноплёнку; оранжевый рекламный постер"},
    {key:"absearch",name:"ABSEARCH",title:"АБСЁРЧИМ<br>ГЛУБИНЫ",lead:"Поиск реплик, отбор и сценарий среди густой чащи исходного материала.",cta:"ОТКРЫТЬ ABSEARCH",href:"index.html",image:"absearch-poster.webp",alt:"Плотная тёмная лесная чаща в тумане, без людей и объектов"},
    {key:"gnomik",name:"ГНОМИК",title:"НУЖЕН РОЛИК?<br>ПОМОЖЕТ ГНОМИК",lead:"Милый помощник с расшифровкой и таймлайном поверх плеера.",cta:"ОТКРЫТЬ ГНОМИКА",href:"gnomik.html",image:"gnomik-poster.webp",alt:"Милый светлый маскот в японской рекламной иллюстрации с киноплёнкой и сакурой"},
    {key:"aka",name:"АКА",title:"КАРТРИДЖ ПОКА!<br><em>ВОРД НА-КА!</em>",lead:"Чёрный манекен, жёсткая изолента и порядок в материалах.",cta:"ОТКРЫТЬ АКА",href:"aka.html",image:"aka-poster.webp",alt:"Чёрный краш-тест манекен влетает в стену, обмотанный изолентой"}
  ];
  const image=root.querySelector(".hero-art"), brand=root.querySelector(".hero-brand"), title=root.querySelector(".hero-title"), lead=root.querySelector(".hero-lead"), cta=root.querySelector(".hero-cta"), dots=[...root.querySelectorAll(".carousel-dots button")], pause=root.querySelector(".carousel-pause");
  let current=0, timer=0, paused=false, hovered=false, focused=false, transitionId=0;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  slides.forEach(s=>{const preload=new Image();preload.src=s.image;});
  function render(i){
    current=(i+slides.length)%slides.length;const s=slides[current], token=++transitionId;
    document.body.classList.add("is-transitioning");
    const commit=()=>{
      if(token!==transitionId)return;
      root.classList.remove(...slides.map(x=>"theme-"+x.key));root.classList.add("theme-"+s.key);
      document.body.classList.remove(...slides.map(x=>"campaign-"+x.key));document.body.classList.add("campaign-"+s.key);
      brand.textContent=s.name;title.innerHTML=s.title;lead.textContent=s.lead;cta.href=s.href;cta.querySelector("span").textContent=s.cta;
      image.src=s.image;image.alt=s.alt;
      dots.forEach((b,j)=>b.setAttribute("aria-current",String(j===current)));
      requestAnimationFrame(()=>requestAnimationFrame(()=>document.body.classList.remove("is-transitioning")));
    };
    const next=new Image();let ready=false;
    const onReady=()=>{if(ready)return;ready=true;setTimeout(commit,reduced.matches?0:340);};
    next.onload=onReady;next.onerror=onReady;next.src=s.image;if(next.complete&&next.naturalWidth)onReady();
  }
  function stop(){clearInterval(timer);timer=0;}
  function start(){stop();if(paused||hovered||focused||reduced.matches||document.hidden)return;timer=setInterval(()=>render(current+1),7000);}
  root.querySelector(".carousel-prev").addEventListener("click",()=>{render(current-1);start();});
  root.querySelector(".carousel-next").addEventListener("click",()=>{render(current+1);start();});
  dots.forEach((b,i)=>b.addEventListener("click",()=>{render(i);start();}));
  pause.addEventListener("click",()=>{paused=!paused;pause.setAttribute("aria-pressed",String(paused));pause.setAttribute("aria-label",paused?"Возобновить автолистание":"Приостановить автолистание");pause.textContent=paused?"▶":"Ⅱ";start();});
  root.addEventListener("mouseenter",()=>{hovered=true;stop();});root.addEventListener("mouseleave",()=>{hovered=false;start();});
  root.addEventListener("focusin",()=>{focused=true;stop();});root.addEventListener("focusout",e=>{if(!root.contains(e.relatedTarget)){focused=false;start();}});
  root.addEventListener("keydown",e=>{if(e.key==="ArrowLeft"){render(current-1);start();}if(e.key==="ArrowRight"){render(current+1);start();}});
  document.addEventListener("visibilitychange",start);reduced.addEventListener?.("change",start);
  document.addEventListener("click",e=>{const a=e.target.closest("a[href]");if(!a||e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||a.target||a.hasAttribute("download"))return;const u=new URL(a.href,location.href);if(u.origin!==location.origin||u.hash||u.pathname===location.pathname)return;e.preventDefault();document.body.classList.add("is-transitioning");setTimeout(()=>location.assign(a.href),reduced.matches?0:340);});
  start();
})();