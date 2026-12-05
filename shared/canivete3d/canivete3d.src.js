/**
 * Chaveiro Timóteo — canivete 3D (chave canivete do Gol G5, 3 botões).
 *
 * Modelo feito em código (three.js), com materiais realistas: plástico
 * preto brilhante, teclado de borracha, cromados e a lâmina HU66 com a
 * trilha "laser". Na animação o canivete gira, o botão é apertado, a lâmina
 * abre com o tranco da mola, dá uma volta completa e fecha.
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
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, Shape, Path, ExtrudeGeometry,
  CylinderGeometry, SphereGeometry, BoxGeometry, PlaneGeometry, CanvasTexture,
  MeshPhysicalMaterial, MeshStandardMaterial, MeshBasicMaterial, DirectionalLight,
  PMREMGenerator, ACESFilmicToneMapping, SRGBColorSpace, RepeatWrapping, Color,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// ---------- medidas (mm) ----------
const W = 31;          // largura do corpo
const H = 72;          // altura do corpo (sem a argola)
const T = 12.5;        // espessura
const BEV = 2.4;       // arredondamento das bordas
const TOPO = H / 2, BASE = -H / 2;
const LAMINA_COMP = 56, LAMINA_LARG = 8.2, LAMINA_ESP = 2.6;
const RASGO = LAMINA_ESP + 0.5;          // canal na lateral esquerda onde a lâmina dorme
const RASGO_FIM = TOPO - 4.5 - LAMINA_COMP - 1.5;
const LABIO = (T - LAMINA_LARG - 0.6) / 2; // paredes da frente e de trás do canal
const PIVO = { x: -W / 2 + RASGO / 2 + 0.1, y: TOPO - 4.5 };

// ---------- utilidades ----------
function retArredondado(x0, y0, x1, y1, r) {
  const s = new Shape();
  s.moveTo(x0 + r, y0);
  s.lineTo(x1 - r, y0); s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r); s.quadraticCurveTo(x1, y1, x1 - r, y1);
  s.lineTo(x0 + r, y1); s.quadraticCurveTo(x0, y1, x0, y1 - r);
  s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
}

function extrudar(shape, prof, bev, seg = 5, curva = 18) {
  const g = new ExtrudeGeometry(shape, {
    depth: Math.max(0.01, prof - 2 * bev), bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev,
    bevelSegments: seg, curveSegments: curva,
  });
  g.translate(0, 0, -(prof - 2 * bev) / 2);
  return g;
}

// Ajusta a textura às coordenadas da face (UV da tampa = x,y em mm).
function encaixarTextura(tex, x0, y0, x1, y1) {
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(1 / (x1 - x0), 1 / (y1 - y0));
  tex.offset.set(-x0 / (x1 - x0), -y0 / (y1 - y0));
  return tex;
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

// ---------- texturas desenhadas ----------
// Teclado de borracha: travar (cima), porta-malas (meio), destravar (baixo).
function texturaTeclado(pw, ph) {
  const esc = 24;
  const [c, g] = canvas(Math.round(pw * esc), Math.round(ph * esc));
  const w = c.width, h = c.height;
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#202024'); grad.addColorStop(1, '#0f0f11');
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  // granulado fosco da borracha
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = 'rgba(255,255,255,' + (Math.random() * 0.035) + ')';
    g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
  }
  g.strokeStyle = '#f2f2f2'; g.lineWidth = 0.55 * esc; g.lineCap = 'round'; g.lineJoin = 'round';
  const cx = w / 2;
  // As posições seguem a foto (de cima para baixo, em mm a partir do topo do teclado).
  const y = (mm) => mm * esc;
  // cadeado fechado
  function cadeado(cy, aberto) {
    const bw = 5.2 * esc, bh = 4.4 * esc, r = 1.1 * esc;
    const x0 = cx - bw / 2, y0 = cy - bh / 2 + 1.4 * esc;
    g.beginPath();
    g.moveTo(x0 + r, y0); g.lineTo(x0 + bw - r, y0); g.quadraticCurveTo(x0 + bw, y0, x0 + bw, y0 + r);
    g.lineTo(x0 + bw, y0 + bh - r); g.quadraticCurveTo(x0 + bw, y0 + bh, x0 + bw - r, y0 + bh);
    g.lineTo(x0 + r, y0 + bh); g.quadraticCurveTo(x0, y0 + bh, x0, y0 + bh - r);
    g.lineTo(x0, y0 + r); g.quadraticCurveTo(x0, y0, x0 + r, y0); g.stroke();
    g.beginPath();
    const ar = 1.7 * esc;
    if (aberto) { g.moveTo(cx - ar, y0); g.lineTo(cx - ar, y0 - 1.6 * esc); g.arc(cx, y0 - 1.6 * esc, ar, Math.PI, 0.05 * Math.PI, false); }
    else { g.moveTo(cx - ar, y0); g.lineTo(cx - ar, y0 - 1.6 * esc); g.arc(cx, y0 - 1.6 * esc, ar, Math.PI, 0, false); g.lineTo(cx + ar, y0); }
    g.stroke();
    g.beginPath(); g.moveTo(cx, y0 + 1.5 * esc); g.lineTo(cx, y0 + 2.8 * esc); g.stroke();
  }
  // carro com o porta-malas aberto
  function carro(cy) {
    const s = esc;
    g.beginPath();
    g.moveTo(cx - 4.2 * s, cy + 1.2 * s);
    g.lineTo(cx - 4.4 * s, cy + 0.1 * s);
    g.quadraticCurveTo(cx - 4.2 * s, cy - 0.6 * s, cx - 3.2 * s, cy - 0.7 * s);
    g.lineTo(cx - 1.9 * s, cy - 2.0 * s); g.lineTo(cx + 1.2 * s, cy - 2.0 * s); g.lineTo(cx + 2.4 * s, cy - 0.6 * s);
    g.lineTo(cx + 4.2 * s, cy - 0.4 * s);
    g.lineTo(cx + 4.4 * s, cy + 1.2 * s);
    g.lineTo(cx + 3.3 * s, cy + 1.2 * s);
    g.moveTo(cx + 1.5 * s, cy + 1.2 * s); g.lineTo(cx - 1.9 * s, cy + 1.2 * s);
    g.moveTo(cx - 3.6 * s, cy + 1.2 * s); g.lineTo(cx - 4.2 * s, cy + 1.2 * s);
    g.stroke();
    g.beginPath(); g.arc(cx - 2.75 * s, cy + 1.3 * s, 0.85 * s, Math.PI, 0); g.stroke();
    g.beginPath(); g.arc(cx + 2.4 * s, cy + 1.3 * s, 0.85 * s, Math.PI, 0); g.stroke();
    // tampa levantada
    g.beginPath(); g.moveTo(cx + 3.6 * s, cy - 0.5 * s); g.quadraticCurveTo(cx + 4.4 * s, cy - 1.8 * s, cx + 4.6 * s, cy - 2.6 * s); g.stroke();
  }
  cadeado(y(7.5), false);
  carro(y(24));
  cadeado(y(39.5), true);
  // frisos entre os botões (relevo)
  [15.5, 31.5].forEach((mm) => {
    const yy = y(mm);
    g.fillStyle = '#060607'; g.fillRect(w * 0.18, yy - 0.9 * esc, w * 0.64, 1.8 * esc);
    g.fillStyle = 'rgba(255,255,255,.10)'; g.fillRect(w * 0.18, yy - 0.9 * esc, w * 0.64, 0.35 * esc);
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  // canvas tem y para baixo; a geometria, para cima
  t.flipY = true;
  return t;
}

// Lâmina HU66: aço com a trilha ondulada fresada no meio.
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

  // Corpo: cantos de cima mais retos, base levemente afunilada.
  // O lado esquerdo tem o canal da lâmina: o miolo é mais estreito ali e
  // duas paredes finas (frente e verso) fecham o canal, como na chave real.
  const s = new Shape();
  const rt = 8.5, rb = 9.5, wb = W / 2 - 1.4, xi = -W / 2 + RASGO;
  s.moveTo(-wb + rb, BASE);
  s.lineTo(wb - rb, BASE);
  s.quadraticCurveTo(wb, BASE, wb + 0.5, BASE + rb);
  s.lineTo(W / 2, TOPO - rt);
  s.quadraticCurveTo(W / 2, TOPO, W / 2 - rt, TOPO);
  s.lineTo(xi + rt - RASGO, TOPO);
  s.quadraticCurveTo(xi, TOPO, xi, TOPO - rt + RASGO);
  s.lineTo(xi, RASGO_FIM);
  s.quadraticCurveTo(xi, RASGO_FIM - 2, -W / 2, RASGO_FIM - 3);
  s.lineTo(-wb - 0.5, BASE + rb);
  s.quadraticCurveTo(-wb, BASE, -wb + rb, BASE);
  const corpo = new Mesh(extrudar(s, T, BEV, 6, 24), mat.plastico);
  chave.add(corpo);

  const lab = new Shape();
  lab.moveTo(xi + 1.5, RASGO_FIM - 3);
  lab.lineTo(xi + 1.5, TOPO);
  lab.lineTo(-W / 2 + rt, TOPO);
  lab.quadraticCurveTo(-W / 2, TOPO, -W / 2, TOPO - rt);
  lab.lineTo(-W / 2, RASGO_FIM - 3);
  lab.lineTo(xi + 1.5, RASGO_FIM - 3);
  [1, -1].forEach((lado) => {
    const l = new Mesh(extrudar(lab, LABIO, 0.7, 4, 16), mat.plastico);
    l.position.z = lado * (T / 2 - LABIO / 2);
    chave.add(l);
  });
  // fundo do canal (escuro), visível quando a lâmina está aberta
  const fundo = new Mesh(new BoxGeometry(0.4, TOPO - RASGO_FIM, T - 2 * LABIO + 0.2), mat.fosco);
  fundo.position.set(xi - 0.25, (TOPO + RASGO_FIM) / 2, 0);
  chave.add(fundo);

  // Teclado de borracha (posição e tamanho da foto).
  const px0 = -7.2, px1 = 12.6, py0 = BASE + 4.5, py1 = TOPO - 22.5;
  const teclado = retArredondado(px0, py0, px1, py1, 4.2);
  const texTeclado = encaixarTextura(texturaTeclado(px1 - px0, py1 - py0), px0, py0, px1, py1);
  const matTeclado = new MeshPhysicalMaterial({ map: texTeclado, roughness: 0.7, metalness: 0, clearcoat: 0.15, clearcoatRoughness: 0.6 });
  const tec = new Mesh(extrudar(teclado, 1.6, 0.6, 4, 12), [matTeclado, mat.borracha]);
  tec.position.z = T / 2 - 0.2;
  chave.add(tec);
  // moldura (degrau) em volta do teclado
  const moldura = new Mesh(extrudar(retArredondado(px0 - 0.9, py0 - 0.9, px1 + 0.9, py1 + 0.9, 5), 0.8, 0.3, 3, 12), mat.plasticoFosco);
  moldura.position.z = T / 2 - 0.3;
  chave.add(moldura);

  // Botão cromado que solta a lâmina (perto do pivô).
  const botao = new Group();
  const base = new Mesh(new CylinderGeometry(4.1, 4.1, 1.4, 48), mat.cromo);
  base.rotation.x = Math.PI / 2;
  const domo = new Mesh(new SphereGeometry(4.1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), mat.cromo);
  domo.rotation.x = Math.PI / 2; domo.scale.set(1, 0.45, 1); domo.position.z = 0.7;
  botao.add(base, domo);
  botao.position.set(-3.5, TOPO - 8, T / 2 - 0.3);
  chave.add(botao);

  // LED.
  const led = new Mesh(new SphereGeometry(0.75, 20, 12), mat.led);
  led.scale.z = 0.5; led.position.set(10.5, TOPO - 9.5, T / 2 + 0.05);
  chave.add(led);

  // Argola cromada embaixo.
  const ext = retArredondado(-10.5, BASE - 7.5, 10.5, BASE + 3, 6.5);
  ext.holes.push(retArredondado(-7.6, BASE - 5, 7.6, BASE + 5, 4));
  const argola = new Mesh(extrudar(ext, 4.2, 1.0, 5, 24), mat.cromo);
  chave.add(argola);

  // Verso: medalhão cromado (sem marca) e a emenda das duas metades.
  const medalhao = new Group();
  const aro = new Mesh(new CylinderGeometry(6.6, 6.6, 1.2, 64), mat.cromo);
  aro.rotation.x = Math.PI / 2;
  const centro = new Mesh(new CylinderGeometry(5.2, 5.2, 1.3, 64), mat.preto);
  centro.rotation.x = Math.PI / 2;
  const anel = new Mesh(new CylinderGeometry(3.4, 3.4, 1.35, 64), mat.cromo);
  anel.rotation.x = Math.PI / 2;
  const miolo = new Mesh(new CylinderGeometry(2.6, 2.6, 1.4, 64), mat.preto);
  miolo.rotation.x = Math.PI / 2;
  medalhao.add(aro, centro, anel, miolo);
  medalhao.position.set(1, TOPO - 18, -T / 2 + 0.3);
  chave.add(medalhao);
  const emenda = new Mesh(new BoxGeometry(W - 3, 0.35, 0.4), mat.fosco);
  emenda.position.set(0, -2, -T / 2 - 0.05);
  chave.add(emenda);

  // Lâmina HU66 (gira em volta do pivô, no plano da chave).
  const lam = new Shape();
  const lw = LAMINA_LARG / 2;
  lam.moveTo(-lw - 0.6, 2.6);
  lam.lineTo(lw + 0.6, 2.6);
  lam.lineTo(lw + 0.6, -1.5); lam.lineTo(lw, -2.6);
  lam.lineTo(lw, -LAMINA_COMP + 2.2);
  lam.lineTo(lw - 1.6, -LAMINA_COMP);
  lam.lineTo(-lw + 1.6, -LAMINA_COMP);
  lam.lineTo(-lw, -LAMINA_COMP + 2.2);
  lam.lineTo(-lw, -2.6); lam.lineTo(-lw - 0.6, -1.5);
  lam.lineTo(-lw - 0.6, 2.6);
  const texLam = encaixarTextura(texturaLamina(LAMINA_LARG, LAMINA_COMP + 2.6), -lw, -LAMINA_COMP, lw, 2.6);
  texLam.flipY = true;
  const matLamFace = new MeshStandardMaterial({ map: texLam, bumpMap: texLam, bumpScale: 0.6, metalness: 1, roughness: 0.28, envMapIntensity: 1.2 });
  const lamGeo = extrudar(lam, LAMINA_ESP, 0.35, 2, 4);
  lamGeo.rotateY(Math.PI / 2); // face larga virada para o lado, como na chave real
  const lamina = new Mesh(lamGeo, [matLamFace, mat.aco]);
  const pivo = new Group();
  pivo.position.set(PIVO.x, PIVO.y, 0);
  pivo.add(lamina);
  chave.add(pivo);

  return { chave, pivo, botao };
}

// ---------- animação ----------
const CICLO = 10; // segundos
function suave(x) { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x); }
// mola: passa do ponto e volta (tranco da lâmina abrindo)
function mola(x) {
  if (x <= 0) return 0;
  if (x < 0.4) { const u = 1 - x / 0.4; return 1 - u * u * u; }
  if (x >= 1) return 1;
  const d = x - 0.4;
  return 1 - 0.03 * Math.exp(-7 * d) * Math.sin(28 * d);
}

function estado(t) {
  // 0–1.2 parado de frente · 1.2 aperta o botão · 1.35–2.4 abre ·
  // 2.6–7 dá uma volta inteira · 7.6–8.6 fecha · resto parado.
  const aperto = t > 1.15 && t < 1.55 ? Math.sin(((t - 1.15) / 0.4) * Math.PI) : 0;
  let abre;
  if (t < 1.35) abre = 0;
  else if (t < 7.6) abre = mola((t - 1.35) / 1.05);
  else if (t < 8.6) abre = 1 - suave((t - 7.6) / 1.0);
  else abre = 0;
  const volta = suave((t - 2.6) / 4.4) * Math.PI * 2;
  return { aperto, abre, volta };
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
    plastico: new MeshPhysicalMaterial({ color: 0x0a0a0b, roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 0.9 }),
    plasticoFosco: new MeshPhysicalMaterial({ color: 0x0c0c0d, roughness: 0.55, clearcoat: 0.4, clearcoatRoughness: 0.4 }),
    borracha: new MeshStandardMaterial({ color: 0x141416, roughness: 0.8 }),
    fosco: new MeshStandardMaterial({ color: 0x050505, roughness: 0.9 }),
    preto: new MeshPhysicalMaterial({ color: 0x0b0b0c, roughness: 0.2, clearcoat: 1 }),
    cromo: new MeshStandardMaterial({ color: 0xf2f2f2, metalness: 1, roughness: 0.08, envMapIntensity: 1.4 }),
    aco: new MeshStandardMaterial({ color: 0xcfd3d8, metalness: 1, roughness: 0.3 }),
    led: new MeshStandardMaterial({ color: 0x2a0a0a, roughness: 0.2, emissive: new Color(0x3a0000), emissiveIntensity: 0.6 }),
  };
  const { chave, pivo, botao } = criarModelo(mat);
  const palco = new Group();
  palco.add(chave);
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
    pivo.rotation.z = -Math.PI * e.abre;
    botao.position.z = T / 2 - 0.3 - 0.9 * e.aperto;
    // Mantém o conjunto centrado: fechada a chave é mais baixa; aberta, mais alta.
    const a = Math.min(1, Math.max(0, e.abre));
    const centro = -5 + 26 * a;
    cam.position.z = (222 + 95 * a) * (opcoes.zoom || 1); // afasta a câmera quando a lâmina sai
    palco.position.y = -centro + Math.sin(t * 1.3) * 1.2;
    palco.rotation.y = 0.42 + e.volta + Math.sin(t * 0.8) * 0.05;
    palco.rotation.x = 0.1;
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
