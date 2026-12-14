import { parentPaymentSpecialTest } from './test-accounts.mjs';
import assert from 'node:assert/strict';
import { loadCheckoutFixture, loadCouponSelection, loadPaymentFixture } from '../requirements/parent-payment/checkout-fixture.mjs';

const account = parentPaymentSpecialTest;

async function fromCart(app, courses, run) {
  await app.openCartFromMy();
  await app.courseSelection.checkoutCart();
  await app.orderConfirmation.withOrder(courses, () => run(app.orderConfirmation));
}

async function applyOptions(order, fixture) {
  if (fixture.coupon) await order.selectCoupon(fixture.coupon);
  await order.selectAddress(fixture.address);
  await order.checkAgreement(fixture.agreementPageTitle);
}

export const checkoutOptions = {
  id: 'order-checkout-options',
  account,
  title: '确认订单选择收货地址和服务协议',
  prepare: () => loadCheckoutFixture('options'),
  async run(app, fixture) {
    await fromCart(app, fixture.courses, order => applyOptions(order, fixture));
  },
};

export const checkoutMissingAddress = {
  id: 'order-checkout-missing-address',
  account,
  title: '确认订单无地址时打开新增地址并校验必填项',
  prepare: () => loadCheckoutFixture('missingAddress'),
  async run(app, fixture) {
    await fromCart(app, fixture.courses, order => order.checkMissingAddress());
  },
};

export const checkoutCoupons = {
  id: 'order-checkout-single-coupon',
  account,
  title: '两张优惠券默认勾选后只使用一张',
  prepare: loadCouponSelection,
  async run(app, fixture) {
    await fromCart(app, undefined, order => order.chooseOnlyCoupon(fixture));
  },
};

function checkoutPayment(channel, title) {
  return {
    id: `order-checkout-${channel}`,
    account,
    title,
    async prepare() {
      const fixture = await loadPaymentFixture(channel);
      const options = fixture.enabled && fixture.applyOptions ? await loadCheckoutFixture('options') : null;
      if (options) {
        assert.deepEqual([...options.courses].sort(), [...fixture.courses].sort(),
          '支付和确认订单选项必须使用同一批测试班级。');
      }
      return { fixture, options };
    },
    async run(app, { fixture, options }) {
      await app.openCartFromMy();
      if (fixture.enabled) await app.orderConfirmation.selectPaymentCourses(fixture.courses);
      await app.courseSelection.checkoutCart();
      await app.orderConfirmation.withOrder(fixture.courses, async () => {
        const order = app.orderConfirmation;
        if (fixture.enabled) {
          if (options) await applyOptions(order, options);
          await order.launchPayment(fixture);
        } else {
          await order.selectPaymentMethod(fixture.method);
          console.log(`已验证${fixture.method}渠道选择。`);
        }
      });
    },
  };
}

export const checkoutAlipay = checkoutPayment('alipay', '验证确认订单的支付宝支付入口');
export const checkoutWechat = checkoutPayment('wechat', '验证确认订单的微信支付入口');
