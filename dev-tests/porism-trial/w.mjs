import fs from "node:fs"; import {start} from "/home/claude/research/porism/repo/web/js/engine.js";
const m=await WebAssembly.compile(fs.readFileSync("/home/claude/research/porism/repo/web/porism.wasm")); const e=await start(m);
const P=JSON.parse(fs.readFileSync("/tmp/h2h/theirs.json")); const by={};
for(const p of P){const t=performance.now(); const r=e.solve(p.text,{attempts:4000,seconds:20}); const s=(performance.now()-t)/1000; (by[p.src]??=[]).push([s,r.status,p.id]);}
for(const k in by){const a=by[k].map(x=>x[0]).sort((x,y)=>x-y); console.log(k,"n",a.length,"proved",by[k].filter(x=>x[1]=="proved").length,"median",a[a.length>>1].toFixed(3),"p90",a[Math.floor(a.length*.9)].toFixed(2),"max",a.at(-1).toFixed(1),"total",a.reduce((x,y)=>x+y,0).toFixed(0))}
