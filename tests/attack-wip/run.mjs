import { attacks } from './pdfs.mjs'
import { splitPages } from '/private/tmp/claude-501/s/129028838289/scratchpad/wt/review-exams/src/lib/books/split.ts'
const [name,...args]=process.argv.slice(2)
const pdf=await attacks[name](...args.map(Number)); globalThis.gc?.()
const base=process.memoryUsage.rss()/2**20|0; let peak=0,lag=0,last=Date.now(),written=0,pages=0
setInterval(()=>{const n=Date.now();lag=Math.max(lag,n-last-20);last=n;peak=Math.max(peak,process.memoryUsage.rss()/2**20|0);if(peak>9000){console.log(name,args.join(),'OVER 9 GB after',Date.now()-t,'ms');process.exit()}},20)
const t=Date.now()
let ext=0,polls=0
process.on('worker',w=>{const p=async()=>{try{const h=await w.getHeapStatistics();polls++;ext=Math.max(ext,h.external_memory/2**20|0);if(process.env.LOG)console.log(Date.now()-t,'ext',h.external_memory/2**20|0,'heap',h.total_heap_size/2**20|0,'rss',process.memoryUsage.rss()/2**20|0)}catch(e){if(process.env.LOG)console.log(e.code)}setTimeout(p,100)};p()})
let r; try{r=await splitPages({size:pdf.length,firstPage:1,opened:async()=>{},read:async(b,e)=>new Uint8Array(pdf.subarray(b,e)),save:async(p,b)=>{pages++;written+=b.length}})}catch(e){r=String(e)}
console.log(name,args.join(),JSON.stringify({file:pdf.length,r,ms:Date.now()-t,base,peak,ext,polls,lag,pages,writtenMB:written/2**20|0}));process.exit()
