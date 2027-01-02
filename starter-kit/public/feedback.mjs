export const impacts = {
  aircraft: ['spark','shortSmoke'], ship: ['flash','spray','longSmoke']
};
export const alerts = [
  {priority:1, event:'missile', tone:'urgent', callout:'회피'},
  {priority:2, event:'stall', tone:'pulse', callout:'실속'},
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
