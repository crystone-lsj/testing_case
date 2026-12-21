import { cartEntries } from './cart-entries.mjs';
import { unpaidCase, fromCourseList } from './order-checkout.mjs';

const unpaidCases=cartEntries.map(unpaidCase);
// Running the other cases can create unpaid orders and consume the empty-state precondition.
const emptyIndex=unpaidCases.findIndex(entry=>entry.id==='pending-empty-to-checkout');

export default {
  id:'parent-payment', title:'家长端缴费回归', showSingleCases:false,
  continueOnFailure:true, restartBetweenCases:true,
  continuations:{'课程列表':fromCourseList},
  cases:[unpaidCases[emptyIndex],...unpaidCases.filter((_,i)=>i!==emptyIndex)],
};
