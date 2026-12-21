import assert from 'node:assert/strict';
import {elementKey} from './payment-web.mjs';

const literal=value=>value.includes('"') ? `concat(${value.split('"').map(s=>`"${s}"`).join(`, '"', `)})` : `"${value}"`;
const native='@visible="true" and not(ancestor::XCUIElementTypeWebView)';
const back=`//XCUIElementTypeButton[${native} and @enabled="true" and (@label="返回" or @name="返回" or @name="icon_back" or @name="icon back")]`;
const cell=`//XCUIElementTypeCell[${native}]`;
const checkbox='//XCUIElementTypeButton[@visible="true" and @enabled="true" and (contains(@name,"icon_checkbox_") or contains(@label,"icon_checkbox_"))]';

// Positive, independently prepared amounts in cents; no reliance on the UI to derive the oracle.
export function expectedPayable(price) {
  const {tuition,shipping,discount,coupon,coins}=price;
  assert.ok([tuition,shipping,discount,coupon,coins].every(value=>Number.isSafeInteger(value) && value>=0),'金额字段必须为非负整数分');
  const total=tuition+shipping-discount-coupon-coins;
  assert.ok(Number.isSafeInteger(total) && total>0,'专项需要正金额报价');
  return total;
}

export function createOrderReview({request,web,read,openOrder,amount,assertReceipt,begin}) {
  const query=value=>request('POST','/elements',{using:'xpath',value});
  const visibleTitle=async title=>(await query(`//XCUIElementTypeStaticText[${native} and (@label=${literal(title)} or @name=${literal(title)})]`)).length>0;
  async function pressNative(path) {
    const items=await query(path);
    assert.equal(items.length,1,'原生操作入口缺失或不唯一，停止操作');
    await web.click(items[0]);
  }
  const settled=(check=()=>true)=>web.wait(async()=>{
    const state=await read();
    return state.loaded && state.payEnabled && !state.paymentLoading && !state.paymentError && check(state) && state;
  },'确认订单报价或回填未就绪',18000,{waitForTransition:true,assertion:true});
  function verify(state,course,cents) {
    assertReceipt(state,[course],cents);
    assert.equal(amount(state.totalText),cents,'合计与独立预期金额不同');
    assert.equal(amount(state.paymentText),cents,'底部应付与独立预期金额不同');
  }
  async function couponRows(names) {
    const all=await query(cell+checkbox);
    if(all.length!==names.length)return;
    const rows=[];
    for(const name of names){
      const match=`[.//XCUIElementTypeStaticText[@label=${literal(name)} or @name=${literal(name)}]]`;
      const items=await query(cell+match+checkbox);
      if(items.length!==1)return;
      const id=items[0][elementKey];
      const selected=await request('GET',`/element/${id}/selected`);
      assert.equal(typeof selected,'boolean','未读到有效的优惠券选中状态');
      rows.push({name,id,selected,el:items[0]});
    }
    assert.equal(new Set(rows.map(row=>row.id)).size,names.length,'两张测试券未关联到不同控件');
    return rows;
  }
  async function exactCoupon({course,couponNames,targetCoupon,price,initialCouponCents}) {
    begin('原生指定优惠券','核对默认选择、唯一券、取消、重新进入及独立报价');
    const payable=expectedPayable(price);
    const original=await settled();
    const initialPayable=payable+price.coupon-initialCouponCents;
    verify(original,course,initialPayable);
    assert.equal(amount(original.coupon),initialCouponCents,'默认优惠券抵扣额不符');
    const title='我的优惠券';
    const checkSelection=expected=>web.wait(async()=>{
      const rows=await couponRows(couponNames);
      return rows && rows.every(row=>row.selected===expected.includes(row.name)) && rows;
    },'原生券列表的券名、数量或勾选状态不符',12000,{assertion:true,waitForTransition:true});
    async function enter(expected){
      const state=await settled();
      assert.ok(state.couponButton,'缺少优惠券入口');
      await web.click(state.couponButton);
      await web.native();
      await web.wait(()=>visibleTitle(title),'未打开原生我的优惠券页',12000,{waitForTransition:true});
      return checkSelection(expected);
    }
    async function leave(selector){
      await pressNative(selector);
      await web.wait(async()=>!await visibleTitle(title),'未离开原生选券页',12000,{waitForTransition:true});
      await openOrder();
    }
    async function selectOnlyTarget(){
      const rows=await enter(couponNames);
      await web.click(rows.find(row=>row.name!==targetCoupon).el);
      await checkSelection([targetCoupon]);
    }
    await selectOnlyTarget();
    await leave(back);
    const cancelled=await settled();
    verify(cancelled,course,initialPayable);
    assert.equal(amount(cancelled.coupon),initialCouponCents,'取消选券后原抵扣额发生改变');
    await selectOnlyTarget();
    await leave(`//XCUIElementTypeButton[${native} and @enabled="true" and (@label="使用" or @name="使用")]`);
    const applied=await settled(state=>amount(state.coupon)===price.coupon);
    verify(applied,course,payable);
    await enter([targetCoupon]);
    await leave(back);
    verify(await settled(state=>amount(state.coupon)===price.coupon),course,payable);
  }
  // Discovery checks invariants only. A supplied independent amount remains mandatory in fixed mode.
  function unchangedQuote(before,course,payableCents,discover){
    if(!discover){verify(before,course,payableCents);return payableCents;}
    const quote=assertReceipt(before,[course]);
    assert.equal(amount(before.totalText),quote.cents,'明细应付与底部报价不一致');
    assert.equal(amount(before.paymentText),quote.cents,'缺少底部报价');
    return quote.cents;
  }
  const absent=message=>Object.assign(Error(message),{code:'IOS_OPTIONAL_ABSENT'});
  async function reviewAgreement({course,agreementTitle,payableCents,discover=false}) {
    begin('服务协议','打开协议、原页返回、切换并恢复原勾选状态');
    const before=await settled();
    payableCents=unchangedQuote(before,course,payableCents,discover);
    if(discover){
      if(!before.agreements?.length && before.agreed===null)throw absent('本单未提供协议，未覆盖协议详情');
      if(before.agreements?.length>1)throw absent('本单有多份协议，需要单协议课程');
      agreementTitle='培训服务协议';
      assert.deepEqual(before.agreements,[`《${agreementTitle}》`],'单协议标题与设计要求不一致');
    }
    assert.equal(typeof before.agreed,'boolean','缺少协议勾选控件');
    await web.tap('.order-confirm-page__agreement-text a',`《${agreementTitle}》`);
    await web.native();
    await web.wait(()=>visibleTitle(agreementTitle),'未找到协议页原生标题',15000,{waitForTransition:true});
    await pressNative(back);
    await web.wait(async()=>!await visibleTitle(agreementTitle),'协议详情未关闭',10000,{waitForTransition:true});
    await openOrder();
    const restored=await settled();
    verify(restored,course,payableCents);
    assert.equal(restored.agreed,before.agreed,'查看协议不应修改原勾选状态');
    for(const expected of [!before.agreed,before.agreed]){
      await web.tap('.order-confirm-page__agreement-text > span','我已阅读并同意');
      const state=await web.wait(async()=>{const s=await read();return s.agreed===expected && s;},'协议状态未切换',8000,{assertion:true});
      verify(state,course,payableCents);
    }
  }
  async function reviewPrice({course,price,needsDelivery}) {
    begin('独立计价校验','核对课程、费用、优惠券、收货入口和应付金额');
    const state=await settled();
    verify(state,course,expectedPayable(price));
    assert.equal(amount(state.tuitionText),price.tuition,'课程费用错误');
    assert.equal(state.hasAddress,needsDelivery,'收货地址入口与课程寄送属性不符');
    if(needsDelivery)assert.ok(state.addressText,'需提供已有收货地址以核对运费后的报价');
    assert.equal(amount(state.coupon)??0,price.coupon,'优惠券金额不符');
  }
  async function cancelAddressEdit({course,payableCents,discover=false}) {
    begin('编辑地址后取消','验证地址必填和取消后原收件信息、应付不变');
    const before=await settled();
    payableCents=unchangedQuote(before,course,payableCents,discover);
    if(discover && !before.addressText && !before.contact)throw absent('本单没有已填收货地址，不自动创建地址');
    assert.ok(before.addressText && before.contact,'需要已有收货地址');
    await web.tap('.order-confirm-page__address-card');
    const edit=await web.wait(async()=>{
      const cards=await web.evaluate(()=>[...document.querySelectorAll('main.address-page article.address-card')]
        .filter(card=>card.getClientRects().length).map(card=>{
          const text=selector=>card.querySelector(selector)?.textContent??'';
          return {address:text('.address-card__region')+text('.address-card_desc'),
            contact:text('.address-card__contact-row span')+text('.address-card__contact-row span:nth-child(2)'),
            edit:card.querySelector('button.address-card__edit')};
        }));
      const compact=value=>value.replace(/\s/g,'');
      const selected=cards.filter(row=>compact(row.address)===compact(before.addressText) && compact(row.contact)===compact(before.contact));
      return selected.length===1 && selected[0].edit;
    },'未找到唯一匹配的原地址编辑入口');
    await web.click(edit);
    await web.unique('.address-form-page__save:not(:disabled)');
    const input=await web.unique('.address-form__field--address textarea');
    await request('POST',`/element/${input[elementKey]}/clear`,{});
    await web.wait(()=>web.evaluate(()=>document.querySelector('.address-form__field--address textarea')?.value==='' &&
      document.querySelector('.address-form-page__save')?.disabled),'清空详细地址后保存应禁用',8000,{assertion:true});
    await web.tap('main.address-form-page .app-nav-bar .back-btn');
    await openOrder();
    const after=await settled();
    assert.ok(after.addressText===before.addressText && after.contact===before.contact,'未保存的地址修改被错误回填');
    verify(after,course,payableCents);
  }
  async function checkCouponEntry(courses){
    let state=await read();
    if(!state.couponButton || state.couponDisabled)
      throw Object.assign(Error('本次订单无可用优惠券入口，未覆盖原生跳转'),{code:'IOS_OPTIONAL_ABSENT'});
    // An inactive coupon plan consumes the first tap to requote. Reacquire
    // the button afterwards; a zero coupon count can still open native UI.
    if(state.couponPlanPending){
      await web.click(state.couponButton);
      state=await settled(s=>s.couponButton && !s.couponDisabled && !s.couponPlanPending);
    }
    const before=assertReceipt(state,courses);
    begin('原生我的优惠券','核对原生页面，返回原订单并复核金额');
    await web.click(state.couponButton);
    await web.native();
    await web.wait(()=>visibleTitle('我的优惠券'),'未进入原生我的优惠券页',15000,{waitForTransition:true});
    await pressNative(back);
    await web.wait(async()=>!await visibleTitle('我的优惠券'),'原生优惠券页未关闭',12000,{waitForTransition:true});
    await openOrder();
    assertReceipt(await settled(),courses,before.cents);
  }
  return {checkCouponEntry,exactCoupon,reviewAgreement,reviewPrice,cancelAddressEdit};
}
