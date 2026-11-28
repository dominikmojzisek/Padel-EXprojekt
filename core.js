'use strict';
/* =====================================================================
   core.js – datový model a výpočty (rating, losování, slučování dat).
   Nepoužívá DOM ani localStorage, takže jde testovat samostatně
   (viz core.test.js, spouští se příkazem: node --test).
   ===================================================================== */

/* =====================  ZÁKLAD  ===================== */
const uid=()=>Math.random().toString(36).slice(2,9)+Date.now().toString(36).slice(-3);
const iso=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const czDate=s=>{const a=String(s).split('-');return Number(a[2])+'. '+Number(a[1])+'. '+a[0]};
const byName=(a,b)=>a.name.localeCompare(b.name,'cs');
const LEVELS=[['Začátečník',800],['Mírně pokročilý',900],['Střední',1000],['Pokročilý',1100],['Výborný',1200]];
const MODES=[['bal','Vyvážené'],['str','Vyrovnané'],['rot','Střídání'],['mex','Mexicano']];
const SPORTS={padel:{name:'Padel',ico:'🎾',ts:2,unit:'každý vyhraný gem'},squash:{name:'Squash',ico:'⚫',ts:1,unit:'každou vyhranou hru'}};

/* Hráči jsou společní pro oba sporty; rating, dny (a v nich kola), nastavení a dostupnost má každý sport vlastní.
   Každý záznam (hráč, den, kolo, zápas, pravidlo) nese čas poslední změny „u“ – podle něj se slučují data
   ze dvou telefonů. Smazané záznamy si pamatuje „del“ (id → čas smazání), aby se po sloučení nevrátily. */
const DSET=()=>({courts:0,k:24,win:3,draw:1,loss:0,perPt:0,mode:'bal',hist:'session'});
function defaults(){return{v:3,mod:0,setMod:0,sport:'padel',cur:null,curBy:{},players:[],sessions:[],rounds:[],rules:[],del:{},set:DSET(),set2:DSET()}}
let S=defaults();
const touch=o=>{o.u=Date.now();return o};

/* =====================  KONTROLA DAT  ===================== */
/* Všechno, co přichází zvenku (uložená data, záloha ze souboru, Dropbox), projde touto kontrolou:
   neznámé položky se zahodí, čísla a texty se ošetří, id smí obsahovat jen bezpečné znaky
   a zápasy odkazující na neexistujícího hráče se vypustí. Aplikace se tak nerozbije ani poškozenou zálohou. */
