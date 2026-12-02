// Scene, camera, animation loop and the window.rangerModel state API.
//
// URL parameters (all optional):
//   ?view=front34|rear34|side|front|rear|top   starting camera
//   ?orbit=0                                   no automatic orbit
//   ?hud=0                                     hide the small gear / charge readout
//   ?panel=1                                   start with the demo panel open
//   ?zoom=0.8                                  start zoomed (below 1 is closer)
//   ?fov=19                                    lens angle in degrees (default 19)
//   ?embed=1                                   for an iframe: no readout or demo panel, auto-orbit,
//                                              transparent background, x-ray with labels on, the
//                                              demo loop running, and X-ray / Labels buttons
//   ?xray=0 | ?xray=1                          start painted / in x-ray
//   ?labels=0                                  start with the x-ray labels off
//   ?demo=1 | ?demo=0                          illustrative data loop on / off (on by default in embed)
//   ?bg=1b1d20                                 solid background colour (hex, no #)
//   ?state={"headlights":true,...}             starting state (URL-encoded JSON)

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildTruck, SPEC } from './truck.js';
import { buildEV } from './ev.js';
import { LABELS } from './ev.js';
import { createLabels } from './labels.js';
import { demoState } from './demo.js';
import { createPanel } from './panel.js';

const params = new URLSearchParams(location.search);
const container = document.getElementById('stage');
const hud = document.getElementById('hud');
const embed = params.get('embed') === '1';
{
  // background: the page gradient by default, transparent when embedded, or ?bg=<hex>
  const bg = (params.get('bg') || '').replace(/^#/, '');
  const solid = /^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(bg) ? `#${bg}` : embed ? 'transparent' : null;
  if (solid) {
    container.style.background = solid;
    document.documentElement.style.background = solid;
    document.body.style.background = solid;
  }
}

// ------------------------------------------------------------------ scene

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.NeutralToneMapping; // keeps the red red where ACES bleaches it
renderer.toneMappingExposure = 1.0;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const key = new THREE.DirectionalLight(0xffffff, 1.15);
key.position.set(120, 260, -160);
scene.add(key);
// Fills so the body sides are not left flat and dark. They sit well above the
// usual camera height: a light mirror-opposite a low camera puts a blown-out
// glancing highlight across the hood and roof.
for (const [x, y, z, intensity] of [[150, 200, 210, 0.75], [-190, 200, -190, 0.85], [-160, 200, 200, 0.55]]) {
  const fill = new THREE.DirectionalLight(0xf3f0ea, intensity);
  fill.position.set(x, y, z);
  scene.add(fill);
}
scene.add(new THREE.HemisphereLight(0xdfe6f0, 0x1a1c1f, 0.75));

const { root: truck, parts, rig } = buildTruck();
scene.add(truck);

// Reflections are set per material instead of scene-wide: the chrome wants a
// lot of environment, the paint only a little (or the red washes out to pink).
truck.traverse((obj) => {
  if (!obj.isMesh || !obj.material.isMeshStandardMaterial) return;
  obj.material.envMap = envMap;
  obj.material.envMapIntensity = 0.45;
});
rig.materials.red.envMapIntensity = 0.22;
rig.materials.tan.envMapIntensity = 0.3;
rig.materials.chrome.envMapIntensity = 1.6;
rig.materials.glass.envMapIntensity = 0.9;

// ---- x-ray mode: the body fades to a ghost with its edges drawn, and the EV
// parts (ev.js) appear inside. With x-ray off the EV group is hidden and every
// body material is exactly as it was built.
const XRAY_OPACITY = 0.15;
const KEEP_SOLID = new Set([rig.materials.rubber, rig.materials.steel]); // tyres and wheels stay
const isWheelPart = (obj) => {
  for (let o = obj; o; o = o.parent) if (/^wheel_[fr][lr]/.test(o.name)) return true;
  return false;
};
// the dark underbody and trim stack up into a black mass unless they go fainter still
const XRAY_FAINTER = new Set([rig.materials.dark, rig.materials.black, rig.materials.vinyl, rig.materials.seat]);
const xrayMaterials = new Map(); // material -> how it was built
const xrayEdgeMaterial = new THREE.LineBasicMaterial({ color: 0xffd2c8, transparent: true, opacity: 0, depthWrite: false });
const xrayEdges = [];
{
  const SKIP_OUTLINE = /^(cab_|steering|chassis|wheel_|two_tone|body_crease|door_.*_(band|crease))/;
  const hosts = [];
  truck.traverse((obj) => {
    if (!obj.isMesh) return;
    const m = obj.material;
    if (!KEEP_SOLID.has(m) && !xrayMaterials.has(m)) {
      xrayMaterials.set(m, { transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite });
    }
    // outline the real panels, not decals, wheels or cabin clutter
    const type = obj.geometry.type;
    if ((type === 'ExtrudeGeometry' || type === 'BoxGeometry') && !isWheelPart(obj) && !SKIP_OUTLINE.test(obj.name)) hosts.push(obj);
  });
  // each outline is a child of its mesh so it follows doors, tailgate and tonneau
  for (const host of hosts) {
    const lines = new THREE.LineSegments(new THREE.EdgesGeometry(host.geometry, 30), xrayEdgeMaterial);
    lines.visible = false;
    host.add(lines);
    xrayEdges.push(lines);
  }
}

const ev = buildEV();
ev.group.visible = false;
ev.group.traverse((obj) => {
  if (!obj.isMesh || !obj.material.isMeshStandardMaterial) return;
  obj.material.envMap = envMap;
  obj.material.envMapIntensity = 0.5;
});
truck.add(ev.group);
Object.assign(parts, ev.parts);

let xrayApplied = -1;
function applyXray(t) {
  if (Math.abs(t - xrayApplied) < 0.002) return;
  xrayApplied = t;
  const on = t > 0.002;
  for (const [m, built] of xrayMaterials) {
    const ghost = Math.min(built.opacity, XRAY_OPACITY) * (built.transparent ? 0.6 : 1) * (XRAY_FAINTER.has(m) ? 0.35 : 1);
    const transparent = on || built.transparent;
    if (m.transparent !== transparent) { m.transparent = transparent; m.needsUpdate = true; }
    m.opacity = built.opacity + (ghost - built.opacity) * t;
    m.depthWrite = on ? false : built.depthWrite;
  }
  xrayEdgeMaterial.opacity = 0.42 * t;
  for (const lines of xrayEdges) lines.visible = on;
  ev.group.visible = on;
}

// Ground: a faint lit pool, a soft contact shadow, and the charge ring.
function canvasTex(size, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function groundPlane(sizeX, sizeZ, tex, y, extra = {}) {
  const geo = new THREE.PlaneGeometry(sizeX, sizeZ);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, ...extra });
  const m = new THREE.Mesh(geo, mat);
  m.position.y = y;
  scene.add(m);
  return m;
}
const CENTER_X = (87 - 101.5) / 2; // middle of the truck's length

