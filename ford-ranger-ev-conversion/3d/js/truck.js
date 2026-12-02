// Procedural 1986 Ford Ranger (regular cab, long bed, 2WD).
//
// Units are inches. Axes: +X = front of truck, +Y = up, +Z = passenger side
// (so the driver side is -Z). Ground is y = 0, x = 0 is the middle of the
// wheelbase.
//
// buildTruck() returns { root, parts, rig }:
//   root  - THREE.Group holding everything
//   parts - name -> Object3D for every named part (body, hood, door_driver, ...)
//   rig   - the handles main.js animates (pivots, wheel spinners, lamp materials)

import * as THREE from 'three';

export const SPEC = {
  length: 188.5,     // bumper to bumper
  wheelbase: 114,
  width: 67,
  height: 63.6,
  tireRadius: 12.4,   // 185/75R14, about 24.8 in tall
};

const HW = SPEC.width / 2;          // half width of the body
const FAX = SPEC.wheelbase / 2;     // front axle x
const RAX = -SPEC.wheelbase / 2;    // rear axle x
const AXLE_Y = SPEC.tireRadius;
const ARCH_CY = 13;                 // centre height of the wheel openings
const ARCH_RX = 15.4;               // wheel opening half width
const ARCH_RY = 14.6;               // wheel opening height above ARCH_CY
const ARCH_SQUARE = 2.7;            // superellipse exponent: 2 = round, higher = squarer
const WHEEL_Z = 27.7;               // wheel centre: tyre face sits about 1.5 in inside the body
const Y_BOT = 11.5;                 // rocker / body bottom
const BAND_Y = 20;                  // top of the tan band along the rocker
const BAND_GROW = 4.3;              // how far the tan band stands off the wheel opening
const X_COWL = 35;                  // fender / cab split, base of the A pillar
const X_HINGE = 31.5;               // door front edge
const X_CAB_REAR = -10.4;
const X_DOOR_REAR = X_CAB_REAR + 2; // door rear edge
const X_BED_REAR = -98.6;
const BULKHEAD_T = 1.2;
const TAILGATE_T = 2.2;
const BED_INSIDE = 84;              // 7 ft bed: bulkhead to closed tailgate
const X_BED_FRONT = X_BED_REAR + TAILGATE_T + 0.05 + BED_INSIDE + BULKHEAD_T;
const Y_RAIL = 42.5;                // bed rail height
const BED_WALL = 4.5;               // bed side thickness
const PANEL_T = 2.2;                // cab side / pillar thickness

// Cross-section. Everything is modelled with flat vertical sides at +-HW and
// then squeezed in z by this profile (see applyCrossSection): widest at the
// beltline, tucking in slightly towards the rocker, and leaning in above the
// belt so the roof is clearly narrower than the body (tumblehome).
const Y_BELT = 41.4;
const HALF_W_ROCKER = 32.3;         // at Y_BOT
const HALF_W_ROOF = 27.7;           // at SPEC.height: a 55.4 in roof on a 67 in body
function halfWidthAt(y) {
  if (y <= Y_BELT) {
    const t = Math.max(0, (y - Y_BOT) / (Y_BELT - Y_BOT));
    return HALF_W_ROCKER + (HW - HALF_W_ROCKER) * t;
  }
  const t = Math.min(1, (y - Y_BELT) / (SPEC.height - Y_BELT));
  return HW + (HALF_W_ROOF - HW) * t;
}

// ---------------------------------------------------------------- helpers

function shapeOf(pts, holes = []) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const hole of holes) {
    shape.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))));
  }
  return shape;
}

// Extrude an (x, y) outline across the truck from zA to zB.
function extrudeZ(pts, zA, zB, { bevel = 0, holes = [] } = {}) {
  const z0 = Math.min(zA, zB);
  const z1 = Math.max(zA, zB);
  const geo = new THREE.ExtrudeGeometry(shapeOf(pts, holes), {
    depth: z1 - z0 - 2 * bevel,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel,   // keep the silhouette exactly on the outline
    bevelSegments: 2,
  });
  geo.translate(0, 0, z0 + bevel);
  return geo;
}

// Extrude a (z, y) outline along X: occupies xFront - thickness .. xFront.
function extrudeX(ptsZY, xFront, thickness, { holes = [] } = {}) {
  const geo = new THREE.ExtrudeGeometry(shapeOf(ptsZY, holes), {
    depth: thickness,
    bevelEnabled: false,
  });
  geo.rotateY(-Math.PI / 2);
  geo.translate(xFront, 0, 0);
  return geo;
}

function box(x0, x1, y0, y1, z0, z1) {
  const geo = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
  geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return geo;
}

// A flat decal plane facing along an axis: 'x+', 'x-', 'z+', 'z-'.
function decal(width, height, facing) {
  const geo = new THREE.PlaneGeometry(width, height);
  if (facing === 'x+') geo.rotateY(Math.PI / 2);
  if (facing === 'x-') geo.rotateY(-Math.PI / 2);
  if (facing === 'z-') geo.rotateY(Math.PI);
  return geo;
}

function mesh(name, geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  return m;
}

