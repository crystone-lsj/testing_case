import { parentPaymentSpecialTest } from './test-accounts.mjs';
import { loadUnpaidFixture } from '../requirements/parent-payment/checkout-fixture.mjs';
import { courseToCheckout } from './course-to-checkout.mjs';

export function unpaidCase([id,title,kind],index) {
  const channel=index%2===0?'wechat':'alipay';
  return {
    id,account:parentPaymentSpecialTest,title:`${title} → 优先${channel==='wechat'?'微信':'支付宝'} → 不付款返回并核对待付款订单`,
    prepare:()=>loadUnpaidFixture(id,channel),
    async run(app,fixture) {
      const previous=await app.pendingPayment.snapshot();
      await finishUnpaid(app,fixture,previous,{kind});
    },
  };
}

async function finishUnpaid(app,fixture,previous,route) {
  const courses=await courseToCheckout(app,route,fixture);
  const order=app.orderConfirmation;
  const receipt=await order.withOrder(courses,async()=>{
    await order.exerciseOptions(fixture.address);
    return order.launchUnpaid(fixture,courses);
  });
  await app.pendingPayment.verifyNew(previous,receipt);
}

// Only the original, trusted checkout code may create an order. A navigation
// replay ends before this continuation, and the empty baseline is mandatory.
export async function fromCourseList(app,fixture,previous) {
  if(!Array.isArray(previous) || previous.length!==0)throw Error('缺少已验证的空订单前置条件');
  await app.courseSelection.waitForList();
  await finishUnpaid(app,fixture,previous,{kind:'current-list'});
}
