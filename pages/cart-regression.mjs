import assert from 'node:assert/strict';
import {paymentWeb} from './payment-web.mjs';
import {amount,assertReceipt} from './order-confirmation.mjs';

// Appium executes this read in the active H5 page. Do not carry element IDs across navigation.
function cartState() {
  const text=node=>node?.textContent.trim()??'';
  const visible=node=>node?.getClientRects().length && getComputedStyle(node).visibility!=='hidden';
  const root=document.querySelector('main.shopping-cart-page');
  if(document.visibilityState==='hidden' || !visible(root) || root.querySelector('.shopping-cart-page__skeleton-list'))return null;
  const checkout=root.querySelector('.shopping-cart-page__checkout');
  const cards=[...root.querySelectorAll('.subject-card')].map(card=>({
    name:text(card.querySelector('.subject-card__title-tags__name')),
    subject:text(card.querySelector('.subject-tag')),
    blocks:[...card.querySelectorAll('.class-block')].map(block=>({
      term:text(block.querySelector('.class-block__header-main > span')),
      rows:[...block.querySelectorAll('.lesson-row__check')].map(button=>({
        title:text(button.closest('.lesson-row').querySelector('.course-lesson-title')),
        checked:button.getAttribute('aria-checked'),disabled:button.disabled,
      })),
    })),
  }));
  const popup=document.querySelector('.shopping-cart-checkout-split__content');
  return {
    cards,checkoutEnabled:!!visible(checkout) && !checkout.matches(':disabled,[aria-disabled="true"]'),
    checkoutDisabled:!!visible(checkout) && checkout.matches(':disabled,[aria-disabled="true"]'),
    lowerBlocked:[...document.querySelectorAll('.van-toast')].some(el=>visible(el) && text(el).includes('暂不支持单独购买【下】课程')),
    pending:root.querySelector('.shopping-cart-page__total-extra')?.getAttribute('aria-busy')==='true',
    total:text(root.querySelector('.shopping-cart-page__total-price__num')),
    popup:visible(popup)?{
      title:text(popup.querySelector('h2')),
      groups:[...popup.querySelectorAll('.checkout-order')].map(group=>({
        buttons:[...group.querySelectorAll('button')].filter(el=>visible(el) && text(el)==='去结算' && !el.disabled).length,
        cards:[...group.querySelectorAll('.checkout-order__class')].map(card=>({
          name:text(card.querySelector('.checkout-order__class-head strong')),
          subject:text(card.querySelector('.subject-tag')),
          lessons:[...card.querySelectorAll('.checkout-order__lesson')].map(row=>text(row.querySelector('.course-lesson-title'))),
        })),
      })),
    }:null,
  };
}

const compact=text=>text.normalize('NFKC').replace(/\s/g,'');
const normalized=cards=>cards.map(card=>({name:compact(card.name),subject:compact(card.subject),lessons:card.lessons.map(compact)}));
const selected=cards=>cards.map(card=>({name:card.name,subject:card.subject,
  lessons:card.blocks.flatMap(block=>block.rows.filter(row=>row.checked==='true').map(row=>{
    const title=compact(row.title);
    return title.startsWith(block.term)?title:block.term+title;
  })),
})).filter(card=>card.lessons.length);
const rows=state=>state.cards.flatMap(card=>card.blocks.flatMap(block=>block.rows));
const flags=state=>rows(state).map(row=>row.checked);
const byName=(a,b)=>a.name.localeCompare(b.name);

export function assertCartFixture(state,cards) {
  assert.ok(state?.checkoutEnabled && !state.popup,'需要已报价且可结算的初始选课单');
  assert.ok(rows(state).every(row=>row.title && row.checked===(row.disabled?'false':'true')),'默认勾选或禁用课段状态不正确');
  assert.equal(state.cards.length,cards.length,'聚合后卡片数量与测试数据不一致');
  assert.deepEqual(normalized(selected(state.cards)),normalized(cards),'选课单卡片顺序、学科、学期或已选课段不符');
}

export function assertOrderGroup(popup,expected) {
  assert.equal(popup.title,'请分步结算以下课程');
  assert.ok(popup.groups.every(group=>group.buttons===1),'分组结算按钮缺失或重复');
  assert.deepEqual(popup.groups.map(group=>normalized(group.cards).sort(byName)),
    expected.map(group=>normalized(group).sort(byName)),'分组的班级、科目、课段范围或组序错误');
}

