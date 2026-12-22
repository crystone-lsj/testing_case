import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import { paymentWeb, elementKey } from './payment-web.mjs';
import {homeGrade,homeSubjects,subjects} from './home-subjects.mjs';
export {homeIcons} from './home-subjects.mjs';
import {scienceIdentity,sameScienceCourse,assertSingleScienceCourse,targetCartRow} from './science-course.mjs';
import {safeCourse} from './order-evidence.mjs';
import { verifySplitCheckout } from './split-checkout.mjs';

export const xpathText = value => value.includes('"') ? `concat(${value.split('"').map(part=>`"${part}"`).join(`, '"', `)})` : `"${value}"`;

export function readCheckoutSurface(expectedActions) {
  const visible=node=>!!node?.getClientRects().length && getComputedStyle(node).visibility!=='hidden';
  const buttons=[...document.querySelectorAll('.bx-confirm-dialog[role="dialog"] .bx-confirm-dialog__button')].filter(visible);
  const actions=buttons.map(node=>node.textContent.trim());
  const hard=['放弃缴费','前去转班'],soft=['继续缴费','添加学员'];
  if(actions.some(text=>hard.includes(text)||soft.includes(text))){
    const blocked=actions.includes('放弃缴费');
    if(new Set(actions).size!==actions.length || actions.some(text=>!(blocked?hard:soft).includes(text)) ||
       buttons.some(node=>node.disabled || node.getAttribute?.('aria-disabled')==='true') ||
       new Set(buttons.map(node=>node.closest?.('[role="dialog"]'))).size!==1 ||
       (expectedActions && (actions.length!==expectedActions.length || expectedActions.some(text=>!actions.includes(text)))))
      return 'invalid-enrollment';
    return blocked?'enrollment-blocked':'enrollment-review';
  }
  if(visible(document.querySelector('.shopping-cart-checkout-split__content')))return 'split';
  if(visible(document.querySelector('main.order-confirm-page .order-confirm-page__state[role="alert"]')))return 'quote-error';
  if(visible(document.querySelector('main.order-confirm-page .order-confirm-page__pay')))return 'order';
}

export function requireDirectCheckout(surface) {
  assert.notEqual(surface,'invalid-enrollment','报名冲突按钮组合异常，禁止继续');
  const known={
    'enrollment-blocked':'检测到已报名重叠拦截。未转班、未下单。',
    'enrollment-review':'检测到需人工确认的学员冲突。未继续缴费、未添加学员、未下单。',
    split:'当前选课触发分步结算，普通课回归不自动选择订单组。请检查测试班级业务类型。',
  };
  if(known[surface])throw Object.assign(Error(known[surface]),{code:'IOS_TEST_BLOCKED'});
  assert.equal(surface,'order','确认订单报价失败，未下单。');
}
const label = text => `(@label=${xpathText(text)} or @name=${xpathText(text)})`;
const control = (type,text) => `//XCUIElementType${type}[@visible="true" and ${label(text)}]`;
const cart='main.shopping-cart-page';
const detail='.h5-class-detail-page';
const cards='article.bx-course-card.is-clickable,article.course-card';

const terms=/^(春季|暑期|暑假|秋季|寒假)课$/;
const unavailable=message=>Object.assign(Error(message),{code:'IOS_OPTIONAL_ABSENT'});
export function scienceCandidate(rows,{replace,diagnosis=false}={}){
  assert.ok(rows.length,'指定模式下没有课程');
  if(diagnosis)return rows.find(r=>r.text?.includes('诊断'))??rows[0];
  if(!replace)return rows[0];
  const target=rows.find(row=>!sameScienceCourse(row.name,replace) &&
    (!replace.subject || row.subject===replace.subject));
  if(!target)throw unavailable('同卡当前列表没有第二门可区分的同科目课程');
  return target;
}
export function visibleTerm(tree) {
  for(const [tag] of tree.matchAll(/<XCUIElementTypeButton\b[^>]*>/g)){
    if(!tag.includes('visible="true"') || tag.includes('enabled="false"'))continue;
    const name=tag.match(/\blabel="([^"]+)"/)?.[1]??tag.match(/\bname="([^"]+)"/)?.[1];
    if(terms.test(name))return name;
  }
}
export function sampleEntry(tree) {
  const visible=[...tree.matchAll(/<XCUIElementType(Button|StaticText)\b[^>]*>/g)]
    .filter(([tag])=>tag.includes('visible="true"') && !tag.includes('enabled="false"'))
    .map(([tag,role])=>({role,name:(tag.match(/\blabel="([^"]+)"/)??tag.match(/\bname="([^"]+)"/))?.[1],y:Number(tag.match(/\by="(-?\d+)"/)?.[1])}));
  const tabs=visible.filter(e=>e.role==='Button' && (terms.test(e.name) || e.name==='短期班'));
  const term=tabs.find(e=>terms.test(e.name));
  const tabTop=Math.min(...tabs.map(e=>e.y).filter(Number.isFinite));
  const icon=visible.find(e=>subjects.test(e.name) && (!Number.isFinite(e.y) || e.y<tabTop));
  if(icon)return {kind:'subject',name:icon.name};
  if(term)return {kind:'term',name:term.name};
}

