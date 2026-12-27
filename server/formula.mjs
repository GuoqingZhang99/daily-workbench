/** Evaluate a frozen AST over data supplied by a synchronous host. No source execution,
    dynamic property access, network, filesystem or implicit system clock. */
import {check,knownAst,FormulaError} from './formula-parser.mjs';
import {calendar,resemblesDate} from './formula-calendar.mjs';
import {presentation} from './formula-styles.mjs';
export {compile,FormulaError,supportedFunctions} from './formula-parser.mjs';

const defaults=Object.freeze({steps:300000,reads:30000,chars:6000000,list:10000,string:150000,depth:48});
const ceilings=Object.freeze({steps:30000000,reads:3000000,chars:200000000,list:100000,string:2000000,depth:64});
const ledgers=new WeakMap();
export function createBudget(limits={}){
  const cap={...defaults};
  for(const name of Object.keys(cap)){
    if(limits[name]!==undefined){
      const n=limits[name];
      check(Number.isSafeInteger(n)&&n>=1&&n<=ceilings[name],'LIMIT','无效的公式预算 '+name);
      cap[name]=n;
    }
  }
  const account={steps:0,reads:0,chars:0,depth:0,cap};
  const budget=Object.freeze({get steps(){return account.steps},get reads(){return account.reads},
    get chars(){return account.chars},get depth(){return account.depth}});
  ledgers.set(budget,account);
  return budget;
}
function failure(name){throw new FormulaError('LIMIT','公式超过运行限制：'+name)}
function meter(account){
  function tick(n=1){if((account.steps+=n)>account.cap.steps)failure('计算步数')}
  function read(){if(++account.reads>account.cap.reads)failure('关联读取')}
  function size(n){if(n>account.cap.list)failure('列表长度')}
  function width(n){if(n>account.cap.string)failure('单段文字长度')}
  function charge(n){width(n);if((account.chars+=n)>account.cap.chars)failure('累计文字长度')}
  function output(text){charge(text.length);return text}
  return {tick,read,size,width,charge,output};
}
function own(object,key){
  if(object==null||typeof object!=='object')return null;
  const field=Object.getOwnPropertyDescriptor(object,key);
  if(!field)return null;
  check(Object.hasOwn(field,'value'),'INPUT','仅支持数据属性');
  return field.value??null;
}
function finite(n){return Number.isFinite(n)?n||0:null}
function empty(v){return v==null||v===''||v===false||v===0||Array.isArray(v)&&!v.length}
function stringWriter(cost,rich){
  function join(list,sep,depth=0){
    cost.size(list.length);
    let n=Math.max(0,list.length-1)*sep.length;
    cost.width(n);
    const texts=[];
    for(const v of list){
      const part=render(v,depth+1);
      n+=part.length;cost.width(n);
      texts.push(part);
    }
    cost.charge(n);
    return texts.join(sep);
  }
  function render(v,depth=0){
    if(rich)v=rich.plain(v);
    cost.tick();
    if(depth>32)failure('格式嵌套');
    if(v==null)return '';
    if(typeof v==='string'){cost.charge(v.length);return v}
    if(typeof v==='number')return Number.isFinite(v)?String(v):'';
    if(typeof v==='boolean')return String(v);
    if(v instanceof Date)return Number.isFinite(Date.prototype.getTime.call(v))?Date.prototype.toISOString.call(v):'';
    if(Array.isArray(v))return join(v,', ',depth);
    if(typeof v==='object'){
      if(Object.hasOwn(v,'start')&&Object.hasOwn(v,'end')){
        const a=render(own(v,'start'),depth+1),b=render(own(v,'end'),depth+1);
        return a&&b&&a!==b?cost.output(a+' → '+b):a||b;
      }
      return render(own(v,'title')??own(v,'name'),depth+1);
    }
    throw new FormulaError('INPUT','不支持的属性类型');
  }
  return {join,render};
}
export function formatValue(value,limits={}){
  return stringWriter(meter(ledgers.get(createBudget(limits)))).render(value);
}
const precisionRound=(x,n)=>{
  if(x==null||n==null)return null;
  n=Math.trunc(n);
  check(Math.abs(n)<=15,'PRECISION','舍入位数超出范围');
  // Decimal shift handles inputs such as 1.005 without binary rescaling by 100.
  const shift=(v,places)=>{
    const [digits,exponent='0']=String(v).split('e');
    return Number(digits+'e'+(Number(exponent)+places));
  };
  const scaled=shift(x,n);
  return Number.isFinite(scaled)?finite(shift(Math.round(scaled),-n)):x;
};
function runtime(ast,options,account){
  const {row=null,get=own,zone='UTC',now}=options;
  check(typeof get==='function','INPUT','需要同步属性读取函数');
  const cost=meter(account);
  const notes=new Map(ast.warnings.map(w=>[w.code+':'+w.position,w]));
  const warning=(code,message)=>{
    if(notes.size<40&&!notes.has(code))notes.set(code,{code,message});
  };
  const cal=calendar(zone,now,warning);
  const rich=options.styles===true?presentation(formatValue,warning):null;
  const {join,render}=stringWriter(cost,rich);
  let plainStyles=0;
  function numeric(v){
    if(rich)v=rich.plain(v);
    if(v==null||v==='')return 0;
    if(typeof v==='number')return finite(v);
    if(typeof v==='boolean')return v?1:0;
    if(Array.isArray(v)){cost.size(v.length);v=render(v)}
    if(typeof v==='string'){
      if(v.length>512)return null;
      return finite(Number(v.trim()));
    }
    return null;
  }
  function count(v){return Math.trunc(numeric(v)||0)}
  function list(v){
    const values=Array.isArray(v)?v:v==null||v===''?[]:[v];
    cost.size(values.length);
    return values;
  }
  function date(v){
    const d=cal.parse(v);
    if(!d&&!empty(v))warning('DATE_VALUE','无效日期按空值处理');
    return d;
  }
  function aggregate(values,fn){
    let best=null,total=0;
    function visit(v,depth=0){
      cost.tick();if(depth>32)failure('列表嵌套');
      if(Array.isArray(v)){cost.size(v.length);for(const item of v)visit(item,depth+1);return}
      if(v==null||v==='')return;
      const num=numeric(v);
      if(num==null)return;
      if(fn==='sum')total+=num;
      else if(best===null||(fn==='min'?num<best:num>best))best=num;
    }
    visit(values);
    return fn==='sum'?finite(total):best;
  }
  function compare(a,b){
    if(rich){a=rich.plain(a);b=rich.plain(b)}
    if(a===b)return 0;
    if(resemblesDate(a)&&resemblesDate(b)){
      const x=cal.parse(a),y=cal.parse(b);
      if(x&&y)return x.time-y.time;
    }
    if(a==null||b==null)return (empty(a)&&empty(b))?0:null;
    if(typeof a==='number'||typeof b==='number'||typeof a==='boolean'||typeof b==='boolean'){
      const x=numeric(a),y=numeric(b);
      if(x!=null&&y!=null)return x-y;
    }
    const x=render(a),y=render(b);return x===y?0:x<y?-1:1;
  }
  function arithmetic(op,a,b){
    if(op==='+'){
      if(Array.isArray(a)&&Array.isArray(b)){
        cost.size(a.length+b.length);cost.tick(a.length+b.length);return [...a,...b];
      }
      if(typeof a==='string'||typeof b==='string'||Array.isArray(a)||Array.isArray(b)||
        typeof a==='object'&&a!=null||typeof b==='object'&&b!=null){
        const x=render(a),y=render(b);cost.charge(x.length+y.length);return x+y;
      }
    }
    if(a==null||b==null)return null;
    const x=numeric(a),y=numeric(b);
    if(x==null||y==null)return null;
    if((op==='/'||op==='%')&&y===0){warning('ZERO_DIVISOR','分母为零，结果为空');return null}
    switch(op){
      case '+':return finite(x+y);
      case '-':return finite(x-y);
      case '*':return finite(x*y);
      case '/':return finite(x/y);
      case '%':return finite(x%y);
      case '^':return finite(Math.pow(x,y));
    }
    throw new FormulaError('UNSUPPORTED','不支持的数值运算');
  }
  function binary(op,left,right,scope){
    const a=run(left,scope);
    if(op==='and'||op==='&&')return !empty(a)&&!empty(run(right,scope));
    if(op==='or'||op==='||')return !empty(a)||!empty(run(right,scope));
    const b=run(right,scope);
    switch(op){
      case '==':return compare(a,b)===0;
      case '!=':return compare(a,b)!==0;
      case '>':case '<':case '>=':case '<=':{
        const v=compare(a,b);if(v==null)return false;
        return op==='>'?v>0:op==='<'?v<0:op==='>='?v>=0:v<=0;
      }
      default:{
        if(!rich)return arithmetic(op,a,b);
        const result=arithmetic(op,rich.plain(a),rich.plain(b));
        return typeof result==='string'?rich.join(result,[a,b]):result;
      }
    }
  }
  function normalize(v){
    if(v==null)return null;
    if(typeof v==='string')cost.width(v.length);
    else if(typeof v==='number')return finite(v);
    else if(Array.isArray(v))cost.size(v.length);
    else if(v instanceof Date)return date(v)?.iso??null;
    else if(typeof v==='object'){
      check(Object.hasOwn(v,'id')||Object.hasOwn(v,'title')||Object.hasOwn(v,'name')||
        Object.hasOwn(v,'start')&&Object.hasOwn(v,'end'),'INPUT','不支持的结果对象，请提供行引用或日期范围');
    }else check(typeof v==='boolean','INPUT','仅支持同步数据');
    return v;
  }
  function run(node,scope){
    cost.tick();
    const {kind,value:op,args,pos}=node;
    switch(kind){
      case 'literal':return op;
      case 'var':{
        for(let s=scope;s;s=s.parent)if(s.values.has(op))return s.values.get(op);
        throw new FormulaError('UNKNOWN_NAME','变量未绑定',pos);
      }
      case 'field':{
        let receiver=args.length?run(args[0],scope):row;
        if(rich)receiver=rich.plain(receiver);
        if(receiver==null)return null;
        if(Array.isArray(receiver)||typeof receiver!=='object'){
          warning('NON_ROW','当前元素不是关联行，所取属性为空');return null;
        }
        cost.read();
        const value=normalize(get(receiver,op));
        if(rich&&typeof value==='string'&&options.getSegments){
          return rich.fromField(value,options.getSegments(receiver,op));
        }
        return value;
      }
      case 'binary':return binary(op,args[0],args[1],scope);
      case 'list':cost.size(args.length);return args.map(arg=>run(arg,scope));
      case 'unary':{
        const v=run(args[0],scope);
        if(op==='not'||op==='!')return empty(v);
        const n=numeric(v);return n==null?null:op==='-'?-n:n;
      }
      case 'call':break;
      default:throw new FormulaError('UNSUPPORTED','未知表达式',pos);
    }
    if(op==='if')return run(args[empty(run(args[0],scope))?2:1],scope);
    if(op==='and')return args.every(a=>!empty(run(a,scope)));
    if(op==='or')return args.some(a=>!empty(run(a,scope)));
    if(op==='let'||op==='lets'){
      const child={parent:scope,values:new Map()};
      for(let i=0;i<args.length-1;i+=2)child.values.set(args[i].value,run(args[i+1],child));
      return run(args.at(-1),child);
    }
    if(op==='filter'||op==='map'){
      const src=list(run(args[0],scope)),out=[];
      const child={parent:scope,values:new Map()};
      for(let i=0;i<src.length;i++){
        cost.tick();child.values.set('current',src[i]);child.values.set('index',i);
        const x=run(args[1],child);
        if(op==='map')out.push(x);
        else if(!empty(x))out.push(src[i]);
      }
      return out;
    }
    const raw=args.map(arg=>run(arg,scope));
    const values=rich?raw.map(rich.plain):raw,[a,b,c]=values;
    switch(op){
      case 'empty':return empty(a);
      case 'not':return empty(a);
      case 'style':{
        plainStyles++;
        const text=render(a);
        return rich?rich.style(text,raw[0],values.slice(1)):text;
      }
      case 'format':{
        const text=render(a);
        return rich?rich.format(text,raw[0]):text;
      }
      case 'toNumber':return numeric(a);
      case 'first':return list(a)[0]??null;
      case 'last':return list(a).at(-1)??null;
      case 'length':return Array.isArray(a)?a.length:[...render(a)].length;
      case 'contains':return Array.isArray(a)?list(a).some(i=>{cost.tick();return compare(i,b)===0}):render(a).includes(render(b));
      case 'join':{
        const parts=list(a),text=join(parts,render(b));
        return rich?rich.join(text,Array.isArray(a)?parts:list(raw[0]),raw[1]):text;
      }
      case 'split':{
        const text=render(a),sep=render(b);
        check(sep.length<=128,'LIMIT','分隔符过长');
        const values=text.split(sep,account.cap.list+1);
        cost.size(values.length);cost.charge(text.length);
        if(!rich)return values;
        let at=0;
        return values.map(v=>{const r=rich.slice(v,raw[0],at);at+=v.length+sep.length;return r});
      }
      case 'replaceAll':{
        // Only literal string replacements are permitted.
        const text=render(a),pattern=render(b),replacement=render(c);
        check(pattern.length>0&&pattern.length<=128,'LIMIT','替换目标必须为非空短文字');
        const pieces=text.split(pattern,account.cap.list+1);cost.size(pieces.length);
        const plain=join(pieces,replacement);
        if(!rich)return plain;
        let at=0;
        return rich.join(plain,pieces.map(v=>{const r=rich.slice(v,raw[0],at);at+=v.length+pattern.length;return r}),raw[2]);
      }
      case 'repeat':{
        const t=render(a),times=Math.max(0,count(b));
        if(!t||!times)return '';
        cost.charge(t.length*times);
        const text=t.repeat(times);
        return rich?rich.repeat(text,raw[0],times):text;
      }
      case 'padStart':case 'padEnd':{
        const t=render(a),n=Math.max(0,count(b)),filler=c==null?' ':render(c);
        cost.width(n);
        if(!filler)return rich?rich.format(t,raw[0]):t;
        const needed=n-[...t].length;
        if(needed<=0)return rich?rich.format(t,raw[0]):t;
        const chars=[...filler];
        const times=Math.floor(needed/chars.length);
        const tail=chars.slice(0,needed%chars.length).join('');
        cost.charge(t.length+times*filler.length+tail.length);
        const fill=filler.repeat(times)+tail;
        const text=op==='padStart'?fill+t:t+fill;
        return rich?rich.pad(text,raw[0],op==='padStart',fill.length,raw[2]):text;
      }
      case 'slice':{
        const isList=Array.isArray(a),source=isList?list(a):[...render(a)];
        const v=source.slice(count(b),c==null?undefined:count(c));
        cost.tick(v.length);if(isList)return v;
        const text=cost.output(v.join(''));
        return rich?rich.slice(text,raw[0],source.slice(0,count(b)).join('').length):text;
      }
      case 'lower':case 'upper':{
        const text=cost.output(op==='upper'?render(a).toUpperCase():render(a).toLowerCase());
        return rich?rich.changeCase(text,raw[0],op==='upper'):text;
      }
      case 'min':case 'max':
        // A failed ratio passed as one of the scalar arguments must not silently
        // turn into its sibling (e.g. min(3,3/0) must not be displayed as 300%).
        if(values.length>1&&values.some(x=>x==null))return null;
        return aggregate(values,op);
      case 'sum':return aggregate(values,op);
      case 'round':return a==null?null:precisionRound(numeric(a),b==null?0:numeric(b));
      case 'abs':case 'sqrt':case 'ceil':case 'floor':{
        const x=numeric(a);if(a==null||x==null)return null;
        if(op==='sqrt'&&x<0){warning('NEGATIVE_ROOT','负数开方，结果为空');return null}
        return finite(op==='abs'?Math.abs(x):op==='sqrt'?Math.sqrt(x):op==='ceil'?Math.ceil(x):Math.floor(x));
      }
      case 'mod':return arithmetic('%',a,b);
      case 'pow':return arithmetic('^',a,b);
      case 'now':return cal.now().iso;
      case 'today':return cal.format(cal.now(),'YYYY-MM-DD');
      case 'dateBetween':return cal.difference(date(a),date(b),c);
      case 'dateAdd':case 'dateSubtract':{
        const n=numeric(b);return n==null?null:cal.shifted(date(a),op==='dateSubtract'?-n:n,c);
      }
      case 'dateRange':{
        const start=date(a),end=date(b);
        return start&&end?{start:start.iso,end:end.iso}:null;
      }
      case 'dateEnd':return date(own(a,'end')??a)?.iso??null;
      case 'dateStart':case 'parseDate':return date(a)?.iso??null;
      case 'year':case 'month':case 'week':case 'day':case 'date':case 'hour':case 'minute':return cal.piece(op,date(a));
      case 'formatDate':return cost.output(cal.format(date(a),b));
      default:throw new FormulaError('UNSUPPORTED','函数未实现 '+op,pos);
    }
  }
  function checkResult(v,level=0) {
    if(level>32)failure('结果嵌套');
    if(rich)v=rich.plain(v);
    cost.tick();normalize(v);
    if(Array.isArray(v)){
      if(rich)return v.map(x=>checkResult(x,level+1));
      for(const x of v)checkResult(x,level+1);
    }else if(typeof v==='string')cost.charge(v.length);
    else if(v&&typeof v==='object'&&!(v instanceof Date)){
      for(const k of ['id','db','title','name','start','end']){
        const field=own(v,k);
        if(typeof field==='string')cost.charge(field.length);
      }
    }
    return v;
  }
  const raw=run(ast,null);
  const value=checkResult(normalize(rich?rich.plain(raw):raw));
  return {value,warnings:[...notes.values()],plainStyles,segments:rich?.segments(raw)};
}
export function evaluateDetailed(ast,options={}){
  check(knownAst(ast),'AST','需要 compile 返回的完整表达式');
  const budget=options.budget||createBudget(options.limits);
  const account=ledgers.get(budget);
  check(account,'LIMIT','跨公式预算必须来自 createBudget');
  const before={steps:account.steps,reads:account.reads,chars:account.chars};
  if(account.depth>=account.cap.depth)failure('跨字段递归深度');
  account.depth++;
  try{
    const {value,warnings,plainStyles,segments}=runtime(ast,options,account);
    return {value,warnings,...(segments?{segments}:{}),stats:{steps:account.steps-before.steps,reads:account.reads-before.reads,
      chars:account.chars-before.chars,plainStyles}};
  }finally{account.depth--}
}
export function evaluate(ast,options={}){return evaluateDetailed(ast,options).value}
