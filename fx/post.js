// Постобработка (2.9.0), без three/addons: сцена рисуется в буфер с запасом яркости (HDR), яркие места слегка светятся (bloom),
// затем цветокоррекция: холоднее тени, теплее света, чуть насыщеннее, лёгкое зерно; в конце обычные тонмаппинг и sRGB.
// Если HDR-буфер недоступен, свечение отключается, остаётся цветокоррекция.
export function createPost(THREE, renderer) {
  const hdr = renderer.extensions.has('EXT_color_buffer_float');
  if (!hdr) throw new Error('нет HDR-буфера (EXT_color_buffer_float): остаётся прежняя картинка');   // без запаса яркости яркие места обрезались бы и картинка потемнела
  const mkRT = (w, h, msaa) => new THREE.WebGLRenderTarget(w, h, { type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: !!msaa, samples: msaa || 0 });
  let W = 0, H = 0, sceneRT = null, b1a = null, b1b = null, b2a = null, b2b = null;
  const vs = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const mat = (uniforms, fs, tone) => new THREE.ShaderMaterial({ uniforms, vertexShader: vs, fragmentShader: fs, depthTest: false, depthWrite: false, toneMapped: !!tone });
  const bright = mat({ tex: { value: null }, texel: { value: new THREE.Vector2() }, th: { value: 1.35 } }, `
    uniform sampler2D tex; uniform vec2 texel; uniform float th; varying vec2 vUv;
    vec3 pick(vec2 o) { vec3 c = texture2D(tex, vUv + o).rgb; float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); return c * (max(l - th, 0.0) / max(l, 1e-4)); }
    void main() { gl_FragColor = vec4((pick(texel * vec2(-1.0, -1.0)) + pick(texel * vec2(1.0, -1.0)) + pick(texel * vec2(-1.0, 1.0)) + pick(texel * vec2(1.0, 1.0))) * 0.25, 1.0); }`);
  const blur = mat({ tex: { value: null }, dir: { value: new THREE.Vector2() } }, `
    uniform sampler2D tex; uniform vec2 dir; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tex, vUv).rgb * 0.2270270270;
      c += (texture2D(tex, vUv + dir * 1.3846153846).rgb + texture2D(tex, vUv - dir * 1.3846153846).rgb) * 0.3162162162;
      c += (texture2D(tex, vUv + dir * 3.2307692308).rgb + texture2D(tex, vUv - dir * 3.2307692308).rgb) * 0.0702702703;
      gl_FragColor = vec4(c, 1.0);
    }`);
  const fin = mat({ tScene: { value: null }, tB1: { value: null }, tB2: { value: null }, bloom: { value: 0.3 }, grade: { value: 1 }, grain: { value: 0.022 }, time: { value: 0 }, res: { value: new THREE.Vector2(1, 1) } }, `
    uniform sampler2D tScene; uniform sampler2D tB1; uniform sampler2D tB2; uniform float bloom; uniform float grade; uniform float grain; uniform float time; uniform vec2 res; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tScene, vUv).rgb;
      vec2 px = 1.0 / res;                                                                     // лёгкая резкость
      vec3 n = (texture2D(tScene, vUv + vec2(px.x, 0.0)).rgb + texture2D(tScene, vUv - vec2(px.x, 0.0)).rgb + texture2D(tScene, vUv + vec2(0.0, px.y)).rgb + texture2D(tScene, vUv - vec2(0.0, px.y)).rgb) * 0.25;
      c = max(c + clamp(c - n, -0.12, 0.12) * 0.45 * grade, 0.0);
      c += (texture2D(tB1, vUv).rgb * 0.65 + texture2D(tB2, vUv).rgb * 0.9) * bloom;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 g = mix(vec3(l), c, 1.1);                                                          // насыщеннее
      g *= mix(vec3(0.95, 1.0, 1.07), vec3(1.06, 1.0, 0.93), smoothstep(0.04, 1.3, l));      // тени холоднее, света теплее
      c = mix(c, g, grade);
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb += (hash(vUv * res + fract(time) * 91.7) - 0.5) * grain;               // тонкое зерно, убирает полосы в градиентах неба
    }`, true);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fin), qScene = new THREE.Scene(), qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  quad.frustumCulled = false; qScene.add(quad);
  const dispose = () => [sceneRT, b1a, b1b, b2a, b2b].forEach(t => t && t.dispose());
  function resize(w, h) {
    dispose(); W = w; H = h;
    sceneRT = mkRT(w, h, 4);
    const w1 = Math.max(2, w >> 2), h1 = Math.max(2, h >> 2), w2 = Math.max(2, w >> 3), h2 = Math.max(2, h >> 3);
    b1a = mkRT(w1, h1); b1b = mkRT(w1, h1); b2a = mkRT(w2, h2); b2b = mkRT(w2, h2);
    fin.uniforms.res.value.set(w, h);
  }
  const _v = new THREE.Vector2();
  const pass = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(qScene, qCam); };
  function render(scene, camera, time) {
    renderer.getDrawingBufferSize(_v);
    if (_v.x !== W || _v.y !== H) resize(_v.x, _v.y);
    renderer.setRenderTarget(sceneRT); renderer.render(scene, camera);
    if (hdr) {
      bright.uniforms.tex.value = sceneRT.texture; bright.uniforms.texel.value.set(1 / W, 1 / H); pass(bright, b1a);
      blur.uniforms.tex.value = b1a.texture; blur.uniforms.dir.value.set(1 / b1a.width, 0); pass(blur, b1b);
      blur.uniforms.tex.value = b1b.texture; blur.uniforms.dir.value.set(0, 1 / b1b.height); pass(blur, b1a);
      blur.uniforms.tex.value = b1a.texture; blur.uniforms.dir.value.set(1 / b2a.width, 0); pass(blur, b2a);   // второй, более широкий уровень
      blur.uniforms.tex.value = b2a.texture; blur.uniforms.dir.value.set(0, 1 / b2b.height); pass(blur, b2b);
      blur.uniforms.tex.value = b2b.texture; blur.uniforms.dir.value.set(1 / b2a.width, 0); pass(blur, b2a);
      fin.uniforms.tB1.value = b1a.texture; fin.uniforms.tB2.value = b2a.texture; fin.uniforms.bloom.value = 0.3;
    } else { fin.uniforms.tB1.value = fin.uniforms.tB2.value = sceneRT.texture; fin.uniforms.bloom.value = 0; }
    fin.uniforms.tScene.value = sceneRT.texture; fin.uniforms.time.value = time;
    quad.material = fin; renderer.setRenderTarget(null); renderer.render(qScene, qCam);
  }
  return { render, hdr, dispose };
}