const okId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,40}$/.test(x);
const num=(x,d)=>{x=typeof x==='string'?parseFloat(x):x;return typeof x==='number'&&isFinite(x)?x:d};
const cleanScore=x=>{if(x==null||x==='')return null;const n=num(x,null);return n==null?null:Math.max(0,Math.min(99,Math.floor(n)))};
const str=(x,max,d)=>{x=x==null?'':String(x).trim().slice(0,max);return x||d};
function cleanSet(o){
  const d=DSET();o=o&&typeof o==='object'?o:{};
  ['courts','k','win','draw','loss','perPt'].forEach(k=>{const v=num(o[k],d[k]);if(v>=0)d[k]=v});
  d.courts=Math.floor(d.courts);
  if(MODES.some(m=>m[0]===o.mode))d.mode=o.mode;
  if(o.hist==='all')d.hist='all';
  return d;
}
function sanitize(j){
  const s=defaults();
  if(!j||typeof j!=='object')return s;
  const arr=x=>Array.isArray(x)?x:[];
  s.mod=num(j.mod,0);s.setMod=num(j.setMod,s.mod);
  s.sport=j.sport==='squash'?'squash':'padel';
  s.set=cleanSet(j.set);s.set2=cleanSet(j.set2);
  const pl={},ses={},seen={};
  const fresh=id=>okId(id)&&!seen[id]&&(seen[id]=1);
  arr(j.players).forEach(p=>{
    if(!p||!fresh(p.id))return;
    const r0=num(p.r0,1000);
    pl[p.id]=1;
    s.players.push({id:p.id,name:str(p.name,40,'?'),r0,r0s:num(p.r0s,r0),on:!!p.on,on2:!!p.on2,arch:!!p.arch,u:num(p.u,0)});
  });
  arr(j.sessions).forEach(x=>{
    if(!x||!fresh(x.id))return;
    const sport=x.sport==='squash'?'squash':'padel';   /* data z dřívější verze = padel */
    const date=/^\d{4}-\d{2}-\d{2}$/.test(x.date)?x.date:iso();
    let name=str(x.name,60,'Den '+czDate(date));
    if(/^Večer /.test(name))name='Den '+name.slice(6);
    ses[x.id]=sport;
    s.sessions.push({id:x.id,sport,name,date,u:num(x.u,0)});
  });
  arr(j.rounds).forEach(r=>{
    if(!r||!okId(r.sid)||!ses[r.sid]||!fresh(r.id))return;
    const ts=SPORTS[ses[r.sid]].ts,used={};
    const team=T=>{
      T=arr(T);
      if(T.length!==ts||!T.every(id=>pl[id]&&!used[id]))return null;
      T.forEach(id=>used[id]=1);return T.slice();
    };
    const matches=[];
    arr(r.matches).forEach(m=>{
      if(!m||!fresh(m.id))return;
      const a=team(m.a),b=a&&team(m.b);
      if(!a||!b)return;
      matches.push({id:m.id,a,b,sa:cleanScore(m.sa),sb:cleanScore(m.sb),u:num(m.u,0)});
    });
    if(!matches.length)return;
    const rest=arr(r.rest).filter(id=>pl[id]&&!used[id]&&(used[id]=1));
    s.rounds.push({id:r.id,sid:r.sid,ts:num(r.ts,0),matches,rest,u:num(r.u,0)});
  });
  arr(j.rules).forEach(x=>{
    if(!x||!pl[x.a]||!pl[x.b]||x.a===x.b||!fresh(x.id))return;
    s.rules.push({id:x.id,a:x.a,b:x.b,t:x.t==='not'?'not':'with',u:num(x.u,0)});
  });
  if(j.del&&typeof j.del==='object'){
    const old=Date.now()-180*864e5;   /* záznamy o smazání starší než půl roku už nejsou potřeba */
    Object.keys(j.del).forEach(id=>{const t=num(j.del[id],0);if(okId(id)&&t>old)s.del[id]=t});
  }
  if(j.curBy&&typeof j.curBy==='object')Object.keys(SPORTS).forEach(k=>{if(ses[j.curBy[k]])s.curBy[k]=j.curBy[k]});
  if(ses[j.cur])s.cur=j.cur;
  return s;
}

/* =====================  SLUČOVÁNÍ DAT ZE DVOU TELEFONŮ  ===================== */
/* a = data v tomto telefonu, b = záloha (např. z Dropboxu). Záznamy se spojí podle id; když se liší,
   vyhrává ten později změněný. Výsledky v jednom kole se slučují po jednotlivých zápasech,
   takže dva lidé můžou zapisovat skóre na různých kurtech zároveň. */
function mergeData(a,b){
  a=sanitize(a);b=sanitize(b);
  const o=defaults(),del=Object.assign({},b.del);
  Object.keys(a.del).forEach(id=>del[id]=Math.max(del[id]||0,a.del[id]));
  const newer=(x,y)=>(y.u||0)>(x.u||0)?y:x;
  const dead=e=>del[e.id]!=null&&del[e.id]>=(e.u||0);
  const union=(x,y,pick)=>{
    const m=new Map();
    x.forEach(e=>m.set(e.id,e));
    y.forEach(e=>m.set(e.id,m.has(e.id)?(pick||newer)(m.get(e.id),e):e));
    return Array.from(m.values());
  };
  const mergeRound=(x,y)=>{
    const ids=r=>r.matches.map(m=>m.id).sort().join(',');
    const n=newer(x,y);
    if(ids(x)!==ids(y))return n;   /* kolo bylo přelosováno – platí novější verze celá */
    const other=n===x?y:x;
    return Object.assign({},n,{u:Math.max(x.u||0,y.u||0),matches:n.matches.map(m=>newer(m,other.matches.find(q=>q.id===m.id)))});
  };
  o.sessions=union(a.sessions,b.sessions).filter(e=>!dead(e));
  const sesOk={};o.sessions.forEach(e=>sesOk[e.id]=1);
  o.rounds=union(a.rounds,b.rounds,mergeRound).filter(e=>!dead(e)&&sesOk[e.sid]).sort((x,y)=>(x.ts||0)-(y.ts||0));
  const used={};
  o.rounds.forEach(r=>{r.matches.forEach(m=>m.a.concat(m.b).forEach(id=>used[id]=1));r.rest.forEach(id=>used[id]=1)});
  /* hráč smazaný na jednom telefonu, který mezitím na druhém hrál, zůstává (jinak by zmizely i jeho zápasy) */
  o.players=union(a.players,b.players).filter(e=>{if(used[e.id]){delete del[e.id];return true}return!dead(e)});
  o.rules=union(a.rules,b.rules).filter(e=>!dead(e));
  o.del=del;
  const st=(b.setMod||0)>(a.setMod||0)?b:a;
  o.set=st.set;o.set2=st.set2;o.setMod=st.setMod||0;
  o.mod=Math.max(a.mod||0,b.mod||0);
  o.sport=a.sport;o.cur=a.cur;o.curBy=a.curBy;   /* zvolený sport a den jsou věc tohoto telefonu */
  return sanitize(o);
}
/* obsah dat bez údajů, které se mezi telefony liší vždy (pro zjištění, jestli sloučení něco změnilo) */
const dataSig=s=>JSON.stringify([s.players,s.sessions,s.rounds,s.rules,s.set,s.set2,s.del]);

