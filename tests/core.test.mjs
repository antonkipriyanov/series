import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, imageSKU, matchRows, defaultTemplate, validateTemplate, safeSKU, fitText, csvReport, crc32, makeZip } from '../dist/core.js';
test('CSV preserves leading zeros, quoted separators, multiline values and escaped quotes',()=>{
 const p=parseCSV('\ufeffsku;title\r\n001;"A; B\r\n""C"""\r\n');
 assert.deepEqual(p.rows,[{sku:'001',title:'A; B\n"C"'}]); assert.equal(p.delimiter,';');
 assert.equal(parseCSV('sku\ttitle\nА1\tПример').rows[0].title,'Пример');
});
test('Invalid and oversized CSV rejected',()=>{
 for(const s of ['','sku,title','sku,SKU\n1,2','sku,title\n1','sku,title\n1,"oops','sku,,title\n1,2,3'])assert.throws(()=>parseCSV(s));
 assert.throws(()=>parseCSV('sku\n'+Array.from({length:201},(_,i)=>i).join('\n')));
});
test('SKU matching is case-insensitive, rejects duplicates, missing and corrupt photos',()=>{
 const photos=new Map([[imageSKU('Аб-001.PNG'),[{name:'Аб-001.PNG'}]]]);
 assert.equal(matchRows([{sku:'аб-001'}],'sku',photos)[0].errors.length,0);
 assert.match(matchRows([{sku:'аб-001'},{sku:'АБ-001'}],'sku',photos)[0].errors.join(),/повторяется/);
 assert.match(matchRows([{sku:'002'}],'sku',photos)[0].errors.join(),/Нет фотографии/);
 photos.get('аб-001').push({name:'аб-001.jpg'});
 assert.match(matchRows([{sku:'аб-001'}],'sku',photos)[0].errors.join(),/Несколько/);
 assert.match(matchRows([{sku:'a'}],'sku',new Map([['a',[{error:'corrupt'}]]]))[0].errors.join(),/corrupt/);
});
test('Export filenames cannot escape archive directories or collide with system files',()=>{
 for(const v of ['../foo','a/b','a\\b','con','NUL.txt','a.','a:b','']) assert.equal(safeSKU(v),false,v);
 for(const v of ['001','АБ-001','a.b'])assert.equal(safeSKU(v),true,v);
});
test('Template roundtrip and invalid imports',()=>{
 assert.deepEqual(validateTemplate(defaultTemplate()),defaultTemplate());
 for(const mutate of [t=>t.backgroundData='https://example.com/image.png',t=>t.image.id='bad',t=>t.image.w=99999,t=>t.fields[0].font='unsafe',t=>t.fields[1].id=t.fields[0].id]){const t=defaultTemplate();mutate(t);assert.throws(()=>validateTemplate(t));}
});
test('Text fitting shrinks without silently dropping characters',()=>{
 const ctx={font:'',measureText(s){return {width:[...s].length*Number(this.font.match(/(\d+)px/)[1])*.6};}};
 const f={...defaultTemplate().fields[0],w:110,h:50,size:30,minSize:10};
 const fit=fitText(ctx,'Длинное название',f); assert.equal(fit.fits,true);assert.ok(fit.size<30);assert.equal(fit.lines.join('').replaceAll(' ',''),'Длинноеназвание');
 assert.equal(fitText(ctx,'x'.repeat(301),f).fits,false);
 assert.equal(fitText(ctx,'x'.repeat(300),{...f,w:10,h:10}).fits,false);
});
test('Report escapes spreadsheet formulas and quotes',()=>{
 assert.match(csvReport([['=HYPERLINK("x")']]),/'=HYPERLINK\(""x""\)/);
});
test('ZIP produces standard signatures, CRC and rejects duplicate output names',async()=>{
 const data=new TextEncoder().encode('123456789'); assert.equal(crc32(data),0xcbf43926);
 const buf=await makeZip([{name:'Артикул.png',data}]).arrayBuffer();const view=new DataView(buf);
 assert.equal(view.getUint32(0,true),0x04034b50);assert.equal(view.getUint32(buf.byteLength-22,true),0x06054b50);
 assert.throws(()=>makeZip([{name:'a',data},{name:'a',data}]));
});
