import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import {launch,ready,root,view,clickCase} from './browser-util.mjs';
import {createService} from '../core/node-service.mjs';
import {scenario} from '../core/scenarios.mjs';
import {toCsv} from '../core/export.mjs';
const receipts=path.join(root,'docs/receipts'),shots=path.join(root,'docs/screenshots');
await Promise.all([mkdir(receipts,{recursive:true}),mkdir(shots,{recursive:true})]);
const {call,snapshot}=await createService();
const expectedTight=await call('solana_guard_swap_quote',scenario(snapshot,'tight'));
const browser=await launch(), report={browser:browser.version(),checked_at_utc:new Date().toISOString(),viewports:[]};
try {
  for(const [width,height] of [[1440,900],[768,900],[390,844],[320,740]]){
    const context=await browser.newContext({viewport:{width,height},offline:true,acceptDownloads:true});
    const page=await context.newPage(),errors=[],net=[],layouts=[];
    page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    page.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url())});
    async function layout(label) {
      const measure=await page.evaluate(()=>{
        const overflow=document.documentElement.scrollWidth-innerWidth;
        const dlg=document.querySelector('dialog[open]');
        const nodes=[...(dlg||document).querySelectorAll('button,select,h1,h2,.claim,.metric,.panelhead,.verdict,.intro,.reason,footer a')].filter(e=>e.getClientRects().length);
        const clipped=nodes.filter(e=>{const b=e.getBoundingClientRect();return b.right>innerWidth+.5||b.left<-.5||e.scrollWidth>e.clientWidth+1}).map(e=>e.textContent.slice(0,50));
        return {overflow,clipped};
      });
      assert.equal(measure.overflow,0,label+' viewport overflow');assert.deepEqual(measure.clipped,[],label+' clipped controls or text');
      layouts.push({view:label,horizontal_overflow_px:measure.overflow,clipped:measure.clipped.length});
    }
    await ready(page);await layout('wide');
    assert.equal(await page.locator('.verdict').innerText(),'BLOCK');
    if(width===1440)await page.screenshot({path:path.join(shots,'quote-block.png'),fullPage:true});
    await page.getByRole('button',{name:'Inspect pool reserve'}).click();await page.waitForSelector('dialog[open] .hash');
    assert.match(await page.locator('dialog .hash').innerText(),/^[a-f0-9]{64}$/);await layout('guard evidence');await page.getByRole('button',{name:'Close evidence'}).click();
    for(const [id,want] of [['tight','ALLOW'],['thin','BLOCK'],['stale','BLOCK'],['buffer','WARN']]){
      await clickCase(page,id);assert.equal(await page.locator('.verdict').innerText(),want);await layout(id);
    }
    await clickCase(page,'tight');
    const downloads={};
    for(const fmt of ['JSON','CSV']) {
      const wait=page.waitForEvent('download');await page.getByRole('button',{name:'Export '+fmt}).click();
      const dl=await wait;downloads[fmt]=await readFile(await dl.path(),'utf8');
    }
    assert.deepEqual(JSON.parse(downloads.JSON),expectedTight);
    assert.equal(downloads.CSV,toCsv(expectedTight));
    await view(page,'memo');assert.match(await page.locator('#verifyStatus').innerText(),/^Verified/);await layout('verified memo');
    if(width===1440)await page.screenshot({path:path.join(shots,'diligence-memo.png'),fullPage:true});
    await page.locator('[data-claim=concentration] button').click();await page.waitForSelector('dialog[open] .hash');await layout('memo evidence');
    if(width===1440){
      const modal=page.locator('dialog[open]');assert.equal(await modal.evaluate(n=>n.scrollHeight>n.clientHeight+1),false);
      await modal.screenshot({path:path.join(shots,'citation-inspector.png')});
    }
    await page.getByRole('button',{name:'Close evidence'}).click();
    await page.getByRole('button',{name:'Tamper with one digit'}).click();await page.waitForSelector('.verifybar.bad');
    assert.match(await page.locator('#verifyStatus').innerText(),/MEMO_TEXT_MISMATCH/);await layout('tampered memo');
    await page.getByRole('button',{name:'Restore verified memo'}).click();await page.waitForSelector('.verifybar:not(.bad)');
    await view(page,'pools');await layout('new pools');await page.getByRole('button',{name:'Compare all quote scenarios'}).click();await page.waitForSelector('#panel pre');await layout('batch');
    const batchText=await page.locator('#panel pre').innerText();
    const batchVerdicts=batchText.split('\n').map(line=>line.match(/  (ALLOW|WARN|BLOCK)  /)?.[1]);
    assert.deepEqual(batchVerdicts,['BLOCK','ALLOW','BLOCK','BLOCK','WARN']);
    assert.match(await page.locator('#panel').innerText(),/authority unconfirmed/);
    await view(page,'trace');assert.match(await page.locator('.terminal').first().innerText(),/solana_compare_quotes_batch/);await layout('MCP trace');
    assert.deepEqual(errors,[]);assert.deepEqual(net,[]);report.viewports.push({width,height,layouts,batch_verdicts:batchVerdicts,authority_reasons_visible:true,page_or_console_errors:errors,network_requests:net,exports:'all fields match'});
    await context.close();
  }
  report.screenshots=[];
  for(const name of ['quote-block.png','diligence-memo.png','citation-inspector.png']){
    const data=await readFile(path.join(shots,name));report.screenshots.push({name,width:data.readUInt32BE(16),height:data.readUInt32BE(20),scope:name.startsWith('citation')?'entire dialog':'full page',clipped_controls_or_text:0});
  }
  await writeFile(path.join(receipts,'chromium.json'),JSON.stringify(report,null,2)+'\n');
  console.log(report.browser,report.viewports.map(v=>v.width+'x'+v.height+' passed').join(', '));
}finally{await browser.close()}
