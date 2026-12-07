// A read-only tour. Opening, stepping through and closing never resets editor data.
export function initOnboarding({ canStart }) {
  const $ = id => document.getElementById(id);
  const guide=$('csv-guide-dialog'), dialog=$('tour-dialog'), spotlight=$('tour-spotlight');
  const steps=[
    ['#csv-upload','Начните с таблицы','Одна строка — один товар. Первая строка содержит названия столбцов. Нужен уникальный артикул; название, цвет, размер и другие подписи добавляйте отдельными столбцами. Рядом с загрузкой есть «Формат CSV» с полной таблицей и файлом для скачивания.'],
    ['#csv-settings','Укажите, где артикул','Названия и порядок столбцов могут быть любыми. Выберите столбец, по которому искать фотографии. Разделитель обычно определяется автоматически. В учебном примере столбец так и называется: «Артикул».'],
    ['#photo-upload','Соедините строки с фотографиями','Для артикула MUG-SAND-350 загрузите MUG-SAND-350.png или .jpg. Ссылки на фото в CSV не нужны. В примере фотографии уже добавлены; для своей серии загрузите готовые изображения товаров.'],
    ['#layout-section','Задайте общую основу','Выберите размер и цвет или загрузите фон без переменных элементов. Фон одинаков для всей серии. Настройки можно сохранить в файл макета и открыть для следующей партии.'],
    ['#layers','Свяжите текст со столбцами','Выберите элемент, затем укажите его столбец в настройках ниже. Фото и текст можно перетаскивать в предпросмотре. До четырёх текстовых полей; выбранные поля должны быть заполнены у каждого товара.'],
    ['.batch-heading','Проверьте всю серию','Таблица ниже показывает пропуски фотографий, дубли артикулов и текст, который не поместился. Нажмите на артикул, чтобы посмотреть его изображение. Ошибки нужно исправить до экспорта.'],
    ['#export-section','Скачайте результат','ZIP содержит отдельный PNG для каждой строки, названный по артикулу. Учебный пример можно скачать сразу. Для своей серии сначала проверьте изображения; файлы и таблица обрабатываются в вашем браузере.']
  ];
  let step=0, origin=null, originalScroll=0, frame=0, ending=false;
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  function position(){
    if(!dialog.open)return;
    const target=document.querySelector(steps[step][0]);
    const r=target.getBoundingClientRect(), gap=14, pad=12, w=innerWidth, h=innerHeight;
    const left=clamp(r.left-5,4,w-4),top=clamp(r.top-5,4,h-4);
    Object.assign(spotlight.style,{left:left+'px',top:top+'px',width:Math.max(0,Math.min(w-4,r.right+5)-left)+'px',height:Math.max(0,Math.min(h-4,r.bottom+5)-top)+'px'});
    const d=dialog.getBoundingClientRect();let x,y;
    if(w-r.right>=d.width+gap+pad){x=r.right+gap;y=clamp(r.top,pad,h-d.height-pad);}
    else if(r.left>=d.width+gap+pad){x=r.left-d.width-gap;y=clamp(r.top,pad,h-d.height-pad);}
    else{x=clamp(r.left,pad,w-d.width-pad);y=r.bottom+gap+d.height<=h-pad?r.bottom+gap:r.top-gap-d.height>=pad?r.top-gap-d.height:h-d.height-pad;}
    dialog.style.left=Math.round(x)+'px';dialog.style.top=Math.round(Math.max(pad,y))+'px';
  }
  function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(position);}
  function showStep(){
    const backWasFocused=document.activeElement===$('tour-back');
    const [selector,title,description]=steps[step];
    $('tour-counter').textContent=`Шаг ${step+1} из ${steps.length}`;
    $('tour-title').textContent=title;$('tour-description').textContent=description;
    $('tour-back').disabled=step===0;$('tour-next').textContent=step===steps.length-1?'К экспорту':'Далее';
    const target=document.querySelector(selector);target.scrollIntoView({block:innerWidth<700?'start':'center',behavior:'instant'});
    if(innerWidth<700)window.scrollBy(0,-18);
    position();schedule();
    if(backWasFocused && $('tour-back').disabled)$('tour-next').focus({preventScroll:true});
  }
  function end(finished=false){
    if(!dialog.open||ending)return;ending=true;cancelAnimationFrame(frame);dialog.close();
    if(finished){$('export-section').scrollIntoView({block:'center',behavior:'instant'});if(!$('export').disabled)$('export').focus({preventScroll:true});}
    else{window.scrollTo({top:originalScroll,behavior:'instant'});origin?.focus({preventScroll:true});}
    ending=false;
  }
  function start(e){
    if(!canStart()||dialog.open)return;
    origin=e.currentTarget;originalScroll=window.scrollY;step=0;
    dialog.showModal();showStep();$('tour-next').focus({preventScroll:true});
  }
  for(const id of ['tour','start-tour'])$(id).onclick=start;
  $('tour-next').onclick=()=>{if(step===steps.length-1)end(true);else{step++;showStep();}};
  $('tour-back').onclick=()=>{if(step>0){step--;showStep();}};
  $('tour-close').onclick=()=>end();
  dialog.addEventListener('cancel',e=>{e.preventDefault();end();});
  dialog.addEventListener('keydown',e=>{
    if(e.key==='ArrowRight'){e.preventDefault();$('tour-next').click();}
    if(e.key==='ArrowLeft'){e.preventDefault();$('tour-back').click();}
  });
  window.addEventListener('resize',schedule);window.addEventListener('scroll',schedule,{passive:true});
  $('csv-guide').onclick=()=>guide.showModal();$('close-csv-guide').onclick=()=>guide.close();
}