/* =====================  DNY  ===================== */
function newSession(name){const s=touch({id:uid(),sport:S.sport,name:name||('Den '+czDate(iso())),date:iso()});S.sessions.push(s);S.cur=s.id;S.curBy[S.sport]=s.id;return s}
function curSes(){return S.sessions.find(s=>s.id===S.cur)}
/* zajistí, že aktuální den patří k vybranému sportu (při přepnutí sportu vrátí naposledy otevřený den) */
function ensureSession(){
  if(!S.curBy)S.curBy={};
  const ok=id=>S.sessions.some(s=>s.id===id&&s.sport===S.sport);
  if(!ok(S.cur)){
    if(ok(S.curBy[S.sport]))S.cur=S.curBy[S.sport];
    else{const l=S.sessions.filter(s=>s.sport===S.sport);if(l.length)S.cur=l[l.length-1].id;else newSession()}
  }
  S.curBy[S.sport]=S.cur;
}
const P=id=>S.players.find(p=>p.id===id);
const nm=id=>{const p=P(id);return p?p.name:'?'};
const isScored=m=>m.sa!=null&&m.sb!=null;
const livePl=()=>S.players.filter(p=>!p.arch);
const sesRounds=()=>S.rounds.filter(r=>r.sid===S.cur);
const roundHas=(r,id)=>r.rest.indexOf(id)>=0||r.matches.some(m=>m.a.indexOf(id)>=0||m.b.indexOf(id)>=0);
const inAnyRound=id=>S.rounds.some(r=>roundHas(r,id));

/* =====================  SPORTY  ===================== */
/* Funkce berou sport jako nepovinný parametr; bez něj platí právě zvolený sport. */
const spOf=sp=>SPORTS[sp||S.sport]||SPORTS.padel;
const SPd=()=>spOf();
const TS=sp=>spOf(sp).ts;                                           /* velikost týmu: padel 2, squash 1 */
const ST=sp=>(sp||S.sport)==='squash'?S.set2:S.set;                 /* nastavení sportu */
const ON=()=>S.sport==='squash'?'on2':'on';                         /* dostupnost hráče pro aktuální sport */
const R0=(p,sp)=>(sp||S.sport)==='squash'?(p.r0s!=null?p.r0s:p.r0):p.r0;   /* výchozí rating */
const spRounds=sp=>{sp=sp||S.sport;const ok={};S.sessions.forEach(s=>{if(s.sport===sp)ok[s.id]=1});return S.rounds.filter(r=>ok[r.sid])};
const avgR=(T,R)=>T.reduce((s,id)=>s+R[id].rating,0)/T.length;
const tName=T=>T.map(nm).join(' + ');

/* =====================  VÝPOČET RATINGU A STATISTIK  ===================== */
/* Všechno se počítá znovu z odehraných zápasů, takže úprava či smazání výsledku
   přepočítá rating i žebříček správně. Rating = Elo pro dvojice (průměr týmu). */
