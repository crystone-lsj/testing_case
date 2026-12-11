import openOrders from './cases/open-orders.mjs';
import pendingOrders from './cases/pending-orders.mjs';

export const suites = [
  { id: 'smoke', title: '基础冒烟', cases: [openOrders] },
  { id: 'orders', title: '订单回归', cases: [openOrders, pendingOrders] },
];
