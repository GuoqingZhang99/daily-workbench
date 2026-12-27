/* A closed expression language. Keep the parser and evaluator on the same
   whitelist. Nothing from a formula is ever passed to a JavaScript compiler. */
export class FormulaError extends Error {
  constructor(code,message,position){
    super(position===undefined?message:message+'（位置 '+position+'）');
    this.name='FormulaError';this.code=code;
    if(position!==undefined)this.position=position;
  }
}

export const check=(condition,code,text,at)=>{if(!condition)throw new FormulaError(code,text,at)};
const variadic=Infinity;
const signatures=new Map();
function register(list,min,max=min){for(const name of list.split(' '))signatures.set(name,[min,max])}
register('now today',0);
register('prop empty format toNumber year month day date week hour minute parseDate dateStart dateEnd abs sqrt floor ceil lower upper first last length not',1);
register('join map filter contains split repeat pow mod formatDate dateRange',2);
register('round',1,2);
register('padStart padEnd slice',2,3);
register('dateAdd dateSubtract dateBetween replaceAll if',3);
register('min max sum and or',1,variadic);
register('style',2,variadic);
register('let lets',3,variadic);
export const supportedFunctions=Object.freeze([...signatures.keys()].sort());
const ops=new Map(Object.entries({
  or:2,'||':2,and:3,'&&':3,'==':4,'!=':4,'>':5,'<':5,'>=':5,'<=':5,
  '+':6,'-':6,'*':7,'/':7,'%':7
}));
const unsafe=new Set(['constructor','prototype','__proto__','eval','Function','new','import','this','globalThis']);
const MAX_SOURCE=65536,MAX_TOKENS=32000,MAX_DEPTH=160;
const compiled=new WeakSet();
export const knownAst=ast=>compiled.has(ast);