export function createCourseSelection({request,mobile,now=Date.now,setStage,beginPage=()=>{},note=console.log}) {
  const web=paymentWeb(request,now);
  let grade,selectedMode;
  const elements=value=>request('POST','/elements',{using:'xpath',value},15000);
  const begin=(title,expected,options)=>beginPage(title,{expected,timeout:65000,...options});
  async function tap(selector,message,first=false) {
    const target=await web.wait(async()=>{
      const matches=await elements(selector);
      assert.ok(first || matches.length<=1,`${message}，匹配项不唯一`);
      return matches[0];
    },message,18000,{target:{surface:'native',text:message}});
    await web.click(target);
  }
  async function openHome() {
    begin('选课首页','首页课程入口');
    await tap(control('Button','选课'),'未找到底部「选课」');
  }

  const openAllHomeSubjectLists=async back=>visitHomeSubjects({back});
  const openHomeSubjectList=async name=>visitHomeSubjects({wanted:name});
  async function visitHomeSubjects({back,wanted}) {
    await openHome();
    const source=()=>request('GET','/source',null,12000);
    const read=async rect=>homeSubjects(await source(),rect);
    grade=selectedMode=undefined;
    let group=await web.wait(()=>read(),'没有可识别的课程金刚位');
    const seen=new Set(),pages=[];
    async function advance(current){
      const {x,y,width,height}=current.rect;
      const mid=Math.round(y+height/2);
      await mobile('dragFromToForDuration',{duration:0.35,fromX:Math.round(x+width*.86),toX:Math.round(x+width*.14),fromY:mid,toY:mid},12000);
      await delay(400);
      return web.wait(()=>read(current.rect),'横滑后金刚位未恢复');
    }
    for(;;){
      assert.ok(pages.length<12 && !pages.includes(group.key),'金刚位分页异常');
      pages.push(group.key);
      for(const {name} of group.icons){
        if(wanted && name!==wanted)continue;
        assert.ok(!seen.has(name) && group.icons.filter(n=>n.name===name).length===1,'金刚位名称重复：'+name);
        setStage('验证金刚位「'+name+'」');
        const tree=await source();
        let current=homeSubjects(tree,group.rect);
        // A rebuilt GSHomeSubjectView starts on page zero after returning.
        if(current?.key===pages[0])for(let i=1;i<pages.length;i++)current=await advance(current);
        assert.equal(current?.key,group.key,'返回后金刚位列表已变化');
        const icon=current.icons.find(n=>n.name===name);
        const selector=control('StaticText',name)+'[@x="'+icon.x+'" and @y="'+icon.y+'"]';
        grade=homeGrade(tree);
        assert.ok(grade,'金刚位所在首页未确认当前年级');
        await navigateToList(selector,name,'首页金刚位',grade+name);
        if(wanted)return;
        seen.add(name);
        await back();
        note('金刚位「'+name+'」已进入 H5 课程列表并返回');
      }
      if(group.count<10)break;
      const next=await advance(group);
      if(next.key===group.key)break;
      group=next;
    }
    if(wanted)throw unavailable('首页未展示「'+wanted+'」金刚位');
    assert.ok(seen.size,'没有课程金刚位');
  }
  // The same read-only checkpoint can return a usable locator OR evidence that
  // the agent already completed this navigation. Never click a second time.
  async function navigateToList(selector,name,area,title){
    const target={surface:'native',text:name,navigation:{area,destination:'H5课程列表',title}};
    const onDestination=async()=>{
      const contexts=await request('GET','/contexts',null,10000);
      for(const id of contexts.filter(c=>c.startsWith('WEBVIEW'))){
        try{
          await request('POST','/context',{name:id},12000);
          if(await web.evaluate(listReady,title))return {navigated:true};
        }catch(error){
          if(!['no such window','no such frame','stale element reference'].includes(error.webdriverError))throw error;
        }finally{await web.native();}
      }
    };
    const result=await web.wait(async({destinationOnly=false}={})=>{
      if(!destinationOnly){
        const matches=await elements(selector);
        if(matches.length===1)return {element:matches[0]};
        return onDestination();
      }
      // After an acknowledged tap the old view can linger during transition.
      // Only a fresh matching destination may resume the case.
      const end=now()+5500;
      do{
        const reached=await onDestination();
        if(reached)return reached;
        await delay(300);
      }while(now()<end);
    },area+'「'+name+'」未能定位或进入目标列表',18000,{target});
    if(result.navigated)return;
    await web.click(result.element);
    await waitForList(title);
  }
  async function openTermSubjectList(term,subject){return openTermList(term,subject);}
  async function selectCourseMode(mode) {
    selectedMode=undefined;
    begin('课程模式：'+mode,'已选中指定模式并加载课程卡片');
    try {
      await web.open('main.class-list-home');
      await chooseMode(mode);
      await waitMode(mode);
      selectedMode=mode;
    } finally {await web.native();}
  }
  async function chooseMode(mode){
    const selector='button.class-mode-tabs__item';
    const target={surface:'web',selector,text:mode,navigation:{area:'授课模式',destination:'课程列表模式已选中',title:mode}};
    const result=await web.wait(async({destinationOnly=false}={})=>{
      const state=await web.evaluate((css,name)=>{
        const tabs=[...document.querySelectorAll(css)].filter(el=>el.getClientRects().length && !el.disabled && el.textContent.trim()===name);
        if(tabs.length===1)return tabs[0].classList.contains('is-active')?{selected:true}:{element:tabs[0]};
        const active=document.querySelector('main.class-list-home .class-mode-tabs__item.is-active');
        if(active?.textContent.trim()===name)return {selected:true};
      },selector,mode);
      return destinationOnly && !state?.selected?undefined:state;
    },'无法定位课程模式：'+mode,18000,{target});
    if(!result.selected)await web.click(result.element);
  }
  async function waitMode(mode){
    await web.wait(()=>web.evaluate(expected=>{
      const root=document.querySelector('main.class-list-home');
      return root?.querySelector('.class-mode-tabs__item.is-active')?.textContent.trim()===expected &&
        !root.querySelector('.class-list-home__skeleton-list,.class-list-home__mode-error') &&
        !!root.querySelector('.class-list-home__course article');
    },mode),'未确认指定模式及课程卡片：'+mode,18000,{waitForTransition:true});
  }
  async function openCartFromHome() {
    await openHome();
    await tap(['购物车','选课单','home_shop_icon','home shop icon'].map(t=>control('Button',t)).join(' | '),'未找到首页购物车');
  }
  async function cartIsEmpty() {
    begin('选课单','空态或已有课程');
    try {
      await web.open(cart);
      const state=await web.wait(()=>web.evaluate(()=>{
        if(document.querySelector('.shopping-cart-page__empty')) return 'empty';
        if(document.querySelector('.shopping-cart-page .subject-card')) return 'ready';
      }),'选课单未加载');
      return state==='empty';
    } finally {await web.native();}
  }
  function listReady(title){
    const root=document.querySelector('main.class-list-home');
    if(!root?.getClientRects().length || document.visibilityState==='hidden')return false;
    const heading=document.querySelector('.app-nav-bar .title')?.textContent.trim();
    const normalize=t=>t?.replace(/\s/g,'').replace(/(春季|秋季|暑期|暑假|寒假)课/,'$1');
    if(title && ![document.title,heading].some(t=>normalize(t)===normalize(title)))return false;
    return !root.querySelector('.class-list-home__skeleton-list,.class-list-home__mode-error,.course-list-feedback__retry') &&
      !!root.querySelector('.class-list-home__course article,.course-list-feedback--empty');
  }
  async function waitForList(title) {
    begin('课程列表','H5 课程卡片或明确空态');
    try {
      await web.open('main.class-list-home');
      await web.wait(()=>web.evaluate(listReady,title??null),'H5 课程列表未完成加载'+(title?'：'+title:''),18000,{waitForTransition:true});
    } finally {await web.native();}
  }
  async function openListFromEmptyCart() {
    setStage('点击选课单空态的去选课');
    try {await web.open(cart);await web.tap('.shopping-cart-page__empty-action','去选课');}
    finally {await web.native();}
    await waitForList();
  }

  async function readCartEvidence({quote=false}={}) {
    return inWeb(cart,()=>readCartBlocks(quote,false));
  }
  async function readCartBlocks(quote,withDetail){
      const state=await web.wait(()=>web.evaluate((needPrice,withDetail)=>{
        const root=document.querySelector('main.shopping-cart-page');
        if(!root || root.querySelector('.shopping-cart-page__skeleton-list'))return;
        const rows=[...root.querySelectorAll('.class-block')].map(block=>{
          const card=block.closest('.subject-card');
          return {
            course:card?.querySelector('.subject-card__title-tags__name')?.textContent.trim(),
            subject:card?.querySelector('.subject-tag')?.textContent.trim(),
            semester:block.querySelector('.class-block__header-main > span:first-child')?.textContent.trim(),
            selected:block.querySelectorAll('.lesson-row__check[aria-checked="true"]').length,
            detail:withDetail?block.querySelector('button.class-block__detail'):null,
          };
        });
        if(!rows.length || rows.some(row=>!row.course))return;
        const raw=root.querySelector('.shopping-cart-page__total-price__num')?.textContent.trim().replace(/,/g,'');
        if(needPrice && (root.querySelector('.shopping-cart-page__price-loading,[aria-busy="true"]') ||
          !root.querySelector('.shopping-cart-page__checkout:not(:disabled)') || !/^\d+(?:\.\d{1,2})?$/.test(raw)))return;
        return {rows,cents:needPrice?Math.round(Number(raw)*100):null};
      },quote,withDetail),'未读取到选课单课程或报价',18000,{waitForTransition:true});
      if(quote)request.captureSnapshot?.('cart-quote',{cents:state.cents,count:state.rows.length});
      return state;
  }
  let clearCount=0;
  async function clearCartForEmptyEntry() {
    if(await cartIsEmpty())return note('选课单已为空');
    begin('管理选课单','全选、核对数量并确认删除，返回空态',{pageId:'cart-clear',intent:'write'});
    try {
      await web.open(cart);
      const count=await web.evaluate(()=>document.querySelectorAll('main.shopping-cart-page .class-block').length);
      assert.ok(count>0,'未能确认待删除班级数量');
      await web.tap('.shopping-cart-page__manage-entry','管理');
      const all='.shopping-cart-page__manage-all';
      await web.unique(all+':not(:disabled)');
      if(!(await web.find(all+'[aria-checked="true"]')).length)await web.tap(all,'全选');
      await web.unique(all+'[aria-checked="true"]');
      await web.tap('.shopping-cart-page__manage-delete:not(:disabled)','删除');
      const message=await web.wait(()=>web.evaluate(()=>document.querySelector('.shopping-cart-page__delete-dialog h2')?.textContent.replace(/\s/g,'')),'未出现删除确认框');
      assert.equal(message,'确认删除'+count+'个课程?','删除数量不符');
      const key='clear-cart-'+(++clearCount);
      const confirm=()=>web.tap('.shopping-cart-page__delete-dialog-actions button','删除');
      if(request.once)await request.once(key,confirm,{verify:true});else await confirm();
      await web.wait(()=>web.evaluate(()=>!!document.querySelector('.shopping-cart-page__empty .shopping-cart-page__empty-action') &&
        !document.querySelector('main.shopping-cart-page .class-block')),'删除后未回到空态',18000,{waitForTransition:true});
      request.resolveWrite?.(key,'confirmed');
      note('管理删除 '+count+' 门课程，已核对空态');
    } finally {await web.native();}
  }
  async function openSampleList() {
    await openHome();
    setStage('查找首页当前展示的学科金刚位或学期标签');
    // These optional entries share a single discovery window, not one timeout per label.
    const deadline=now()+8500;
    let entry,homeLoaded=false;
    do {
      const tree=await request('GET','/source',null,10000);
      homeLoaded=/<XCUIElementType(?:Button|StaticText)\b(?=[^>]*visible="true")(?=[^>]*(?:label|name)="(?:搜索老师\/课程|短期班|home shop icon|home_shop_icon|邀请有礼)")/.test(tree);
      entry=sampleEntry(tree);
      if(entry)break;
      await delay(400);
    } while(now()<deadline);
    if(!entry && !homeLoaded)throw Error('未确认选课首页已加载，无法判断可选入口是否存在');
    if(!entry)throw Object.assign(Error('本轮首页未展示可用的课程金刚位或学期入口，跳过抽测。'),{code:'IOS_OPTIONAL_ABSENT'});
    const {kind,name}=entry;
    note(`本轮抽测${kind==='term'?'学期首张卡片':'金刚位'}「${name}」`);
    if(kind==='term')return selectTerm(name);
    setStage(`从金刚位「${name}」进入课程列表`);
    await tap(`//*[@visible="true" and ${label(name)} and not(ancestor::XCUIElementTypeWebView) and not(ancestor::XCUIElementTypeCollectionView[.//XCUIElementTypeStaticText[starts-with(@label,"最早")]]) and (self::XCUIElementTypeStaticText or self::XCUIElementTypeButton)]`,'未找到抽中的学科入口',true);
    await waitForList();
  }
  async function openTermList(term,subject) {
    await openHome();
    grade=selectedMode=undefined;
    if(subject)grade=await web.wait(async()=>homeGrade(await request('GET','/source',null,12000)),'首页未确认当前年级');
    if(term===undefined){
      const deadline=now()+8500;
      let ready=false;
      do {
        const tree=await request('GET','/source',null,10000);
        term=visibleTerm(tree);
        if(term)break;
        ready=/<XCUIElementType(?:Button|StaticText)\b(?=[^>]*visible="true")(?=[^>]*(?:label|name)="(?:搜索老师\/课程|短期班|home shop icon|home_shop_icon|邀请有礼)")/.test(tree);
        if(now()>=deadline)break;
        await delay(400);
      }while(now()<deadline);
      if(!term && !ready)throw Error('未确认选课首页加载完成，不能判断学期入口');
      if(!term)throw unavailable('首页没有可见的学期标签，未覆盖学期首卡');
      note(`自动选择首页首个可用学期「${term}」`);
    }
    if(term==='暑期课'){
      term=await web.wait(async()=>{
        if((await elements(control('Button','暑期课'))).length)return '暑期课';
        if((await elements(control('Button','暑假课'))).length)return '暑假课';
      },'未找到暑期课或暑假课');
    }
    return selectTerm(term,subject);
  }
  async function selectTerm(term,subject) {
    setStage(subject?'选择'+term+'并查找「'+subject+'」':`选择${term}并打开第一张课程卡片`);
    await tap(control('Button',term),`未找到${term}标签`);
    const selector=`//XCUIElementTypeCollectionView[@visible="true"][.//XCUIElementTypeStaticText[starts-with(@label,"最早")]]/XCUIElementTypeCell[@visible="true"]`;
    await web.wait(async()=>{
      const tabs=await elements(control('Button',term));
      return tabs.length===1 && await request('GET',`/element/${tabs[0][elementKey]}/selected`);
    },`未切换至${term}`);
    if(subject){
      setStage('打开'+term+'「'+subject+'」卡片');
      return navigateToList(selector+'[.//XCUIElementTypeStaticText['+label(subject)+']]',subject,'学期卡片',grade+term+subject);
    }else await tap(selector,'未找到'+term+'第一张课程卡片',true);
    await waitForList();
  }
  async function shortCourses() {
    await openHome();
    setStage('进入短期班');
    await tap(control('Button','短期班'),'未找到短期班');
  }
  async function openShortCourseList() {
    await shortCourses();
    const titles=['全部课程','查看全部'];
    const selector=titles.map(t=>control('Button',t)).join(' | ');
    if(!(await elements(selector)).length){
      const matches=await elements('//XCUIElementTypeButton['+titles.map(label).join(' or ')+']');
      if(matches.length===1)await mobile('scrollToElement',{elementId:matches[0][elementKey]},15000);
    }
    const name=(await elements(control('Button','查看全部'))).length?'查看全部':'全部课程';
    await navigateToList(selector,name,'短期班','短期班');
  }
  const shortCards=`//XCUIElementTypeCell[@visible="true"][.//XCUIElementTypeStaticText[${label('去查看')}]]`;
  const noAlternative=()=>Object.assign(Error('已检查当前候选课程，均不满足加购条件，未下单。'),{code:'IOS_TEST_BLOCKED'});
  async function addShortCourse(course) {
    await shortCourses();
    const readCards=()=>web.wait(async()=>{
      const cards=await elements(shortCards);
      return cards.length && cards;
    },'短期班未找到课程卡片');
    let rows=await readCards();
    let start=0;
    if (course) {
      const target=await elements(`${shortCards}[.//XCUIElementTypeStaticText[${label(course)}]]`);
      assert.equal(target.length,1,'短期班未找到唯一的指定课程');
      start=rows.findIndex(row=>row[elementKey]===target[0][elementKey]);
      assert.ok(start>=0,'短期班列表发生变化');
    }
    const count=rows.length;
    for(let offset=0;offset<count;offset++) {
      await web.click(rows[(start+offset)%count]);
      const added=await addFromDetail();
      if (added)return added;
      rows=await readCards();
      assert.equal(rows.length,count,'返回后短期班列表发生变化');
    }
    throw noAlternative();
  }

  // Re-read the list on each return. WebDriver element IDs from the previous page are stale.
  async function listRows(strict=false) {
    return web.wait(async()=>{
      const items=await web.evaluate((css,strict)=>[...document.querySelectorAll(css)]
        .filter(el=>el.getClientRects().length && getComputedStyle(el).visibility!=='hidden')
        .map(el=>({el:strict?el.querySelector('.bx-course-card__title')??el:el,name:el.querySelector('.bx-course-card__title,.course-card__title')?.textContent.trim(),
          subject:el.querySelector('.bx-course-card__tag--subject,.bx-course-card__subject-tag,.course-card__subject-tag')?.textContent.trim(),
          text:el.textContent.replace(/\s+/g,' ').trim()})),strict?'main.class-list-home .class-list-home__course article':cards,strict);
      return items.length && items.every(row=>row.name) && items;
    },'未读取到课程列表标题');
  }
  async function addCourseFromList({course,subject}={}) {
    let order,initial;
    for (;;) {
      try {
        await web.open(cards);
        const rows=await listRows();
        const titles=rows.map(row=>row.name);
        if (!order) {
          initial=titles;
          const candidates=rows.map((row,i)=>({row,i})).filter(({row})=>!subject || row.subject===subject || row.text.includes(subject));
          const first=candidates.length ? (course?candidates.find(({row})=>row.name===course)?.i??-1:candidates[0].i) : -1;
          assert.ok(first>=0,subject?`课程列表中找不到「${subject}」的可用课程`:'列表中找不到指定课程');
          if(course)assert.equal(titles.lastIndexOf(course),first,'列表中出现同名课程，请核对测试数据');
          order=[...candidates.map(({i})=>i).filter(i=>i>=first),...candidates.map(({i})=>i).filter(i=>i<first)];
        } else {
          assert.deepEqual(titles.slice(0,initial.length),initial,'返回后课程列表顺序发生变化，停止选课');
        }
        if (!order.length)throw noAlternative();
        const index=order.shift();
        const selected=rows[index];
        if (order.length<initial.length-1) note(`已返回课程列表，改选第 ${index+1} 门课`);
        setStage(`打开课程列表第 ${index+1} 门课`);
        await web.click(selected.el);
      } finally {await web.native();}
      const added=await addFromDetail();
      if (added) return added;
    }
  }

  async function chooseDiagnosisAction(service){
    setStage(service?'从入学诊断弹窗进入客服':'取消入学诊断提示');
    const button=await web.wait(()=>web.evaluate(toService=>{
      const visible=el=>el.getClientRects().length && getComputedStyle(el).visibility!=='hidden';
      const dialogs=[...document.querySelectorAll('.bx-confirm-dialog,[role="dialog"],.van-dialog')].filter(visible);
      if(dialogs.length!==1 || !dialogs[0].innerText.includes('诊断'))return null;
      const action=toService?/^(进入客服|在线客服)$/:/^(取消|放弃诊断)$/;
      const matches=[...dialogs[0].querySelectorAll('button')].filter(el=>visible(el) && !el.disabled && action.test(el.textContent.trim()));
      return matches.length===1?matches[0]:null;
    },service),service?'未找到入学诊断弹窗中唯一的「进入客服」或「在线客服」按钮':'未找到入学诊断弹窗中唯一的「取消」按钮');
    await web.click(button);
  }
  async function dismissDiagnosis(name) {
    await chooseDiagnosisAction(false);
    await web.wait(()=>web.evaluate(expected=>{
      const page=document.querySelector('.h5-class-detail-page');
      return document.visibilityState!=='hidden' && page?.getClientRects().length &&
        page.querySelector('.summary-title')?.textContent.trim()===expected &&
        ![...document.querySelectorAll('.bx-confirm-dialog,[role="dialog"],.van-dialog')].some(el=>el.getClientRects().length && getComputedStyle(el).visibility!=='hidden');
    },name),'取消诊断后未确认弹窗关闭并停留在原课程详情');
  }
  async function cancelDiagnosisAndReturn(name) {
    await dismissDiagnosis(name);
    setStage('点击课程详情左上角返回');
    await web.tap(`${detail} .app-nav-bar .back-btn`);
    begin('返回课程列表','重新读取课程并选择其他课程');
    note('已取消入学诊断并点击课程详情返回按钮');
  }
  const feedbackError=message=>Object.assign(Error(message),{code:'OPERATION_FEEDBACK'});
  async function handleFeedback(before,dialog,read){
    const rejected=/^您已成功报名过该班[，,]无需(?:重复|重新)报名[。！!]?$/u.test(dialog.message);
    const same=s=>s.name===before.name && s.code===before.code && s.count===before.count && !s.added && !s.popup;
    const unchanged=s=>same(s) && !s.dialog && !!s.action;
    let closed=false,returned=false;
    const handled=await request.feedback?.({operation:'add-course',dialog,
      reason:rejected?'already-enrolled':undefined,canReplace:!!before.code,
      async observe(){
        const state=await read();
        if(!same(state) && !(state.name===before.name && state.code===before.code && state.added && state.count===before.count+1))return;
        if(!closed){
          const d=state.dialog;
          if(d?.count===1 && !d.unsafe && d.label===dialog.label && d.message===dialog.message && d.button)
            return {action:'dismiss',element:d.button};
        }else if(rejected && unchanged(state) && state.back)return {action:'return',unchanged:true,element:state.back};
      },
      async act(action,state){
        if(action==='dismiss' && !closed){
          await web.click(state.element);
          // The script clock is paused during SDK ownership. Bound this wait by wall time.
          const until=Date.now()+5000;
          do {
            const s=await read();
            if(s.name!==before.name || s.code!==before.code)return false;
            if(!s.dialog){closed=true;return true;}
            await delay(180);
          }while(Date.now()<until);
          return false;
        }
        if(action==='return' && closed && rejected && state.unchanged && !returned){
          const fresh=await read();
          if(!unchanged(fresh) || !fresh.back)return false;
          await web.click(fresh.back);returned=true;return true;
        }
        return false;
      }
    });
    if(!handled || !closed)return 'recheck';
    if(returned){
      request.resolveWrite?.('add-course','rejected',before.code);
      begin('返回课程列表','加购被明确拒绝，重新读取列表');
      note('该班已报名，已核对原班级、未添加状态和角标未变，返回列表改选');
      return 'replace';
    }
    return 'recheck';
  }
  async function addFromDetail({expected}={}) {
    begin('班级详情','添加至选课单并验证购物车角标');
    try {
      await web.open(`${detail} .class-detail-footer`);
      const read=()=>web.evaluate(()=>{
        if(document.visibilityState==='hidden')return {};
        const footer=document.querySelector('.class-detail-footer');
        const buttons=[...(footer?.querySelectorAll('button')??[])];
        const diagnosis=buttons.find(el=>/^诊断后(?:添加(?:选课单)?|报名)$/.test(el.textContent.trim())&&!el.disabled);
        const action=buttons.find(el=>/^(添加选课单|加入选课单|添加至选课单)$/.test(el.textContent.trim())&&!el.disabled);
        const visible=el=>el.getClientRects().length && getComputedStyle(el).visibility!=='hidden';
        const dialogs=[...document.querySelectorAll('.bx-confirm-dialog,[role="dialog"],.van-dialog,[aria-modal="true"]')].filter(visible);
        const top=dialogs.filter(el=>!dialogs.some(other=>other!==el && other.contains?.(el)));
        const modal=top[0];
        const options=modal?[...modal.querySelectorAll('button,[role="button"],a')].filter(visible):[];
        const button=options[0],label=button?.textContent.trim();
        const text=modal?.innerText?.replace(/\s+/g,'')??'';
        const dialog=modal?{button,label,count:options.length,message:label && text.endsWith(label)?text.slice(0,-label.length):text,
          unsafe:top.length!==1 || !button || button.disabled || button.matches?.('a,[aria-disabled=true],[type=submit]') || !!button.closest?.('form') || !!modal.querySelector?.('input,textarea')}:undefined;
        const backButtons=[...document.querySelectorAll('.h5-class-detail-page .app-nav-bar .back-btn')].filter(visible);
        const back=backButtons.length===1?backButtons[0]:undefined;
        return {back,dialog,code:document.querySelector('.summary-code')?.textContent.trim(),name:document.querySelector('.summary-title')?.textContent.trim(),
          count:Number(footer?.querySelector('.footer-tool__cart-count')?.textContent??0),
          action,diagnosis,added:buttons.some(el=>el.textContent.trim()==='已添加选课单'),popup:[...document.querySelectorAll('.purchase-type-popup')].some(visible)};
      });
      const ready=s=>s.name && !s.dialog && (s.action||s.diagnosis||s.added);
      const before=await web.wait(async()=>{const s=await read();return ready(s) && s;},'未读到课程名称或加购入口');
      if(!expected && before.added){
        // A previous interrupted run may leave the first visible course in
        // the cart. For exploratory entry flows, skip that course and let
        // the list loop try the next eligible class instead of handing a
        // deterministic data precondition to the Agent as a page failure.
        note('当前班级已在选课单，返回列表改选下一门可加购课程');
        assert.ok(before.back,'已加购班级缺少详情返回入口');
        await web.click(before.back);
        return null;
      }
      if(expected){
        assert.ok(before.name===expected.course && before.code===expected.code,'加购前课程变化');
        if(before.added){
          note('目标班级已在选课单，不重复加购，进入选课单核对');
          return before.name;
        }
        if(before.diagnosis){
          await web.click(before.diagnosis);
          await dismissDiagnosis(before.name);
          throw unavailable('指定首课需要诊断，已关闭提示，不改选其他班级');
        }
      }
      if(before.diagnosis) {
        setStage('点击「诊断后添加」');
        await web.click(before.diagnosis);
        await cancelDiagnosisAndReturn(before.name);
        return null;
      }
      setStage('点击添加选课单并核对购物车角标');
      request.captureSnapshot?.('cart-before',{count:before.count});
      if(request.once)await request.once('add-course',()=>web.click(before.action),{verify:true,object:before.code});
      else await web.click(before.action);
      const added=s=>s.name===before.name && s.code===before.code && s.added && s.count===before.count+1;
      const feedback=async(afterOption=false,afterNotice=false)=>{
        const until=Date.now()+6000;
        let noted=false;
        return web.wait(async()=>{
          let s=await read();
          // A transient, non-actionable overlay may accompany a successful add.
          // Never turn it into a request to dismiss or repeat the business action.
          while(s.dialog && !s.dialog.count && !s.popup && Date.now()<until){
            if(!noted){note('预期交互：等待无按钮提示自动消失，随后核对加购结果');noted=true;}
            await delay(250);s=await read();
          }
          if(s.popup)return afterOption?undefined:s;
          if(added(s) && !s.dialog)return s;
          if(!afterNotice && s.dialog?.count)return s;
        },'未确认加购状态及购物车角标增加 1',18000,{assertion:true,feedback:true});
      };
      let result=await feedback();
      if(result.popup && !result.added){
        const option=await web.evaluate(()=>[...document.querySelectorAll('.purchase-type-popup button')].find(el=>el.textContent.trim().startsWith('购买剩余课次')));
        assert.ok(option,'未找到购买剩余课次选项');await web.click(option);
        await web.tap('.purchase-type-popup button','确认');
        result=await feedback(true);
      }
      if(result.dialog){
        note('预期交互：处理课程提示后复核原加购目标');
        if(expected)throw feedbackError('指定首课出现其他业务提示，未改选或重复提交');
        if(await handleFeedback(before,result.dialog,read)==='replace')return null;
        result=await feedback(true,true);
      }
      if(result.dialog || !added(result))throw feedbackError('提示处理后未能确认加购，禁止重复操作');
      request.captureSnapshot?.('cart-after',{count:before.count+1});
      request.resolveWrite?.('add-course','confirmed',before.code);
      await request.feedbackPassed?.('add-course');
      console.log(`购物车角标 ${before.count} → ${before.count+1}`);
      return before.name;
    } finally {await web.native();}
  }
  async function inWeb(selector,run){
    try {await web.open(selector);return await run();}
    finally {await web.native();}
  }
  const readDetail=()=>web.wait(()=>web.evaluate(()=>{
    const root=document.querySelector('.h5-class-detail-page');
    const course=root?.querySelector('.summary-title')?.textContent.trim();
    const code=root?.querySelector('.summary-code')?.textContent.trim();
    const value=root?.querySelector('.price-main .price-value')?.textContent.trim().replace(/,/g,'');
    const detailCents=/^\d+(?:\.\d{1,2})?$/.test(value)?Math.round(Number(value)*100):null;
    if(course && code && root.querySelector('.class-detail-footer'))return {course,code,detailCents};
  }),'未读取到详情课程及班级编号',18000,{waitForTransition:true});
  async function openScienceDetail({replace,index}={}){
    let row;
    await inWeb('main.class-list-home',async()=>{
      const rows=await listRows(true);
      row=index==null?scienceCandidate(rows,{replace}):rows[index];
      assert.ok(row,'返回列表后候选课程已变化');
      setStage('打开课程列表第 '+(rows.indexOf(row)+1)+' 门课');
      await web.click(row.el);
    });
    return inWeb(detail,async()=>{
      const state=await readDetail();
      const identity=scienceIdentity({mode:selectedMode,grade,name:row.name},state);
      note('列表：'+safeCourse(row.name)+'，详情：'+safeCourse(identity.course));
      if(replace)assert.notEqual(state.code,replace.code,'不得更换为同一班级');
      return {...identity,subject:row.subject};
    });
  }
  async function verifyDetail(expected){
    const current=await readDetail();
    assert.ok(current.course===expected.course && current.code===expected.code,'未返回原课程详情');
  }
  async function checkDetailReturn(mode){
    const first=await openScienceDetail();
    await inWeb(detail,()=>web.tap(detail+' .app-nav-bar .back-btn'));
    await inWeb('main.class-list-home',async()=>{
      await waitMode(mode);
      assert.equal((await listRows(true))[0].name,first.listName,'返回后首课变化');
    });
  }
  const nativeVisible='[@visible="true" and not(ancestor::XCUIElementTypeWebView)]';
  const nativeBack='//XCUIElementTypeButton'+nativeVisible+'[@enabled="true" and ('+
    ['返回','icon_back','icon back','Back','backBtn','backBtn.png','icon_white_back','icon white back','pc_back_icon','pc back icon'].map(label).join(' or ')+')]';
  const serviceTitle='//XCUIElementTypeStaticText'+nativeVisible+'['+label('在线客服')+' or '+label('客服中心')+']';
  // The current detail bridge opens a separate qiyu WebView. A title in
  // the diagnosis dialog is not evidence of reaching the service page.
  async function serviceSurface(){
    if((await elements(serviceTitle)).length)return {native:true};
    const contexts=await request('GET','/contexts',null,10000);
    const matches=[];
    for(const id of contexts.filter(c=>c.startsWith('WEBVIEW'))){
      try{
        await request('POST','/context',{name:id},12000);
        const state=await web.evaluate(()=>{
          const root=document.querySelector('.qiyu-service');
          if(document.visibilityState==='hidden' || !root?.getClientRects().length)return;
          const visible=el=>el?.getClientRects().length && getComputedStyle(el).visibility!=='hidden';
          const title=root.querySelector('.app-nav-bar .title');
          const frame=root.querySelector('iframe.service-frame');
          const ready=visible(title) && /^(在线客服|客服中心)$/.test(title.textContent.trim()) &&
            !visible(root.querySelector('.loading-wrap')) && visible(frame) && !!frame.getAttribute('src');
          const buttons=[...root.querySelectorAll('.app-nav-bar .left-area .back-btn')].filter(visible);
          return {ready,back:buttons.length===1};
        });
        if(state)matches.push({id,...state});
      }catch(error){
        if(!['no such window','no such frame','stale element reference'].includes(error.webdriverError))throw error;
      }finally{await web.native();}
    }
    assert.ok(matches.length<=1,'客服页面不唯一，停止返回');
    return matches[0];
  }
  async function returnFromService(expected){
    begin('客服页','确认进入客服并返回原班级，不发送消息');
    const service=await web.wait(async()=>{
      const state=await serviceSurface();
      return (state?.native || state?.ready && state.back) && state;
    },'未确认进入客服页面或无法唯一定位返回入口',18000,{waitForTransition:true});
    setStage('从客服页返回原课程详情');
    if(service.native)await tap(nativeBack,'客服页返回');
    else {
      try{
        await request('POST','/context',{name:service.id},12000);
        await web.tap('.qiyu-service .app-nav-bar .left-area .back-btn');
      }finally{await web.native();}
    }
    await web.wait(async()=>!(await serviceSurface()),'客服页面未关闭',12000,{waitForTransition:true});
    await inWeb(detail,async()=>{
      await verifyDetail(expected);
      assert.ok(await web.evaluate(()=>![...document.querySelectorAll('.bx-confirm-dialog,[role="dialog"],.van-dialog')]
        .some(el=>el.getClientRects().length && getComputedStyle(el).visibility!=='hidden' && el.innerText.includes('诊断'))),
        '返回详情后诊断弹窗仍遮挡页面');
    });
  }
  async function checkService(){
    const first=await openScienceDetail();
    await inWeb(detail,()=>web.tap('.class-detail-footer .footer-tool','客服'));
    await returnFromService(first);
  }
  async function checkNavigation(){
    // GSMapNativeView places these three route controls in the native title view.
    const routeButtons='//XCUIElementTypeButton'+nativeVisible;
    const map=routeButtons+'['+['公交','驾车','步行'].map(label).join(' or ')+']';
    const allRoutes=routeButtons+'['+label('驾车')+']' +
      '['+routeButtons+'['+label('公交')+'] and '+routeButtons+'['+label('步行')+']]';
    const mapReady=async()=>(await elements(allRoutes)).length===1;
    const count=await inWeb('main.class-list-home',async()=>(await listRows(true)).length);
    for(let index=0;index<count;index++){
      begin('线下课程导航 · 第 '+(index+1)+' 门','从有导航入口的课程进入地图并返回');
      const current=await openScienceDetail({index});
      const opened=await inWeb(detail,async()=>{
        const selector=detail+' .summary-location button.minor-button';
        const count=await web.evaluate(css=>[...document.querySelectorAll(css)].filter(el=>
          el.getClientRects().length && getComputedStyle(el).visibility!=='hidden' && el.textContent.trim()==='导航').length,selector);
        if(count===0){
          await web.tap(detail+' .app-nav-bar .back-btn');
          return false;
        }
        assert.equal(count,1,'课程详情导航入口不唯一');
        await web.tap(selector,'导航');
        return true;
      });
      if(!opened){
        await inWeb('main.class-list-home',()=>waitMode(selectedMode));
        continue;
      }
      setStage('确认原生导航页的公交、驾车、步行入口并返回');
      await web.wait(mapReady,'未进入原生导航页',18000,{waitForTransition:true});
      await tap(nativeBack,'导航页返回');
      await web.wait(async()=>!(await elements(map)).length,'导航页面未关闭',12000,{waitForTransition:true});
      await inWeb(detail,()=>verifyDetail(current));
      return;
    }
    throw unavailable('当前已加载的线下课程均无导航入口，未覆盖地图返回');
  }
  async function checkDiagnosis({service=false}={}){
    begin('美育入学诊断',service?'从诊断弹窗进入客服并返回原班级':'从课程详情放弃诊断并核对原班级');
    const modes=await inWeb('main.class-list-home',()=>web.evaluate(()=>[
      ...document.querySelectorAll('.class-mode-tabs__item:not(:disabled)')
    ].filter(el=>el.getClientRects().length).map(el=>({name:el.textContent.trim(),active:el.classList.contains('is-active')}))));
    const available=modes.filter(m=>['线下面授','在线网课'].includes(m.name)).sort((a,b)=>Number(b.active)-Number(a.active));
    assert.ok(available.length,'美育列表未识别授课模式');
    for(const mode of available){
      if(!mode.active)await inWeb('main.class-list-home',()=>chooseMode(mode.name));
      const rows=await inWeb('main.class-list-home',async()=>{
        const status=await web.wait(()=>web.evaluate(name=>{
          const root=document.querySelector('main.class-list-home');
          if(root?.querySelector('.class-mode-tabs__item.is-active')?.textContent.trim()!==name ||
            root.querySelector('.class-list-home__skeleton-list,.class-list-home__mode-error'))return;
          if(root.querySelector('.course-list-feedback--empty'))return 'empty';
          if(root.querySelector('.class-list-home__course article'))return 'ready';
        },mode.name),'美育课程未加载',18000,{waitForTransition:true});
        return status==='empty'?[]:listRows(true);
      });
      selectedMode=mode.name;
      const order=rows.map((row,index)=>({index,marked:row.text.includes('诊断')})).sort((a,b)=>Number(b.marked)-Number(a.marked));
      for(const {index} of order){
        begin('美育诊断 · '+mode.name+'第 '+(index+1)+' 门','核对详情及是否需要诊断');
        const current=await openScienceDetail({index});
        const covered=await inWeb(detail,async()=>{
          const buttons=await web.evaluate(()=>[...document.querySelectorAll('.class-detail-footer button')].filter(el=>
            el.getClientRects().length && !el.disabled && /^诊断后(?:添加(?:选课单)?|报名)$/.test(el.textContent.trim())));
          if(!buttons.length){
            await web.tap(detail+' .app-nav-bar .back-btn');
            return false;
          }
          assert.equal(buttons.length,1,'诊断入口不唯一');
          await web.click(buttons[0]);
          if(service)await chooseDiagnosisAction(true);
          else {
            await dismissDiagnosis(current.course);
            await verifyDetail(current);
          }
          return true;
        });
        if(covered){
          if(service)await returnFromService(current);
          return;
        }
        await inWeb('main.class-list-home',()=>waitMode(mode.name));
      }
    }
    throw unavailable('美育已加载课程均无诊断入口，未覆盖关闭弹窗');
  }
  async function checkCartDetail(expected){
    await inWeb(cart,async()=>{
      const before=await readCartBlocks(false,true);
      const row=targetCartRow(before.rows,expected);
      assert.ok(row.detail,'目标班级没有详情入口');
      await web.click(row.detail);
    });
    await inWeb(detail,async()=>{
      await verifyDetail(expected);
      await web.tap(detail+' .app-nav-bar .back-btn');
    });
    const after=await readCartEvidence();
    targetCartRow(after.rows,expected);
  }
  async function addScienceCourse({replace}={}){
    const target=await openScienceDetail({replace});
    assert.ok(Number.isSafeInteger(target.detailCents),'详情金额缺失，停止加购');
    request.captureSnapshot?.('course-detail',{cents:target.detailCents});
    if(!replace)assert.equal(await addFromDetail({expected:target}),target.course,'指定首课未完成加购');
    else await inWeb(detail,async()=>{
      begin('更换同类型课程','核对上拉框原班及新班后确认更换',{intent:'write',pageId:'replace-course'});
      await verifyDetail(target);
      const add=()=>web.tap('.class-detail-footer button:not(:disabled)','添加选课单');
      if(request.once)await request.once('replacement-entry',add,{verify:true});else await add();
      const sheet='.class-replace-sheet';
      const result=await web.wait(()=>web.evaluate(()=>{
        const popup=document.querySelector('.class-replace-sheet');
        if(popup?.getClientRects().length)return {
          title:popup.querySelector('.class-replace-sheet__title')?.textContent.trim(),
          old:[...popup.querySelectorAll('.class-replace-sheet__reserved .bx-course-card__title')].map(el=>el.textContent.trim()),
          next:popup.querySelector('.class-replace-sheet__badge--new')?.parentElement.querySelector('.bx-course-card__title')?.textContent.trim(),
        };
      }),'未出现同类型课程更换上拉框',15000,{waitForTransition:true});
      assert.match(result.title,/更换已选课程|已添加同类型课程/);
      assertSingleScienceCourse(result.old,replace,'更换弹层的原班不符');
      assert.ok(sameScienceCourse(result.next,target),'更换弹层的新班不符');
      request.resolveWrite?.('replacement-entry','confirmed');
      const confirm=()=>web.tap(sheet+'__confirm:not(:disabled)');
      if(request.once)await request.once('replace-course',confirm,{verify:true});else await confirm();
      await web.wait(()=>web.evaluate(()=>!document.querySelector('.class-replace-sheet')?.getClientRects().length &&
        [...document.querySelectorAll('.class-detail-footer button')].some(el=>el.textContent.trim()==='已添加选课单')),
        '更换后未确认新班已添加',18000,{waitForTransition:true});
      request.resolveWrite?.('replace-course','confirmed');
    });
    return target;
  }
  async function openCartFromDetail() {
    try {
      await web.open(`${detail} .class-detail-footer`);
      await web.tap('.class-detail-footer button:has(.footer-tool__cart-icon)');
    } finally {await web.native();}
    assert.equal(await cartIsEmpty(),false,'加购后选课单仍为空');
  }
  // Inspect only the current selection. Do not add/remove courses, change
  // the checked rows or derive an expected price from the confirmation page.
  async function findSelectedCourse(){
    begin('自动查找结算课程','仅使用当前唯一勾选的班级');
    try{
      await web.open(cart);
      const state=await web.wait(()=>web.evaluate(()=>{
        const root=document.querySelector('main.shopping-cart-page');
        if(!root || document.visibilityState==='hidden' || root.querySelector('.shopping-cart-page__skeleton-list,[aria-busy="true"]'))return null;
        if(root.querySelector('.shopping-cart-page__empty'))return {names:[]};
        const blocks=[...root.querySelectorAll('.class-block')];
        if(!blocks.length || !root.querySelector('.shopping-cart-page__checkout'))return null;
        const names=blocks.filter(block=>block.querySelector('.lesson-row__check[aria-checked="true"]:not(:disabled)'))
          .map(block=>block.closest('.subject-card')?.querySelector('.subject-card__title-tags__name')?.textContent.trim());
        return {names};
      }),'未确认选课单加载完成',15000,{waitForTransition:true});
      if(state.names.length!==1)throw unavailable('需要选课单仅勾选一个可结算班级；未改动现有选择');
      assert.ok(state.names[0],'已选班级缺少课程名称');
      note('自动使用当前唯一勾选的班级，仅核对页面状态及操作前后金额一致性');
      return state.names[0];
    }finally{await web.native();}
  }
  async function checkoutCart({expectedGuard,expectedCourse,expectedActions,discover=false,singleGroup=false,detail:target}={}) {
    setStage('选课单去结算');
    begin('选课单去结算',expectedGuard?'核对报名冲突提示，不点击后续动作':'识别确认订单或受阻分支');
    try {
      await web.open(cart);
      if(target){
        const {rows}=await readCartBlocks(true,false);
        const chosen=targetCartRow(rows,target);
        assert.ok(chosen.course===expectedCourse && chosen.selected===1 && rows.every(r=>r===chosen || !r.selected),
          '结算前目标班级或勾选状态变化');
      }else if(expectedCourse){
        const names=await web.wait(async()=>{
          const selected=await web.evaluate(()=>[...document.querySelectorAll('main.shopping-cart-page .class-block')]
          .filter(block=>block.querySelector('.lesson-row__check[aria-checked="true"]:not(:disabled)'))
          .map(block=>block.closest('.subject-card')?.querySelector('.subject-card__title-tags__name')?.textContent.trim()));
          return selected.length && selected;
        },'未加载固定测试班级');
        assert.deepEqual(names,[expectedCourse],'专项只能勾选夹具指定班级');
      }
      const checkout='.shopping-cart-page__checkout:not(:disabled)';
      if(target){
        const button=await web.unique(checkout);
        const label=await web.evaluate(el=>el.textContent.trim(),button);
        assert.match(label,/^(去结算|立即结算)$/,'选课单结算按钮状态异常');
        setStage('点击「'+label+'」，进入确认订单');
        await web.click(button);
      }else await web.tap(checkout,'去结算');
      let surface=await web.wait(()=>web.evaluate(readCheckoutSurface,expectedActions??null),'点击去结算后未进入确认订单或已识别的结算分支',25000,
        {waitForTransition:true});
      if(singleGroup && surface==='split'){
        const group='.shopping-cart-checkout-split__content .checkout-order';
        const names=await web.evaluate(css=>[...document.querySelectorAll(css)].map(g=>
          [...g.querySelectorAll('.checkout-order__class-head strong')].map(n=>n.textContent.trim())),group);
        assert.deepEqual(names,[[expectedCourse]],'仅允许结算唯一目标订单组');
        await web.tap(group+' button:not(:disabled)','去结算');
        surface=await web.wait(async()=>{
          const result=await web.evaluate(readCheckoutSurface,null);
          return result!=='split' && result;
        },'分组结算未进入确认订单',25000,{waitForTransition:true});
      }
      if(expectedGuard){
        assert.notEqual(surface,'invalid-enrollment','冲突弹窗的可见按钮、可用状态或数量与预期不符');
        assert.equal(surface,expectedGuard,'未显示夹具指定的报名冲突，无需后续操作');
        return;
      }
      if(discover && ['split','enrollment-blocked','enrollment-review'].includes(surface))
        throw unavailable('当前班级触发分组或报名提示，不具备直接结算条件，未点击弹窗动作');
      requireDirectCheckout(surface);
      begin('确认订单','课程、地址、优惠和渠道');
    } finally {await web.native();}
  }
  return {openCartFromHome,cartIsEmpty,waitForList,openListFromEmptyCart,clearCartForEmptyEntry,readCartEvidence,openAllHomeSubjectLists,openHomeSubjectList,openTermSubjectList,selectCourseMode,openSampleList,openTermList,openShortCourseList,
    addScienceCourse,checkDetailReturn,checkCartDetail,checkDiagnosis,checkService,checkNavigation,
    addShortCourse,addCourseFromList,addFromDetail,openCartFromDetail,findSelectedCourse,checkoutCart,
    verifySplitCheckout:fixture=>verifySplitCheckout(request,now,fixture)};
}
