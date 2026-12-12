
  const steps=[...document.querySelectorAll('#steps li')];
  const mark=()=>{const i=steps.findIndex(s=>!s.classList.contains('done')); steps.forEach((s,k)=>s.classList.toggle('now',k===i)); if(steps[i]) steps[i].scrollIntoView({block:'nearest',behavior:'smooth'});};
  steps.forEach(s=>s.addEventListener('click',e=>{ if(e.target.classList.contains('t')) return; s.classList.toggle('done'); mark(); }));
  mark();
  document.querySelectorAll('#ing li').forEach(li=>li.addEventListener('click',()=>li.classList.toggle('got')));
  let end=0, tick=null; const T=document.getElementById('timer'), C=document.getElementById('clock'), L=document.getElementById('tlabel');
  function beep(){ try{ const a=new AudioContext(); [0,.35,.7].forEach(d=>{const o=a.createOscillator(),g=a.createGain();o.frequency.value=880;o.connect(g);g.connect(a.destination);g.gain.setValueAtTime(.25,a.currentTime+d);g.gain.exponentialRampToValueAtTime(.001,a.currentTime+d+.3);o.start(a.currentTime+d);o.stop(a.currentTime+d+.3);}); }catch(e){} }
  function draw(){ const s=Math.max(0,Math.round((end-Date.now())/1000)); C.textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0'); if(s===0){ clearInterval(tick); T.classList.add('ring'); L.textContent=' done!'; beep(); } }
  document.querySelectorAll('.t').forEach(t=>t.addEventListener('click',()=>{ const m=+t.dataset.min; end=Date.now()+m*60000; T.classList.add('on'); T.classList.remove('ring'); L.textContent=' '+t.closest('li').querySelector('b').textContent.replace(/\.$/,''); clearInterval(tick); tick=setInterval(draw,250); draw(); }));
  document.getElementById('tstop').addEventListener('click',()=>{ clearInterval(tick); T.classList.remove('on','ring'); });
