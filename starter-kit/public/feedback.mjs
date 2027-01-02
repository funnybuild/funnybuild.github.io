export const impacts = {
  aircraft: ['spark','shortSmoke'], ship: ['flash','spray','longSmoke']
};
export const alerts = [
  {priority:1, event:'missile', tone:'urgent', callout:'회피'},
  {priority:1, event:'stall', tone:'urgent', callout:'실속'},
  {priority:2, event:'fuel', tone:'pulse', callout:'연료'},
  {priority:3, event:'gear', tone:'chime', callout:'착륙 장치'}
];
export function nextAlert(events) {
  return alerts.find(a => events.includes(a.event)) ?? null;
}
export function displays(saEnabled, contacts) {
  return {sa: saEnabled ? [...contacts] : null, mfd: [...contacts]};
}
export const haptics = {
  GroundRoll: {low:.22, high:.06}, brake:{low:.35,high:.1}, impact:{low:.6,high:.45}
};
export function vibration(event, grounded, gain=1) {
  const p = haptics[event];
  if (!p || (!grounded && event !== 'impact')) return [0,0];
  const strength = Math.max(0,Math.min(1,gain));
  return [p.low*strength,p.high*strength];
}

// Wheels on the ground, 0..1 for the low and the high motor. Speeds in m/s, sinceTouchdown in seconds.
export function groundRoll({grounded, speed, brake = 0, kindling = 0, sinceTouchdown = Infinity}) {
  if (!grounded) return [0,0];
  const roll = Math.min(1, Math.max(0, speed) / 80), punch = Math.exp(-4 * sinceTouchdown);
  return [haptics.GroundRoll.low*roll + haptics.brake.low*brake*Math.min(1,speed/20) + .5*punch + .3*kindling,
    haptics.GroundRoll.high*roll + .25*punch].map(v => Math.min(1,v));
}
// Combat goes first: the ground is turned down while something happens, each has a gain of its own, and the sum has a ceiling.
export function mix(ground, combat, gain = {ground:1, combat:1}, ceiling = .9) {
  const duck = 1 - .7*Math.min(1, Math.max(...combat)*gain.combat);
  return ground.map((g,i) => Math.min(ceiling, g*gain.ground*duck + combat[i]*gain.combat));
}
