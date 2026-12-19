// Lines-page UX suite: (1) every control of the Character-length filter follows the EN/한 toggle, (2) the "All Lines" tile.
// Run: node tools/e2e-suite-lines-ux.js     Expected values are computed here, independently, from data.js.
const {open}=require('./e2e.js');const fs=require('fs'),path=require('path'),vm=require('vm');
const ROOT=path.resolve(__dirname,'..');
const results=[];const mk=prof=>(name,pass,detail='')=>{results.push({prof,name,pass:!!pass,detail:String(detail).slice(0,300)});console.log((pass?'PASS ':'FAIL ')+`[${prof}] ${name}${detail?' — '+String(detail).slice(0,300):''}`)};

// ---- independent expectation from data.js ----
const c={};vm.createContext(c);vm.runInContext(fs.readFileSync(path.join(ROOT,'data.js'),'utf8')+';this.ST=ST;this.GS=GS;this.LO=LO;',c);
const {ST,GS,LO}=c;
const strip=s=>{let o='',d=0;for(const ch of String(s)){if(ch==='('||ch==='（'){d++;continue}if(ch===')'||ch==='）'){d=Math.max(0,d-1);continue}if(d===0)o+=ch}return o};
const lenKo=s=>[...strip(s)].filter(ch=>!/\s/.test(ch)).length, lenEn=s=>[...strip(s)].filter(ch=>/\p{L}/u.test(ch)).length;
const variants=s=>[{ko:s.ko,en:s.en},...Object.values(s.displayNames||{}).map(v=>({ko:v.ko,en:v.en}))];
const vlen=(mode,v)=>mode==='ko'?lenKo(v.ko):lenEn(v.en);
const maxLen=mode=>Math.max(...ST.flatMap(s=>variants(s).map(v=>vlen(mode,v))));
const hubs=ST.filter(s=>s.ln.length>1);
const expAll=(mode,n,{tr=false}={})=>ST.filter(s=>(!tr||s.ln.length>1)&&variants(s).some(v=>vlen(mode,v)===n)).length;

