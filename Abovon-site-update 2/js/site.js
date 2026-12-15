(()=>{
const TEL='+19452872807', TEL_TXT='(945) 287-2807', EMAIL='abovonagency@gmail.com';
const $=id=>document.getElementById(id);
const esc=t=>String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* Mobile menu */
const nav=document.querySelector('nav'),mb=document.querySelector('.menu');
if(nav&&mb)mb.addEventListener('click',()=>{const o=nav.classList.toggle('open');mb.setAttribute('aria-expanded',o);});

/* Rolling numbers */
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const build=el=>{const v=el.dataset.v;el.setAttribute('aria-label',v);el.innerHTML=[...v].map(ch=>/\d/.test(ch)?`<span aria-hidden="true"><span class="st" data-d="${ch}">${'0123456789'.split('').map(n=>`<i>${n}</i>`).join('')}</span></span>`:`<span aria-hidden="true">${ch}</span>`).join('');el.querySelectorAll('.st').forEach(st=>st.style.transform=`translateY(-${st.dataset.d}em)`);};
const roll=el=>{const sts=[...el.querySelectorAll('.st')];sts.forEach(st=>{st.style.transition='none';st.style.transform='translateY(0)';});void el.offsetWidth;sts.forEach((st,i)=>{st.style.transition=`transform ${1.1+i*.25}s cubic-bezier(.2,.75,.15,1)`;st.style.transform=`translateY(-${st.dataset.d}em)`;});};
const odos=[...document.querySelectorAll('.odo')];
odos.forEach(build);
if(!reduce&&'IntersectionObserver' in window){const io=new IntersectionObserver(es=>{for(const e of es){if(e.isIntersecting){roll(e.target);io.unobserve(e.target);}}},{threshold:.6});odos.forEach(o=>io.observe(o));}

/* Site check */
const sf=$('sf');
if(sf){
const res=$('res'),ue=$('url-e'),sb=$('sbtn');
sf.addEventListener('submit',async e=>{
  e.preventDefault();
  let u=$('url').value.trim();
  if(!u||!/\./.test(u)){ue.style.display='block';$('url').focus();return;}
  ue.style.display='none';
  if(!/^https?:\/\//i.test(u))u='https://'+u;
  sb.disabled=true;
  res.innerHTML='<p class="scanning">Scanning '+esc(u)+'. This takes about 15 seconds…</p>';
  try{
    const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),35000);
    const r=await fetch('/api/scan?url='+encodeURIComponent(u),{signal:ctl.signal});clearTimeout(t);
    const d=await r.json().catch(()=>({}));
    if(!r.ok||!d.checks){const er=new Error('bad');er.msg=d.error;throw er;}
    const sp=d.scanPoints||70,rp=d.reviewPoints||30;
    const bad=d.checks.filter(c=>c.pass===false).length;
    const col=d.score>=sp*.85?'var(--blue)':d.score>=sp*.6?'var(--org2)':'var(--org)';
    const li2=(c,cls,ic)=>`<li class="${cls}"><i aria-hidden="true">${ic}</i><div>${esc(c.label)}<span>${esc(c.detail)}</span></div></li>`;
    const groups=[...new Set(d.checks.map(c=>c.group||'Checks'))];
    const grp=g=>{const cs=d.checks.filter(c=>(c.group||'Checks')===g),ok=cs.filter(c=>c.pass===true).length,kn=cs.filter(c=>c.pass!==null).length;
      const sorted=[...cs.filter(c=>c.pass===false),...cs.filter(c=>c.pass===null),...cs.filter(c=>c.pass===true)];
      return `<div><h4>${esc(g)}<small>${ok} of ${kn} passed</small></h4><ul class="checks">${sorted.map(c=>li2(c,c.pass===true?'ok':c.pass===false?'bad':'q',c.pass===true?'✓':c.pass===false?'!':'?')).join('')}</ul></div>`;};
    const nextUrl='contact.html?grade='+encodeURIComponent(d.url||u)+'&score='+encodeURIComponent(d.score+' of '+sp);
    res.innerHTML=`<div class="rgrid"><div class="score" style="--p:${d.score};--c:${col}" role="img" aria-label="Scored ${d.score} of ${sp} scan points. ${rp} points still need a review."><b>${d.score}<small>of 100<b>+ ? pending</b></small></b></div>
    <p class="rintro">The scan ran ${d.total||d.checks.length} checks and can grade ${sp} of 100 points from your site's code. Your site passed <strong>${d.passed??''} of ${d.total||d.checks.length}</strong> checks and earned <strong>${d.score} of ${sp}</strong> points.${bad?` It found <strong>${bad} problem${bad>1?'s':''}</strong> that can cost you calls.`:''}</p>
    <div class="groups">${groups.map(grp).join('')}</div>
    ${d.summary?`<p class="summary">${esc(d.summary)}</p>`:''}
    <div class="rhead"><h3>Still to grade: ${rp} points</h3><span>A scan can't judge these. A person has to.</span></div>
    <ul class="checks qs">${(d.review||[]).map(c=>li2(c,'q','?')).join('')}</ul>
    <div class="rcta"><p>${bad?`The scan found ${bad} thing${bad>1?'s':''} worth fixing, and ${rp} points are still unknown.`:`Your code basics look good, but ${rp} points are still unknown.`} Design, real phone speed, search ranking and accessibility decide whether visitors call. We'll grade the rest of your site on a 10-minute call and show you what's costing you leads.</p><a class="btn" href="${esc(nextUrl)}">Get my full grade <span class="arr" aria-hidden="true">→</span></a></div></div>`;
  }catch(err){
    res.innerHTML=`<div class="rgrid"><div class="rcta" style="border:0;padding:0"><p>${err.msg?esc(err.msg)+' ':''}The scanner couldn't check that site from here. Text your link to <a class="link" href="sms:${TEL}">${TEL_TXT}</a> and we'll check it by hand.</p><a class="btn" href="contact.html">Send us your link <span class="arr" aria-hidden="true">→</span></a></div></div>`;
  }finally{sb.disabled=false;}
});
}

/* Booking form */
const f=$('f');
if(f){
const out=$('sent');
const q=new URLSearchParams(location.search);
if(q.get('grade')){const w=$('web');if(w&&!w.value)w.value=q.get('grade');const m=$('msg');if(m&&!m.value)m.value=`Please grade my full site (scan score ${q.get('score')||''}).`;}
f.addEventListener('submit',e=>{
  e.preventDefault();
  const v=id=>($(id)?$(id).value.trim():'');
  let first=null;
  for(const id of ['nm','biz','ph']){const bad=!v(id);$(id+'-e').style.display=bad?'block':'none';$(id).setAttribute('aria-invalid',bad);if(bad&&!first)first=id;}
  if(first){$(first).focus();return;}
  const want=[...f.querySelectorAll('input[name="want"]:checked')].map(x=>x.value).join(', ');
  const body=[
    `Name: ${v('nm')}`,`Business: ${v('biz')}`,`Phone: ${v('ph')}`,`Email: ${v('em')}`,
    `Current website: ${v('web')||'None'}`,`Trade: ${v('trade')}`,`Cities served: ${v('city')}`,
    `Looking for: ${want||'Not sure yet'}`,`Best time for the 10-minute call: ${v('time')}`,`Heard about Abovon from: ${v('src')}`,
    '',v('msg')
  ].join('\n');
  const sms='sms:'+TEL+'?&body='+encodeURIComponent(body);
  out.innerHTML='Opening your email app… If nothing opens, <a class="link" href="'+sms+'">send it as a text instead</a>.';
  location.href='mailto:'+EMAIL+'?subject='+encodeURIComponent('10-minute call request: '+v('biz'))+'&body='+encodeURIComponent(body);
});
}
})();

/* Gentle scroll reveal, added after content renders */
(()=>{
if(matchMedia('(prefers-reduced-motion: reduce)').matches||!('IntersectionObserver' in window))return;
const sel='.head,.case,.shot,.facts li,.grid2>div,.list>div,.cards>.card,.plan,.opts>div,.step,.tl>li,.creds li,.portrait,.anat,.callout,.founding,.scanbox,.chips,.brand h2,.brand p,.fit,form.bform';
const els=[...document.querySelectorAll(sel)].filter(el=>el.getBoundingClientRect().top>innerHeight*.92);
const io=new IntersectionObserver(es=>{for(const e of es){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target);}}},{rootMargin:'0px 0px -8% 0px',threshold:.12});
els.forEach(el=>{
  const sib=[...el.parentElement.children].filter(c=>c.matches(sel));
  const i=Math.max(0,sib.indexOf(el));
  el.style.transitionDelay=Math.min(i,5)*70+'ms';
  el.classList.add('reveal');io.observe(el);
});
const tl=document.querySelector('.tl');
if(tl&&tl.getBoundingClientRect().top>innerHeight*.5){tl.classList.add('rvl');io.observe(tl);}
})();
