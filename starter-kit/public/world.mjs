// Synthetic adapter. All lengths in metres. East is +X in the demo.
export function scene(zone, speedMps, buildings = []) {
  const clouds = { temporalJitter: 0.15, historyWeight: 0.85, farLayerStartM: 12000 };
  if (zone === 'zone_dokdo') return {
    clouds, layers: ['sea','island','fleet'], foliage: [], roads: [],
    fleet: [{east: 2400, north: 0}, {east: 2800, north: 450}],
    dawn(seconds) {
      const t = Math.min(1, Math.max(0, (seconds - 240) / 480));
      const sun = t*t*(3-2*t);
      return {sun, horizonDither: 1/255, exposureEV: -0.5 - sun, glare: 0.08*(1-sun)};
    }
  };
  if (zone === 'zone_busan') return {clouds, layers: ['harbour','corridor'],
    landmarks: ['bridge','tower','quay'].map((mesh,i) =>
      ({mesh, east: i*500, north: 350, lodM: [250,900,2200]}))};
  if (!['zone_capital','zone_capital_gimpo'].includes(zone)) throw Error('Unknown zone');
  return {clouds, layers:['terrain','synthetic','buildings'],
    indirectScale: 1 - 0.5*Math.min(1, Math.max(0,(speedMps-100)/100)),
    buildings: buildings.filter(b => !b.estimated || b.roadOverlap === false)
      .map(b => ({...b, roofSlot:'Roof'}))};
}

// Normalised, fictional geometry only. No input imagery.
export function overlay(airport, u, v) {
  if (!['RKSS','RKSI'].includes(airport) || ![u,v].every(n => n >= 0 && n <= 1)) return null;
  if (u > .05 && u < .95 && (Math.abs(v-.3)<.035 ||
      (airport==='RKSI' && Math.abs(v-.7)<.035))) return 'runway';
  return u>.3 && u<.7 && v>.4 && v<.6 ? 'apron' : 'grass';
}
