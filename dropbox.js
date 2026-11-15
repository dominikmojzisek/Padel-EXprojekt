'use strict';
/* =====================================================================
   dropbox.js – synchronizace dat přes Dropbox.
   OAuth PKCE – bez tajného klíče; aplikace v Dropboxu má mít typ „App folder“.
   Synchronizace = stáhnout zálohu, sloučit ji s daty v telefonu (mergeData v core.js)
   a výsledek nahrát zpět. Dva telefony si tak navzájem nepřepisují výsledky.
   ===================================================================== */
const DBX_LS='padel_dbx',DBX_FILE='/padel-data.json',DBX_TOKEN='https://api.dropboxapi.com/oauth2/token';
const dbx=()=>{try{return JSON.parse(localStorage.getItem(DBX_LS))||{}}catch(e){return{}}};
const dbxSet=o=>localStorage.setItem(DBX_LS,JSON.stringify(Object.assign(dbx(),o)));
const dbxOn=()=>!!dbx().refresh;
const dbxRedirect=()=>location.origin+location.pathname;
const b64u=buf=>btoa(String.fromCharCode.apply(null,new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const fmtTs=ms=>ms?new Date(ms).toLocaleString('cs-CZ'):'neznámo';
let dbxBusy=false;

ACT.dbx=()=>{
  const c=dbx();
  let h='<h2>☁️ Synchronizace přes Dropbox</h2>';
  if(!dbxOn()){
    h+=`<p class="mut"><small><b>Jednorázové nastavení:</b><br>1. Na dropbox.com/developers/apps vytvoř aplikaci (Scoped access → <b>App folder</b>).<br>2. V záložce Permissions zapni <b>files.content.write</b> a <b>files.content.read</b>.<br>3. V záložce Settings přidej do <b>Redirect URIs</b> přesně tuto adresu:</small></p>
    <input readonly value="${esc(dbxRedirect())}" onclick="this.select()" aria-label="Adresa pro Redirect URIs">
    <p class="mut"><small>4. Zkopíruj <b>App key</b> (tajný „App secret“ nepotřebuješ) a vlož ho sem:</small></p>
    <input id="dk" placeholder="App key" aria-label="App key" value="${esc(c.key||'')}" autocapitalize="off" autocorrect="off">
    <button class="btn" data-act="dbxConnect">Připojit Dropbox</button>
    <div class="tb"></div><p class="mut"><small>Máš kód připojení od spoluhráče?</small></p>
    <button class="btn ghost" data-act="dbxPaste">🔑 Vložit kód připojení</button>`;
  }else{
    h+=`<p class="ok">✔ Dropbox je připojen</p><p class="mut"><small>Data se slučují automaticky při spuštění aplikace a po každém dokončeném kole.<br>Soubor: Aplikace/…/padel-data.json (ve složce aplikace na Dropboxu)<br>Poslední synchronizace z tohoto telefonu: ${fmtTs(c.last)}<br>Poslední změna dat v tomto telefonu: ${fmtTs(S.mod)}</small></p>
    <button class="btn" data-act="dbxSync">🔄 Synchronizovat teď</button>
    <button class="btn ghost" data-act="dbxShare">🔑 Kód připojení pro spoluhráče</button>
    <details class="mt"><summary class="mut">Další možnosti</summary>
    <p class="mut"><small>Tyto dvě volby nic neslučují – jedna strana přepíše druhou. Hodí se, když chceš po chybě vrátit starší stav.</small></p>
    <button class="btn ghost" data-act="dbxDown">⬇️ Nahradit data v telefonu zálohou z Dropboxu</button>
    <button class="btn ghost" data-act="dbxUp">⬆️ Přepsat zálohu na Dropboxu daty z telefonu</button>
    <button class="btn ghost" data-act="dbxOff">Odpojit Dropbox</button></details>`;
  }
  modal(h+'<button class="btn ghost" data-act="closeModal">Zavřít</button>');
};
ACT.dbxConnect=async()=>{
  const key=$('#dk').value.trim();
  if(!key){toast('Vyplň App key');return}
  if(!(window.crypto&&crypto.subtle)){toast('Potřeba HTTPS adresa (např. GitHub Pages)');return}
  const ver=b64u(crypto.getRandomValues(new Uint8Array(48)));
  const chal=b64u(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ver)));
  dbxSet({key,ver});
  location.href='https://www.dropbox.com/oauth2/authorize?'+new URLSearchParams({client_id:key,response_type:'code',code_challenge:chal,code_challenge_method:'S256',token_access_type:'offline',redirect_uri:dbxRedirect()});
};
/* po návratu z Dropboxu vymění kód za trvalý token */
async function dbxReturn(){
  const q=new URLSearchParams(location.search);
  if(!q.has('code')&&!q.has('error'))return false;
  const code=q.get('code'),c=dbx();
  history.replaceState(null,'',location.pathname);
  if(!code||!c.ver){if(q.has('error'))toast('Připojení Dropboxu bylo zrušeno');return false}
  try{
    const r=await fetch(DBX_TOKEN,{method:'POST',body:new URLSearchParams({code,grant_type:'authorization_code',client_id:c.key,code_verifier:c.ver,redirect_uri:dbxRedirect()})});
    const j=await r.json();
    if(!j.refresh_token)throw new Error(j.error_description||j.error||'bez odpovědi');
    dbxSet({refresh:j.refresh_token,ver:null,access:j.access_token,exp:Date.now()+(j.expires_in-60)*1000});
    toast('Dropbox připojen ✔');return true;
  }catch(e){toast('Připojení se nezdařilo: '+e.message);return false}
}
async function dbxToken(){
  const c=dbx();
  if(!c.refresh)throw new Error('Dropbox není připojen');
  if(c.access&&c.exp>Date.now())return c.access;
  const r=await fetch(DBX_TOKEN,{method:'POST',body:new URLSearchParams({grant_type:'refresh_token',refresh_token:c.refresh,client_id:c.key})});
  const j=await r.json();
  if(!j.access_token)throw new Error('přihlášení vypršelo, připoj Dropbox znovu');
  dbxSet({access:j.access_token,exp:Date.now()+(j.expires_in-60)*1000});
  return j.access_token;
}
async function dbxGet(){   /* vrací data ze zálohy, nebo null když ještě neexistuje */
  const t=await dbxToken();
  const r=await fetch('https://content.dropboxapi.com/2/files/download',{method:'POST',headers:{Authorization:'Bearer '+t,'Dropbox-API-Arg':JSON.stringify({path:DBX_FILE})}});
  if(r.status===409)return null;
  if(!r.ok)throw new Error('chyba '+r.status);
  return JSON.parse(await r.text());
}
async function dbxPut(){
  const t=await dbxToken();
  const r=await fetch('https://content.dropboxapi.com/2/files/upload',{method:'POST',headers:{Authorization:'Bearer '+t,'Content-Type':'application/octet-stream','Dropbox-API-Arg':JSON.stringify({path:DBX_FILE,mode:'overwrite',mute:true})},body:JSON.stringify(S)});
  if(!r.ok)throw new Error('chyba '+r.status);
  dbxSet({last:Date.now()});
}
/* Stáhne zálohu, sloučí ji s daty v telefonu a výsledek nahraje. Vrací true, když se data v telefonu změnila. */
async function dbxSync(){
  if(dbxBusy)return false;
  dbxBusy=true;
  try{
    const rem=await dbxGet();
    let changed=false;
    if(rem){
      /* slučuje se až po stažení a s aktuálním S – co uživatel mezitím zapsal, se neztratí */
      const before=dataSig(S),merged=mergeData(S,rem);
      changed=dataSig(merged)!==before;
      if(changed){S=merged;ensureSession();save(true);softRender()}
      if(!changed&&dataSig(sanitize(rem))===before)return false;   /* na Dropboxu je totéž, není co nahrávat */
    }
    await dbxPut();
    return changed;
  }finally{dbxBusy=false}
}
/* tichá synchronizace na pozadí (po dokončeném kole a při spuštění) */
function dbxAuto(){
  if(!dbxOn()||navigator.onLine===false)return;
  dbxSync().then(ch=>{if(ch)toast('Načteny změny z Dropboxu')},()=>toast('Synchronizace s Dropboxem se nezdařila – zkus ji později ručně'));
}
ACT.dbxSync=async()=>{
  if(dbxBusy){toast('Synchronizace už běží…');return}
  try{
    toast('Synchronizuji…');
    const ch=await dbxSync();
    toast(ch?'Synchronizováno ✔ – načteny změny z Dropboxu':'Synchronizováno ✔');ACT.dbx();
  }catch(e){toast('Dropbox: '+e.message)}
};
ACT.dbxUp=async()=>{
  if(!confirm('Přepsat zálohu na Dropboxu daty z tohoto telefonu? Co na Dropboxu je navíc, zmizí.'))return;
  try{toast('Nahrávám…');await dbxPut();toast('Nahráno na Dropbox ✔');ACT.dbx()}
  catch(e){toast('Dropbox: '+e.message)}
};
ACT.dbxDown=async()=>{
  try{
    toast('Stahuji…');
    const rem=await dbxGet();
    if(!rem){toast('Na Dropboxu zatím není žádná záloha');return}
    if(!confirm('Nahradit data v tomto telefonu zálohou z Dropboxu?\nZáloha: '+(rem.players||[]).length+' hráčů, '+(rem.rounds||[]).length+' kol, změněno '+fmtTs(rem.mod)+'.\nTento telefon: změněno '+fmtTs(S.mod)+'.'))return;
    applyData(rem);closeModal();toast('Data načtena z Dropboxu');
  }catch(e){toast('Dropbox: '+e.message)}
};
ACT.dbxOff=()=>{if(!confirm('Odpojit Dropbox od tohoto telefonu? Záloha na Dropboxu zůstane.'))return;localStorage.removeItem(DBX_LS);ACT.dbx()};
ACT.dbxShare=()=>{
  const c=dbx();
  modal(`<h2>🔑 Kód připojení</h2>
  <p class="mut"><small><b>Pozor, kód funguje jako heslo.</b> Kdo ho vloží do své aplikace, může trvale číst a přepisovat zálohu na tvém Dropboxu (jen ve složce této aplikace, ne jiné soubory). Posílej ho jen lidem, kterým věříš, a nejlépe soukromou zprávou.<br><br>Přístup nejde odebrat jednomu člověku. Zrušíš ho jen všem najednou: v Dropboxu v Nastavení → Zabezpečení → Propojené aplikace aplikaci odpoj, znovu ji připoj a rozešli nový kód.</small></p>
  <textarea id="ta" rows="4" readonly aria-label="Kód připojení">${esc(btoa(JSON.stringify({key:c.key,refresh:c.refresh})))}</textarea>
  <button class="btn" data-act="copyTxt">📋 Kopírovat</button><button class="btn ghost" data-act="dbx">Zpět</button>`);
};
ACT.dbxPaste=()=>{
  modal(`<h2>🔑 Vložit kód připojení</h2><textarea id="dcode" rows="4" placeholder="Sem vlož kód" aria-label="Kód připojení"></textarea>
  <button class="btn" data-act="dbxPasteOk">Připojit</button><button class="btn ghost" data-act="dbx">Zpět</button>`);
};
ACT.dbxPasteOk=()=>{
  try{
    const j=JSON.parse(atob($('#dcode').value.trim()));
    if(typeof j.key!=='string'||typeof j.refresh!=='string'||!j.key||!j.refresh)throw 0;
    dbxSet({key:j.key,refresh:j.refresh,access:null,exp:0,ver:null});
    toast('Dropbox připojen ✔');ACT.dbx();dbxAuto();
  }catch(e){toast('Kód není platný')}
};
/* volá se při spuštění aplikace */
function dbxStart(){
  dbxReturn().then(ok=>{
    if(ok){UI.tab='more';render();ACT.dbx()}
    dbxAuto();
  });
}