function derive(sp){
  const R={},SS={},DM={},st=ST(sp);
  const mk=p=>({id:p.id,rating:R0(p,sp),g:0,w:0,d:0,l:0,pts:0,gf:0,ga:0,hist:[R0(p,sp)],pw:{},ow:{},rstart:null});
  S.players.forEach(p=>{R[p.id]=mk(p);SS[p.id]=mk(p)});
  spRounds(sp).forEach(rd=>rd.matches.forEach(m=>{
    if(!isScored(m))return;
    const A=m.a,B=m.b;
    if(!A.concat(B).every(id=>R[id]))return;
    const ra=avgR(A,R),rb=avgR(B,R);
    const ea=1/(1+Math.pow(10,(rb-ra)/400));
    const act=m.sa>m.sb?1:m.sa<m.sb?0:.5;
    const mult=1+Math.min(Math.abs(m.sa-m.sb),12)/24;   /* výraznější výhra = o trochu větší změna */
    const base=st.k*mult*(act-ea);
    const inS=rd.sid===S.cur;
    DM[m.id]={};
    [[A,B,m.sa,m.sb,act,1],[B,A,m.sb,m.sa,1-act,-1]].forEach(([T,O,gf,ga,res,sg])=>{
      T.forEach((id,i)=>{
        const p=R[id],prov=p.g<5?1.5:1,delta=sg*base*prov;   /* nováčci se ladí rychleji */
        const tg=[p];
        if(inS){tg.push(SS[id]);if(SS[id].rstart==null)SS[id].rstart=p.rating}
        tg.forEach(o=>{
          o.g++;if(res===1)o.w++;else if(res===0)o.l++;else o.d++;
          o.gf+=gf;o.ga+=ga;
          o.pts+=(res===1?st.win:res===0?st.loss:st.draw)+gf*st.perPt;
          if(T.length>1){const pa=T[1-i],x=o.pw[pa]||(o.pw[pa]={g:0,w:0});x.g++;x.w+=res}
          O.forEach(q=>{const y=o.ow[q]||(o.ow[q]={g:0,w:0});y.g++;y.w+=res});
        });
        p.rating+=delta;p.hist.push(p.rating);DM[m.id][id]=delta;
      });
    });
  }));
  S.players.forEach(p=>{SS[p.id].rating=R[p.id].rating});
  return{R,SS,DM};
}

/* Řazení žebříčku. U úspěšnosti a průměru bodů jdou hráči s méně než minG zápasy až za ostatní,
   aby žebříček nevedl někdo po jediné výhře. */
const pctOf=o=>o.g?(o.w+o.d/2)/o.g:-1;
const avgPts=o=>o.g?o.pts/o.g:-1;
function rankRows(rows,sort,minG){
  const q=x=>x.g>=(minG||0)?0:1;
  const cmp={
    pts:(a,b)=>b.pts-a.pts||b.rating-a.rating,
    rt:(a,b)=>b.rating-a.rating||b.pts-a.pts,
    avg:(a,b)=>q(a)-q(b)||avgPts(b)-avgPts(a)||b.g-a.g||b.rating-a.rating,
    wr:(a,b)=>q(a)-q(b)||pctOf(b)-pctOf(a)||b.g-a.g||b.rating-a.rating
  }[sort]||((a,b)=>b.pts-a.pts);
  return rows.slice().sort(cmp);
}

/* Seznam odehraných zápasů hráče v aktuálním sportu, nejnovější první. */
function playerLog(id,D){
  const out=[],ses={};
  S.sessions.forEach(s=>ses[s.id]=s);
  spRounds().forEach(rd=>rd.matches.forEach(m=>{
    if(!isScored(m))return;
    const inA=m.a.indexOf(id)>=0,inB=m.b.indexOf(id)>=0;
    if(!inA&&!inB)return;
    const T=inA?m.a:m.b,O=inA?m.b:m.a,gf=inA?m.sa:m.sb,ga=inA?m.sb:m.sa;
    out.push({date:ses[rd.sid]?ses[rd.sid].date:'',partner:T.filter(x=>x!==id),opp:O,gf,ga,res:gf>ga?1:gf<ga?0:.5,delta:D&&D.DM[m.id]?D.DM[m.id][id]:null});
  }));
  return out.reverse();
}

/* Kdo s kým (spoluhráč/soupeř) už hrál. scope: 'ses' | 'all' | undefined (podle nastavení)
   G = počet zápasů, RS = počet pauz, LR = kdo pauzoval v posledním kole dne */
