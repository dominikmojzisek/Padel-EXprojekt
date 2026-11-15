'use strict';
/* =====================================================================
   app.js – obrazovky a ovládání. Výpočty jsou v core.js, Dropbox v dropbox.js.
   ===================================================================== */

/* =====================  ULOŽENÍ V TELEFONU  ===================== */
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY='padel_v1';
try{localStorage.removeItem('padel_nc')}catch(e){}   /* smaže případně uložené přihlašovací údaje z dřívější verze */
function load(){
  try{const j=JSON.parse(localStorage.getItem(KEY));if(j&&Array.isArray(j.players))return sanitize(j)}catch(e){}
  return defaults();
}
S=load();
ensureSession();
const UI={tab:'round',scope:'ses',lsub:'ladder',sort:'pts',mx:'opp',psort:'name',sel:null,open:{},pend:false,imp:null};
function save(keepMod){if(!keepMod)S.mod=Date.now();try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){toast('Nelze uložit data do prohlížeče!')}}
const kill=id=>{S.del[id]=Date.now()};   /* zapamatuje smazání, aby se záznam po synchronizaci nevrátil */

/* =====================  POMOCNÉ UI  ===================== */
const ACT={},CH={};
let toastT;
/* act = {label, fn} přidá do oznámení tlačítko (např. „Zpět“) */
function toast(m,act){
  const t=$('#toast');t.textContent=m;t.classList.toggle('act',!!act);
  if(act){
    const b=document.createElement('button');b.type='button';b.textContent=act.label;
    b.onclick=()=>{clearTimeout(toastT);t.classList.remove('show','act');act.fn()};
    t.appendChild(b);
  }
  t.classList.add('show');clearTimeout(toastT);
  toastT=setTimeout(()=>t.classList.remove('show','act'),act?7000:2400);
}
/* Provede mazací akci a nabídne její vrácení. */
function withUndo(msg,fn){
  const snap=JSON.stringify(S);
  fn();save();render();
  toast(msg,{label:'Zpět',fn:()=>{
    const gone=S.del;
    S=sanitize(JSON.parse(snap));
    /* obnovené záznamy dostanou nový čas změny, aby je případná synchronizace znovu nesmazala */
    [S.players,S.sessions,S.rounds,S.rules].forEach(l=>l.forEach(e=>{if(gone[e.id]&&!S.del[e.id])touch(e)}));
    ensureSession();save();render();toast('Vráceno zpět');
  }});
}
function modal(h){const m=$('#modal');m.innerHTML='<div class="sheet" role="dialog" aria-modal="true">'+h+'</div>';m.classList.remove('hidden')}
function closeModal(){const m=$('#modal');m.classList.add('hidden');m.innerHTML=''}
function download(name,text,type){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([text],{type:type||'text/plain'}));
  a.download=name;document.body.appendChild(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500);
}
const sign=n=>(n>=0?'+':'')+Math.round(n);
const r1=n=>Math.round(n*10)/10;
function seg(items,cur,act){
  return'<div class="seg">'+items.map(i=>`<button class="${i[0]===cur?'on':''}" aria-pressed="${i[0]===cur}" data-act="${act}" data-v="${i[0]}">${i[1]}</button>`).join('')+'</div>';
}
function spark(h){
  if(h.length<2)return'<p class="mut"><small>Graf vývoje ratingu se zobrazí po prvním odehraném zápase.</small></p>';
  const mn=Math.min.apply(null,h),mx=Math.max.apply(null,h),W=300,Hh=70;
  const pts=h.map((v,i)=>((i/(h.length-1))*W).toFixed(1)+','+(Hh-6-(mx===mn?.5:(v-mn)/(mx-mn))*(Hh-12)).toFixed(1)).join(' ');
  return`<svg class="spark" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Graf vývoje ratingu"><polyline points="${pts}" fill="none" stroke="var(--pri)" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
}

/* =====================  OBRAZOVKY  ===================== */
const VIEW={};
const pl=n=>n===1?'kurt':n>=2&&n<=4?'kurty':'kurtů';
const emptyBox=(ico,txt,btn)=>`<div class="empty"><div class="big">${ico}</div><p>${txt}</p>${btn||''}</div>`;
const MODE_HINT={
  bal:'Nejsilnější hráč jde s nejslabším, dva průměrní spolu – týmy jsou vyrovnané a zároveň se střídají spoluhráči i soupeři.',
  str:'Důraz na co nejvyrovnanější zápasy podle ratingu.',
  rot:'Důraz na to, aby každý hrál proti každému a se všemi; síla je až na druhém místě.',
  mex:'Losuje se podle dnešního pořadí: na kurtu 1 hrají čtyři nejlepší, 1. + 3. proti 2. + 4. První kolo se řídí ratingem. Pravidla dvojic se tu nepoužijí.'};
const MODE_HINT_SQ={
  bal:'Soupeři mají podobnou úroveň a zároveň se střídají, aby postupně hrál každý s každým.',
  str:'Důraz na co nejvyrovnanější zápasy – hráči podobné síly proti sobě.',
  rot:'Důraz na to, aby každý hrál proti každému; síla je až na druhém místě.',
  mex:'Losuje se podle dnešního pořadí: 1. proti 2., 3. proti 4. a tak dál. První kolo se řídí ratingem.'};
const modeHint=()=>(S.sport==='squash'?MODE_HINT_SQ:MODE_HINT)[ST().mode];
const minGames=()=>UI.scope==='ses'?2:5;   /* od kolika zápasů se hráč počítá do pořadí podle úspěšnosti a průměru */

function slot(rd,pos,val){
  const p=pos.split('.'),isM=p[0]==='m';
  const arr=isM?rd.matches[+p[1]][p[2]]:rd.rest,i=isM?+p[3]:+p[1];
  if(val===undefined)return arr[i];
  arr[i]=val;
}
const matchOfPos=(rd,pos)=>{const p=pos.split('.');return p[0]==='m'?rd.matches[+p[1]]:null};

function chip(id,rid,pos,D,delta){
  const r=Math.round(D.R[id].rating);
  const sel=UI.sel&&UI.sel.r===rid&&UI.sel.pos===pos;
  const dl=delta!=null?` <span class="${delta>=0?'up':'down'}">${sign(delta)}</span>`:'';
  return`<button class="chip ${sel?'sel':''}" aria-pressed="${!!sel}" data-act="pick" data-r="${rid}" data-pos="${pos}"><span class="n">${esc(nm(id))}</span><small>${r}${dl}</small></button>`;
}
function matchHTML(rd,m,mi,D){
  const sc=isScored(m),win=sc&&m.sa>m.sb?'a':sc&&m.sb>m.sa?'b':'';
  const ra=avgR(m.a,D.R),rb=avgR(m.b,D.R);
  const pa=Math.round(100/(1+Math.pow(10,(rb-ra)/400)));
  const team=(side)=>`<div class="team ${win===side?'win':''}">`+m[side].map((id,i)=>chip(id,rd.id,`m.${mi}.${side}.${i}`,D,sc&&D.DM[m.id]?D.DM[m.id][id]:null)).join('')+'</div>';
  const inp=(s)=>`<input type="number" inputmode="numeric" enterkeyhint="done" min="0" max="99" data-ch="score" data-r="${rd.id}" data-m="${m.id}" data-s="${s}" value="${m['s'+s]==null?'':m['s'+s]}" aria-label="Skóre – ${esc(tName(m[s]))}">`;
  return`<div class="card match" id="mt-${m.id}"><div class="mh"><b>Kurt ${mi+1}</b><small class="mut">šance na výhru ${pa} : ${100-pa} %</small></div>
  <div class="teams">${team('a')}<span class="mut">vs</span>${team('b')}</div>
  <div class="score" style="justify-content:center;margin-top:10px">${inp('a')}<b>:</b>${inp('b')}</div></div>`;
}
function roundHTML(rd,idx,D,latest){
  const open=UI.open[rd.id]!==undefined?UI.open[rd.id]:latest;
  const done=rd.matches.filter(isScored).length;
  let h=`<details class="rd" data-rid="${rd.id}" ${open?'open':''}><summary>Kolo ${idx+1} <small class="mut">· výsledky ${done}/${rd.matches.length}</small></summary>`;
  h+=rd.matches.map((m,i)=>matchHTML(rd,m,i,D)).join('');
  if(rd.rest.length)h+=`<div class="card rest"><small class="mut">😴 Odpočívají</small><div>${rd.rest.map((id,i)=>chip(id,rd.id,'r.'+i,D,null)).join('')}</div></div>`;
  if(latest&&!rd.matches.some(isScored))h+='<p class="mut"><small>Hráče můžeš prohodit: klepni na jednoho a potom na druhého.</small></p>';
  h+=`<div class="row gap"><button class="btn ghost sm" data-act="copyRound" data-r="${rd.id}">📋 Zkopírovat</button><button class="btn ghost sm" data-act="delRound" data-r="${rd.id}">🗑 Smazat kolo</button></div></details>`;
  return h;
}
VIEW.round=()=>{
  const D=derive(),all=livePl(),on=ON(),n=all.filter(p=>p[on]).length,need=2*TS();
  if(!all.length)return emptyBox('👥','Zatím tu nejsou žádní hráči. Nejdřív je přidej.',
    '<button class="btn" data-act="addP">+ Přidat hráče</button><button class="btn ghost" data-act="demo">Vyzkoušet na ukázkových hráčích</button>');
  const courts=courtsFor(n),rs=sesRounds(),last=rs[rs.length-1];
  const replace=last&&!last.matches.some(isScored);
  const label=!last?'🎲 Losovat první kolo':replace?'🔀 Přelosovat kolo':'🎲 Losovat další kolo';
  let h=`<div class="card"><div class="row between"><div><b>${n}</b> z ${all.length} hráčů je dostupných<br><small class="mut">${n<need?'Potřeba aspoň '+need+' hráči':courts+' '+pl(courts)+', '+(n-courts*need>0?(n-courts*need)+' odpočívá':'nikdo neodpočívá')}</small></div>
  <button class="btn ghost sm" data-act="tab" data-v="players">Vybrat</button></div>
  <div class="tb"></div>${seg(MODES,ST().mode,'mode')}<small class="mut">${modeHint()}</small>
  <button class="btn big" data-act="draw" ${n<need?'disabled':''}>${label}</button></div>`;
  if(!rs.length)return h+emptyBox(SPd().ico,'Zatím žádné kolo. Klepni na „Losovat“.');
  for(let i=rs.length-1;i>=0;i--)h+=roundHTML(rs[i],i,D,i===rs.length-1);
  return h;
};

VIEW.players=()=>{
  const D=derive(),live=livePl(),arch=S.players.filter(p=>p.arch).sort(byName);
  const list=live.slice().sort((a,b)=>UI.psort==='name'?byName(a,b):D.R[b.id].rating-D.R[a.id].rating);
  const n=live.filter(p=>p[ON()]).length;
  let h=`<div class="card"><div class="row between"><div><b>${n}</b> z ${live.length} dostupných<br><small class="mut">pro ${SPd().name.toLowerCase()}</small></div><div class="row gap"><button class="btn ghost sm" data-act="allOn">Všichni</button><button class="btn ghost sm" data-act="allOff">Nikdo</button></div></div>
  <div class="tb"></div>${seg([['name','Podle jména'],['rating','Podle ratingu']],UI.psort,'psort')}
  <button class="btn" data-act="addP" style="margin-top:0">+ Přidat hráče</button></div>`;
  if(!live.length)h+=emptyBox('👥','Žádní hráči.');
  else h+='<div class="card">'+list.map(p=>{
    const a=D.R[p.id];
    return`<div class="prow"><button class="pn" data-act="editP" data-id="${p.id}">${esc(p.name)}<small>${a.g} zápasů · ${a.w}V ${a.l}P</small></button><span class="rt">${Math.round(a.rating)}</span>
    <label class="sw"><input type="checkbox" data-ch="on" data-id="${p.id}" ${p[ON()]?'checked':''} aria-label="${esc(p.name)} – dostupný"><i></i></label></div>`}).join('')+'</div>';
  if(arch.length)h+=`<div class="card"><h3>Skrytí hráči</h3>`+arch.map(p=>`<div class="prow"><button class="pn" data-act="editP" data-id="${p.id}">${esc(p.name)}<small>klepni pro obnovení</small></button></div>`).join('')+'</div>';
  return h;
};

function ladderTable(D){
  const src=UI.scope==='ses'?D.SS:D.R,played=livePl().map(p=>src[p.id]).filter(x=>x.g>0);
  const mg=played.some(x=>x.g>=minGames())?minGames():0;   /* dokud minimum nesplní nikdo, neuplatňuje se */
  const rows=rankRows(played,UI.sort,mg);
  const lim=UI.sort==='wr'||UI.sort==='avg';
  let h=seg([['pts','Body'],['avg','Ø na zápas'],['rt','Rating'],['wr','Úspěšnost']],UI.sort,'lsort');
  if(!rows.length)return h+emptyBox('🏆',UI.scope==='ses'?'V tomto dni zatím není žádný výsledek.':'Zatím žádné odehrané zápasy.');
  h+='<div class="card scroll"><table class="lad"><tr><th>#</th><th style="text-align:left">Hráč</th><th>Záp</th><th>V-R-P</th><th>Body</th><th>Ø</th><th>Rating</th></tr>';
  let pos=0,any=false;
  rows.forEach(x=>{
    const ch=UI.scope==='ses'&&x.rstart!=null?x.rating-x.rstart:null;
    const nq=lim&&x.g<mg;if(nq)any=true;else pos++;
    h+=`<tr class="${nq?'nq':''}" data-act="detail" data-id="${x.id}"><td>${nq?'–':(['🥇','🥈','🥉'][pos-1]||pos)}</td><td class="l"><button class="lnk" data-act="detail" data-id="${x.id}">${esc(nm(x.id))}</button></td><td>${x.g}</td><td>${x.w}-${x.d}-${x.l}</td><td><b>${r1(x.pts)}</b></td><td>${(Math.round(avgPts(x)*100)/100).toFixed(2)}</td>
    <td>${Math.round(x.rating)}${ch!=null?` <small class="${ch>=0?'up':'down'}">${sign(ch)}</small>`:''}</td></tr>`;
  });
  return h+'</table></div><p class="mut"><small>Body: '+ST().win+' za výhru, '+ST().draw+' za remízu, '+ST().loss+' za prohru'+(ST().perPt?', +'+ST().perPt+' za '+SPd().unit:'')+'. Ø = průměr bodů na zápas.'
    +(any?' Hráči s méně než '+mg+' zápasy jsou v tomto řazení mimo pořadí.':'')+' Klepnutím na hráče uvidíš detail.</small></p>';
}
function matrix(kind){
  const H=pairHist(null,UI.scope==='ses'?'ses':'all'),M=kind==='opp'?H.O:H.P,R=derive().R;
  const L=livePl().sort((a,b)=>R[b.id].rating-R[a.id].rating);
  if(L.length<2)return emptyBox('👥','Potřeba aspoň dva hráči.');
  let cov=0,tot=0;
  for(let i=0;i<L.length;i++)for(let j=i+1;j<L.length;j++){tot++;if(M[H.k(L[i].id,L[j].id)])cov++}
  const cls=v=>v===0?'h0':v===1?'h1':'h2',sh=s=>s.length>9?s.slice(0,8)+'…':s;
  let h=`<div class="card"><b>${kind==='opp'?'Proti sobě':'Spolu v týmu'}:</b> ${cov} z ${tot} dvojic (${tot?Math.round(cov/tot*100):0} %)
  <div class="legend mt"><span class="h0">ještě ne</span><span class="h1">1×</span><span class="h2">2× a víc</span></div></div>
  <div class="card scroll"><table class="hm"><tr><th></th>${L.map(p=>`<th class="v" scope="col">${esc(sh(p.name))}</th>`).join('')}</tr>`;
  L.forEach(a=>{
    h+=`<tr><th class="r" scope="row">${esc(sh(a.name))}</th>`+L.map(b=>{
      if(a.id===b.id)return'<td class="hx">·</td>';
      const v=M[H.k(a.id,b.id)]||0;return`<td class="${cls(v)}">${v}</td>`}).join('')+'</tr>';
  });
  return h+'</table></div>';
}
VIEW.ladder=()=>{
  const D=derive(),sub=TS()>1?UI.lsub:(UI.lsub==='par'?'ladder':UI.lsub);
  const tabs=[['ladder','🏆 Žebříček'],['opp','⚔️ Soupeři']];if(TS()>1)tabs.push(['par','🤝 Spoluhráči']);
  return seg([['ses','Tento den'],['all','Celkově']],UI.scope,'scope')
   +seg(tabs,sub,'lsub')
   +(sub==='ladder'?ladderTable(D):matrix(sub));
};

const RULE_T={with:'vždy spolu',not:'nikdy spolu v týmu'};
function rulesCard(){
  if(TS()<2)return'';
  let h=`<div class="card"><h3>🤝 Pravidla dvojic</h3><p class="mut"><small>Kdo má hrát vždy spolu v týmu a kdo naopak nikdy. Platí pro losování padelu (kromě režimu Mexicano).</small></p>`;
  h+=S.rules.map(x=>`<div class="prow"><div class="pn">${esc(nm(x.a))} + ${esc(nm(x.b))}<small>${RULE_T[x.t]}</small></div><button class="btn ghost sm" data-act="delRule" data-id="${x.id}" aria-label="Smazat pravidlo">🗑</button></div>`).join('');
  return h+`<button class="btn ghost" data-act="addRule">+ Přidat pravidlo</button></div>`;
}
VIEW.more=()=>{
  const st=ST(),cs=curSes(),others=S.sessions.filter(s=>s.id!==S.cur&&s.sport===S.sport).slice().reverse();
  const fld=(k,lab,extra)=>`<label class="fld"><span>${lab}${extra?`<br><small class="mut">${extra}</small>`:''}</span><input type="number" step="any" inputmode="decimal" data-ch="set" data-k="${k}" value="${st[k]}"></label>`;
  let h=`<div class="card"><h3>📅 Aktuální den</h3><p><b>${esc(cs.name)}</b><br><small class="mut">${czDate(cs.date)} · ${sesRounds().length} kol</small></p>
  <div class="row gap wrap"><button class="btn sm" data-act="newSes">+ Nový den</button><button class="btn ghost sm" data-act="renSes">Přejmenovat</button></div>`;
  if(others.length)h+='<div class="tb"></div><small class="mut">Přepnout na dřívější den</small>'+others.map(s=>`<div class="prow"><button class="pn" data-act="swSes" data-id="${s.id}">${esc(s.name)}<small>${czDate(s.date)}</small></button><button class="btn ghost sm" data-act="delSes" data-id="${s.id}" aria-label="Smazat den ${esc(s.name)}">🗑</button></div>`).join('');
  h+=`</div><div class="card"><h3>⚙️ Nastavení – ${SPd().name}</h3>
  <p class="mut"><small>Každý sport má vlastní nastavení, rating i žebříček. Hráči jsou společní.</small></p>
  ${fld('courts','Počet kurtů','0 = podle počtu hráčů')}
  ${fld('k','Citlivost ratingu','větší = rating se mění rychleji')}
  ${fld('win','Bodů za výhru')}${fld('draw','Bodů za remízu')}${fld('loss','Bodů za prohru')}
  ${fld('perPt','Bodů za '+SPd().unit,'0 = nepočítat')}
  <label class="fld"><span>Kdo už s kým hrál<br><small class="mut">z jakého období se losuje</small></span><select data-ch="set" data-k="hist" style="width:150px"><option value="session" ${st.hist==='session'?'selected':''}>jen tento den</option><option value="all" ${st.hist==='all'?'selected':''}>vše dohromady</option></select></label></div>
  ${rulesCard()}
  <div class="card"><h3>💾 Data a sdílení</h3>
  <button class="btn ghost" data-act="shareLad">📋 Žebříček jako text</button>
  <button class="btn ghost" data-act="dbx">☁️ Synchronizace přes Dropbox</button>
  <button class="btn ghost" data-act="export">⬇️ Uložit zálohu (JSON)</button>
  <button class="btn ghost" data-act="import">⬆️ Nahrát zálohu</button>
  <button class="btn ghost" data-act="shareFile">📤 Sdílet zálohu (WhatsApp, e-mail…)</button></div>
  <div class="card"><details><summary><b>ℹ️ Jak to funguje</b></summary>
  <p><b>Rating</b> je podobný šachovému Elu: každý hráč začíná na zvolené úrovni (Střední = 1000). Po zápase se rating změní podle toho, jak výsledek odpovídal očekávání – výhra nad silnějším soupeřem přidá víc. Výraznější výhra změní rating o něco víc, nováčci (prvních 5 zápasů) se ladí rychleji. Padel a squash mají rating oddělený.</p>
  <p><b>Losování</b> nejdřív vybere, kdo hraje: přednost má ten, kdo minule pauzoval, a pak ten, kdo z kol, u kterých dnes byl, odehrál nejmenší část. Kdo přijde později, se proto zařadí normálně a nehraje bez pauzy. U padelu pak hledá rozdělení do dvojic tak, aby týmy byly vyrovnané, spoluhráči i soupeři se střídali a v týmu byl silný hráč se slabším. U squashe (1 na 1) hledá vyrovnané soupeře, kteří spolu ještě nehráli. Režim <b>Mexicano</b> místo toho losuje podle dnešního pořadí.</p>
  <p><b>Body</b> do žebříčku se sbírají každému hráči zvlášť podle výsledku zápasu. Kdo chodí častěji, nasbírá víc, proto jde žebříček seřadit i podle průměru bodů na zápas. Rating i žebříček se vždy přepočítají z odehraných zápasů, takže opravu výsledku stačí jen přepsat.</p>
  <p><b>Sporty</b> přepínáš nahoře. Hráči jsou společní, ale dostupnost, rating, dny, žebříček a nastavení má každý sport vlastní.</p>
  <p><b>Data</b> jsou uložená v prohlížeči tohoto telefonu. Po připojení Dropboxu se data z více telefonů <b>slučují</b>: synchronizace proběhne při spuštění aplikace a po každém dokončeném kole, takže výsledky můžou zapisovat dva lidé zároveň. Zálohu jde také poslat jako soubor přes „Sdílet zálohu“ a na druhém telefonu nahrát.</p></details></div>
  <div class="card"><h3>⚠️ Nebezpečná zóna</h3><button class="btn danger" data-act="reset">Smazat všechna data</button></div>`;
  return h;
};

/* =====================  AKCE  ===================== */
function render(){
  const y=window.scrollY;
  const cs=curSes();
  document.body.classList.toggle('squash',S.sport==='squash');
  $('#title').textContent=SPd().ico+' '+(cs?cs.name:SPd().name);
  $('#sp').innerHTML=Object.keys(SPORTS).map(k=>`<button class="${k===S.sport?'on':''}" aria-pressed="${k===S.sport}" data-act="sport" data-v="${k}">${SPORTS[k].name}</button>`).join('');
  const tb=document.querySelector('#tabs button[data-t="round"]');if(tb)tb.innerHTML='<span aria-hidden="true">'+SPd().ico+'</span>Kolo';
  document.querySelectorAll('#tabs button').forEach(b=>{const on=b.dataset.t===UI.tab;b.classList.toggle('on',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
  $('#view').innerHTML=VIEW[UI.tab]();
  window.scrollTo(0,y);
}
/* Překreslení, které nevezme klávesnici pod rukama: dokud je kurzor v poli se skóre, počká se,
   až ho uživatel opustí (jinak by se pole při opravě výsledku zavřelo). */
const isScoreEl=el=>!!(el&&el.dataset&&el.dataset.ch==='score');
function softRender(){if(isScoreEl(document.activeElement))UI.pend=true;else{UI.pend=false;render()}}

function textModal(title,text){
  modal(`<h2>${esc(title)}</h2><textarea id="ta" rows="12" readonly>${esc(text)}</textarea>
  <button class="btn" data-act="copyTxt">📋 Kopírovat</button>${navigator.share?'<button class="btn ghost" data-act="shareTxt">📤 Sdílet…</button>':''}
  <button class="btn ghost" data-act="closeModal">Zavřít</button>`);
}
function copyText(t){
  const ok=()=>toast('Zkopírováno');
  const fb=()=>{const ta=$('#ta');if(ta){ta.select();try{document.execCommand('copy');ok()}catch(e){toast('Text označ a zkopíruj ručně')}}};
  if(navigator.clipboard&&window.isSecureContext)navigator.clipboard.writeText(t).then(ok,fb);else fb();
}
function roundText(rd){
  const i=sesRounds().indexOf(rd)+1;
  let t=`${SPd().name} – ${curSes().name}, kolo ${i}\n`;
  rd.matches.forEach((m,k)=>{t+=`\nKurt ${k+1}: ${tName(m.a)}  vs  ${tName(m.b)}`+(isScored(m)?`  (${m.sa}:${m.sb})`:'')});
  if(rd.rest.length)t+=`\n\nOdpočívají: ${rd.rest.map(nm).join(', ')}`;
  return t;
}
function ladderText(){
  const D=derive(),src=UI.scope==='ses'?D.SS:D.R;
  const rows=rankRows(livePl().map(p=>src[p.id]).filter(x=>x.g>0),'pts');
  let t=SPd().name+' – žebříček – '+(UI.scope==='ses'?curSes().name:'celkově')+'\n';
  rows.forEach((x,i)=>{t+=`\n${i+1}. ${nm(x.id)} – ${r1(x.pts)} b., ${x.w}V-${x.d}R-${x.l}P, rating ${Math.round(x.rating)}`});
  return t;
}

ACT.tab=d=>{UI.tab=d.v;UI.sel=null;render();window.scrollTo(0,0)};
ACT.mode=d=>{ST().mode=d.v;S.setMod=Date.now();save();render()};
ACT.sport=d=>{
  if(d.v===S.sport)return;
  S.sport=d.v;UI.sel=null;ensureSession();save(true);render();window.scrollTo(0,0);
};
ACT.psort=d=>{UI.psort=d.v;render()};
ACT.scope=d=>{UI.scope=d.v;render()};
ACT.lsub=d=>{UI.lsub=d.v;render()};
ACT.lsort=d=>{UI.sort=d.v;render()};
ACT.closeModal=closeModal;
ACT.allOn=()=>{livePl().forEach(p=>{p[ON()]=true;touch(p)});save();render()};
ACT.allOff=()=>{livePl().forEach(p=>{p[ON()]=false;touch(p)});save();render()};
ACT.draw=()=>{
  const ids=livePl().filter(p=>p[ON()]).map(p=>p.id);
  const rs=sesRounds(),last=rs[rs.length-1],rep=last&&!last.matches.some(isScored);
  const res=draw(ids,{exclude:rep?last.id:null});
  if(!res){toast('Je potřeba aspoň '+(2*TS())+' dostupní hráči');return}
  if(rep){last.matches=res.matches;last.rest=res.rest;touch(last);UI.open[last.id]=true}
  else{
    if(last)UI.open[last.id]=false;
    const rd=touch({id:uid(),sid:S.cur,ts:Date.now(),matches:res.matches,rest:res.rest});
    S.rounds.push(rd);UI.open[rd.id]=true;
  }
  UI.sel=null;save();render();window.scrollTo(0,0);
};
ACT.pick=d=>{
  const rd=S.rounds.find(r=>r.id===d.r);if(!rd)return;
  if(!UI.sel||UI.sel.r!==d.r){UI.sel={r:d.r,pos:d.pos};render();return}
  if(UI.sel.pos===d.pos){UI.sel=null;render();return}
  const m1=matchOfPos(rd,UI.sel.pos),m2=matchOfPos(rd,d.pos);
  if((m1&&isScored(m1))||(m2&&isScored(m2))){toast('Zápas s výsledkem už nejde měnit');UI.sel=null;render();return}
  const a=slot(rd,UI.sel.pos),b=slot(rd,d.pos);
  slot(rd,UI.sel.pos,b);slot(rd,d.pos,a);
  if(m1)touch(m1);if(m2)touch(m2);touch(rd);
  UI.sel=null;save();render();
};
ACT.delRound=d=>withUndo('Kolo smazáno',()=>{S.rounds=S.rounds.filter(r=>r.id!==d.r);kill(d.r)});
ACT.copyRound=d=>{const rd=S.rounds.find(r=>r.id===d.r);if(rd)textModal('Kolo',roundText(rd))};
ACT.shareLad=()=>textModal('Žebříček',ladderText());
ACT.copyTxt=()=>copyText($('#ta').value);
ACT.shareTxt=()=>navigator.share({text:$('#ta').value}).catch(()=>{});
CH.score=t=>{
  const rd=S.rounds.find(r=>r.id===t.dataset.r),m=rd&&rd.matches.find(x=>x.id===t.dataset.m);if(!m)return;
  const was=isScored(m),full=rd.matches.every(isScored);
  m['s'+t.dataset.s]=cleanScore(t.value.trim());
  touch(m);touch(rd);save();
  if(was||isScored(m))setTimeout(softRender,0);   /* překreslit až když je výsledek úplný (nebo se maže) */
  if(!full&&rd.matches.every(isScored)&&typeof dbxAuto==='function')dbxAuto();   /* dokončené kolo se hned zálohuje */
};
CH.on=t=>{const p=P(t.dataset.id);if(p){p[ON()]=t.checked;touch(p);save();render()}};
CH.set=t=>{
  const k=t.dataset.k,st=ST();
  if(k==='hist')st.hist=t.value==='all'?'all':'session';
  else{let v=parseFloat(String(t.value).replace(',','.'));if(isNaN(v)||v<0)v=DSET()[k];st[k]=k==='courts'?Math.floor(v):v}
  S.setMod=Date.now();save();render();
};
CH.lvl=t=>{$('#pr').value=t.value};
CH.lvl2=t=>{$('#pr2').value=t.value};

/* hráči */
ACT.addP=()=>{
  modal(`<h2>Přidat hráče</h2><label for="pnames">Jména (každé na nový řádek)</label><textarea id="pnames" rows="5" placeholder="Petr&#10;Jana&#10;Tomáš"></textarea>
  <label for="plvl">Úroveň (výchozí rating pro oba sporty, jde změnit u hráče)</label><select id="plvl">${LEVELS.map(l=>`<option value="${l[1]}" ${l[1]===1000?'selected':''}>${l[0]} (${l[1]})</option>`).join('')}</select>
  <button class="btn" data-act="saveNew">Přidat</button><button class="btn ghost" data-act="closeModal">Zrušit</button>`);
};
const mkPlayer=(name,r0,on,on2)=>touch({id:uid(),name:name.slice(0,40),r0,r0s:r0,on,on2,arch:false});
ACT.saveNew=()=>{
  const names=$('#pnames').value.split(/\n|,|;/).map(s=>s.trim()).filter(Boolean),r0=+$('#plvl').value;
  if(!names.length){toast('Zadej aspoň jedno jméno');return}
  let added=0,dup=0;
  names.forEach(n=>{
    if(S.players.some(p=>p.name.toLowerCase()===n.toLowerCase())){dup++;return}
    S.players.push(mkPlayer(n,r0,S.sport==='padel',S.sport==='squash'));added++;
  });
  save();closeModal();render();
  toast('Přidáno: '+added+(dup?' (duplicitních jmen přeskočeno: '+dup+')':''));
};
ACT.demo=()=>{
  [['Adam',1200],['Petr',1150],['Martin',1100],['Jana',1050],['Tomáš',1000],['Honza',1000],['Eva',950],['Lucie',900],['Kuba',850],['Klára',800]]
   .forEach(x=>S.players.push(mkPlayer(x[0],x[1],true,true)));
  save();render();toast('Přidáno 10 ukázkových hráčů');
};
ACT.editP=d=>{
  const p=P(d.id);if(!p)return;
  const info={};
  Object.keys(SPORTS).forEach(sp=>{const a=derive(sp).R[p.id];info[sp]={r:Math.round(a.rating),g:a.g}});
  const lvl=(ch,lab)=>`<select data-ch="${ch}" aria-label="${lab}"><option value="">– rychlý výběr úrovně –</option>${LEVELS.map(l=>`<option value="${l[1]}">${l[0]} (${l[1]})</option>`).join('')}</select>`;
  modal(`<h2>${esc(p.name)}</h2><label for="pn">Jméno</label><input id="pn" maxlength="40" value="${esc(p.name)}">
  <label for="pr">🎾 Padel – výchozí rating <small>(aktuální: ${info.padel.r}, zápasů ${info.padel.g})</small></label>
  ${lvl('lvl','Úroveň pro padel')}<input id="pr" type="number" inputmode="numeric" value="${p.r0}" style="margin-top:6px">
  <label for="pr2">⚫ Squash – výchozí rating <small>(aktuální: ${info.squash.r}, zápasů ${info.squash.g})</small></label>
  ${lvl('lvl2','Úroveň pro squash')}<input id="pr2" type="number" inputmode="numeric" value="${p.r0s!=null?p.r0s:p.r0}" style="margin-top:6px">
  <p class="mut"><small>Změna výchozího ratingu přepočítá celý vývoj ratingu hráče v daném sportu.</small></p>
  <button class="btn" data-act="saveP" data-id="${p.id}">Uložit</button>
  <button class="btn ghost" data-act="archP" data-id="${p.id}">${p.arch?'♻️ Obnovit mezi hráče':'🙈 Skrýt (zachová historii)'}</button>
  ${inAnyRound(p.id)?'<p class="mut"><small>Hráč už byl rozlosován v některém kole, proto ho nejde smazat – jen skrýt.</small></p>':`<button class="btn danger" data-act="delP" data-id="${p.id}">Smazat hráče</button>`}
  <button class="btn ghost" data-act="closeModal">Zavřít</button>`);
};
ACT.saveP=d=>{
  const p=P(d.id),n=$('#pn').value.trim().slice(0,40),r=parseFloat($('#pr').value),r2=parseFloat($('#pr2').value);
  if(!p)return;
  if(!n){toast('Jméno nesmí být prázdné');return}
  if(S.players.some(q=>q.id!==p.id&&q.name.toLowerCase()===n.toLowerCase())){toast('Takové jméno už existuje');return}
  p.name=n;if(!isNaN(r))p.r0=r;if(!isNaN(r2))p.r0s=r2;
  touch(p);save();closeModal();render();
};
ACT.archP=d=>{const p=P(d.id);if(!p)return;p.arch=!p.arch;if(p.arch){p.on=false;p.on2=false}touch(p);save();closeModal();render()};
ACT.delP=d=>{
  /* hráč rozlosovaný v jakémkoli kole (i bez výsledku) se mazat nesmí – kolo by odkazovalo na neexistujícího hráče */
  if(inAnyRound(d.id)){toast('Hráč už je v některém kole – jde jen skrýt');return}
  closeModal();
  withUndo('Hráč smazán',()=>{
    S.players=S.players.filter(p=>p.id!==d.id);kill(d.id);
    S.rules=S.rules.filter(x=>{if(x.a===d.id||x.b===d.id){kill(x.id);return false}return true});
  });
};
ACT.detail=d=>{
  const D=derive(),p=P(d.id);if(!p)return;
  const a=D.R[p.id],s=D.SS[p.id];
  const rank=livePl().filter(q=>D.R[q.id].g>0).sort((x,y)=>D.R[y.id].rating-D.R[x.id].rating).findIndex(q=>q.id===p.id)+1;
  const pick=(o,best)=>{
    const arr=Object.keys(o).filter(k=>o[k].g>=2&&P(k)).map(k=>({id:k,g:o[k].g,pc:o[k].w/o[k].g}));
    if(!arr.length)return'<span class="mut">zatím málo zápasů</span>';
    arr.sort((x,y)=>best?y.pc-x.pc||y.g-x.g:x.pc-y.pc||y.g-x.g);
    const x=arr[0];return`${esc(nm(x.id))} <small class="mut">(${Math.round(x.pc*100)} % z ${x.g})</small>`;
  };
  const log=playerLog(p.id,D),MAX=30;
  const sd=s=>{const q=String(s).split('-');return q.length===3?Number(q[2])+'. '+Number(q[1])+'.':''};
  const logH=log.length?'<div class="log">'+log.slice(0,MAX).map(x=>
    `<div><span class="d">${sd(x.date)}</span><span class="t">${x.partner.length?'s '+esc(tName(x.partner))+' ':''}proti ${esc(tName(x.opp))}</span><span class="s ${x.res===1?'w':x.res===0?'l':''}">${x.gf}:${x.ga}</span>${x.delta!=null?`<small class="${x.delta>=0?'up':'down'}">${sign(x.delta)}</small>`:''}</div>`).join('')+'</div>'
    +(log.length>MAX?`<p class="mut"><small>Zobrazeno posledních ${MAX} z ${log.length} zápasů.</small></p>`:'')
    :'<p class="mut"><small>Zatím žádný odehraný zápas.</small></p>';
  modal(`<h2>${esc(p.name)} <small class="mut">${SPd().ico} ${SPd().name}</small></h2>
  <div class="stats"><div><b>${Math.round(a.rating)}</b><small>rating${rank?' · #'+rank:''}</small></div><div><b>${r1(a.pts)}</b><small>bodů celkem</small></div><div><b>${a.g?Math.round(pctOf(a)*100)+' %':'–'}</b><small>úspěšnost</small></div>
  <div><b>${a.w}-${a.d}-${a.l}</b><small>V-R-P</small></div><div><b>${a.gf}:${a.ga}</b><small>skóre</small></div><div><b>${s.g}</b><small>zápasů tento den</small></div></div>
  ${TS()>1?`<p>🤝 Nejlepší spoluhráč: ${pick(a.pw,true)}</p>`:''}<p>😬 Nejtěžší soupeř: ${pick(a.ow,false)}</p>
  <h3 class="mt">Vývoj ratingu</h3>${spark(a.hist)}
  <h3 class="mt">Historie zápasů</h3>${logH}
  <button class="btn ghost" data-act="editP" data-id="${p.id}">✏️ Upravit hráče</button><button class="btn ghost" data-act="closeModal">Zavřít</button>`);
};

/* pravidla dvojic */
ACT.addRule=()=>{
  const L=livePl().sort(byName);
  if(L.length<2){toast('Potřeba aspoň dva hráči');return}
  const opts=L.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('');
  modal(`<h2>Pravidlo dvojice</h2><label for="ra">První hráč</label><select id="ra">${opts}</select>
  <label for="rb">Druhý hráč</label><select id="rb">${opts}</select>
  <label for="rtp">Pravidlo</label><select id="rtp"><option value="with">Vždy spolu v týmu</option><option value="not">Nikdy spolu v týmu</option></select>
  <button class="btn" data-act="saveRule">Přidat</button><button class="btn ghost" data-act="closeModal">Zrušit</button>`);
  $('#rb').selectedIndex=1;
};
ACT.saveRule=()=>{
  const a=$('#ra').value,b=$('#rb').value,t=$('#rtp').value==='not'?'not':'with';
  if(a===b){toast('Vyber dva různé hráče');return}
  if(S.rules.some(x=>(x.a===a&&x.b===b)||(x.a===b&&x.b===a))){toast('Pro tuto dvojici už pravidlo existuje');return}
  if(t==='with'&&S.rules.some(x=>x.t==='with'&&[x.a,x.b].some(id=>id===a||id===b))){toast('Hráč může mít jen jednoho stálého spoluhráče');return}
  S.rules.push(touch({id:uid(),a,b,t}));
  save();closeModal();render();
};
ACT.delRule=d=>withUndo('Pravidlo smazáno',()=>{S.rules=S.rules.filter(x=>x.id!==d.id);kill(d.id)});

/* dny */
ACT.newSes=()=>{
  modal(`<h2>Nový den</h2><label for="sn">Název</label><input id="sn" maxlength="60" value="Den ${czDate(iso())}">
  <p class="mut"><small>Nový den začne s prázdným žebříčkem a čistou historií „kdo s kým hrál“. Ratingy hráčů zůstávají.</small></p>
  <button class="btn" data-act="saveSes">Začít</button><button class="btn ghost" data-act="closeModal">Zrušit</button>`);
};
ACT.saveSes=()=>{newSession($('#sn').value.trim());save();closeModal();UI.tab='round';UI.scope='ses';render()};
ACT.renSes=()=>{
  modal(`<h2>Přejmenovat den</h2><label for="sn">Název</label><input id="sn" maxlength="60" value="${esc(curSes().name)}">
  <button class="btn" data-act="saveRen">Uložit</button><button class="btn ghost" data-act="closeModal">Zrušit</button>`);
};
ACT.saveRen=()=>{const n=$('#sn').value.trim();if(!n){toast('Název nesmí být prázdný');return}touch(curSes()).name=n;save();closeModal();render()};
ACT.swSes=d=>{S.cur=d.id;S.curBy[S.sport]=d.id;save(true);render()};
ACT.delSes=d=>{
  const n=S.rounds.filter(r=>r.sid===d.id).length;
  if(n&&!confirm('Smazat tento den včetně všech jeho kol ('+n+')? Ratingy se přepočítají.'))return;
  withUndo('Den smazán',()=>{
    S.rounds=S.rounds.filter(r=>{if(r.sid===d.id){kill(r.id);return false}return true});
    S.sessions=S.sessions.filter(s=>s.id!==d.id);kill(d.id);
  });
};

/* data */
const backupName=()=>'padel-squash-data-'+iso()+'.json';
ACT.export=()=>{download(backupName(),JSON.stringify(S,null,1),'application/json');toast('Záloha uložena')};
ACT.import=()=>{$('#file').value='';$('#file').click()};
const looksLikeBackup=j=>!!j&&typeof j==='object'&&Array.isArray(j.players)&&Array.isArray(j.rounds);
/* nahradí data v telefonu zálohou */
function applyData(j){
  if(!looksLikeBackup(j))throw new Error('Soubor nevypadá jako záloha aplikace');
  const keep=S.sport;   /* zvolený sport je věc tohoto telefonu, záloha ho nepřepíná */
  S=sanitize(j);S.sport=keep;ensureSession();save(true);render();
}
/* sloučí data v telefonu se zálohou */
function mergeIn(j){
  if(!looksLikeBackup(j))throw new Error('Soubor nevypadá jako záloha aplikace');
  S=mergeData(S,j);ensureSession();save(true);render();
}
ACT.impMerge=()=>{try{mergeIn(UI.imp);toast('Záloha sloučena s daty v telefonu')}catch(e){toast('Chyba: '+e.message)}UI.imp=null;closeModal()};
ACT.impReplace=()=>{
  const snap=JSON.stringify(S);
  try{applyData(UI.imp)}catch(e){toast('Chyba: '+e.message);UI.imp=null;closeModal();return}
  UI.imp=null;closeModal();
  toast('Záloha nahrána',{label:'Zpět',fn:()=>{S=sanitize(JSON.parse(snap));ensureSession();save(true);render();toast('Vráceno zpět')}});
};
ACT.reset=()=>{
  if(!confirm('Opravdu smazat všechny hráče, kola a výsledky v tomto telefonu?\n\nZáloha na Dropboxu zůstane. Pokud je Dropbox připojený, data se při další synchronizaci vrátí – chceš-li začít úplně znovu, nejdřív ho odpoj.'))return;
  withUndo('Všechna data smazána',()=>{const sp=S.sport;S=defaults();S.sport=sp;ensureSession()});
};

/* sdílení zálohy přes systémové menu telefonu (Dropbox, WhatsApp, e-mail, …) */
ACT.shareFile=async()=>{
  const file=new File([JSON.stringify(S,null,1)],backupName(),{type:'application/json'});
  if(navigator.canShare&&navigator.canShare({files:[file]})){
    try{await navigator.share({files:[file],title:'Padel & Squash – záloha dat'})}
    catch(e){if(e.name!=='AbortError')toast('Sdílení se nezdařilo, použij „Uložit zálohu“')}
  }else{
    ACT.export();
    toast('Sdílení souboru tu nejde – záloha se stáhla do telefonu');
  }
};

/* =====================  UDÁLOSTI A START  ===================== */
document.addEventListener('click',e=>{
  if(e.target.id==='modal'){closeModal();return}
  const t=e.target.closest('[data-act]');
  if(!t||t.tagName==='INPUT')return;
  const f=ACT[t.dataset.act];if(f)f(t.dataset,t,e);
});
document.addEventListener('change',e=>{
  const t=e.target.closest('[data-ch]');
  if(t&&CH[t.dataset.ch])CH[t.dataset.ch](t);
});
document.addEventListener('focusout',e=>{if(UI.pend&&isScoreEl(e.target))setTimeout(softRender,0)});
document.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&isScoreEl(e.target))e.target.blur();
  if(e.key==='Escape'&&!$('#modal').classList.contains('hidden'))closeModal();
});
document.addEventListener('toggle',e=>{const d=e.target;if(d.dataset&&d.dataset.rid)UI.open[d.dataset.rid]=d.open},true);
$('#tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b)ACT.tab({v:b.dataset.t})});
$('#file').addEventListener('change',e=>{
  const f=e.target.files[0];if(!f)return;
  const rd=new FileReader();
  rd.onload=()=>{
    try{
      const j=JSON.parse(rd.result);
      if(!looksLikeBackup(j))throw new Error('Soubor nevypadá jako záloha aplikace');
      const c=sanitize(j);UI.imp=j;
      modal(`<h2>Nahrát zálohu</h2><p>V souboru je ${c.players.length} hráčů a ${c.rounds.length} kol${c.mod?', poslední změna '+new Date(c.mod).toLocaleString('cs-CZ'):''}.</p>
      <button class="btn" data-act="impMerge">Sloučit s daty v telefonu</button>
      <p class="mut"><small>Doplní, co v telefonu chybí; u stejných záznamů platí novější úprava.</small></p>
      <button class="btn ghost" data-act="impReplace">Nahradit data v telefonu</button>
      <button class="btn ghost" data-act="closeModal">Zrušit</button>`);
    }catch(err){toast('Chyba: '+(err instanceof SyntaxError?'soubor není platný JSON':err.message))}
  };
  rd.readAsText(f);
});

window.addEventListener('DOMContentLoaded',()=>{
  render();
  if(typeof dbxStart==='function')dbxStart();
  /* instalace jako aplikace (PWA) */
  if('serviceWorker' in navigator&&location.protocol.indexOf('http')===0)navigator.serviceWorker.register('sw.js').catch(()=>{});
  if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});   /* ochrana dat před automatickým mazáním */
});
