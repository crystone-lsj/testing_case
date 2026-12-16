import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const channels={
  alipay:{method:'支付宝支付',bundleId:'com.alipay.iphoneclient'},
  wechat:{method:'微信支付',bundleId:'com.tencent.xin'},
};
export async function loadUnpaidFixture(id,channel) {
  const path=new URL('./checkout-fixture.local.json',import.meta.url);
  const config=JSON.parse(await readFile(path,'utf8').catch(()=>{throw Error('请按示例配置本地缴费测试数据。');}));
  const settings=config.payment?.[channel];
  assert.ok(channels[channel] && settings?.enabled===true,'请先在本地测试配置启用对应渠道的未付款跳转验证。');
  const timeoutSeconds=settings.timeoutSeconds??180;
  assert.ok(Number.isInteger(timeoutSeconds) && timeoutSeconds>=30 && timeoutSeconds<=300,'人工返回等待时间应为 30～300 秒。');
  const {course,payableCents}=config.entries?.[id]??{};
  assert.ok(course===undefined || typeof course==='string' && course.trim().length,'目标班级不能为空。');
  assert.ok(payableCents===undefined || Number.isSafeInteger(payableCents)&&payableCents>0,'期望金额应为正整数分。');
  return {...channels[channel],timeoutSeconds,course,payableCents,address:config.testAddress};
}
