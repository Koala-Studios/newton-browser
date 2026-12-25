// What a screenshot showed, kept as its controls rather than its pixels, so a point read from it can follow the control
// it was on when the page moves, resizes, repaints or rebuilds it. Read-only: runs in the reading world, keeps weak
// references and hashes there, and never touches the page's own objects.

/** Elements walked per frame and controls kept; past either the rest have no mark and a point there is checked by pixels. */
export const MARK_NODE_LIMIT = 8_000;
export const MARK_LIMIT = 2_000;
/** Captures whose controls are kept in each frame. */
export const MARK_CAPTURES = 8;

const SHARED = String.raw`
  const CONTROL='a[href],button,input,select,textarea,summary,label,option,area,[contenteditable=""],[contenteditable="true"],[tabindex],[onclick],[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=option],[role=combobox],[role=textbox],[role=searchbox],[role=slider],[role=spinbutton],[role=treeitem],[role=gridcell]';
  const SKIP=/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|HEAD|META|LINK|TITLE)$/;
  const parent=node=>node.assignedSlot||node.parentElement||(node.parentNode&&node.parentNode.host)||null;
  const inside=(node,element)=>{for(let depth=0;node&&depth<512;depth++){if(node===element)return true;node=parent(node);}return false;};
  const top=(x,y)=>{let hit=document.elementFromPoint(x,y);for(let depth=0;hit&&hit.shadowRoot&&depth<32;depth++){const next=hit.shadowRoot.elementFromPoint(x,y);if(!next||next===hit)break;hit=next;}return hit;};
  const clean=(value,length)=>String(value||'').slice(0,length*4).replace(/\s+/g,' ').trim().slice(0,length);
  // cyrb53: strings are compared across time by hash, so no page text is kept.
  const hash=text=>{let a=0xdeadbeef,b=0x41c6ce57;for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);a=Math.imul(a^c,2654435761);b=Math.imul(b^c,1597334677);}a=Math.imul(a^a>>>16,2246822507)^Math.imul(b^b>>>13,3266489909);b=Math.imul(b^b>>>16,2246822507)^Math.imul(a^a>>>13,3266489909);return 4294967296*(2097151&b)+(a>>>0);};
  const isFrame=element=>/^I?FRAME$/.test(element.tagName);
  const field=element=>/^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName)&&!/^(button|submit|reset|image)$/.test(element.type||'')||element.isContentEditable;
  // What the control is and the state a click would change. Never a field's value. A tooltip counts only where nothing
  // else names the control. hovered: without what pages change because the pointer came (tooltip, open menu, highlight).
  const signature=(element,hovered=false)=>{
    const get=name=>element.getAttribute(name)||'',typing=field(element);
    if(isFrame(element))return hash(['frame',get('id'),get('name'),get('title'),clean(get('src'),500)].join('\u0001'));
    const own=typing?'':clean(element.textContent,300);
    const named=own||get('aria-label'),title=named||hovered?'':get('title');
    const label=[get('aria-label'),title,own,typing?[get('name'),get('id'),get('placeholder'),get('type')].join():element.tagName==='INPUT'?clean(element.value,100):''].join('\u0001');
    const state=['aria-checked','aria-pressed','aria-disabled',...(hovered?[]:['aria-selected','aria-expanded'])].map(get).join()+(element.checked===true)+(element.disabled===true);
    const drawn=named||title||typing?'':clean(element.innerHTML,1000);
    return hash([element.tagName,get('role'),clean(get('href'),500),label,state,drawn].join('\u0001'));
  };
  // The text around a control: its nearest container that says more than it does. Tells one row's button from the next's.
  const texts=new Map(),textOf=node=>{let text=texts.get(node);if(text===undefined)texts.set(node,text=clean(node.textContent,300));return text;};
  const around=element=>{
    const own=textOf(element);
    for(let node=parent(element),depth=0;node&&depth<10&&node!==document.body&&node!==document.documentElement;node=parent(node),depth++){
      const text=textOf(node);
      if(text.length>own.length+1)return hash(text);
    }
    return 0;
  };
  // The text of everything around it, near to far: the same only for a control nothing around which was rewritten.
  const wide=element=>{const parts=[];for(let node=parent(element),depth=0;node&&depth<10&&node!==document.body&&node!==document.documentElement;node=parent(node),depth++)parts.push(textOf(node));return hash(parts.join('\u0001'));};
  const walk=visit=>{
    const stack=[{node:document.documentElement,pointer:false}];let count=0;
    while(stack.length){
      const {node,pointer}=stack.pop();
      if(!node||SKIP.test(node.tagName))continue;
      if(++count>LIMIT)return false;
      const inherited=visit(node,pointer);
      const children=node.shadowRoot?[...node.shadowRoot.children,...node.children]:node.children;
      for(let i=children.length-1;i>=0;i--)stack.push({node:children[i],pointer:inherited});
    }
    return true;
  };
  const control=(element,pointer,points)=>isFrame(element)||points&&!pointer||element.tagName.includes('-')&&!element.shadowRoot&&!element.firstElementChild||element.matches(CONTROL);
  const points=element=>getComputedStyle(element).cursor==='pointer';
  const world=globalThis.newtonMarks||(globalThis.newtonMarks=new Map());`;

