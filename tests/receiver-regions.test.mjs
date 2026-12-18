import test from 'node:test';
import assert from 'node:assert/strict';
import {CONFIG} from '../src/game.js';
import {onControlPanel} from '../tools/receiver-regions.mjs';
import {lowerWidthAt} from '../src/deck.js';

test('外张承币区中的叠币保留合法身份，真正台外的按钮台落点继续检查',()=>{
 for(const side of[-1,1]){
  assert.equal(onControlPanel(CONFIG,{x:side*3.903379,y:.308906,z:3.218509}),false);
  const edge=lowerWidthAt(CONFIG,3.218509);
  assert.equal(onControlPanel(CONFIG,{x:side*4.15,y:.308906,z:3.218509}),false);
  assert.equal(onControlPanel(CONFIG,{x:side*(edge+.1),y:.308906,z:3.218509}),true);
 }
});
test('越过实际台面前沿后，控制台检测继续覆盖内沿落点',()=>{
 for(const side of[-1,1])assert.equal(onControlPanel(CONFIG,{x:side*3.903379,y:.308906,z:CONFIG.front+.2}),true);
});
