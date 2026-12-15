(()=>{
const TEL='+19452872807', TEL_TXT='(945) 287-2807', EMAIL='abovonagency@gmail.com';
const $=id=>document.getElementById(id);
const esc=t=>String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* Mobile menu */
const nav=document.querySelector('nav'),mb=document.querySelector('.menu');
if(nav&&mb)mb.addEventListener('click',()=>{const o=nav.classList.toggle('open');mb.setAttribute('aria-expanded',o);});

/* Shared content */
const gets=[
 ["Your name, clear and big","Visitors know right away they found the right company."],
 ["Reviews up top","Your Google rating where people decide who to call."],
 ["Call button for thumbs","One tap to call from any phone screen."],
 ["A page per service","Plus a page for each city you serve, so you show up in more searches."],
 ["Quote form","New requests go straight to your inbox, with the details you need to quote."],
 ["Fast and secure","Quick to load, with https so browsers never warn people away."]
];
const li=(g,i)=>`<li><b><span class="n">${i+1}</span>${g[0]}</b><span>${g[1]}</span></li>`;
if($('gl'))$('gl').innerHTML=gets.slice(0,3).map((g,i)=>li(g,i)).join('');
if($('gr'))$('gr').innerHTML=gets.slice(3).map((g,i)=>li(g,i+3)).join('');

const steps=[
 ["Day 0","Our email","We point out real problems on your current site and send a demo built for you."],
 ["Day 1 or 2","10-minute call","We go over your services, your cities and what a good lead looks like."],
 ["Within 5 business days","Your preview","The full site on a private link, ready for your changes."],
 ["Launch","Live and tracked","Hosting, your booking form and lead tracking all set up."]
];
if($('steps'))$('steps').innerHTML=steps.map(s=>`<div class="step"><small>${s[0]}</small><h3>${s[1]}</h3><p>${s[2]}</p></div>`).join('');

const plans=[
 ["Basic","$69","Keeps your site running.",["Hosting, security and backups","Software updates","Up to 30 minutes of edits a month"],0],
 ["Growth","$299","Built to bring in more leads.",["Everything in Basic","Google Business Profile management, with weekly posts and photos","Review request link to text customers after each job","A new service or city page every month","Call and form tracking with a monthly lead report"],1],
 ["Beyond","$899","Leads, social media and fresh content.",["Everything in Growth","Social media management on 2 platforms, 8 posts a month","A 1-hour photo and video shoot every 3 months: up to 20 edited photos and 4 short videos","Same-business-day replies"],0]
];
if($('plans'))$('plans').innerHTML=plans.map(p=>`<div class="plan${p[4]?' rec':''}">${p[4]?'<span class="chip">Recommended</span>':''}<h3>${p[0]}</h3><div class="price num"><span class="odo" data-v="${p[1]}">${p[1]}</span><small>/month</small></div><p class="what">${p[2]}</p><ul>${p[3].map(x=>`<li>${x}</li>`).join('')}</ul></div>`).join('');

const promises=[
 ["Preview on time","If your preview isn't ready within 5 business days after our call and we have your details, your first month of Basic is on us."],
 ["Approve before you pay the rest","On Split, the second half isn't due until you've approved the final site."]
];
if($('promises'))$('promises').innerHTML=promises.map(p=>`<div><h3>${p[0]}</h3><p>${p[1]}</p></div>`).join('');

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
