import { cartFromHome, shortCourseListFromHome, shortCourseDetailFromHome, emptyCartToCheckout, emptyPendingToCheckout } from './cart-entries.mjs';
import courseToCheckout from './course-to-checkout.mjs';
import { checkoutOptions, checkoutMissingAddress, checkoutCoupons, checkoutAlipay, checkoutWechat } from './order-checkout.mjs';

export default {
  id: 'parent-payment',
  title: '家长端缴费回归',
  showSingleCases: false,
  continueOnFailure: true,
  restartBetweenCases: true,
  cases: [
    shortCourseListFromHome,
    shortCourseDetailFromHome,
    cartFromHome,
    emptyCartToCheckout,
    emptyPendingToCheckout,
    courseToCheckout,
    checkoutCoupons,
    checkoutOptions,
    checkoutMissingAddress,
    checkoutAlipay,
    checkoutWechat,
  ],
};
