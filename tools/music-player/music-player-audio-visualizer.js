/* Audio visualizer: shared spectrum data, three styles for bars and circles. */
(function(root){
'use strict';
const labels=['バー形式','棒形式','折れ線形式','円形バー','円形棒','円形折れ線','波形'];
const paletteNames=['ヒート','サクラ','コーラル','アンバー','セージ','アクア','ラベンダー','ブルー'];
const paletteColors=['','#e34e91','#ec7256','#e6a42d','#55b66b','#37b7c6','#9571d6','#5687d8'];
const stops=[[0,'#5279d6'],[.28,'#5eb9d3'],[.52,'#8fcf91'],[.73,'#f0bd69'],[1,'#ed686a']];
const heatColor=t=>{t=Math.max(0,Math.min(1,t));const hue=240-240*t;return 'hsl('+hue+' 80% 60%)'};
const color=(v,p)=>p===0?heatColor(v):paletteColors[Math.max(1,Math.min(7,p))];
function gradient(ctx,x0,y0,x1,y1){const g=ctx.createLinearGradient(x0,y0,x1,y1);for(const [p,c] of stops)g.addColorStop(p,c);return g}
function render(canvas,analyser,mode,density=1,palette=0){
 const rect=canvas.getBoundingClientRect();if(rect.width<1||rect.height<1)return;
 const dpr=Math.min(window.devicePixelRatio||1,2),w=Math.round(rect.width*dpr),h=Math.round(rect.height*dpr);
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
 const ctx=canvas.getContext('2d');if(!ctx)return;ctx.clearRect(0,0,w,h);
 const circular=mode>=3&&mode<=5,segments=mode===0||mode===3,line=mode===2||mode===5;
 const scale=[.55,1,1.5][Math.max(0,Math.min(2,density))]||1;
 if(mode===6){
  const data=new Uint8Array(analyser.fftSize);analyser.getByteTimeDomainData(data);
  ctx.strokeStyle=palette===0?gradient(ctx,0,h,0,0):color(.5,palette);
  ctx.lineWidth=2.5*dpr;ctx.beginPath();
  for(let x=0;x<w;x++){const y=h/2+(data[Math.floor(x*data.length/w)]-128)/128*h*.43;x?ctx.lineTo(x,y):ctx.moveTo(x,y)}
  ctx.stroke();return;
 }
 const data=new Uint8Array(analyser.frequencyBinCount);analyser.getByteFrequencyData(data);
 const count=Math.max(12,Math.round((circular?96:64)*scale));
 const values=Array.from({length:count},(_,i)=>data[Math.min(data.length-1,Math.floor(Math.pow(i/count,1.7)*data.length*.8))]/255);
 if(circular){
  const cx=w/2,cy=h/2,base=Math.min(w,h)*.23,extent=Math.min(w,h)*.22;
  if(line){
   ctx.beginPath();
   values.forEach((v,i)=>{const a=i/count*Math.PI*2-Math.PI/2,r=base+v*extent,x=cx+Math.cos(a)*r,y=cy+Math.sin(a)*r;i?ctx.lineTo(x,y):ctx.moveTo(x,y)});
   ctx.closePath();ctx.lineWidth=2.5*dpr;ctx.strokeStyle=palette===0?gradient(ctx,0,h,0,0):color(.5,palette);ctx.stroke();
  }else{
   const thickness=Math.max(1.5*dpr,Math.min(6*dpr,Math.PI*2*base/count*.7));
   ctx.lineWidth=thickness;
   values.forEach((v,i)=>{
    const a=i/count*Math.PI*2-Math.PI/2,dx=Math.cos(a),dy=Math.sin(a),end=base+v*extent;
    if(segments){
     const step=Math.max(5*dpr,extent/18),gap=Math.max(1*dpr,step*.22);
     for(let r=base;r<end;r+=step){const next=Math.min(end,r+step-gap);ctx.strokeStyle=palette===0?heatColor((r-base)/extent):color(v,palette);ctx.beginPath();ctx.moveTo(cx+dx*r,cy+dy*r);ctx.lineTo(cx+dx*next,cy+dy*next);ctx.stroke()}
    }else{
     ctx.strokeStyle=palette===0?gradient(ctx,cx+dx*base,cy+dy*base,cx+dx*(base+extent),cy+dy*(base+extent)):color(v,palette);
     ctx.beginPath();ctx.moveTo(cx+dx*base,cy+dy*base);ctx.lineTo(cx+dx*end,cy+dy*end);ctx.stroke();
    }
   });
  }
  // Center marker gives the circular modes a clear visual anchor.
  ctx.beginPath();ctx.arc(cx,cy,Math.min(w,h)*.065,0,Math.PI*2);
  ctx.fillStyle=palette===0?gradient(ctx,0,cy+base,0,cy-base):color(.5,palette);
  ctx.globalAlpha=.22;ctx.fill();ctx.globalAlpha=1;ctx.lineWidth=2*dpr;ctx.strokeStyle=color(.5,palette);ctx.stroke();return;
 }
 if(line){
  ctx.beginPath();values.forEach((v,i)=>{const x=(i+.5)/count*w,y=h*(.92-v*.8);i?ctx.lineTo(x,y):ctx.moveTo(x,y)});
  ctx.lineWidth=2.5*dpr;ctx.lineJoin='round';ctx.lineCap='round';
  ctx.strokeStyle=palette===0?gradient(ctx,0,h,0,0):color(.5,palette);ctx.stroke();return;
 }
 const bw=w/count,extent=h*.9,base=h*.95;
 values.forEach((v,i)=>{
  const top=base-v*extent,x=i*bw+Math.max(1,bw*.12),width=Math.max(1,bw*.76);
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
root.MusicVisualizer=Object.freeze({labels,paletteNames,paletteColors,render});
})(window);
