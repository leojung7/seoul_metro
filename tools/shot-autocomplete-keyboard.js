// Screenshots of the list with a SIMULATED on-screen keyboard (a grey block drawn over the bottom of the page, and the
// visual viewport shrunk to match: iOS-style, layout viewport unchanged). Not a real iOS keyboard.
const path = require('path'), fs = require('fs');
const { open } = require('./e2e.js');
const EVID = path.resolve(__dirname, '..', 'evidence');
(async () => {
  for (const [profile, kb, label] of [['iphone', 300, 'iphone-portrait'], ['device:iPad (gen 7)', 420, 'ipad-portrait'], ['iphone-land', 170, 'iphone-landscape']]) {
    const h = await open(profile), p = h.page;
    await p.evaluate(() => { MAP.hasLayer = () => false; tab('route'); });
    await p.evaluate(kb => {
      const fake = { offsetTop: 0, offsetLeft: 0, width: innerWidth, height: innerHeight - kb, handlers: {}, addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); }, removeEventListener() {} };
      Object.defineProperty(window, 'visualViewport', { value: fake, configurable: true });
      const k = document.createElement('div');
      k.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${kb}px;background:#c9ccd3;color:#333;z-index:99999;display:flex;align-items:center;justify-content:center;font:600 20px sans-serif`;
      k.textContent = 'SIMULATED KEYBOARD'; document.body.appendChild(k);
    }, kb);
    await p.evaluate(() => { const i = document.querySelector('#rb'); i.scrollIntoView({ block: 'center' }); i.focus(); i.value = 'seo'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.waitForTimeout(500);
    await p.screenshot({ path: path.join(EVID, `autocomplete-keyboard-sim-${label}.png`) });
    const r = await p.evaluate(() => { const b = document.querySelector('#ac-pop').getBoundingClientRect(); return { top: b.top, bottom: b.bottom, visibleBottom: window.visualViewport.height }; });
    console.log(label, JSON.stringify(r), r.bottom <= r.visibleBottom + 1 ? 'OK above keyboard' : 'OVERLAPS KEYBOARD');
    await h.close();
  }
  process.exit(0);
})().catch(e => { console.log('ERR', e.message); process.exit(1); });
