import test from 'node:test';
import assert from 'node:assert/strict';
import {imageOutputPlan} from '../../dist/image-sizing.mjs';

test('image size preview uses output pixel rounding, selected DPI and explicit edge caps',()=>{
 assert.deepEqual({...imageOutputPlan({width:595.28,height:841.89},600),message:undefined},{width:4961,height:7016,dpi:600,safe:true,message:undefined});
 const capped=imageOutputPlan({width:1600,height:2000},600,4096);assert.equal(capped.width,3277);assert.equal(capped.height,4096);assert.equal(capped.dpi,147);assert.equal(capped.safe,true);
 const crop=imageOutputPlan({width:595.28*.5,height:841.89*.25},600);assert.equal(crop.width,2481);assert.equal(crop.height,1754);
});
test('unsafe image preview reports dimensions before allocating, and rejects invalid settings',()=>{
 const large=imageOutputPlan({width:1600,height:2000},600);assert.equal(large.safe,false);assert.match(large.message,/安全尺寸/);assert.equal(large.width,13334);assert.equal(large.height,16667);
 for(const maxEdge of [-1,1,63,16385,NaN])assert.throws(()=>imageOutputPlan({width:300,height:400},600,maxEdge));assert.throws(()=>imageOutputPlan({width:0,height:100},600));
});
