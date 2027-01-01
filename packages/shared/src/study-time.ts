/** SPEC-157 pure tracker and account-scoped sync coordinator. */
export const STUDY_ACTIVITIES=['video','listening','reading','review','lesson','conversation','dictionary'] as const;
export type StudyActivity=typeof STUDY_ACTIVITIES[number];
export type StudySource='web'|'ios'|'android'|'extension';
export interface StudyContext {l2:string;activity:StudyActivity;source:StudySource;level?:number|null;epoch?:number}
export interface StudyInterval extends StudyContext {level:number|null;sessionId:string;startMs:number;endMs:number;revision:number;closed:boolean;attentionOffsetsMs:number[]}
export interface StudyClock {wallMs:number;monoMs:number}
export interface StudyObservation {context:StudyContext|null;direct?:boolean;/** Actual progression sample, not expected duration. */ mediaThroughMonoMs?:number}
export type StudyResetKind='measured';
export interface StudyResetMetadata {resetEpochs?:Record<string,number>;resetCapabilities?:{measured:boolean;legacy:boolean};lastResetMs?:number}
export interface StudyResetRequest {l2:string;kind:StudyResetKind;expectedEpoch:number;requestId:string}
export interface StudyResetResponse {l2:string;kind:StudyResetKind;epoch:number;resetAtMs:number;requestId:string}
export interface StudySummary extends StudyResetMetadata {
  asOfMs:number;timeZone:string;collectionStartMs:number;
  range:{from:string;to:string;totalMs:number;byLanguage:Record<string,number>;byActivity:Partial<Record<StudyActivity,number>>;bySource:Partial<Record<StudySource,number>>;byLevel:Record<string,number>;days:{date:string;totalMs:number;byActivity:Partial<Record<StudyActivity,number>>;byLevel:Record<string,number>}[]};
  lifetime:{measuredMs:number;legacyEstimatedMs:number|null;byLanguage:Record<string,number>;byLevel:Record<string,number>};
}
export class StudyTimeDisabledError extends Error {}
export interface StudyStatus extends StudyResetMetadata {collectionStartMs:number;serverNowMs:number}
export interface StudyOutcome {index:number;sessionId?:string;status:'applied'|'duplicate'|'stale'|'conflict'|'invalid';revision?:number;endMs?:number;closed?:boolean;retryable?:boolean;reason?:string;epoch?:number;resetAtMs?:number}
export const STUDY_CHECKPOINT_MS=10_000,STUDY_SYNC_MS=60_000,STUDY_MARKER_MS=15_000,STUDY_MAX_SPAN_MS=14_400_000,STUDY_MAX_GAP_MS=15_000;
const lease=(activity:StudyActivity)=>activity==='video'?60_000:120_000;
const same=(a:StudyContext|null,b:StudyContext|null)=>a?.l2===b?.l2&&a?.activity===b?.activity&&a?.source===b?.source&&(a?.level??null)===(b?.level??null)&&(a?.epoch??0)===(b?.epoch??0);
export function canonicalStudyLevel(value:unknown):number|null{
 const n=typeof value==='string'&&value.trim()?Number(value):value;
 return typeof n==='number'&&Number.isInteger(n)&&n>=1&&n<=7?n:null;
}
export function canonicalStudyL2(code:string):string|null{
  const lower=code.trim().toLowerCase();
  const l2=['zh-hans','zh-hant','zh-cn','zh-tw'].includes(lower)?'zh':lower;
  return /^[a-z][a-z0-9-]{1,23}$/.test(l2)?l2:null;
}
const clone=(r:StudyInterval):StudyInterval=>({...r,attentionOffsetsMs:[...r.attentionOffsetsMs]});
/** A continuous activity ends at the last justified endpoint. Direct input
 * grants a finite study lease. Media proof extends only through observation. */
