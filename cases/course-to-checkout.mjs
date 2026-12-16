import { enterCourse } from './cart-entries.mjs';

export async function courseToCheckout(app,route,fixture) {
  const name=await enterCourse(app,route,fixture);
  const selected=await app.orderConfirmation.manageAndSelect(name);
  await app.courseSelection.checkoutCart();
  return selected;
}