// Points of a wheel opening, from its front foot over the top to its rear
// foot. The opening is a superellipse: flat across the top with rounded
// shoulders. `grow` offsets it outwards (band, liner).
function archPts(cx, grow = 0, yBottom = Y_BOT, n = 40) {
  const rx = ARCH_RX + grow;
  const ry = ARCH_RY + grow;
  const k = 2 / ARCH_SQUARE;
  const a0 = -Math.asin(Math.pow((ARCH_CY - yBottom) / ry, 1 / k));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((Math.PI - 2 * a0) * i) / n;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    pts.push([
      cx + rx * Math.sign(c) * Math.pow(Math.abs(c), k),
      ARCH_CY + ry * Math.sign(sn) * Math.pow(Math.abs(sn), k),
    ]);
  }
  return pts;
}

const smoothMax = (a, b, k) => 0.5 * (a + b + Math.sqrt((a - b) * (a - b) + k));

// Height of the top edge of the tan two-tone band at a given x: a straight
// line along the rocker that sweeps up and over each wheel opening.
function bandTopY(x) {
  let y = BAND_Y;
  for (const cx of [FAX, RAX]) {
    const dx = Math.abs(x - cx);
    const rx = ARCH_RX + BAND_GROW;
    const ry = ARCH_RY + BAND_GROW;
    const arc = dx < rx
      ? ARCH_CY + ry * Math.pow(1 - Math.pow(dx / rx, ARCH_SQUARE), 1 / ARCH_SQUARE)
      : ARCH_CY - (dx - rx) * 4;
    y = smoothMax(y, arc, 2.5);
  }
  return y;
}

// Outline of a piece of the band between x0 and x1 (x0 < x1). bottomPts runs
// from the front end back to the rear end.
function bandOutline(x0, x1, bottomPts) {
  const pts = [];
  const steps = Math.max(2, Math.ceil((x1 - x0) / 0.5));
  for (let i = 0; i <= steps; i++) {
    const x = x0 + ((x1 - x0) * i) / steps;
    pts.push([x, bandTopY(x)]);
  }
  return pts.concat(bottomPts);
}

// ---------------------------------------------------------------- textures

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function glowTexture() {
  return canvasTexture(128, 128, (c, w, h) => {
    const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  });
}

function tailgateTexture() {
  return canvasTexture(1024, 256, (c, w, h) => {
    c.fillStyle = '#b5b1a6';
    c.fillRect(0, 0, w, h);
    // faint horizontal brushed lines
    c.globalAlpha = 0.08;
    c.fillStyle = '#000';
    for (let y = 0; y < h; y += 6) c.fillRect(0, y, w, 1);
    c.globalAlpha = 1;
    c.strokeStyle = '#3a3a38';
    c.lineWidth = 8;
    c.strokeRect(10, 10, w - 20, h - 20);
    c.font = '900 92px "Arial Black", "Helvetica Neue", Arial, sans-serif';
    c.textBaseline = 'middle';
    c.fillStyle = '#1b1b1b';
    let x = 640;
    for (const ch of 'FORD') {
      c.fillText(ch, x, h * 0.62);
      x += c.measureText(ch).width + 22;
    }
  });
}

function badgeTexture() {
  return canvasTexture(512, 144, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.font = 'italic 700 104px Georgia, "Times New Roman", serif';
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    c.lineWidth = 7;
    c.strokeStyle = '#1a1a1a';
    c.strokeText('Ranger', w / 2, h / 2);
    c.fillStyle = '#e8e8e8';
    c.fillText('Ranger', w / 2, h / 2);
  });
}

function ovalTexture() {
  return canvasTexture(256, 112, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.beginPath();
    c.ellipse(w / 2, h / 2, w / 2 - 4, h / 2 - 4, 0, 0, Math.PI * 2);
    c.fillStyle = '#e6e6e6';
    c.fill();
    c.beginPath();
    c.ellipse(w / 2, h / 2, w / 2 - 14, h / 2 - 13, 0, 0, Math.PI * 2);
    c.fillStyle = '#1c3f8f';
    c.fill();
    c.font = 'italic 700 58px Georgia, "Times New Roman", serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#f2f2f2';
    c.fillText('Ford', w / 2, h / 2 + 3);
  });
}

// Grille: an argent grid of wide rectangular openings on black.
function grilleTexture(cols, rows) {
  return canvasTexture(1024, 256, (c, w, h) => {
    c.fillStyle = '#060606';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#8f918e';
    const bar = 22;
    for (let i = 0; i <= cols; i++) c.fillRect(Math.round((i * (w - bar)) / cols), 0, bar, h);
    for (let j = 0; j <= rows; j++) c.fillRect(0, Math.round((j * (h - bar)) / rows), w, bar);
    // inner shadow on each cell so the bars read as raised
    c.fillStyle = 'rgba(255,255,255,0.22)';
    for (let j = 0; j <= rows; j++) c.fillRect(0, Math.round((j * (h - bar)) / rows), w, 3);
  });
}

// ---------------------------------------------------------------- materials

