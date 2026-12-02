// The EV conversion parts shown in x-ray mode: HyPer 9HV on the stock
// transmission, AC-X1 inverter on the firewall with its coolant loop, HV junction box, battery box with six Tesla
// modules in the bed, charger, DC-DC, cabling.
//
// Same space as truck.js: inches, +X front, +Y up, +Z passenger side
// (driver side is -Z), ground at y = 0, x = 0 mid-wheelbase.
//
// buildEV() returns { group, parts, apply(state), tick(dt, clock, state) }.

import * as THREE from 'three';

// ---------------------------------------------------------------- layout
// Every position lives here. `at` is the centre [x, y, z]; `size` is
// [length along x, height, width across z]. Landmarks: firewall x = 35, nose
// x = 83.5, bed bulkhead inside face x = -12.35, bed floor y = 24, bed rail
// y = 42.5, bed inside half width 29, frame rails at z = +-15.
export const LAYOUT = {
  motor: { at: [56, 22, 0], length: 14.5, diameter: 9 },          // axis along the truck
  adapter_plate: { at: [47.9, 22, 0], thickness: 1.6, diameter: 14 },
  transmission: { bellFrontX: 47, bellRearX: 40, tailX: 11, y: 21.5 },
  driveshaft: { fromX: 11, fromY: 20.5, toX: -53, toY: 12.4 },
  inverter: { at: [37.3, 32.5, 0], size: [4, 9, 11] },            // bolted flat to the firewall, above motor height
  // phase cables: inverter -> forward and down -> terminal block at the front of the motor
  phase_cable_via: [[45, 31.2], [55, 30.6]],                      // [x, y] the three cables pass through
  coolant_pump: { at: [72, 22, 7] },                              // GUESS: in the supply hose, near the radiator
  hv_box: { at: [68, 32, -19], size: [14, 6, 10] },               // driver side, front half, high
  fuse_box: { at: [48, 31, 19], size: [11, 5, 9] },               // passenger side, middle to rear
  battery_12v: { at: [72, 29, 19], size: [7, 7.5, 10.5] },        // passenger side, front corner
  brake_booster: { at: [38.5, 34, -17] },                         // driver side, on the firewall
  radiator: { at: [81, 27.5, 0], size: [2, 8, 12] },              // small core behind the grille; it cools the inverter
  dcdc: { at: [77, 22, -17], size: [7, 3, 8] },                   // beside the radiator
  vacuum_pump: { at: [76, 20, 14] },                              // near the radiator
  battery_box: { at: [-20.9, 32.5, 4.5], size: [17, 14, 47] },    // against the bulkhead, short on the driver side
  module: { size: [14, 3.4, 22], stackZ: [-7.1, 16.1], bottomY: 27.6, pitchY: 4.1 }, // 1-3 driver stack, 4-6 passenger stack
  disconnect: { at: [-29.6, 31.5, -15.5] },                       // rear face of the box, driver end
  battery_beams: { xs: [-16, -26], topY: 40.3, bottomY: 24.75, halfWidth: 28.4, bar: 1.5 },
  charger: { at: [-21, 26, -24], size: [14, 4, 9] },              // bed floor, driver side of the box
  charge_port: { at: [-18.45, 31.6, -32.6] },                     // existing charge door (truck.js)
  frame: { z: 15, y: 15.5, fromX: -94, toX: 79 },
  // Coolant loop. Each hose is listed in the direction the coolant flows.
  coolant_hose_supply: [[80, 24.2, 5], [76, 22.3, 6.6], [72, 22, 7], [62, 19.5, 10], [50, 22, 11], [42.5, 27, 7.5], [39.4, 29.6, 4.5]], // radiator -> pump -> inverter
  coolant_hose_return: [[39.4, 35.2, -4.5], [44, 35.4, -8], [58, 34.4, -9.5], [70, 33.4, -9], [78, 31.8, -6], [80.2, 30.8, -5]],       // inverter -> radiator
  // Cable routes, as points the cable passes through.
  hv_cable: [[61, 31.5, -19], [57, 24, -17.5], [50, 16.5, -15], [20, 15.5, -15], [-10, 15.5, -15],
    [-17.5, 16.5, -15], [-19.5, 21, -13.5], [-19.5, 27.5, -12]],  // hv_box -> driver frame rail -> up through the bed floor
  hv_cable_dcdc: [[75, 31.5, -19], [78.5, 28, -18.5], [78, 23.6, -17.5]],
  charger_leads: [[[-18, 28, -21], [-18, 30.5, -20.2], [-18, 30.5, -18.8]], [[-24, 28, -21], [-24, 30.5, -20.2], [-24, 30.5, -18.8]]],
  charge_cable: [[-18.45, 31.6, -32.6], [-18.6, 30.2, -30], [-19.5, 28.8, -27], [-20.5, 28.1, -24.5]],
};

