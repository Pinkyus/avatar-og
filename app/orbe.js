// El cuerpo de og: una nube de particulas con forma de esfera, unidas por
// lineas cuando quedan cerca. Adaptado de frontend/src/orb.ts de JARVIS
// (github.com/ethanplusai/jarvis, licencia de uso personal no comercial),
// pasado a JavaScript simple para la version de three que ya trae og.
//
// Estados:
//   reposo     - nube amplia y tranquila
//   escuchando - se junta un poco, aparecen lineas (llamada abierta)
//   pensando   - se aprieta, muchas lineas y "electrones" viajando por ellas
//   hablando   - late con el volumen de la voz (bajos empujan hacia afuera)
import * as THREE from 'three';

export function crearOrbe(canvas) {
  let destruido = false;
  const N = 2000;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 1000);
  camera.position.z = 80;

  function ajustarTamano() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  ajustarTamano();

  // ── particulas ──
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3);
  const vel = new Float32Array(N * 3);
  const fase = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = Math.pow(Math.random(), 0.5) * 25;
    pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    pos[i * 3 + 2] = r * Math.cos(phi);
    fase[i] = Math.random() * 1000;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: 0x4ca8e8, size: 0.4, transparent: true, opacity: 0.6,
    sizeAttenuation: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const puntos = new THREE.Points(geo, mat);
  scene.add(puntos);

  // ── lineas entre particulas cercanas ──
  const MAX_LINEAS = 8000;
  const posLineas = new Float32Array(MAX_LINEAS * 6);
  const geoLineas = new THREE.BufferGeometry();
  geoLineas.setAttribute('position', new THREE.BufferAttribute(posLineas, 3));
  geoLineas.setDrawRange(0, 0);
  const matLineas = new THREE.LineBasicMaterial({
    color: 0x4ca8e8, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const lineas = new THREE.LineSegments(geoLineas, matLineas);
  scene.add(lineas);

  // ── electrones: puntos brillantes que viajan por las lineas al pensar ──
  const MAX_ELECTRONES = 200;
  const geoElec = new THREE.BufferGeometry();
  const posElec = new Float32Array(MAX_ELECTRONES * 3);
  geoElec.setAttribute('position', new THREE.BufferAttribute(posElec, 3));
  geoElec.setDrawRange(0, 0);
  const matElec = new THREE.PointsMaterial({
    color: 0xffffff, size: 0.8, transparent: true, opacity: 1,
    sizeAttenuation: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const electrones = new THREE.Points(geoElec, matElec);
  scene.add(electrones);
  const vivos = [];
  let tasaElec = 0, tasaElecObj = 0, ultimoElec = 0;
  let conexiones = [];

  // ── estado ──
  let estado = 'reposo', ultimoEstado = 'reposo';
  let radioObj = 25, radio = 25, velObj = 0.3, veloc = 0.3, brilloObj = 0.6, brillo = 0.6;
  let tamObj = 0.4, tam = 0.4, cantLineas = 0, cantLineasObj = 0;
  const distLinea = 8;
  let giroX = 0, giroY = 0, giroZ = 0, energia = 0;
  let nubeZ = 0, nubeZVel = 0;

  // ── audio ──
  let analizador = null;
  let frec = new Uint8Array(64);
  let bajos = 0, medios = 0;

  const COLOR = {
    reposo: new THREE.Color(0x4ca8e8), escuchando: new THREE.Color(0x4ca8e8),
    pensando: new THREE.Color(0x6ec4ff), hablando: new THREE.Color(0x5ab8f0),
    rotando: new THREE.Color(0x3a5f8a),
  };
  const reloj = new THREE.Clock();

  let pausado = false;          // ventana oculta: no se dibuja (CPU en reposo)
  function animar() {
    if (destruido || pausado) return;
    requestAnimationFrame(animar);
    const t = reloj.getElapsedTime();

    switch (estado) {
      case 'escuchando':
        radioObj = 22; velObj = 0.3; brilloObj = 0.65; tamObj = 0.4; cantLineasObj = 0.4; tasaElecObj = 0; break;
      case 'pensando':
        radioObj = 16; velObj = 0.5; brilloObj = 0.7; tamObj = 0.3; cantLineasObj = 1.0; tasaElecObj = 0.015; break;
      case 'hablando':
        radioObj = 18; velObj = 0.2; brilloObj = 0.7; tamObj = 0.4; cantLineasObj = 0.8; tasaElecObj = 0; break;
      case 'rotando':
        // renovando el contexto: mas chico, lento, apagado y sin lineas. Un
        // respiro contenido, no "a punto de responder" (el "compacting" de JARVIS)
        radioObj = 12; velObj = 0.08; brilloObj = 0.28; tamObj = 0.28; cantLineasObj = 0; tasaElecObj = 0; break;
      default:
        radioObj = 28; velObj = 0.2; brilloObj = 0.5; tamObj = 0.35; cantLineasObj = 0.15; tasaElecObj = 0;
    }
    radio += (radioObj - radio) * 0.02;
    veloc += (velObj - veloc) * 0.02;
    brillo += (brilloObj - brillo) * 0.02;
    tam += (tamObj - tam) * 0.02;
    cantLineas += (cantLineasObj - cantLineas) * 0.02;
    tasaElec += (tasaElecObj - tasaElec) * 0.02;

    // al cambiar de estado la nube da una voltereta suave
    if (estado !== ultimoEstado) { energia = 1; ultimoEstado = estado; }
    energia *= 0.985;
    if (energia > 0.05) {
      giroX += energia * 0.012 * Math.sin(t * 1.7);
      giroY += energia * 0.015;
      giroZ += energia * 0.008 * Math.cos(t * 1.3);
    }

    bajos = 0; medios = 0;
    if (analizador) {
      analizador.getByteFrequencyData(frec);
      let b = 0, m = 0;
      for (let i = 0; i < 8; i++) b += frec[i];
      for (let i = 8; i < 24; i++) m += frec[i];
      bajos = b / (8 * 255); medios = m / (16 * 255);
    }

    // respiracion en profundidad
    let zObj = Math.sin(t * 0.12) * 8;
    if (estado === 'pensando') zObj = Math.sin(t * 0.3) * 15 + Math.sin(t * 0.9) * 6;
    else if (estado === 'hablando') zObj = Math.sin(t * 0.15) * 6 - bajos * 10;
    else if (estado === 'rotando') zObj = -20 + Math.sin(t * 0.08) * 3;
    nubeZVel += (zObj - nubeZ) * 0.008;
    nubeZVel *= 0.94;
    nubeZ += nubeZVel;

    for (const o of [puntos, lineas, electrones]) {
      o.rotation.set(giroX, giroY, giroZ);
      o.position.z = nubeZ;
    }

    // ── mover particulas ──
    const a = geo.getAttribute('position').array;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const x = a[i3], y = a[i3 + 1], z = a[i3 + 2];
      const f = fase[i];
      vel[i3] += Math.sin(t * 0.05 + f) * 0.001 * veloc;
      vel[i3 + 1] += Math.cos(t * 0.06 + f * 1.3) * 0.001 * veloc;
      vel[i3 + 2] += Math.sin(t * 0.055 + f * 0.7) * 0.001 * veloc;
      vel[i3] += Math.sin(t * 0.02 + f * 2.1 + y * 0.1) * 0.0008 * veloc;
      vel[i3 + 1] += Math.cos(t * 0.025 + f * 1.7 + z * 0.1) * 0.0008 * veloc;
      vel[i3 + 2] += Math.sin(t * 0.022 + f * 0.9 + x * 0.1) * 0.0008 * veloc;

      const d = Math.sqrt(x * x + y * y + z * z) || 0.01;
      const tiron = Math.max(0, d - radio) * 0.002 + 0.0003;
      vel[i3] -= (x / d) * tiron;
      vel[i3 + 1] -= (y / d) * tiron;
      vel[i3 + 2] -= (z / d) * tiron;
      if (bajos > 0.05) {
        vel[i3] += (x / d) * bajos * 0.02;
        vel[i3 + 1] += (y / d) * bajos * 0.02;
        vel[i3 + 2] += (z / d) * bajos * 0.02;
      }
      if (estado === 'hablando' && medios > 0.1) {
        const pulso = Math.sin(t * 8 + f);
        vel[i3] += (x / d) * medios * 0.012 * pulso;
        vel[i3 + 1] += (y / d) * medios * 0.012 * pulso;
      }
      vel[i3] *= 0.992; vel[i3 + 1] *= 0.992; vel[i3 + 2] *= 0.992;
      a[i3] += vel[i3]; a[i3 + 1] += vel[i3 + 1]; a[i3 + 2] += vel[i3 + 2];
    }
    geo.getAttribute('position').needsUpdate = true;

    // ── lineas ──
    if (cantLineas > 0.01) {
      const la = geoLineas.getAttribute('position').array;
      let n = 0;
      const maxD = distLinea * (1 + bajos * 0.5);
      const maxD2 = maxD * maxD;
      const paso = Math.max(1, Math.floor(N / 600));
      for (let i = 0; i < N && n < MAX_LINEAS; i += paso) {
        const i3 = i * 3;
        const x1 = a[i3], y1 = a[i3 + 1], z1 = a[i3 + 2];
        for (let j = i + paso; j < N && n < MAX_LINEAS; j += paso) {
          const j3 = j * 3;
          const dx = a[j3] - x1, dy = a[j3 + 1] - y1, dz = a[j3 + 2] - z1;
          if (dx * dx + dy * dy + dz * dz < maxD2) {
            const k = n * 6;
            la[k] = x1; la[k + 1] = y1; la[k + 2] = z1;
            la[k + 3] = a[j3]; la[k + 4] = a[j3 + 1]; la[k + 5] = a[j3 + 2];
            n++;
          }
        }
      }
      geoLineas.setDrawRange(0, n * 2);
      geoLineas.getAttribute('position').needsUpdate = true;
      matLineas.opacity = cantLineas * 0.12;
      conexiones = [];
      for (let c = 0; c < Math.min(n, 500); c++) {
        const k = c * 6;
        conexiones.push([la[k], la[k + 1], la[k + 2], la[k + 3], la[k + 4], la[k + 5]]);
      }
    } else {
      geoLineas.setDrawRange(0, 0);
      conexiones = [];
    }

    // ── electrones (solo pensando): uno por segundo, maximo 3 ──
    if (conexiones.length && tasaElec > 0.005 && vivos.length < 3 && t - ultimoElec > 1) {
      const c = conexiones[Math.floor(Math.random() * conexiones.length)];
      vivos.push({ c, t: 0, v: 0.003 + Math.random() * 0.003 });
      ultimoElec = t;
    }
    const ea = geoElec.getAttribute('position').array;
    let k = 0;
    for (let e = vivos.length - 1; e >= 0; e--) {
      const el = vivos[e];
      el.t += el.v;
      if (el.t >= 1) { vivos.splice(e, 1); continue; }
      const [sx, sy, sz, ex, ey, ez] = el.c;
      ea[k * 3] = sx + (ex - sx) * el.t;
      ea[k * 3 + 1] = sy + (ey - sy) * el.t;
      ea[k * 3 + 2] = sz + (ez - sz) * el.t;
      k++;
    }
    geoElec.setDrawRange(0, k);
    geoElec.getAttribute('position').needsUpdate = true;

    mat.opacity = brillo + bajos * 0.08;
    mat.size = tam + bajos * 0.05;
    const col = COLOR[estado] || COLOR.reposo;
    mat.color.lerp(col, 0.015);
    matLineas.color.lerp(col, 0.015);

    camera.position.x = Math.sin(t * 0.02) * 5;
    camera.position.y = Math.cos(t * 0.03) * 3;
    camera.lookAt(0, 0, nubeZ * 0.2);
    renderer.render(scene, camera);
  }

  const alCambiarTamano = () => ajustarTamano();
  window.addEventListener('resize', alCambiarTamano);
  animar();

  return {
    ponerEstado(e) { estado = e; },
    pausar(v) {
      if (v === pausado) return;
      pausado = v;
      if (!v) { reloj.getDelta(); animar(); }
    },
    get estado() { return estado; },
    ponerAnalizador(an) {
      analizador = an;
      if (an) frec = new Uint8Array(an.frequencyBinCount);
    },
    destruir() {
      destruido = true;
      window.removeEventListener('resize', alCambiarTamano);
      renderer.dispose();
    },
  };
}
