import test from 'node:test';
import assert from 'node:assert/strict';
import {release,view,otherMode,pad,keys,mapOrMfd,padReader,holdProgress,hysteresis,nightVision} from '../starter-kit/public/controls.mjs';
import {groundRoll,mix} from '../starter-kit/public/feedback.mjs';

const jet={id:1,enemy:true,domain:'air',locked:true}, ship={id:2,enemy:true,domain:'ship',locked:true}, friend={id:3,enemy:false,domain:'air',locked:true};
test('only a weapon of the domain of the target leaves', () => {
  assert.equal(release('AA',{domain:'air',count:2},jet).fire, true);
  assert.equal(release('AG',{domain:'ship',count:1},ship).fire, true);
  assert.equal(release('AA',{domain:'air',count:2},ship).reason, 'DOMAIN');
  assert.equal(release('AG',{domain:'ground',count:2},ship).reason, 'DOMAIN');
  assert.equal(release('AG',{domain:'air',count:2},jet).reason, 'MODE');
  assert.equal(release('AA',{domain:'air',count:0},jet).reason, 'EMPTY');
  const no = release('AA',{domain:'air',count:2},null);
  assert.ok(!no.fire && no.alert.priority === 2 && no.pulse.seconds < .2);
});
test('a change of the mode changes every layer together', () => {
  const all=[jet,ship,friend], aa=view('AA',all,1,true), ag=view(otherMode('AA'),all,1,false);
  const dim = layer => layer.contacts.filter(c => c.dim).map(c => c.id);
  assert.deepEqual([aa.hud,dim(aa.mfd),aa.sa], [{mode:'AA',chosen:1},[2],aa.mfd]);
  assert.deepEqual([ag.hud,ag.mfd.mode,dim(ag.mfd),ag.sa], [{mode:'AG',chosen:null},'AG',[1],null]);
});
test('short, long and double presses', () => {
  const play = steps => { const read=padReader(); return steps.map(([buttons,at]) => read(buttons,at)).filter(Boolean); };
  const press = (button, seconds) => play([[[button],0],[[button],seconds],[[],seconds+.01]]);
  assert.deepEqual([press('left',.2),press('left',.6)], [['mapOrMfd'],['statusText']]);
  assert.deepEqual([press('up',.2),press('up',2),press('down',.2),press('right',3)], [['helmet'],['helmet'],['clearTarget'],['nextTarget']]);
  assert.deepEqual([press('rightStick',.2),press('rightStick',.6)], [['masterMode'],['storesMenu']]);
  assert.deepEqual([press('leftStick',.2),press('leftStick',2)], [['nvg'],[]]);
  assert.deepEqual([press('menu',.2),press('menu',.7),press('menu',1.1)], [['options'],[],['restart']]);
  assert.deepEqual(play([[['left'],0],[['left'],.6],[['left'],2],[[],2.1]]), ['statusText']);
  assert.deepEqual(play([[['up'],0],[['up','right'],.1],[['right'],.2],[[],.3]]), []);
});
test('bindings name each action once, and map and displays stay apart', () => {
  const actions = Object.values(pad).flatMap(b => [b.short, b.long]).filter(Boolean);
  assert.equal(new Set(actions).size, actions.length);
  assert.ok(Object.values(keys).every(a => actions.includes(a)));
  const state = {saMap:false, mfdTargets:true};
  assert.deepEqual(mapOrMfd(false,state), {saMap:true, mfdTargets:true});
  assert.deepEqual(mapOrMfd(true,state), {saMap:false, mfdTargets:false});
});
test('hold, hysteresis and night vision', () => {
  assert.equal(holdProgress(.5), .5);
  assert.ok(hysteresis(true,.9) && !hysteresis(false,.9) && !hysteresis(true,.8));
  assert.equal(nightVision(false,.03), .03);
  assert.ok(nightVision(true,.03) > .1 && nightVision(true,50,{noise:1}) <= .85);
});
test('ground roll ends in the air and gives way to combat', () => {
  assert.deepEqual(groundRoll({grounded:false,speed:80}), [0,0]);
  assert.ok(groundRoll({grounded:true,speed:70})[0] > groundRoll({grounded:true,speed:20})[0]);
  assert.ok(groundRoll({grounded:true,speed:40,sinceTouchdown:0})[0] > groundRoll({grounded:true,speed:40})[0]);
  const together = mix([.5,.2],[.9,.9]);
  assert.ok(together.every(v => v <= 1) && together[0] < 1.4);
  assert.deepEqual(mix([.5,.2],[.9,.9],{ground:0,combat:0}), [0,0]);
});
