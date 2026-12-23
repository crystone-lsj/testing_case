import iosStartup from './cases/ios-startup.mjs';
import iosLogin from './cases/ios-login.mjs';
import orders from './cases/orders.mjs';
import parentPayment from './cases/parent-payment.mjs';
import checkoutBranches from './cases/checkout-branches.mjs';
import afterClassHomework from './cases/after-class-homework.mjs';

export const startupCase = iosStartup;
export const loginCase = iosLogin;

export const suites = [
  { id: 'smoke', title: '基础冒烟 · iOS 启动与登录', showSingleCases: false, cases: [iosStartup, iosLogin] },
  orders,
  parentPayment,
  checkoutBranches,
  afterClassHomework,
];

export { explorationEntry } from './cases/after-class-homework.mjs';
