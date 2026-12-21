import { parentPaymentSpecialTest } from './test-accounts.mjs';
import { loadUnpaidFixture } from '../requirements/parent-payment/checkout-fixture.mjs';
import { enterCourse } from './cart-entries.mjs';

export function unpaidCase([id,title,kind],index) {
  const channel=index%2===0?'wechat':'alipay';
  return {
    id,account:parentPaymentSpecialTest,title:`${title} → 优先${channel==='wechat'?'微信':'支付宝'} → 不付款返回并核对待付款订单`,
    prepare:()=>loadUnpaidFixture(id,channel),
    agentTools:app=>paymentTools(app,{kind,title},undefined,true),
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
    ...(previous===undefined?[{action:'snapshot-unpaid',instruction:'从「我的」进入「待付款」，记录下单前订单或确认空态',expect:'pending-orders-before',run:async()=>{previous=await app.pendingPayment.snapshot({enterCourseList:route.kind==='pending-empty'});},
      summarize:()=>previous.complete===false?'incomplete-orders':(previous.rows??previous).length?'existing-orders':'empty-orders'}]:[]),
    {action:`select-${route.kind}`,expect:'course-in-cart',instruction:`从${route.title??'指定入口'}进入选课单并核对目标课程`,run:async fixture=>{name=await enterCourse(app,route,fixture);}},
    {action:'manage-cart',instruction:'核对选课单，只保留目标课程勾选',expect:'only-target-selected',run:async()=>{courses=await order.manageAndSelect(name);}},
    {action:'checkout-cart',instruction:'进入结算并核对确认订单页',expect:'order-confirmation',run:()=>app.courseSelection.checkoutCart()},
    ...(agent?[
      {action:'inspect-channels',instruction:'检查本单可用支付渠道',expect:'payment-options',requires:['checkout-cart'],run:fixture=>order.withOrder(courses,()=>order.inspectChannels(fixture.enabled)),
        summarize:names=>names.length===2?'both-channels':names[0]==='微信支付'?'wechat-only':'alipay-only'},
      {action:'exercise-options',instruction:'核对地址、优惠方案和优惠券',expect:'address-and-coupon',requires:['checkout-cart'],run:fixture=>order.withOrder(courses,()=>order.exerciseOptions(fixture.address))},
    ]:[]),
    // Final order recheck, one submission and manual return form one atomic tool.
    {action:'payment-handoff',instruction:'由脚本发起一次订单并等待人工不付款返回',expect:'same-order-after-return',barrier:true,
      requires:agent?['inspect-channels','exercise-options']:['checkout-cart'],run:async fixture=>{
        receipt=await order.withOrder(courses,async()=>{
          if(!agent)await order.exerciseOptions(fixture.address);
          return order.launchUnpaid(fixture,courses);
        });
      }},
    {action:'verify-new-unpaid',instruction:'核对新增待付款订单，匹配课程、金额和可用支付入口后立即停止',expect:'new-matching-order',barrier:true,run:()=>app.pendingPayment.verifyNew(previous,receipt)},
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