export class StudyTracker{
  private row:StudyInterval|null=null;
  private context:StudyContext|null=null;
  private leaseUntil=0;
  private lastClock:StudyClock|null=null;
  private utc=0;
  private lastPersistMono=0;
  private markers:number[]=[];
  constructor(private emit:(row:StudyInterval)=>void,private uuid:()=>string){}
  private start(c:StudyContext,at:number,mono:number){
    this.row={...c,level:canonicalStudyLevel(c.level),sessionId:this.uuid(),startMs:at,endMs:at,revision:0,closed:false,attentionOffsetsMs:[]};
    this.markers=[];
    this.save(mono,false);
  }
  private save(mono:number,closed:boolean){
    if(!this.row)return;
    this.row.revision++;
    this.row.closed=closed;
    this.row.attentionOffsetsMs=this.markers.filter(v=>v<this.row!.endMs-this.row!.startMs);
    this.lastPersistMono=mono;
    this.emit(clone(this.row));
  }
  private close(mono:number){if(this.row)this.save(mono,true);this.row=null;this.markers=[];}
  stop(){this.close(this.lastClock?.monoMs??0);this.context=null;this.leaseUntil=0;this.lastClock=null;}
  observe(clock:StudyClock,obs:StudyObservation){
    const mono=clock.monoMs,wall=Math.floor(clock.wallMs);
    if(!Number.isFinite(mono)||!Number.isSafeInteger(wall)){this.stop();return;}
    const prev=this.lastClock,elapsed=prev?mono-prev.monoMs:0;
    const gap=!!prev&&(elapsed<0||elapsed>STUDY_MAX_GAP_MS||Math.abs((wall-prev.wallMs)-elapsed)>5_000);
    if(gap){this.close(prev!.monoMs);this.context=null;this.leaseUntil=0;}
    const priorUtc=this.utc;
    this.utc=prev&&!gap?Math.max(this.utc,Math.floor(this.utc+elapsed)):wall;
    const now=this.utc;
    let c=obs.context;
    if(c){const l2=canonicalStudyL2(c.l2);c=l2?{...c,l2,level:canonicalStudyLevel(c.level)}:null;}
    const changed=!same(c,this.context);
    const levelOnly=changed&&!gap&&!!c&&!!this.context&&c.l2===this.context.l2&&c.activity===this.context.activity&&c.source===this.context.source&&(c.epoch??0)===(this.context.epoch??0);
    if(changed||!c){
      // A level snapshot changes attribution, not the underlying learning
      // activity. Finish the prior label up to the observed boundary using
      // the existing earned lease, and preserve its original expiry.
      const carry=levelOnly&&this.row&&this.leaseUntil>now?this.leaseUntil:0;
      if(levelOnly&&this.row){
        const end=Math.min(now,this.leaseUntil,this.row.startMs+STUDY_MAX_SPAN_MS);
        this.row.endMs=Math.max(this.row.endMs,end);
      }
      this.close(mono);this.leaseUntil=carry;this.context=c;
      if(c&&carry>now)this.start(c,now,mono);
    }
    const proof=!changed&&!gap&&c&&prev&&typeof obs.mediaThroughMonoMs==='number'&&obs.mediaThroughMonoMs>prev.monoMs&&obs.mediaThroughMonoMs<=mono
      ?Math.min(now,Math.floor(priorUtc+obs.mediaThroughMonoMs-prev.monoMs)):0;
    if(c&&!changed&&!gap&&prev&&this.row){
      const confirmed=Math.max(this.row.endMs,Math.min(now,this.leaseUntil),proof);
      if(confirmed>this.row.endMs){
        const cap=this.row.startMs+STUDY_MAX_SPAN_MS;
        this.row.endMs=Math.min(cap,confirmed);
        if(confirmed>=cap){
          this.close(mono);
          if(confirmed>cap||this.leaseUntil>cap||proof>cap){this.start(c,cap,mono);this.row!.endMs=confirmed;}
        }
      }
      if(this.row&&this.row.endMs<now&&this.leaseUntil<=now&&proof===0)this.close(mono);
    }
    if(c&&obs.direct)this.leaseUntil=now+lease(c.activity);
    if(c&&(obs.direct||proof>0||(this.row&&this.leaseUntil>now))){
      if(!this.row)this.start(c,proof>0?proof:now,mono);
      if(obs.direct&&this.row){
        const offset=Math.max(0,now-this.row.startMs),last=this.markers.at(-1);
        if(offset<STUDY_MAX_SPAN_MS&&(last===undefined||Math.floor(offset/STUDY_MARKER_MS)>Math.floor(last/STUDY_MARKER_MS)))this.markers.push(offset);
      }
      if(this.row&&mono-this.lastPersistMono>=STUDY_CHECKPOINT_MS)this.save(mono,false);
    }else if(this.row&&this.leaseUntil<=now)this.close(mono);
    this.lastClock=clock;
  }
  checkpoint(){if(this.row)this.save(this.lastClock?.monoMs??0,false);}
}
export interface StudyQueueRecord {owner:string;interval:StudyInterval;updatedAtMs:number;blocked?:boolean}
export interface StudyQueueStorage {
  list(owner:string):Promise<StudyQueueRecord[]>;
  put(record:StudyQueueRecord):Promise<void>;
  remove(owner:string,sessionId:string,revision:number):Promise<void>;
  clear(owner:string):Promise<void>;
  loadStatus?(owner:string):Promise<StudyStatus|undefined>;
  saveStatus?(owner:string,status:StudyStatus):Promise<void>;
  clearStatus?(owner:string):Promise<void>;
}
export interface StudyTransport {status(owner:string):Promise<StudyStatus>;send(owner:string,intervals:StudyInterval[]):Promise<StudyOutcome[]>;}
export interface StudySyncState {ready:boolean;pending:number;error:boolean;changedAt:number;lastResetMs?:number}
export function studyBatchSize(rows:StudyInterval[]):number{return JSON.stringify({intervals:rows}).length+128;}
export class StudyTimeCoordinator{
  private tracker:StudyTracker|null=null;
  private activeOwner:string|null=null;
  private generation=0;
  private ready=false;
  private offset=0;
  private activation=0;
  private resetEpochs:Record<string,number>=Object.create(null);
  private lastResetMs=0;
  private resetMetadataDirty=false;
  private status:StudyStatus|undefined;
  private pending=0;
  private error=false;
  private changedAt=0;
  private persistTail:Promise<void>=Promise.resolve();
  private sending=false;
  private probing=false;
  private lastSent=new Map<string,number>();
  private blocked=new Set<string>();
  private retryAt=0;
  private backoff=1000;
  private capPaused=false;
  private queueSizes=new Map<string,number>();
  private queueBytes=0;
  private statusRetryAt=0;
  private pollTimer:ReturnType<typeof setTimeout>|undefined;
  constructor(private storage:StudyQueueStorage,private transport:StudyTransport,private clock:()=>StudyClock,
    private uuid:()=>string,private currentOwner:()=>string|null,private networkAllowed:()=>boolean,private onState:(s:StudySyncState)=>void){}
  private state(){this.onState({ready:this.ready,pending:this.pending,error:this.error,changedAt:this.changedAt,lastResetMs:this.lastResetMs});}
  get owner(){return this.activeOwner;}
  get isReady(){return this.ready;}
  private matches(owner:string,g:number){return this.activeOwner===owner&&this.currentOwner()===owner&&this.generation===g;}
  async setOwner(owner:string|null){
    if(owner===this.activeOwner){if(owner&&!this.ready)void this.ensureReady();return;}
    const old=this.activeOwner;
    this.tracker?.stop();this.generation++;
    this.activeOwner=owner;this.tracker=null;this.ready=false;this.activation=0;this.offset=0;this.resetEpochs=Object.create(null);this.lastResetMs=0;this.resetMetadataDirty=false;this.status=undefined;
    this.pending=0;this.error=false;this.lastSent.clear();this.blocked.clear();this.capPaused=false;this.queueSizes.clear();this.queueBytes=0;
    this.retryAt=0;this.statusRetryAt=0;this.backoff=1000;
    if(this.pollTimer){clearTimeout(this.pollTimer);this.pollTimer=undefined;}
    this.state();
    const g=this.generation;
    await this.persistTail.catch(()=>undefined);
    if(old&&this.activeOwner!==old)await this.storage.clear(old).catch(()=>undefined);
    if(!owner||!this.matches(owner,g))return;
    await this.ensureReady();
  }
  private async ensureReady(){
    const owner=this.activeOwner,g=this.generation,wall=this.clock().wallMs;
    if(!owner||this.ready||this.probing||this.currentOwner()!==owner||wall<this.statusRetryAt)return;
    this.probing=true;
    try{
      const before=this.clock().wallMs;
      const network=this.networkAllowed();
      let status:StudyStatus|undefined;let verified=false;
      if(network){try{status=await this.transport.status(owner);verified=true;}
        catch(e){if(e instanceof StudyTimeDisabledError){await this.storage.clearStatus?.(owner);throw e;}}}
      if(!status)status=await this.storage.loadStatus?.(owner);
      const after=this.clock().wallMs;
      if(!status)throw Error('status');
      if(!this.matches(owner,g))return;
      if(!Number.isSafeInteger(status.collectionStartMs)||!Number.isSafeInteger(status.serverNowMs))throw Error('status');
      this.activation=status.collectionStartMs;
      this.status=status;
      this.mergeResetMetadata(status);
      if(verified)await this.storage.saveStatus?.(owner,{...status,resetEpochs:this.resetEpochs,lastResetMs:this.lastResetMs});
      const offset=verified?status.serverNowMs-Math.floor((before+after)/2):0;
      this.offset=after-before>=0&&after-before<=5_000&&Math.abs(offset)<=300_000?offset:0;
      const records=await this.storage.list(owner);
      if(!this.matches(owner,g))return;
      this.queueSizes.clear();this.queueBytes=0;
      for(const r of records){
        if((r.interval.epoch??0)<this.epoch(r.interval.l2)){
          await this.storage.remove(owner,r.interval.sessionId,Number.MAX_SAFE_INTEGER);
          continue;
        }
        const size=JSON.stringify(r).length;this.queueSizes.set(r.interval.sessionId,size);this.queueBytes+=size;
        if(!this.matches(owner,g))return;
        if(r.blocked)this.blocked.add(r.interval.sessionId);
        if(after-r.updatedAtMs>120_000&&!r.interval.closed&&!r.blocked){
          const row={...r.interval,closed:true,revision:r.interval.revision+1};
          if(row.endMs>row.startMs)await this.storage.put({owner,interval:row,updatedAtMs:after});
          else await this.storage.remove(owner,row.sessionId,r.interval.revision);
        }
      }
      if(!this.matches(owner,g))return;
      this.capPaused=this.queueSizes.size>=10_000||this.queueBytes>=32*1024*1024;
      this.ready=true;this.pending=records.filter(r=>r.interval.endMs>r.interval.startMs&&(r.interval.epoch??0)>=this.epoch(r.interval.l2)).length;
      this.error=this.capPaused||this.blocked.size>0;
      this.tracker=new StudyTracker(row=>this.persist(owner,g,row),this.uuid);
      this.state();void this.flush();
    }catch{if(this.matches(owner,g)){this.statusRetryAt=wall+60_000;this.state();}}
    finally{this.probing=false;}
  }
  private persist(owner:string,g:number,row:StudyInterval){
    this.persistTail=this.persistTail.catch(()=>undefined).then(async()=>{
      if(this.generation===g&&(row.startMs<this.activation||(row.epoch??0)<this.epoch(row.l2)))return;
      if(row.closed&&row.endMs<=row.startMs){await this.storage.remove(owner,row.sessionId,row.revision);if(this.matches(owner,g)){this.queueBytes-=this.queueSizes.get(row.sessionId)??0;this.queueSizes.delete(row.sessionId);}return;}
      const record={owner,interval:row,updatedAtMs:this.clock().wallMs},size=JSON.stringify(record).length;
      if(this.matches(owner,g)){
        const oldSize=this.queueSizes.get(row.sessionId);
        if(oldSize===undefined&&(this.queueSizes.size>=10_000||this.queueBytes+size>=32*1024*1024)){
          this.error=true;this.capPaused=true;this.tracker?.stop();this.state();return;
        }
        this.queueBytes+=size-(oldSize??0);this.queueSizes.set(row.sessionId,size);
      }
      await this.storage.put(record);
      if(!this.matches(owner,g))return;
      this.pending=Math.max(1,this.pending);this.state();
    }).catch(()=>{if(this.matches(owner,g)){this.error=true;this.capPaused=true;this.state();}});
    if(row.closed)this.scheduleFlush(3000);
  }
  private epoch(l2:string){const key=canonicalStudyL2(l2)??l2;return Object.prototype.hasOwnProperty.call(this.resetEpochs,key)?this.resetEpochs[key]!:0;}
  private mergeResetMetadata(meta:StudyResetMetadata){
    let changed=false;
    for(const [l2,epoch] of Object.entries(meta.resetEpochs??{})){
      if(canonicalStudyL2(l2)===l2&&Number.isSafeInteger(epoch)&&epoch>this.epoch(l2)){
        this.resetEpochs={...this.resetEpochs,[l2]:epoch};changed=true;
      }
    }
    if(Number.isSafeInteger(meta.lastResetMs)&&meta.lastResetMs!>this.lastResetMs){this.lastResetMs=meta.lastResetMs!;changed=true;}
    return changed;
  }
  /** Never relabel a queued UUID. Authoritative epoch changes fence old local
   * writes immediately, then remove only obsolete rows of this owner. */
  async acceptResetMetadata(owner:string,meta:StudyResetMetadata){
    const g=this.generation;
    if(!this.matches(owner,g))return;
    const changed=this.mergeResetMetadata(meta);
    if(!changed&&!this.resetMetadataDirty)return;
    if(changed){this.changedAt=Math.max(this.changedAt+1,this.clock().wallMs);this.state();}
    this.resetMetadataDirty=true;
    // Order local tombstone persistence and old-row cleanup against checkpoint
    // writes, including a reset discovered while a network batch is in flight.
    const task=this.persistTail.catch(()=>undefined).then(async()=>{
      if(!this.matches(owner,g))return;
      this.resetMetadataDirty=true;
      if(this.status){
        this.status={...this.status,resetEpochs:this.resetEpochs,lastResetMs:this.lastResetMs};
        await this.storage.saveStatus?.(owner,this.status);
      }
      if(!this.matches(owner,g))return;
      const rows=await this.pruneResetQueue(owner,g);
      if(!this.matches(owner,g))return;
      this.pending=rows.filter(r=>r.interval.endMs>r.interval.startMs&&(this.lastSent.get(r.interval.sessionId)??0)<r.interval.revision).length;
      this.error=this.capPaused||this.blocked.size>0;
      this.resetMetadataDirty=false;this.state();
    });
    this.persistTail=task;
    await task;
  }
  private async pruneResetQueue(owner:string,g:number){
    const rows=await this.storage.list(owner),keep:StudyQueueRecord[]=[];
    for(const record of rows){
      if(!this.matches(owner,g))return [];
      const row=record.interval;
      if((row.epoch??0)<this.epoch(row.l2)){
        await this.storage.remove(owner,row.sessionId,Number.MAX_SAFE_INTEGER);
        this.lastSent.delete(row.sessionId);this.blocked.delete(row.sessionId);
        this.queueBytes-=this.queueSizes.get(row.sessionId)??0;this.queueSizes.delete(row.sessionId);
      }else keep.push(record);
    }
    return keep;
  }
  private scheduleFlush(delay:number){
    if(this.pollTimer)return;
    this.pollTimer=setTimeout(()=>{this.pollTimer=undefined;void this.flush();},delay);
  }
  observe(obs:StudyObservation){
    if(!this.ready){void this.ensureReady();return;}
    if(!this.activeOwner||this.activeOwner!==this.currentOwner()||this.capPaused||!this.tracker)return;
    const clock=this.clock();
    if(clock.wallMs+this.offset<this.activation)return;
    const context=obs.context;
    const epoch=context?this.epoch(context.l2):0;
    this.tracker.observe({...clock,wallMs:clock.wallMs+this.offset},context?{...obs,context:{...context,...(epoch?{epoch}:{})}}:obs);
  }
  checkpoint(){this.tracker?.checkpoint();this.scheduleFlush(1000);}
  stopActivity(){this.tracker?.stop();this.scheduleFlush(1000);}
  async flush(){
    const owner=this.activeOwner,g=this.generation;
    if(!owner||!this.matches(owner,g)||!this.networkAllowed()||this.sending||this.clock().wallMs<this.retryAt)return;
    if(!this.ready){await this.ensureReady();return;}
    this.sending=true;
    try{
      await this.persistTail;if(!this.matches(owner,g))return;
      const rows=await this.pruneResetQueue(owner,g);if(!this.matches(owner,g))return;
      let bytes=0;for(const r of rows)bytes+=JSON.stringify(r).length;
      if(rows.length>=10_000||bytes>=32*1024*1024){this.capPaused=true;this.error=true;this.tracker?.stop();}
      const dirty=rows.filter(r=>(r.interval.epoch??0)>=this.epoch(r.interval.l2)&&!r.blocked&&!this.blocked.has(r.interval.sessionId)&&r.interval.endMs>r.interval.startMs&&(this.lastSent.get(r.interval.sessionId)??0)<r.interval.revision);
      let progressed=false;
      for(let index=0;index<dirty.length;){
        if(!this.matches(owner,g)||!this.networkAllowed())break;
        const group:StudyQueueRecord[]=[];
        while(index<dirty.length&&group.length<100){
          const r=dirty[index]!;
          if(group.length&&studyBatchSize([...group,r].map(x=>x.interval))>256*1024)break;
          group.push(r);index++;
        }
        const outcomes=await this.transport.send(owner,group.map(r=>r.interval));if(!this.matches(owner,g))return;
        const byIndex=new Map(outcomes.map(o=>[o.index,o]));let retry=false;
        for(let i=0;i<group.length;i++){
          const r=group[i]!,row=r.interval,o=byIndex.get(i);
          if(!o){retry=true;continue;}
          if(o.status==='invalid'&&o.reason==='reset_epoch'&&o.sessionId===row.sessionId&&Number.isSafeInteger(o.epoch)&&o.epoch!>(row.epoch??0)){
            await this.acceptResetMetadata(owner,{resetEpochs:{[row.l2]:o.epoch!},lastResetMs:o.resetAtMs});
            if(!this.matches(owner,g))return;
            await this.storage.remove(owner,row.sessionId,Number.MAX_SAFE_INTEGER);
            this.lastSent.delete(row.sessionId);this.blocked.delete(row.sessionId);progressed=true;
          }else if((row.epoch??0)<this.epoch(row.l2)){
            // An independently confirmed reset may have raced this older
            // acknowledgement; never re-persist a stale blocked snapshot.
            await this.storage.remove(owner,row.sessionId,Number.MAX_SAFE_INTEGER);
            this.lastSent.delete(row.sessionId);this.blocked.delete(row.sessionId);
          }else if(['applied','duplicate','stale'].includes(o.status)&&o.sessionId===row.sessionId&&typeof o.revision==='number'&&o.revision>=row.revision){
            this.lastSent.set(row.sessionId,o.revision);
            if(row.closed&&o.closed){await this.storage.remove(owner,row.sessionId,row.revision);this.lastSent.delete(row.sessionId);}
            progressed=true;
          }else if(o.retryable){retry=true;}
          else{this.blocked.add(row.sessionId);await this.storage.put({...r,blocked:true});this.error=true;}
        }
        if(retry)throw Error('retryable');
      }
      if(!this.matches(owner,g))return;
      const remaining=await this.pruneResetQueue(owner,g);if(!this.matches(owner,g))return;
      this.queueSizes.clear();this.queueBytes=0;for(const r of remaining){const size=JSON.stringify(r).length;this.queueSizes.set(r.interval.sessionId,size);this.queueBytes+=size;}
      this.pending=remaining.filter(r=>r.interval.endMs>r.interval.startMs&&(this.lastSent.get(r.interval.sessionId)??0)<r.interval.revision).length;
      if(this.capPaused&&remaining.length<10_000&&this.queueBytes<32*1024*1024)this.capPaused=false;
      this.error=this.capPaused||this.blocked.size>0;this.retryAt=0;this.backoff=1000;
      if(progressed)this.changedAt=this.clock().wallMs;
      this.state();
    }catch(e){if(this.matches(owner,g)){if(e instanceof StudyTimeDisabledError){this.tracker?.stop();this.ready=false;this.statusRetryAt=this.clock().wallMs+60_000;await this.storage.clearStatus?.(owner).catch(()=>undefined);}
      this.retryAt=this.clock().wallMs+this.backoff;this.backoff=Math.min(60_000,this.backoff*2);this.error=true;this.state();}}
    finally{this.sending=false;}
  }
}
function localDateString(d:Date){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
export function studyWeekRange(now=new Date()):{from:string;to:string;today:string;tz:string}{
  const monday=new Date(now.getFullYear(),now.getMonth(),now.getDate()-((now.getDay()+6)%7));
  const tomorrow=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
  return {from:localDateString(monday),to:localDateString(tomorrow),today:localDateString(now),tz:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'};
}
export function studySummaryQuery(l2:string,now=new Date()){
  const r=studyWeekRange(now);
  return `/study-time/summary?from=${r.from}&to=${r.to}&tz=${encodeURIComponent(r.tz)}&l2=${encodeURIComponent(canonicalStudyL2(l2)||l2)}`;
}

/** Device-side primary study surface and evidence adapter. The platform owns
 * eligibility (route/content, active document/focus and current account). */
export class StudySurfaceRuntime {
  private surface:{key:object;context:StudyContext;entry:boolean}|null=null;
  private lastMedia:{key:object;position:number;mono:number;playing:boolean}|null=null;
  private mediaThrough=0;
  private listening:{key:object;l2:string;active:boolean}|null=null;
  private audio:{key:object;position:number;mono:number;playing:boolean;through:number}|null=null;
  private visible=true;
  constructor(private coordinator:StudyTimeCoordinator,private clock:()=>StudyClock){}
  setVisible(visible:boolean){
    if(this.visible===visible)return;
    this.visible=visible;
    this.mediaThrough=0;this.lastMedia=null;this.audio=null;
    if(!visible)this.coordinator.stopActivity();
    // Focus alone after a non-study gap must not restart a lease.
    if(this.surface)this.surface.entry=false;
  }
  enter(key:object,context:StudyContext,entry=true){
    if(this.surface?.key===key&&same(this.surface.context,context))return;
    this.coordinator.stopActivity();
    this.surface={key,context,entry};this.lastMedia=null;this.audio=null;this.mediaThrough=0;
    this.tick();
  }
  leave(key:object){
    if(this.surface?.key!==key)return;
    this.surface=null;this.lastMedia=null;this.audio=null;this.mediaThrough=0;this.coordinator.stopActivity();
  }
  /** A sampled media playhead can never convert a seek or stall into time.
   * Use seconds, not media duration. Clock is monotonic and app-local. */
  media(key:object,position:number,playing:boolean){
    if(this.surface?.key!==key||!this.visible||!Number.isFinite(position))return;
    const mono=this.clock().monoMs,prev=this.lastMedia;
    if(playing&&prev?.key===key&&prev.playing&&mono>prev.mono&&mono-prev.mono<=STUDY_MAX_GAP_MS){
      const increment=position-prev.position;
      if(increment>0&&increment<=(mono-prev.mono)/1000*4+0.6)this.mediaThrough=mono;
    }else if(!playing)this.mediaThrough=0;
    this.lastMedia={key,position,mono,playing};
  }
  /** Only connect this to the real continuous-reading controller, not the
   * presence of an audio bar or a dictionary pronunciation preview. */
  listen(key:object,l2:string,active:boolean){
    if(active)this.listening={key,l2,active};
    else if(this.listening?.key===key)this.listening=null;
  }
  audioSample(key:object,position:number,playing:boolean){
    if(!playing){if(this.audio?.key===key)this.audio=null;return;}
    if(!this.visible||!this.surface||!Number.isFinite(position))return;
    const mono=this.clock().monoMs,prev=this.audio;
    const advance=prev?.key===key&&prev.playing&&mono>prev.mono&&mono-prev.mono<=STUDY_MAX_GAP_MS&&position>prev.position&&position-prev.position<=(mono-prev.mono)/1000*4+0.6;
    this.audio={key,position,mono,playing,through:advance?mono:prev?.key===key?prev.through:0};
  }
  get activeL2(){return this.surface?.context.l2??null;}
  setLevel(l2:string,level:unknown){if(this.surface?.context.l2===l2)this.surface.context={...this.surface.context,level:canonicalStudyLevel(level)};}
  /** A paired receiver cannot claim attention on a different active page. */
  reviewInteraction(key: object, pause = false) {
    if (!this.visible || this.surface?.key !== key || this.surface.context.activity !== 'review') return;
    if (pause) {
      this.surface.entry = false;
      this.mediaThrough = 0;
      this.lastMedia = null;
      this.coordinator.stopActivity();
    } else this.direct();
  }
  direct(){this.tick(true);}
  tick(direct=false){
    const s=this.surface;if(!s||!this.visible)return;
    let context=s.context,proof=this.mediaThrough;
    if(this.listening?.active&&canonicalStudyL2(this.listening.l2)===canonicalStudyL2(s.context.l2)){
      context={...context,activity:'listening'};proof=this.clock().monoMs;
    }else if(this.audio?.through&&this.clock().monoMs-this.audio.through<2500){
      context={...context,activity:'listening'};proof=this.audio.through;
    }
    // Repeated ticks never renew the direct lease. The one deliberate entry
    // can be consumed once recording is actually enabled.
    const entry=s.entry;
    if(this.coordinator.isReady)s.entry=false;
    this.coordinator.observe({context,direct:direct||entry,mediaThroughMonoMs:proof||undefined});
  }
  stop(){this.surface=null;this.listening=null;this.audio=null;this.lastMedia=null;this.mediaThrough=0;this.coordinator.stopActivity();}
}
