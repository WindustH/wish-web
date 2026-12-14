import { browserFixture } from '../frontend/browserFixture.mjs';
import {execFileSync} from 'node:child_process';
import { webSource } from '../source.mjs';
import ts from 'typescript';
const baseline=execFileSync('git',['show',`${process.env.BASELINE_REF??'HEAD'}:src/ui/markdown.ts`], {encoding:'utf8'});
const virtualId='\0markdown-baseline.ts';
 const html=`<!doctype html><html><body><script type="module">
 import {createMarkdownBlocks as baseline} from 'virtual:markdown-baseline';
 import {createMarkdownBlocks as mapped} from '/src/ui/markdown.ts';
 const paragraph=${JSON.stringify('A paragraph with **bold**, _emphasis_, [a link](https://example.com), `code`, &amp; and repeated words.\n\n')};
 window.bench=()=>{
  const results={};
  for(const [name,factory] of [['baseline',baseline],['mapped',mapped]]) {
   const source=paragraph.repeat(400), cold=[],stream=[];
   for(let round=0;round<5;round++) {
    const render=factory(),start=performance.now();render(source,'Copy');cold.push(performance.now()-start);
    const updates=performance.now();for(let i=0;i<30;i++)render(source+'Live '+'.'.repeat(i+1),'Copy',true);stream.push((performance.now()-updates)/30);
   }
   const median=a=>a.sort((x,y)=>x-y)[2];results[name]={coldMs:median(cold),streamUpdateMs:median(stream)};
  }
  return results;
 };window.fixture=true;
 </script></body></html>`;
 await browserFixture(html,async({js})=>console.log(JSON.stringify(await js('window.bench()'))), {
  plugins: [{
    name: 'markdown-benchmark-baseline',
    async resolveId(source, importer) {
      if(source==='virtual:markdown-baseline')return virtualId;
      if(importer===virtualId)return this.resolve(source, webSource('src/ui/markdown.ts').pathname);
    },
    load(id) {
      if(id===virtualId)return ts.transpileModule(baseline, {
        compilerOptions: {target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext},
      }).outputText;
    },
  }],
});
