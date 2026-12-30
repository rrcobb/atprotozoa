// fruitshader: the whole picture is one fragment shader. Each fruit's silhouette is a
// noise function of a small integer seed (radial harmonics). At load the same shader is
// run in "swatch" mode on a 64x64 atlas of every 12-bit seed, and a brute-force search
// scores each against a hand-drawn target silhouette (IoU). A bit budget k restricts the
// search to seeds < 2^k: fewer bits, rougher likeness.
(function () {
  var NK = 5, TILE = 16, SIDE = 64, MAXBITS = 12, NSEEDS = SIDE * SIDE; // 64*64 = 2^12 seeds, one per tile
  var NAMES = ['apple', 'pear', 'strawberry', 'lemon', 'orange'];

  var canvas = document.getElementById('c');
  var gl = null, tries = [['webgl', { antialias: false }], ['experimental-webgl', {}]];
  for (var ti = 0; ti < tries.length && !gl; ti++) { try { gl = canvas.getContext(tries[ti][0], tries[ti][1]); } catch (e) {} }
  if (!gl) { var ng = document.getElementById('nogl'); ng.hidden = false; ng.classList.add('show'); return; }

  var VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  var FS = [
    'precision highp float;',
    'uniform vec2 R;uniform float T;uniform float MODE;uniform float S[5];',
    'const float P=9.;',
    'float h11(float x){x=fract(x*.1031);x*=x+33.33;x*=x+x;return fract(x);}',
    'float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}',
    'float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1.,0.)),f.x),mix(h21(i+vec2(0.,1.)),h21(i+vec2(1.,1.)),f.x),f.y);}',
    'float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+7.1;a*=.5;}return s;}',
    // the silhouette: mean radius 1, six noise harmonics keyed by the seed
    'float rad(float seed,float th){float s=0.,q=0.;',
    ' for(int h=1;h<=6;h++){float fh=float(h);',
    '  float a=(h11(seed*7.13+fh*1.91)*2.-1.)*.4/pow(fh,.6);',
    '  float ph=h11(seed*3.77+fh*5.31)*6.2832;s+=a*cos(fh*th+ph);q+=a*a;}',
    ' return max(.2,1.+s)/sqrt(1.+.5*q);}',
    'vec2 baseP(float i){float a=T*.18+i*1.2566371;return vec2(cos(a),sin(a))*.55;}',
    'float cyc(float j){return fract(T/P-j*.2);}',
    'float pulseAt(float c){float m=0.;for(int k=0;k<4;k++){float bt=.08+.14*float(k);float x=clamp(1.-abs(c-bt)/.06,0.,1.);m=max(m,x*x*(3.-2.*x));}return m;}',
    // the ring: fruit i lunges at fruit i+1 on each of its four bite beats, and flinches when bitten
    'vec2 pos(float i){float j=mod(i+1.,5.),h=mod(i+4.,5.);vec2 bi=baseP(i);',
    ' float l=pulseAt(cyc(j));float pf=pulseAt(cyc(i));',
    ' return bi+(baseP(j)-bi)*.5*l+normalize(bi-baseP(h))*.04*pf;}',
    'float sizeOf(float c){return c<.85?1.-smoothstep(.62,.8,c):smoothstep(.9,1.,c)*(1.+.12*sin(smoothstep(.9,1.,c)*3.14159));}',
    'vec3 pal(float i){return i<.5?vec3(.82,.08,.1):i<1.5?vec3(.72,.8,.2):i<2.5?vec3(.9,.12,.2):i<3.5?vec3(.98,.86,.1):vec3(.98,.5,.05);}',
    'void main(){',
    ' if(MODE>.5){vec2 t=floor(gl_FragCoord.xy/16.);float id=t.y*64.+t.x;vec2 u=fract(gl_FragCoord.xy/16.)*2.-1.;',
    '  float d=length(u)-.55*rad(id,atan(u.y,u.x));float cv=clamp(.5-d*8.,0.,1.);gl_FragColor=vec4(cv,cv,cv,1.);return;}',
    ' float fit=min(1.,(R.x/R.y)/.85);vec2 p=(gl_FragCoord.xy*2.-R)/R.y/fit;',
    ' vec3 col=vec3(.05,.08,.1)+.06*fbm(p*3.+T*.02)+.04*(1.-smoothstep(.4,.9,length(p)))*vec3(.2,.5,.6);',
    ' col*=1.-.35*smoothstep(.5,1.6,length(p));',
    ' for(int i=0;i<5;i++){float fi=float(i);float seed=S[i];',
    '  float j=mod(fi+1.,5.),h=mod(fi+4.,5.);',
    '  float cp=cyc(fi);float sc=sizeOf(cp);if(sc<.01)continue;',
    '  vec2 c=pos(fi);float rs=sc*.21;vec2 q=(p-c)/rs;',
    '  if(length(q)>2.2)continue;',
    '  float wob=.08*sin(T*2.+fi*1.7);',
    '  float d=length(q)-rad(seed,atan(q.y,q.x)-wob);',
    '  float cn=floor(T/P-fi*.2);float flesh=9.;',
    '  vec2 dv=normalize(baseP(h)-baseP(fi));float an0=atan(dv.y,dv.x);',
    '  for(int k=0;k<4;k++){float bt=.08+.14*float(k);if(cp>=bt&&cp<.85){',
    '   float an=an0+(h11(seed+float(k)*3.1+cn*1.37)-.5)*1.1;',
    '   vec2 bc=vec2(cos(an),sin(an))*(rad(seed,an)+.1);float br=.3+.12*h11(float(k)+cn*2.3+fi);',
    '   float bd=length(q-bc)-br+(vn(q*9.+float(k)*3.)-.5)*.12;',
    '   d=max(d,-bd);flesh=min(flesh,abs(bd));}}',
    '  float px=2./R.y/fit/rs;float ins=1.-smoothstep(-px,px,d);',
    '  if(ins<=0.)continue;',
    '  float n=fbm(q*5.+fi*13.+seed*.01);',
    '  vec3 base=pal(fi);vec3 fc=base*(.75+.5*n);',
    '  if(fi>1.5&&fi<2.5)fc=mix(fc,vec3(1.,.9,.4),step(.82,vn(q*13.))*.8);',
    '  if(fi>2.5&&fi<3.5)fc*=.9+.2*vn(q*40.);',
    '  vec2 nq=q*.7;vec3 nr=normalize(vec3(nq,sqrt(max(.04,1.-dot(nq,nq)))));',
    '  vec3 l=normalize(vec3(-.4,.6,.7));float df=max(dot(nr,l),0.);',
    '  float sp=pow(max(dot(reflect(-l,nr),vec3(0.,0.,1.)),0.),24.);',
    '  fc=fc*(.35+.75*df)+sp*.3;',
    '  fc=mix(fc,vec3(1.,.93,.7)*(.8+.2*n),(1.-smoothstep(0.,.09,flesh)));',
    // face: eyes follow the next fruit in the ring; the mouth opens on each lunge
    '  vec2 lk=normalize(pos(j)-c);float lg=pulseAt(cyc(j));',
    '  vec2 e1=q-vec2(-.3,.18),e2=q-vec2(.3,.18);',
    '  float eye=step(length(e1),.17)+step(length(e2),.17);',
    '  float pup=step(length(e1-lk*.06),.08)+step(length(e2-lk*.06),.08);',
    '  float inner=step(.15,-d);',
    '  fc=mix(fc,vec3(1.),clamp(eye,0.,1.)*inner);fc=mix(fc,vec3(.05),clamp(pup,0.,1.)*inner);',
    '  vec2 mq=(q-vec2(0.,-.3))/vec2(.26,.04+.3*lg);',
    '  float mouth=lg>.05?step(length(mq),1.):step(abs(q.y+.25+.6*q.x*q.x-.1),.025)*step(abs(q.x),.22);',
    '  fc=mix(fc,vec3(.12,.02,.04),mouth*inner);',
    '  col=mix(col,fc,ins);}',
    ' gl_FragColor=vec4(pow(col,vec3(.9)),1.);}'
  ].join('\n');

  function sh(type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  var prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  } catch (e) { console.error(e); document.getElementById('nogl').hidden = false; document.getElementById('nogl').classList.add('show'); return; }
  gl.useProgram(prog);
  var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  var uR = gl.getUniformLocation(prog, 'R'), uT = gl.getUniformLocation(prog, 'T'),
      uMode = gl.getUniformLocation(prog, 'MODE'), uS = gl.getUniformLocation(prog, 'S[0]') || gl.getUniformLocation(prog, 'S');

  // ---- target silhouettes: the "suggestion" each fruit is tuned toward (y up, ~[-1.2,1.2]) ----
  function circ(x, y, cx, cy, r) { return (x - cx) * (x - cx) + (y - cy) * (y - cy) < r * r; }
  var TARGETS = [
    function (x, y) { return (circ(x, y, -.27, -.05, .65) || circ(x, y, .27, -.05, .65)) && !circ(x, y, 0, .85, .24); },       // apple: two lobes, top dent
    function (x, y) { return circ(x, y, 0, -.3, .6) || circ(x, y, 0, .42, .33) || (Math.abs(x) < .3 && y > -.1 && y < .4); },  // pear
    function (x, y) { return y > -1 && y < .62 && Math.abs(x) < .85 * (y + 1) / 1.62 && circ(x, y, 0, .1, 1.0); },              // strawberry: rounded triangle
    function (x, y) { return (x * x) + (y * y) / .38 < 1 || circ(x, y, -1, 0, .14) || circ(x, y, 1, 0, .14); },                 // lemon: ellipse with nubs
    function (x, y) { return circ(x, y, 0, 0, .8) || circ(x, y, 0, .84, .13); }                                                 // orange: circle with nub
  ];
  // Rescale + recentre a target to the swatch's unit-area convention (disc of radius .55 in a [-1,1] tile).
  function normalised(f) {
    var n = 240, a = 0, sx = 0, sy = 0, x, y, i, j;
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) {
      x = -1.6 + 3.2 * (i + .5) / n; y = -1.6 + 3.2 * (j + .5) / n;
      if (f(x, y)) { a++; sx += x; sy += y; }
    }
    var cell = (3.2 / n) * (3.2 / n), k = Math.sqrt(a * cell / (Math.PI * .55 * .55)), cx = sx / a, cy = sy / a;
    return function (u, v) { return f(cx + u * k, cy + v * k); };
  }
  function targetMask(f) { // TILE x TILE coverage, row 0 = bottom (matches readPixels)
    var g = normalised(f), m = new Float32Array(TILE * TILE), ss = 4, px, py, sx, sy, c;
    for (py = 0; py < TILE; py++) for (px = 0; px < TILE; px++) {
      c = 0;
      for (sy = 0; sy < ss; sy++) for (sx = 0; sx < ss; sx++)
        if (g(((px + (sx + .5) / ss) / TILE) * 2 - 1, ((py + (sy + .5) / ss) / TILE) * 2 - 1)) c++;
      m[py * TILE + px] = c / (ss * ss);
    }
    return m;
  }

  // ---- the tuner: render every seed once, score all of them against every target ----
  var atlas = new Uint8Array(SIDE * TILE * SIDE * TILE * 4);
  var scores = []; // scores[kind][seed] = IoU
  var best = [];   // best[kind][k] = {seed, iou} among seeds < 2^k
  function tune() {
    var W = SIDE * TILE;
    var tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, W, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    var fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('fbo');
    gl.viewport(0, 0, W, W);
    gl.uniform1f(uMode, 1); gl.uniform2f(uR, W, W); gl.uniform1f(uT, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, W, W, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); gl.deleteTexture(tex);
    gl.uniform1f(uMode, 0);

    var masks = TARGETS.map(targetMask);
    for (var kd = 0; kd < NK; kd++) {
      var sc = new Float32Array(NSEEDS), m = masks[kd];
      for (var id = 0; id < NSEEDS; id++) {
        var tx = id % SIDE, ty = (id / SIDE) | 0, inter = 0, uni = 0;
        for (var y = 0; y < TILE; y++) {
          var row = ((ty * TILE + y) * W + tx * TILE) * 4;
          for (var x = 0; x < TILE; x++) {
            var a = atlas[row + x * 4] / 255, b = m[y * TILE + x];
            inter += a < b ? a : b; uni += a > b ? a : b;
          }
        }
        sc[id] = inter / uni;
      }
      scores.push(sc);
      var bk = [], bs = 0, bi = 0;
      for (var k = 0; k <= MAXBITS; k++) {
        for (var s2 = k === 0 ? 0 : (1 << (k - 1)); s2 < (1 << k); s2++) if (sc[s2] > bs || (s2 === 0 && k === 0)) { bs = sc[s2]; bi = s2; }
        bk.push({ seed: bi, iou: bs });
      }
      best.push(bk);
    }
    masksCache = masks;
  }
  var masksCache = null;

  // ---- state + UI ----
  var bits = 8, seeds = [0, 0, 0, 0, 0], paused = false, tNow = 0, last = 0;
  var cardsEl = document.getElementById('cards'), cards = [];
  function hex3(n) { return ('000' + n.toString(16)).slice(-3); }
  function genomeStr() { return seeds.map(hex3).join(''); }
  function parseGenome(s) {
    if (!/^[0-9a-f]{15}$/i.test(s || '')) return null;
    var o = []; for (var i = 0; i < NK; i++) o.push(parseInt(s.substr(i * 3, 3), 16));
    return o;
  }
  function drawTile(cv, getter) {
    var c = cv.getContext('2d'), im = c.createImageData(TILE, TILE);
    for (var y = 0; y < TILE; y++) for (var x = 0; x < TILE; x++) {
      var v = getter(x, y) * 255, o = ((TILE - 1 - y) * TILE + x) * 4;
      im.data[o] = v; im.data[o + 1] = v; im.data[o + 2] = v; im.data[o + 3] = 255;
    }
    c.putImageData(im, 0, 0);
  }
  function buildCards() {
    for (var kd = 0; kd < NK; kd++) {
      var el = document.createElement('div'); el.className = 'card';
      el.innerHTML = '<b>' + NAMES[kd] + '</b><div class="pair"><canvas width="16" height="16"></canvas><canvas width="16" height="16"></canvas></div><div class="iou"></div><div class="curve"></div>';
      cardsEl.appendChild(el);
      var cv = el.querySelectorAll('canvas');
      (function (m) { drawTile(cv[0], function (x, y) { return m[y * TILE + x]; }); })(masksCache[kd]);
      var cu = [];
      [1, 2, 4, 8, 12].forEach(function (k) { cu.push(k + 'b ' + Math.round(best[kd][k].iou * 100) + '%'); });
      el.querySelector('.curve').textContent = cu.join(' · ');
      cards.push({ el: el, cv: cv[1], iou: el.querySelector('.iou') });
    }
  }
  function pick() {
    for (var kd = 0; kd < NK; kd++) seeds[kd] = best[kd][bits].seed;
    refresh();
  }
  function refresh() {
    var W = SIDE * TILE;
    for (var kd = 0; kd < NK; kd++) {
      var id = seeds[kd], tx = id % SIDE, ty = (id / SIDE) | 0;
      drawTile(cards[kd].cv, function (x, y) { return atlas[((ty * TILE + y) * W + tx * TILE + x) * 4] / 255; });
      cards[kd].iou.textContent = 'seed ' + id + ' · ' + Math.round(scores[kd][id] * 100) + '% likeness';
    }
    document.getElementById('genome').textContent = 'genome ' + genomeStr();
    var tb = Math.max.apply(null, seeds.map(function (s) { return s ? Math.floor(Math.log(s) / Math.LN2) + 1 : 1; }));
    document.getElementById('total').textContent = NK + ' fruits × ' + bits + ' bits = ' + NK * bits + ' bits' + (tb < bits ? ' (used ' + tb + ')' : '');
    history.replaceState(null, '', '#g=' + genomeStr());
    var text = 'five fruits munching each other, drawn by one fragment shader — ' + NK * bits + ' bits of shape (genome ' + genomeStr() + ')';
    document.getElementById('share').href = 'https://bsky.app/intent/compose?text=' + encodeURIComponent(text + ' https://fruitshader.bisks.net/#g=' + genomeStr());
  }

  try { tune(); } catch (e) { console.error(e); document.getElementById('nogl').hidden = false; document.getElementById('nogl').classList.add('show'); return; }
  buildCards();
  var fromHash = parseGenome((location.hash.match(/g=([0-9a-f]+)/i) || [])[1]);
  pick();
  if (fromHash) { seeds = fromHash; refresh(); }

  var bitsEl = document.getElementById('bits');
  bitsEl.addEventListener('input', function () {
    bits = +bitsEl.value; document.getElementById('bitsv').textContent = bits; pick();
  });
  var pauseBtn = document.getElementById('pause');
  pauseBtn.addEventListener('click', function () { paused = !paused; pauseBtn.textContent = paused ? '▶ play' : '❚❚ pause'; });
  document.getElementById('copy').addEventListener('click', function (ev) {
    var u = location.origin + location.pathname + '#g=' + genomeStr(), b = ev.currentTarget;
    (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { b.textContent = 'copied ✓'; }, function () { b.textContent = u; });
    setTimeout(function () { b.textContent = 'copy genome link'; }, 2500);
  });

  function resize() {
    // dpr capped at 2: the shader is per-pixel work, so this bounds GPU fill cost on phones
    var d = Math.min(window.devicePixelRatio || 1, 2), w = Math.floor(canvas.clientWidth * d), h = Math.floor(canvas.clientHeight * d);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }
  function frame(ts) {
    if (!last) last = ts;
    if (!paused) tNow += (ts - last) / 1000;
    last = ts;
    resize();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(uMode, 0); gl.uniform2f(uR, canvas.width, canvas.height); gl.uniform1f(uT, tNow + 1.0);
    gl.uniform1fv(uS, new Float32Array(seeds));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
