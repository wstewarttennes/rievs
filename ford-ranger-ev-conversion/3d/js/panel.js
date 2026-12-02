// Demo panel for checking the state API by hand. Hidden by default; press D
// (or the backtick key) to toggle it. Everything here goes through
// rangerModel.setState, the same call the dashboard will make.

export function createPanel(api, { open = false, autoOrbit = () => true } = {}) {
  const panel = document.getElementById('panel');
  if (!panel) return;

  const el = (tag, props = {}, children = []) => {
    const node = Object.assign(document.createElement(tag), props);
    for (const child of children) node.append(child);
    return node;
  };
  const row = (label, ...controls) => {
    const r = el('div', { className: 'row' }, [el('span', { className: 'label', textContent: label })]);
    r.append(...controls);
    panel.append(r);
  };

  const refreshers = [];
  // A button that is lit while isOn(state) holds.
  const button = (text, isOn, onClick) => {
    const b = el('button', { type: 'button', textContent: text });
    b.addEventListener('click', () => onClick(api.getState()));
    refreshers.push((s) => b.classList.toggle('on', !!isOn(s)));
    return b;
  };
  const toggle = (text, key) => button(text, (s) => s[key], (s) => api.setState({ [key]: !s[key] }));
  const slider = (key, min, max, unit) => {
    const input = el('input', { type: 'range', min, max, step: 1 });
    const out = el('span', { className: 'value' });
    input.addEventListener('input', () => api.setState({ [key]: Number(input.value) }));
    refreshers.push((s) => {
      input.value = s[key];
      out.textContent = `${Math.round(s[key])}${unit}`;
    });
    return [input, out];
  };

  panel.append(el('div', { className: 'title', textContent: 'rangerModel.setState demo  (D to hide)' }));
  row('Doors',
    button('Driver', (s) => s.doors.driver, (s) => api.setState({ doors: { driver: !s.doors.driver } })),
    button('Passenger', (s) => s.doors.passenger, (s) => api.setState({ doors: { passenger: !s.doors.passenger } })),
    toggle('Tailgate', 'tailgate'), toggle('Tonneau', 'tonneau'));
  row('Lights', toggle('Headlights', 'headlights'), toggle('Brake', 'brake'), toggle('Reverse', 'reverse'));
  row('Turn',
    ...['left', 'right', 'hazard'].map((t) => button(t, (s) => s.turn === t,
      (s) => api.setState({ turn: s.turn === t ? null : t }))),
    button('off', (s) => s.turn === null, () => api.setState({ turn: null })));
  row('Charge', toggle('Charging', 'charging'), ...slider('soc', 0, 100, '%'));
  // x-ray and some canned live data to exercise the colouring
  const cells = (base, lowAt, low) => Array.from({ length: 36 }, (_, i) => (i === lowAt ? low : base + ((i * 7) % 5) * 0.004));
  const preset = (text, data) => {
    const b = el('button', { type: 'button', textContent: text });
    b.addEventListener('click', () => api.setState(data));
    return b;
  };
  row('X-ray', toggle('X-ray', 'xray'), toggle('Labels', 'labels'),
    preset('cool', { motorTempC: 34, inverterTempC: 32, packTempC: 18, cellV: cells(3.92, -1), packAmps: 20, contactor: true, pump: false, dcdcVolts: 13.8 }),
    preset('hot', { motorTempC: 104, inverterTempC: 88, packTempC: 47, cellV: cells(3.45, 14, 3.08), packAmps: 280, contactor: true, pump: true, dcdcVolts: 12.1 }),
    preset('regen', { packAmps: -90 }),
    preset('no data', { motorTempC: null, inverterTempC: null, packTempC: null, cellV: null, packAmps: null, contactor: null, pump: null, dcdcVolts: null }));
  row('Gear', ...['P', 'R', 'N', 'D'].map((g) => button(g, (s) => s.gear === g, () => api.setState({ gear: g }))));
  row('Speed', ...slider('speedMph', 0, 90, ' mph'));
  row('View',
    ...['front34', 'rear34', 'side', 'front', 'rear', 'top', 'above'].map((v) => {
      const b = el('button', { type: 'button', textContent: v });
      b.addEventListener('click', () => api.setView(v));
      return b;
    }));
  const orbit = el('button', { type: 'button', textContent: 'Auto orbit' });
  orbit.classList.toggle('on', autoOrbit());
  orbit.addEventListener('click', () => {
    api.setAutoOrbit(!autoOrbit());
    orbit.classList.toggle('on', autoOrbit());
  });
  row('Camera', orbit);

  const refresh = (s) => refreshers.forEach((fn) => fn(s));
  api.onChange(refresh);
  refresh(api.getState());

  panel.hidden = !open;
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    if (e.key === 'd' || e.key === 'D' || e.key === '`') panel.hidden = !panel.hidden;
  });
}