const pool = groundPlane(900, 900, canvasTex(256, (c, s) => {
  const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(120,128,138,0.30)');
  g.addColorStop(0.45, 'rgba(90,96,104,0.12)');
  g.addColorStop(1, 'rgba(60,64,70,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, s, s);
}), 0);
pool.position.x = CENTER_X;

// Soft shadow: a blurred rounded rectangle the size of the footprint. Drawn
// with canvas shadowBlur (works everywhere, unlike ctx.filter).
const SHADOW_SIZE = 320; // inches covered by the shadow texture
const shadow = groundPlane(SHADOW_SIZE, SHADOW_SIZE, canvasTex(512, (c, s) => {
  const k = s / SHADOW_SIZE;
  const w = SPEC.length * 0.97 * k;
  const h = SPEC.width * 0.98 * k;
  for (const [blur, alpha] of [[70, 0.55], [26, 0.75]]) {
    c.shadowColor = `rgba(0,0,0,${alpha})`;
    c.shadowBlur = blur;
    c.shadowOffsetX = s * 2;
    c.beginPath();
    c.roundRect((s - w) / 2 - s * 2, (s - h) / 2, w, h, 14);
    c.fill();
  }
}), 0.05);
shadow.position.x = CENTER_X;

// State-of-charge ring: a thin rounded-rectangle track on the ground around
// the truck. It fills clockwise starting beside the charge port.
const RING = { halfL: 106, halfW: 45, corner: 30, width: 1.1, samples: 320 };
function ringPath() {
  const { halfL, halfW, corner: r } = RING;
  const path = new THREE.Path();
  path.moveTo(-halfL + r, -halfW);
  path.lineTo(halfL - r, -halfW);
  path.absarc(halfL - r, -halfW + r, r, -Math.PI / 2, 0, false);
  path.lineTo(halfL, halfW - r);
  path.absarc(halfL - r, halfW - r, r, 0, Math.PI / 2, false);
  path.lineTo(-halfL + r, halfW);
  path.absarc(-halfL + r, halfW - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(-halfL, -halfW + r);
  path.absarc(-halfL + r, -halfW + r, r, Math.PI, Math.PI * 1.5, false);
  return path.getSpacedPoints(RING.samples); // closed: last point == first
}
function ribbonGeometry(points, width) {
  const pos = [];
  const index = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(i - 1, 0)];
    const b = points[Math.min(i + 1, n - 1)];
    const tx = b.x - a.x;
    const ty = b.y - a.y;
    const len = Math.hypot(tx, ty) || 1;
    const nx = (-ty / len) * (width / 2);
    const ny = (tx / len) * (width / 2);
    // path (x, y) maps to world (x, z)
    pos.push(points[i].x + nx, 0, points[i].y + ny, points[i].x - nx, 0, points[i].y - ny);
    if (i < n - 1) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  return geo;
}
const ringPoints = ringPath();
const ringMat = (color, opacity) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide,
});
const socTrack = new THREE.Mesh(ribbonGeometry(ringPoints, RING.width), ringMat(0xffffff, 0.09));
const socFill = new THREE.Mesh(ribbonGeometry(ringPoints, RING.width * 1.5), ringMat(0x35d07f, 0.55));
for (const m of [socTrack, socFill]) {
  m.position.set(CENTER_X, 0.12, 0);
  scene.add(m);
}
socTrack.name = 'soc_track';
socFill.name = 'soc_ring';
parts.soc_ring = socFill;