function tokenize(src){
  check(typeof src==='string'&&src.length>0,'SYNTAX','公式不能为空',0);
  check(src.length<=MAX_SOURCE,'LIMIT','公式文本超过上限');
  const out=[];
  const lexical=/\s+|[a-zA-Z_$][a-zA-Z0-9_$]*|(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?|[!<>=]=|&&|\|\||[.+\-*/%()!<>,?:\[\]]/y;
  let p=0;
  while(p<src.length){
    const at=p;
    if(src.startsWith('/*',p)){
      const end=src.indexOf('*/',p+2);
      check(end>=0,'SYNTAX','未结束的注释',at);p=end+2;continue;
    }
    if(src[p]==='"'){
      p++;
      let value='';
      while(p<src.length&&src[p]!=='"'){
        const ch=src[p++];
        if(ch!=='\\'){value+=ch;continue}
        const e=src[p++];
        if(e==='u'){
          const code=src.slice(p,p+4);
          check(/^[a-fA-F0-9]{4}$/.test(code),'SYNTAX','无效 Unicode 转义',at);
          value+=String.fromCharCode(parseInt(code,16));p+=4;
        }else{
          const escaped={n:'\n',r:'\r',t:'\t',b:'\b',f:'\f','/':'/','"':'"','\\':'\\'};
          check(Object.hasOwn(escaped,e),'SYNTAX','无效转义字符',at);
          value+=escaped[e];
        }
      }
      check(src[p]==='"','SYNTAX','字符串没有结束',at);
      p++;out.push({type:'text',value,at});
    }else{
      lexical.lastIndex=p;
      const m=lexical.exec(src);
      check(m,'SYNTAX','不支持的字符',at);
      const value=m[0];p=lexical.lastIndex;
      if(/^\s/.test(value))continue;
      if(/^[a-zA-Z_$]/.test(value)){
        check(!unsafe.has(value),'UNSUPPORTED','不允许使用该标识符',at);
        out.push({type:'name',value,at});
      }else if(/^(?:\d|\.\d)/.test(value)){
        check(Number.isFinite(Number(value)),'SYNTAX','数字超出范围',at);
        out.push({type:'number',value:Number(value),at});
      }else out.push({type:'operator',value,at});
    }
    check(out.length<=MAX_TOKENS,'LIMIT','公式记号过多',at);
  }
  out.push({type:'end',value:null,at:p});
  return out;
}
function node(kind,value,children,pos){
  let depth=1;
  for(const child of children)depth=Math.max(depth,1+child.depth);
  check(depth<=MAX_DEPTH,'LIMIT','公式嵌套过深',pos);
  return Object.freeze({kind,value,args:Object.freeze(children),pos,depth});
}
function validateVariables(n,scope){
  const {kind,value,args,pos}=n;
  if(kind==='var'){
    check(scope.has(value),'UNKNOWN_NAME','未定义的局部变量 '+value,pos);
    return;
  }
  if(kind==='call'){
    if(value==='let'||value==='lets'){
      const local=new Set(scope);
      for(let j=0;j<args.length-1;j+=2){
        const key=args[j];check(key.kind==='var','SYNTAX','变量名格式错误',key.pos);
        validateVariables(args[j+1],local);
        local.add(key.value);
      }
      validateVariables(args.at(-1),local);return;
    }
    if(value==='map'||value==='filter'){
      validateVariables(args[0],scope);
      const local=new Set(scope);local.add('current');local.add('index');
      validateVariables(args[1],local);return;
    }
  }
  for(const child of args)validateVariables(child,scope);
}

export function compile(expression){
  const tokens=tokenize(expression);
  const warnings=[];
  let position=0,nesting=0;
  const current=()=>tokens[position];
  const match=v=>current().type!=='text'&&current().value===v;
  function consume(v){
    const t=current();check(match(v),'SYNTAX','此处需要 '+v,t.at);
    position++;return t;
  }
  function sequence(end){
    const a=[];
    if(!match(end)){
      while(true){
        a.push(parse(1));
        if(!match(','))break;
        position++;
        if(match(end))break;
      }
    }
    consume(end);return a;
  }
  function invoke(t,receiver=null){
    const name=t.value,arity=signatures.get(name);
    check(t.type==='name'&&arity,'UNSUPPORTED','不支持的函数 '+String(name).slice(0,40),t.at);
    consume('(');
    const args=sequence(')');
    if(name==='prop'){
      check(args.length===1&&args[0].kind==='literal'&&typeof args[0].value==='string','SYNTAX','prop 需要一个固定属性名',t.at);
      const field=args[0].value;
      check(field.length<=512&&!unsafe.has(field),'UNSUPPORTED','不允许的属性名',t.at);
      return node('field',field,receiver?[receiver]:[],t.at);
    }
    if(receiver){
      check(!['let','lets','now','today','if'].includes(name),'SYNTAX','不支持的链式调用',t.at);
      args.unshift(receiver);
    }
    check(args.length>=arity[0]&&args.length<=arity[1]&&(!['let','lets'].includes(name)||args.length%2===1),
      'ARITY',name+' 参数数量不正确',t.at);
    return node('call',name,args,t.at);
  }
  function parse(min){
    check(++nesting<=MAX_DEPTH,'LIMIT','公式嵌套过深',current().at);
    const t=tokens[position++];
    let left;
    if(t.type==='number'||t.type==='text')left=node('literal',t.value,[],t.at);
    else if(t.value==='('){left=parse(1);consume(')')}
    else if(t.value==='[')left=node('list',null,sequence(']'),t.at);
    else if(t.value==='true'||t.value==='false')left=node('literal',t.value==='true',[],t.at);
    else if(['-','+','!','not'].includes(t.value))left=node('unary',t.value,[parse(8)],t.at);
    else if(t.type==='name')left=match('(')?invoke(t):node('var',t.value,[],t.at);
    else throw new FormulaError('SYNTAX','需要一个表达式',t.at);
    for(;;){
      const op=current();
      if(match('.')){
        position++;const name=tokens[position++];
        left=invoke(name,left);continue;
      }
      if(match('?')&&min<=1){
        position++;
        const yes=parse(1);consume(':');const no=parse(1);
        left=node('call','if',[left,yes,no],op.at);continue;
      }
      const power=op.type==='text'?0:ops.get(op.value);
      if(!power||power<min)break;
      position++;
      left=node('binary',op.value,[left,parse(power+1)],op.at);
    }
    nesting--;return left;
  }
  const tree=parse(1);
  check(current().type==='end','SYNTAX','表达式后有多余内容',current().at);
  const ast=Object.freeze({...tree,warnings:Object.freeze(warnings)});
  validateVariables(ast,new Set());
  compiled.add(ast);
  return ast;
}
