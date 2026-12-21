// Retired branch examples exercise the existing page contracts offline only.
import assert from 'node:assert/strict';
import {expectedPayable} from '../pages/order-review.mjs';

export function validateCheckoutBranch(id,fixture) {
  assert.ok(fixture,`缺少只读结算分支夹具 ${id}`);
  const text=value=>typeof value==='string' && value.length>0 && value.trim()===value;
  const positive=value=>Number.isSafeInteger(value) && value>0;
  const unique=values=>Array.isArray(values) && values.length>0 && values.every(text) && new Set(values).size===values.length;
  if(id==='home-term-list'){
    assert.match(fixture.term,/^(春季|暑期|暑假|秋季|寒假)课$/,'需要实际显示的学期标签');
    return fixture;
  }
  if(id.startsWith('cart-')){
    const {cards,online=[],target,payableCents,upperCents}=fixture;
    assert.ok(Array.isArray(cards) && cards.length && cards.every(c=>text(c?.name) && text(c.subject) &&
      Array.isArray(c.lessons) && c.lessons.length && c.lessons.every(text)),'请填写卡片名称、展示科目和有序课段');
    const names=cards.map(card=>card.name);
    if(id==='cart-layout'){
      assert.ok(cards.length>=2 && cards.some(c=>c.lessons.length>=2),'布局专项需要多卡及至少一张含多个课段的卡片');
      return fixture;
    }
    assert.ok(unique(names),'班级名称必须唯一');
    if(id!=='cart-mixed-to-online')assert.ok(positive(payableCents),'请填写目标组独立预期应付分值');
    if(id==='cart-sections')assert.ok(cards.length===1 && positive(upperCents) && cards[0].lessons.length===2,'请配置同班上下两段及单独上段报价');
    if(id==='cart-multi-regular')assert.ok(cards.length>=2 && online.length===0,'需要至少两个普通班级');
    if(['cart-online-target','cart-single-online','cart-mixed-to-online'].includes(id)){
      assert.ok(unique(online) && online.every(name=>names.includes(name)),'请指定实际在线班级');
      if(id==='cart-single-online')assert.equal(cards.length,1,'单在线专项只能配置一个班');
      else assert.ok(online.length>=2 && names.length>online.length,'需混选普通课和两门以上在线课');
      if(id!=='cart-mixed-to-online')assert.ok(online.includes(target),'目标必须是在线班级');
    }
    return fixture;
  }
  if(id.startsWith('order-')){
    assert.ok(text(fixture.course),'需要唯一的目标课程简称');
    if(id==='order-address-cancel')assert.ok(positive(fixture.payableCents),'请提供取消前的预期应付金额');
    else if(id==='order-agreement')assert.ok(text(fixture.agreementTitle) && positive(fixture.payableCents),'请提供协议标题及预期应付金额');
    else {
      assert.ok(fixture.price,'缺少独立计价明细');
      const total=expectedPayable(fixture.price);
      if(id==='order-coupon-exact'){
        const {couponNames,targetCoupon,initialCouponCents,price}=fixture;
        assert.ok(unique(couponNames) && couponNames.length===2 && couponNames.includes(targetCoupon),'需要两张可区分的券名并指定目标券');
        assert.ok(positive(initialCouponCents) && price.coupon>0 && initialCouponCents>price.coupon && total+price.coupon>initialCouponCents,
          '默认券与目标券的抵扣及应付须可区分且为正');
      }else{
        assert.equal(fixture.needsDelivery,id==='order-price-delivery','寄送条件与专项不符');
        if(!fixture.needsDelivery)assert.equal(fixture.price.shipping,0,'无需寄送的订单不应包含运费');
      }
    }
    return fixture;
  }
  if(id.startsWith('split-')){
    const {regular,online}=fixture;
    assert.ok(Array.isArray(regular) && Array.isArray(online) && online.length>=2 &&
      (id==='split-mixed'?regular.length>=2:regular.length===0),'请准备至少两门在线课；混选需至少两门普通课，仅在线课分支不能混入普通课。');
    const names=[...regular,...online];
    assert.ok(names.every(name=>typeof name==='string' && name.length && name.trim()===name) && new Set(names).size===names.length,
      '分步结算夹具的所有班级简称必须非空且互不相同');
  }else{
    assert.ok(text(fixture.course),'请填写唯一被勾选的冲突测试班级简称');
    const hard=id==='enrollment-overlap';
    const allowed=hard?['放弃缴费','前去转班']:['继续缴费','添加学员'];
    assert.ok(unique(fixture.expectedActions) && fixture.expectedActions.every(action=>allowed.includes(action)) &&
      (!hard || fixture.expectedActions.includes('放弃缴费')),'请按实际测试数据填写完整且有效的 expectedActions');
  }
  return fixture;
}
