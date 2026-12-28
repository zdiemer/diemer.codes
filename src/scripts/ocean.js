// Textures behind the water and the fog.
//
// makeOcean: the sea surface as a sum of thousands of real waves. Three square patches (cascades), each covering its own
// band of wavelengths, are animated in frequency space with the deep-water dispersion relation (long waves run faster) and
// inverse-FFT'd to surface slopes, stored as layers of one texture array with a full mip chain. The shader adds the three,
// so there is detail from ~150 m swell-chop down to ~0.2 m ripples, and distant water averages out instead of shimmering.
// Wind is along +x in the patches; the shader rotates them to the real wind and scales the slopes to its speed.
export const PATCH = [397, 61, 9.7];   // metres; deliberately not multiples of each other, so the repeats never line up

export function makeOcean(gl, unit, N) {
  const LV = Math.log2(N) + 1, tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, LV, gl.RG16F, N, N, 3);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const an = gl.getExtension('EXT_texture_filter_anisotropic');
  if (an) gl.texParameterf(gl.TEXTURE_2D_ARRAY, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  gl.activeTexture(gl.TEXTURE0);

  const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  const TAU = 2 * Math.PI, C = PATCH.map((L, c) => {
    // band: from this patch's longest few waves up to where the next patch takes over (or the grid runs out)
    const lo = c ? TAU / PATCH[c] * 3 : TAU / 150, hi = c < 2 ? TAU / PATCH[c + 1] * 3 : 1e9;
    const hr = new Float32Array(N * N), hi_ = new Float32Array(N * N), w = new Float32Array(N * N), kx = new Float32Array(N * N), kz = new Float32Array(N * N);
    let v = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const n = j * N + i, a = (i < N / 2 ? i : i - N) * TAU / L, b = (j < N / 2 ? j : j - N) * TAU / L, k = Math.hypot(a, b);
      kx[n] = a; kz[n] = b; w[n] = Math.sqrt(9.81 * k + 7.3e-5 * k * k * k);          // gravity + surface tension
      if (k < lo || k >= hi || i === N / 2 || j === N / 2) continue;
      const cs = a / k, dir = cs > 0 ? .12 + .88 * cs * cs : .06, amp = Math.sqrt(dir) / (k * k) * (c ? 1 : Math.exp(-.5 * (TAU / 34 / k) ** 2));   // equal slope per octave; swell-length waves fade out
      hr[n] = gauss() * amp; hi_[n] = gauss() * amp; v += k * k * (hr[n] ** 2 + hi_[n] ** 2) * 2;
    }
    const s = 1 / Math.sqrt(v); for (let n = 0; n < N * N; n++) { hr[n] *= s; hi_[n] *= s }   // unit slope variance: the shader sets the sea state
    return { hr, hi: hi_, w, kx, kz };
  });

  const rev = new Uint16Array(N), tc = new Float32Array(N / 2), ts = new Float32Array(N / 2);
  for (let i = 0; i < N; i++) { let r = 0; for (let b = 1, x = i; b < N; b <<= 1, x >>= 1) r = r << 1 | x & 1; rev[i] = r }
  for (let i = 0; i < N / 2; i++) { tc[i] = Math.cos(TAU * i / N); ts[i] = Math.sin(TAU * i / N) }
  const R = new Float32Array(N * N), I = new Float32Array(N * N);
  function fft(o, st) {   // inverse, in place, one row or column
    for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { const a = o + i * st, b = o + j * st; let t = R[a]; R[a] = R[b]; R[b] = t; t = I[a]; I[a] = I[b]; I[b] = t } }
    for (let h = 1, q = N / 2; h < N; h <<= 1, q >>= 1) for (let i = 0; i < N; i += h * 2) for (let k = 0; k < h; k++) {
      const a = o + (i + k) * st, b = a + h * st, c = tc[k * q], s = ts[k * q], x = R[b] * c - I[b] * s, y = R[b] * s + I[b] * c;
      R[b] = R[a] - x; I[b] = I[a] - y; R[a] += x; I[a] += y;
    }
  }
  const mips = []; for (let n = N; n >= 1; n >>= 1) mips.push(new Float32Array(n * n * 2));
  function update(c, t) {
    const { hr, hi, w, kx, kz } = C[c];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const n = j * N + i, m = (N - j) % N * N + (N - i) % N;
      if (!hr[n] && !hr[m]) { R[n] = I[n] = 0; continue }
      const p = w[n] * t % TAU, cs = Math.cos(p), sn = -Math.sin(p);                    // waves travel along +k
      const a = hr[n] * cs - hi[n] * sn + hr[m] * cs - hi[m] * sn, b = hr[n] * sn + hi[n] * cs - hr[m] * sn - hi[m] * cs;
      const x = kx[n], z = kz[n];                                                        // i(kx + i kz) h: x slope in the real part, z slope in the imaginary
      R[n] = -z * a - x * b; I[n] = x * a - z * b;
    }
    for (let j = 0; j < N; j++) fft(j * N, 1);
    for (let i = 0; i < N; i++) fft(i, N);
    const M = mips[0]; for (let n = 0; n < N * N; n++) { M[n * 2] = R[n]; M[n * 2 + 1] = I[n] }
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    for (let l = 0, n = N; l < LV; l++, n >>= 1) {
      if (l) { const A = mips[l - 1], B = mips[l], q = n * 2;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (let e = 0; e < 2; e++) {
          const a = (j * 2 * q + i * 2) * 2 + e, b = a + q * 2; B[(j * n + i) * 2 + e] = (A[a] + A[a + 2] + A[b] + A[b + 2]) * .25 } }
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, c, n, n, 1, gl.RG, gl.FLOAT, mips[l]);
    }
    gl.activeTexture(gl.TEXTURE0);
  }
  for (let c = 0; c < 3; c++) update(c, 0);
  return { update };
}

// Tileable fractal gradient noise, four independent channels around .5: unlike hashed value noise it has no visible grid,
// and its mipmaps keep it smooth from far away.
export function makeNoise(gl, unit, N = 256) {
  const D = new Uint8Array(N * N * 4), F = new Float32Array(N * N);
  for (let c = 0; c < 4; c++) {
    F.fill(0);
    for (let o = 0, P = 4, A = 1; o < 5; o++, P *= 2, A *= .5) {
      const gx = new Float32Array(P * P), gy = new Float32Array(P * P);
      for (let i = 0; i < P * P; i++) { const a = Math.random() * 2 * Math.PI; gx[i] = Math.cos(a); gy[i] = Math.sin(a) }
      for (let j = 0; j < N; j++) { const y = j * P / N, y0 = y | 0, v = y - y0, r0 = y0 * P, r1 = (y0 + 1) % P * P, V = v * v * v * (v * (v * 6 - 15) + 10);
        for (let i = 0; i < N; i++) { const x = i * P / N, x0 = x | 0, u = x - x0, x1 = (x0 + 1) % P, U = u * u * u * (u * (u * 6 - 15) + 10),
          a = gx[r0 + x0] * u + gy[r0 + x0] * v, b = gx[r0 + x1] * (u - 1) + gy[r0 + x1] * v, d = gx[r1 + x0] * u + gy[r1 + x0] * (v - 1), e = gx[r1 + x1] * (u - 1) + gy[r1 + x1] * (v - 1);
          const p = a + (b - a) * U; F[j * N + i] += A * (p + (d + (e - d) * U - p) * V) } }
    }
    for (let n = 0; n < N * N; n++) D[n * 4 + c] = Math.max(0, Math.min(255, (F[n] * .62 + .5) * 255));
  }
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, D); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.activeTexture(gl.TEXTURE0);
}
