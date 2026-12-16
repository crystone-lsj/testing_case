import { setTimeout as delay } from 'node:timers/promises';

// A verified observation may also expose a reversible route to test. The
// observed value and the post-navigation check serve different purposes.
const navigation=Symbol('navigation');
export function observedRoute(value,button,destination,verify) {
  return {[navigation]:true,value,button,destination,verify};
}

// The runner can retain a failed predicate without changing its return type.
// Standalone scripts and older runners still use the same polling loop.
export function poll(request,now=Date.now,interval=350) {
  return function wait(check,message,timeout=18000) {
    const execute=async onMiss=>{
      const deadline=now()+timeout;
      do {
        const result=await check();
        if(result?.[navigation]) {
          if (!request.attempt)return result.value;
          throw Object.assign(Error(message),{code:'UI_ALTERNATE_OBSERVATION',route:result});
        }
        if(result)return result;
        const recovered=await onMiss?.();
        if(recovered?.ok)return recovered.value;
        await delay(interval);
      } while(now()<deadline);
      throw Object.assign(Error(message),{code:'UI_WAIT_TIMEOUT'});
    };
    return request.attempt?request.attempt(message,execute,check):execute();
  };
}