/** A function over a frame's controls, for the reading world. */
export const readingFunction = (name: string, parameters: string, code: string): string => `(function ${name}(${parameters}){"use strict";const LIMIT=${MARK_NODE_LIMIT};${SHARED}\n${code}\n})`;

/** Records the frame's controls for one capture. */
export const markExpression = (captureId: string): string => `${readingFunction("mark", "id", String.raw`
  const marks=[],index=new Map(),width=innerWidth,height=innerHeight;
  walk((element,pointer)=>{
    const clickable=points(element),frame=isFrame(element);
    if(control(element,pointer,clickable)&&marks.length<${MARK_LIMIT}){
      const rect=element.getBoundingClientRect();
      if(rect.width>0&&rect.height>0){
        const boxes=[...element.getClientRects()].slice(0,4).map(box=>[box.left,box.top,box.width,box.height]);
        const mark={ref:new WeakRef(element),x:rect.left,y:rect.top,width:rect.width,height:rect.height,boxes,frame,signature:signature(element),around:around(element),wide:wide(element),twins:0,shown:true,absent:false,up:-1};
        if(rect.right>0&&rect.bottom>0&&rect.left<width&&rect.top<height){
          // A control something covers, even in part, is not what every point in its box shows.
          // One that shows nowhere (a closed menu laid over the page) is not there at all.
          let looked=0,seen=0;
          for(const [left,topEdge,w,h] of boxes)[[.5,.5],[.2,.3],[.8,.3],[.2,.7],[.8,.7]].forEach(([fx,fy],part)=>{
            const x=left+w*fx,y=topEdge+h*fy;
            if(!(x>=0&&y>=0&&x<width&&y<height))return;
            looked++;
            if(inside(top(x,y),element))seen++;else if(!part||boxes.length===1)mark.shown=false;
          });
          mark.absent=looked>0&&!seen;
        }
        // Drawn content has no parts to tell apart: its pixels decide.
        if(!frame&&(/^(CANVAS|VIDEO|EMBED|OBJECT)$/.test(element.tagName)||element.querySelector('canvas,video,embed,object')))mark.shown=false;
        if(frame){
          const style=getComputedStyle(element);
          mark.inset=[element.clientLeft+parseFloat(style.paddingLeft),element.clientTop+parseFloat(style.paddingTop)];
          if(Math.abs(element.offsetWidth-rect.width)>1||Math.abs(element.offsetHeight-rect.height)>1)mark.shown=false;
        }
        for(let node=parent(element);node;node=parent(node))if(index.has(node)){mark.up=index.get(node);break;}
        index.set(element,marks.length);marks.push(mark);
      }
    }
    return clickable;
  });
  const same=new Map();
  for(const mark of marks)same.set(mark.signature,(same.get(mark.signature)||0)+1);
  for(const mark of marks)mark.twins=same.get(mark.signature);
  world.delete(id);world.set(id,{marks});
  while(world.size>${MARK_CAPTURES})world.delete(world.keys().next().value);
  return marks.length;`)}(${JSON.stringify(captureId)})`;

export type MarkedPoint = Readonly<{
  /** none: no control the capture can vouch for was there. gone: it left or became something else. unsure: several are alike. */
  state: "none" | "gone" | "unsure" | "found";
  x?: number; y?: number; moved?: boolean; inView?: boolean; covered?: string;
  /** An embedded frame: its content's corner in this viewport then and now. */
  frame?: Readonly<{ was: readonly [number, number]; now: readonly [number, number] }>;
}>;

/** Finds the control that was at a point of the capture (in the frame's viewport then) and where that point on it is now.
 * With `keep`, reads the control found before again, so a second look is about the same one. */
