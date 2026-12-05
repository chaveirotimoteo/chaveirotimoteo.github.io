/**
 * Chaveiro Timóteo — canivete 3D (chave canivete do Gol G5, 3 botões).
 *
 * Modelo feito em código (three.js). O corpo é uma peça arredondada de
 * verdade (frente e verso abaulados, laterais redondas, canal da lâmina na
 * lateral esquerda), plástico preto brilhante, teclado de borracha com três
 * botões separados, botão e argola cromados e a lâmina HU66 com a trilha
 * "laser". Sem marca de fabricante.
 *
 * Animação (12 s, repete): a lâmina abre → gira uma volta → fecha →
 * aperta o botão de travar e a luz do alarme pisca → gira outra volta.
 *
 * ESTE é o arquivo-fonte. O site usa a versão compactada ../canivete3d.js
 * (este arquivo + só as partes do three.js que ele usa). Depois de alterar,
 * gere de novo com (na raiz do repositório):
 *
 *   npx esbuild shared/canivete3d/canivete3d.src.js --bundle --minify \
 *     --format=iife --target=es2018 --outfile=shared/canivete3d.js
 *
 * (precisa do pacote "three" instalado: npm i three@0.187.0)
 *
 * Uso na página:  Canivete3D.montar(elemento, { aoFalhar })
 * Medidas em milímetros, como a chave de verdade.
 */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, Shape, ExtrudeGeometry, BufferGeometry,
  Float32BufferAttribute, CylinderGeometry, SphereGeometry, PlaneGeometry, TubeGeometry,
  CatmullRomCurve3, Vector3, CanvasTexture, MeshPhysicalMaterial, MeshStandardMaterial,
  MeshBasicMaterial, SpriteMaterial, Sprite, DirectionalLight, PointLight, PMREMGenerator,
  ACESFilmicToneMapping, SRGBColorSpace, RepeatWrapping, Color, AdditiveBlending,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// ---------- medidas (mm) ----------
const W = 31;          // largura do corpo
const H = 72;          // altura do corpo (sem a argola)
const TOPO = H / 2, BASE = -H / 2;
const R_BORDA = 4;     // raio do arredondado da lateral
const MEIA_ESP = 5.4;  // meia espessura na borda
const ABAULADO = 1.15; // quanto a frente/verso sobem no meio
const LAMINA_COMP = 56, LAMINA_LARG = 8.2, LAMINA_ESP = 2.6;
const RASGO = LAMINA_ESP + 0.5;     // fundura do canal da lâmina
const RASGO_MEIA = LAMINA_LARG / 2 + 0.35; // meia largura do canal
const PIVO = { x: -W / 2 + LAMINA_ESP / 2 + 0.15, y: TOPO - 4.5 };
const RASGO_FIM = PIVO.y - LAMINA_COMP - 1;

// Altura da frente em cada ponto (o verso é o espelho): abaulada no meio.
function frente(x, y) {
  const u = x / (W / 2 + 4), v = y / (H / 2 + 6);
  return MEIA_ESP + ABAULADO * Math.max(0, 1 - u * u - v * v);
}

// ---------- utilidades ----------
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

// Retângulo com um raio para cada canto (sentido anti-horário).
function retCantos(x0, y0, x1, y1, rbe, rbd, rcd, rce) {
  const s = new Shape();
  s.moveTo(x0 + rbe, y0);
  s.lineTo(x1 - rbd, y0); s.quadraticCurveTo(x1, y0, x1, y0 + rbd);
  s.lineTo(x1, y1 - rcd); s.quadraticCurveTo(x1, y1, x1 - rcd, y1);
  s.lineTo(x0 + rce, y1); s.quadraticCurveTo(x0, y1, x0, y1 - rce);
  s.lineTo(x0, y0 + rbe); s.quadraticCurveTo(x0, y0, x0 + rbe, y0);
  return s;
}

// Pontos igualmente espaçados no contorno, com a normal para fora.
function amostrar(shape, n) {
  const pts = shape.getSpacedPoints(n);
  pts.pop();
  let area = 0;
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a.x * b.y - b.x * a.y; }
  const sinal = area > 0 ? 1 : -1;
  return pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    let tx = b.x - a.x, ty = b.y - a.y; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    return { x: p.x, y: p.y, nx: ty * sinal, ny: -tx * sinal };
  });
}

