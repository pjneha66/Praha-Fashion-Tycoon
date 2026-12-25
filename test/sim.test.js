import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newGame,apply,unitCost,trend,season,validSave} from '../src/sim.js';
const design = s => apply(s,{type:'design',name:'Linen Edit',category:'Casual',quality:2,color:'#771122'}).state;
test('design and production charge correct costs without mutating state',()=>{
 const a=newGame(),b=design(a),p=b.products[0]; assert.equal(a.products.length,0);assert.equal(b.cash,7640);
 const c=apply(b,{type:'produce',id:p.id,quantity:30}).state;assert.equal(c.cash,b.cash-30*unitCost(p));assert.equal(c.products[0].stock,30);
});
test('day consumes inventory, records revenue and fixed expenses',()=>{
 let s=design(newGame());s=apply(s,{type:'produce',id:1,quantity:30}).state;
 const b=apply(s,{type:'day'}).state;assert.equal(b.day,2);assert.ok(b.totalSold>0);assert.equal(b.products[0].stock,30-b.totalSold);assert.equal(b.cash,s.cash+b.totalRevenue-140);
});
test('reject invalid production, low funds and duplicate campaigns',()=>{
 const s=design(newGame());assert.equal(apply(s,{type:'produce',id:1,quantity:-10}).ok,false);
 assert.equal(apply({...s,cash:0},{type:'hire'}).ok,false);
 let c=apply(s,{type:'campaign'}).state;assert.equal(apply(c,{type:'campaign'}).ok,false);
});
test('runway and expansion enforce progression',()=>{
 let s=newGame();assert.equal(apply(s,{type:'runway'}).ok,false);assert.equal(apply(s,{type:'expand'}).ok,false);
 s.fame=20;assert.equal(apply(s,{type:'expand'}).state.store,2);
});
test('seasons, trends, validation',()=>{
 const s=newGame();assert.equal(trend(s),'Casual');s.day=15;assert.equal(season(s),'Summer');assert.equal(trend(s),'Formal');assert.equal(validSave(s),true);assert.equal(validSave({version:1}),false);
});