// Labels for the x-ray view, most important first (narrow screens show only
// the first eight). `at` is where the leader line points.
const round = (v) => Math.round(v);
const temp = (key) => (s) => (hasData(s[key]) ? `${round(s[key])}\u00b0C` : '');
const packVolts = (s) => {
  const cells = Array.isArray(s.cellV) ? s.cellV.filter(hasData) : [];
  return cells.length === CELLS ? `${round(cells.reduce((a, b) => a + b, 0))} V` : '';
};
export const LABELS = [
  { key: 'motor', text: 'Hyper9 motor', at: [LAYOUT.motor.at[0], LAYOUT.motor.at[1] + 2, 0], value: temp('motorTempC') },
  { key: 'battery_box', text: 'Battery box', sub: '6 Tesla modules, 36S', at: [LAYOUT.battery_box.at[0], 38, 5], value: packVolts },
  { key: 'inverter', text: 'Inverter', sub: 'AC-X1', at: [LAYOUT.inverter.at[0] + 2, 35, 0], value: temp('inverterTempC') },
  { key: 'hv_box', text: 'High-voltage box', at: [LAYOUT.hv_box.at[0] - 3, 35, -19] },
  { key: 'charger', text: 'Charger', at: [LAYOUT.charger.at[0] - 3, 28.5, -24] },
  { key: 'dcdc', text: 'DC-DC converter', at: LAYOUT.dcdc.at, value: (s) => (hasData(s.dcdcVolts) ? `${s.dcdcVolts.toFixed(1)} V` : '') },
  { key: 'battery_12v', text: '12V battery', at: [72, 33, 19] },
  { key: 'charge_port', text: 'Charge port', at: LAYOUT.charge_port.at },
  { key: 'transmission', text: 'Transmission', at: [28, 24, 0] },
  { key: 'radiator', text: 'Radiator', at: [81, 31, 0] },
  { key: 'hv_cable', text: 'HV cable', at: [8, 15.5, -15], value: (s) => (Number.isFinite(s.packAmps) && Math.abs(s.packAmps) >= 1 ? `${round(Math.abs(s.packAmps))} A ${s.packAmps > 0 ? 'out' : 'in'}` : '') },
  { key: 'coolant_pump', text: 'Coolant pump', at: LAYOUT.coolant_pump.at, value: (s) => (s.pump === true ? 'on' : '') },
  { key: 'contactor', text: 'Contactor', at: [LAYOUT.hv_box.at[0] + 4.2, 32, -16.8], value: (s) => (s.contactor === true ? 'closed' : s.contactor === false ? 'open' : '') },
  { key: 'adapter_plate', text: 'Adapter plate', at: [LAYOUT.adapter_plate.at[0], 28.5, 0] },
  { key: 'fuse_box', text: 'Fuse box', at: [48, 33.5, 19] },
  { key: 'brake_booster', text: 'Brake booster', at: [39, 38, -17] },
  { key: 'vacuum_pump', text: 'Vacuum pump', at: [76, 21, 16] },
  { key: 'disconnect', text: 'Disconnect', at: [-31, 31.5, -15.5] },
];

// ---------------------------------------------------------------- live data
// Ranges for colouring. Below `cool` reads blue-grey, `hot` and above is red.
export const TEMP_RANGE_C = {
  motor: { cool: 30, hot: 110 },
  inverter: { cool: 30, hot: 110 },
  pack: { cool: 15, hot: 50 },
};
export const CELL_V = { empty: 3.0, low: 3.3, ok: 3.6 };      // lowest cell in a module: red / amber / green
export const CELL_SPREAD_FULL_V = 0.1;                         // spread bar is full at 100 mV
export const CELL_SPREAD_WARN_V = 0.05;
export const DCDC_V = { low: 12.5, ok: [13.0, 14.8], high: 15.2 };
export const COOLANT_FLOW_SPEED = 0.22;                         // hose lengths per second while the pump runs
export const AMPS_FULL_SPEED = 300;                            // dashes move at top speed at this current
export const CELLS = 36;
export const MODULES = 6;
// The truck currently reports 0 for sensors it is not reading. An exact 0 for a
// temperature or a voltage is treated as "no data" rather than as a real,
// healthy-looking reading. Set false once the firmware sends null instead.
export const ZERO_IS_NO_DATA = true;

const COLORS = {
  noData: new THREE.Color(0x5b5b5e),
  cool: new THREE.Color(0x6f93b0),
  warm: new THREE.Color(0xf0a030),
  hot: new THREE.Color(0xe5383b),
  good: new THREE.Color(0x35b56f),
};

const HOSE_COLOR = 0x1c4272;

const hasData = (v) => Number.isFinite(v) && !(ZERO_IS_NO_DATA && v === 0);

