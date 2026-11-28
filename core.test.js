'use strict';
/* Testy výpočtů z core.js. Spuštění: node --test   (stačí Node.js 20+, nic se neinstaluje) */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

/* core.js je obyčejný skript pro prohlížeč – načte se do izolovaného prostředí */
function load(){
  const ctx=vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'core.js'),'utf8'),ctx);
  return vm.runInContext('({sanitize,mergeData,derive,draw,pairHist,rankRows,playerLog,ensureSession,newSession,defaults,touch,get S(){return S},set S(x){S=x}})',ctx);
}
const plain=x=>JSON.parse(JSON.stringify(x));
/* připraví stav s n hráči (rating 1200, 1150, …) a jedním dnem */
function setup(n,sport){
  const c=load(),s=c.defaults();
  s.sport=sport||'padel';
  for(let i=0;i<n;i++)s.players.push({id:'p'+i,name:'Hráč '+i,r0:1200-i*50,r0s:1200-i*50,on:true,on2:true,arch:false,u:1});
  c.S=s;c.ensureSession();
  return c;
}
const ids=c=>plain(c.S.players.map(p=>p.id));
let seq=0;
function addRound(c,list,opt){
  const res=c.draw(list,opt);
  const rd={id:'r'+(++seq),sid:c.S.cur,ts:seq,matches:res.matches,rest:res.rest,u:seq};
  c.S.rounds.push(rd);return rd;
}
const score=(m,sa,sb)=>{m.sa=sa;m.sb=sb};

test('losování: každý hráč je v kole právě jednou',()=>{
  const c=setup(10),rd=addRound(c,ids(c));
  assert.equal(rd.matches.length,2);
  assert.equal(rd.rest.length,2);
  const all=rd.rest.concat(...rd.matches.map(m=>m.a.concat(m.b))).sort();
  assert.deepEqual(plain(all),ids(c).sort());
});

test('losování: squash je jeden na jednoho',()=>{
  const c=setup(5,'squash'),rd=addRound(c,ids(c));
  assert.equal(rd.matches.length,2);
  assert.ok(rd.matches.every(m=>m.a.length===1&&m.b.length===1));
  assert.equal(rd.rest.length,1);
});

test('losování: málo hráčů vrátí null',()=>{
  const c=setup(3);
  assert.equal(c.draw(ids(c)),null);
});

test('pauzy: nikdo nepauzuje dvakrát po sobě',()=>{
  const c=setup(10);let prev=[];
  for(let i=0;i<10;i++){
    const rd=addRound(c,ids(c));
    assert.ok(!rd.rest.some(id=>prev.indexOf(id)>=0),'kolo '+(i+1));
    prev=plain(rd.rest);
  }
});

test('pauzy: kdo přijde později, nehraje bez pauzy, dokud ostatní nedožene',()=>{
  const c=setup(10),first=ids(c).slice(0,9);
  for(let i=0;i<6;i++)addRound(c,first);          /* 9 hráčů, v každém kole 1 pauzuje */
  let rests=0;
  for(let i=0;i<10;i++)if(addRound(c,ids(c)).rest.indexOf('p9')>=0)rests++;   /* přišel desátý, pauzují 2 */
  assert.ok(rests>=1&&rests<=3,'pozdní příchozí pauzoval '+rests+'× z 10 kol (spravedlivé jsou 2)');
});

test('rating: vítěz získá, poražený ztratí, oprava výsledku vše přepočítá',()=>{
  const c=setup(4),rd=addRound(c,ids(c)),m=rd.matches[0];
  score(m,6,2);
  let D=c.derive();
  m.a.forEach(id=>assert.ok(D.R[id].rating>c.S.players.find(p=>p.id===id).r0));
  m.b.forEach(id=>assert.ok(D.R[id].rating<c.S.players.find(p=>p.id===id).r0));
  assert.equal(D.R[m.a[0]].w,1);assert.equal(D.R[m.b[0]].l,1);
  assert.equal(D.R[m.a[0]].pts,3);
  score(m,2,6);
  D=c.derive();
  assert.equal(D.R[m.a[0]].w,0);assert.equal(D.R[m.a[0]].l,1);
  m.b.forEach(id=>assert.ok(D.R[id].rating>c.S.players.find(p=>p.id===id).r0));
});

test('soupeři a spoluhráči: počítají se jen zápasy s výsledkem',()=>{
  const c=setup(8),rd=addRound(c,ids(c)),m=rd.matches[0],m2=rd.matches[1];
  score(m,6,3);                                            /* druhý zápas zůstane bez výsledku */
  const H=c.pairHist(null,'ses');
  assert.equal(H.O[H.k(m.a[0],m.b[0])],1);
  assert.equal(H.P[H.k(m.a[0],m.a[1])],1);
  assert.equal(H.O[H.k(m2.a[0],m2.b[0])]||0,0);
  assert.equal(H.P[H.k(m2.a[0],m2.a[1])]||0,0);
  const sum=o=>Object.values(o).reduce((s,v)=>s+v,0);
  assert.equal(sum(H.O),4);                                /* jeden zápas 2 na 2 = 4 dvojice soupeřů */
  assert.equal(sum(H.P),2);
});