function makeMaterials() {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const lamp = (color, emissive) => std({
    color, emissive, emissiveIntensity: 0, roughness: 0.25, metalness: 0.1,
  });
  return {
    red: std({ color: 0x98140f, roughness: 0.58, metalness: 0.1 }),
    argent: std({ color: 0x8b8d8a, roughness: 0.6, metalness: 0.3 }),
    crease: std({ color: 0x5a0b08, roughness: 0.6, metalness: 0.1 }),
    tan: std({ color: 0xd8bd92, roughness: 0.55, metalness: 0.05 }),
    chrome: std({ color: 0xe6e9ec, roughness: 0.1, metalness: 1 }),
    black: std({ color: 0x131313, roughness: 0.65, metalness: 0.1 }),
    dark: std({ color: 0x08090a, roughness: 0.95, metalness: 0 }),
    vinyl: std({ color: 0x0d0d0e, roughness: 0.78, metalness: 0 }),
    rubber: std({ color: 0x0e0e0f, roughness: 0.92, metalness: 0 }),
    steel: std({ color: 0x858b91, roughness: 0.6, metalness: 0.2 }),
    seat: std({ color: 0x6f4b38, roughness: 0.9, metalness: 0 }),
    plate: std({ color: 0xe9e9e4, roughness: 0.6, metalness: 0 }),
    glass: std({
      color: 0x1b262c, roughness: 0.06, metalness: 0.2,
      transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false,
    }),
    // one material per lamp so each can light up on its own
    headlight: std({
      color: 0xb4bfc6, emissive: 0xfff1d0, emissiveIntensity: 0, roughness: 0.08, metalness: 0.55,
    }),
    tailL: lamp(0xa81010, 0xff0a04),
    tailR: lamp(0xa81010, 0xff0a04),
    // front park/turn lamps in the valance under each headlight
    turnL: lamp(0xd9780f, 0xff8a00),
    turnR: lamp(0xd9780f, 0xff8a00),
    // amber side markers on the fenders, lit together with the turn lamps
    markerL: lamp(0xc86a10, 0xff8a00),
    markerR: lamp(0xc86a10, 0xff8a00),
    reverse: lamp(0x8f9599, 0xffffff),
    chargeRing: lamp(0x20262a, 0x27e06b),
  };
}

// ---------------------------------------------------------------- wheels

function buildWheel(name, M) {
  const R = SPEC.tireRadius;
  const wheel = new THREE.Group();
  wheel.name = name;
  const spinner = new THREE.Group();
  spinner.name = name + '_spin';
  wheel.add(spinner);

  // Lathe profiles are (radius, axial). After rotateX the axis is local +Z,
  // which is the outward face of the wheel.
  const lathe = (pts, segments, mat) => {
    const geo = new THREE.LatheGeometry(pts.map(([r, a]) => new THREE.Vector2(r, a)), segments);
    geo.rotateX(Math.PI / 2);
    return new THREE.Mesh(geo, mat);
  };

  spinner.add(lathe([
    [7.3, -3.5], [R - 2, -3.8], [R - 0.6, -3.45], [R, -2.6],
    [R, 2.6], [R - 0.6, 3.45], [R - 2, 3.8], [7.3, 3.5],
  ], 40, M.rubber));

  // steel wheel: dished disc with a raised hub
  spinner.add(lathe([
    [0, 2.7], [1.7, 2.7], [2.3, 2.1], [5.4, 1.5], [6.1, 2.6], [7.0, 3.3], [7.5, 3.5],
    [7.5, -3.4], [0, -3.4],
  ].reverse(), 40, M.steel)); // reversed so the faces point outwards

  // chrome trim ring around the rim
  spinner.add(lathe([[6.05, 2.72], [7.0, 3.48], [7.6, 3.68], [7.6, 3.3]].reverse(), 40, M.chrome));

  // vent holes, lug nuts and centre cap: these make the rotation visible
  const holeGeo = new THREE.CircleGeometry(0.62, 12);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const hole = new THREE.Mesh(holeGeo, M.dark);
    hole.position.set(Math.cos(a) * 4.2, Math.sin(a) * 4.2, 1.8);
    spinner.add(hole);
  }
  const lugGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.5, 6);
  lugGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const lug = new THREE.Mesh(lugGeo, M.chrome);
    lug.position.set(Math.cos(a) * 2.55, Math.sin(a) * 2.55, 2.2);
    spinner.add(lug);
  }
  const capGeo = new THREE.CylinderGeometry(1.35, 1.55, 0.9, 20);
  capGeo.rotateX(Math.PI / 2);
  const cap = new THREE.Mesh(capGeo, M.chrome);
  cap.position.z = 3.0;
  spinner.add(cap);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.6, 16), M.red);
  dot.position.z = 3.47;
  spinner.add(dot);

  return { wheel, spinner };
}

// ---------------------------------------------------------------- cross-section

