import assert from 'node:assert/strict';
import {targetCartRow,checkOrderIdentity} from './science-course.mjs';
import { paymentWeb, cleanCourse } from './payment-web.mjs';
import { checkoutOptions } from './checkout-options.mjs';
import { createOrderReview } from './order-review.mjs';

const appBundle='com.student.learnwhat';
const cart='main.shopping-cart-page';
const order='main.order-confirm-page';
const moneyText='(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?';
const paymentLabel=new RegExp(`^(立即付款|立即支付|确认支付)(?:\\s*[¥￥]\\s*${moneyText})?$`);
const exactCourse=name=>String(name??'').normalize('NFKC').replace(/\s+/g,'');
const termOf=name=>String(name??'').match(/春季|暑期|暑假|秋季|寒假/)?.[0]?.replace('暑期','暑假');
function sameCourseDisplay(expected,actual,semester='') {
  const left=exactCourse(expected), right=exactCourse(actual);
  if(left===right)return true;
  const compactLeft=cleanCourse(left), compactRight=cleanCourse(right);
  if(!compactLeft || compactLeft!==compactRight)return false;
  const actualTerm=termOf(right), renderedTerm=termOf(semester);
  return Boolean(actualTerm && renderedTerm && actualTerm===renderedTerm);
}
function sameCourseList(state,courses) {
  if(!Array.isArray(state?.courses) || state.courses.length!==courses.length)return false;
  return state.courses.every((actual,index)=>sameCourseDisplay(courses[index],actual,state.semesters?.[index]?.join(' ')));
}
export function amount(text) {
  const m=String(text).match(new RegExp(`[¥￥]\\s*(${moneyText})(?![\\d,.])`));
  if(!m)return null;
  const cents=Math.round(Number(m[1].replaceAll(',',''))*100);
  return Number.isSafeInteger(cents)?cents:null;
}
export function assertReceipt(state,courses,cents) {
  assert.ok(courses.length && courses.every(exactCourse), '缺少目标课程');
  assert.ok(state.loaded && !state.success,'未处于确认订单页或已发生支付');
  assert.ok(!state.enrollmentGuard,'报名冲突未处理，禁止发起订单');
  assert.ok(sameCourseList(state,courses),'确认订单与选课单课程不一致');
  const button=amount(state.paymentText),summary=amount(state.totalText);
  const total=button??summary;
  assert.ok(paymentLabel.test(state.paymentText) && total>0,'仅验证正金额的外部支付跳转，禁止零元报名或签约');
  if(button!==null && summary!==null)assert.equal(button,summary,'底部支付金额与结算明细不一致');
  if(cents!==undefined)assert.equal(total,cents,'支付金额与预期不符');
  return {courses:state.courses,cents:total,...(state.subjectTags?{subjectTags:state.subjectTags}:{})};
}