// ------------------------------------------------------------------ camera

// A fairly long lens from further back: a wide one up close balloons the near
// corner and makes the truck read wider than it is.
const camera = new THREE.PerspectiveCamera(Number(params.get('fov')) || 19, 1, 5, 4000);
const center = new THREE.Vector3(CENTER_X, 27, 0); // what the camera orbits
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(center);
controls.enablePan = false;
controls.enableZoom = false;   // zoom is handled below so auto-fit keeps working
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.rotateSpeed = 0.7;
controls.minPolarAngle = 0.02;
controls.maxPolarAngle = Math.PI / 2 - 0.035;
controls.autoRotateSpeed = 0.55; // about 110 s per lap

// View angles: az = degrees round from the nose towards the driver side,
// el = degrees above the horizon.
const VIEWS = {
  front34: { az: 38, el: 10 },
  rear34: { az: -142, el: 12 },
  rear34left: { az: 142, el: 12 },
  side: { az: 90, el: 6 },
  front: { az: 0, el: 8 },
  rear: { az: 180, el: 10 },
  top: { az: 60, el: 62 },
  above: { az: -90, el: 88.5 }, // plan view: nose to the right, driver side up
};
const rad = THREE.MathUtils.degToRad;
const dirFrom = (az, el) => new THREE.Vector3(
  Math.cos(rad(el)) * Math.cos(rad(az)), Math.sin(rad(el)), -Math.cos(rad(el)) * Math.sin(rad(az)));
const anglesOf = (dir) => ({
  az: THREE.MathUtils.radToDeg(Math.atan2(-dir.z, dir.x)),
  el: THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1))),
});

