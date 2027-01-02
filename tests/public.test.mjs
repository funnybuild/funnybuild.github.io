import test from 'node:test';
import assert from 'node:assert/strict';
import {scene,overlay} from '../starter-kit/public/world.mjs';
import {nextAlert,displays,vibration,impacts} from '../starter-kit/public/feedback.mjs';
test('capital keeps confirmed geometry and clear estimates',()=>{
  const c=scene('zone_capital',250,[{estimated:true},{estimated:true,roadOverlap:true},
    {estimated:true,roadOverlap:false},{estimated:false,roadOverlap:true}]);
  assert.equal(c.buildings.length,2);
  assert.ok(c.buildings.every(b=>b.roofSlot==='Roof'));
  assert.ok(c.indirectScale<scene('zone_capital',0).indirectScale);
  assert.equal(overlay('RKSI',.5,.7),'runway');
  assert.equal(overlay('RKSS',.5,.7),'grass');
  assert.equal(overlay('RKSS',.5,.5),'apron');
});
test('independent maritime and harbour layers',()=>{
  const d=scene('zone_dokdo',0);
  assert.equal(d.roads.length+d.foliage.length,0);
  assert.ok(d.fleet.every(s=>s.east>0));
  assert.equal(d.dawn(720).sun,1);
  assert.equal(scene('zone_busan',0).landmarks.length,3);
});
test('display and feedback separation',()=>{
  assert.deepEqual(displays(false,[1]),{sa:null,mfd:[1]});
  assert.equal(nextAlert(['gear','missile']).priority,1);
  assert.deepEqual(vibration('GroundRoll',false),[0,0]);
  assert.notDeepEqual(impacts.aircraft,impacts.ship);
})
