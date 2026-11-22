/* Audio visualizer: shared spectrum data, styles for bars, mirrored bars, circles and the waveform. */
(function(root){
'use strict';
// 種類は名前で区別する(並びを変えても描き方がずれないように)。labels と kinds は同じ並び
const kinds=['segments','bars','mirror','symmetric','line','lineMirror','lineSymmetric','ringSegments','ring','ringLine','wave'];
const labels=['バー形式','棒形式','ミラーバー','上下対称バー','折れ線形式','ミラー折れ線','上下対称折れ線','円形バー','円形棒','円形折れ線','波形'];
const paletteNames=['ヒート','サクラ','コーラル','アンバー','セージ','アクア','ラベンダー','ブルー'];
const paletteColors=['','#e34e91','#ec7256','#e6a42d','#55b66b','#37b7c6','#9571d6','#5687d8'];
const stops=[[0,'#0000ff'],[.25,'#00ffff'],[.5,'#00ff00'],[.75,'#ffff00'],[1,'#ff0000']];
const heatColor=t=>{t=Math.max(0,Math.min(1,t));return 'hsl('+(240-240*t)+' 100% 50%)'};
const color=(v,p)=>p===0?heatColor(v):paletteColors[Math.max(1,Math.min(7,p))];
function gradient(ctx,x0,y0,x1,y1){const g=ctx.createLinearGradient(x0,y0,x1,y1);for(const [p,c] of stops)g.addColorStop(p,c);return g}
function render(canvas,analyser,mode,density=1,palette=0){
 const rect=canvas.getBoundingClientRect();if(rect.width<1||rect.height<1)return;
 const dpr=Math.min(window.devicePixelRatio||1,2),w=Math.round(rect.width*dpr),h=Math.round(rect.height*dpr);
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
 const ctx=canvas.getContext('2d');if(!ctx)return;ctx.clearRect(0,0,w,h);
 const kind=kinds[mode]||'bars',circular=kind.startsWith('ring'),segments=kind==='segments'||kind==='ringSegments',line=kind==='line'||kind==='ringLine';
 const scale=[.55,1,1.5][Math.max(0,Math.min(2,density))]||1;
 if(kind==='wave'){
  const data=new Uint8Array(analyser.fftSize);analyser.getByteTimeDomainData(data);
  ctx.strokeStyle=palette===0?gradient(ctx,0,h,0,0):color(.5,palette);
  ctx.lineWidth=2.5*dpr;ctx.beginPath();
  for(let x=0;x<w;x++){const y=h/2+(data[Math.floor(x*data.length/w)]-128)/128*h*.43;x?ctx.lineTo(x,y):ctx.moveTo(x,y)}
  ctx.stroke();return;
 }
 const data=new Uint8Array(analyser.frequencyBinCount);analyser.getByteFrequencyData(data);
 const count=Math.max(12,Math.round(64*scale));
 const values=Array.from({length:count},(_,i)=>data[Math.min(data.length-1,Math.floor(Math.pow(i/count,1.7)*data.length*.8))]/255);
 if(circular){
  const cx=w/2,cy=h/2,base=Math.min(w,h)*.23,extent=Math.min(w,h)*.22;
  if(line){
   ctx.beginPath();
   values.forEach((v,i)=>{const a=i/count*Math.PI*2-Math.PI/2,r=base+v*extent,x=cx+Math.cos(a)*r,y=cy+Math.sin(a)*r;i?ctx.lineTo(x,y):ctx.moveTo(x,y)});
   ctx.closePath();ctx.lineWidth=2.5*dpr;ctx.strokeStyle=palette===0?gradient(ctx,0,h,0,0):color(.5,palette);ctx.stroke();
  }else{
   const angleStep=Math.PI*2/count,angleGap=Math.min(angleStep*.12,.018);
   const thickness=Math.max(2*dpr,Math.min(12*dpr,Math.PI*2*base/count*.87));
   ctx.lineWidth=thickness;ctx.lineCap='butt';
   values.forEach((v,i)=>{
    const a=i*angleStep-Math.PI/2,start=a-angleStep/2+angleGap/2,end=a+angleStep/2-angleGap/2;
    const maxR=base+v*extent;
    if(segments){
     // Baumkuchen-style concentric ring segments: crisp, separated annular bands.
     const step=Math.max(6*dpr,extent/14),radialGap=Math.max(1.5*dpr,step*.2);
     for(let r=base;r<maxR;r+=step){
      const outer=Math.min(maxR,r+step-radialGap);
      if(outer<=r)continue;
      ctx.beginPath();ctx.arc(cx,cy,outer,start,end);ctx.arc(cx,cy,r,end,start,true);ctx.closePath();
      ctx.fillStyle=palette===0?heatColor((r-base)/extent):color(v,palette);ctx.fill();
     }
    }else{
     // Solid annular sector per frequency bin: continuous baumkuchen slices.
     if(maxR<=base) return;
     ctx.beginPath();ctx.arc(cx,cy,maxR,start,end);ctx.arc(cx,cy,base,end,start,true);ctx.closePath();
     ctx.fillStyle=palette===0?gradient(ctx,0,cy+base+extent,0,cy-base-extent):color(v,palette);
     if(palette===0){
      // Radial color depends on the common radius, not on each bar's amplitude.
      const radial=ctx.createRadialGradient(cx,cy,base,cx,cy,base+extent);
      for(const [p,c] of stops)radial.addColorStop(p,c);
      ctx.fillStyle=radial;
     }
     ctx.fill();
    }
   });
  }
  return;
 }
 if(line){
  ctx.beginPath();values.forEach((v,i)=>{const x=(i+.5)/count*w,y=h*(.92-v*.8);i?ctx.lineTo(x,y):ctx.moveTo(x,y)});
  ctx.lineWidth=2.5*dpr;ctx.lineJoin='round';ctx.lineCap='round';
  ctx.strokeStyle=palette===0?gradient(ctx,0,h,0,0):color(.5,palette);ctx.stroke();return;
 }
 if(kind==='mirror'||kind==='lineMirror'){drawMirror(ctx,values,w,h,dpr,palette,kind==='lineMirror');return}
 if(kind==='symmetric'||kind==='lineSymmetric'){drawSymmetric(ctx,values,w,h,dpr,palette,kind==='lineSymmetric');return}
 const bw=w/count,extent=h*.9,base=h*.95;
 values.forEach((v,i)=>{
  const top=base-v*extent,x=i*bw+Math.max(.5*dpr,bw*.06),width=Math.max(1,bw*.88);
  if(segments){
   const step=Math.max(5*dpr,h/28),gap=Math.max(1*dpr,step*.23);
   for(let y=base-step;y>=top;y-=step){ctx.fillStyle=palette===0?heatColor((base-y)/extent):color(v,palette);ctx.fillRect(x,y,width,step-gap)}
  }else{
   // Heat is anchored to the same vertical coordinates for every bar.
   ctx.fillStyle=palette===0?gradient(ctx,0,base,0,base-extent):color(v,palette);
   ctx.fillRect(x,top,width,Math.max(2*dpr,base-top));
  }
 });
}
/* 線(y0)から、柱か折れ線を dir(-1 は上、1 は下)の向きに、v*extent*scale の長さで描く。
   色は呼ぶ側が fillStyle/strokeStyle に入れる(配色の時は、柱は値ごとの色、折れ線は真ん中の色) */
function drawShape(ctx,values,w,dpr,palette,y0,dir,extent,scale,asLine){
 const count=values.length,bw=w/count;
 if(asLine){
  ctx.beginPath();
  values.forEach((v,i)=>{const x=(i+.5)*bw,y=y0+dir*v*extent*scale;i?ctx.lineTo(x,y):ctx.moveTo(x,y)});
  ctx.lineWidth=2.5*dpr;ctx.lineJoin='round';ctx.lineCap='round';
  if(palette!==0)ctx.strokeStyle=color(.5,palette);
  ctx.stroke();return;
 }
 values.forEach((v,i)=>{
  const length=v*extent*scale;if(length<1)return;
  const x=i*bw+Math.max(.5*dpr,bw*.06),width=Math.max(1,bw*.88);
  if(palette!==0)ctx.fillStyle=color(v,palette);
  ctx.fillRect(x,dir<0?y0-length:y0,width,length);
 });
}
/* ミラーバー・ミラー折れ線(2026-11-22、docs/design/music-player.md の R-15・R-17)。線(上から6割)から上へ描き、
   線の下に7割の長さの映り込みを描いて、透明度60%から下へ消していく。ヒートは線からの距離で色が決まる */
function drawMirror(ctx,values,w,h,dpr,palette,asLine){
 const line=h*.6,extent=h*.55,reflect=.7;
 const heat=(from,to)=>{const g=gradient(ctx,0,from,0,to);ctx.fillStyle=g;ctx.strokeStyle=g};
 // 映り込み: 先に描き、線の下だけを、上ほど4割・下ほど全部消す
 ctx.save();
 if(palette===0)heat(line,line+extent*reflect);
 drawShape(ctx,values,w,dpr,palette,line+1*dpr,1,extent,reflect,asLine);
 ctx.globalCompositeOperation='destination-out';
 const fade=ctx.createLinearGradient(0,line,0,line+extent*reflect);
 fade.addColorStop(0,'rgba(0,0,0,.4)');fade.addColorStop(1,'rgba(0,0,0,1)');
 ctx.fillStyle=fade;ctx.fillRect(0,line,w,h-line);
 ctx.restore();
 // 実体
 if(palette===0)heat(line,line-extent);
 drawShape(ctx,values,w,dpr,palette,line,-1,extent,1,asLine);
 // 線
 ctx.fillStyle='rgba(128,128,128,.35)';ctx.fillRect(0,Math.round(line),w,Math.max(1,dpr));
}
/* 上下対称バー・上下対称折れ線(2026-11-22、R-16・R-17)。中央の線から上下に、同じ長さ・同じ濃さで描く。
   ヒートは中央からの距離で色が決まる(上下で同じ色) */
function drawSymmetric(ctx,values,w,h,dpr,palette,asLine){
 const middle=h/2,extent=h*.46;
 if(palette===0){
  const g=ctx.createLinearGradient(0,middle-extent,0,middle+extent);
  for(const [p,c] of stops){g.addColorStop(.5-p/2,c);g.addColorStop(.5+p/2,c)}
  ctx.fillStyle=g;ctx.strokeStyle=g;
 }
 drawShape(ctx,values,w,dpr,palette,middle,-1,extent,1,asLine);
 drawShape(ctx,values,w,dpr,palette,middle,1,extent,1,asLine);
}
root.MusicVisualizer=Object.freeze({labels,paletteNames,paletteColors,render});
})(window);
