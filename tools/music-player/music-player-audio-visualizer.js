/* Standalone canvas renderer; audio graph and controls stay in music-player.html. */
(function(root){
'use strict';
const labels=['スペクトラム','波形','円形','セグメント','円形ライン','ラインスペクトラム'];
const paletteNames=['ヒート','サクラ','コーラル','アンバー','セージ','アクア','ラベンダー','ブルー'];
const paletteColors=['','#e58bad','#e99179','#e9b75d','#89c58c','#6dc7d1','#ab91e0','#789ee3'];
const heatColor=v=>`hsl(${240-Math.max(0,Math.min(1,v))*240} 80% 60%)`;
// A gradient always runs from cool blue at the base to warm red at the peak.
const heatGradient=(ctx,x0,y0,x1,y1)=>{const g=ctx.createLinearGradient(x0,y0,x1,y1);for(const [p,c] of [[0,'#5279d6'],[.28,'#5eb9d3'],[.52,'#8fcf91'],[.73,'#f0bd69'],[1,'#ed686a']])g.addColorStop(p,c);return g};
const color=(v,palette)=>palette===0?heatColor(v):paletteColors[Math.max(1,Math.min(7,palette))];
function render(canvas,analyser,mode,density=1,palette=0){
 const rect=canvas.getBoundingClientRect();if(rect.width<1||rect.height<1)return;
 const dpr=Math.min(window.devicePixelRatio||1,2),w=Math.round(rect.width*dpr),h=Math.round(rect.height*dpr);
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
 const ctx=canvas.getContext('2d');if(!ctx)return;
 ctx.clearRect(0,0,w,h);
 // The chart surface is styled by CSS; keep all modes transparent.
 ctx.lineWidth=Math.max(1.5,dpr*2);
 const data=new Uint8Array(mode===1?analyser.fftSize:analyser.frequencyBinCount);
 if(mode===1){
  analyser.getByteTimeDomainData(data);
  // A continuous heat gradient makes positive and negative waveform peaks legible.
  const gradient=heatGradient(ctx,0,h,0,0);
  ctx.strokeStyle=palette===0?gradient:color(.5,palette);ctx.beginPath();
  for(let x=0;x<w;x++){const y=h/2+(data[Math.floor(x*data.length/w)]-128)/128*h*.43;x?ctx.lineTo(x,y):ctx.moveTo(x,y)}
  ctx.stroke();return;
 }
 analyser.getByteFrequencyData(data);
 const scale=[.55,1,1.5][Math.max(0,Math.min(2,density))]||1;
 const count=(mode===2||mode===4)?Math.round(96*scale):mode===3?Math.max(8,Math.min(72,Math.round(w/(12*dpr)*scale))):Math.round(64*scale);
 if(mode===4){
  const radius=Math.min(w,h)*.23,cx=w/2,cy=h/2;
  const points=[];
  for(let i=0;i<count;i++){const a=i/count*Math.PI*2-Math.PI/2,v=data[Math.min(data.length-1,Math.floor(Math.pow(i/count,1.7)*data.length*.8))]/255;const r=radius+v*Math.min(w,h)*.22;points.push([cx+Math.cos(a)*r,cy+Math.sin(a)*r]);}
  ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.lineWidth=2*dpr;ctx.strokeStyle=palette===0?heatGradient(ctx,0,h,0,0):color(.75,palette);ctx.stroke();ctx.beginPath();ctx.arc(cx,cy,Math.min(w,h)*.07,0,Math.PI*2);ctx.fillStyle=palette===0?heatGradient(ctx,0,h,0,0):color(.5,palette);ctx.globalAlpha=.22;ctx.fill();ctx.globalAlpha=1;ctx.stroke();return;
 }
 if(mode===5){
  // Frequency peaks joined as a polyline, instead of drawing bars.
  const count=Math.round(72*scale);ctx.beginPath();
  for(let i=0;i<count;i++){
   const index=Math.min(data.length-1,Math.floor(Math.pow(i/(count-1),1.7)*data.length*.8));
   const v=data[index]/255,x=(i/(count-1))*(w-4*dpr)+2*dpr,y=h*(.92-v*.8);
   i?ctx.lineTo(x,y):ctx.moveTo(x,y);
  }
  ctx.strokeStyle=palette===0?heatGradient(ctx,0,h,0,0):color(.75,palette);ctx.lineWidth=2.5*dpr;ctx.lineJoin='round';ctx.lineCap='round';ctx.stroke();return;
 }
 if(mode===2){
  const radius=Math.min(w,h)*.24,cx=w/2,cy=h/2;ctx.lineWidth=Math.max(1.5*dpr,Math.min(7*dpr,Math.PI*2*radius/count*.68));
  for(let i=0;i<count;i++){const a=i/count*Math.PI*2-Math.PI/2,v=data[Math.min(data.length-1,Math.floor(Math.pow(i/count,1.7)*data.length*.8))]/255,outer=radius+v*Math.min(w,h)*.21;ctx.strokeStyle=palette===0?heatGradient(ctx,cx+Math.cos(a)*radius,cy+Math.sin(a)*radius,cx+Math.cos(a)*Math.max(outer,radius+1),cy+Math.sin(a)*Math.max(outer,radius+1)):color(v,palette);ctx.beginPath();ctx.moveTo(cx+Math.cos(a)*radius,cy+Math.sin(a)*radius);ctx.lineTo(cx+Math.cos(a)*outer,cy+Math.sin(a)*outer);ctx.stroke()}return;
 }
 const bw=w/count;
 if(mode===3){
  const step=Math.max(5*dpr,Math.round(h/([17,28,40][density]||28))),gap=Math.max(dpr,Math.round(step*.25));
  for(let i=0;i<count;i++){const index=Math.min(data.length-1,Math.floor(Math.pow(i/count,1.7)*data.length*.8)),v=data[index]/255,levels=Math.round(v*h/step*.95);for(let j=0;j<levels;j++){const y=h-(j+1)*step;ctx.fillStyle=palette===0?heatColor((j+1)*step/h):color((j+1)*step/h,palette);ctx.fillRect(i*bw+Math.max(dpr,bw*.1),y,Math.max(dpr,bw-Math.max(2*dpr,bw*.2)),step-gap)}}return;
 }
 for(let i=0;i<count;i++){const index=Math.min(data.length-1,Math.floor(Math.pow(i/count,1.7)*data.length*.8)),v=data[index]/255,bh=Math.max(2*dpr,v*h*.85);ctx.fillStyle=palette===0?heatGradient(ctx,0,h,0,h-bh):color(v,palette);ctx.fillRect(i*bw,h-bh,Math.max(1,bw-2*dpr),bh)}
}
root.MusicVisualizer=Object.freeze({labels,paletteNames,paletteColors,render});
})(window);
