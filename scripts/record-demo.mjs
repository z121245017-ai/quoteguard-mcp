import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {launch,root,ready,clickCase,view} from './browser-util.mjs';
const dir=path.join(root,'.work/video');await mkdir(dir,{recursive:true});
const browser=await launch();
const ctx=await browser.newContext({viewport:{width:1920,height:960},deviceScaleFactor:1,offline:true,recordVideo:{dir,size:{width:1920,height:960}}});
const page=await ctx.newPage(),video=page.video(),opened=performance.now();
const captions=[],sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function chapter(seconds,caption,action) {
  const from=performance.now();await action();
  captions.push({at:(from-opened)/1000,caption});await sleep(Math.max(0,seconds*1000-(performance.now()-from)));
}
await chapter(8,'QuoteGuard checks a Solana agent’s swap quote against a signed market capture.',()=>ready(page));
await chapter(8,'A simulated 500 bps deviation crosses the 150 bps limit. The guard returns BLOCK.',async()=>{await page.locator('.verdict').hover()});
await chapter(8,'At 18 bps, the generated quote passes the captured price and liquidity checks.',()=>clickCase(page,'tight'));
await chapter(7,'A thin long-tail pool and an expired price each supply a reason to stop.',()=>clickCase(page,'thin'));
await chapter(7,'A late caller timestamp blocks a quote even when its price looks acceptable.',()=>clickCase(page,'stale'));
await chapter(7,'A narrow reserve buffer triggers WARN. The execution adapter halts on warnings.',()=>clickCase(page,'buffer'));
await chapter(8,'The BONK research memo links prices, reserves, holder concentration and peer data.',()=>view(page,'memo'));
await chapter(9,'Open a figure to see the original endpoint, UTC retrieval time, JSON Pointer and SHA-256.',async()=>{await page.locator('[data-claim=concentration] button').click();await page.waitForSelector('dialog[open] .hash')});
await chapter(8,'Changing a single reserve digit fails verification at the exact claim and value.',async()=>{await page.getByRole('button',{name:'Close evidence'}).click();await page.getByRole('button',{name:'Tamper with one digit'}).click();await page.waitForSelector('.verifybar.bad')});
await chapter(7,'The JSON-RPC trace exposes the same verification result available over stdio.',async()=>{await view(page,'trace');await page.locator('#panel .terminal').first().evaluate(n=>n.scrollTop=0);await page.evaluate(()=>scrollTo(0,0))});
await chapter(7,'Replay the inspection offline, or give an agent the read-only live MCP tools.',async()=>{await view(page,'decision');await clickCase(page,'tight');await page.evaluate(()=>scrollTo(0,0))});
const duration=84;await ctx.close();const source=await video.path();
const captionContext=await browser.newContext({viewport:{width:1920,height:120},deviceScaleFactor:1,offline:true});
const cap=await captionContext.newPage();
await cap.setContent('<style>*{box-sizing:border-box}html,body{width:1920px;height:120px;margin:0;background:#10261f;color:#fafdfb;overflow:hidden}body{display:grid;place-items:center;font:500 31px/1.3 Arial,sans-serif}p{margin:0;text-align:center;padding:0 70px}</style><p></p>');
const list=[];
for(const [i,c] of captions.entries()){
  await cap.locator('p').evaluate((n,t)=>n.textContent=t,c.caption);
  const bounds=await cap.locator('p').boundingBox();if(bounds.y<0||bounds.y+bounds.height>120)throw Error('Subtitle exceeds its band');
  const file='subtitle-'+i+'.png';await cap.screenshot({path:path.join(dir,file)});
  list.push("file '"+file+"'","duration "+((captions[i+1]?.at??duration)-(i===0?0:c.at)).toFixed(3));
}
list.push("file 'subtitle-"+(captions.length-1)+".png'");
await writeFile(path.join(dir,'captions.ffconcat'),list.join('\n')+'\n');await browser.close();
const ff=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-i',source,'-f','concat','-safe','0','-i',path.join(dir,'captions.ffconcat'),
  '-filter_complex','[0:v]fps=24,pad=1920:1080:0:0:color=0x10261f[ui];[ui][1:v]overlay=0:960:format=auto,format=yuv420p[finished]',
  '-map','[finished]','-an','-t',String(duration),'-r','24','-c:v','libx264','-threads','4','-preset','fast','-crf','17','-movflags','+faststart',path.join(root,'docs/demo_quoteguard_1080p.mp4')],{stdio:'inherit'});
if(ff.status!==0)throw Error('Video encoding failed');
await writeFile(path.join(dir,'capture.json'),JSON.stringify({source:path.basename(source),duration,captions},null,2));
console.log('Encoded real browser interactions with a separately rendered caption band.');
