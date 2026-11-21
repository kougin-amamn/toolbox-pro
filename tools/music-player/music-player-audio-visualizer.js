/* Standalone canvas renderer; audio graph and controls stay in music-player.html. */
(function(root){
'use strict';
const labels=['スペクトラム','波形','円形','セグメント','円形ライン','波紋'];
const heatColor=v=>`hsl(${240-Math.max(0,Math.min(1,v))*240} 100% 55%)`;
function render(canvas,analyser,mode,density=1){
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
  const gradient=ctx.createLinearGradient(0,h,0,0);
  for(const [p,v] of [[0,0],[.25,.25],[.5,.5],[.75,.75],[1,1]])gradient.addColorStop(p,heatColor(v));
  ctx.strokeStyle=gradient;ctx.beginPath();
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
  ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.lineWidth=2*dpr;ctx.strokeStyle='#8be6e7';ctx.stroke();return;
 }
 if(mode===5){
  const energy=data.reduce((sum,v)=>sum+v,0)/(data.length*255),cx=w/2,cy=h/2,maxR=Math.min(w,h)*.46;
  const now=performance.now()*.00025;
  for(let i=0;i<5;i++){const phase=(now-i*.2+5)%1,r=maxR*phase;ctx.beginPath();ctx.arc(cx,cy,Math.max(1,r),0,Math.PI*2);ctx.strokeStyle=heatColor(Math.min(1,energy*1.8+phase*.35));ctx.globalAlpha=(1-phase)*(.15+energy*.8);ctx.lineWidth=(1+energy*4)*dpr;ctx.stroke();}
  ctx.globalAlpha=1;return;
 }
 if(mode===2){
  const radius=Math.min(w,h)*.24,cx=w/2,cy=h/2;ctx.lineWidth=Math.max(1.5*dpr,Math.min(7*dpr,Math.PI*2*radius/count*.68));
  for(let i=0;i<count;i++){const a=i/count*Math.PI*2-Math.PI/2,v=data[Math.min(data.length-1,Math.floor(Math.pow(i/count,1.7)*data.length*.8))]/255,outer=radius+v*Math.min(w,h)*.21;ctx.strokeStyle=heatColor(v);ctx.beginPath();ctx.moveTo(cx+Math.cos(a)*radius,cy+Math.sin(a)*radius);ctx.lineTo(cx+Math.cos(a)*outer,cy+Math.sin(a)*outer);ctx.stroke()}return;
 }
 const bw=w/count;
 if(mode===3){
  const step=Math.max(5*dpr,Math.round(h/([17,28,40][density]||28))),gap=Math.max(dpr,Math.round(step*.25));
  for(let i=0;i<count;i++){const index=Math.min(data.length-1,Math.floor(Math.pow(i/count,1.7)*data.length*.8)),v=data[index]/255,levels=Math.round(v*h/step*.95);for(let j=0;j<levels;j++){const y=h-(j+1)*step;ctx.fillStyle=heatColor((j+1)*step/h);ctx.fillRect(i*bw+Math.max(dpr,bw*.1),y,Math.max(dpr,bw-Math.max(2*dpr,bw*.2)),step-gap)}}return;
 }
 for(let i=0;i<count;i++){const index=Math.min(data.length-1,Math.floor(Math.pow(i/count,1.7)*data.length*.8)),v=data[index]/255,bh=Math.max(2*dpr,v*h*.85);ctx.fillStyle=heatColor(v);ctx.fillRect(i*bw,h-bh,Math.max(1,bw-2*dpr),bh)}
}
root.MusicVisualizer=Object.freeze({labels,render});
})(window);
