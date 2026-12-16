import { cartEntries } from './cart-entries.mjs';
import { unpaidCase } from './order-checkout.mjs';

export default {
  id:'parent-payment', title:'家长端缴费回归', showSingleCases:false,
  continueOnFailure:true, restartBetweenCases:true,
  cases:cartEntries.map(unpaidCase),
};
