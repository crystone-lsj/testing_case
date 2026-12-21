import assert from 'node:assert/strict';
import {paymentWeb} from './payment-web.mjs';

const cart='main.shopping-cart-page';
const popup='.shopping-cart-checkout-split__content';

function readSurface() {
  const text=node=>node?.textContent.replace(/\s+/g,' ').trim()??'';
  const visible=node=>!!node?.getClientRects().length && getComputedStyle(node).visibility!=='hidden';
  const root=document.querySelector('main.shopping-cart-page');
  const dialog=document.querySelector('.shopping-cart-checkout-split__content');
  return {
    ready:visible(root) && !root.querySelector('.shopping-cart-page__skeleton-list'),
    cards:[...root?.querySelectorAll('.subject-card .class-block')??[]].map(block=>({
      name:text(block.closest('.subject-card')?.querySelector('.subject-card__title-tags__name')),
      lessons:[...block.querySelectorAll('.lesson-row__check')].map(input=>({
        checked:input.getAttribute('aria-checked'),disabled:input.disabled,label:input.getAttribute('aria-label'),
      })),
    })),
    dialog:visible(dialog)?{
      title:text(dialog.querySelector('h2')),
      groups:[...dialog.querySelectorAll('.checkout-order')].map(group=>({
        cards:[...group.querySelectorAll('.checkout-order__class')].map(item=>({
          name:text(item.querySelector('.checkout-order__class-head strong')),
          selectedLessons:item.querySelectorAll('.checkout-order__lesson').length,
        })),
        checkout:[...group.querySelectorAll('button')].filter(button=>visible(button) && text(button)==='去结算' && !button.matches(':disabled,[aria-disabled="true"]')).length,
      })),
    }:null,
  };
}

export function assertSplitSetup(cards, fixture) {
  const names=[...fixture.regular,...fixture.online];
  assert.deepEqual(cards.map(card=>card.name).sort(),names.sort(),'选课单必须仅含夹具中的唯一班级');
  const selected=cards.map(card=>({name:card.name,selectedLessons:card.lessons.filter(lesson=>lesson.checked==='true').length}));
  cards.forEach((card,i)=>{
    assert.ok(card.lessons.every(lesson=>['true','false'].includes(lesson.checked)),'未识别课段勾选状态');
    assert.ok(card.lessons.every(lesson=>!lesson.disabled || lesson.checked==='false'),'不可结算课段被选中');
    const count=selected[i].selectedLessons;
    assert.ok(count>0 && count===card.lessons.filter(lesson=>!lesson.disabled).length,'进入选课单时没有默认勾选所有可结算课段');
  });
  return [
    ...(fixture.regular.length?[selected.filter(card=>fixture.regular.includes(card.name))]:[]),
    ...selected.filter(card=>fixture.online.includes(card.name)).map(card=>[card]),
  ];
}

export async function verifySplitCheckout(request,now,fixture) {
  const web=paymentWeb(request,now);
  const read=()=>web.evaluate(readSurface);
  try {
    await web.open(cart);
    const before=await web.wait(async()=>{const state=await read();return state.ready && state.cards.length && state;},'选课单未加载固定班级');
    assert.equal(before.dialog,null,'进入选课单时不应已有分步结算弹窗');
    const expected=assertSplitSetup(before.cards,fixture);
    await web.tap(`${cart} .shopping-cart-page__checkout:not(:disabled)`,'去结算');
    const shown=await web.wait(async()=> (await read()).dialog,'未显示分步结算弹窗');
    assert.equal(shown.title,'请分步结算以下课程');
    const byName=(a,b)=>a.name.localeCompare(b.name);
    assert.deepEqual(shown.groups.map(group=>[...group.cards].sort(byName)),expected.map(group=>[...group].sort(byName)),
      '分步结算的班级、课段数量或在线组顺序不符');
    assert.ok(shown.groups.every(group=>group.checkout===1),'每个 App 订单组应有一个可用的「去结算」');
    // Verify grouping only. Never click a group's checkout or create an order.
    await web.tap(`${popup} button[aria-label="关闭"]`);
    const after=await web.wait(async()=>{const state=await read();return state.ready && !state.dialog && state;},'关闭后未回到选课单');
    assert.deepEqual(after.cards,before.cards,'关闭分步结算后选课单顺序或勾选发生变化');
  } finally {await web.native();}
}
