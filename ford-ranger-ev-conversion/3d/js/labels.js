// HTML labels for the x-ray view: crisp text over the canvas, each joined to
// its part by a thin leader line.
//
// Layout is a two-gutter scheme, redone every frame (it is a sort of at most
// 18 items): each visible label goes to the left or right edge of the view,
// whichever side its part is on screen, and the labels in a gutter are spread
// vertically so they can never overlap. Parts on the far side of the truck
// fade out as the camera orbits. Narrow views show only the most important
// labels; every other part keeps a dot that can be tapped to show its label.

import * as THREE from 'three';

const NARROW = 520;   // px: below this, labels are compact and limited to MAX_NARROW
const MEDIUM = 900;
const MAX_NARROW = 8;
const MAX_MEDIUM = 12;
const FAR_SIDE_Z = 9; // a part further than this from the centreline belongs to one side of the truck

// defs: [{ key, text, sub?, at: [x, y, z], value?: (state) => string }], most important first.
export function createLabels(container, defs) {
  const layer = document.createElement('div');
  layer.className = 'labels';
  layer.hidden = true;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  layer.append(svg);
  container.append(layer);

  const items = defs.map((def, rank) => {
    const el = document.createElement('div');
    el.className = 'label';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = def.text;
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = def.sub || '';
    const value = document.createElement('span');
    value.className = 'value';
    el.append(name, value, sub);
    layer.append(el);
    const line = document.createElementNS(svg.namespaceURI, 'line');
    const dot = document.createElementNS(svg.namespaceURI, 'circle');
    dot.setAttribute('r', 2.6);
    svg.append(line, dot);
    return {
      def, rank, el, value, line, dot,
      world: new THREE.Vector3(...def.at),
      sx: 0, sy: 0, side: 0, alpha: 0, shown: 0, width: 0, height: 0, y: 0, valueText: '',
    };
  });

  let pinned = null;        // a label shown because its dot was tapped
  let measuredFor = -1;     // viewport width the label sizes were measured at
  const v = new THREE.Vector3();

  function measure(width) {
    layer.classList.toggle('narrow', width < NARROW);
    for (const it of items) {
      it.width = it.el.offsetWidth;
      it.height = it.el.offsetHeight;
    }
    measuredFor = width;
  }

  // viewDir: unit vector from the truck towards the camera, in truck space.
  function update({ camera, width, height, viewDir, state, visible, dt }) {
    if (layer.hidden === visible) layer.hidden = !visible;
    if (!visible) return;

    // live values in the label text
    if (measuredFor !== width) measure(width);
    for (const it of items) {
      if (!it.def.value) continue;
      const text = it.def.value(state) || '';
      if (text === it.valueText) continue;
      it.valueText = text;
      it.value.textContent = text;
      it.width = it.el.offsetWidth; // only the label that changed is measured again
    }

    const limit = width < NARROW ? MAX_NARROW : width < MEDIUM ? MAX_MEDIUM : items.length;
    const centreX = width / 2;
    const gutters = [[], []];
    let taken = 0;       // labels shown so far, in priority order
    let bandTop = height; // screen band the parts occupy
    let bandBottom = 0;
    for (const it of items) {
      v.copy(it.world).project(camera);
      it.sx = (v.x * 0.5 + 0.5) * width;
      it.sy = (-v.y * 0.5 + 0.5) * height;
      // far side of the truck: fade out once the camera is round the other side
      const z = it.world.z;
      const facing = Math.abs(z) > FAR_SIDE_Z ? Math.sign(z) * viewDir.z : 1;
      const near = THREE.MathUtils.smoothstep(facing, -0.3, 0.05);
      // the first `limit` labels that are on the near side get shown, so a
      // hidden far-side part gives its place to the next most important one
      const wanted = near > 0.02 && (it === pinned || taken < limit);
      if (wanted && it !== pinned) taken++;
      if (near > 0.02) {
        bandTop = Math.min(bandTop, it.sy);
        bandBottom = Math.max(bandBottom, it.sy);
      }
      it.alpha = wanted ? near : 0;
      it.dotAlpha = near; // the dot stays for parts whose label is not shown
      if (!wanted) continue;
      // pick a gutter by which side of the view the part is on, with some
      // stickiness so a label does not flip-flop while the truck turns
      const dx = it.sx - centreX;
      if (it.side === 0 || Math.abs(dx) > 26) it.side = dx < 0 ? -1 : 1;
      gutters[it.side < 0 ? 0 : 1].push(it);
    }
    // keep the two gutters roughly even: move the labels nearest the middle
    for (const [from, to, sign] of [[gutters[0], gutters[1], 1], [gutters[1], gutters[0], -1]]) {
      while (from.length - to.length > 2) {
        from.sort((a, b) => Math.abs(b.sx - centreX) - Math.abs(a.sx - centreX));
        const moved = from.pop();
        moved.side = sign;
        to.push(moved);
      }
    }

    const pad = width < NARROW ? 6 : Math.max(10, width * 0.018);
    const top = 32; // clear of the demo tag
    const bottom = height - pad - (width < NARROW ? 40 : 46); // clear of the buttons
    // On a tall, narrow view the truck is a band across the middle with empty
    // space above and below, so each gutter stacks half its labels above the
    // truck and half below instead of laying them over it.
    const portrait = height > width * 1.1;
    const above = bandTop - height * 0.1;
    const below = bandBottom + height * 0.09;
    for (const gutter of gutters) {
      gutter.sort((a, b) => a.sy - b.sy);
      const gap = 5;
      let total = 0;
      for (const it of gutter) total += it.height + gap;
      // wanted positions, then one top-down and one bottom-up pass to separate
      const half = Math.ceil(gutter.length / 2);
      gutter.forEach((it, i) => {
        if (!portrait) it.y = height / 2 + (it.sy - height / 2) * 1.15 - it.height / 2;
        else if (i < half) it.y = above - (half - i) * (it.height + gap);
        else it.y = below + (i - half) * (it.height + gap);
      });
      let cursor = Math.max(top, Math.min(gutter.length ? gutter[0].y : top, bottom - total));
      for (const it of gutter) {
        it.y = Math.max(it.y, cursor);
        cursor = it.y + it.height + gap;
      }
      cursor = bottom;
      for (let i = gutter.length - 1; i >= 0; i--) {
        const it = gutter[i];
        it.y = Math.min(it.y, cursor - it.height);
        cursor = it.y - gap;
      }
    }

    const ease = 1 - Math.exp(-10 * dt);
    for (const it of items) {
      it.shown += (it.alpha - it.shown) * ease;
      const on = it.shown > 0.02;
      it.el.style.opacity = on ? it.shown.toFixed(2) : '0';
      it.el.style.visibility = on ? 'visible' : 'hidden';
      it.line.style.opacity = on ? (it.shown * 0.75).toFixed(2) : '0';
      it.dot.setAttribute('cx', it.sx.toFixed(1));
      it.dot.setAttribute('cy', it.sy.toFixed(1));
      it.dot.style.opacity = (0.35 + 0.65 * it.shown) * it.dotAlpha;
      if (!on) continue;
      const left = it.side < 0;
      const x = left ? pad : width - pad - it.width;
      it.el.style.transform = `translate(${x.toFixed(1)}px, ${it.y.toFixed(1)}px)`;
      it.line.setAttribute('x1', (left ? x + it.width + 3 : x - 3).toFixed(1));
      it.line.setAttribute('y1', (it.y + it.height / 2).toFixed(1));
      it.line.setAttribute('x2', it.sx.toFixed(1));
      it.line.setAttribute('y2', it.sy.toFixed(1));
    }
  }

  // Tap (not drag) near a dot: show that part's label. Tap elsewhere: clear it.
  function tap(x, y) {
    let best = null;
    let bestD = 26;
    for (const it of items) {
      const d = Math.hypot(it.sx - x, it.sy - y);
      if (d < bestD && it.dotAlpha > 0.3) { best = it; bestD = d; }
    }
    pinned = best;
    return best ? best.def.key : null;
  }

  // for checks: the rectangles of the labels currently shown
  function rects() {
    return items.filter((it) => it.shown > 0.5).map((it) => {
      const r = it.el.getBoundingClientRect();
      return { key: it.def.key, x: r.x, y: r.y, w: r.width, h: r.height };
    });
  }

  return { update, tap, rects };
}
