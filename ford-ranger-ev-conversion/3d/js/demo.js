// Illustrative demo loop for pages with no live truck: about 40 seconds of
// parked -> driving -> regen -> charging -> parked. demoState(t) is a pure
// function of time and returns a patch for rangerModel.setState().
//
// The numbers are made up but kept plausible for this truck: a 36S pack
// (108 to 151 V), cells 3.0 to 4.2 V, motor and inverter 30 to 90 C.

export const DEMO_SECONDS = 40;
export const PUMP_ON_ABOVE_C = 48;   // coolant pump runs while the inverter is hotter than this

const PHASES = { park1: 4, drive: 19, regen: 25, charge: 36 }; // end time of each phase, seconds
const SOC_FULL = 62;                 // state of charge at the start and end of the loop
const SOC_AFTER_DRIVE = 57;

const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const span = (t, from, to) => Math.min(1, Math.max(0, (t - from) / (to - from)));
// resting cell voltage for a state of charge, roughly linear across the usable band
const cellAt = (soc) => 3.3 + (soc / 100) * 0.8;

export function demoState(seconds) {
  const t = ((seconds % DEMO_SECONDS) + DEMO_SECONDS) % DEMO_SECONDS;
  const driving = t >= PHASES.park1 && t < PHASES.drive;
  const regen = t >= PHASES.drive && t < PHASES.regen;
  const charging = t >= PHASES.regen + 1 && t < PHASES.charge;

  // speed: up to a cruise with a little variation, then down through regen
  const up = ease(span(t, PHASES.park1, PHASES.park1 + 5));
  const down = 1 - ease(span(t, PHASES.drive, PHASES.regen));
  const speedMph = driving || regen ? 44 * up * down + (driving ? 4 * Math.sin(t * 0.9) * up : 0) : 0;

  // pack current: positive = discharge
  let packAmps = 0;
  if (driving) packAmps = 55 + 120 * up * (0.6 + 0.4 * Math.sin(t * 0.7 + 1)) + 60 * (1 - up) * span(t, PHASES.park1, PHASES.park1 + 1);
  else if (regen) packAmps = -75 * down * span(t, PHASES.drive, PHASES.drive + 0.8);
  else if (charging) packAmps = -17 * span(t, PHASES.regen + 1, PHASES.regen + 2.5) * (1 - span(t, PHASES.charge - 1, PHASES.charge));

  // temperatures: warm through the drive, cool afterwards, back to the start by the loop end
  const heat = ease(span(t, PHASES.park1, PHASES.drive)) * (1 - ease(span(t, PHASES.drive, DEMO_SECONDS - 1)));
  const motorTempC = 33 + 49 * heat;
  const inverterTempC = 32 + 40 * heat;
  const packTempC = 24 + 5 * ease(span(t, PHASES.park1, PHASES.regen)) * (1 - ease(span(t, PHASES.charge, DEMO_SECONDS)));

  // state of charge: down over the drive, a touch back in regen, refilled on charge
  let soc = SOC_FULL;
  if (driving) soc = lerp(SOC_FULL, SOC_AFTER_DRIVE, span(t, PHASES.park1, PHASES.drive));
  else if (regen) soc = lerp(SOC_AFTER_DRIVE, SOC_AFTER_DRIVE + 0.4, span(t, PHASES.drive, PHASES.regen));
  else if (t >= PHASES.regen) soc = lerp(SOC_AFTER_DRIVE + 0.4, SOC_FULL, ease(span(t, PHASES.regen + 1, PHASES.charge)));

  // cells: resting voltage, sagging under load and lifted while charging, with a small fixed spread
  const loaded = cellAt(soc) - packAmps * 0.00035;
  const cellV = Array.from({ length: 36 }, (_, i) => +(loaded + ((i * 7) % 5 - 2) * 0.004).toFixed(3));

  return {
    gear: driving || regen ? 'D' : 'P',
    speedMph,
    brake: regen && down > 0.05,
    charging,
    soc,
    motorTempC,
    inverterTempC,
    packTempC,
    cellV,
    packAmps,
    contactor: driving || regen || charging,
    pump: inverterTempC > PUMP_ON_ABOVE_C,
    dcdcVolts: driving || regen || charging ? 13.9 : 13.4,
  };
}