// Points the camera must keep in frame: the truck's bounding box corners plus
// the ground ring.
const fitPoints = [];
{
  // Explicit box (not Box3.setFromObject: the lamp glow sprites would inflate it).
  const xs = [-101.5, 87];
  const ys = [0, SPEC.height];
  const zs = [-43, 43]; // out to the mirrors
  for (const x of xs) for (const y of ys) for (const z of zs) fitPoints.push(new THREE.Vector3(x, y, z));
  for (let i = 0; i < ringPoints.length; i += 8) {
    fitPoints.push(new THREE.Vector3(ringPoints[i].x + CENTER_X, 0, ringPoints[i].y));
  }
}

// Fit for a viewing direction `dir` (unit vector, truck -> camera): the
// smallest distance that keeps every fit point in frame with a margin, plus
// the sideways / vertical shift that centres the truck in the viewport.
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _rel = new THREE.Vector3();
const WORLD_UP = new THREE.Vector3(0, 1, 0);
function fitView(dir) {
  const tanV = Math.tan(rad(camera.fov) / 2) * 0.88;
  const tanH = Math.tan(rad(camera.fov) / 2) * camera.aspect * 0.92;
  _right.crossVectors(WORLD_UP, dir).normalize();
  _up.crossVectors(dir, _right);
  // For each screen axis track the tightest bound from both edges.
  let top = -Infinity, bottom = -Infinity, rightEdge = -Infinity, leftEdge = -Infinity;
  for (const p of fitPoints) {
    _rel.subVectors(p, center);
    const toward = _rel.dot(dir);
    const u = _rel.dot(_right) / tanH;
    const v = _rel.dot(_up) / tanV;
    top = Math.max(top, v + toward);
    bottom = Math.max(bottom, -v + toward);
    rightEdge = Math.max(rightEdge, u + toward);
    leftEdge = Math.max(leftEdge, -u + toward);
  }
  return {
    distance: Math.max((top + bottom) / 2, (rightEdge + leftEdge) / 2),
    shiftUp: ((top - bottom) / 2) * tanV,
    shiftRight: ((rightEdge - leftEdge) / 2) * tanH,
  };
}
// Move the orbit target towards the point that centres the fitted view.
function aimTarget(dir, fit, blend) {
  _rel.copy(center).addScaledVector(_up, fit.shiftUp).addScaledVector(_right, fit.shiftRight);
  controls.target.lerp(_rel, blend);
}

let zoom = THREE.MathUtils.clamp(Number(params.get('zoom')) || 1, 0.2, 2.2);                 // user zoom on top of the auto-fit distance
let distance = 0;             // current smoothed camera distance
let viewTween = null;         // { from, to, t }
let autoOrbit = params.get('orbit') !== '0';
let resumeOrbitAt = 0;
const clampZoom = (z) => THREE.MathUtils.clamp(z, 0.3, 2.2);

function currentDir() {
  return new THREE.Vector3().subVectors(camera.position, controls.target).normalize();
}
// Jump straight to a direction, fitted and centred.
function snapCamera(dir) {
  const fit = fitView(dir);
  aimTarget(dir, fit, 1);
  distance = fit.distance * zoom;
  camera.position.copy(controls.target).addScaledVector(dir, distance);
  camera.lookAt(controls.target);
}
function setView(view, { immediate = false } = {}) {
  const to = typeof view === 'string' ? VIEWS[view] : view;
  if (!to || !Number.isFinite(to.az) || !Number.isFinite(to.el)) return false;
  if (immediate) {
    viewTween = null;
    snapCamera(dirFrom(to.az, to.el));
    controls.update();
  } else {
    viewTween = { from: anglesOf(currentDir()), to: { az: to.az, el: to.el }, t: 0 };
  }
  return true;
}
function setAutoOrbit(on) {
  autoOrbit = !!on;
  controls.autoRotate = autoOrbit;
}

controls.addEventListener('start', () => {
  controls.autoRotate = false;
  viewTween = null;
  resumeOrbitAt = Infinity;
});
controls.addEventListener('end', () => {
  resumeOrbitAt = performance.now() + 5000;
});

// wheel + pinch zoom
renderer.domElement.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoom = clampZoom(zoom * Math.exp(e.deltaY * 0.0012));
}, { passive: false });
const touches = new Map();
let pinchStart = null;
const pinchSpan = () => {
  const [a, b] = [...touches.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
};
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch') return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touches.size === 2) pinchStart = { span: pinchSpan(), zoom };
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!touches.has(e.pointerId)) return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touches.size === 2 && pinchStart) zoom = clampZoom((pinchStart.zoom * pinchStart.span) / Math.max(pinchSpan(), 1));
});
for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
  renderer.domElement.addEventListener(type, (e) => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinchStart = null;
  });
}

