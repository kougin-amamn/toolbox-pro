/* Isolated bridge: playback stays in Music Player; only local audio data is analyzed. */
(function(root){
'use strict';
const frame=document.getElementById('waterfallFrame');
const canvas=document.getElementById('visualizerCanvas');
let ready=false,loaded=null,pending=null,pendingTrack=null,active=false,last=0,loadTimer=0;
const send=(action,data={})=>{if(ready&&frame.contentWindow)frame.contentWindow.postMessage({kind:'music-waterfall',action,...data},location.origin)};
function selected(){return visualStyle===MusicVisualizer.labels.length-1&&!document.getElementById('visualizer').hidden}
function syncVisibility(){
 active=selected();
 frame.hidden=!active;canvas.hidden=active;document.getElementById('waterfallStatus').hidden=!active;
 document.getElementById('visualizerPalette').hidden=active||document.getElementById('visualizer').hidden;
 if(active&&!ready)document.getElementById('waterfallStatus').textContent='3D描画を準備中…';
 if(current?.file&&loaded!==current.file)load(current);
 if(active)send('sync',{time:audio.currentTime,playing:!audio.paused});
}
function load(track){
 const file=track?.file||null;
 if(loaded===file)return;
 loaded=file;pending=file;pendingTrack=track||null;
 if(track){track.beatAnalysisStatus=file?'loading':'unavailable';render()}

 document.getElementById('waterfallStatus').textContent=file?'解析中…':'ローカル音源のみ対応';
 if(!file){send('clear');return}
 send('load',{file});
 clearTimeout(loadTimer);loadTimer=setTimeout(()=>{if(active&&pending===file)document.getElementById('waterfallStatus').textContent='解析に時間がかかっています…'},12000);
}
root.addEventListener('message',e=>{
 if(e.origin!==location.origin||e.source!==frame.contentWindow)return;
 const m=e.data;if(m?.kind!=='music-waterfall')return;
 if(m.action==='ready'){ready=true;if(pending)send('load',{file:pending});syncVisibility()}
 if(m.action==='loading')document.getElementById('waterfallStatus').textContent='拍と24帯域を解析中…';
 if(m.action==='analyzed'){clearTimeout(loadTimer);if(pendingTrack){pendingTrack.beatAnalysis={bpm:m.bpm,meter:m.meter,confidence:m.confidence};pendingTrack.beatAnalysisStatus='ready';render();}document.getElementById('waterfallStatus').textContent=
  (Number.isFinite(m.bpm)?m.bpm.toFixed(1)+' BPM':'BPM未確定')+' / '+(m.meter?m.meter+'/4拍子（推定）':'拍子未確定');}
 if(m.action==='error'){clearTimeout(loadTimer);if(pendingTrack){pendingTrack.beatAnalysisStatus='error';render();}document.getElementById('waterfallStatus').textContent='解析失敗：'+String(m.message||'不明なエラー').slice(0,80)}
});
function tick(now){
 requestAnimationFrame(tick);
 if(!active||document.hidden||now-last<40)return;
 last=now;send('sync',{time:audio.currentTime,playing:!audio.paused});
}
requestAnimationFrame(tick);
root.MusicWaterfall={load,syncVisibility};
})(window);
