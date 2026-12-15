import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const fixturePath = new URL('./checkout-fixture.local.json', import.meta.url);
const text = value => typeof value === 'string' && value.trim() === value && value.length > 0;
const names = value => Array.isArray(value) && value.length > 0 && value.every(text)
  && new Set(value).size === value.length;
const cents = value => Number.isSafeInteger(value) && value > 0;

export async function loadCheckoutFixture(scenario, { optional = false } = {}) {
  let fixture;
  try {
    fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
  } catch (error) {
    if (optional && error.code === 'ENOENT') return;
    throw new Error('请复制 checkout-fixture.example.json 为 checkout-fixture.local.json，并填写本用例的测试数据。', { cause: error });
  }
  const data = fixture?.[scenario];
  if (!data && optional) return;
  assert.ok(data, `缺少 ${scenario} 测试数据。`);
  if (scenario === 'homeCards') {
    assert.ok(names(data.cards), '首页卡片文案必须非空且唯一。');
    return data;
  }
  if (scenario === 'payment' || scenario === 'couponSelection') return data;
  assert.ok(names(data.courses), '确认订单班级简称必须非空且唯一。');
  if (scenario === 'options') {
    if (data.coupon) {
      assert.ok(text(data.coupon.name) && cents(data.coupon.discountCents), '请填写可用优惠券名称及实际抵扣分值。');
    }
    assert.ok(text(data.address?.before) && text(data.address?.choice) && data.address.before !== data.address.choice,
      '请填写两个不同的测试收货地址。');
    assert.ok(text(data.agreementPageTitle), '请填写打开协议后显示的标题。');
  }
  return data;
}

export async function loadCouponSelection() {
  const data = await loadCheckoutFixture('couponSelection', { optional: true });
  const expected = data ?? { minimumCents: 10000, defaultDiscountsCents: [1000, 5000], keepDiscountCents: 5000 };
  const { minimumCents, defaultDiscountsCents, keepDiscountCents } = expected;
  assert.ok(cents(minimumCents) && Array.isArray(defaultDiscountsCents) && defaultDiscountsCents.length === 2
    && defaultDiscountsCents.every(cents) && new Set(defaultDiscountsCents).size === 2
    && defaultDiscountsCents.includes(keepDiscountCents), '请配置两张不同金额的满减券和需要保留的优惠券。');
  return expected;
}

const channels = {
  alipay: { method: '支付宝支付', bundleId: 'com.alipay.iphoneclient' },
  wechat: { method: '微信支付', bundleId: 'com.tencent.xin' },
};

export async function loadPaymentFixture(channel) {
  const { method, bundleId } = channels[channel];
  const payment = await loadCheckoutFixture('payment', { optional: true });
  const data = payment?.[channel] ?? (payment?.method === method ? payment : undefined);
  if (!data?.enabled) return { method, bundleId, enabled: false };
  assert.equal(data.enabled, true, `${method}的 enabled 需要是 true 或 false。`);
  assert.ok(!data.bundleId || data.bundleId === bundleId, `${method}与配置的支付 App 不匹配。`);
  assert.ok(names(data.courses), `${method}的测试订单班级简称必须非空且唯一。`);
  if (data.launchOnly === true) return { ...data, method, bundleId };
  assert.ok(cents(data.payableCents), `请填写${method}测试订单的实际应付金额，单位为分。`);
  const timeoutSeconds = data.timeoutSeconds ?? 180;
  assert.ok(Number.isInteger(timeoutSeconds) && timeoutSeconds >= 30 && timeoutSeconds <= 300,
    '请填写 30 到 300 秒的支付操作等待时间。');
  return { ...data, method, bundleId, timeoutSeconds };
}
