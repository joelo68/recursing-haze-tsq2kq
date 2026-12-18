'use strict';
// Metadata lives in the already-read personal-target document, so strategy
// selection does not add a document read to the existing request.
function choosePersonalActivitySource({target,months}) {
 const count=target?.summarySourceCount;
 if(target?.summaryCountVersion!==1 || !Number.isSafeInteger(count) || count<0 || !Number.isSafeInteger(months) || months<1 || months>24)return 'detail';
 return count>months*2?'summary':'detail';
}
module.exports={choosePersonalActivitySource};