function resize() {
  const w = container.clientWidth || window.innerWidth;
  const h = container.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
if ('ResizeObserver' in window) new ResizeObserver(resize).observe(container);

// ------------------------------------------------------------------ state

const state = {
  doors: { driver: false, passenger: false },
  tailgate: false,
  headlights: false,
  brake: false,
  reverse: false,
  turn: null,
  charging: false,
  soc: 80,
  gear: 'P',
  speedMph: 0,
  tonneau: true,
  xray: false,
  labels: true,       // part labels, shown only while x-ray is on
  // Live data for x-ray. null means "no data" and is drawn as such.
  motorTempC: null,
  inverterTempC: null,
  packTempC: null,
  cellV: null,        // 36 cell voltages, module 1 first
  packAmps: null,     // positive = discharge
  contactor: null,
  pump: null,
  dcdcVolts: null,
};
const LIVE_NUMBERS = ['motorTempC', 'inverterTempC', 'packTempC', 'packAmps', 'dcdcVolts'];
const LIVE_FLAGS = ['contactor', 'pump'];

// Animated values that chase the state.
const anim = {
  doorDriver: 0, doorPassenger: 0, tailgate: 0, chargeDoor: 0,
  headlights: 0, tailL: 0, tailR: 0, turnL: 0, turnR: 0, reverse: 0, charge: 0,
  soc: state.soc, speed: 0, wheelAngle: 0, tonneau: 1, xray: 0,
};

const isBool = (v) => typeof v === 'boolean';
const TURNS = ['left', 'right', 'hazard'];
const GEARS = ['P', 'R', 'N', 'D'];

// Merge a partial state. Unknown fields and wrong-typed values are ignored;
// missing fields are left as they are.
function setState(patch, { immediate = false } = {}) {
  if (patch && typeof patch === 'object') {
    if (patch.doors && typeof patch.doors === 'object') {
      if (isBool(patch.doors.driver)) state.doors.driver = patch.doors.driver;
      if (isBool(patch.doors.passenger)) state.doors.passenger = patch.doors.passenger;
    }
    for (const k of ['tailgate', 'headlights', 'brake', 'reverse', 'charging', 'tonneau', 'xray', 'labels']) {
      if (isBool(patch[k])) state[k] = patch[k];
    }
    if (patch.turn === null || TURNS.includes(patch.turn)) state.turn = patch.turn;
    if (Number.isFinite(patch.soc)) state.soc = THREE.MathUtils.clamp(patch.soc, 0, 100);
    if (GEARS.includes(patch.gear)) state.gear = patch.gear;
    if (Number.isFinite(patch.speedMph)) state.speedMph = patch.speedMph;
    // live data: a number sets it, an explicit null clears it back to "no data"
    for (const k of LIVE_NUMBERS) if (patch[k] === null || Number.isFinite(patch[k])) state[k] = patch[k];
    for (const k of LIVE_FLAGS) if (patch[k] === null || isBool(patch[k])) state[k] = patch[k];
    if (patch.cellV === null) state.cellV = null;
    else if (Array.isArray(patch.cellV) && patch.cellV.length === 36) {
      state.cellV = patch.cellV.map((v) => (Number.isFinite(v) ? v : null));
    }
  }
  ev.apply(state);
  if (immediate) step(1000);
  updateHud();
  for (const fn of listeners) fn(getState());
  return getState();
}
function getState() {
  return { ...state, doors: { ...state.doors }, cellV: state.cellV ? [...state.cellV] : null };
}
const listeners = new Set();

function updateHud() {
  if (!hud) return;
  hud.querySelector('[data-hud=gear]').innerHTML = GEARS
    .map((g) => `<span class="${g === state.gear ? 'on' : ''}">${g}</span>`).join('');
  hud.querySelector('[data-hud=soc]').textContent = `${Math.round(state.soc)}%${state.charging ? ' charging' : ''}`;
  hud.querySelector('[data-hud=speed]').textContent = `${Math.round(Math.abs(state.speedMph))} mph`;
}

// ------------------------------------------------------------------ animation

const DOOR_OPEN = rad(62);
const TAILGATE_OPEN = Math.PI / 2;
const CHARGE_DOOR_OPEN = rad(115);
const BLINK_PERIOD = 0.72; // seconds, about 83 flashes a minute
const M = rig.materials;
const SOC_COLORS = { ok: new THREE.Color(0x35d07f), low: new THREE.Color(0xf2a33a), critical: new THREE.Color(0xe5484d) };
const socIndexCount = socFill.geometry.index.count;
let clock = 0;

const chase = (cur, to, rate, dt) => cur + (to - cur) * (1 - Math.exp(-rate * dt));
// Lamp glows are billboards. Each is floated a few inches towards the camera
// (so the body does not cut it in half) and faded by how squarely its lamp
// faces the camera, down to nothing from behind.
const viewDir = new THREE.Vector3(1, 0, 0); // truck -> camera, updated every frame
const setGlow = (key, v) => {
  for (const { sprite, material, origin, facing } of rig.glows[key]) {
    material.opacity = v * THREE.MathUtils.smoothstep(facing.dot(viewDir), 0.02, 0.45);
    sprite.position.copy(origin).addScaledVector(viewDir, 5);
  }
};

function step(dt) {
  clock += Math.min(dt, 0.1);

  // hinged panels
  anim.doorDriver = chase(anim.doorDriver, state.doors.driver ? 1 : 0, 5, dt);
  anim.doorPassenger = chase(anim.doorPassenger, state.doors.passenger ? 1 : 0, 5, dt);
  anim.tailgate = chase(anim.tailgate, state.tailgate ? 1 : 0, 5, dt);
  anim.chargeDoor = chase(anim.chargeDoor, state.charging ? 1 : 0, 6, dt);
  rig.doorPivots.driver.rotation.y = -DOOR_OPEN * anim.doorDriver;
  rig.doorPivots.passenger.rotation.y = DOOR_OPEN * anim.doorPassenger;
  rig.tailgatePivot.rotation.z = TAILGATE_OPEN * anim.tailgate;
  rig.chargePivot.rotation.y = -CHARGE_DOOR_OPEN * anim.chargeDoor;

  // x-ray
  anim.xray = chase(anim.xray, state.xray ? 1 : 0, 6, dt);
  applyXray(anim.xray < 0.003 ? 0 : anim.xray > 0.997 ? 1 : anim.xray);
  if (anim.xray > 0.003) ev.tick(Math.min(dt, 0.1), clock, state);

  // tonneau: 1 = covering the bed, 0 = rolled up against the cab
  anim.tonneau = chase(anim.tonneau, state.tonneau ? 1 : 0, 4, dt);
  const cover = Math.max(anim.tonneau, 0.001);
  rig.tonneau.cover.scale.x = cover;
  rig.tonneau.cover.visible = anim.tonneau > 0.03;
  rig.tonneau.roll.visible = anim.tonneau < 0.97;
  rig.tonneau.roll.position.x = Math.min(-3, -rig.tonneau.length * cover);

  // lamps. US-style rear: the red lamp is tail, stop and turn in one.
  const blinkOn = (clock % BLINK_PERIOD) < BLINK_PERIOD / 2;
  const turning = { L: state.turn === 'left' || state.turn === 'hazard', R: state.turn === 'right' || state.turn === 'hazard' };
  const running = state.headlights ? 0.22 : 0;
  const tailLevel = (side) => (turning[side] ? (blinkOn ? 1 : running) : state.brake ? 1 : running);
  const turnLevel = (side) => (turning[side] ? (blinkOn ? 1 : 0) : state.headlights ? 0.28 : 0);
  const fast = 22;
  anim.headlights = chase(anim.headlights, state.headlights ? 1 : 0, 10, dt);
  anim.tailL = chase(anim.tailL, tailLevel('L'), fast, dt);
  anim.tailR = chase(anim.tailR, tailLevel('R'), fast, dt);
  anim.turnL = chase(anim.turnL, turnLevel('L'), fast, dt);
  anim.turnR = chase(anim.turnR, turnLevel('R'), fast, dt);
  anim.reverse = chase(anim.reverse, state.reverse ? 1 : 0, fast, dt);

  M.headlight.emissiveIntensity = anim.headlights * 2.4;
  setGlow('headlight', anim.headlights * 0.6);
  M.tailL.emissiveIntensity = anim.tailL * 1.5;
  M.tailR.emissiveIntensity = anim.tailR * 1.5;
  setGlow('tailL', anim.tailL * 0.8);
  setGlow('tailR', anim.tailR * 0.8);
  M.turnL.emissiveIntensity = M.markerL.emissiveIntensity = anim.turnL * 2.2;
  M.turnR.emissiveIntensity = M.markerR.emissiveIntensity = anim.turnR * 2.2;
  setGlow('turnL', anim.turnL * 0.7);
  setGlow('turnR', anim.turnR * 0.7);
  M.reverse.emissiveIntensity = anim.reverse * 2.6;
  setGlow('reverse', anim.reverse * 0.6);

  // charging: port ring and glow breathe once the door is open
  const pulse = 0.55 + 0.45 * Math.sin(clock * 2.6);
  anim.charge = chase(anim.charge, state.charging ? 1 : 0, 4, dt);
  M.chargeRing.emissiveIntensity = anim.charge * (0.8 + 2.4 * pulse);
  setGlow('charge', anim.charge * (0.25 + 0.55 * pulse));

  // state of charge ring
  anim.soc = chase(anim.soc, state.soc, 4, dt);
  const quads = Math.round((anim.soc / 100) * (socIndexCount / 6));
  socFill.geometry.setDrawRange(0, quads * 6);
  socFill.material.color.copy(anim.soc <= 10 ? SOC_COLORS.critical : anim.soc <= 20 ? SOC_COLORS.low : SOC_COLORS.ok);
  socFill.material.opacity = state.charging ? 0.3 + 0.45 * pulse : 0.5;

  // wheels: speed in mph -> inches per second -> radians per second
  const direction = state.gear === 'R' ? -1 : 1;
  anim.speed = chase(anim.speed, state.speedMph * direction, 3, dt);
  if (dt < 1) anim.wheelAngle += ((anim.speed * 17.6) / SPEC.tireRadius) * dt;
  for (const { spinner, side } of rig.wheels) spinner.rotation.z = -side * anim.wheelAngle;
}

const labels = createLabels(container, LABELS);
// a tap (not a drag) on a part's dot shows its label
{
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8 || performance.now() - down.t > 400) return;
    const box = renderer.domElement.getBoundingClientRect();
    labels.tap(e.clientX - box.left, e.clientY - box.top);
  });
}

