const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('../node_modules/typescript');
let source;
try { source=fs.readFileSync(require('node:path').join(__dirname,'../src/generationState.ts'),'utf8'); }
catch { console.error('expected missing session-isolated generation state'); process.exit(2); }
const out={};
new Function('exports',ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(out);
const base={id:'conversation-A',title:'A',messages:[{role:'user',text:'question',sentAt:1},{role:'assistant',requestId:'req-A',text:'',streaming:true}]};
const event=(conversationId,requestId,kind,delta,error)=>({conversationId,requestId,kind,delta,error});
const first=out.applyGenerationEvent(base,'req-A',event('conversation-A','req-A','delta','hel'));
assert.equal(first.messages[1].text,'hel');
assert.equal(out.applyGenerationEvent(first,'req-old',event('conversation-A','req-old','delta','bad')),first);
assert.equal(out.applyGenerationEvent(first,'req-A',event('conversation-B','req-A','delta','bad')),first);
const next=out.applyGenerationEvent(first,'req-A',event('conversation-A','req-A','delta','lo'));
assert.equal(next.messages[1].text,'hello');
const done=out.applyGenerationEvent(next,'req-A',event('conversation-A','req-A','done'));
assert.equal(done.messages[1].streaming,false);
assert.equal(out.applyGenerationEvent(done,'req-A',event('conversation-A','req-A','delta','late')),done);
const failed=out.applyGenerationEvent(next,'req-A',event('conversation-A','req-A','error',undefined,'offline'));
assert.equal(failed.messages[1].error,'offline');
assert.equal(failed.messages[1].streaming,false);
console.log('PASS conversation and request isolation, ordered streaming deltas, completion and error');

const connecting={...base,messages:[base.messages[0],{...base.messages[1],connecting:true}]};
const connected=out.applyGenerationEvent(connecting,"req-A",event("conversation-A","req-A","connected"));
assert.equal(connected.messages[1].connecting,false);
assert.equal(connected.messages[1].streaming,true);
assert.equal(out.applyGenerationEvent(connecting,"req-A",event("conversation-B","req-A","connected")),connecting);
assert.equal(out.applyGenerationEvent(done,"req-A",event("conversation-A","req-A","connected")),done);
console.log("PASS connection transition preserves active generation and request isolation");

const stopped = out.applyGenerationEvent(next, "req-A", event("conversation-A", "req-A", "stopped"));
assert.deepEqual(stopped.messages, [base.messages[0]]);
assert.equal(out.applyGenerationEvent(stopped, "req-A", event("conversation-A", "req-A", "delta", "late")), stopped);
assert.equal(out.applyGenerationEvent(stopped, "req-A", event("conversation-A", "req-A", "done")), stopped);
assert.equal(out.applyGenerationEvent(done, "req-A", event("conversation-A", "req-A", "stopped")), done);
assert.equal(out.applyGenerationEvent(next, "req-A", event("conversation-B", "req-A", "stopped")), next);
assert.deepEqual(out.applyGenerationEvent(connecting, "req-A", event("conversation-A", "req-A", "stopped")).messages, [base.messages[0]]);
console.log("PASS stopping removes the assistant reply and ignores late events while preserving user messages");