// cool blue-grey -> amber -> red across a range; null when there is no data
function tempColor(value, { cool, hot }, out) {
  if (!hasData(value)) return null;
  const t = THREE.MathUtils.clamp((value - cool) / (hot - cool), 0, 1);
  return t < 0.5 ? out.lerpColors(COLORS.cool, COLORS.warm, t * 2) : out.lerpColors(COLORS.warm, COLORS.hot, t * 2 - 1);
}
function cellColor(v, out) {
  if (v <= CELL_V.low) return out.lerpColors(COLORS.hot, COLORS.warm, THREE.MathUtils.clamp((v - CELL_V.empty) / (CELL_V.low - CELL_V.empty), 0, 1));
  return out.lerpColors(COLORS.warm, COLORS.good, THREE.MathUtils.clamp((v - CELL_V.low) / (CELL_V.ok - CELL_V.low), 0, 1));
}

// ---------------------------------------------------------------- helpers

function boxAt([x, y, z], [sx, sy, sz]) {
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  geo.translate(x, y, z);
  return geo;
}
// cylinder with its axis along x / z
function cylX(radius, length, [x, y, z], radiusRear = radius, segments = 24) {
  const geo = new THREE.CylinderGeometry(radius, radiusRear, length, segments); // top (+y) becomes +x
  geo.rotateZ(-Math.PI / 2);
  geo.translate(x, y, z);
  return geo;
}
function cylZ(radius, length, [x, y, z], segments = 20) {
  const geo = new THREE.CylinderGeometry(radius, radius, length, segments);
  geo.rotateX(Math.PI / 2);
  geo.translate(x, y, z);
  return geo;
}
function cylY(radius, length, [x, y, z], segments = 16) {
  const geo = new THREE.CylinderGeometry(radius, radius, length, segments);
  geo.translate(x, y, z);
  return geo;
}
const curveOf = (pts) => new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.25);
const tube = (pts, radius) => new THREE.TubeGeometry(curveOf(pts), Math.max(12, pts.length * 10), radius, 8);

function noDataTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const c = canvas.getContext('2d');
  c.beginPath();
  c.arc(48, 48, 40, 0, Math.PI * 2);
  c.fillStyle = 'rgba(30,30,32,0.92)';
  c.fill();
  c.lineWidth = 6;
  c.strokeStyle = '#b9b9bd';
  c.stroke();
  c.font = '700 58px -apple-system, "Helvetica Neue", Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#e4e4e7';
  c.fillText('?', 48, 52);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------- build

