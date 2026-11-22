# 拍の解析を測るための試験曲を作る(docs/waterfall-prototype-review.md)。使い方: python3 make-beat-tracks.py → track-96.wav などができる(numpy が要る)
# 3-minute 44.1kHz stereo test tracks: kick + hi-hat pattern at given BPM, with some noise
import numpy as np, wave, sys
def make(path,bpm,sec=180,sr=44100):
    n=sec*sr; t=np.arange(n)/sr; x=np.random.default_rng(1).normal(0,.02,n)
    beat=60/bpm
    for k in range(int(sec/beat)):
        s=int(k*beat*sr); L=int(.15*sr); tt=np.arange(L)/sr
        kick=np.sin(2*np.pi*(60+80*np.exp(-tt*30))*tt)*np.exp(-tt*12)*(1.0 if k%4==0 else .7)
        x[s:s+L]+=kick[:max(0,min(L,n-s))]
        h=int((k+.5)*beat*sr); HL=int(.04*sr)
        if h+HL<n: x[h:h+HL]+=np.random.default_rng(k).normal(0,.25,HL)*np.exp(-np.arange(HL)/sr*80)
    x+=.1*np.sin(2*np.pi*220*t)*(0.5+0.5*np.sin(2*np.pi*t/beat/4))
    x=np.clip(x/np.max(np.abs(x))*.9,-1,1); st=np.stack([x,x],1)
    w=wave.open(path,'wb');w.setnchannels(2);w.setsampwidth(2);w.setframerate(sr);w.writeframes((st*32767).astype('<i2').tobytes());w.close()
for b in [96,128,140,174]: make(f'track-{b}.wav',b)
