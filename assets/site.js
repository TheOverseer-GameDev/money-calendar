(function(){
  "use strict";
  var root=document.documentElement;
  // theme
  var tb=document.getElementById("theme");
  if(tb)tb.addEventListener("click",function(){var n=root.dataset.theme==="light"?"dark":"light";root.dataset.theme=n;try{localStorage.setItem("theme",n)}catch(e){}});
  // today in Eastern time (CRA dates are calendar dates)
  function todayISO(){try{return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Toronto",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())}catch(e){return new Date().toISOString().slice(0,10)}}
  var T=todayISO();
  function diff(a){return Math.round((Date.parse(a+"T12:00:00Z")-Date.parse(T+"T12:00:00Z"))/864e5)}
  document.querySelectorAll("[data-when]").forEach(function(el){var n=diff(el.dataset.when);
    if(n<0){el.textContent="Paid";el.className="pill later";return}
    el.textContent=n===0?"Today":n===1?"Tomorrow":"in "+n+" days";el.className="pill "+(n===0?"today":n<=7?"soon":"later")});
  document.querySelectorAll(".row[data-date]").forEach(function(el){if(diff(el.dataset.date)<0)el.classList.add("past")});
  document.querySelectorAll("[data-countdown]").forEach(function(el){var n=Math.max(0,diff(el.dataset.countdown));var sm=el.querySelector("small");el.firstChild.nodeValue=String(n);if(sm)sm.textContent=n===1?" day":" days"});
  var td=document.querySelector("[data-today]");
  if(td){try{td.textContent=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Toronto",weekday:"long",month:"long",day:"numeric"}).format(new Date())}catch(e){}}
  // hero recompute (site may be served days after build)
  var evd=document.getElementById("ev-data");
  if(evd){try{var ev=JSON.parse(evd.textContent).filter(function(e){return e.k==="pay"&&diff(e.d)>=0});
    if(ev.length){var d=ev[0].d,same=ev.filter(function(e){return e.d===d}).map(function(e){return e.t});var n=diff(d);
      var hd=document.querySelector("[data-hero-days]"),hu=document.querySelector("[data-hero-unit]"),hs=document.querySelector("[data-hero-sub]");
      var f=new Intl.DateTimeFormat("en-CA",{weekday:"short",month:"short",day:"numeric",timeZone:"UTC"}).format(new Date(d+"T12:00:00Z"));
      if(hd){hd.textContent=n===0?"Today":String(n);hu.textContent=n===0?"":n===1?"day":"days";hs.textContent=same.join(" · ")+" · "+f}}}catch(e){}}
  document.addEventListener("click",function(e){var a=e.target.closest("a[aria-disabled=\"true\"]");if(a)e.preventDefault()});
  // sheets
  document.addEventListener("click",function(e){
    var o=e.target.closest("[data-open]");
    if(o){var d=document.getElementById(o.dataset.open);if(d&&d.showModal){e.preventDefault();d.showModal()}return}
    if(e.target.closest("[data-close]")){var dl=e.target.closest("dialog");if(dl)dl.close();return}
    if(e.target.tagName==="DIALOG"){var r=e.target.getBoundingClientRect();if(e.clientY<r.top||e.clientY>r.bottom||e.clientX<r.left||e.clientX>r.right)e.target.close()}
  });
  // province chips
  var chips=document.querySelectorAll("[data-prov-chip]");
  function setProv(p){chips.forEach(function(c){c.setAttribute("aria-pressed",String(c.dataset.provChip===p))});
    var vis=0;
    document.querySelectorAll("#prog-cards [data-prov]").forEach(function(el){var v=el.dataset.prov;var on=!p||!v||v===p;el.style.display=on?"":"none";if(on)vis++});
    document.querySelectorAll(".row[data-prov]").forEach(function(el){var v=el.dataset.prov;el.style.display=(!p||!v||v===p)?"":"none"});
    var empty=document.getElementById("prov-empty");if(empty)empty.hidden=vis>0;
    try{localStorage.setItem("prov",p)}catch(e){}}
  if(chips.length){chips.forEach(function(c){c.addEventListener("click",function(){setProv(c.dataset.provChip)})});var sp="";try{sp=localStorage.getItem("prov")||""}catch(e){}if(sp&&document.querySelector('[data-prov-chip="'+sp+'"]'))setProv(sp)}
  // tax estimator
  var td2=document.getElementById("tax-data");
  if(td2){var TX=JSON.parse(td2.textContent),inc=document.getElementById("tx-inc"),pv=document.getElementById("tx-prov");
    function calc(b,x){var t=0,m=b[0].rate;for(var i=0;i<b.length;i++){var lo=b[i].from,hi=i+1<b.length?b[i+1].from:Infinity;if(x>lo){t+=(Math.min(x,hi)-lo)*b[i].rate/100;m=b[i].rate}}return{t:t,m:m}}
    function run(){var x=parseFloat(String(inc.value).replace(/[^0-9.]/g,""))||0;var f=calc(TX.federal,x),p=calc(TX.prov[pv.value],x);
      document.getElementById("tx-marg").textContent=(f.m+p.m).toFixed(2).replace(/\.?0+$/,"");
      document.getElementById("tx-sub").textContent="federal "+f.m+"% + provincial "+p.m+"% · about $"+Math.round(f.t+p.t).toLocaleString("en-CA")+" tax before credits";
      try{localStorage.setItem("taxProv",pv.value)}catch(e){}}
    try{var sp2=localStorage.getItem("taxProv");if(sp2&&TX.prov[sp2])pv.value=sp2}catch(e){}
    inc.addEventListener("input",run);pv.addEventListener("change",run);run()}
})();