// Squeeze every mesh in z by halfWidthAt(y) / HW, in truck space. This is what
// gives the cab its tumblehome and the body its tuck: the roof, pillars, door
// frames and glass all lean in together, so the windshield still meets the
// A pillars and the door still fits its opening. Wheels are left alone.
// The profile is piecewise linear with its one knee at the beltline, so any
// panel that crosses the belt needs an edge there (the cab sides, doors and
// back wall all have one).
function applyCrossSection(root) {
  root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const inverse = new THREE.Matrix4();
  const isWheelPart = (obj) => {
    for (let o = obj; o; o = o.parent) if (o.name.startsWith('wheel_f') || o.name.startsWith('wheel_r')) return true;
    return false;
  };
  const done = new Set();
  root.traverse((obj) => {
    if (!obj.isMesh || done.has(obj.geometry) || isWheelPart(obj) || obj.name.startsWith('steering')) return;
    done.add(obj.geometry);
    const pos = obj.geometry.attributes.position;
    inverse.copy(obj.matrixWorld).invert();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
      v.z *= halfWidthAt(v.y) / HW;
      v.applyMatrix4(inverse);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
    obj.geometry.computeVertexNormals();
    obj.geometry.computeBoundingBox();
    obj.geometry.computeBoundingSphere();
  });
}

// ---------------------------------------------------------------- truck

