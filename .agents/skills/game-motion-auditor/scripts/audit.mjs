import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
const [base,out]=process.argv.slice(2);
if (!!base!==!!out) throw Error('Supply both a local Vite URL and a new output directory');
execFileSync('npm',['test','--','src/render/footwork.test.ts','src/render/athletePose.test.ts','src/render/motionAudit.test.ts','src/render/rallyAudit.test.ts'],{cwd:'.',stdio:'inherit'});
if (base) {
  const url=new URL(base);
  if(url.protocol!=='http:' || !['localhost','127.0.0.1','[::1]'].includes(url.hostname)) throw Error('Expected local HTTP server');
  mkdirSync(out);
  const {chromium}=await import('../../develop-web-game/node_modules/playwright/index.mjs');
  const browser=await chromium.launch({channel:process.env.WEB_GAME_CHANNEL || 'chrome',args:['--use-angle=swiftshader']});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:850}});
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    for(const name of ['gallery','steps','turn','footview','rally']){
      const response=await page.goto(new URL('/.agents/skills/game-motion-auditor/fixtures/'+name+'.html',url).href,{waitUntil:'networkidle',timeout:60000});
      if(!response.ok()) throw Error(name+' '+response.status());
      await page.locator('canvas').first().waitFor({state:'visible',timeout:15000});
      if(errors.length) throw Error(errors.join('\n'));
      await page.screenshot({path:join(out,name+'.png'),fullPage:true});
      console.log(name,(await page.locator('body').innerText()).slice(0,250));
    }
  } finally {await browser.close()}
}
