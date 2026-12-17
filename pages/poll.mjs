import { setTimeout as delay } from 'node:timers/promises';

// The runner can retain a failed predicate without changing its return type.
// Standalone scripts and older runners still use the same polling loop.
export function poll(request,now=Date.now,interval=350) {
  return function wait(check,message,timeout=18000,{assertion=false,target,waitForTransition=false,localReview=false,feedback=false}={}) {
    const twice=!waitForTransition && request.checkTwice?.();
    const matches=result=>!!result && !['UNKNOWN','MISMATCHED'].includes(result.status);
    const unwrap=result=>result?.status==='MATCHED' && (!request.observe || assertion)?result.value:result;
    const failure=result=>Object.assign(Error(message),{code:feedback?'OPERATION_FEEDBACK':assertion?'ERR_ASSERTION':result?.status==='MISMATCHED'?'UI_MISMATCH':'UI_WAIT_TIMEOUT'});
    const execute=async onMiss=>{
      if(twice){
        // A round can include viewport search. Dismissing a notice invalidates
        // the previous observation; start a fresh pair against the original goal.
        let handled=0;
        for(let round=1;round<=2;round++){
          let result;
          try{
            result=round===1 && !handled ? await check() : await request.confirmPage(check);
          }catch(error){
            if(round===2)request.confirmedFailure(error);
            throw error;
          }
          if(matches(result)){
            if(round===2 || handled)request.reviewResult?.(true,round);
            return unwrap(result);
          }
          const local=await onMiss?.({round,allowDialog:handled<2});
          if(local?.ok){request.reviewResult?.(true,round);return local.value;}
          if(local?.interaction){handled++;round=0;continue;}
          if(round===2){
            request.reviewResult?.(false);
            throw request.confirmedFailure(failure(result));
          }
        }
      }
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
    return request.attempt && !localReview && (!assertion || twice)?request.attempt(message,execute,check,target):execute();
  };
}