async function run(prof){
  const ok=mk(prof);const mobile=prof!=='desktop';const t=await open(prof);const p=t.page;const wait=ms=>p.waitForTimeout(ms);
  const safe=async(n,f)=>{try{await f()}catch(e){ok(n,false,'EXCEPTION '+String(e.message).split('\n')[0])}};
  const toggle=async()=>{await p.evaluate(()=>document.querySelector('#lg').click());await wait(300)};
  const setLang=async l=>{if(await p.evaluate(()=>S.lang)!==l)await toggle()};
  await p.evaluate(()=>{window.__noReload=123;tab('lines')});await wait(300);
  const ctrl=()=>p.evaluate(()=>{const tx=e=>e.textContent.replace(/\s+/g,' ').trim();return {
    cl:[...document.querySelectorAll('#cl option')].map(tx),so:[...document.querySelectorAll('#so option')].map(tx),
    tr:tx(document.querySelector('#tr').closest('label')),lens:[...document.querySelectorAll('#lens [data-len]')].map(tx),
    head:tx(document.querySelector('#lens').closest('.card').querySelector('b')),
    aria:[document.querySelector('#cl').getAttribute('aria-label'),document.querySelector('#so').getAttribute('aria-label')],
    placeholder:document.querySelector('#lf').getAttribute('placeholder')}});
  const EN={cl:['Korean character count','English letter count'],so:['Sort: route order (connected)','Sort: A → Z (English)','Sort: 가나다 (Korean)'],tr:'Transfers only',lens:['All','2 letters','3 letters','4 letters','5 letters','6+ letters']};
  const KO={cl:['한글 글자수','영문 글자수'],so:['정렬: 노선 순서','정렬: A → Z (영문)','정렬: 가나다'],tr:'환승역만',lens:['전체','2글자','3글자','4글자','5글자','6글자 이상']};

  // ================= ISSUE 1: localization =================
  await safe('issue1',async()=>{
    await setLang('en');await p.evaluate(()=>drawLines());
    let a=await ctrl();
    ok('English mode: count selector = Korean character count / English letter count',JSON.stringify(a.cl)===JSON.stringify(EN.cl),JSON.stringify(a.cl));
    ok('English mode: sort options exactly as specified',JSON.stringify(a.so)===JSON.stringify(EN.so),JSON.stringify(a.so));
    ok('English mode: "Transfers only" and length buttons All / 2…5 letters / 6+ letters',a.tr==='Transfers only'&&JSON.stringify(a.lens)===JSON.stringify(EN.lens),JSON.stringify({tr:a.tr,lens:a.lens}));
    ok('English mode: heading and placeholder contain no Korean text',!/[가-힣]/.test(a.head)&&!/[가-힣]/.test(a.placeholder||''),a.head+' | '+a.placeholder);
    ok('English mode: only the 가나다 sort option (by design) contains Hangul in the filter card',await p.evaluate(()=>{const card=document.querySelector('#lens').closest('.card');const c=card.cloneNode(true);c.querySelectorAll('#so option').forEach(o=>{if(/가나다/.test(o.textContent))o.remove()});return !/[가-힣]/.test(c.textContent)}));
    // switch with the REAL header button; the page must not reload
    await toggle();a=await ctrl();
    ok('한 mode: count selector = 한글 글자수 / 영문 글자수 (immediately, no reload)',JSON.stringify(a.cl)===JSON.stringify(KO.cl)&&await p.evaluate(()=>window.__noReload===123),JSON.stringify(a.cl));
    ok('한 mode: sort options 정렬: 노선 순서 / 정렬: A → Z (영문) / 정렬: 가나다',JSON.stringify(a.so)===JSON.stringify(KO.so),JSON.stringify(a.so));
    ok('한 mode: 환승역만 and 전체 / 2글자…5글자 / 6글자 이상',a.tr==='환승역만'&&JSON.stringify(a.lens)===JSON.stringify(KO.lens),JSON.stringify({tr:a.tr,lens:a.lens}));
    ok('한 mode: heading, accessible names and placeholder are Korean; no English UI words left in the filter card',/글자/.test(a.head)&&/[가-힣]/.test(a.aria[0]+a.aria[1])&&await p.evaluate(()=>{const card=document.querySelector('#lens').closest('.card');return !/[A-Za-z]{3,}/.test(card.innerText.replace(/A → Z/g,''))}),JSON.stringify({head:a.head,aria:a.aria}));
    // repeated toggling keeps the user's selections and re-renders every time
    await p.selectOption('#cl','en');await p.selectOption('#so','ko');await p.evaluate(()=>{const x=document.querySelector('#tr');x.checked=true;x.dispatchEvent(new Event('change'))});await p.click('#lens [data-len="6+"]');await wait(80);
    let good=true,why=[];
    for(let i=0;i<4;i++){await toggle();const lang=await p.evaluate(()=>S.lang);const b=await ctrl();const want=lang==='ko'?KO:EN;
      const st=await p.evaluate(()=>({cl:document.querySelector('#cl').value,so:document.querySelector('#so').value,tr:document.querySelector('#tr').checked,len:S.lines.len,dd:!!document.querySelector('#len-sel'),ddLabel:(document.querySelector('#len-sel')||{}).title}));
      if(JSON.stringify(b.cl)!==JSON.stringify(want.cl)||JSON.stringify(b.so)!==JSON.stringify(want.so)||b.tr!==want.tr||JSON.stringify(b.lens)!==JSON.stringify(want.lens))good=false,why.push('labels '+lang);
      if(st.cl!=='en'||st.so!=='ko'||!st.tr||st.len!=='6+'||!st.dd)good=false,why.push('state '+lang+' '+JSON.stringify(st));
      if(!(lang==='ko'?/글자/:/Exact length/).test(st.ddLabel||''))good=false,why.push('dropdown label '+lang);}
    ok('4 consecutive toggles: every control re-localized each time; selections (count language, sort, transfers-only, 6+ and its dropdown) preserved',good,why.join(' | '));
    await p.selectOption('#cl','ko');await p.selectOption('#so','o');await p.evaluate(()=>{const x=document.querySelector('#tr');x.checked=false;x.dispatchEvent(new Event('change'))});await p.click('#lens [data-len="all"]');await setLang('en');
  });

  // ================= ISSUE 2: All Lines tile =================
  await safe('issue2',async()=>{
    await setLang('en');await p.evaluate(()=>{S.lines.all=0;S.lines.g='2';S.lines.len='all';S.lines.q='';S.lines.tr=0;S.lines.so='o';S.lines.cl='ko';drawLines()});
    const tiles=await p.evaluate(()=>{const b=[...document.querySelectorAll('#lgrid button')];const cs=e=>{const s=getComputedStyle(e);return [s.display,s.borderRadius,s.padding,s.gap,s.alignItems,s.textAlign].join('|')};return {n:b.length,first:b[0].dataset.g,text:b[0].innerText.replace(/\s+/g,' ').trim(),second:b[1].dataset.g,same:cs(b[0])===cs(b[1]),h:[Math.round(b[0].getBoundingClientRect().height),Math.round(b[1].getBoundingClientRect().height)],w:[Math.round(b[0].getBoundingClientRect().width),Math.round(b[1].getBoundingClientRect().width)]}});
    ok('"🌐 All Lines · 654 stations" is the first tile, before Line 1, plus the 24 line tiles',tiles.n===25&&tiles.first==='*'&&tiles.second==='1'&&/🌐/.test(tiles.text)&&/All Lines/.test(tiles.text)&&/654 stations/.test(tiles.text),JSON.stringify(tiles));
    ok('All Lines tile uses the same card style as the line tiles',tiles.same&&Math.abs(tiles.h[0]-tiles.h[1])<=2&&Math.abs(tiles.w[0]-tiles.w[1])<=4,JSON.stringify({same:tiles.same,h:tiles.h,w:tiles.w}));
    await p.click('#lgrid [data-g="*"]');await wait(150);
    const all=await p.evaluate(()=>{const rows=[...document.querySelectorAll('#lst .row')],ids=rows.map(r=>+r.dataset.i);return {ban:document.querySelector('#lban').innerText.replace(/\s+/g,' ').trim(),n:rows.length,uniq:new Set(ids).size,fc:document.querySelector('#fcnt').textContent.trim(),on:document.querySelector('#lgrid .on').dataset.g,sorted:ids.every((v,i)=>i===0||v>ids[i-1]),hubRows:rows.filter(r=>r.querySelector('.trk b.h')).length,flat:document.querySelector('#lst').classList.contains('flat')}});
    ok('banner reads "All Lines · 654 stations"; the tile is highlighted',/^🌐 All Lines · 654 stations$/.test(all.ban)&&all.on==='*',all.ban);
    ok('all 654 stations listed, none twice; count label 654 stations',all.n===654&&all.uniq===654&&/654/.test(all.fc),JSON.stringify(all));
    ok(`transfer stations appear exactly once each (${hubs.length} hubs, ${all.hubRows} hub rows)`,all.hubRows===hubs.length);
    ok('route order in All Lines = network order (stations ascending, one list, flat style)',all.sorted&&all.flat);
    // a transfer station appears once even though it belongs to several lines
    const gang=await p.evaluate(()=>[...document.querySelectorAll('#lst .row')].filter(r=>ST[+r.dataset.i].ko==='강남').length);
    ok('강남 (Line 2 + Shinbundang) is listed once',gang===1);

    // ---- length filters across the whole network (any name variant may match), both counting modes ----
    for(const mode of ['ko','en']){
      await p.selectOption('#cl',mode);const mx=maxLen(mode);let bad=[],n6=0;
      for(let n=2;n<=mx;n++){
        await p.evaluate(({n})=>{if(n<=5){S.lines.len=String(n)}else{S.lines.len='6+';S.lines.lenN=n}drawLines()},{n});
        const r=await p.evaluate(()=>({rows:document.querySelectorAll('#lst .row').length,uniq:new Set([...document.querySelectorAll('#lst .row')].map(x=>x.dataset.i)).size,fc:parseInt(document.querySelector('#fcnt').textContent,10),bad:[...document.querySelectorAll('#lst .row')].filter(x=>{const m=[...x.querySelectorAll('.mu')].pop();return parseInt(m.textContent,10)!==(S.lines.len==='6+'?S.lines.lenN:+S.lines.len)}).length}));
        const e=expAll(mode,n);if(r.rows!==e||r.uniq!==e||r.fc!==e||r.bad)bad.push(`${n}: ${r.rows}/${r.uniq}/${r.fc}≠${e} bad${r.bad}`);}
      ok(`All Lines + ${mode==='ko'?'Korean':'English'} count: every exact length 2…${mx} shows exactly the expected stations, count label accurate, row labels = selected length`,bad.length===0,bad.slice(0,4).join(' | '));
    }
    // dropdown values 6…max exist in All Lines mode too
    await p.evaluate(()=>{S.lines.len='6+';S.lines.lenN=6;drawLines()});
    ok('6+ dropdown is present in All Lines mode with the full range',(await p.evaluate(()=>[...document.querySelectorAll('#len-sel option')].map(o=>+o.value))).length===maxLen('en')-5);
    // transfer-only, search, sorting
    await p.selectOption('#cl','ko');await p.evaluate(()=>{S.lines.len='3';drawLines()});
    const baseKo=await p.evaluate(()=>[...document.querySelectorAll('#lst .row')].map(r=>+r.dataset.i));
    await p.evaluate(()=>{const x=document.querySelector('#tr');x.checked=true;x.dispatchEvent(new Event('change'))});await wait(80);
    const tr=await p.evaluate(()=>[...document.querySelectorAll('#lst .row')].map(r=>+r.dataset.i));
    const wantTr=expAll('ko',3,{tr:true});
    ok(`transfer-only works in All Lines (3-letter Korean names: ${wantTr} of ${baseKo.length})`,tr.length===wantTr&&tr.every(i=>baseKo.includes(i))&&await p.evaluate(a=>a.every(i=>ST[i].ln.length>1),tr));
    await p.evaluate(()=>{const x=document.querySelector('#tr');x.checked=false;x.dispatchEvent(new Event('change'));S.lines.len='all';drawLines()});
    await p.fill('#lf','park');await wait(100);
    const sr=await p.evaluate(()=>{const rows=[...document.querySelectorAll('#lst .row')];return {n:rows.length,fc:parseInt(document.querySelector('#fcnt').textContent,10),ok:rows.every(r=>/park/i.test(r.innerText+ST[+r.dataset.i].en))}});
    const wantPark=ST.filter(s=>variants(s).some(v=>/park/i.test(v.en))||/park/i.test(s.ko)||s.ln.some(g=>/park/i.test(g))).length;
    ok(`search ("park") works in All Lines: ${sr.n} stations, every one matches`,sr.n>0&&sr.ok&&sr.fc===sr.n&&sr.n>=wantPark-2&&sr.n<=wantPark+2,JSON.stringify({sr,wantPark}));
    await p.fill('#lf','');await wait(60);
    for(const so of ['en','ko','o']){await p.selectOption('#so',so);await wait(60);
      const r=await p.evaluate(()=>{const names=[...document.querySelectorAll('#lst .row')].map(r=>({i:+r.dataset.i,ko:ST[+r.dataset.i].ko,en:ST[+r.dataset.i].en}));return {n:names.length,names:names.slice(0,400)}});
      let sortedOk=true;
      if(so==='en'){const e=r.names.map(x=>x.en);sortedOk=e.every((v,i)=>i===0||e[i-1].localeCompare(v,'en')<=0)}
      if(so==='ko'){const k=r.names.map(x=>x.ko);sortedOk=k.every((v,i)=>i===0||k[i-1].localeCompare(v,'ko')<=0)}
      if(so==='o'){sortedOk=r.names.every((x,i)=>i===0||x.i>r.names[i-1].i)}
      ok(`sorting "${so}" works in All Lines (654 stations, correct order)`,r.n===654&&sortedOk);}
    // line-specific names: the station is found by either name and the matching name is shown
    await p.selectOption('#so','o');await p.selectOption('#cl','ko');await p.evaluate(()=>{S.lines.len='2';drawLines()});
    const isu=await p.evaluate(()=>{const r=[...document.querySelectorAll('#lst .row')].find(r=>ST[+r.dataset.i].ko==='총신대입구');return r&&{t:r.querySelector('.trk + div').innerText.replace(/\s+/g,' ').trim(),n:parseInt([...r.querySelectorAll('.mu')].pop().textContent,10)}});
    ok('All Lines + Korean 2-letter filter finds 총신대입구 by its Line 7 name 이수 and shows it',isu&&/이수/.test(isu.t)&&isu.n===2,JSON.stringify(isu));
    await p.selectOption('#cl','en');await p.evaluate(()=>{S.lines.len='3';drawLines()});
    const isuEn=await p.evaluate(()=>{const r=[...document.querySelectorAll('#lst .row')].find(r=>ST[+r.dataset.i].ko==='총신대입구');return r&&r.innerText.replace(/\s+/g,' ')});
    ok('All Lines + English 3-letter filter finds the same station by "Isu"',!!isuEn&&/Isu/.test(isuEn),isuEn||'(not found)');
    await p.evaluate(()=>{S.lines.len='all';drawLines()});
    const isuAll=await p.evaluate(()=>{const r=[...document.querySelectorAll('#lst .row')].find(r=>ST[+r.dataset.i].ko==='총신대입구');return r&&r.innerText.replace(/\s+/g,' ').trim()});
    ok('All Lines + English count + All filter shows Isu as a 3-letter name',!!isuAll&&/Isu/.test(isuAll)&&!/Isu\(/.test(isuAll)&&/\b3\b/.test(isuAll),isuAll||'(not found)');
    await p.evaluate(()=>{S.lines.len='all';drawLines()});await p.selectOption('#cl','ko');
    // language toggle while All Lines is active
    await setLang('en');const e=await p.evaluate(()=>({ban:document.querySelector('#lban').innerText.replace(/\s+/g,' ').trim(),tile:document.querySelector('#lgrid [data-g="*"]').innerText.replace(/\s+/g,' ').trim(),on:document.querySelector('#lgrid .on').dataset.g}));
    await toggle();const k=await p.evaluate(()=>({ban:document.querySelector('#lban').innerText.replace(/\s+/g,' ').trim(),tile:document.querySelector('#lgrid [data-g="*"]').innerText.replace(/\s+/g,' ').trim(),on:document.querySelector('#lgrid .on').dataset.g,n:document.querySelectorAll('#lst .row').length}));
    ok('toggling EN → 한 while All Lines is active keeps it selected and re-renders tile + banner',e.on==='*'&&k.on==='*'&&/All Lines/.test(e.ban)&&/전체 노선/.test(k.ban)&&/전체 노선/.test(k.tile)&&k.n===654,JSON.stringify({e,k}));
    await setLang('en');
    // ---- individual lines still behave exactly as before ----
    await p.click('#lgrid [data-g="2"]');await wait(120);
    const l2=await p.evaluate(()=>({ban:document.querySelector('#lban').innerText.replace(/\s+/g,' ').trim(),rows:document.querySelectorAll('#lst .row').length,uniq:new Set([...document.querySelectorAll('#lst .row')].map(r=>r.dataset.i)).size,fc:parseInt(document.querySelector('#fcnt').textContent,10),hdrs:document.querySelectorAll('#lst .branch-hdr').length,on:document.querySelector('#lgrid .on').dataset.g,flat:document.querySelector('#lst').classList.contains('flat')}));
    ok('Line 2 after All Lines: banner/line selection restored, branch sections kept (trunk + 2 branches, junction stations listed in both), distinct count 51',/Line 2/.test(l2.ban)&&l2.on==='2'&&l2.hdrs>=2&&l2.rows===l2.uniq+2&&l2.fc===l2.uniq&&l2.uniq===GS['2'].length&&!l2.flat,JSON.stringify(l2));
    await p.click('#lgrid [data-g="7"]');await wait(100);await p.selectOption('#cl','ko');await p.evaluate(()=>{S.lines.len='2';drawLines()});
    const l7=await p.evaluate(()=>[...document.querySelectorAll('#lst .row .trk + div')].map(d=>d.innerText.replace(/\s+/g,' ')).filter(x=>/이수/.test(x)));
    ok('Line 7 shows the plain name 이수 (no brackets)',l7.length===1&&/이수/.test(l7[0])&&!/[()]/.test(l7[0]),JSON.stringify(l7));
    await p.selectOption('#cl','en');await p.evaluate(()=>{S.lines.len='3';drawLines()});
    const l7En=await p.evaluate(()=>[...document.querySelectorAll('#lst .row')].find(r=>ST[+r.dataset.i].ko==='총신대입구')?.innerText.replace(/\s+/g,' ').trim());
    ok('Line 7 English 3-letter filter shows Isu',!!l7En&&/Isu/.test(l7En)&&!/Isu\(/.test(l7En)&&/\b3\b/.test(l7En),l7En||'(not found)');
    await p.click('#lgrid [data-g="4"]');await wait(100);await p.evaluate(()=>{S.lines.len='13';drawLines()});
    const l4En=await p.evaluate(()=>[...document.querySelectorAll('#lst .row')].find(r=>ST[+r.dataset.i].ko==='총신대입구')?.innerText.replace(/\s+/g,' ').trim());
    ok('Line 4 English 13-letter filter keeps Chongshin Univ. as the primary name',!!l4En&&/^Chongshin Univ\.\(Isu\)/.test(l4En)&&/\b13\b/.test(l4En),l4En||'(not found)');
    await p.evaluate(()=>{S.lines.len='all';drawLines()});
    // mobile / layout
    const lay=await p.evaluate(()=>({sw:document.documentElement.scrollWidth,w:innerWidth,gridRight:Math.round(document.querySelector('#lgrid').getBoundingClientRect().right),firstH:Math.round(document.querySelector('#lgrid button').getBoundingClientRect().height)}));
    ok(`${mobile?'mobile':'desktop'} layout: grid inside the viewport, no horizontal overflow${mobile?', touch-sized tile':''}`,lay.sw<=lay.w+1&&lay.gridRight<=lay.w&&(!mobile||lay.firstH>=44),JSON.stringify(lay));
  });
  ok('no page errors / console errors',t.errors.length===0,t.errors.slice(0,3).join(' | '));
  await t.close();
}
(async()=>{
  for(const p of ['desktop','iphone','iphone-land'])await run(p);
  const f=results.filter(r=>!r.pass);
  fs.writeFileSync(path.join(__dirname,'TEST_RESULTS_LINES_UX.json'),JSON.stringify({run:new Date().toISOString(),total:results.length,pass:results.length-f.length,fail:f.length,results},null,1));
  console.log(`\nLines-UX suite: ${results.length-f.length}/${results.length} passed`);process.exit(f.length?1:0);
})();
