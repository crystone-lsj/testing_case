// Each entry resolves to a course in the cart. Do not fall back to another homepage route.
export const cartEntries = [
  ['cart-from-home','选课首页购物车','home-cart'],
  ['empty-cart-to-checkout','我的选课单','my-cart'],
  ['home-course-sample','首页课程入口抽测（金刚位或学期卡片）','sample'],
  ['short-course-list-from-home','短期班查看全部','short-list'],
  ['short-course-detail-from-home','短期班直达详情','short-detail'],
  ['pending-empty-to-checkout','待付款空态去选课','pending-empty'],
];

export async function enterCourse(app, route, fixture) {
  const course=app.courseSelection;
  switch (route.kind) {
    case 'home-cart':
    case 'my-cart':
      if(route.kind==='home-cart')await course.openCartFromHome();
      else await app.openCartFromMy();
      if(!await course.cartIsEmpty())return fixture.course;
      await course.openListFromEmptyCart();
      break;
    case 'sample': await course.openSampleList(); break;
    case 'short-list': await course.openShortCourseList(); break;
    case 'pending-empty': await course.waitForList(); break;
    case 'current-list':
    case 'short-detail': break;
    default: throw Error('未知选课入口');
  }
  const name=route.kind==='short-detail'
    ? await course.addShortCourse(fixture.course)
    : await course.addCourseFromList({course:fixture.course,subject:fixture.subject});
  await course.openCartFromDetail();
  return name;
}