const semesterOf=name=>String(name??'').match(/春季|暑期|暑假|秋季|寒假/)?.[0]?.replace('暑期','暑假');
function cartClass(rows,name) {
  const groups=new Map();
  rows.forEach((row,i)=>{
    if(row.enabled && row.course && !groups.has(row.classIndex??i))groups.set(row.classIndex??i,{row,i});
  });
  const possible=[...groups.values()].filter(({row})=>!name || cleanCourse(row.course)===cleanCourse(name));
  const term=semesterOf(name);
  const matches=possible.filter(({row})=>!term || (semesterOf(row.semester)??semesterOf(row.label)??semesterOf(row.course))===term);
  assert.ok(matches.length,'选课单内没有同学期的可用目标班级');
  if(name)assert.equal(matches.length,1,'同名班级无法唯一定位，停止结算');
  return matches[0];
}
function readCheckout() {
  const root=document.querySelector('main.order-confirm-page');
  const text=node=>node?.textContent.replace(/\s+/g,' ').trim()??'';
  const visible=el=>el?.getClientRects().length && getComputedStyle(el).visibility!=='hidden';
  const pay=root?.querySelector('.order-confirm-page__pay');
  const couponButton=[...root?.querySelectorAll('button.order-summary__action,button.order-summary__single-coupon,button.order-benefit-plan__coupon')??[]]
    .find(el=>visible(el)&&text(el.firstElementChild)==='优惠券');
  return {
    loaded:document.visibilityState!=='hidden' && !!visible(pay),
    success:!!document.querySelector('.payment-success-page') || /支付成功|付款成功/.test(document.title),
    enrollmentGuard:[...document.querySelectorAll('.bx-confirm-dialog[role="dialog"] .bx-confirm-dialog__button')]
      .some(node=>visible(node) && ['放弃缴费','前去转班','继续缴费','添加学员'].includes(text(node))),
    courses:[...root?.querySelectorAll('.order-course-card__title-row strong')??[]].map(text),
    semesters:[...root?.querySelectorAll('.order-course-card__title-row strong')??[]].map(node=>
      [...node.closest('.order-course-card').querySelectorAll('.course-lesson-row__title-group')].map(text)),
    subjectTags:[...root?.querySelectorAll('.order-course-card__title-row strong')??[]].map(node=>text(node.parentElement?.querySelector('.subject-tag'))),
    paymentText:text(pay),totalText:text(root?.querySelector('.order-summary__total-money,.order-summary__benefit-payable .order-money')),payEnabled:visible(pay)&&!pay.matches(':disabled,[aria-disabled="true"]'),
    paymentLoading:root?.querySelector('.order-pay-methods')?.getAttribute('aria-busy')==='true',
    paymentError:!!root?.querySelector('.order-pay-methods__error'),
    methods:[...root?.querySelectorAll('button.order-pay-method')??[]].filter(visible)
      .map(el=>({name:text(el.querySelector('strong')),disabled:el.matches(':disabled,[aria-disabled="true"]')})),
    method:text(root?.querySelector('.order-pay-method--active strong')),
    agreed:root?.querySelector('.order-confirm-page__agreement-input')?.checked??null,
    agreements:[...root?.querySelectorAll('.order-confirm-page__agreement-text a')??[]].filter(visible).map(text),
    hasAddress:!!root?.querySelector('.order-confirm-page__address-card,.order-confirm-page__add-address'),
    addressText:text(root?.querySelector('.order-confirm-page__address-card strong')),
    contact:text(root?.querySelector('.order-confirm-page__address-card small')),
    tuitionText:text(root?.querySelector('.order-summary__summary-money')),
    coupon:text(couponButton),couponButton,couponDisabled:!!couponButton?.disabled,
    couponPlanPending:couponButton?.closest('.order-benefit-plan')?.getAttribute('aria-checked')==='false',
  };
}

// No input, UI tree or screenshots in a payment app. The tester alone returns to 学什么.
export async function waitForUnpaidReturn({active,wait,method,bundleId,timeoutSeconds,setStage=()=>{}}) {
  await wait(async()=>{
    const current=await active();
    if (current===bundleId)return true;
    if (['com.tencent.xin','com.alipay.iphoneclient'].includes(current))throw Error('跳转到错误的支付渠道');
  },'未检测到目标支付 App，禁止重复发起订单',30000,{waitForTransition:true});
  setStage(`等待人工从${method}不付款返回学什么`);
  console.log(`\n【请人工操作】已进入${method}。请在该 App 内取消付款，手动返回学什么。脚本将等待 ${timeoutSeconds} 秒。\n`);
  await wait(async()=>await active()===appBundle,'等待人工不付款返回学什么超时',timeoutSeconds*1000,{waitForTransition:true});
}

