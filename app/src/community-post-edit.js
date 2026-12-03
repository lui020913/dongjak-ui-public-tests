// Edit only the existing post text; no new post, attachment or location mutation.
export function mountCommunityPostEditor(host,post,{save,onSaved,onClose,doc=host.ownerDocument}={}){
 if(!post?.mine||!post.shared)return null;
 const el=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const form=el('form','dj-community-edit-form');form.setAttribute('aria-label','게시물 수정');
 const title=el('input');title.required=true;title.maxLength=70;title.value=post.title;title.setAttribute('aria-label','제목');
 const body=el('textarea');body.required=true;body.maxLength=1200;body.rows=5;body.value=post.body;body.setAttribute('aria-label','내용');
 const note=el('p','dj-community-edit-note','사진, 위치, 댓글과 공감은 유지됩니다. 수정 내용은 AI 검수 후 반영됩니다.');
 const status=el('p','dj-community-edit-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const controls=el('div','dj-community-edit-actions'),cancel=el('button','','취소'),submit=el('button','','수정 완료');cancel.type='button';submit.type='submit';controls.append(cancel,submit);
 const label=(name,input)=>{const l=el('label','dj-community-edit-field',name);l.append(input);return l;};
 form.append(el('h3','','게시물 수정'),label('제목',title),label('내용',body),note,status,controls);
 let pending=false;cancel.addEventListener('click',()=>{if(!pending)onClose?.();});
 form.addEventListener('submit',async e=>{e.preventDefault();if(pending)return;const next={title:title.value.trim(),body:body.value.trim()};if(!next.title||!next.body){status.textContent='제목과 내용을 입력해 주세요.';return;}
  if(next.title===post.title&&next.body===post.body){status.textContent='변경된 내용이 없습니다.';return;}
  pending=true;cancel.disabled=submit.disabled=title.disabled=body.disabled=true;status.textContent='수정 내용을 검사하고 있습니다…';
  try{await save(post.id,next);onSaved?.();}catch(error){status.textContent=error?.message||'수정하지 못했습니다. 기존 글은 유지됩니다.';}finally{pending=false;cancel.disabled=submit.disabled=title.disabled=body.disabled=false;}
 });
 host.append(form);return form;
}
