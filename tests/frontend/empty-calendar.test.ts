import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarOptions } from '@wish-web/src/features/usage/chartOptions.ts';
test('an empty usage calendar renders its axis without dereferencing a missing bucket', () => {
  const option = calendarOptions({ buckets: [], bucketMs: 86400000, offsetMinutes: 0, endMs: 0 }, {
    foreground: '#fff', muted: '#aaa', line: '#333', surface: '#222', font: 'sans-serif', colors: [], heat: [],
  }, 'en') as any;
  assert.equal(option.xAxis.axisLabel.formatter('0'), '');
  assert.deepEqual(option.series[0].data, []);
});

function ranked(amounts: number[]) {
  const buckets = amounts.map((total_tokens, start_ms) => ({ start_ms, total_tokens }));
  const heat = ['zero','low','mid-low','mid-high','high'];
  const option = calendarOptions({buckets,bucketMs:1,endMs:amounts.length,offsetMinutes:0},
    { foreground:'#fff',muted:'#aaa',line:'#333',surface:'#222',font:'sans-serif',colors:[],heat },'en') as any;
  assert.deepEqual(option.visualMap.pieces.map((piece:any)=>piece.color),heat);
  assert.deepEqual(option.series[0].data.map((p:number[])=>p[2]),amounts,'tooltip data stays in original units and order');
  return option.series[0].data.map((p:number[])=>p[option.visualMap.dimension]);
}
test('heat ranks exclude empty periods and spread active periods over four levels despite an outlier',()=>{
  assert.deepEqual(ranked([0,5,0,500000,2,4,0]),[0,3,0,4,1,2,0]);
  assert.deepEqual(ranked([500000,0,5]),[4,0,1],'recompute ranks for each range');
});
test('equal usage always gets equal color, including zero and single-value windows',()=>{
  assert.deepEqual(ranked([0,0]),[0,0]);
  assert.deepEqual(ranked([7,0,7]),[4,0,4]);
  assert.deepEqual(ranked([1,3,3,9]),[1,3,3,4]);
});
