/** SPEC-157 pure tracker and account-scoped sync coordinator. */
export const STUDY_ACTIVITIES=['video','listening','reading','review','lesson','conversation','dictionary'] as const;
export type StudyActivity=typeof STUDY_ACTIVITIES[number];
export type StudySource='web'|'ios'|'android'|'extension';
export interface StudyContext {l2:string;activity:StudyActivity;source:StudySource}
export interface StudyInterval extends StudyContext {sessionId:string;startMs:number;endMs:number;revision:number;closed:boolean;attentionOffsetsMs:number[]}
export interface StudyClock {wallMs:number;monoMs:number}
export interface StudyObservation {context:StudyContext|null;direct?:boolean;/** Actual progression sample, not expected duration. */ mediaThroughMonoMs?:number}
export interface StudySummary {
  asOfMs:number;timeZone:string;collectionStartMs:number;
  range:{from:string;to:string;totalMs:number;byLanguage:Record<string,number>;byActivity:Partial<Record<StudyActivity,number>>;bySource:Partial<Record<StudySource,number>>;days:{date:string;totalMs:number;byActivity:Partial<Record<StudyActivity,number>>}[]};
  lifetime:{measuredMs:number;legacyEstimatedMs:number|null;byLanguage:Record<string,number>};
}
export interface StudyStatus {collectionStartMs:number;serverNowMs:number}
export interface StudyOutcome {index:number;sessionId?:string;status:'applied'|'duplicate'|'stale'|'conflict'|'invalid';revision?:number;endMs?:number;closed?:boolean;retryable?:boolean;reason?:string}
export const STUDY_CHECKPOINT_MS=10_000,STUDY_SYNC_MS=60_000,STUDY_MARKER_MS=15_000,STUDY_MAX_SPAN_MS=14_400_000,STUDY_MAX_GAP_MS=15_000;
const lease=(activity:StudyActivity)=>activity==='video'?60_000:120_000;
const same=(a:StudyContext|null,b:StudyContext|null)=>a?.l2===b?.l2&&a?.activity===b?.activity&&a?.source===b?.source;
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
    this.row={...c,sessionId:this.uuid(),startMs:at,endMs:at,revision:0,closed:false,attentionOffsetsMs:[]};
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
    if(c){const l2=canonicalStudyL2(c.l2);c=l2?{...c,l2}:null;}
    const changed=!same(c,this.context);
    if(changed||!c){this.close(mono);this.leaseUntil=0;this.context=c;}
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
}
export interface StudyTransport {status(owner:string):Promise<StudyStatus>;send(owner:string,intervals:StudyInterval[]):Promise<StudyOutcome[]>;}
export interface StudySyncState {ready:boolean;pending:number;error:boolean;changedAt:number}
export function studyBatchSize(rows:StudyInterval[]):number{return JSON.stringify({intervals:rows}).length+128;}
export class StudyTimeCoordinator{
  private tracker:StudyTracker|null=null;
  private activeOwner:string|null=null;
  private generation=0;
  private ready=false;
  private offset=0;
  private activation=0;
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
  private statusRetryAt=0;
  private pollTimer:ReturnType<typeof setTimeout>|undefined;
  constructor(private storage:StudyQueueStorage,private transport:StudyTransport,private clock:()=>StudyClock,
    private uuid:()=>string,private currentOwner:()=>string|null,private networkAllowed:()=>boolean,private onState:(s:StudySyncState)=>void){}
  private state(){this.onState({ready:this.ready,pending:this.pending,error:this.error,changedAt:this.changedAt});}
  get owner(){return this.activeOwner;}
  private matches(owner:string,g:number){return this.activeOwner===owner&&this.currentOwner()===owner&&this.generation===g;}
  async setOwner(owner:string|null){
    if(owner===this.activeOwner){if(owner&&!this.ready)void this.ensureReady();return;}
    const old=this.activeOwner;
    this.tracker?.stop();this.generation++;
    this.activeOwner=owner;this.tracker=null;this.ready=false;this.activation=0;this.offset=0;
    this.pending=0;this.error=false;this.lastSent.clear();this.blocked.clear();this.capPaused=false;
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
    if(!owner||this.ready||this.probing||this.currentOwner()!==owner||!this.networkAllowed()||wall<this.statusRetryAt)return;
    this.probing=true;
    try{
      const before=this.clock().wallMs,status=await this.transport.status(owner),after=this.clock().wallMs;
      if(!this.matches(owner,g))return;
      if(!Number.isSafeInteger(status.collectionStartMs)||!Number.isSafeInteger(status.serverNowMs))throw Error('status');
      this.activation=status.collectionStartMs;
      const offset=status.serverNowMs-Math.floor((before+after)/2);
      this.offset=after-before>=0&&after-before<=5_000&&Math.abs(offset)<=300_000?offset:0;
      const records=await this.storage.list(owner);
      if(!this.matches(owner,g))return;
      for(const r of records){
        if(!this.matches(owner,g))return;
        if(r.blocked)this.blocked.add(r.interval.sessionId);
        if(after-r.updatedAtMs>120_000&&!r.interval.closed&&!r.blocked){
          const row={...r.interval,closed:true,revision:r.interval.revision+1};
          if(row.endMs>row.startMs)await this.storage.put({owner,interval:row,updatedAtMs:after});
          else await this.storage.remove(owner,row.sessionId,r.interval.revision);
        }
      }
      if(!this.matches(owner,g))return;
      this.ready=true;this.pending=records.filter(r=>r.interval.endMs>r.interval.startMs).length;
      this.error=this.blocked.size>0;
      this.tracker=new StudyTracker(row=>this.persist(owner,g,row),this.uuid);
      this.state();void this.flush();
    }catch{if(this.matches(owner,g)){this.statusRetryAt=wall+60_000;this.state();}}
    finally{this.probing=false;}
  }
  private persist(owner:string,g:number,row:StudyInterval){
    this.persistTail=this.persistTail.catch(()=>undefined).then(async()=>{
      if(this.generation===g&&row.startMs<this.activation)return;
      if(row.closed&&row.endMs<=row.startMs){await this.storage.remove(owner,row.sessionId,row.revision);return;}
      await this.storage.put({owner,interval:row,updatedAtMs:this.clock().wallMs});
      if(!this.matches(owner,g))return;
      this.pending=Math.max(1,this.pending);this.state();
    }).catch(()=>{if(this.matches(owner,g)){this.error=true;this.capPaused=true;this.state();}});
    if(row.closed)this.scheduleFlush(3000);
  }
  private scheduleFlush(delay:number){
    if(this.pollTimer)return;
    this.pollTimer=setTimeout(()=>{this.pollTimer=undefined;void this.flush();},delay);
  }
  observe(obs:StudyObservation){
    if(!this.ready){if(this.networkAllowed())void this.ensureReady();return;}
    if(!this.activeOwner||this.activeOwner!==this.currentOwner()||this.capPaused||!this.tracker)return;
    const clock=this.clock();
    if(clock.wallMs+this.offset<this.activation)return;
    this.tracker.observe({...clock,wallMs:clock.wallMs+this.offset},obs);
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
      const rows=await this.storage.list(owner);if(!this.matches(owner,g))return;
      let bytes=0;for(const r of rows)bytes+=JSON.stringify(r).length;
      if(rows.length>=10_000||bytes>=32*1024*1024){this.capPaused=true;this.error=true;this.tracker?.stop();}
      const dirty=rows.filter(r=>!r.blocked&&!this.blocked.has(r.interval.sessionId)&&r.interval.endMs>r.interval.startMs&&(this.lastSent.get(r.interval.sessionId)??0)<r.interval.revision);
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
          if(['applied','duplicate','stale'].includes(o.status)&&o.sessionId===row.sessionId&&typeof o.revision==='number'&&o.revision>=row.revision){
            this.lastSent.set(row.sessionId,o.revision);
            if(row.closed&&o.closed)await this.storage.remove(owner,row.sessionId,row.revision);
            progressed=true;
          }else if(o.retryable){retry=true;}
          else{this.blocked.add(row.sessionId);await this.storage.put({...r,blocked:true});this.error=true;}
        }
        if(retry)throw Error('retryable');
      }
      if(!this.matches(owner,g))return;
      const remaining=await this.storage.list(owner);if(!this.matches(owner,g))return;
      this.pending=remaining.filter(r=>r.interval.endMs>r.interval.startMs&&(this.lastSent.get(r.interval.sessionId)??0)<r.interval.revision).length;
      if(this.capPaused&&remaining.length<10_000&&bytes<32*1024*1024)this.capPaused=false;
      this.error=this.capPaused||this.blocked.size>0;this.retryAt=0;this.backoff=1000;
      if(progressed)this.changedAt=this.clock().wallMs;
      this.state();
    }catch{if(this.matches(owner,g)){this.retryAt=this.clock().wallMs+this.backoff;this.backoff=Math.min(60_000,this.backoff*2);this.error=true;this.state();}}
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
