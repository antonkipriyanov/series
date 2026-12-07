import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
export async function checkOnboarding(page,{out,ready,settled,download}){
  await page.goto('http://127.0.0.1:4177');await ready(12);await settled();
  assert.equal(await page.locator('#sku-column').inputValue(),'Артикул');
  const parsed=await page.evaluate(async()=>{const {parseCSV}=await import('./core.js');return parseCSV(await(await fetch('./assets/products.csv')).text());});
  assert.deepEqual(parsed.headers,['Артикул','Название','Цвет','Объём']);assert.equal(parsed.rows.length,12);
  for(const width of [1440,917,768,390,320]){
    await page.setViewportSize({width,height:900});await page.evaluate(()=>window.scrollTo(0,0));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`Page overflow at ${width}`);
    const form=await page.locator('#csv-settings').evaluate(el=>{
      const inputs=[...el.querySelectorAll('select')];const c=document.createElement('canvas').getContext('2d');
      return inputs.map(s=>{const style=getComputedStyle(s),r=s.getBoundingClientRect();c.font=style.font;return {x:r.x,w:r.width,textFits:c.measureText(s.selectedOptions[0].textContent).width<=r.width-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-2};});
    });
    assert.equal(form[0].x,form[1].x);assert.equal(form[0].w,form[1].w);assert.ok(form.every(f=>f.textFits),`Select text clipping at ${width}`);
    await page.screenshot({path:`${out}/onboarding-${width}.png`,fullPage:true});
  }
  await page.setViewportSize({width:917,height:900});await page.locator('#csv-guide').click();
  assert.equal(await page.locator('#csv-guide-dialog').isVisible(),true);assert.match(await page.locator('#csv-guide-dialog').innerText(),/Обязательна только колонка артикула/);
  await page.screenshot({path:out+'/csv-guide.png'});await page.keyboard.press('Escape');assert.equal(await page.locator('#csv-guide-dialog').isVisible(),false);
  const before=await page.locator('#rows').innerText();
  for(const width of [917,390]){
    await page.setViewportSize({width,height:900});await page.locator('#tour').click();
    for(let i=1;i<=7;i++){
      assert.equal(await page.locator('#tour-counter').innerText(),`Шаг ${i} из 7`);
      const bounds=await page.locator('.tour-card').boundingBox();assert.ok(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=width+1&&bounds.y+bounds.height<=901,`Tour out of viewport: ${width} step ${i}`);
      if(i===1||i===4)await page.screenshot({path:`${out}/tour-${width}-${i}.png`});
      if(i===2){await page.locator('#tour-back').click();assert.equal(await page.locator('#tour-counter').innerText(),'Шаг 1 из 7');await page.keyboard.press('ArrowRight');}
      await page.locator('#tour-next').click();
    }
    assert.equal(await page.locator('#tour-dialog').isVisible(),false);assert.equal(await page.locator('#rows').innerText(),before);
  }
  await page.locator('#tour').click();await page.keyboard.press('Escape');assert.equal(await page.locator('#tour-dialog').isVisible(),false);
  // Tour must preserve real uploads, modified templates and the selected SKU.
  await page.locator('#csv-file').setInputFiles({name:'my.csv',mimeType:'text/csv',buffer:Buffer.from('Артикул;Название\n001;Чашка')});await settled();
  await page.locator('#photo-files').setInputFiles({name:'001.png',mimeType:'image/png',buffer:await fs.readFile('dist/assets/MUG-SAND-350.png')});await ready(1);await settled();
  await page.locator('#properties [data-prop=x]').fill('90');await page.locator('#properties [data-prop=x]').blur();
  await page.locator('#tour').click();await page.locator('#tour-next').click();await page.locator('#tour-close').click();
  assert.equal(await page.locator('#current-sku').innerText(),'001');assert.equal(await page.locator('#properties [data-prop=x]').inputValue(),'90');
  await page.locator('#demo').click();assert.equal(await page.locator('#reset-demo-dialog').isVisible(),true);await page.locator('#cancel-reset-demo').click();assert.equal(await page.locator('#current-sku').innerText(),'001');
  await download('#export',out+'/onboarding-own.zip');
  await page.locator('#demo').click();await page.locator('#confirm-reset-demo').click();await ready(12);await settled();
  const chooser=page.waitForEvent('filechooser');await page.locator('#own-data').click();await(await chooser).setFiles({name:'own.csv',mimeType:'text/csv',buffer:Buffer.from('Артикул,Название\n002,Кружка')});await settled();assert.equal(await page.locator('#table-count').innerText(),'1');assert.equal(await page.locator('#current-sku').innerText(),'002');
  console.log('PASS: Russian CSV, unclipped controls at 5 widths, CSV instructions, 7 tour steps desktop/mobile, back/Escape/replay, data preservation, reset protection and own-file entry.');
}