export function createCartRegression({request,now=Date.now,setStage}) {
  const web=paymentWeb(request,now);
  const read=()=>web.evaluate(cartState);
  const ready=()=>web.wait(async()=>{
    const state=await read();
    return state && !state.pending && state.cards.length && state.checkoutEnabled && !state.popup && state;
  },'未读到可结算的固定课程数据',20000,{waitForTransition:true});
  async function withCart(fixture,run) {
    try {
      await web.open('main.shopping-cart-page');
      const before=await ready();
      assertCartFixture(before,fixture.cards);
      await run(before);
    } finally {await web.native();}
  }
  const clickCheckout=()=>web.tap('main.shopping-cart-page .shopping-cart-page__checkout:not(:disabled)','去结算');
  const waitPopup=()=>web.wait(async()=> (await read())?.popup,'未出现分步结算弹窗',18000,{waitForTransition:true});
  async function closeAndCheck(before) {
    await web.tap('.shopping-cart-checkout-split__content button[aria-label="关闭"]');
    assert.deepEqual((await ready()).cards,before.cards,'关闭分组后班级顺序或勾选状态改变');
  }
  async function toggle(state,index,expected,requireWarning=false) {
    const original=rows(state);
    const controls=await web.evaluate(()=>[...document.querySelectorAll('main.shopping-cart-page .subject-card .class-block .lesson-row__check')]);
    assert.equal(controls.length,original.length,'勾选控件数变化，停止操作');
    assert.ok(controls[index] && !original[index].disabled,'目标课段无法操作');
    await web.click(controls[index]);
    return web.wait(async()=>{
      const next=await read();
      if(!next || next.pending || flags(next).join()!==expected.join() || requireWarning && !next.lowerBlocked)return;
      const signature=s=>s.cards.map(c=>[c.name,c.subject,c.blocks.map(b=>[b.term,b.rows.map(r=>r.title)])]);
      assert.deepEqual(signature(next),signature(state),'勾选后课程或课段已变化');
      return next;
    },'课段联动或报价状态未按预期更新',15000,{assertion:true,waitForTransition:true});
  }
  async function selection(fixture) {
    return withCart(fixture,async before=>{
      setStage('验证清空勾选、上下段依赖和恢复');
      const lessons=rows(before);
      assert.ok(before.cards[0].blocks.length===1 && lessons.length===2 && lessons.every(row=>!row.disabled) &&
        lessons[0].title.includes('上') && lessons[1].title.includes('下'),'需要同一班两段可选的上下课段');
      const empty=await toggle(before,0,['false','false']);
      assert.ok(empty.checkoutDisabled && !empty.checkoutEnabled,'清空后应保留禁用的结算按钮');
      const lowerOnly=await toggle(empty,1,['false','false'],true);
      assert.ok(lowerOnly.checkoutDisabled && !lowerOnly.checkoutEnabled,'未购买上段时下段不得单独结算');
      const upper=await toggle(lowerOnly,0,['true','false']);
      assert.ok(upper.checkoutEnabled,'只选上段时无法结算');
      assert.equal(amount(`¥${upper.total}`),fixture.upperCents,'上段报价错误');
      const both=await toggle(upper,1,['true','true']);
      assert.ok(both.checkoutEnabled,'恢复全选后无法结算');
      assert.equal(amount(`¥${both.total}`),fixture.payableCents,'两段报价错误');
    });
  }
  async function mixedToOnline(fixture) {
    return withCart(fixture,async before=>{
      const regular=fixture.cards.filter(card=>!fixture.online.includes(card.name));
      const online=fixture.cards.filter(card=>fixture.online.includes(card.name)).map(card=>[card]);
      await clickCheckout();
      assertOrderGroup(await waitPopup(),[regular,...online]);
      await closeAndCheck(before);
      let state=before;
      const names=before.cards.flatMap(card=>card.blocks.flatMap(block=>block.rows.map(()=>card.name)));
      for(let i=names.length-1;i>=0;i--){
        if(fixture.online.includes(names[i]) || flags(state)[i]!=='true')continue;
        const expected=flags(state);expected[i]='false';
        state=await toggle(state,i,expected);
      }
      assert.deepEqual(normalized(selected(state.cards)),normalized(online.flat()),'取消普通课后仍有其他课程被选中');
      await clickCheckout();
      assertOrderGroup(await waitPopup(),online);
      await closeAndCheck(state);
    });
  }
  async function confirmGroup(fixture) {
    return withCart(fixture,async before=>{
      await clickCheckout();
      let target=fixture.cards;
      if(fixture.online?.length){
        const regular=fixture.cards.filter(card=>!fixture.online.includes(card.name));
        const groups=[...(regular.length?[regular]:[]),...fixture.cards.filter(card=>fixture.online.includes(card.name)).map(card=>[card])];
        const popup=await waitPopup();
        assertOrderGroup(popup,groups);
        const index=groups.findIndex(group=>group.some(card=>card.name===fixture.target));
        assert.ok(index>=0 && (groups.length===1 || index>0),'未定位到目标在线订单组');
        target=groups[index];
        const selector=`.shopping-cart-checkout-split__orders > .checkout-order:nth-child(${index+1}) button:not(:disabled)`;
        await web.tap(selector,'去结算');
      }
      setStage('核对确认订单的班级、展示科目、课段和独立预期金额');
      const actual=await web.wait(()=>web.evaluate(()=>{
        const root=document.querySelector('main.order-confirm-page');
        const text=node=>node?.textContent.trim()??'';
        const button=root?.querySelector('.order-confirm-page__pay');
        if(!button?.getClientRects().length || button.disabled || document.visibilityState==='hidden')return null;
        const cards=[...root.querySelectorAll('.order-course-card')].map(card=>({
          name:text(card.querySelector('.order-course-card__title-row strong')),subject:text(card.querySelector('.subject-tag')),
          lessons:[...card.querySelectorAll('.order-course-card__lesson')].map(row=>text(row.querySelector('.course-lesson-title'))),
        }));
        return {loaded:true,cards,courses:cards.map(c=>c.name),paymentText:text(button),
          totalText:text(root.querySelector('.order-summary__total-money,.order-summary__benefit-payable .order-money'))};
      }),'未进入有可用报价的确认订单',25000,{waitForTransition:true});
      assert.deepEqual(normalized(actual.cards).sort(byName),normalized(target).sort(byName),'确认订单班级、学科或课段与所选组不一致');
      assertReceipt(actual,target.map(card=>card.name),fixture.payableCents);
      assert.equal(amount(actual.totalText),fixture.payableCents,'确认订单合计缺失或与预期不符');
      await web.tap('main.order-confirm-page .app-nav-bar .left-area .back-btn');
      assert.deepEqual((await ready()).cards,before.cards,'从确认订单返回后选课单未恢复');
    });
  }
  return {selection,mixedToOnline,confirmGroup,inspectLayout:async fixture=>withCart(fixture,async()=>{})};
}
