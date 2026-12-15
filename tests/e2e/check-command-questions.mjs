import { browserSession } from '../frontend/browserFixture.mjs';

const [base, session, mode] = process.argv.slice(2);
await browserSession(null, async ({ send, js, until, click }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 950, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${base}/#/s/${session}` });
  const card = `.question-card.answerable.is-${mode === 'later' ? 'timed_out' : 'open'}`;
  await until(`!!document.querySelector('${card} .question-foot')`, 'live command form');
  await js(`document.querySelector('${card}').scrollIntoView({block:'center'})`);
  if (mode === 'skip') {
    await click(`${card} .question-foot .ghost`);
  } else {
    await click(`${card} .question-option`);
    await until(`!!document.querySelector('${card} .question-option.picked')`, 'selected');
    await click(`${card} .question-foot .primary`);
  }
  const kind = { now: 'answered', later: 'late', skip: 'skipped' }[mode];
  const closed = `!!document.querySelector('.question-card.is-${kind}:not(.answerable)')`;
  await until(closed, 'decision shown on original card');
  await js('window.beforeQuestionReload = true');
  await send('Page.reload');
  await until(`!window.beforeQuestionReload && document.readyState==='complete' && ${closed}`, 'decision survives reload');
  if (mode !== 'skip') await until(`document.querySelector('.question-card')?.textContent.includes('Here')`, 'same answer');
});
