import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import { paymentWeb, elementKey } from './payment-web.mjs';

export const xpathText = value => value.includes('"') ? `concat(${value.split('"').map(part=>`"${part}"`).join(`, '"', `)})` : `"${value}"`;
const label = text => `(@label=${xpathText(text)} or @name=${xpathText(text)})`;
const control = (type,text) => `//XCUIElementType${type}[@visible="true" and ${label(text)}]`;
const cart='main.shopping-cart-page';
const detail='.h5-class-detail-page';
const cards='article.bx-course-card.is-clickable,article.course-card';

const subjects=/^(科学思维|思维|美育|演说家|数学|语文|英语|环球|科学|物理|化学|发明|通鉴|历史|宇宙|地理|自然|生物|礼法|道德与法治|编程)$/;
const terms=/^(春季|暑期|暑假|秋季|寒假)课$/;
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
  const elements=value=>request('POST','/elements',{using:'xpath',value},15000);
  const begin=(title,expected)=>beginPage(title,{expected,timeout:65000});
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
  async function waitForList() {
    begin('课程列表','课程卡片');
    try {await web.open(cards);} finally {await web.native();}
  }
  async function openListFromEmptyCart() {
    setStage('点击选课单空态的去选课');
    try {await web.open(cart);await web.tap('.shopping-cart-page__empty-action','去选课');}
    finally {await web.native();}
    await waitForList();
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
  async function openTermList(term) {
    await openHome();
    return selectTerm(term);
  }
  async function selectTerm(term) {
    setStage(`选择${term}并打开第一张课程卡片`);
    await tap(control('Button',term),`未找到${term}标签`);
    const selector=`//XCUIElementTypeCollectionView[@visible="true"][.//XCUIElementTypeStaticText[starts-with(@label,"最早")]]/XCUIElementTypeCell[@visible="true"]`;
    await web.wait(async()=>{
      const tabs=await elements(control('Button',term));
      return tabs.length===1 && await request('GET',`/element/${tabs[0][elementKey]}/selected`);
    },`未切换至${term}`);
    await tap(selector,`未找到${term}第一张课程卡片`,true);
    await waitForList();
  }
  async function shortCourses() {
    await openHome();
    setStage('进入短期班');
    await tap(control('Button','短期班'),'未找到短期班');
  }
  async function openShortCourseList() {
    await shortCourses();
    if (!(await elements(control('Button','查看全部'))).length) {
      const matches=await elements(`//XCUIElementTypeButton[${label('查看全部')}]`);
      if(matches.length===1)await mobile('scrollToElement',{elementId:matches[0][elementKey]},15000);
    }
    await tap(control('Button','查看全部'),'短期班未找到查看全部');
    await waitForList();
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
  async function listRows() {
    return web.wait(async()=>{
      const items=await web.evaluate(css=>[...document.querySelectorAll(css)]
        .filter(el=>el.getClientRects().length && getComputedStyle(el).visibility!=='hidden')
        .map(el=>({el,name:el.querySelector('.bx-course-card__title,.course-card__title')?.textContent.trim()})),cards);
      return items.length && items.every(row=>row.name) && items;
    },'未读取到课程列表标题');
  }
  async function addCourseFromList({course}={}) {
    let order,initial;
    for (;;) {
      try {
        await web.open(cards);
        const rows=await listRows();
        const titles=rows.map(row=>row.name);
        if (!order) {
          initial=titles;
          const first=course?titles.indexOf(course):0;
          assert.ok(first>=0,'列表中找不到指定课程');
          if(course)assert.equal(titles.lastIndexOf(course),first,'列表中出现同名课程，请核对测试数据');
          order=titles.map((_,i)=>(first+i)%titles.length);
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

  async function cancelDiagnosisAndReturn(name) {
    setStage('取消入学诊断提示');
    const cancel=await web.wait(()=>web.evaluate(()=>{
      const visible=el=>el.getClientRects().length && getComputedStyle(el).visibility!=='hidden';
      const dialogs=[...document.querySelectorAll('.bx-confirm-dialog,[role="dialog"],.van-dialog')].filter(visible);
      if(dialogs.length!==1 || !dialogs[0].innerText.includes('诊断'))return null;
      const matches=[...dialogs[0].querySelectorAll('button')].filter(el=>visible(el) && !el.disabled && /^(取消|放弃诊断)$/.test(el.textContent.trim()));
      return matches.length===1?matches[0]:null;
    }),'未找到入学诊断弹窗中唯一的「取消」按钮');
    await web.click(cancel);
    await web.wait(()=>web.evaluate(expected=>{
      const page=document.querySelector('.h5-class-detail-page');
      return document.visibilityState!=='hidden' && page?.getClientRects().length &&
        page.querySelector('.summary-title')?.textContent.trim()===expected &&
        ![...document.querySelectorAll('.bx-confirm-dialog,[role="dialog"],.van-dialog')].some(el=>el.getClientRects().length && getComputedStyle(el).visibility!=='hidden');
    },name),'取消诊断后未确认弹窗关闭并停留在原课程详情');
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
  async function addFromDetail() {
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
        return {back,dialog,code:document.querySelector('.summary-code')?.textContent.trim(),name:document.querySelector('.summary-title')?.textContent.trim(),count:Number(footer?.querySelector('.footer-tool__cart-count')?.textContent??0),
          action,diagnosis,added:buttons.some(el=>el.textContent.trim()==='已添加选课单'),popup:[...document.querySelectorAll('.purchase-type-popup')].some(visible)};
      });
      const ready=s=>s.name && !s.dialog && (s.action||s.diagnosis||s.added);
      const before=await web.wait(async()=>{const s=await read();return ready(s) && s;},'未读到课程名称或加购入口');
      assert.ok(!before.added,'当前班级已在选课单，请为本入口准备新的可加购班级');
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
  async function openCartFromDetail() {
    try {
      await web.open(`${detail} .class-detail-footer`);
      await web.tap('.class-detail-footer button:has(.footer-tool__cart-icon)');
    } finally {await web.native();}
    assert.equal(await cartIsEmpty(),false,'加购后选课单仍为空');
  }
  async function checkoutCart() {
    setStage('选课单去结算');
    try {
      await web.open(cart);
      await web.tap('.shopping-cart-page__checkout:not(:disabled)','去结算');
      begin('确认订单','课程、地址、优惠和渠道');
    } finally {await web.native();}
  }
  return {openCartFromHome,cartIsEmpty,waitForList,openListFromEmptyCart,openSampleList,openTermList,openShortCourseList,
    addShortCourse,addCourseFromList,addFromDetail,openCartFromDetail,checkoutCart};
}