const demo = params.has('demo') ? params.get('demo') === '1' : embed;
let demoClock = Number(params.get('demoAt')) || 0; // ?demoAt=12 starts the loop 12 s in
let demoApplied = -1;

let last = performance.now();
function frame(now) {
  const dt = Math.min(Math.max((now - last) / 1000, 0), 0.1); // never negative: rAF time can trail performance.now()
  last = now;
  viewDir.copy(currentDir());
  if (demo) {
    // the loop is a pure function of time; ten updates a second is plenty
    demoClock += dt;
    if (demoClock - demoApplied > 0.1) {
      demoApplied = demoClock;
      setState(demoState(demoClock));
    }
  }
  step(dt);

  if (viewTween) {
    viewTween.t = Math.min(1, viewTween.t + dt / 0.9);
    const e = viewTween.t * viewTween.t * (3 - 2 * viewTween.t);
    const dAz = ((viewTween.to.az - viewTween.from.az + 540) % 360) - 180; // short way round
    const dir = dirFrom(viewTween.from.az + dAz * e, viewTween.from.el + (viewTween.to.el - viewTween.from.el) * e);
    camera.position.copy(controls.target).addScaledVector(dir, distance);
    if (viewTween.t >= 1) {
      viewTween = null;
      resumeOrbitAt = now + 2500;
    }
  } else if (autoOrbit && !controls.autoRotate && now > resumeOrbitAt) {
    controls.autoRotate = true;
  }

  controls.update();
  // Re-fit every frame: the wanted distance depends on the viewing direction
  // and the viewport shape, so the truck always fills the frame.
  const dir = currentDir();
  const fit = fitView(dir);
  aimTarget(dir, fit, 1 - Math.exp(-6 * dt));
  distance = chase(distance, fit.distance * zoom, 6, dt);
  camera.position.copy(controls.target).addScaledVector(dir, distance);
  camera.lookAt(controls.target);
  // Keep the depth range tight around the truck so thin overlays (two-tone
  // skins, badges, panel gaps) never z-fight, even on a 16-bit depth buffer.
  camera.near = Math.max(8, distance - 280);
  camera.far = distance + 700;
  camera.updateProjectionMatrix();

  renderer.render(scene, camera);
  labels.update({
    camera, viewDir, state, dt,
    width: container.clientWidth, height: container.clientHeight,
    visible: state.xray && state.labels && anim.xray > 0.5,
  });
  scheduleFrame();
}

