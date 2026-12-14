// Run from wish-web with BASELINE_REF set to the commit before incremental parsing.
// Measures parse + source-map + sanitize work, not Vue patch/layout or network time.
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
import { browserFixture } from '../frontend/browserFixture.mjs';
import { webSource } from '../source.mjs';

const ref = process.env.BASELINE_REF ?? '62babff';
const baseline = execFileSync('git', ['show', `${ref}:src/ui/markdown.ts`], { encoding: 'utf8' });
const virtualId = '\0markdown-baseline.ts';
const html = `<!doctype html><html><body><script type="module">
import {createMarkdownBlocks as baseline} from 'virtual:markdown-baseline';
import {createMarkdownBlocks as incremental} from '/src/ui/markdown.ts';
const section='## 标题 Heading\\n\\n中文与 English 123，**加粗**、_强调_、[链接](https://example.com) 和 &amp; 实体。\\n\\n- 第一项\\n- 第二项\\n\\n';
const cases={
 multiParagraph40k:section.repeat(400),
 multiParagraph100k:section.repeat(1000),
 singleParagraph:'普通文字 English '.repeat(600),
 referenceDefinitions:section.repeat(400)+'[forward][ref]\\n\\n[ref]: https://example.com\\n\\n',
};
const percentile=(xs,p)=>[...xs].sort((a,b)=>a-b)[Math.min(xs.length-1,Math.floor(xs.length*p))];
window.bench=async()=>{
 const results={};
 for(const [scenario,source] of Object.entries(cases)) {
  const data={baseline:{cold:[],update:[],final:[]},incremental:{cold:[],update:[],final:[]}};
  for(let round=0;round<4;round++) {
   // Alternate order and discard the first round to reduce warmup bias.
   const versions=round%2?[['incremental',incremental],['baseline',baseline]]:[['baseline',baseline],['incremental',incremental]];
   for(const [name,factory] of versions) {
    const render=factory(),start=performance.now();render(source,'Copy',true);
    const cold=performance.now()-start;let text=source;
    for(let i=0;i<24;i++) {
     text+=scenario!=='singleParagraph'&&i%8===0?'\\n\\nNext paragraph ': 'more text ';const tick=performance.now();render(text,'Copy',true);
     if(round)data[name].update.push(performance.now()-tick);
    }
    const tick=performance.now();render(text,'Copy',false);
    if(round){data[name].final.push(performance.now()-tick);data[name].cold.push(cold);}
    await new Promise(resolve=>setTimeout(resolve,0));
   }
  }
  results[scenario]={characters:source.length};
  for(const [name,times] of Object.entries(data))results[scenario][name]={
   coldMs:percentile(times.cold,.5),updateP50Ms:percentile(times.update,.5),
   updateP95Ms:percentile(times.update,.95),finalMs:percentile(times.final,.5),
  };
 }
 return results;
};window.fixture=true;
</script></body></html>`;
await browserFixture(html, async ({ js }) => {
  console.log(JSON.stringify({ baseline: ref, results: await js('window.bench()') }, null, 2));
}, {
  plugins: [{
    name: 'markdown-incremental-baseline',
    async resolveId(source, importer) {
      if (source === 'virtual:markdown-baseline') return virtualId;
      if (importer === virtualId) return this.resolve(source, webSource('src/ui/markdown.ts').pathname);
    },
    load(id) {
      if (id === virtualId) return ts.transpileModule(baseline, {
        compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
      }).outputText;
    },
  }],
});
