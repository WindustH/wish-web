import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

import { statistics as html } from './compatFixtures.mjs';
await browserFixture(html, async ({send,js,until})=>{
  await until('document.querySelectorAll(".legend-grid").length===1','shared model legend');
  for (const width of [1200,390,320]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<900});
    await until(`!!document.querySelector('.overlay-window-scrim')===${width>=900}`,'responsive dialog mode at '+width);
    await until(`!!document.querySelector('.quota-history canvas') && document.querySelectorAll('.quota-legend button').length===2`, 'global quota windows');
    assert.equal(await js(`document.querySelector('.quota-legend strong').textContent`), '96%');
    await until(`document.querySelector('.quota-history').scrollWidth<=document.querySelector('.quota-history').clientWidth+1`, 'resized quota plot fits at '+width);
    const [range,account]=await js(`['.statistics-usage-head','.quota-history'].map(s=>{
      const el=document.querySelector(s+' .control-select'),css=getComputedStyle(el);
      return [el.offsetWidth,el.offsetHeight,css.fontSize,css.padding,Math.round(el.getBoundingClientRect().right)];
    })`);
    assert.deepEqual(account,range,'matching controls at '+width);
    assert.equal(account[1],32);
    await js(`document.querySelector('.quota-legend button').click()`);
    await until(`document.querySelector('.quota-legend button').getAttribute('aria-pressed')==='false' && !!document.querySelector('.quota-history canvas')`,'toggle a quota window');
    await js(`document.querySelector('.quota-legend button').click()`);
    const count=width>=900?4:2;
    const visibleCounts = () => js("[...document.querySelectorAll('.legend-grid')].map(g=>({width:g.clientWidth,visible:[...g.children].filter(el=>el.getClientRects().length).length,all:g.children.length}))");
    try {
      await until(`[...document.querySelectorAll('.legend-grid')].every(g=>[...g.children].filter(el=>el.getClientRects().length).length===${count})`,'two rows at '+width);
    } catch(error) { console.error(await visibleCounts()); throw error; }
    for (const selector of ['.statistics-usage']) {
      const card=JSON.stringify(selector);
      assert.deepEqual(await js(`[...document.querySelector(${card}).querySelectorAll('.legend-grid button')].filter(b=>b.getClientRects().length).map(b=>Number(b.textContent.match(/model (\\d+)/i)[1]))`),[17,13,11,9].slice(0,count));
      await js(`document.querySelector(${card}).querySelector('.legend-more').click()`);
      await until(`document.querySelector(${card}).querySelector('.legend-more').getAttribute('aria-expanded')==='true'`,'expand');
      assert.equal(await js(`[...document.querySelector(${card}).querySelectorAll('.legend-grid button')].filter(b=>b.getClientRects().length).length`),7);
      await js(`document.querySelector(${card}).querySelector('.legend-more').click()`);
    }
    assert.equal(await js("document.querySelector('[data-stat=input]').textContent"),'62');
    assert.equal(await js("document.querySelector('[data-stat=total]').textContent"),'62');
    await js("document.querySelector('.statistics-model').click()");
    await until("document.querySelector('[data-stat=total]').textContent==='45' && document.querySelector('[data-stat=input]').textContent==='45'",'hidden model removed from totals');
    assert.equal(await js("document.querySelectorAll('.usage-range-picker').length"),2,'one range for totals and trends and one for the calendar');
    await js("document.querySelector('.statistics-model').click()");
    if(width<900) assert.equal(await js(`(()=>{const chart=document.querySelector('.model-share-chart').getBoundingClientRect(),legend=document.querySelector('.model-legend').getBoundingClientRect();return chart.bottom<=legend.top+1 && legend.width>=document.querySelector('.model-share').clientWidth-1})()`),true,'full-width legend follows the chart at '+width);
    await until("['.usage-calendar-summary','.usage-calendar-meta','.usage-calendar'].every(sel=>{const e=document.querySelector(sel);return e && e.scrollWidth<=e.clientWidth+1})",'calendar controls and plot fit at '+width);
  }
  await js(`document.querySelector('.quota-history .control-select').focus()`);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await until(`document.querySelectorAll('.control-select-option').length===2`,'placeholder account excluded');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await until(`!document.querySelector('.control-select-option')`,'close account picker');
  assert.equal(await js(`requests.some(path=>path.endsWith('/account'))`), false);
  assert.ok(await js('requests.some(path => path.includes("/daily") && path.includes("days=90"))'));
  await js(`document.querySelector('.usage-metrics [aria-label="Cumulative tokens"]').focus()`);
  await send('Input.dispatchKeyEvent', {type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});
  await send('Input.dispatchKeyEvent', {type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
  await until('!!document.querySelector(".usage-performance-card canvas")','keyboard selects the cumulative token chart');
  const {nodes} = await send('Accessibility.getFullAXTree');
  assert.ok(nodes.some(node=>node.role?.value==='image' && node.name?.value.includes('Cumulative token usage by model')),
    'the cumulative chart is named in the accessibility tree');
  await js('document.querySelector(".legend-more").click();document.querySelectorAll(".statistics-model").forEach(b=>b.click())');
  await until('document.querySelector("[data-stat=total]").textContent==="0" && !document.querySelector(".usage-performance-card canvas")','all models hidden in KPI and curves');
  await js('document.querySelector(".statistics-model").click()');
  await until('document.querySelector("[data-stat=total]").textContent==="17" && !!document.querySelector(".usage-performance-card canvas")','single model shows total and curve');
  await js('document.querySelector(".model-legend .btn:not(.legend-more)").click()');
  await until('document.querySelector("[data-stat=total]").textContent==="62"','show all restores totals');
  console.log('Shared legend ranks by tokens, collapses to two rows, and filters totals at 1200, 390 and 320px.');
});