// Malha "costurada": colunas em volta do contorno × linhas de trás para a frente.
function costurar(nc, nl, ponto, uv) {
  const pos = new Float32Array(nc * nl * 3), uvs = uv ? new Float32Array(nc * nl * 2) : null;
  for (let k = 0; k < nl; k++) for (let i = 0; i < nc; i++) {
    const p = ponto(i, k), o = (k * nc + i);
    pos[o * 3] = p[0]; pos[o * 3 + 1] = p[1]; pos[o * 3 + 2] = p[2];
    if (uvs) { const t = uv(p[0], p[1]); uvs[o * 2] = t[0]; uvs[o * 2 + 1] = t[1]; }
  }
  const idx = [];
  for (let k = 0; k < nl - 1; k++) for (let i = 0; i < nc; i++) {
    const a = k * nc + i, b = k * nc + (i + 1) % nc, c = a + nc, d = b + nc;
    idx.push(a, b, c, b, d, c);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  if (uvs) g.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Almofada sobre a frente da chave (botões de borracha, moldura).
function almofada(shape, altura, raio, uv, n = 110) {
  const pts = amostrar(shape, n);
  let cx = 0, cy = 0; pts.forEach((p) => { cx += p.x; cy += p.y; }); cx /= n; cy /= n;
  const linhas = [];
  linhas.push({ tipo: 'borda', ins: 0, dz: -0.6 });
  for (let j = 0; j <= 8; j++) {
    const f = (j / 8) * Math.PI / 2;
    linhas.push({ tipo: 'borda', ins: raio * (1 - Math.cos(f)), dz: altura - raio + raio * Math.sin(f) });
  }
  for (let j = 1; j <= 10; j++) linhas.push({ tipo: 'topo', s: 1 - j / 10.3 });
  return costurar(n, linhas.length, (i, k) => {
    const p = pts[i], L = linhas[k];
    if (L.tipo === 'borda') {
      const x = p.x - p.nx * L.ins, y = p.y - p.ny * L.ins;
      return [x, y, frente(x, y) + L.dz];
    }
    const qx = p.x - p.nx * raio, qy = p.y - p.ny * raio;
    const x = cx + (qx - cx) * L.s, y = cy + (qy - cy) * L.s;
    return [x, y, frente(x, y) + altura];
  }, uv);
}

// ---------- texturas desenhadas ----------
// Teclado: travar (cima), porta-malas (meio), destravar (baixo).
// Posições em mm a partir do topo do teclado, como na foto.
function texturaTeclado(pw, ph, centros) {
  const esc = 24;
  const [c, g] = canvas(Math.round(pw * esc), Math.round(ph * esc));
  const w = c.width, h = c.height;
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#26262a'); grad.addColorStop(1, '#111113');
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 12000; i++) {
    g.fillStyle = 'rgba(255,255,255,' + (Math.random() * 0.03) + ')';
    g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
  }
  g.strokeStyle = '#f4f4f4'; g.lineWidth = 0.5 * esc; g.lineCap = 'round'; g.lineJoin = 'round';
  const cx = w / 2 - 0.3 * esc;
  function cadeado(cy, aberto) {
    const bw = 5 * esc, bh = 4.3 * esc, r = 1.1 * esc;
    const x0 = cx - bw / 2, y0 = cy - bh / 2 + 1.4 * esc;
    g.beginPath();
    g.moveTo(x0 + r, y0); g.lineTo(x0 + bw - r, y0); g.quadraticCurveTo(x0 + bw, y0, x0 + bw, y0 + r);
    g.lineTo(x0 + bw, y0 + bh - r); g.quadraticCurveTo(x0 + bw, y0 + bh, x0 + bw - r, y0 + bh);
    g.lineTo(x0 + r, y0 + bh); g.quadraticCurveTo(x0, y0 + bh, x0, y0 + bh - r);
    g.lineTo(x0, y0 + r); g.quadraticCurveTo(x0, y0, x0 + r, y0); g.stroke();
    g.beginPath();
    const ar = 1.6 * esc;
    if (aberto) { g.moveTo(cx - ar, y0); g.lineTo(cx - ar, y0 - 1.7 * esc); g.arc(cx, y0 - 1.7 * esc, ar, Math.PI, 0.05 * Math.PI, false); }
    else { g.moveTo(cx - ar, y0); g.lineTo(cx - ar, y0 - 1.5 * esc); g.arc(cx, y0 - 1.5 * esc, ar, Math.PI, 0, false); g.lineTo(cx + ar, y0); }
    g.stroke();
    g.beginPath(); g.moveTo(cx - 0.6 * esc, y0 + 1.4 * esc); g.lineTo(cx - 0.6 * esc, y0 + 2.8 * esc); g.stroke();
  }
  function carro(cy) {
    const s = esc;
    g.beginPath();
    g.moveTo(cx - 3.3 * s, cy + 1.3 * s);
    g.lineTo(cx - 4.3 * s, cy + 1.3 * s);
    g.quadraticCurveTo(cx - 4.6 * s, cy + 0.2 * s, cx - 3.6 * s, cy - 0.3 * s);
    g.lineTo(cx - 2.2 * s, cy - 0.6 * s);
    g.quadraticCurveTo(cx - 1 * s, cy - 2.1 * s, cx + 0.6 * s, cy - 2.1 * s);
    g.lineTo(cx + 2.2 * s, cy - 0.5 * s);
    g.lineTo(cx + 4.1 * s, cy - 0.4 * s);
    g.quadraticCurveTo(cx + 4.6 * s, cy + 0.4 * s, cx + 4.3 * s, cy + 1.3 * s);
    g.lineTo(cx + 3.4 * s, cy + 1.3 * s);
    g.moveTo(cx + 1.4 * s, cy + 1.3 * s); g.lineTo(cx - 1.3 * s, cy + 1.3 * s);
    g.stroke();
    g.beginPath(); g.arc(cx - 2.3 * s, cy + 1.4 * s, 0.95 * s, Math.PI, 0); g.stroke();
    g.beginPath(); g.arc(cx + 2.4 * s, cy + 1.4 * s, 0.95 * s, Math.PI, 0); g.stroke();
    // tampa do porta-malas aberta
    g.beginPath(); g.moveTo(cx + 3.9 * s, cy - 0.6 * s); g.quadraticCurveTo(cx + 4.3 * s, cy - 1.9 * s, cx + 4.9 * s, cy - 2.6 * s); g.stroke();
  }
  cadeado(centros[0] * esc, false);
  carro(centros[1] * esc);
  cadeado(centros[2] * esc, true);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function encaixarTextura(tex, x0, y0, x1, y1) {
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(1 / (x1 - x0), 1 / (y1 - y0));
  tex.offset.set(-x0 / (x1 - x0), -y0 / (y1 - y0));
  return tex;
}

function texturaBrilho(cor) {
  const [c, g] = canvas(128, 128);
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.15, cor); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

function texturaLamina(larg, comp) {
  const esc = 20;
  const [c, g] = canvas(Math.round(larg * esc), Math.round(comp * esc));
  const w = c.width, h = c.height;
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, '#9ca2a9'); grad.addColorStop(0.5, '#e9ecef'); grad.addColorStop(1, '#a2a8ae');
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  // escovado
  for (let i = 0; i < 400; i++) {
    g.fillStyle = 'rgba(0,0,0,' + (Math.random() * 0.05) + ')';
    g.fillRect(0, Math.random() * h, w, 1);
  }
  // trilha "laser" ondulada
  g.lineCap = 'round';
  const passo = 5.2 * esc;
  function trilha(cor, larguraLinha, desloc) {
    g.strokeStyle = cor; g.lineWidth = larguraLinha;
    g.beginPath();
    for (let yy = 3 * esc; yy <= h - 2 * esc; yy += 2) {
      const xx = w / 2 + desloc + Math.sin((yy / passo) * Math.PI) * 1.3 * esc;
      if (yy === 3 * esc) g.moveTo(xx, yy); else g.lineTo(xx, yy);
    }
    g.stroke();
  }
  trilha('#5d636a', 2.6 * esc, 0);
  trilha('#80868d', 1.6 * esc, 0.2 * esc);
  trilha('rgba(255,255,255,.55)', 0.4 * esc, -1.1 * esc);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function texturaSombra() {
  const [c, g] = canvas(256, 256);
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, 'rgba(0,0,0,.55)'); r.addColorStop(0.5, 'rgba(0,0,0,.22)'); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  return new CanvasTexture(c);
}

// ---------- modelo ----------
function criarModelo(mat) {
  const chave = new Group();

  // Contorno do corpo: cantos de cima mais retos, base levemente afunilada.
  const rt = 9, rb = 9.5, wb = W / 2 - 1.4;
  const s = new Shape();
  s.moveTo(-wb + rb, BASE);
  s.lineTo(wb - rb, BASE);
  s.quadraticCurveTo(wb, BASE, wb + 0.5, BASE + rb);
  s.lineTo(W / 2, TOPO - rt);
  s.quadraticCurveTo(W / 2, TOPO, W / 2 - rt, TOPO);
  s.lineTo(-W / 2 + rt, TOPO);
  s.quadraticCurveTo(-W / 2, TOPO, -W / 2, TOPO - rt);
  s.lineTo(-wb - 0.5, BASE + rb);
  s.quadraticCurveTo(-wb, BASE, -wb + rb, BASE);

  const N = 240;
  const pts = amostrar(s, N);
  const CX = 0, CY = 8;

  // Onde fica o canal da lâmina (lateral esquerda e o canto de cima).
  let peso = pts.map((p) => (
    (p.x < -W / 2 + 1.2 && p.y > RASGO_FIM && p.y < TOPO - rt + 1) ||
    (p.x < -W / 2 + rt && p.y > TOPO - rt) ? 1 : 0));
  for (let passada = 0; passada < 3; passada++) {
    peso = peso.map((_, i) => (peso[(i - 2 + N) % N] + peso[(i - 1 + N) % N] + peso[i] + peso[(i + 1) % N] + peso[(i + 2) % N]) / 5);
  }

  // Linhas: centro do verso → verso → lateral redonda (com o canal) → frente → centro.
  const ANEIS = 22, LADOS = 30;
  const linhas = [];
  for (let k = 0; k <= ANEIS; k++) linhas.push({ face: -1, s: k / ANEIS });
  for (let j = 1; j < LADOS; j++) linhas.push({ lado: j });
  for (let j = 0; j < 4; j++) linhas.push({ lado: 'especial', j });
  for (let k = ANEIS; k >= 0; k--) linhas.push({ face: 1, s: k / ANEIS });

  // Ângulos da lateral por coluna (inclui os degraus do canal).
  const angulos = pts.map((p) => {
    const qx = p.x - p.nx * R_BORDA, qy = p.y - p.ny * R_BORDA;
    const hh = frente(qx, qy);
    const ts = Math.asin(Math.min(0.98, RASGO_MEIA / hh)), e = 0.012;
    const lista = [];
    for (let j = 1; j < LADOS; j++) lista.push(-Math.PI / 2 + Math.PI * j / LADOS);
    lista.push(-ts - e, -ts + e, ts - e, ts + e);
    lista.sort((a, b) => a - b);
    return { lista, hh };
  });
  const nFace = ANEIS + 1;
  const corpoGeo = costurar(N, linhas.length, (i, k) => {
    const p = pts[i];
    const qx = p.x - p.nx * R_BORDA, qy = p.y - p.ny * R_BORDA;
    if (k < nFace || k >= linhas.length - nFace) {
      const L = linhas[k];
      const x = CX + (qx - CX) * L.s, y = CY + (qy - CY) * L.s;
      return [x, y, L.face * frente(x, y)];
    }
    const th = angulos[i].lista[k - nFace], hh = angulos[i].hh;
    const z = hh * Math.sin(th);
    let ins = R_BORDA * (1 - Math.cos(th));
    if (Math.abs(z) < RASGO_MEIA) ins = Math.max(ins, RASGO * peso[i]);
    return [p.x - p.nx * ins, p.y - p.ny * ins, z];
  });
  chave.add(new Mesh(corpoGeo, mat.plastico));

  // Teclado: cama escura + três botões de borracha separados.
  const tx0 = -7.4, tx1 = 12.8, ty0 = BASE + 5, ty1 = TOPO - 22;
  const faixas = [[-0.6, ty1], [-16.6, -2.2], [ty0, -18.2]];
  const centros = faixas.map((f) => ty1 - (f[0] + f[1]) / 2);
  const tex = texturaTeclado(tx1 - tx0, ty1 - ty0, centros);
  const matTecla = new MeshPhysicalMaterial({ map: tex, roughness: 0.62, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.55, sheen: 0.4, sheenRoughness: 0.8, sheenColor: new Color(0x444448) });
  const uvTeclado = (x, y) => [(x - tx0) / (tx1 - tx0), (y - ty0) / (ty1 - ty0)];
  chave.add(new Mesh(almofada(retCantos(tx0 - 0.9, ty0 - 0.9, tx1 + 0.9, ty1 + 0.9, 5.6, 5.6, 5.6, 5.6), 0.18, 0.12), mat.cama));
  const raios = [[1.6, 1.6, 5, 5], [1.6, 1.6, 1.6, 1.6], [5, 5, 1.6, 1.6]];
  const teclas = faixas.map((f, n) => {
    const r = raios[n];
    const m = new Mesh(almofada(retCantos(tx0, f[0], tx1, f[1], r[0], r[1], r[2], r[3]), 1.35, 0.85, uvTeclado), matTecla);
    chave.add(m);
    return m;
  });

  // Botão cromado que solta a lâmina.
  const botao = new Group();
  const bx = -3.5, by = TOPO - 8.2;
  const aro = new Mesh(new CylinderGeometry(4.3, 4.3, 1.2, 64), mat.plastico);
  aro.rotation.x = Math.PI / 2;
  const domo = new Mesh(new SphereGeometry(4.0, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2), mat.cromo);
  domo.rotation.x = Math.PI / 2; domo.scale.set(1, 0.5, 1); domo.position.z = 0.4;
  botao.add(aro, domo);
  botao.position.set(bx, by, frente(bx, by) - 0.2);
  chave.add(botao);
  const zBotao = botao.position.z;

  // LED do alarme (pisca quando aperta um botão).
  const lx = 10.6, ly = TOPO - 9.6;
  const led = new Mesh(new SphereGeometry(0.8, 24, 12), mat.led);
  led.scale.z = 0.45; led.position.set(lx, ly, frente(lx, ly) + 0.02);
  chave.add(led);
  const brilho = new Sprite(new SpriteMaterial({ map: texturaBrilho('rgba(255,40,30,.85)'), blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
  brilho.position.set(lx, ly, frente(lx, ly) + 1.2);
  brilho.scale.set(22, 22, 1);
  chave.add(brilho);
  const luzLed = new PointLight(0xff2a1e, 0, 40, 1.4);
  luzLed.position.set(lx, ly, frente(lx, ly) + 4);
  chave.add(luzLed);

  // Argola cromada embaixo (tubo achatado em U).
  const u = [];
  const ax = 8.6, ay = BASE - 2.2, ar = 5.2;
  for (let j = 0; j <= 6; j++) u.push(new Vector3(-ax, BASE + 4 - j * (BASE + 4 - ay) / 6, 0));
  for (let j = 1; j < 24; j++) { const a = Math.PI + Math.PI * j / 24; u.push(new Vector3(ax * Math.cos(a), ay + ar * Math.sin(a), 0)); }
  for (let j = 0; j <= 6; j++) u.push(new Vector3(ax, ay + j * (BASE + 4 - ay) / 6, 0));
  const argGeo = new TubeGeometry(new CatmullRomCurve3(u), 160, 1.85, 32, false);
  argGeo.scale(1, 1, 1.75);
  chave.add(new Mesh(argGeo, mat.cromo));

  // Verso: medalhão cromado (sem marca) e a emenda das duas metades.
  const mx = 1, my = TOPO - 19, mz = -frente(mx, my);
  const medalhao = new Group();
  const camadas = [[7, 0.5, mat.plastico], [6.3, 0.9, mat.cromo], [5.1, 1.0, mat.preto], [3.3, 1.05, mat.cromo], [2.5, 1.1, mat.preto]];
  camadas.forEach(([r, h, m]) => {
    const c = new Mesh(new CylinderGeometry(r, r, h, 72), m);
    c.rotation.x = Math.PI / 2; c.position.z = -h / 2 + 0.25;
    medalhao.add(c);
  });
  medalhao.position.set(mx, my, mz);
  chave.add(medalhao);
  const emendaPts = [];
  for (let j = 0; j <= 30; j++) { const x = -W / 2 + R_BORDA + 0.6 + (W - 2 * R_BORDA - 1.2) * j / 30; emendaPts.push(new Vector3(x, -1.5, -frente(x, -1.5) - 0.02)); }
  chave.add(new Mesh(new TubeGeometry(new CatmullRomCurve3(emendaPts), 60, 0.22, 8, false), mat.fosco));

  // Lâmina HU66 (gira em volta do pivô, no plano da chave).
  const lam = new Shape();
  const lw = LAMINA_LARG / 2;
  lam.moveTo(-lw, 3.2);
  lam.lineTo(lw, 3.2);
  lam.lineTo(lw, -LAMINA_COMP + 2.2);
  lam.lineTo(lw - 1.6, -LAMINA_COMP);
  lam.lineTo(-lw + 1.6, -LAMINA_COMP);
  lam.lineTo(-lw, -LAMINA_COMP + 2.2);
  lam.lineTo(-lw, 3.2);
  const texLam = encaixarTextura(texturaLamina(LAMINA_LARG, LAMINA_COMP + 3.2), -lw, -LAMINA_COMP, lw, 3.2);
  texLam.flipY = true;
  const matLamFace = new MeshStandardMaterial({ map: texLam, bumpMap: texLam, bumpScale: 0.6, metalness: 1, roughness: 0.25, envMapIntensity: 1.3 });
  const lamGeo = new ExtrudeGeometry(lam, { depth: LAMINA_ESP - 0.7, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.35, bevelSegments: 3, curveSegments: 4 });
  lamGeo.translate(0, 0, -(LAMINA_ESP - 0.7) / 2);
  lamGeo.rotateY(Math.PI / 2); // face larga virada para o lado, como na chave real
  const lamina = new Mesh(lamGeo, [matLamFace, mat.aco]);
  const pivo = new Group();
  pivo.position.set(PIVO.x, PIVO.y, 0);
  pivo.add(lamina);
  chave.add(pivo);

  return { chave, pivo, botao, zBotao, teclas, led, brilho, luzLed };
}

// ---------- animação ----------
const CICLO = 12; // segundos
function suave(x) { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x); }
function suave2(x) { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (x * (x * 6 - 15) + 10); }
function pulso(t, ini, dur) { return t > ini && t < ini + dur ? Math.sin(((t - ini) / dur) * Math.PI) : 0; }
// tranco da mola: chega rápido e treme um pouco no batente
function mola(x) {
  if (x <= 0) return 0;
  if (x < 0.4) { const u = 1 - x / 0.4; return 1 - u * u * u; }
  if (x >= 1) return 1;
  const d = x - 0.4;
  return 1 - 0.03 * Math.exp(-7 * d) * Math.sin(28 * d);
}

// 0.7 aperta o botão · 1.0 a lâmina abre · 2.2–5.0 gira · 5.2–6.0 fecha ·
// 6.4 aperta "travar" e a luz pisca duas vezes · 8.0–10.8 gira · repete.
function estado(t) {
  const aperto = pulso(t, 0.7, 0.35) + pulso(t, 5.05, 0.3);
  let abre;
  if (t < 1.0) abre = 0;
  else if (t < 5.2) abre = mola((t - 1.0) / 1.0);
  else if (t < 6.0) abre = 1 - suave((t - 5.2) / 0.8);
  else abre = 0;
  const volta = (suave2((t - 2.2) / 2.8) + suave2((t - 8.0) / 2.8)) * Math.PI * 2;
  const trava = pulso(t, 6.45, 0.45);
  const led = Math.max(pulso(t, 6.55, 0.22), pulso(t, 6.95, 0.22));
  return { aperto, abre, volta, trava, led };
}

export function montar(el, opcoes = {}) {
  let renderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power', preserveDrawingBuffer: !!opcoes.preservar });
  } catch (e) {
    if (opcoes.aoFalhar) opcoes.aoFalhar(e);
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opcoes.pixelRatio || 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  el.appendChild(renderer.domElement);

  const cena = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  cena.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const cam = new PerspectiveCamera(26, 1, 10, 1000);
  cam.position.set(0, 6, 300);
  cam.lookAt(0, 0, 0);

  const luz = new DirectionalLight(0xfff1d6, 2.2);
  luz.position.set(-60, 90, 120);
  const recorte = new DirectionalLight(0xf2c94c, 1.6);
  recorte.position.set(80, 40, -100);
  cena.add(luz, recorte);

  const mat = {
    plastico: new MeshPhysicalMaterial({ color: 0x0b0b0c, roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.0 }),
    cama: new MeshStandardMaterial({ color: 0x050506, roughness: 0.85 }),
    fosco: new MeshStandardMaterial({ color: 0x030303, roughness: 0.9 }),
    preto: new MeshPhysicalMaterial({ color: 0x0b0b0c, roughness: 0.2, clearcoat: 1 }),
    cromo: new MeshStandardMaterial({ color: 0xf4f4f4, metalness: 1, roughness: 0.07, envMapIntensity: 1.5 }),
    aco: new MeshStandardMaterial({ color: 0xcfd3d8, metalness: 1, roughness: 0.3 }),
    led: new MeshStandardMaterial({ color: 0x3a0c0c, roughness: 0.2, emissive: new Color(0xff2418), emissiveIntensity: 0.08 }),
  };
  const m = criarModelo(mat);
  const palco = new Group();
  palco.add(m.chave);
  cena.add(palco);

  const sombra = new Mesh(new PlaneGeometry(70, 26), new MeshBasicMaterial({ map: texturaSombra(), transparent: true, depthWrite: false }));
  sombra.rotation.x = -Math.PI / 2;
  if (!opcoes.semSombra) cena.add(sombra);

  function ajustar() {
    const w = el.clientWidth || 200, h = el.clientHeight || 240;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  }
  ajustar();
  window.addEventListener('resize', ajustar);

  let inicio = performance.now();
  let rodando = true;
  let quadro = 0;

  function desenhar(t) {
    const e = estado(t);
    m.pivo.rotation.z = -Math.PI * e.abre;
    m.botao.position.z = m.zBotao - 0.9 * e.aperto;
    m.teclas[0].position.z = -0.7 * e.trava;
    m.led.material.emissiveIntensity = 0.08 + 5 * e.led;
    m.brilho.material.opacity = e.led;
    m.luzLed.intensity = 900 * e.led;
    const a = Math.min(1, Math.max(0, e.abre));
    const centro = -5 + 26 * a;
    cam.position.z = (222 + 95 * a) * (opcoes.zoom || 1); // afasta a câmera quando a lâmina sai
    palco.position.y = -centro + Math.sin(t * 1.3) * 1.0;
    palco.rotation.y = 0.42 + e.volta + Math.sin(t * 0.8) * 0.05;
    palco.rotation.x = 0.1 + Math.sin(t * 0.6) * 0.03;
    palco.rotation.z = 0.06 + (opcoes.inclinar || 0);
    sombra.position.y = -centro - 52;
    sombra.scale.x = 0.8 + 0.2 * Math.abs(Math.cos(palco.rotation.y));
    renderer.render(cena, cam);
  }

  function laco(agora) {
    if (!rodando) return;
    const t = ((agora - inicio) / 1000) % CICLO;
    desenhar(t);
    quadro = requestAnimationFrame(laco);
  }

  if (typeof opcoes.tempoFixo === 'number') {
    rodando = false;
    desenhar(opcoes.tempoFixo);
  } else {
    quadro = requestAnimationFrame(laco);
  }

  return {
    // recomeça a animação (toque no canivete)
    reiniciar() { inicio = performance.now(); },
    pausar() { rodando = false; cancelAnimationFrame(quadro); },
    continuar() { if (!rodando) { rodando = true; quadro = requestAnimationFrame(laco); } },
    desenhar,
    canvas: renderer.domElement,
  };
}

window.Canivete3D = { montar };