export function buildTruck() {
  const M = makeMaterials();
  const root = new THREE.Group();
  root.name = 'ranger';
  const parts = {};
  const reg = (obj, parent = root) => {
    parts[obj.name] = obj;
    parent.add(obj);
    return obj;
  };
  const glowTex = glowTexture();
  const glows = {};
  // Each glow remembers where its lamp is and which way it faces (in truck
  // space). main.js floats the sprite a little towards the camera so it is not
  // half buried in the body, and fades it when the lamp is seen edge-on.
  const addGlow = (key, color, x, y, z, size, facing) => {
    const mat = new THREE.SpriteMaterial({
      map: glowTex, color, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.setScalar(size);
    root.add(sprite);
    (glows[key] ||= []).push({
      sprite, material: mat, origin: sprite.position.clone(), facing: new THREE.Vector3(...facing),
    });
  };

  const body = new THREE.Group();
  body.name = 'body';
  reg(body);

  // ---- front clip: fenders + nose as one solid, cut by the wheel opening
  const frontOutline = [
    [82.9, 15.4], [80.6, 13.2],
    ...archPts(FAX),
    [X_COWL, Y_BOT], [X_COWL, 40.6], [82.6, 36.6], [83.5, 35.9], [83.5, 16.2],
  ];
  body.add(mesh('body_front', extrudeZ(frontOutline, -HW, HW, { bevel: 0.45 }), M.red));

  // ---- hood: a separate slab sitting between the fender tops
  reg(mesh('hood', extrudeZ([
    [X_COWL - 0.4, 40.9], [82.8, 36.95], [83.75, 36.3], [83.75, 35.5], [82.6, 36.0], [X_COWL - 0.4, 39.9],
  ], -(HW - 2.6), HW - 2.6, { bevel: 0.3 }), M.red));
  // subtle raised centre section with a crease down each side
  parts.hood.add(mesh('hood_centre', extrudeZ([
    [X_COWL + 1, 41.2], [81.5, 37.35], [82.4, 36.9], [82.4, 36.6], [X_COWL + 1, 40.5],
  ], -13.5, 13.5, { bevel: 0.3 }), M.red));
  // cowl / wiper tray between hood and windshield
  body.add(mesh('cowl', box(33.2, 36.4, 40.2, 41.25, -(HW - 2.3), HW - 2.3), M.black));

  // ---- cab: two side panels with a door opening, roof, back wall, floor
  const CR = X_CAB_REAR;
  const cabOutline = [
    [X_COWL, Y_BOT], [X_CAB_REAR, Y_BOT], [X_CAB_REAR, Y_BELT], [CR + 1.1, 60.8], [CR + 1.9, 62.4],
    [CR + 3.5, 63.2], [6, 63.6], [18, 63.2], [20.2, 62.6], [21.3, 61.6], [X_COWL, Y_BELT],
  ];
  const doorOpening = [
    [X_HINGE, 13], [X_DOOR_REAR, 13], [X_DOOR_REAR, Y_BELT], [X_DOOR_REAR + 0.6, 60.6], [19.8, 60.6], [X_HINGE, 42.5],
  ];
  for (const s of [-1, 1]) {
    body.add(mesh(`body_cab_side_${s < 0 ? 'driver' : 'passenger'}`,
      extrudeZ(cabOutline, s * (HW - PANEL_T), s * HW, { holes: [doorOpening] }), M.red));
  }
  body.add(mesh('body_roof', extrudeZ([
    [CR + 1.1, 60.8], [CR + 1.9, 62.4], [CR + 3.5, 63.2], [6, 63.6], [18, 63.2], [20.2, 62.6], [21.3, 61.6],
    [20.6, 60.5], [CR + 1.1, 60.0],
  ], -(HW - PANEL_T + 0.05), HW - PANEL_T + 0.05), M.red));
  const IW = HW - PANEL_T; // inside half width of the cab
  // back wall in two pieces so it has an edge at the beltline to bend on
  body.add(mesh('body_cab_rear_lower', box(CR + 0.1, CR + 1.3, Y_BOT, Y_BELT, -IW, IW), M.red));
  body.add(mesh('body_cab_rear', extrudeX(
    [[-IW, Y_BELT], [IW, Y_BELT], [IW, 60.5], [-IW, 60.5]], CR + 1.3, 1.2,
    { holes: [[[-25, 44.5], [25, 44.5], [25, 57.5], [-25, 57.5]]] }), M.red));
  body.add(mesh('cab_floor', box(CR + 1, X_COWL, Y_BOT, 14, -IW, IW), M.dark));
  body.add(mesh('cab_firewall', box(33.6, X_COWL, 14, 40.4, -IW, IW), M.dark));
  body.add(mesh('cab_dash', box(26.5, 34, 35, 41.2, -IW, IW), M.black));
  body.add(mesh('cab_seat_base', box(CR + 3, 9, 20, 27, -27.5, 27.5), M.seat));
  body.add(mesh('cab_seat_back', box(CR + 1.7, CR + 6.3, 26, 47.5, -27.5, 27.5), M.seat));
  const steering = mesh('steering_wheel', new THREE.TorusGeometry(7, 0.55, 8, 28), M.black);
  steering.position.set(18.5, 40.5, -15.5);
  steering.rotation.set(0, Math.PI / 2, 0);
  steering.rotateX(-0.42);
  body.add(steering);
  body.add(mesh('steering_column', box(19, 27, 37.4, 39, -16.3, -14.7), M.black));

  // ---- glass
  reg(mesh('windshield', extrudeZ(
    [[34.6, 41.5], [34.95, 41.5], [21.45, 61.4], [21.1, 61.4]], -(IW + 0.6), IW + 0.6), M.glass));
  reg(mesh('rear_glass', box(CR + 0.5, CR + 0.9, 44.5, 57.5, -25, 25), M.glass));

  // ---- bed: two double-wall sides, bulkhead, floor, wheel houses, tail sill
  const bedOutline = [
    [X_BED_FRONT, Y_BOT], ...archPts(RAX), [X_BED_REAR, 12.5],
    [X_BED_REAR, Y_RAIL], [X_BED_FRONT, Y_RAIL],
  ];
  const BI = HW - BED_WALL; // inside half width of the bed
  for (const s of [-1, 1]) {
    body.add(mesh(`body_bed_side_${s < 0 ? 'driver' : 'passenger'}`,
      extrudeZ(bedOutline, s * BI, s * HW, { bevel: 0.35 }), M.red));
    body.add(mesh('bed_wheelhouse', box(RAX - 17, RAX + 17, 24, 30.5, s * 22.9, s * BI), M.red));
  }
  body.add(mesh('bed_bulkhead', box(X_BED_FRONT - BULKHEAD_T, X_BED_FRONT, 22, Y_RAIL, -BI, BI), M.red));
  body.add(mesh('bed_floor', box(X_BED_REAR + 0.2, X_BED_FRONT, 22.5, 24, -BI, BI), M.red));
  body.add(mesh('bed_sill', box(X_BED_REAR, X_BED_REAR + 2.4, 18.5, 23.3, -HW + 0.3, HW - 0.3), M.red));

  // ---- underbody: one dark mass plus a liner shell in each wheel opening
  body.add(mesh('chassis', box(-94, 79, 8.5, 22.4, -23.6, 23.6), M.dark));
  for (const cx of [FAX, RAX]) {
    // The front opening is cut through a solid, so a tub fills the middle.
    // At the rear the bed floor is in the way: a dark plate inside the bed
    // wall hides the wheelhouse behind the tyre instead.
    if (cx === FAX) body.add(mesh('wheel_tub', box(cx - 14.9, cx + 14.9, 9.5, 27.9, -23.6, 23.6), M.dark));
    const shell = [...archPts(cx, -0.1, 10), ...archPts(cx, -1.3, 10).reverse()];
    for (const s of [-1, 1]) {
      body.add(mesh('wheel_liner', extrudeZ(shell, s * 23.6, s * (HW - 0.6)), M.dark));
      if (cx === RAX) body.add(mesh('wheel_backing', box(cx - 14.5, cx + 14.5, 9.5, 29, s * (BI + 0.05), s * (BI + 0.2)), M.dark));
    }
  }

  // ---- two-tone: tan band along the rocker, arching over both wheels.
  // Thin skins sitting a hair proud of the red panels, cut into the same
  // pieces as the panels (fender, cab, door, bed) so the door carries its own.
  const band = new THREE.Group();
  band.name = 'two_tone';
  body.add(band);
  const bandZ = (s) => [s * (HW - 0.3), s * (HW + 0.22)];
  const frontBand = bandOutline(X_COWL, 82.9, [
    [82.9, 15.4], [80.6, 13.2], ...archPts(FAX), [X_COWL, Y_BOT],
  ]);
  const bedBand = bandOutline(X_BED_REAR, X_BED_FRONT, [
    [X_BED_FRONT, Y_BOT], ...archPts(RAX), [X_BED_REAR, 12.5],
  ]);
  const cabBandFront = bandOutline(X_HINGE + 0.15, X_COWL, [[X_COWL, Y_BOT], [X_HINGE + 0.15, Y_BOT]]);
  const cabBandRear = bandOutline(X_CAB_REAR, X_DOOR_REAR - 0.15, [[X_DOOR_REAR - 0.15, Y_BOT], [X_CAB_REAR, Y_BOT]]);
  const rockerBand = [[X_DOOR_REAR - 0.15, Y_BOT], [X_HINGE + 0.15, Y_BOT], [X_HINGE + 0.15, 12.88], [X_DOOR_REAR - 0.15, 12.88]];
  for (const s of [-1, 1]) {
    for (const outline of [frontBand, bedBand, cabBandFront, cabBandRear, rockerBand]) {
      band.add(mesh('two_tone_piece', extrudeZ(outline, ...bandZ(s)), M.tan));
    }
  }

  // ---- the pressed crease that runs the length of the body below the handles
  const CREASE = [36.2, 36.45];
  const creaseBox = (x0, x1, s, z = s * HW) => box(x0, x1, CREASE[0], CREASE[1], z - s * 0.1, z + s * 0.07);
  for (const s of [-1, 1]) {
    for (const [x0, x1] of [[X_COWL, 82.5], [X_HINGE + 0.15, X_COWL], [X_CAB_REAR, X_DOOR_REAR - 0.15], [X_BED_REAR + 2.2, X_BED_FRONT]]) {
      body.add(mesh('body_crease', creaseBox(x0, x1, s), M.crease));
    }
  }

  // ---- doors: hinged at the front edge, each carries its glass, mirror,
  // handle and its slice of the tan band
  const G = 0.15; // panel gap
  const doorPts = [
    [X_HINGE - G, 13 + G], [X_DOOR_REAR + G, 13 + G], [X_DOOR_REAR + G, Y_BELT], [X_DOOR_REAR + 0.6 + G, 60.6 - G],
    [19.8 - 0.08, 60.6 - G], [X_HINGE - G, 42.45],
  ].map(([x, y]) => [x - X_HINGE, y]);
  const windowPts = [[29.3, 42.4], [18.4, 58.7], [X_DOOR_REAR + 2.7, 58.7], [X_DOOR_REAR + 2.1, 42.4]]
    .map(([x, y]) => [x - X_HINGE, y]);
  const doorBandPts = bandOutline(X_DOOR_REAR + G, X_HINGE - G, [[X_HINGE - G, 13 + G], [X_DOOR_REAR + G, 13 + G]])
    .map(([x, y]) => [x - X_HINGE, y]);
  const badgeTex = badgeTexture();
  const doorPivots = {};
  for (const [side, s] of [['driver', -1], ['passenger', 1]]) {
    const pivot = new THREE.Group();
    pivot.name = `door_${side}_pivot`;
    pivot.position.set(X_HINGE, 0, s * HW);
    root.add(pivot);
    doorPivots[side] = pivot;

    reg(mesh(`door_${side}`, extrudeZ(doorPts, -s * 2.0, 0, { holes: [windowPts] }), M.red), pivot);
    reg(mesh(`glass_${side}`, extrudeZ(windowPts, -s * 1.15, -s * 0.85), M.glass), pivot);
    pivot.add(mesh(`door_${side}_band`, extrudeZ(doorBandPts, -s * 0.3, s * 0.22), M.tan));
    pivot.add(mesh(`door_${side}_crease`, creaseBox(X_DOOR_REAR + G - X_HINGE, -0.15, s, 0), M.crease));
    pivot.add(mesh(`door_${side}_handle`, box(X_DOOR_REAR - X_HINGE + 3.5, X_DOOR_REAR - X_HINGE + 8, 37.2, 38.6, 0, s * 0.45), M.black));

    const mirror = new THREE.Group();
    mirror.name = `mirror_${side}`;
    mirror.add(new THREE.Mesh(box(-5.2, -4.2, 40.6, 41.8, 0, s * 5.2), M.black));
    mirror.add(new THREE.Mesh(box(-5.5, -4.2, 40.2, 45.0, s * 4.8, s * 9.6), M.black));
    const mirrorGlass = new THREE.Mesh(decal(4.2, 4.2, 'x-'), M.chrome);
    mirrorGlass.position.set(-5.53, 42.6, s * 7.2);
    mirror.add(mirrorGlass);
    reg(mirror, pivot);

    // "Ranger" script on the fender, between the wheel arch and the door
    const badge = mesh(`badge_ranger_${side}`, decal(7.4, 2.1, s > 0 ? 'z+' : 'z-'),
      new THREE.MeshStandardMaterial({ map: badgeTex, transparent: true, roughness: 0.3, metalness: 0.8 }));
    badge.position.set(37.6, 31.6, s * (HW + 0.06));
    body.add(badge);
  }

  // ---- tailgate: hinged along its bottom edge
  const tailgatePivot = new THREE.Group();
  tailgatePivot.name = 'tailgate_pivot';
  tailgatePivot.position.set(X_BED_REAR + 0.05 + TAILGATE_T / 2, 23.5, 0);
  root.add(tailgatePivot);
  reg(mesh('tailgate', box(-1.1, 1.1, 0, 19, -(BI - 0.12), BI - 0.12), M.red), tailgatePivot);
  const gatePanel = mesh('tailgate_panel', decal(51, 12.6, 'x-'),
    new THREE.MeshStandardMaterial({ map: tailgateTexture(), roughness: 0.45, metalness: 0.45 }));
  gatePanel.position.set(-1.14, 9.2, 0);
  tailgatePivot.add(gatePanel);
  tailgatePivot.add(mesh('tailgate_handle', box(-1.5, -1.1, 16.4, 17.9, -3.2, 3.2), M.black));

  // ---- front end, measured off the straight-on photo. From the bumper up:
  // a strip of red valance carrying the amber park/turn lamps, then one wide
  // chrome frame around headlight - grille - headlight, then the hood lip.
  const XF = 83.5; // front face of the nose
  const FRONT = {
    frame: [22.4, 34.6],   // chrome frame, bottom and top
    opening: [24.7, 32.2], // what the frame surrounds
    grilleHalfW: 20.2,
    lampZ: 26.3, lampHalfW: 4.45, lamp: [25.4, 31.6],
    turn: [20.1, 21.9], turnZ: 25.6, turnHalfW: 3.9,
  };
  const grille = new THREE.Group();
  grille.name = 'grille';
  reg(grille);
  grille.add(mesh('grille_surround', box(XF - 0.2, XF + 0.6, FRONT.frame[0], FRONT.frame[1], -32, 32), M.chrome));
  grille.add(mesh('grille_backing', box(XF, XF + 0.68, FRONT.opening[0], FRONT.opening[1], -31, 31), M.argent));
  // 3 rows by 7 columns of wide openings in an argent grid
  const crate = mesh('grille_grid', decal(2 * FRONT.grilleHalfW, FRONT.opening[1] - FRONT.opening[0] - 0.3, 'x+'),
    new THREE.MeshStandardMaterial({ map: grilleTexture(7, 3), roughness: 0.55, metalness: 0.3 }));
  crate.position.set(XF + 0.72, (FRONT.opening[0] + FRONT.opening[1]) / 2, 0);
  grille.add(crate);
  // Ford oval: small, low on the driver side of the grille (lower right as you face the truck)
  const oval = mesh('ford_oval', decal(4.7, 2.05, 'x+'),
    new THREE.MeshStandardMaterial({ map: ovalTexture(), transparent: true, roughness: 0.3, metalness: 0.5 }));
  oval.position.set(XF + 0.8, 27.3, -11.5);
  grille.add(oval);
  body.add(mesh('valance_opening', box(XF - 0.5, XF + 0.06, 19.9, 22.0, -9, 9), M.dark));

  for (const [side, s] of [['left', -1], ['right', 1]]) {
    const zc = s * FRONT.lampZ;
    grille.add(mesh('headlight_bezel', box(XF + 0.3, XF + 0.85, FRONT.lamp[0] - 0.35, FRONT.lamp[1] + 0.35,
      zc - FRONT.lampHalfW - 0.35, zc + FRONT.lampHalfW + 0.35), M.chrome));
    reg(mesh(`headlight_${side}`, box(XF + 0.4, XF + 1.05, FRONT.lamp[0], FRONT.lamp[1], zc - FRONT.lampHalfW, zc + FRONT.lampHalfW), M.headlight));
    const zt = s * FRONT.turnZ;
    reg(mesh(`turn_front_${side}`, box(XF - 0.2, XF + 0.3, FRONT.turn[0], FRONT.turn[1], zt - FRONT.turnHalfW, zt + FRONT.turnHalfW), s < 0 ? M.turnL : M.turnR));
    reg(mesh(`marker_front_${side}`, box(78.2, 80.0, 25.2, 29.6, s * (HW - 0.2), s * (HW + 0.28)), s < 0 ? M.markerL : M.markerR));
    addGlow('headlight', 0xfff2d8, XF + 1.6, 28.5, zc, 24, [1, 0, 0]);
    addGlow(s < 0 ? 'turnL' : 'turnR', 0xff8a00, XF + 1.2, 21, zt, 12, [1, 0, 0]);
    addGlow(s < 0 ? 'turnL' : 'turnR', 0xff8a00, 79.1, 27.4, s * (HW + 0.9), 11, [0, 0, s]);
  }

  // ---- rear lamps at the bed corners: red stop/tail/turn over a white reverse
  for (const [side, s] of [['left', -1], ['right', 1]]) {
    const z0 = s * (BI + 0.15);
    const z1 = s * (HW + 0.12);
    reg(mesh(`taillamp_${side}`, box(X_BED_REAR - 0.5, X_BED_REAR + 1.6, 30.6, 41.2, z0, z1),
      s < 0 ? M.tailL : M.tailR));
    reg(mesh(`reverse_${side}`, box(X_BED_REAR - 0.5, X_BED_REAR + 1.6, 26.6, 30.3, z0, z1), M.reverse));
    const zc = (z0 + z1) / 2;
    addGlow(s < 0 ? 'tailL' : 'tailR', 0xff2010, X_BED_REAR - 1.1, 36, zc, 22, [-1, 0, 0]);
    addGlow('reverse', 0xffffff, X_BED_REAR - 1.1, 28.4, zc, 14, [-1, 0, 0]);
  }

  // ---- bumpers
  const bumperFront = new THREE.Group();
  bumperFront.name = 'bumper_front';
  reg(bumperFront);
  // a slim chrome blade, wrapped a little round each corner, with the plate
  // hung low on it and a dark air dam underneath that is narrower than the body
  bumperFront.add(mesh('bumper_front_bar', extrudeZ(
    [[84, 15.6], [86.5, 15.6], [87, 16.3], [87, 18.9], [86.4, 19.6], [84, 19.6]], -33.3, 33.3, { bevel: 0.3 }), M.chrome));
  for (const s of [-1, 1]) {
    bumperFront.add(mesh('bumper_front_end', box(80.5, 84.6, 15.6, 19.6, s * 32.7, s * 33.6), M.chrome));
  }
  bumperFront.add(mesh('bumper_front_stripe', box(86.9, 87.06, 17.35, 17.6, -30, 30), M.black));
  bumperFront.add(mesh('front_valance', box(80.2, 84.4, 12.6, 15.8, -23, 23), M.black));
  bumperFront.add(mesh('front_plate', box(87.05, 87.3, 12.9, 18.9, -6, 6), M.plate));

  const bumperRear = new THREE.Group();
  bumperRear.name = 'bumper_rear';
  reg(bumperRear);
  bumperRear.add(mesh('bumper_rear_bar', extrudeZ(
    [[X_BED_REAR + 0.4, 16.2], [-101.1, 16.2], [-101.5, 17], [-101.5, 20.8], [-101.1, 21.5], [X_BED_REAR + 0.4, 21.5]],
    -33.4, 33.4, { bevel: 0.3 }), M.chrome));
  bumperRear.add(mesh('bumper_rear_step', box(-101.2, X_BED_REAR + 0.4, 21.45, 21.75, -27, 27), M.black));
  bumperRear.add(mesh('rear_plate', box(-101.75, -101.5, 15.4, 21.4, -6, 6), M.plate));
  bumperRear.add(mesh('rear_valance', box(X_BED_REAR + 0.2, -94, 13, 18.6, -30, 30), M.dark));

  // ---- charge port: where the fuel filler door is, driver side, front of the bed
  const CP = { x: X_BED_FRONT - 7.3, y: 31.6, w: 6.2, h: 6.8 };
  const zSkin = -(HW + 0.03);
  const recess = mesh('charge_port_recess', decal(CP.w - 0.5, CP.h - 0.5, 'z-'), M.dark);
  recess.position.set(CP.x, CP.y, zSkin);
  body.add(recess);
  const ringGeo = new THREE.TorusGeometry(1.55, 0.36, 10, 28);
  const ring = mesh('charge_port', ringGeo, M.chargeRing);
  ring.scale.z = 0.3;
  ring.position.set(CP.x, CP.y, zSkin - 0.12);
  body.add(ring);
  const chargePivot = new THREE.Group();
  chargePivot.name = 'charge_door_pivot';
  chargePivot.position.set(CP.x + CP.w / 2, CP.y, -(HW + 0.05)); // hinge on the forward edge
  root.add(chargePivot);
  reg(mesh('charge_door', box(-CP.w, 0, -CP.h / 2, CP.h / 2, -0.55, -0.22), M.red), chargePivot);
  addGlow('charge', 0x27e06b, CP.x, CP.y, -(HW + 1.2), 20, [0, 0, -1]);

  // ---- tonneau: soft cover over the bed. It rolls up towards the cab; the
  // cover is anchored at its front edge and main.js scales it along x.
  const tonneau = new THREE.Group();
  tonneau.name = 'tonneau';
  tonneau.position.set(X_BED_FRONT + 0.2, Y_RAIL + 0.05, 0);
  reg(tonneau);
  const TONNEAU_LEN = X_BED_FRONT - X_BED_REAR + 0.1;
  const tonneauCover = mesh('tonneau_cover', box(-TONNEAU_LEN, 0, 0, 0.7, -(HW - 0.5), HW - 0.5), M.vinyl);
  tonneau.add(tonneauCover);
  for (const s of [-1, 1]) { // side rails stay on the bed when the cover is rolled up
    tonneau.add(mesh('tonneau_rail', box(-TONNEAU_LEN, 0, 0, 0.45, s * (HW - 1.6), s * (HW - 0.4)), M.black));
  }
  const rollGeo = new THREE.CylinderGeometry(2.3, 2.3, 2 * (HW - 1.2), 16);
  rollGeo.rotateX(Math.PI / 2);
  const tonneauRoll = mesh('tonneau_roll', rollGeo, M.vinyl);
  tonneauRoll.position.set(-3, 2.6, 0);
  tonneauRoll.visible = false;
  tonneau.add(tonneauRoll);

  // ---- wheels
  const wheels = [];
  for (const [name, x, s] of [
    ['wheel_fl', FAX, -1], ['wheel_fr', FAX, 1], ['wheel_rl', RAX, -1], ['wheel_rr', RAX, 1],
  ]) {
    const { wheel, spinner } = buildWheel(name, M);
    wheel.position.set(x, AXLE_Y, s * WHEEL_Z);
    if (s < 0) wheel.rotation.y = Math.PI; // outward face to the driver side
    reg(wheel);
    wheels.push({ spinner, side: s });
  }

  applyCrossSection(root);

  return {
    root,
    parts,
    rig: {
      doorPivots, tailgatePivot, chargePivot, wheels, materials: M, glows,
      tonneau: { cover: tonneauCover, roll: tonneauRoll, length: TONNEAU_LEN },
    },
  };
}
