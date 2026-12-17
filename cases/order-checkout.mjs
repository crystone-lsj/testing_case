import { parentPaymentSpecialTest } from './test-accounts.mjs';
import { loadUnpaidFixture } from '../requirements/parent-payment/checkout-fixture.mjs';
import { enterCourse } from './cart-entries.mjs';

export function unpaidCase([id,title,kind],index) {
  const channel=index%2===0?'wechat':'alipay';
  return {
    id,account:parentPaymentSpecialTest,title:`${title} → 优先${channel==='wechat'?'微信':'支付宝'} → 不付款返回并核对待付款订单`,
    prepare:()=>loadUnpaidFixture(id,channel),
    agentTools:app=>paymentTools(app,{kind},undefined,true),
    async run(app,fixture) {
      const previous=await app.pendingPayment.snapshot({enterCourseList:kind==='pending-empty'});
      await finishUnpaid(app,fixture,previous,{kind});
    },
  };
}

function paymentTools(app,route,previous,agent=false) {
  let name,courses,receipt;
  const order=app.orderConfirmation;
  return [
    ...(previous===undefined?[{action:'snapshot-unpaid',expect:'pending-orders-before',run:async()=>{previous=await app.pendingPayment.snapshot({enterCourseList:route.kind==='pending-empty'});},
      summarize:()=>previous.complete===false?'incomplete-orders':(previous.rows??previous).length?'existing-orders':'empty-orders'}]:[]),
    {action:`select-${route.kind}`,expect:'course-in-cart',run:async fixture=>{name=await enterCourse(app,route,fixture);}},
    {action:'manage-cart',expect:'only-target-selected',run:async()=>{courses=await order.manageAndSelect(name);}},
    {action:'checkout-cart',expect:'order-confirmation',run:()=>app.courseSelection.checkoutCart()},
    ...(agent?[
      {action:'inspect-channels',expect:'payment-options',requires:['checkout-cart'],run:fixture=>order.withOrder(courses,()=>order.inspectChannels(fixture.enabled)),
        summarize:names=>names.length===2?'both-channels':names[0]==='微信支付'?'wechat-only':'alipay-only'},
      {action:'exercise-options',expect:'address-and-coupon',requires:['checkout-cart'],run:fixture=>order.withOrder(courses,()=>order.exerciseOptions(fixture.address))},
    ]:[]),
    // Final order recheck, one submission and manual return form one atomic tool.
    {action:'payment-handoff',expect:'same-order-after-return',barrier:true,
      requires:agent?['inspect-channels','exercise-options']:['checkout-cart'],run:async fixture=>{
        receipt=await order.withOrder(courses,async()=>{
          if(!agent)await order.exerciseOptions(fixture.address);
          return order.launchUnpaid(fixture,courses);
        });
      }},
    {action:'verify-new-unpaid',expect:'new-matching-order',barrier:true,run:()=>app.pendingPayment.verifyNew(previous,receipt)},
  ];
}
async function finishUnpaid(app,fixture,previous,route) {
  for(const tool of paymentTools(app,route,previous))await tool.run(fixture);
}

// Only the original, trusted checkout code may create an order. A navigation
// replay ends before this continuation, and the empty baseline is mandatory.
export async function fromCourseList(app,fixture,previous) {
  if(!Array.isArray(previous) || previous.length!==0)throw Error('缺少已验证的空订单前置条件');
  await app.courseSelection.waitForList();
  await finishUnpaid(app,fixture,previous,{kind:'current-list'});
}