// Rendering stops while the page (or the iframe it is in) is hidden or scrolled
// out of view, and picks up again when it comes back.
let pageVisible = !document.hidden;
let inView = true;
let frameQueued = false;
function scheduleFrame() {
  if (frameQueued || !pageVisible || !inView) return;
  frameQueued = true;
  requestAnimationFrame((t) => {
    frameQueued = false;
    frame(t);
  });
}
document.addEventListener('visibilitychange', () => {
  pageVisible = !document.hidden;
  last = performance.now();
  scheduleFrame();
});
if ('IntersectionObserver' in window) {
  new IntersectionObserver((entries) => {
    inView = entries[entries.length - 1].isIntersecting;
    last = performance.now();
    scheduleFrame();
  }).observe(container);
}

// ------------------------------------------------------------------ start

resize();
// A short, wide screen (the dash) gets a more side-on, lower starting view so
// the truck fills the width.
const wide = camera.aspect > 2.2;
if (wide) VIEWS.front34 = { az: 54, el: 8 };
if (!setView(params.get('view') || 'front34', { immediate: true })) setView('front34', { immediate: true });
controls.autoRotate = autoOrbit;
if ((embed || params.get('hud') === '0') && hud) hud.hidden = true;

window.rangerModel = {
  setState,
  getState,
  setView,
  setAutoOrbit,
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  views: Object.keys(VIEWS),
  parts,
  spec: SPEC,
  ev: { lastCells: ev.lastCells },
  labels,
  three: { scene, camera, renderer },
};