export const findExpression = (captureId: string, x: number, y: number, keep = false): string => `${readingFunction("find", "id,x,y,keep", String.raw`
  const capture=world.get(id);
  if(!capture)return {state:'none'};
  const key=x+','+y;let kept=keep&&capture.kept&&capture.kept.key===key?capture.kept:undefined;
  if(!kept){
    const under=[];
    capture.marks.forEach((mark,i)=>{if(!mark.absent&&mark.boxes.some(([left,topEdge,w,h])=>x>=left&&y>=topEdge&&x<=left+w&&y<=topEdge+h))under.push(i);});
    const outer=new Set();
    for(const i of under)for(let up=capture.marks[i].up;up>=0;up=capture.marks[up].up)outer.add(up);
    let inner=under.filter(i=>!outer.has(i));
    // One control over another: it shows everywhere in its box, and the other's box reaches all around it.
    if(inner.length>1){
      const holds=(big,small)=>big.x<=small.x+1&&big.y<=small.y+1&&big.x+big.width>=small.x+small.width-1&&big.y+big.height>=small.y+small.height-1;
      const over=inner.filter(i=>capture.marks[i].shown&&inner.every(j=>j===i||holds(capture.marks[j],capture.marks[i])));
      if(over.length===1)inner=over;
    }
    if(inner.length!==1)return {state:'none'};
    const mark=capture.marks[inner[0]];
    if(!mark.shown)return {state:'none'};
    const original=mark.ref.deref(),tag=original?original.tagName:undefined,alike=[];
    walk((element,pointer)=>{
      const clickable=points(element);
      if((!tag||element.tagName===tag)&&control(element,pointer,clickable)&&signature(element)===mark.signature){const rect=element.getBoundingClientRect();if(rect.width>0&&rect.height>0)alike.push(element);}
      return clickable;
    });
    let element;
    if(!alike.length)return {state:'gone'};
    if(alike.length===1&&mark.twins===1)element=alike[0];
    else{
      const matching=alike.filter(item=>around(item)===mark.around);
      if(!matching.length)return {state:'gone'};
      // Alike in every way that can be read: the very one, while nothing around it was rewritten.
      if(matching.length>1&&!(matching.includes(original)&&wide(original)===mark.wide))return {state:'unsure'};
      element=matching.length>1?original:matching[0];
    }
    kept=capture.kept={key,mark,element,signature:signature(element,true)};
  }
  const {mark,element}=kept;
  if(!element.isConnected||signature(element,true)!==kept.signature)return {state:'gone'};
  const rect=element.getBoundingClientRect(),close=(a,b)=>Math.abs(a-b)<.5;
  if(!(rect.width>0&&rect.height>0))return {state:'gone'};
  const moved=!(close(rect.left,mark.x)&&close(rect.top,mark.y)&&close(rect.width,mark.width)&&close(rect.height,mark.height));
  let at=[x,y];
  if(mark.frame)at=[rect.left+x-mark.x,rect.top+y-mark.y];
  else if(moved){
    const boxes=element.getClientRects(),box=boxes[0];
    if(boxes.length>1||mark.boxes.length>1)at=[box.left+box.width/2,box.top+box.height/2];
    else{
      // The same distance from the nearer edge when the control kept its look and only grew, the same share of it otherwise.
      const along=(point,start,size,now,length)=>close(size,length)?now+point-start:now+(point-start)/size*length;
      at=[along(x,mark.x,mark.width,rect.left,rect.width),along(y,mark.y,mark.height,rect.top,rect.height)];
    }
  }
  const [px,py]=at,inView=px>=0&&py>=0&&px<innerWidth&&py<innerHeight,hit=inView?top(px,py):null;
  let covered;
  if(inView&&!inside(hit,element)){
    if(!hit)return {state:'none'};
    covered=hit.tagName.toLowerCase()+(hit.id?'#'+hit.id.slice(0,40):'')+(hit.getAttribute('role')?'[role='+hit.getAttribute('role').slice(0,40)+']':'');
    const text=clean(hit.getAttribute('aria-label')||hit.textContent,60);if(text)covered+=' "'+text+'"';
  }
  return {state:'found',x:px,y:py,moved,inView,...(covered?{covered}:{}),...(mark.frame?{frame:{was:[mark.x+mark.inset[0],mark.y+mark.inset[1]],now:[rect.left+mark.inset[0],rect.top+mark.inset[1]]}}:{})};`)}(${JSON.stringify(captureId)},${x},${y},${keep})`;

/** The element the last find settled on, for its node id. */
export const keptExpression = (captureId: string): string => `(globalThis.newtonMarks?.get(${JSON.stringify(captureId)})?.kept?.element??null)`;

/** Whether what shows at a point is the element the last find settled on (a frame, for a point inside it). */
export const keptShowsExpression = (captureId: string, x: number, y: number): string => `${readingFunction("shows", "id,x,y", "const element=world.get(id)?.kept?.element;return !!element&&inside(top(x,y),element);")}(${JSON.stringify(captureId)},${x},${y})`;
