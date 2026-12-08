/* folds-hero.js — effet « Folds » (inspiré du template Framer Magnetto) sur la photo d'accueil */
(function () {
  // Photo utilisée pour l'effet : doit être sur le même site (dépôt GitHub). Modifiable via <script data-photo="...">
  var me = document.currentScript;
  var PHOTO = (me && me.getAttribute("data-photo")) || "/hero.jpg";
  function start(img) {
    var host = img.parentElement;
    var canvas = document.createElement("canvas");
    var cs = getComputedStyle(img);
    canvas.style.cssText = "position:absolute;left:" + img.offsetLeft + "px;top:" + img.offsetTop + "px;width:" + img.offsetWidth + "px;height:" + img.offsetHeight + "px;display:block;pointer-events:none;border-radius:" + cs.borderRadius + ";z-index:" + (cs.zIndex === "auto" ? 0 : cs.zIndex) + ";opacity:" + cs.opacity + ";filter:" + cs.filter + ";transform:" + cs.transform + ";";
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    var gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: true, alpha: true });
    if (!gl) return;
    var tex0 = new Image(); tex0.crossOrigin = "anonymous"; tex0.src = PHOTO;

    var VS = "attribute vec2 p; varying vec2 uv; void main(){ uv = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }";
  var trailFS = `precision highp float; varying vec2 uv;
      uniform sampler2D prev; uniform vec2 mouse; uniform vec2 lastMouse; uniform vec2 vel;
      uniform float aspect; uniform float decay; uniform float radius; uniform float strength;
      float segDist(vec2 p, vec2 a, vec2 b){ vec2 pa=p-a, ba=b-a; float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-6),0.,1.); return length(pa-ba*h); }
      void main(){
        vec4 o = texture2D(prev, uv);
        vec2 dir = o.rg*2.0-1.0; float I = o.b;
        // advection douce : la traînée « coule » dans le sens du mouvement
        vec2 back = uv - dir * I * 0.0025;
        vec4 adv = texture2D(prev, back);
        dir = mix(dir, adv.rg*2.0-1.0, 0.5); I = max(I, adv.b*0.985);
        I *= decay; dir *= mix(1.0, decay, 0.5);
        vec2 a = vec2(aspect,1.0);
        float d = segDist(uv*a, lastMouse*a, mouse*a);
        float s = exp(-d*d/(radius*radius)) * strength;
        vec2 nv = length(vel) > 1e-5 ? normalize(vel) : vec2(0.0);
        dir = mix(dir, nv, clamp(s,0.,1.));
        I = clamp(I + s, 0.0, 1.0);
        gl_FragColor = vec4(dir*0.5+0.5, I, 1.0);
      }`;

    // ---------- Pass 2 : composition (blinds + sine + refraction/dispersion + godrays + diffuse) ----------
    var compFS = `precision highp float; varying vec2 uv;
      uniform sampler2D img; uniform sampler2D trail; uniform float time; uniform vec2 res;
      uniform float imgAspect;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      vec2 cover(vec2 u){ float sa = res.x/res.y; vec2 s = sa>imgAspect ? vec2(1.0, imgAspect/sa) : vec2(sa/imgAspect, 1.0);
        return (u-0.5)*s+0.5; }
      vec3 sampleImg(vec2 u){ vec2 c = cover(u); c.y = 1.0-c.y; return texture2D(img, c).rgb; }
      void main(){
        vec4 t = texture2D(trail, uv);
        float I = t.b; vec2 dir = t.rg*2.0-1.0;
        float aspect = res.x/res.y;
        // axe des stores incliné (axisTilt ~0.49 -> ~45°)
        float ang = -(0.49 * 3.14159265 * 0.5 + 0.35);
        vec2 axis = vec2(cos(ang), sin(ang));
        vec2 perp = vec2(-axis.y, axis.x);
        vec2 p = vec2(uv.x*aspect, uv.y);
        // blinds : bandes diagonales qui glissent lentement (speed 0.05)
        float stripes = dot(p, perp) * 26.0 + time * 0.05 * 6.2831;
        // sine : ondulation lente le long des bandes (speed 0.04)
        stripes += sin(dot(p, axis) * 5.0 + time * 0.04 * 6.2831) * 0.9;
        float fold = fract(stripes);
        float edge = fold - 0.5;                          // -0.5..0.5 dans chaque pli
        float slope = smoothstep(0.0, 0.5, abs(edge));
        // intensité de l'effet : uniquement là où passe la traînée
        float k = smoothstep(0.02, 0.9, I);
        // refraction : chaque pli décale l'image perpendiculairement (displace 0.4)
        vec2 off = perp * edge * 0.06 * k + dir * 0.015 * k;
        // dispersion : R, G, B réfractés différemment (dispersion 1)
        float disp = 0.018 * k * (0.4 + slope);
        vec3 col;
        col.r = sampleImg(uv + off * 1.00 + perp * disp).r;
        col.g = sampleImg(uv + off * 1.08).g;
        col.b = sampleImg(uv + off * 1.16 - perp * disp).b;
        // reflet iridescent sur l'arête de chaque pli
        float rim = pow(1.0 - abs(edge)*2.0, 14.0) * k;
        vec3 irid = 0.5 + 0.5 * cos(6.2831 * (fold + vec3(0.0, 0.33, 0.67)) + time * 0.3);
        col += irid * rim * 0.55;
        // godrays : léger halo lumineux dans la direction du mouvement
        float rays = 0.0;
        for (int i = 1; i <= 6; i++) { rays += texture2D(trail, uv - dir * float(i) * 0.012).b; }
        col += vec3(0.75, 0.85, 1.0) * rays / 6.0 * 0.12 * k;
        // diffuse : grain fin
        col += (hash(uv*res + time) - 0.5) * 0.035;
        gl_FragColor = vec4(col, 1.0);
      }`;

    // ---------- Mode superposition : sans photo, on dessine seulement les plis par-dessus l'image ----------
    var overFS = `precision highp float; varying vec2 uv;
      uniform sampler2D trail; uniform float time; uniform vec2 res;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      void main(){
        vec4 t = texture2D(trail, uv);
        float I = t.b; vec2 dir = t.rg*2.0-1.0;
        float aspect = res.x/res.y;
        float ang = -(0.49 * 3.14159265 * 0.5 + 0.35);
        vec2 axis = vec2(cos(ang), sin(ang));
        vec2 perp = vec2(-axis.y, axis.x);
        vec2 p = vec2(uv.x*aspect, uv.y);
        float stripes = dot(p, perp) * 26.0 + time * 0.05 * 6.2831;
        stripes += sin(dot(p, axis) * 5.0 + time * 0.04 * 6.2831) * 0.9;
        float fold = fract(stripes);
        float edge = fold - 0.5;
        float k = smoothstep(0.02, 0.9, I);
        // ombre / lumière de chaque pli (donne le relief)
        float shade = edge * 2.0;
        vec3 col = shade > 0.0 ? vec3(1.0) : vec3(0.0);
        float a = abs(shade) * 0.28 * k;
        // arête iridescente
        float rim = pow(1.0 - abs(edge)*2.0, 14.0) * k;
        vec3 irid = 0.5 + 0.5 * cos(6.2831 * (fold + vec3(0.0, 0.33, 0.67)) + time * 0.3);
        col = mix(col, irid, clamp(rim * 1.5, 0.0, 1.0));
        a = max(a, rim * 0.85);
        // halo dans le sens du mouvement
        float rays = 0.0;
        for (int i = 1; i <= 6; i++) { rays += texture2D(trail, uv - dir * float(i) * 0.012).b; }
        float glow = rays / 6.0 * 0.18 * k;
        col = mix(col, vec3(0.75, 0.85, 1.0), clamp(glow / max(a + glow, 1e-4), 0.0, 1.0));
        a = clamp(a + glow + (hash(uv*res + time) - 0.5) * 0.02 * k, 0.0, 1.0);
        gl_FragColor = vec4(col * a, a);
      }`;

    function compile(t, c) { var o = gl.createShader(t); gl.shaderSource(o, c); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; }
    function program(fs) { var pr = gl.createProgram(); gl.attachShader(pr, compile(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, compile(gl.FRAGMENT_SHADER, fs));
      gl.bindAttribLocation(pr, 0, "p"); gl.linkProgram(pr); var u = {}, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
      for (var i = 0; i < n; i++) { var a = gl.getActiveUniform(pr, i); u[a.name] = gl.getUniformLocation(pr, a.name); } return { pr: pr, u: u }; }
    var q = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, q); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    function makeTex(w, h, d) { var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (d) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, d); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); return t; }
    function makeTarget(w, h) { var tex = makeTex(w, h), fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); gl.clearColor(0.5, 0.5, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); return { tex: tex, fb: fb, w: w, h: h }; }
    var trailP = program(trailFS), compP = program(compFS), overP = program(overFS), imgTex = null, overlay = false, A, B, W, H;
    function place() { canvas.style.left = img.offsetLeft + "px"; canvas.style.top = img.offsetTop + "px"; canvas.style.width = img.offsetWidth + "px"; canvas.style.height = img.offsetHeight + "px";
      var dpr = Math.min(window.devicePixelRatio || 1, 2); W = canvas.width = Math.max(1, Math.round(img.offsetWidth * dpr)); H = canvas.height = Math.max(1, Math.round(img.offsetHeight * dpr));
      var tw = Math.max(64, Math.round(W / 4)), th = Math.max(64, Math.round(H / 4)); A = makeTarget(tw, th); B = makeTarget(tw, th); }
    place(); if (window.ResizeObserver) new ResizeObserver(place).observe(img); else window.addEventListener("resize", place);
    var target = { x: .5, y: .5 }, m = { x: .5, y: .5 }, last = { x: .5, y: .5 }, inside = false, MOMENTUM = 0.47;
    window.addEventListener("pointermove", function (e) { var r = canvas.getBoundingClientRect();
      target.x = (e.clientX - r.left) / r.width; target.y = 1 - (e.clientY - r.top) / r.height;
      inside = target.x >= 0 && target.x <= 1 && target.y >= 0 && target.y <= 1; }, { passive: true });
    var prevT = performance.now(), time = 0;
    function frame(now) {
      var dt = Math.min(now - prevT, 50) / 16.667; prevT = now; time += dt / 60;
      last.x = m.x; last.y = m.y; var f = 1 - Math.pow(MOMENTUM, dt * 0.35);
      m.x += (target.x - m.x) * f; m.y += (target.y - m.y) * f;
      var vx = m.x - last.x, vy = m.y - last.y, speed = Math.hypot(vx, vy);
      gl.useProgram(trailP.pr); gl.bindFramebuffer(gl.FRAMEBUFFER, B.fb); gl.viewport(0, 0, B.w, B.h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, A.tex); gl.uniform1i(trailP.u.prev, 0);
      gl.uniform2f(trailP.u.mouse, m.x, m.y); gl.uniform2f(trailP.u.lastMouse, last.x, last.y); gl.uniform2f(trailP.u.vel, vx, vy);
      gl.uniform1f(trailP.u.aspect, W / H); gl.uniform1f(trailP.u.decay, Math.pow(0.975, dt)); gl.uniform1f(trailP.u.radius, 0.13);
      gl.uniform1f(trailP.u.strength, inside ? Math.min(0.4, 0.05 + speed * 16.0) : 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); var t = A; A = B; B = t;
      if (imgTex) { gl.useProgram(compP.pr); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, imgTex); gl.uniform1i(compP.u.img, 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, A.tex); gl.uniform1i(compP.u.trail, 1);
        gl.uniform1f(compP.u.time, time); gl.uniform2f(compP.u.res, W, H); gl.uniform1f(compP.u.imgAspect, tex0.naturalWidth / tex0.naturalHeight);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      else if (overlay) { gl.useProgram(overP.pr); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, A.tex); gl.uniform1i(overP.u.trail, 1);
        gl.uniform1f(overP.u.time, time); gl.uniform2f(overP.u.res, W, H);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      requestAnimationFrame(frame); }
    tex0.onload = function () { try { imgTex = makeTex(0, 0, tex0); img.insertAdjacentElement("afterend", canvas); } catch (e) { console.warn("folds-hero:", e); } };
    tex0.onerror = function () { overlay = true; img.insertAdjacentElement("afterend", canvas); };
    requestAnimationFrame(frame);
  }
  function find() { var img = document.querySelector('img[alt="Photo de Louis Chiron"]');
    if (img && img.complete && img.offsetWidth) return start(img);
    if (img) img.addEventListener("load", function () { start(img); }, { once: true }); else setTimeout(find, 200); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", find); else find();
})();