// x-ray is the starting view in an embed; ?xray= and ?labels= override
if (params.has('xray') ? params.get('xray') === '1' : embed) setState({ xray: true }, { immediate: true });
if (params.get('labels') === '0') setState({ labels: false });
if (demo) {
  setState(demoState(demoClock), { immediate: true });
  document.getElementById('demo-tag').hidden = false;
}
if (params.get('state')) {
  try {
    setState(JSON.parse(params.get('state')), { immediate: true });
  } catch (err) {
    console.warn('rangerModel: could not parse ?state=', err);
  }
}
ev.apply(state);
updateHud();
if (embed) {
  // the only controls in an embed: X-ray (off = the painted truck) and Labels
  const bar = document.getElementById('embed-controls');
  bar.hidden = false;
  const xrayButton = document.getElementById('xray-toggle');
  const labelsButton = document.getElementById('labels-toggle');
  xrayButton.addEventListener('click', () => setState({ xray: !state.xray }));
  labelsButton.addEventListener('click', () => setState({ labels: !state.labels }));
  const sync = (s) => {
    xrayButton.classList.toggle('on', s.xray);
    labelsButton.classList.toggle('on', s.labels);
    labelsButton.hidden = !s.xray; // labels only exist in x-ray
  };
  listeners.add(sync);
  sync(state);
} else {
  createPanel(window.rangerModel, { open: params.get('panel') === '1', autoOrbit: () => autoOrbit });
}
last = performance.now();
scheduleFrame();
window.rangerModel.ready = true;