test('rating: padel a squash se počítají odděleně',()=>{
  const c=setup(4),rd=addRound(c,ids(c));
  score(rd.matches[0],6,0);
  assert.equal(c.derive('padel').R.p0.g,1);
  assert.equal(c.derive('squash').R.p0.g,0);
  assert.equal(c.derive('squash').R.p0.rating,1200);
});

test('pravidla dvojic: „vždy spolu“ a „nikdy spolu“ se dodržují',()=>{
  const c=setup(8);
  c.S.rules=[{id:'x1',a:'p0',b:'p1',t:'with',u:1},{id:'x2',a:'p2',b:'p3',t:'not',u:1}];
  for(let i=0;i<15;i++){
    const rd=addRound(c,ids(c));
    const teams=[].concat(...rd.matches.map(m=>[plain(m.a),plain(m.b)]));
    assert.ok(teams.some(t=>t.indexOf('p0')>=0&&t.indexOf('p1')>=0),'p0 a p1 mají být spolu');
    assert.ok(!teams.some(t=>t.indexOf('p2')>=0&&t.indexOf('p3')>=0),'p2 a p3 nemají být spolu');
  }
});

test('pravidla dvojic: stálá dvojice hraje nebo pauzuje společně',()=>{
  const c=setup(10);
  c.S.rules=[{id:'x1',a:'p0',b:'p1',t:'with',u:1}];
  for(let i=0;i<12;i++){
    const rd=addRound(c,ids(c));
    assert.equal(rd.rest.indexOf('p0')>=0,rd.rest.indexOf('p1')>=0,'kolo '+(i+1));
  }
});

test('Mexicano: losuje podle dnešních bodů, 1. + 3. proti 2. + 4.',()=>{
  const c=setup(8);
  /* první kolo podle ratingu: p0..p3 na kurtu 1 */
  let rd=addRound(c,ids(c),{mode:'mex'});
  assert.deepEqual(plain(rd.matches[0]).a,['p0','p2']);
  assert.deepEqual(plain(rd.matches[0]).b,['p1','p3']);
  assert.deepEqual(plain(rd.matches[1]).a,['p4','p6']);
  /* na kurtu 2 vyhrají p5 + p7, na kurtu 1 p1 + p3 → ti čtyři mají 3 body a jdou na kurt 1 */
  score(rd.matches[0],2,6);score(rd.matches[1],1,6);
  rd=addRound(c,ids(c),{mode:'mex'});
  const top=plain(rd.matches[0]);
  assert.deepEqual(top.a.concat(top.b).sort(),['p1','p3','p5','p7']);
});

test('žebříček: hráči s málo zápasy jsou u úspěšnosti až za ostatními',()=>{
  const c=load();
  const rows=[{id:'a',g:1,w:1,d:0,l:0,pts:3,rating:1000},{id:'b',g:6,w:4,d:0,l:2,pts:12,rating:1000},{id:'c',g:6,w:2,d:0,l:4,pts:6,rating:1000}];
  assert.deepEqual(plain(c.rankRows(rows,'wr',5)).map(x=>x.id),['b','c','a']);
  assert.deepEqual(plain(c.rankRows(rows,'avg',5)).map(x=>x.id),['b','c','a']);
  assert.deepEqual(plain(c.rankRows(rows,'pts',5)).map(x=>x.id),['b','c','a']);
  assert.deepEqual(plain(c.rankRows(rows,'wr',0)).map(x=>x.id),['a','b','c']);
});

test('historie zápasů hráče',()=>{
  const c=setup(4),rd=addRound(c,ids(c)),m=rd.matches[0];
  score(m,6,3);
  const log=plain(c.playerLog(m.b[0],c.derive()));
  assert.equal(log.length,1);
  assert.equal(log[0].gf,3);assert.equal(log[0].ga,6);assert.equal(log[0].res,0);
  assert.ok(log[0].delta<0);
  assert.deepEqual(log[0].partner,[plain(m.b)[1]]);
});

test('kontrola dat: poškozená záloha aplikaci nerozbije',()=>{
  const c=load();
  const s=plain(c.sanitize({
    players:[{id:'a',name:'A',r0:1000},{id:'b',name:'B'},{id:'c',name:'C'},{id:'d',name:'D'},{id:'"><img>',name:'X'},null,{id:'a',name:'duplicitní'}],
    sessions:[{id:'s1',name:'Večer 1. 1. 2026',date:'2026-01-01'},{id:'bad id'}],
    rounds:[
      {id:'r1',sid:'s1',matches:[{id:'m1',a:['a','b'],b:['c','d'],sa:'6',sb:-3},{id:'m2',a:['a','zmizel'],b:['c','d']}],rest:['a','neexistuje']},
      {id:'r2',sid:'jiny',matches:[{id:'m3',a:['a','b'],b:['c','d']}]},
      {id:'r3',sid:'s1',matches:'nesmysl'}],
    set:{k:'abc',win:-5,mode:'neznamy'},cur:'s1',del:'x'}));
  assert.deepEqual(s.players.map(p=>p.id),['a','b','c','d']);
  assert.equal(s.sessions.length,1);
  assert.equal(s.sessions[0].name,'Den 1. 1. 2026');
  assert.equal(s.sessions[0].sport,'padel');
  assert.equal(s.rounds.length,1);
  assert.equal(s.rounds[0].matches.length,1);              /* zápas s neexistujícím hráčem zmizel */
  assert.equal(s.rounds[0].matches[0].sa,6);
  assert.equal(s.rounds[0].matches[0].sb,0);
  assert.deepEqual(s.rounds[0].rest,[]);                   /* „a“ už hraje, druhý neexistuje */
  assert.equal(s.set.k,24);assert.equal(s.set.win,3);assert.equal(s.set.mode,'bal');
  assert.equal(c.sanitize(null).players.length,0);
  assert.equal(c.sanitize('text').players.length,0);
});

