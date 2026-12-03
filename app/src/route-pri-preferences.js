import {TEAM_FACTORS,CURRENT_SIX_FACTORS} from './pri-data.mjs';
import {normalizeRoutePriFactors} from './pri-route-exposure.mjs';
import './route-pri-preferences.css';

// One in-flow disclosure and one committed/draft selection per document.
// The same node moves between the native route card and the V3 mobile shadow root.
const controllers=new WeakMap();

export function getRoutePriPreferences(doc=document){
  const existing=controllers.get(doc);
  if(existing)return existing;

  let selected=[...CURRENT_SIX_FACTORS],expanded=false;
  let onApply=null,onExpansion=null,footer=null;

  const element=doc.createElement('section');
  element.className='dj-route-pri-preferences';
  element.setAttribute('aria-label','보행안전 PRI 평가 항목');

  const trigger=doc.createElement('button');
  trigger.type='button';
  trigger.className='dj-route-pri-trigger';
  trigger.setAttribute('aria-expanded','false');
  trigger.innerHTML='<span>PRI 평가 항목 · 6/6</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

  const body=doc.createElement('div');
  body.className='dj-route-pri-body';
  body.hidden=true;
  body.id='dj-route-pri-preferences-body';
  trigger.setAttribute('aria-controls',body.id);

  const summary=doc.createElement('div');
  summary.className='dj-route-pri-summary';
  const countLabel=doc.createElement('span');
  countLabel.setAttribute('aria-live','polite');
  const selectAll=doc.createElement('button');
  selectAll.type='button';
  selectAll.dataset.priAll='';
  selectAll.textContent='모두 선택';
  summary.append(countLabel,selectAll);

  const list=doc.createElement('div');
  list.className='dj-route-pri-factors';
  list.setAttribute('role','group');
  list.setAttribute('aria-label','보행안전 평가 지표');
  for(const factor of TEAM_FACTORS){
    const label=doc.createElement('label');
    const input=doc.createElement('input');
    const name=doc.createElement('span');
    input.type='checkbox';
    input.value=factor.id;
    input.checked=selected.includes(factor.id);
    name.textContent=factor.label;
    label.append(input,name);
    list.append(label);
  }
  const inputs=[...list.querySelectorAll('input')];

  const note=doc.createElement('p');
  note.className='dj-route-pri-note';
  note.textContent='상도1동 조사 자료에 한해 기존 도보 경로 후보를 비교합니다. 선택 지표의 자료가 부족한 구간은 미평가로 표시하며, 안전한 통행을 보장하지 않습니다.';

  const actions=doc.createElement('div');
  actions.className='dj-route-pri-actions';
  const cancel=doc.createElement('button');
  cancel.type='button';
  cancel.dataset.priCancel='';
  cancel.textContent='취소';
  const apply=doc.createElement('button');
  apply.type='button';
  apply.dataset.priApply='';
  apply.textContent='적용';
  actions.append(cancel,apply);
  body.append(summary,list,note,actions);
  element.append(trigger,body);

  const draft=()=>inputs.filter(input=>input.checked).map(input=>input.value);
  const sync=()=>{
    const count=draft().length;
    countLabel.textContent=count+' / '+inputs.length+'개 선택';
    trigger.querySelector('span').textContent='PRI 평가 항목 · '+selected.length+'/'+inputs.length;
    apply.disabled=count===0;
    selectAll.disabled=count===inputs.length;
  };
  const isOpen=()=>expanded;
  const finish=()=>{
    for(const input of inputs)input.checked=selected.includes(input.value);
    expanded=false;
    body.hidden=true;
    if(footer)footer.hidden=true;
    delete element.dataset.expanded;
    trigger.setAttribute('aria-expanded','false');
    sync();
    onExpansion?.(false);
  };
  const open=()=>{
    if(isOpen())return;
    for(const input of inputs)input.checked=selected.includes(input.value);
    expanded=true;
    body.hidden=false;
    if(footer)footer.hidden=false;
    element.dataset.expanded='';
    trigger.setAttribute('aria-expanded','true');
    sync();
    onExpansion?.(true);
  };
  const close=()=>{if(isOpen())finish();};

  trigger.addEventListener('click',()=>{if(isOpen())close();else open();});
  list.addEventListener('change',sync);
  selectAll.addEventListener('click',()=>{for(const input of inputs)input.checked=true;sync();});
  cancel.addEventListener('click',close);
  apply.addEventListener('click',()=>{
    if(apply.disabled)return;
    const next=normalizeRoutePriFactors(draft());
    const changed=next.join(',')!==selected.join(',');
    selected=next;
    finish();if(changed)onApply?.([...selected]);
  });

  sync();
  const controller={
    element,
    mount(parent,actionsParent=null){
      if(footer&&footer!==actionsParent)footer.hidden=true;
      if(parent&&element.parentNode!==parent)parent.append(element);
      footer=actionsParent;
      const destination=footer||body;
      if(actions.parentNode!==destination)destination.append(actions);
      if(footer)footer.hidden=!expanded;
      return element;
    },
    close,
    isOpen,
    getSelected:()=>[...selected],
    setCallbacks(callbacks={}){
      if(Object.prototype.hasOwnProperty.call(callbacks,'onApply'))onApply=callbacks.onApply;
      if(Object.prototype.hasOwnProperty.call(callbacks,'onExpansion'))onExpansion=callbacks.onExpansion;
    }
  };
  controllers.set(doc,controller);
  return controller;
}