function pairHist(exclude,scope){
  const Pm={},Om={},G={},RS={};let LR={};
  if(!scope)scope=ST().hist==='session'?'ses':'all';
  const k=(a,b)=>a<b?a+'|'+b:b+'|'+a;
  const inc=(M,a,b)=>{const q=k(a,b);M[q]=(M[q]||0)+1};
  spRounds().forEach(rd=>{
    if(rd.id===exclude)return;
    if(rd.sid===S.cur){LR={};rd.rest.forEach(x=>LR[x]=1)}
    if(scope==='ses'&&rd.sid!==S.cur)return;
    rd.matches.forEach(m=>{
      /* spoluhráči a soupeři se počítají jen ze zápasů s výsledkem – rozlosovaný, ale neodehraný zápas se nepočítá */
      if(isScored(m)){
        if(m.a.length>1){inc(Pm,m.a[0],m.a[1]);inc(Pm,m.b[0],m.b[1])}
        m.a.forEach(x=>m.b.forEach(y=>inc(Om,x,y)));
      }
      /* pro střídání pauz se počítá i rozlosovaný zápas (hráč v tom kole nepauzoval) */
      m.a.concat(m.b).forEach(x=>G[x]=(G[x]||0)+1);
    });
    rd.rest.forEach(x=>RS[x]=(RS[x]||0)+1);
  });
  return{P:Pm,O:Om,G,RS,LR,k};
}

/* =====================  LOSOVÁNÍ  ===================== */
function courtsFor(n,override){
  let c=Math.floor(n/(2*TS()));const mc=override!=null?override:ST().courts;
  if(mc>0)c=Math.min(c,mc);
  return c;
}
/* Kdo hraje a kdo má pauzu. Rozhoduje podíl odehraných kol z těch, u kterých hráč dnes byl –
   kdo přijde později, nezačíná „s dluhem“ a nemusí hrát bez pauzy, dokud ostatní nedožene.
   Kdo pauzoval v minulém kole, hraje přednostně (nikdo nepauzuje dvakrát po sobě, pokud to jde). */
