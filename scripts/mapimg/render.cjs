const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage({deviceScaleFactor:1});
for (const [f,w,h] of [['layout',2600,1960],['iso',3200,2200]]) { await p.setViewportSize({width:w,height:h}); await p.goto('file:///tmp/mapimg/'+f+'.svg'); await p.screenshot({path:'/tmp/mapimg/'+f+'.png'}); }
await b.close(); })();
