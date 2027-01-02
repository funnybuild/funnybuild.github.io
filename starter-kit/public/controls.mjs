// Synthetic rules of a game, without an engine. Nothing here describes a real aircraft, weapon or sensor.

// Master mode: what may be chosen and what may be fired.
export const modes = {AA: ['air'], AG: ['ground', 'ship']};
export const otherMode = mode => mode === 'AA' ? 'AG' : 'AA';
export const targetsFor = (mode, targets) => targets.filter(t => t.enemy && modes[mode].includes(t.domain));

// The last gate before a shot. Each display asks the same function, so that the picture never promises what the trigger refuses.
export function release(mode, weapon, target) {
  const deny = reason => ({fire:false, reason, alert:{priority:2, tone:'reject'}, pulse:{low:.15, high:.3, seconds:.08}});
  if (!weapon || weapon.count < 1) return deny('EMPTY');
  if (!modes[mode].includes(weapon.domain)) return deny('MODE');
  if (!target) return deny('NO TARGET');
  if (weapon.domain !== target.domain) return deny('DOMAIN');
  return target.locked ? {fire:true, reason:null, alert:null, pulse:null} : deny('NO LOCK');
}
// After a change of the mode a choice of the other domain is dropped. Every layer gets the same mode and list;
// enemies that the mode cannot fight stay on the maps, but dim.
export function view(mode, targets, chosen, saEnabled) {
  const fit = targetsFor(mode, targets), kept = fit.find(t => t.id === chosen)?.id ?? null;
  const layer = {mode, chosen:kept, contacts:targets.map(t => ({id:t.id, dim:t.enemy && !fit.includes(t)}))};
  return {hud:{mode, chosen:kept}, mfd:layer, sa:saEnabled ? layer : null};
}

// Buttons in flight. Short acts on letting go, long once while it is held. long:null is a long press that does nothing on purpose;
// without long the time does not matter. seconds: how long a long press takes, half a second unless given.
export const pad = {
  left: {short:'mapOrMfd', long:'statusText'}, up: {short:'helmet'}, right: {short:'nextTarget'}, down: {short:'clearTarget'},
  rightStick: {short:'masterMode', long:'storesMenu'}, leftStick: {short:'nvg', long:null},
  menu: {short:'options', long:'restart', seconds:1}
};
export const keys = {'[':'nvg', ']':'masterMode'};
// Seen from outside the button switches the small map, in the cockpit the targets on the displays; each keeps its own state.
export const mapOrMfd = (inCockpit, state) => inCockpit ? {...state, mfdTargets:!state.mfdTargets} : {...state, saMap:!state.saMap};
export function padReader(shortSeconds = .5) {
  let held = null, since = 0, spent = false;
  return (pressed, now) => {
    if (pressed.length > 1) { spent = true; held ??= pressed[0]; return null; }  // two at once count as nothing until all are let go
    const [key] = pressed;
    if (!key) {
      const quick = held && (!('long' in pad[held]) || now - since < shortSeconds);
      const action = held && !spent && quick ? pad[held].short : null;
      held = null; spent = false;
      return action;
    }
    if (!held) { held = key; since = now; spent = false; return null; }
    if (key !== held) spent = true;
    if (!spent && pad[held].long && now - since >= (pad[held].seconds ?? shortSeconds)) { spent = true; return pad[held].long; }
    return null;
  };
}
// Progress 0..1 of a button that has to be held, such as the restart in flight.
export const holdProgress = (seconds, needed = 1) => Math.min(1, Math.max(0, seconds / needed));
// On above one value, off below a lower one: no flutter at the edge.
export const hysteresis = (on, value, rise = .95, fall = .88) => on ? value > fall : value >= rise;

// Night vision for one pixel of brightness 0..1. Off returns the input, so it costs nothing. HUD and displays are drawn after it.
export function nightVision(enabled, luminance, {gain = 6, ceiling = .85, noise = 0, edge = 0} = {}) {
  if (!enabled) return luminance;
  const bright = 1 - Math.exp(-Math.max(0, luminance) * gain);
  return Math.min(ceiling, Math.max(0, bright * (1 - .6 * edge * edge) + noise * .04));
}