function pickPlayers(ids,m,HS,rules){
  const pres=id=>(HS.G[id]||0)+(HS.RS[id]||0);
  const known=ids.filter(pres);
  const mean=known.length?known.reduce((s,id)=>s+(HS.G[id]||0)/pres(id),0)/known.length:0;
  const order=ids.map(id=>({id,lr:HS.LR[id]?0:1,q:pres(id)?(HS.G[id]||0)/pres(id):mean,r:Math.random()}))
    .sort((a,b)=>a.lr-b.lr||a.q-b.q||a.r-b.r).map(o=>o.id);
  const play=order.slice(0,m),rest=order.slice(m);
  /* pevné dvojice: buď hrají oba, nebo oba pauzují */
  const fixed=(rules||[]).filter(x=>x.t==='with'&&ids.indexOf(x.a)>=0&&ids.indexOf(x.b)>=0);
  const paired={};fixed.forEach(x=>{paired[x.a]=1;paired[x.b]=1});
  fixed.forEach(x=>{
    const ia=play.indexOf(x.a)>=0,ib=play.indexOf(x.b)>=0;
    if(ia===ib)return;
    const inn=ia?x.a:x.b,out=ia?x.b:x.a;
    let k=-1;for(let i=play.length-1;i>=0;i--)if(!paired[play[i]]){k=i;break}
    if(k>=0){const y=play[k];play[k]=out;rest[rest.indexOf(out)]=y;return}
    const j=rest.findIndex(y=>!paired[y]);
    if(j>=0){const y=rest[j];rest[j]=inn;play[play.indexOf(inn)]=y}
  });
  return{play,rest};
}
function draw(ids,opt){
  opt=opt||{};
  const H=pairHist(opt.exclude),HS=pairHist(opt.exclude,'ses'),Dv=derive(),D=Dv.R,mode=opt.mode||ST().mode;
  const ts=TS(),per=2*ts,courts=courtsFor(ids.length,opt.courts),m=courts*per;
  if(!m)return null;
  const rules=ts>1?S.rules:[];
  /* 1) kdo hraje */
  const sel=pickPlayers(ids,m,HS,rules),play=sel.play,rest=sel.rest;
  const rt={};play.forEach(id=>rt[id]=D[id].rating);
  const mk=(a,b)=>touch({id:uid(),a,b,sa:null,sb:null});
  /* Mexicano: pořadí podle dnešních bodů (při shodě podle ratingu); na kurtu 1 hrají čtyři nejlepší.
     Padel: 1. + 3. proti 2. + 4. Squash: 1. proti 2., 3. proti 4. … V prvním kole rozhoduje rating. */
  if(mode==='mex'){
    const rank=play.slice().sort((x,y)=>Dv.SS[y].pts-Dv.SS[x].pts||rt[y]-rt[x]),matches=[];
    for(let i=0;i<m;i+=per){
      const g=rank.slice(i,i+per);
      matches.push(ts>1?mk([g[0],g[2]],[g[1],g[3]]):mk([g[0]],[g[1]]));
    }
    return{matches,rest};
  }
  const mean=play.reduce((s,id)=>s+rt[id],0)/m;
  /* váhy: [vyrovnanost zápasu, opakování spoluhráče, opakování soupeře, tým blízko průměru (nejlepší+nejslabší)]
     padel (2 na 2): všechny čtyři složky;
     squash (1 na 1): jen vyrovnanost a opakování soupeře – při stejném soupeři vícekrát roste penalizace */
  const WT=ts>1?{bal:[3,6,2,1],str:[10,2,.5,2],rot:[.7,8,5,.3]}:{bal:[2,0,6,0],str:[8,0,1.5,0],rot:[.4,0,10,0]};
  const W=WT[mode]||WT.bal;
  const wb=W[0],wp=W[1],wo=W[2],wt=W[3];
  const sq=x=>x*x;
  /* pravidla dvojic: „vždy spolu“ a „nikdy spolu“ – porušení je tak drahé, že ho losování udělá jen z nouze */
  const PEN=1e5,inPlay={},must={},never={};
  play.forEach(id=>inPlay[id]=1);
  rules.forEach(x=>{
    if(!inPlay[x.a]||!inPlay[x.b])return;
    if(x.t==='not')never[H.k(x.a,x.b)]=1;else{(must[x.a]||(must[x.a]=[])).push(x.b);(must[x.b]||(must[x.b]=[])).push(x.a)}
  });
  const pen=T=>{
    let c=never[H.k(T[0],T[1])]?PEN:0;
    if(must[T[0]]&&must[T[0]].indexOf(T[1])<0)c+=PEN;
    if(must[T[1]]&&must[T[1]].indexOf(T[0])<0)c+=PEN;
    return c;
  };
  function cost(a){
    let c=0;
    for(let i=0;i<m;i+=per){
      const A=a.slice(i,i+ts),B=a.slice(i+ts,i+per);
      let sa=0,sb=0;for(const x of A)sa+=rt[x];for(const y of B)sb+=rt[y];sa/=ts;sb/=ts;
      c+=wb*sq((sa-sb)/100);
      if(ts>1){
        c+=wt*(sq((sa-mean)/100)+sq((sb-mean)/100));
        c+=wp*(sq(H.P[H.k(A[0],A[1])]||0)+sq(H.P[H.k(B[0],B[1])]||0));
        c+=pen(A)+pen(B);
      }
      for(const x of A)for(const y of B)c+=wo*sq(H.O[H.k(x,y)]||0);
    }
    return c;
  }
  /* 2) kdo s kým: náhodné restarty + vylepšování výměnami hráčů */
  let best=null,bc=Infinity;
  for(let r=0;r<30;r++){
    const a=play.slice();
    for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));const t=a[i];a[i]=a[j];a[j]=t}
    let c=cost(a);
    for(let s=0;s<1500;s++){
      const i=Math.floor(Math.random()*m),j=Math.floor(Math.random()*m);
      if(i===j)continue;
      let t=a[i];a[i]=a[j];a[j]=t;
      const c2=cost(a);
      if(c2<=c)c=c2;else{t=a[i];a[i]=a[j];a[j]=t}
    }
    if(c<bc){bc=c;best=a.slice()}
  }
  const matches=[];
  for(let i=0;i<m;i+=per){
    const byR=(x,y)=>rt[y]-rt[x];
    matches.push(mk(best.slice(i,i+ts).sort(byR),best.slice(i+ts,i+per).sort(byR)));
  }
  const tot=mm=>mm.a.concat(mm.b).reduce((s,id)=>s+rt[id],0);
  matches.sort((x,y)=>tot(y)-tot(x));   /* kurt 1 = nejsilnější hráči */
  return{matches,rest};
}
