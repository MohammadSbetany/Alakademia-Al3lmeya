import { open } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { splitPages } from '../wt/review-exams/src/lib/books/split.ts'
import { writePdf } from '../wt/review-exams/scripts/test-pdf.ts'
const [pages,bytes]=process.argv.slice(2).map(Number); await writePdf('legit.pdf',{pages,imageBytes:bytes})
const f=await open('legit.pdf'); const size=(await f.stat()).size; let first=1,peak=0,own=0
const iv=setInterval(()=>{own=Math.max(own,process.memoryUsage.rss()/2**20|0);try{for(const l of execFileSync('ps',['-o','rss=,command=','-ax'],{encoding:'utf8'}).split('\n'))if(l.includes('split-process')&&!l.includes('ps -o'))peak=Math.max(peak,parseInt(l)/1024|0)}catch{}},150)
const t=Date.now(); const steps=[]
while(first<=pages){const s=Date.now();const r=await splitPages({size,firstPage:first,opened:async()=>{},read:async(b,e)=>{const u=new Uint8Array(e-b);await f.read(u,0,e-b,b);return u},save:async()=>{}});if(r.refused){console.log(r);break}steps.push([r.nextPage-first,Date.now()-s]);first=r.nextPage}
console.log({pages,bytes,size,ms:Date.now()-t,steps:steps.length,longest:Math.max(...steps.map(s=>s[1])),childMB:peak,ownMB:own});clearInterval(iv);await f.close()
