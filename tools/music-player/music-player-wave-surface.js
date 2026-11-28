/* GPU wave equation visualizer. No audio graph changes.
   視点はドラッグで回す(3D の全部で共通、R-33。最初は斜め。three.js を使わないので Music3D.dragAngles) */
(function (root) {
  'use strict';
  const RINGS = 8; // 六角形の数(シェーダーの rings[8] と同じ)
  let host,
    status,
    canvas,
    gl,
    step,
    draw,
    targets = [],
    index = 0,
    observer,
    raf = 0,
    last = -1,
    track = null,
    view = { yaw: 0.45, pitch: 0.72, minPitch: 0.15, maxPitch: Math.PI / 2 }, // 最初は斜め
    active = false,
    failed = false,
    vao,
    n = 512,
    levels = new Float32Array(48),
    rings = new Float32Array(RINGS),
    previous = new Float32Array(48),
    palette = 0,
    phase = 0;
  function say(s) {
    if (status) {
      status.textContent = s;
      status.hidden = !s;
    }
  }
  function program(v, f) {
    let p = gl.createProgram();
    for (let [type, src] of [
      [gl.VERTEX_SHADER, v],
      [gl.FRAGMENT_SHADER, f],
    ]) {
      let sh = gl.createShader(type);
      gl.shaderSource(sh, '#version 300 es\nprecision highp float; precision highp int;\n' + src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh);
      gl.deleteShader(sh);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    return p;
  }
  /* 波の出どころ(2026-11-28、R-34): 中央を囲む同心の六角形 RINGS 個。内側が低音、外側が高音。
     48 帯域を RINGS 組に分け、組の中で一番強い値でその六角形を揺らす。外の六角形ほど速く揺らす(波が細かい) */
  function ringLevels() {
    const per = levels.length / RINGS;
    for (let k = 0; k < RINGS; k++) {
      let m = 0;
      for (let i = k * per; i < (k + 1) * per; i++) m = Math.max(m, levels[i]);
      rings[k] = m;
    }
    return rings;
  }
  function reset() {
    if (!gl) return;
    for (let q of targets) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, q.fb);
      gl.clearBufferfv(gl.COLOR, 0, new Float32Array(4));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    index = 0;
    phase = 0;
    levels.fill(0);
    previous.fill(0);
  }
  function build() {
    canvas = document.createElement('canvas');
    canvas.className = 'waterfall-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    host.insertBefore(canvas, status);
    gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: false });
    if (!gl || !gl.getExtension('EXT_color_buffer_float'))
      throw Error('WebGL 2.0 / float framebuffer required');
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    n = 256;
    step = program(
      'void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}',
      'uniform sampler2D field;uniform int n;uniform float rings[8];uniform float phase;out vec4 color;vec2 at(ivec2 p){return texelFetch(field,clamp(p,ivec2(0),ivec2(n-1)),0).rg;}void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec2 a=at(p);float lap=at(p+ivec2(1,0)).x+at(p-ivec2(1,0)).x+at(p+ivec2(0,1)).x+at(p-ivec2(0,1)).x-4.*a.x;vec2 uv=gl_FragCoord.xy/float(n)-.5;vec2 q=abs(uv);float hx=max(dot(q,vec2(.866025,.5)),q.y);float t=(hx-.04)/.037;int k=int(floor(t+.5));float source=0.;if(k>=0&&k<8){float d=(t-float(k))*.037;source=rings[k]*sin(phase*(1.5+float(k)*.35)+float(k)*1.7)*exp(-pow(d*140.,2.));}float edge=smoothstep(.40,.50,max(abs(uv.x),abs(uv.y)));float v=(a.y+.24*lap-.000025*a.x+source*.003)*mix(.9985,.86,edge);color=vec4(clamp(a.x+v,-1.,1.),v,0.,1.);}',
    );
    draw = program(
      'uniform sampler2D field;uniform float yaw;uniform float pitch;uniform float aspect;out vec3 norm;out float height;float h(vec2 uv){return texture(field,clamp(uv,0.,1.)).r;}void main(){int g=256,cell=gl_VertexID/6,k=gl_VertexID%6;ivec2 off=ivec2((k==1||k==4||k==5)?1:0,(k==2||k==3||k==5)?1:0);vec2 uv=vec2(ivec2(cell%g,cell/g)+off)/float(g);float d=1./float(g);height=h(uv);vec3 p=vec3((uv.x-.5)*2.,height*1.05,(uv.y-.5)*2.);norm=normalize(vec3((h(uv-vec2(d,0))-h(uv+vec2(d,0)))*1.05,4.*d,(h(uv-vec2(0,d))-h(uv+vec2(0,d)))*1.05));float a=yaw,b=pitch;vec3 q=vec3(cos(a)*p.x-sin(a)*p.z,p.y,sin(a)*p.x+cos(a)*p.z);float y=cos(b)*q.y-sin(b)*q.z,z=sin(b)*q.y+cos(b)*q.z;float fit=max(1.,1./aspect);gl_Position=vec4(q.x*.66/(aspect*fit),y*.78/fit,-z*.3,1.);}',
      'in vec3 norm;in float height;uniform int palette;uniform vec3 tint;out vec4 color;vec3 heat(float x){vec3 c[7]=vec3[7](vec3(.05,.08,.58),vec3(.04,.29,.98),vec3(.04,.78,.98),vec3(.12,.84,.44),vec3(.98,.88,.2),vec3(1.,.43,.065),vec3(.99,.065,.065));float s=min(5.999,clamp(x,0.,1.)*6.);int i=int(s);return mix(c[i],c[i+1],smoothstep(0.,1.,fract(s)));}void main(){float a=clamp(1.-exp(-abs(height)*3.5),0.,1.);vec3 n=normalize(norm),l=normalize(vec3(-.5,1.,.7));float spec=pow(max(dot(n,normalize(l+vec3(0.,1.,1.))),0.),36.);vec3 c=palette==0?heat(a):tint;c=c*(.45+.55*max(dot(n,l),0.))+spec*.3; color=vec4(c,.08+.92*smoothstep(0.,.65,a));}',
    );
    for (let i = 0; i < 2; i++) {
      let tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG32F, n, n);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      let fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw Error('float framebuffer incomplete');
      targets.push({ tex, fb });
    }
    reset();
    root.Music3D.dragAngles(canvas, view, render);
    observer = new ResizeObserver(render);
    observer.observe(host);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      failed = true;
      say('3D 描画が停止しました。再読み込みしてください');
    });
  }
  function render() {
    if (!active || failed || !gl || !canvas.clientWidth || !canvas.clientHeight) return;
    let w = canvas.clientWidth,
      h = canvas.clientHeight,
      r = root.Music3D.pixelRatioFor(w, h);
    w = Math.max(1, Math.round(w * r));
    h = Math.max(1, Math.round(h * r));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.bindVertexArray(vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(draw);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, targets[index].tex);
    gl.uniform1i(gl.getUniformLocation(draw, 'field'), 0);
    gl.uniform1f(gl.getUniformLocation(draw, 'yaw'), view.yaw);
    gl.uniform1f(gl.getUniformLocation(draw, 'pitch'), view.pitch);
    gl.uniform1f(gl.getUniformLocation(draw, 'aspect'), w / h);
    gl.uniform1i(gl.getUniformLocation(draw, 'palette'), palette);
    let hex = root.MusicVisualizer.paletteColors[palette] || '#319cf0';
    let rgb = /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : 0x319cf0;
    gl.uniform3f(
      gl.getUniformLocation(draw, 'tint'),
      (rgb >> 16) / 255,
      ((rgb >> 8) & 255) / 255,
      (rgb & 255) / 255,
    );
    gl.drawArrays(gl.TRIANGLES, 0, 256 * 256 * 6);
    gl.disable(gl.DEPTH_TEST);
  }
  function advance(count) {
    gl.bindVertexArray(vao);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(step);
    gl.uniform1i(gl.getUniformLocation(step, 'n'), n);
    gl.uniform1i(gl.getUniformLocation(step, 'field'), 0);
    gl.uniform1fv(gl.getUniformLocation(step, 'rings[0]'), ringLevels());
    gl.viewport(0, 0, n, n);
    for (let k = 0; k < count; k++) {
      phase += 0.038;
      gl.uniform1f(gl.getUniformLocation(step, 'phase'), phase);
      gl.bindFramebuffer(gl.FRAMEBUFFER, targets[1 - index].fb);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, targets[index].tex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      index = 1 - index;
    }
    render();
  }
  root.MusicWaveSurface = {
    label: '3D 波動水面',
    supportsPalette: true,
    show(el) {
      host = el;
      status = el.querySelector('.waterfall-status');
      host.hidden = false;
      active = true;
      try {
        if (!gl && !failed) build();
        if (!failed) {
          say('');
          render();
        }
      } catch (e) {
        failed = true;
        console.warn(e);
        say('WebGL 2.0 の波動水面を初期化できません');
      }
      return Promise.resolve(!failed);
    },
    hide() {
      active = false;
      if (host) host.hidden = true;
      cancelAnimationFrame(raf);
      raf = 0;
    },
    frame(analyser, time, current) {
      if (!active || failed || !gl || !analyser || host.closest('section')?.hidden) return;
      cancelAnimationFrame(raf);
      raf = 0;
      if (current !== track || time < last - 0.05 || time > last + 0.5) {
        reset();
        last = -1;
        track = current;
      }
      if (last >= 0 && time - last < 0.016) return;
      last = time;
      let now = root.MusicSpectrum.levels(analyser, 48);
      for (let i = 0; i < 48; i++) {
        let v = Number(now[i]) || 0;
        levels[i] = Math.min(1, Math.max(0, v - previous[i]) * 1.5 + 0.65 * v);
        previous[i] = v;
      }
      advance(28);
    },
    setPalette(v) {
      palette = v;
      render();
    },
    decay() {
      if (!active || failed || !gl || raf) return;
      levels.fill(0);
      let start = performance.now();
      function tick(t) {
        raf = 0;
        if (!active || failed) return;
        advance(20);
        if (t - start < 1800) raf = requestAnimationFrame(tick);
        else {
          reset();
          render();
        }
      }
      raf = requestAnimationFrame(tick);
    },
    message: say,
    get orbit() {
      return true;
    },
    get view() {
      return { yaw: view.yaw, pitch: view.pitch };
    },
    get ready() {
      return !!gl && !failed;
    },
    dispose() {
      this.hide();
      observer?.disconnect();
      if (gl) {
        for (let q of targets) {
          gl.deleteTexture(q.tex);
          gl.deleteFramebuffer(q.fb);
        }
        gl.deleteProgram(step);
        gl.deleteProgram(draw);
        gl.deleteVertexArray(vao);
      }
    },
  };
  root.addEventListener('pagehide', (e) => {
    if (!e.persisted) root.MusicWaveSurface.dispose();
  });
})(window);
