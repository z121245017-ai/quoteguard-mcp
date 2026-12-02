import {chromium} from 'playwright-core';
import {access,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
export const root=fileURLToPath(new URL('../',import.meta.url));
export const offline=new URL('../dist/offline.html',import.meta.url).href;
export async function launch(){
  const candidates=[process.env.CHROME_PATH,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium','/usr/bin/google-chrome',chromium.executablePath()].filter(Boolean);
  let executablePath;
  for(const p of candidates)if(await access(p).then(()=>true,()=>false)){executablePath=p;break}
  if(!executablePath)throw Error('Set CHROME_PATH to a Chromium executable');
  const tmp=path.join(root,'.work/browser-temp');await mkdir(tmp,{recursive:true});process.env.TMPDIR=tmp;
  return chromium.launch({executablePath,headless:true,args:['--disable-background-networking','--disable-breakpad','--disable-crash-reporter']});
}
export async function clickCase(page,key){await page.locator('[data-scenario="'+key+'"]').click();await page.waitForFunction(k=>document.querySelector('[data-scenario="'+k+'"]').getAttribute('aria-pressed')==='true',key)}
export async function view(page,key){await page.locator('[data-tab="'+key+'"]').click();await page.waitForFunction(k=>document.querySelector('[data-tab="'+k+'"]').getAttribute('aria-pressed')==='true',key)}
export async function ready(page){await page.goto(offline);await page.waitForSelector('body[data-ready=true]')}