export function buildEV() {
  const L = LAYOUT;
  const group = new THREE.Group();
  group.name = 'ev';
  const parts = {};
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const add = (name, geo, mat, parent = group) => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    parent.add(m);
    return m;
  };
  // a named part made of several meshes
  const part = (name) => {
    const g = new THREE.Group();
    g.name = name;
    group.add(g);
    parts[name] = g;
    return g;
  };

  const M = {
    aluminium: std({ color: 0xb9bdc2, roughness: 0.45, metalness: 0.7 }),
    cast: std({ color: 0x9a9ea3, roughness: 0.7, metalness: 0.4 }),
    black: std({ color: 0x151517, roughness: 0.6, metalness: 0.2 }),
    steel: std({ color: 0x2b2d30, roughness: 0.6, metalness: 0.6 }),
    iron: std({ color: 0x3b3d40, roughness: 0.8, metalness: 0.4 }),
    red: std({ color: 0xc8201c, roughness: 0.5, metalness: 0.2 }),
    brass: std({ color: 0xc9a24a, roughness: 0.35, metalness: 0.9 }),
    orange: std({ color: 0xf26a1b, roughness: 0.6, metalness: 0 }),
    redCable: std({ color: 0xc02a26, roughness: 0.6, metalness: 0 }),
    grey: std({ color: 0xc4c6c4, roughness: 0.7, metalness: 0, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }),
    clear: std({ color: 0xdfe8ec, roughness: 0.2, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false }),
    green: std({ color: 0x3fd13a, roughness: 0.5, metalness: 0 }),
    white: std({ color: 0xe6e6e2, roughness: 0.6, metalness: 0 }),
    box: std({ color: 0xbfc3c7, roughness: 0.4, metalness: 0.6, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
    dash: new THREE.MeshBasicMaterial({ color: 0xfff1b8 }),
    hoseSupply: std({ color: 0x1c4272, roughness: 0.7, metalness: 0 }),
    hoseReturn: std({ color: 0x1c4272, roughness: 0.7, metalness: 0 }),
    coolantFlow: new THREE.MeshBasicMaterial({ color: 0x7fd0ff }),
    // one material per part that is coloured by live data
    motor: std({ color: 0x5b5b5e, roughness: 0.5, metalness: 0.5 }),
    inverter: std({ color: 0x5b5b5e, roughness: 0.55, metalness: 0.3 }),
    dcdc: std({ color: 0x5b5b5e, roughness: 0.55, metalness: 0.3 }),
    contactor: std({ color: 0x5b5b5e, emissive: 0x39e07a, emissiveIntensity: 0, roughness: 0.5, metalness: 0.1 }),
    pump: std({ color: 0x5b5b5e, emissive: 0x3aa0ff, emissiveIntensity: 0, roughness: 0.5, metalness: 0.2 }),
    packEdge: new THREE.LineBasicMaterial({ color: 0x5b5b5e }),
  };

  // ---- frame rails and rear axle, for context
  const frame = part('frame');
  for (const s of [-1, 1]) {
    add('frame_rail', boxAt([(L.frame.fromX + L.frame.toX) / 2, L.frame.y, s * L.frame.z], [L.frame.toX - L.frame.fromX, 4, 2]), M.steel, frame);
  }
  for (const x of [70, 30, -12, -80]) add('frame_crossmember', boxAt([x, L.frame.y, 0], [2, 3, 2 * L.frame.z]), M.steel, frame);
  const axle = part('rear_axle');
  add('axle_tube', cylZ(1.6, 50, [-57, 12.4, 0]), M.iron, axle);
  add('differential', new THREE.SphereGeometry(4.6, 18, 12).translate(-57, 12.4, 0), M.iron, axle);

  // ---- motor: finned aluminium barrel, black band and cast end bell at the
  // front, terminal block with three brass phase studs on top at the front
  const mo = L.motor;
  const r = mo.diameter / 2;
  const motor = part('motor');
  const barrelLen = mo.length - 4;
  const fins = new THREE.Shape();
  const FINS = 36;
  for (let i = 0; i < FINS * 2; i++) {
    const a = (i / (FINS * 2)) * Math.PI * 2;
    const rr = i % 2 ? r : r - 0.38;
    if (i === 0) fins.moveTo(rr * Math.cos(a), rr * Math.sin(a)); else fins.lineTo(rr * Math.cos(a), rr * Math.sin(a));
  }
  const barrel = new THREE.ExtrudeGeometry(fins, { depth: barrelLen, bevelEnabled: false });
  barrel.rotateY(Math.PI / 2); // extrusion axis z -> x
  barrel.translate(mo.at[0] - mo.length / 2, mo.at[1], mo.at[2]);
  add('motor_barrel', barrel, M.motor, motor);
  const frontX = mo.at[0] + mo.length / 2;
  add('motor_band', cylX(r + 0.05, 1, [frontX - 3.5, mo.at[1], mo.at[2]]), M.black, motor);
  add('motor_end_bell', cylX(r - 0.6, 3, [frontX - 1.5, mo.at[1], mo.at[2]], r), M.cast, motor);
  add('motor_shaft_cap', cylX(1.6, 0.6, [frontX + 0.2, mo.at[1], mo.at[2]]), M.cast, motor);
  const tb = [frontX - 3.2, mo.at[1] + r + 0.7, mo.at[2]];
  add('motor_terminal_block', boxAt(tb, [2.2, 1.6, 5]), M.black, motor);
  const studZ = [-1.5, 0, 1.5];
  for (const dz of studZ) add('motor_phase_stud', cylY(0.5, 0.7, [tb[0], tb[1] + 1, tb[2] + dz], 6), M.brass, motor);

  // ---- red adapter plate, bell housing, gearbox, driveshaft
  const ap = L.adapter_plate;
  const adapter = part('adapter_plate');
  add('adapter_ring', cylX(ap.diameter / 2, ap.thickness, ap.at, ap.diameter / 2, 32), M.red, adapter);
  add('adapter_plate_top', boxAt([ap.at[0], ap.at[1] + 5.2, ap.at[2]], [ap.thickness, 6, 9]), M.red, adapter);
  add('adapter_hub', cylX(r + 0.6, 2.2, [ap.at[0] + 1.6, ap.at[1], ap.at[2]]), M.red, adapter);
  const tr = L.transmission;
  const trans = part('transmission');
  const bellLen = tr.bellFrontX - tr.bellRearX;
  add('bell_housing', cylX(7, bellLen, [(tr.bellFrontX + tr.bellRearX) / 2, tr.y, 0], 4.6), M.iron, trans);
  add('gearbox', boxAt([(tr.bellRearX + tr.tailX + 8) / 2, tr.y, 0], [tr.bellRearX - tr.tailX - 8, 8.5, 8]), M.iron, trans);
  add('gearbox_tail', cylX(3.6, 9, [tr.tailX + 4.5, tr.y - 0.6, 0], 2.4), M.iron, trans);
  add('shifter', cylY(0.45, 12, [tr.tailX + 12, tr.y + 9, 0], 8), M.steel, trans);
  const ds = L.driveshaft;
  const shaftLen = Math.hypot(ds.fromX - ds.toX, ds.fromY - ds.toY);
  const shaft = new THREE.CylinderGeometry(1.5, 1.5, shaftLen, 16);
  shaft.rotateZ(-Math.PI / 2);
  const driveshaft = add('driveshaft', shaft, M.steel);
  driveshaft.position.set((ds.fromX + ds.toX) / 2, (ds.fromY + ds.toY) / 2, 0);
  driveshaft.rotation.z = Math.atan2(ds.fromY - ds.toY, ds.fromX - ds.toX);
  parts.driveshaft = driveshaft;

  // ---- inverter: black finned box, three red phase cables down to the motor
  const inv = L.inverter;
  const inverter = part('inverter');
  add('inverter_body', boxAt(inv.at, inv.size), M.inverter, inverter);
  const invFace = inv.at[0] + inv.size[0] / 2; // the face that looks forward into the bay
  for (let i = 0; i < 11; i++) {
    const z = inv.at[2] - inv.size[2] / 2 + 0.5 + (i * (inv.size[2] - 1)) / 10;
    add('inverter_fin', boxAt([invFace + 0.4, inv.at[1] + 1.2, z], [0.8, inv.size[1] - 3, 0.3]), M.inverter, inverter);
  }
  const phase = part('phase_cables');
  studZ.forEach((dz, i) => {
    const z0 = inv.at[2] + (i - 1) * 2.6;
    const from = [invFace, inv.at[1] - inv.size[1] / 2 + 1, z0];
    const [v1, v2] = L.phase_cable_via;
    add('phase_cable', tube([from, [v1[0], v1[1], z0], [v2[0], v2[1], tb[2] + dz], [tb[0], tb[1] + 1.2, tb[2] + dz]], 0.42), M.redCable, phase);
  });

  // ---- coolant pump in the supply hose: body plus an impeller that spins
  const pumpPart = part('coolant_pump');
  add('coolant_pump_body', cylZ(1.7, 3.4, L.coolant_pump.at), M.pump, pumpPart);
  const impeller = new THREE.Group();
  impeller.position.set(L.coolant_pump.at[0], L.coolant_pump.at[1], L.coolant_pump.at[2] + 1.9);
  for (let i = 0; i < 3; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.7, 0.4), M.aluminium);
    blade.rotation.z = (i * Math.PI) / 3;
    impeller.add(blade);
  }
  pumpPart.add(impeller);

  // ---- HV junction box: translucent grey shell so the contactor, the long
  // main fuse, the three small fuses and the heavy red cables show
  const hb = L.hv_box;
  const hvBox = part('hv_box');
  add('hv_box_shell', boxAt(hb.at, hb.size), M.grey, hvBox);
  const shellEdges = new THREE.LineSegments(new THREE.EdgesGeometry(boxAt(hb.at, hb.size)), new THREE.LineBasicMaterial({ color: 0xd8dad8 }));
  hvBox.add(shellEdges);
  const [hx, hy, hz] = hb.at;
  const yIn = hy - hb.size[1] / 2 + 1.4;
  const contactor = part('contactor');
  hvBox.add(contactor);
  parts.contactor = contactor;
  add('contactor_body', boxAt([hx + 4.2, yIn + 0.4, hz + 2.2], [3.4, 2.8, 3.6]), M.contactor, contactor);
  for (const dx of [-0.9, 0.9]) add('contactor_stud', cylY(0.65, 1.1, [hx + 4.2 + dx, yIn + 2.3, hz + 2.2], 6), M.brass, contactor);
  add('main_fuse', boxAt([hx - 1.5, yIn, hz - 3.6], [8.5, 1.7, 1.9]), M.clear, hvBox);
  add('main_fuse_element', boxAt([hx - 1.5, yIn, hz - 3.6], [7.2, 0.5, 0.9]), M.brass, hvBox);
  for (let i = 0; i < 3; i++) add('small_fuse', cylZ(0.5, 3, [hx - 3.4 + i * 2.6, yIn, hz + 0.6], 10), M.white, hvBox);
  add('hv_box_cable', tube([[hx - 7, hy - 0.5, hz], [hx - 5.8, yIn + 0.4, hz - 3.6]], 0.55), M.redCable, hvBox);
  add('hv_box_cable', tube([[hx + 2.8, yIn + 0.4, hz - 3.6], [hx + 4.4, yIn + 1.6, hz - 0.6], [hx + 3.3, yIn + 2.6, hz + 2.2]], 0.55), M.redCable, hvBox);
  add('hv_box_cable', tube([[hx + 5.1, yIn + 2.6, hz + 2.2], [hx + 6.2, yIn + 1.4, hz + 0.6], [hx + 7, hy - 0.5, hz]], 0.55), M.redCable, hvBox);

  // ---- the rest of the bay
  const fb = L.fuse_box;
  const fuseBox = part('fuse_box');
  add('fuse_box_base', boxAt([fb.at[0], fb.at[1] - 1.5, fb.at[2]], [fb.size[0], fb.size[1] - 3, fb.size[2]]), M.white, fuseBox);
  add('fuse_box_lid', boxAt([fb.at[0], fb.at[1] + 1, fb.at[2]], [fb.size[0], 3, fb.size[2]]), M.clear, fuseBox);
  add('fuse_box_board', boxAt([fb.at[0], fb.at[1] - 0.3, fb.at[2]], [fb.size[0] - 3, 0.4, fb.size[2] - 3]), M.black, fuseBox);
  const b12 = L.battery_12v;
  const battery12 = part('battery_12v');
  add('battery_12v_case', boxAt(b12.at, b12.size), M.green, battery12);
  for (const dz of [-3.6, 3.6]) add('battery_12v_post', cylY(0.5, 0.9, [b12.at[0] - 2, b12.at[1] + b12.size[1] / 2 + 0.4, b12.at[2] + dz], 8), M.cast, battery12);
  const bb = L.brake_booster.at;
  const booster = part('brake_booster');
  add('booster_can', cylX(4.6, 4.5, bb), M.black, booster);
  add('master_cylinder', cylX(1.3, 6, [bb[0] + 5, bb[1], bb[2]]), M.cast, booster);
  add('brake_reservoir', boxAt([bb[0] + 5.5, bb[1] + 2, bb[2]], [4, 2, 2.6]), M.white, booster);
  const radiator = part('radiator');
  add('radiator_core', boxAt(L.radiator.at, L.radiator.size), M.aluminium, radiator);
  for (const dz of [-1, 1]) { // end tanks
    add('radiator_tank', boxAt([L.radiator.at[0], L.radiator.at[1], L.radiator.at[2] + dz * (L.radiator.size[2] / 2 + 0.6)], [L.radiator.size[0] + 0.4, L.radiator.size[1], 1.2]), M.black, radiator);
  }
  const dcdc = part('dcdc');
  add('dcdc_body', boxAt(L.dcdc.at, L.dcdc.size), M.dcdc, dcdc);
  for (let i = 0; i < 6; i++) {
    add('dcdc_fin', boxAt([L.dcdc.at[0] - 3 + i * 1.2, L.dcdc.at[1] + L.dcdc.size[1] / 2 + 0.3, L.dcdc.at[2]], [0.3, 0.6, L.dcdc.size[2] - 0.6]), M.dcdc, dcdc);
  }
  const vac = part('vacuum_pump');
  add('vacuum_pump_motor', cylZ(1.5, 4.5, L.vacuum_pump.at), M.black, vac);
  add('vacuum_pump_head', boxAt([L.vacuum_pump.at[0], L.vacuum_pump.at[1], L.vacuum_pump.at[2] + 3], [3.2, 3.2, 1.6]), M.cast, vac);

  // ---- battery box in the bed: translucent aluminium shell, six modules in
  // two stacks of three, disconnect on the rear face, four steel beams
  const bx = L.battery_box;
  const batteryBox = part('battery_box');
  add('battery_box_shell', boxAt(bx.at, bx.size), M.box, batteryBox);
  batteryBox.add(new THREE.LineSegments(new THREE.EdgesGeometry(boxAt(bx.at, bx.size)), M.packEdge));
  const modules = [];
  const mod = L.module;
  for (let i = 0; i < MODULES; i++) {
    const stack = Math.floor(i / 3);
    const level = i % 3;
    const at = [bx.at[0], mod.bottomY + level * mod.pitchY, mod.stackZ[stack]];
    const material = std({ color: 0x5b5b5e, roughness: 0.55, metalness: 0.2 });
    const m = add(`pack_module_${i + 1}`, boxAt(at, mod.size), material);
    parts[m.name] = m;
    // cell-spread bar on the face towards the tailgate: dark track, bright fill
    const faceX = at[0] - mod.size[0] / 2 - 0.06;
    const trackW = mod.size[2] - 3;
    const track = new THREE.Mesh(new THREE.PlaneGeometry(trackW, 0.9).rotateY(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x101012 }));
    track.position.set(faceX, at[1], at[2]);
    group.add(track);
    const fillGeo = new THREE.PlaneGeometry(trackW, 0.6).translate(trackW / 2, 0, 0).rotateY(-Math.PI / 2); // grows from one end
    const fill = new THREE.Mesh(fillGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    fill.name = `pack_module_${i + 1}_spread`;
    fill.position.set(faceX - 0.03, at[1], at[2] - trackW / 2);
    group.add(fill);
    modules.push({ material, fill });
  }
  const dis = L.disconnect.at;
  const disconnect = part('disconnect');
  add('disconnect_base', cylX(1.9, 0.5, [dis[0], dis[1], dis[2]], 1.9, 6), M.black, disconnect);
  add('disconnect_knob', cylX(1.3, 1.6, [dis[0] - 1, dis[1], dis[2]], 1.5), M.red, disconnect);
  add('disconnect_handle', boxAt([dis[0] - 2, dis[1], dis[2]], [0.7, 2.8, 0.9]), M.red, disconnect);
  const be = L.battery_beams;
  const beams = part('battery_beams');
  for (const x of be.xs) for (const y of [be.topY, be.bottomY]) {
    add('battery_beam', boxAt([x, y, 0], [be.bar, be.bar, 2 * be.halfWidth]), M.steel, beams);
  }
  const ch = L.charger;
  const charger = part('charger');
  add('charger_body', boxAt(ch.at, ch.size), M.aluminium, charger);
  for (let i = 0; i < 10; i++) {
    add('charger_fin', boxAt([ch.at[0], ch.at[1] + ch.size[1] / 2 + 0.3, ch.at[2] - ch.size[2] / 2 + 0.5 + (i * (ch.size[2] - 1)) / 9], [ch.size[0] - 0.8, 0.6, 0.25]), M.aluminium, charger);
  }

  // ---- cabling
  const hvCurve = curveOf(L.hv_cable);
  const hvCable = part('hv_cable');
  add('hv_cable_main', tube(L.hv_cable, 0.75), M.orange, hvCable);
  add('hv_cable_dcdc', tube(L.hv_cable_dcdc, 0.55), M.orange, hvCable);
  for (const lead of L.charger_leads) add('charger_lead', tube(lead, 0.4), M.orange, hvCable);
  parts.charge_cable = add('charge_cable', tube(L.charge_cable, 0.4), M.orange);

  // ---- coolant loop: thin dark-blue hoses, radiator -> pump -> inverter -> radiator
  const supplyCurve = curveOf(L.coolant_hose_supply);
  const returnCurve = curveOf(L.coolant_hose_return);
  parts.coolant_hose_supply = add('coolant_hose_supply', tube(L.coolant_hose_supply, 0.5), M.hoseSupply);
  parts.coolant_hose_return = add('coolant_hose_return', tube(L.coolant_hose_return, 0.5), M.hoseReturn);
  const coolantDots = [];
  const dotGeo = new THREE.CylinderGeometry(0.62, 0.62, 1.5, 8).rotateX(Math.PI / 2);
  for (const curve of [supplyCurve, returnCurve]) {
    for (let i = 0; i < 9; i++) {
      const d = new THREE.Mesh(dotGeo, M.coolantFlow);
      d.visible = false;
      group.add(d);
      coolantDots.push({ mesh: d, curve, phase: i / 9 });
    }
  }

  // charging: dots from the charge port to the charger, then up the leads into the box
  const chargeDots = [];
  for (const [curve, count] of [[curveOf(L.charge_cable), 5], ...L.charger_leads.map((lead) => [curveOf(lead), 2])]) {
    for (let i = 0; i < count; i++) {
      const d = new THREE.Mesh(dotGeo, M.dash);
      d.visible = false;
      group.add(d);
      chargeDots.push({ mesh: d, curve, phase: i / count });
    }
  }

  // current flow: dashes that travel along the main HV cable
  const dashes = [];
  const dashGeo = new THREE.CylinderGeometry(0.95, 0.95, 2.4, 8).rotateX(Math.PI / 2); // axis along local z for lookAt
  for (let i = 0; i < 16; i++) {
    const d = new THREE.Mesh(dashGeo, M.dash);
    d.visible = false;
    group.add(d);
    dashes.push(d);
  }

  // ---- "no data" markers: a small ? badge floating on each sensed part
  const markerTex = noDataTexture();
  const markers = {};
  const marker = (key, [x, y, z]) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: markerTex, depthTest: false, transparent: true }));
    s.position.set(x, y, z);
    s.scale.setScalar(4.2);
    s.renderOrder = 10;
    s.name = `no_data_${key}`;
    group.add(s);
    markers[key] = s;
  };
  marker('motorTempC', [mo.at[0] - 1, mo.at[1] - 2, mo.at[2] - r - 2.5]);
  marker('inverterTempC', [inv.at[0] + 4, inv.at[1] + 6.5, inv.at[2]]);
  marker('packTempC', [bx.at[0], bx.at[1] + bx.size[1] / 2 + 4, bx.at[2] + 14]);
  marker('cellV', [bx.at[0] - bx.size[0] / 2 - 1, bx.at[1], bx.at[2] + 4]);
  marker('packAmps', [20, 19.5, -15]);
  marker('contactor', [hx + 4.2, hy + 6, hz + 2.2]);
  marker('pump', [L.coolant_pump.at[0], L.coolant_pump.at[1] + 4, L.coolant_pump.at[2]]);
  marker('dcdcVolts', [L.dcdc.at[0], L.dcdc.at[1] + 5, L.dcdc.at[2]]);

  // ---- live data -> colours. Called whenever the state changes.
  const tmp = new THREE.Color();
  const lastCells = { moduleMin: [], moduleSpread: [] }; // exposed for checks
  function paint(material, color, key) {
    material.color.copy(color || COLORS.noData);
    if (key) markers[key].visible = !color;
  }
  function apply(state) {
    paint(M.motor, tempColor(state.motorTempC, TEMP_RANGE_C.motor, tmp), 'motorTempC');
    const invColor = tempColor(state.inverterTempC, TEMP_RANGE_C.inverter, tmp);
    paint(M.inverter, invColor, 'inverterTempC');
    // hoses: dark blue, tinted a little by inverter temperature (the return side carries the heat)
    M.hoseSupply.color.set(HOSE_COLOR);
    M.hoseReturn.color.set(HOSE_COLOR);
    if (invColor) {
      M.hoseSupply.color.lerp(invColor, 0.1);
      M.hoseReturn.color.lerp(invColor, 0.26);
    }
    const pack = tempColor(state.packTempC, TEMP_RANGE_C.pack, tmp);
    paint(M.packEdge, pack, 'packTempC');
    M.box.color.copy(pack || COLORS.noData).lerp(new THREE.Color(0xbfc3c7), 0.45);

    // six cells per module: colour by the lowest, bar for the spread
    const cells = Array.isArray(state.cellV) && state.cellV.length === CELLS ? state.cellV : null;
    let anyModule = false;
    modules.forEach(({ material, fill }, i) => {
      const mine = cells ? cells.slice(i * 6, i * 6 + 6).filter(hasData) : [];
      if (!mine.length) {
        material.color.copy(COLORS.noData);
        fill.visible = false;
        lastCells.moduleMin[i] = null;
        lastCells.moduleSpread[i] = null;
        return;
      }
      anyModule = true;
      const lo = Math.min(...mine);
      const spread = Math.max(...mine) - lo;
      lastCells.moduleMin[i] = lo;
      lastCells.moduleSpread[i] = spread;
      cellColor(lo, material.color);
      fill.visible = true;
      fill.scale.z = Math.max(0.03, Math.min(1, spread / CELL_SPREAD_FULL_V));
      fill.material.color.copy(spread >= CELL_SPREAD_WARN_V ? COLORS.warm : COLORS.good);
    });
    markers.cellV.visible = !anyModule;

    const v = state.dcdcVolts;
    let dc = null;
    if (hasData(v)) {
      dc = v < DCDC_V.low || v > DCDC_V.high ? COLORS.hot : v < DCDC_V.ok[0] || v > DCDC_V.ok[1] ? COLORS.warm : COLORS.good;
    }
    paint(M.dcdc, dc, 'dcdcVolts');

    const known = (b) => typeof b === 'boolean';
    M.contactor.color.set(known(state.contactor) ? (state.contactor ? 0x1f6f43 : 0x1b1b1d) : COLORS.noData.getHex());
    markers.contactor.visible = !known(state.contactor);
    M.pump.color.set(known(state.pump) ? (state.pump ? 0x2f6fa8 : 0x1b1b1d) : COLORS.noData.getHex());
    markers.pump.visible = !known(state.pump);
    markers.packAmps.visible = !Number.isFinite(state.packAmps);
  }

  // ---- per-frame animation: current dashes, contactor glow, pump impeller
  let flow = 0;
  let coolantFlow = 0;
  let chargeFlow = 0;
  const ahead = new THREE.Vector3();
  function tick(dt, clock, state) {
    // While charging, current goes charge port -> charger -> pack at the back of
    // the truck; the long cable to the front carries next to nothing, so its
    // dashes stop and the charge-side dots run instead.
    const charging = state.charging === true;
    if (charging) chargeFlow = (chargeFlow + Math.max(dt, 0) * 0.45) % 1;
    for (const { mesh, curve, phase } of chargeDots) {
      mesh.visible = charging;
      if (!charging) continue;
      const t = (chargeFlow + phase) % 1;
      curve.getPointAt(t, mesh.position);
      if (t < 0.97) mesh.lookAt(curve.getPointAt(t + 0.03, ahead));
    }
    const amps = !charging && Number.isFinite(state.packAmps) ? state.packAmps : 0;
    // The curve runs hv_box -> pack. Discharge (positive amps) flows pack -> hv_box.
    const speed = -Math.sign(amps) * (0.05 + 0.4 * Math.min(1, Math.abs(amps) / AMPS_FULL_SPEED));
    if (amps !== 0) flow = (flow + speed * dt + 1) % 1;
    dashes.forEach((d, i) => {
      d.visible = amps !== 0;
      if (!d.visible) return;
      const t = (flow + i / dashes.length) % 1;
      hvCurve.getPointAt(t, d.position);
      hvCurve.getPointAt(Math.min(1, t + 0.01), ahead);
      if (t < 0.99) d.lookAt(ahead);
    });
    M.contactor.emissiveIntensity = state.contactor === true ? 1.6 + 0.5 * Math.sin(clock * 3) : 0;
    M.pump.emissiveIntensity = state.pump === true ? 0.9 + 0.5 * Math.sin(clock * 6) : 0;
    if (state.pump === true) {
      impeller.rotation.z -= dt * 14;
      coolantFlow = (coolantFlow + Math.max(dt, 0) * COOLANT_FLOW_SPEED) % 1;
    }
    // each hose is defined in its flow direction, so t simply increases
    for (const { mesh, curve, phase } of coolantDots) {
      mesh.visible = state.pump === true;
      if (!mesh.visible) continue;
      const t = (coolantFlow + phase) % 1;
      curve.getPointAt(t, mesh.position);
      if (t < 0.985) mesh.lookAt(curve.getPointAt(t + 0.015, ahead));
    }
  }

  return { group, parts, apply, tick, materials: M, lastCells };
}
