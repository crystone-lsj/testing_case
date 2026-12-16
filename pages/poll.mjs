import { setTimeout as delay } from 'node:timers/promises';

// The runner can retain a failed predicate without changing its return type.
// Standalone scripts and older runners still use the same polling loop.
export function poll(request,now=Date.now,interval=350) {
  return function wait(check,message,timeout=18000,{assertion=false,target}={}) {
    const execute=async onMiss=>{
      const deadline=now()+timeout;
      do {
        const result=await check();
        if(result?.status==='MATCHED')return request.observe && !assertion?result:result.value;
        if(result?.status==='MISMATCHED')throw Object.assign(Error(message),{code:assertion?'ERR_ASSERTION':'UI_MISMATCH'});
        if(result && result.status!=='UNKNOWN')return result;
        const recovered=await onMiss?.();
        if(recovered?.ok)return recovered.value;
        await delay(interval);
      } while(now()<deadline);
      throw Object.assign(Error(message),{code:assertion?'ERR_ASSERTION':'UI_WAIT_TIMEOUT'});
    };
    return request.attempt && !assertion?request.attempt(message,execute,check,target):execute();
  };
}
