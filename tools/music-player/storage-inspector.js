/* Temporary, read-only IndexedDB inspector. Never exports audio blob contents. */
(function(){
'use strict';
const button=document.getElementById('inspectStorage');
if(!button)return;
button.addEventListener('click',async()=>{
 button.disabled=true;
 try{
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('toolbox-pro-music');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
  const stores=Array.from(db.objectStoreNames);
  const snapshot={database:db.name,version:db.version,exportedAt:new Date().toISOString(),stores:{}};
  try{
   for(const name of stores){
    const records=await new Promise((resolve,reject)=>{
     const tx=db.transaction(name,'readonly'),r=tx.objectStore(name).getAll();
     r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
    });
    snapshot.stores[name]=records.map(record=>{
     if(name==='audio')return {id:record.id,blob:record.blob?{type:record.blob.type,size:record.blob.size,stored:true}:null};
     return record;
    });
   }
  }finally{db.close()}
  const json=JSON.stringify(snapshot,null,2);
  let panel=document.getElementById('storageInspector');
  if(!panel){
   panel=document.createElement('section');panel.id='storageInspector';
   panel.setAttribute('aria-label','IndexedDB保存内容');
   panel.style.cssText='margin:12px 0;padding:12px;border:1px solid var(--glass-border);border-radius:12px;background:var(--glass);';
   panel.innerHTML='<div class="line"><strong>IndexedDB保存内容（読み取り専用）</strong><button class="btn" id="storageExport" type="button">JSON書き出し</button><button class="btn" id="storageClose" type="button">閉じる</button></div><pre id="storageSnapshot" style="max-height:340px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px"></pre>';
   button.closest('.library-add').after(panel);
   panel.querySelector('#storageClose').onclick=()=>panel.remove();
  }
  panel.querySelector('#storageSnapshot').textContent=json;
  panel.querySelector('#storageExport').onclick=()=>{
   const url=URL.createObjectURL(new Blob([json],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download='music-player-indexeddb.json';a.click();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
 }catch(err){alert('保存内容を取得できませんでした: '+err.message)}
 finally{button.disabled=false}
});
})();
