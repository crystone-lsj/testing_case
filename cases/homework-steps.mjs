// The state captured here belongs to one execution only. No device IDs or page data go into JSON.
export function homeworkSteps(id, { afterClassHomework: page }) {
  let learning, list, detail, target, question, camera;
  const optional = id === 'hw-02' || id === 'hw-02-entry';
  const steps = [
    { action: 'open-learning', expect: 'learning-list', run: async () => { learning = await page.openLearning(); } },
    { action: 'open-all-courses', expect: 'all-courses-list', run: async () => { list = await page.openAllCourses(learning); } },
    { action: 'open-course', expect: 'configured-course-detail', params: ['course'],
      run: async ({ course }) => { detail = await page.openCourse(list, course); } },
    { action: 'find-homework', expect: optional ? 'optional-entry' : 'required-entry', params: ['course', 'requiredExercise'],
      run: async ({ course, requiredExercise }) => {
        target = await page.findHomework(detail, optional ? 'optional' : 'required', course, optional ? '' : requiredExercise);
      } },
  ];
  if (optional) {
    steps.push({ action: 'open-exploration', expect: 'first-question-video', routes: ['web', 'native'],
      run: async ({ route }) => {
        question = await page.openExploration(target.picked, route);
        return question.route;
      } });
    if (id === 'hw-02') steps.push(
      { action: 'start-video', expect: 'player-clock', params: ['videoTimeoutSeconds'],
        run: async ({ videoTimeoutSeconds }) => { await page.startExplanation(question, videoTimeoutSeconds); } },
      { action: 'watch-video', expect: 'progressed-and-stayed-at-end', params: ['videoTimeoutSeconds'],
        run: async ({ videoTimeoutSeconds }) => { await page.playVideo({ timeoutSeconds: videoTimeoutSeconds }); } },
    );
    return steps;
  }
  steps.push(
    { action: 'open-practice', expect: 'required-page', run: async () => { question = await page.enterHomework('required', target.picked); } },
    { action: 'open-camera', expect: 'same-lesson-unsubmitted-and-shutter', params: ['requiredExercise'],
      run: async ({ requiredExercise }) => { camera = await page.openRequiredCapture(target.picked, question.state, requiredExercise || target.picked.name); } },
    { action: 'take-photo', expect: 'one-photo', barrier: true, run: () => page.takePhoto(1) },
  );
  const assertUnsubmitted = () => page.assertRequiredUnsubmitted(camera.state, camera.exercise);
  if (id === 'hw-04') steps.push(
    { action: 'cancel-photo', expect: 'discard-confirmed-and-closed', run: () => page.cancelCamera() },
    { action: 'check-cancel', expect: 'same-lesson-unsubmitted', run: assertUnsubmitted },
    { action: 'reopen-camera', expect: 'shutter', run: () => page.reopenRequiredCamera(camera.state) },
    { action: 'cancel-empty', expect: 'camera-closed', run: () => page.cancelCamera({ empty: true }) },
    { action: 'check-empty-cancel', expect: 'same-lesson-unsubmitted', run: assertUnsubmitted },
  );
  else if (id === 'hw-01') steps.push(
    { action: 'request-submit', expect: 'confirm-all-photos', run: () => page.openRequiredConfirmation() },
    { action: 'submit-once', expect: 'original-lesson-and-unrecognized-result', barrier: true, run: async () => {
      await page.confirmRequiredSubmission();
      await page.checkRequiredResult(camera.state, camera.exercise);
    } },
  );
  else throw Error('未注册的作业步骤');
  return steps;
}
