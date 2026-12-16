import { parentPaymentSpecialTest } from './test-accounts.mjs';
import { loadUnpaidFixture } from '../requirements/parent-payment/checkout-fixture.mjs';
import { courseToCheckout } from './course-to-checkout.mjs';

export function unpaidCase([id,title,kind],index) {
  const channel=index%2===0?'wechat':'alipay';
  return {
    id,account:parentPaymentSpecialTest,title:`${title} → 跳转${channel==='wechat'?'微信':'支付宝'} → 不付款返回并核对待付款订单`,
    prepare:()=>loadUnpaidFixture(id,channel),
    async run(app,fixture) {
      const previous=await app.pendingPayment.snapshot();
      const courses=await courseToCheckout(app,{kind},fixture);
      const order=app.orderConfirmation;
      const receipt=await order.withOrder(courses,async()=>{
        await order.exerciseOptions(fixture.address);
        return order.launchUnpaid(fixture,courses);
      });
      await app.pendingPayment.verifyNew(previous,receipt);
    },
  };
}
