/** Controls the accessibility tree leaves out, as `[element, name, role, checked]`. A checkbox or radio hidden whole under
 * the label drawn for it (shops' filters, mostly) is its label, with the role and state of the hidden one. An element
 * without a role that acts like a button (pointer cursor, onclick or tabindex, a visible name, no control in it) is a
 * "clickable". Read-only and bounded; names are what shows. */
export const UNLISTED_CONTROLS = `(most,scan)=>{
  const W=innerWidth,H=innerHeight,native="a,button,input,select,textarea,summary,label,option,[contenteditable],[role=button],[role=link],[role=menuitem],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=option],[role=textbox],[role=combobox],[role=slider]";
  const label=el=>(el.getAttribute("aria-label")||el.innerText||el.title||"").replace(/\\s+/g," ").trim().slice(0,120);
  const visible=el=>{const r=el.getBoundingClientRect();return r.width>=8&&r.height>=8&&r.bottom>0&&r.top<H*3&&r.right>0&&r.left<W;};
  const items=[];let scanned=0,incomplete=false;
  for(const el of document.querySelectorAll("label")){
    const real=el.control;
    if(!real||real.localName!=="input"||!/^(checkbox|radio)$/.test(real.type)||real.checkVisibility({visibilityProperty:true})||!visible(el))continue;
    if(items.length>=most){incomplete=true;break;}
    const name=label(el);if(name)items.push([el,name,real.type,real.checked]);
  }
  const choices=items.length;
  for(const el of document.body?document.body.querySelectorAll("*"):[]){
    if(++scanned>scan||items.length-choices>=most){incomplete=true;break;}
    if(el.matches(native)||el.closest(native)||el.querySelector(native))continue;
    if(!(el.hasAttribute("onclick")||el.hasAttribute("tabindex")&&el.tabIndex>=0)){
      if(getComputedStyle(el).cursor!=="pointer")continue;
      if(el.parentElement&&getComputedStyle(el.parentElement).cursor==="pointer")continue;
    }
    if(!visible(el))continue;
    const name=label(el);if(name)items.push([el,name,"clickable",undefined]);
  }
  return {items,incomplete};
}`;