test('slučování: výsledky zapsané na dvou telefonech se zachovají oba',()=>{
  const c=setup(8),rd=addRound(c,ids(c));
  const base=plain(c.S),A=plain(base),B=plain(base);
  const t=Date.now();
  A.rounds[0].matches[0].sa=6;A.rounds[0].matches[0].sb=4;A.rounds[0].matches[0].u=t+100;A.rounds[0].u=t+100;
  B.rounds[0].matches[1].sa=3;B.rounds[0].matches[1].sb=6;B.rounds[0].matches[1].u=t+200;B.rounds[0].u=t+200;
  for(const M of [plain(c.mergeData(A,B)),plain(c.mergeData(B,A))]){
    assert.equal(M.rounds.length,1);
    assert.equal(M.rounds[0].matches.find(m=>m.id===rd.matches[0].id).sa,6);
    assert.equal(M.rounds[0].matches.find(m=>m.id===rd.matches[1].id).sb,6);
  }
});

test('slučování: u téhož zápasu platí novější úprava, nová kola a hráči se doplní',()=>{
  const c=setup(4);addRound(c,ids(c));
  const base=plain(c.S),A=plain(base),B=plain(base);
  const t=Date.now();
  A.rounds[0].matches[0].sa=6;A.rounds[0].matches[0].sb=0;A.rounds[0].matches[0].u=t+100;
  B.rounds[0].matches[0].sa=6;B.rounds[0].matches[0].sb=4;B.rounds[0].matches[0].u=t+300;
  B.players.push({id:'novy',name:'Nový',r0:1000,r0s:1000,on:true,on2:false,arch:false,u:300});
  B.rounds.push({id:'rB',sid:B.cur,ts:999999,u:300,rest:[],matches:[{id:'mB',a:['p0','p1'],b:['p2','p3'],sa:null,sb:null,u:300}]});
  const M=plain(c.mergeData(A,B));
  assert.equal(M.rounds[0].matches[0].sb,4);
  assert.equal(M.rounds.length,2);
  assert.ok(M.players.some(p=>p.id==='novy'));
});

test('slučování: smazané kolo se nevrátí, ale později upravené přežije',()=>{
  const c=setup(4);const rd=addRound(c,ids(c));
  const base=plain(c.S),A=plain(base),B=plain(base);
  A.rounds=[];A.del[rd.id]=Date.now();
  assert.equal(plain(c.mergeData(A,B)).rounds.length,0);
  assert.equal(plain(c.mergeData(B,A)).rounds.length,0);
  B.rounds[0].u=Date.now()+5000;                           /* na druhém telefonu upraveno až po smazání */
  assert.equal(plain(c.mergeData(A,B)).rounds.length,1);
});

test('slučování: hráč smazaný na jednom telefonu, který na druhém hrál, zůstane',()=>{
  const c=setup(5);
  const base=plain(c.S),A=plain(base),B=plain(base);
  A.players=A.players.filter(p=>p.id!=='p4');A.del.p4=Date.now();
  B.rounds.push({id:'rB',sid:B.cur,ts:5,u:5,rest:[],matches:[{id:'mB',a:['p0','p4'],b:['p2','p3'],sa:6,sb:1,u:5}]});
  const M=plain(c.mergeData(A,B));
  assert.ok(M.players.some(p=>p.id==='p4'));
  assert.equal(M.rounds[0].matches.length,1);
  /* bez odehraného kola smazání platí */
  B.rounds=[];
  assert.ok(!plain(c.mergeData(A,B)).players.some(p=>p.id==='p4'));
});

test('slučování: data ze starší verze (bez časů změn) se sloučí beze ztrát',()=>{
  const c=load();
  const old={v:2,players:[{id:'a',name:'A',r0:1000},{id:'b',name:'B',r0:1000},{id:'c',name:'C',r0:1000},{id:'d',name:'D',r0:1000}],
    sessions:[{id:'s1',name:'Den',date:'2026-01-01'}],cur:'s1',
    rounds:[{id:'r1',sid:'s1',ts:1,rest:[],matches:[{id:'m1',a:['a','b'],b:['c','d'],sa:6,sb:2}]}]};
  const M=plain(c.mergeData(old,old));
  assert.equal(M.players.length,4);
  assert.equal(M.rounds[0].matches[0].sa,6);
  assert.equal(M.cur,'s1');
});
