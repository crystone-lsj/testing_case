import { cartEntries } from './cart-entries.mjs';
import { unpaidCase, fromCourseList } from './order-checkout.mjs';

export default {
  id:'parent-payment', title:'家长端缴费回归', showSingleCases:false,
  continueOnFailure:true, restartBetweenCases:true,
  continuations:{'课程列表':fromCourseList},
  cases:cartEntries.map(unpaidCase),
};