export function createOrderConfirmation({request,mobile,now=Date.now,beginPage=()=>{},setStage,note=console.log}) {
  const web=paymentWeb(request,now);
  const {wait,evaluate,tap}=web;
  const begin=(title,expected,options={})=>beginPage(title,{timeout:90000,expected,...options});
  const read=()=>evaluate(readCheckout);
  const openOrder=async()=>{
    await web.open(`${order} .order-confirm-page__pay`);
    // Payment methods may be lazy-rendered below the initial viewport.
    // Reveal the payment surface before taking the first business snapshot.
    await web.reveal('.order-pay-methods');
    return wait(async()=>{const state=await read();return state.loaded && state.courses.length && state;},'确认订单没有课程信息');
  };
  async function withOrder(courses,run,detail) {
    let external=false;
    try {
      const state=await openOrder();
      if(detail){
        assert.deepEqual(courses,[detail.cartName],'选课单与详情课程不符');
        checkOrderIdentity(state,detail);
        return await run(state.courses);
      }
      assert.ok(sameCourseList(state,courses),'结算课程与所选班级不符');
      return await run();
    } catch (error) {
      external=error.code==='IOS_PAYMENT_HANDOFF';
      throw error;
    } finally {
      // A context cleanup error must not hide an uncertain external handoff.
      if (!external)await web.native();
    }
  }
  async function manageAndSelect(name,detail) {
    begin(detail?'选课单勾选':'选课单管理与勾选','仅勾选本次目标课段',{pageId:'cart-selection',intent:'select'});
    const selector='.shopping-cart-page__manage-entry';
    const choices=()=>evaluate(()=>[...document.querySelectorAll('main.shopping-cart-page .class-block')].flatMap((block,classIndex)=>
      [...block.querySelectorAll('.lesson-row__check')].map(el=>({
        el,classIndex,course:el.closest('.subject-card')?.querySelector('.subject-card__title-tags__name')?.textContent.trim(),
        subject:block.closest('.subject-card')?.querySelector('.subject-tag')?.textContent.trim(),
        semester:block.querySelector('.class-block__header-main > span:first-child')?.textContent.trim(),
        selected:el.getAttribute('aria-checked')==='true',enabled:!el.disabled,label:el.getAttribute('aria-label'),
      }))));
    try {
      await web.open(cart);
      let initial,index;
      if(detail){
        // Checkout is not a cart-management test. Select in normal mode.
        initial=await choices();
        const classes=new Map(initial.map(row=>[row.classIndex,row]));
        const target=targetCartRow([...classes.values()],detail);
        assert.equal(target.course,name,'待结算班级标题变化');
        const eligible=row=>row.classIndex===target.classIndex && row.enabled;
        index=initial.findIndex(row=>eligible(row) && row.selected);
        if(index<0)index=initial.findIndex(eligible);
      }else{
        await tap(selector,'管理');
        await web.unique('.shopping-cart-page__manage-delete');
        const rows=await choices();
        const {i:target,row:targetClass}=cartClass(rows,name);
        const original=rows[target].selected;
        await web.click(rows[target].el);
        await wait(async()=> (await choices())[target]?.selected===!original,'管理模式未切换班级选中状态',18000,{assertion:true});
        await tap(selector,'退出管理');
        await web.unique('.shopping-cart-page__checkout');
        initial=await choices();
        index=initial.findIndex((row,i)=>row.enabled && (row.classIndex??i)===(targetClass.classIndex??target)
          && exactCourse(row.course)===exactCourse(targetClass.course)
          && (!semesterOf(name) || semesterOf(row.semester??row.course)===semesterOf(name)));
      }
      assert.ok(index>=0 && initial[index].course,'选课单中没有可结算的目标课段');
      const signature=items=>items.map(r=>[r.classIndex,r.course,r.subject,r.semester,r.label]);
      let current=initial;
      // Clear unrelated checks before selecting the target. A quote refresh
      // can invalidate all element handles; reuse the verified fresh list.
      const indices=initial.map((_,i)=>i).filter(i=>i!==index);
      for(const i of [...indices,index]){
        if(current[i].selected===(i===index))continue;
        assert.ok(current[i].enabled,'有无法取消的其他课段，停止结算');
        await web.click(current[i].el);
        current=await wait(async()=>{
          const rows=await choices();
          assert.deepEqual(signature(rows),signature(initial),'选课单发生变化');
          return rows[i].selected===(i===index) && rows;
        },'课段勾选没有生效',18000,{assertion:true});
      }
      assert.ok(current.every((row,i)=>row.selected===(i===index)),'结算前课程选择不一致');
      const selected=[current[index].course];
      return selected;
    } finally {await web.native();}
  }
  const exerciseOptions=checkoutOptions({web,request,read,openOrder,begin,note});
  async function inspectChannels(enabled=[]) {
    const choices=enabled.map(c=>c.method).filter(name=>['微信支付','支付宝支付'].includes(name));
    begin('确认订单','核对本单可用渠道，按实际展示选择',{pageId:'order-confirmation',intent:'select',choices});
    await web.reveal('.order-pay-methods');
    return wait(async()=>{
      const state=await read();
      if(!state.loaded || state.paymentLoading)return;
      if(state.paymentError)throw Object.assign(Error('支付方式加载失败，未发起订单'),{code:'ERR_ASSERTION'});
      if(/确认报名/.test(state.paymentText) || amount(state.paymentText)===0)
        throw Object.assign(Error('当前为报名或零元订单，无法验证外部支付跳转'),{code:'IOS_TEST_BLOCKED'});
      const names=state.methods.filter(m=>!m.disabled && ['微信支付','支付宝支付'].includes(m.name)).map(m=>m.name);
      assert.equal(new Set(names).size,names.length,'支付渠道控件重复，无法唯一定位');
      return names.length && names;
    },'未找到可用的微信或支付宝渠道，未发起订单',15000,
      {target:{surface:'web',selector:'button.order-pay-method',scope:'main.order-confirm-page',group:true}});
  }
  async function selectMethods(preferred,enabled) {
    const available=await inspectChannels();
    const allowed=available.filter(name=>!enabled || enabled.some(c=>c.method===name));
    if(!allowed.length)throw Object.assign(Error('本单可用渠道未在本地启用，未发起订单'),{code:'IOS_TEST_BLOCKED'});
    const selected=allowed.includes(preferred)?preferred:allowed[0];
    note(`本单可用渠道 ${available.join('、')}，本次使用${selected}${available.length===1?'，跳过双渠道切换':''}`);
    for(const name of [...available.filter(n=>n!==selected),selected]) {
      setStage(`选择${name}`);
      await tap('.order-pay-method:not(:disabled) strong',name);
      await wait(async()=> (await read()).method===name,`未选中${name}`,18000,{assertion:true});
    }
    return selected;
  }
  async function launchUnpaid(fixture,courses,detail) {
    const method=await selectMethods(fixture.method,fixture.enabled??[fixture]);
    const {bundleId,timeoutSeconds}=fixture.enabled?.find(c=>c.method===method)??fixture;
    const {payableCents}=fixture;
    if(payableCents===undefined)note('未配置独立预期金额，本条只核对页面与待付款金额一致性。');
    setStage('勾选服务协议，复核课程、应付金额和渠道');
    const current=await read();
    assert.notEqual(current.agreed,null,'确认订单缺少服务协议勾选框');
    if(!current.agreed)await tap('.order-confirm-page__agreement-text > span','我已阅读并同意');
    const ready=await wait(async()=>{
      const s=await read();return s.loaded && s.agreed && s.method===method && s.payEnabled && s;
    },'协议、渠道或确认支付按钮状态不正确',18000,{assertion:true});
    if(detail)checkOrderIdentity(ready,detail);
    const receipt=assertReceipt(ready,courses,payableCents);
    const active=async()=> (await mobile('activeAppInfo'))?.bundleId;
    beginPage(`学什么内发起订单 · ${method}`,{pageId:'payment-handoff',phase:'handoff',intent:'manual',timeout:(timeoutSeconds+45)*1000,expected:'跳到指定渠道并由测试人员返回'});
    const submit=await web.unique(`${order} .order-confirm-page__pay:not(:disabled)`);
    const final=await read();
    if(detail)checkOrderIdentity(final,detail);
    assertReceipt(final,courses,receipt.cents);
    assert.ok(final.agreed && final.method===method && final.payEnabled,'确认支付前状态已变化');
    try {
      setStage(`在学什么点击「${final.paymentText.match(/^(立即付款|立即支付|确认支付)/)[0]}」，等待跳转${method}`);
      request.captureSnapshot?.('checkout',{channel:method,cents:receipt.cents,count:courses.length});
      if(request.createdOrder)receipt.submittedAt=Date.now();
      if(request.once)await request.once('place-order',()=>web.click(submit),{verify:true});
      else await web.click(submit);
      await web.native();
      await waitForUnpaidReturn({active,wait,method,bundleId,timeoutSeconds,setStage});
    } catch (error) {
      // A late external switch is possible even when the submit command timed out.
      throw Object.assign(Error(`支付跳转或人工返回未确认，停止本轮，禁止重复下单。${error.message}`),{code:'IOS_PAYMENT_HANDOFF'});
    }
    begin('人工返回确认订单','核对原班级和应付金额',{pageId:'returned-order',phase:'assertion'});
    const returned=await openOrder();
    if(detail)checkOrderIdentity(returned,detail);
    assertReceipt(returned,courses,receipt.cents);
    request.captureSnapshot?.('returned-order',{channel:method,cents:receipt.cents,count:courses.length});
    note(`已从${method}返回确认订单，班级和应付金额一致`);
    return receipt;
  }
  async function readState(){
    return wait(async()=>{
      const state=await read();
      if(state.paymentError || state.enrollmentGuard)throw Error('支付方式异常或报名冲突，停止下单');
      return state.loaded && !state.paymentLoading && state.payEnabled && state;
    },'确认订单尚未完成报价或支付方式未就绪',18000,{waitForTransition:true});
  }
  const review=createOrderReview({web,request,read,openOrder,amount,assertReceipt,begin});
  return {withOrder,manageAndSelect,exerciseOptions,inspectChannels,selectMethods,launchUnpaid,readState,addressRegression:exerciseOptions.addressRegression,...review};
}
