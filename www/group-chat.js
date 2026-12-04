export function createGroupChat({client,$,esc,toast,getUser,showScreen}){
 let activeGroupId=null, activeChannel=null, pollTimer=null, busy=false;
 let dialogGroupId=null, selectedUsers=new Map(), searchTimer=null;
 const byId=id=>document.getElementById(id);
 function stopRealtime(){
  if(activeChannel){client.removeChannel(activeChannel);activeChannel=null}
  if(pollTimer){clearInterval(pollTimer);pollTimer=null}
 }
 function cleanup(){stopRealtime();activeGroupId=null;busy=false}
 function setInboxVisible(visible){
  const groupList=$("groupInboxList"),newBtn=$("newGroupBtn");
  if(groupList)groupList.hidden=!visible;
  if(newBtn)newBtn.hidden=!visible;
 }
 async function loadGroupInbox(){
  const box=$("groupInboxList"),u=getUser();
  if(!box)return;
  setInboxVisible(true);
  if($("inboxList"))$("inboxList").hidden=false;
  if(!u?.id){box.innerHTML="";return}
  box.innerHTML='<p class="groupInboxHint">Grup sohbetleri yükleniyor…</p>';
  const memberResult=await client.from("group_members").select("group_id").eq("user_id",u.id);
  if(memberResult.error){box.innerHTML='<p class="groupInboxHint">Gruplar yüklenemedi: '+esc(memberResult.error.message)+'</p>';return}
  const ids=[...new Set((memberResult.data||[]).map(x=>x.group_id).filter(Boolean))];
  if(!ids.length){box.innerHTML='<p class="groupInboxHint">Henüz grup sohbetin yok. Yeni grup oluşturarak başlayabilirsin.</p>';return}
  const [groupsResult,messagesResult]=await Promise.all([
   client.from("chat_groups").select("id,name,created_by,created_at").in("id",ids).order("created_at",{ascending:false}),
   client.from("group_messages").select("id,group_id,sender_id,content,created_at").in("group_id",ids).order("created_at",{ascending:false}).limit(200)
  ]);
  if(groupsResult.error||messagesResult.error){box.innerHTML='<p class="groupInboxHint">Grup sohbetleri alınamadı: '+esc((groupsResult.error||messagesResult.error).message)+'</p>';return}
  const latest={};(messagesResult.data||[]).forEach(m=>{if(!latest[m.group_id])latest[m.group_id]=m});
  const senderIds=[...new Set(Object.values(latest).map(m=>m.sender_id).filter(Boolean))];
  let people={};
  if(senderIds.length){const p=await client.from("profiles").select("id,username").in("id",senderIds);people=Object.fromEntries((p.data||[]).map(x=>[x.id,x.username]))}
  box.innerHTML=(groupsResult.data||[]).map(g=>{
   const m=latest[g.id],preview=m?(m.sender_id===u.id?"Sen: ":"")+(m.content||""):"Henüz mesaj yok";
   return '<button type="button" class="groupThread" data-group-id="'+esc(g.id)+'"><span class="groupAvatar">👥</span><span class="groupThreadText"><b>'+esc(g.name||"Grup")+'</b><small>'+esc(preview)+'</small></span><time>'+(m?new Date(m.created_at).toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"}):"")+'</time></button>';
  }).join("")||'<p class="groupInboxHint">Henüz grup sohbetin yok.</p>';
  box.querySelectorAll("[data-group-id]").forEach(row=>row.addEventListener("click",()=>openGroupChat(row.dataset.groupId)));
 }
 function renderMessage(m,names){
  const u=getUser(),mine=m.sender_id===u?.id,name=names[m.sender_id]||"Kullanıcı";
  return '<div class="groupMessageRow '+(mine?"outgoing":"incoming")+'" data-group-message-id="'+esc(m.id)+'"><small>'+esc(mine?"Sen":name)+'</small><p>'+esc(m.content||"").replace(/\n/g,"<br>")+'</p><time>'+new Date(m.created_at).toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"})+'</time></div>';
 }
 function appendMessage(m,names){
  if(activeGroupId!==m.group_id)return;
  const history=$("groupChatHistory");if(!history||history.querySelector('[data-group-message-id="'+m.id+'"]'))return;
  const wrap=document.createElement("div");wrap.innerHTML=renderMessage(m,names);
  if(wrap.firstElementChild){history.appendChild(wrap.firstElementChild);history.scrollTop=history.scrollHeight}
 }
 async function refreshGroupMessages(groupId){
  if(activeGroupId!==groupId)return;
  const history=$("groupChatHistory");if(!history)return;
  const {data,error}=await client.from("group_messages").select("id,group_id,sender_id,content,created_at").eq("group_id",groupId).order("created_at",{ascending:true}).limit(200);
  if(error)return;
  const ids=[...new Set((data||[]).map(m=>m.sender_id).filter(Boolean))];
  let names={};
  if(ids.length){const p=await client.from("profiles").select("id,username").in("id",ids);names=Object.fromEntries((p.data||[]).map(x=>[x.id,x.username]))}
  const existing=new Set([...history.querySelectorAll("[data-group-message-id]")].map(x=>x.dataset.groupMessageId));
  (data||[]).forEach(m=>{if(!existing.has(m.id))appendMessage(m,names)});
 }
 function startRealtime(groupId){
  stopRealtime();
  activeChannel=client.channel("tikora-group-"+groupId)
   .on("postgres_changes",{event:"INSERT",schema:"public",table:"group_messages",filter:"group_id=eq."+groupId},async payload=>{
    if(activeGroupId!==groupId)return;
    const sender=payload.new?.sender_id;let names={};
    if(sender){const p=await client.from("profiles").select("username").eq("id",sender).maybeSingle();names[sender]=p.data?.username||"Kullanıcı"}
    appendMessage(payload.new,names);
   }).subscribe();
  pollTimer=setInterval(()=>refreshGroupMessages(groupId),7000);
 }
 async function openGroupChat(id){
  const u=getUser();if(!u?.id||!id)return;
  cleanup();activeGroupId=id;
  showScreen("messages",{skipInbox:true});
  const groupList=$("groupInboxList"),newBtn=$("newGroupBtn");
  if(groupList)groupList.hidden=true;if(newBtn)newBtn.hidden=true;if($("inboxList"))$("inboxList").hidden=true;
  const box=$("chatArea");if(!box)return;
  box.innerHTML='<p class="empty">Grup sohbeti yükleniyor…</p>';
  const [groupResult,messagesResult]=await Promise.all([
   client.from("chat_groups").select("id,name,created_by").eq("id",id).maybeSingle(),
   client.from("group_messages").select("id,group_id,sender_id,content,created_at").eq("group_id",id).order("created_at",{ascending:true}).limit(200)
  ]);
  if(activeGroupId!==id)return;
  if(groupResult.error||!groupResult.data){box.innerHTML='<p class="empty">Grup açılamadı: '+esc(groupResult.error?.message||"Grup bulunamadı")+'</p>';return}
  if(messagesResult.error){box.innerHTML='<p class="empty">Grup mesajları yüklenemedi: '+esc(messagesResult.error.message)+'</p>';return}
  const ids=[...new Set((messagesResult.data||[]).map(m=>m.sender_id).filter(Boolean))];
  let names={};
  if(ids.length){const p=await client.from("profiles").select("id,username").in("id",ids);names=Object.fromEntries((p.data||[]).map(x=>[x.id,x.username]))}
  const history=(messagesResult.data||[]).map(m=>renderMessage(m,names)).join("");
  const addButton=groupResult.data.created_by===u.id?'<button type="button" id="groupAddMembersBtn">＋ Üye ekle</button>':"";
  box.innerHTML='<div class="groupChatHead"><button type="button" id="backGroupInbox">‹</button><div><b>'+esc(groupResult.data.name||"Grup sohbeti")+'</b><small>Grup mesajları</small></div>'+addButton+'</div><div id="groupChatHistory" class="groupChatHistory">'+(history||'<p class="empty">Henüz mesaj yok. İlk mesajı sen gönder!</p>')+'</div><div class="chatComposer dmComposer groupComposer"><textarea id="groupChatText" placeholder="Gruba mesaj yaz…" rows="1"></textarea><button type="button" id="sendGroupChat" aria-label="Gönder">➤</button></div>';
  $("backGroupInbox").onclick=async()=>{cleanup();box.innerHTML="";setInboxVisible(true);if($("inboxList"))$("inboxList").hidden=false;await loadGroupInbox();};
  $("groupAddMembersBtn")?.addEventListener("click",()=>openGroupDialog(id));
  $("sendGroupChat").onclick=sendGroupMessage;
  $("groupChatText").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendGroupMessage()}});
  const hist=$("groupChatHistory");if(hist)hist.scrollTop=hist.scrollHeight;
  startRealtime(id);
 }
 async function sendGroupMessage(){
  const u=getUser(),input=$("groupChatText"),content=input?.value.trim(),id=activeGroupId,btn=$("sendGroupChat");
  if(!u?.id||!id||!content||busy)return;
  busy=true;if(btn)btn.disabled=true;
  try{
   const {data,error}=await client.from("group_messages").insert({group_id:id,sender_id:u.id,content}).select("id,group_id,sender_id,content,created_at").single();
   if(error)throw error;
   const name=profileName(u.id);
   appendMessage(data,{[u.id]:name});
   input.value="";
  }catch(e){toast("Grup mesajı gönderilemedi: "+(e?.message||"Tekrar dene"))}
  finally{busy=false;if(btn)btn.disabled=false}
 }
 function profileName(id){const u=getUser();return id===u?.id?"Sen":"Kullanıcı"}
 function openGroupDialog(groupId=null){
  const dlg=$("groupComposerDialog");if(!dlg){toast("Grup oluşturma penceresi bulunamadı");return}
  dialogGroupId=groupId;selectedUsers.clear();
  $("groupDialogTitle").textContent=groupId?"Gruba üye ekle":"Yeni grup oluştur";
  $("groupNameField").hidden=!!groupId;
  $("groupNameInput").value="";
  $("groupUserSearch").value="";
  $("groupUserResults").innerHTML='<p class="groupPickerHint">Üye eklemek için kullanıcı adı ara.</p>';
  $("groupSelectedUsers").innerHTML="";
  $("groupSaveBtn").textContent=groupId?"Üyeleri ekle":"Grubu oluştur";
  if(!dlg.open)dlg.showModal();
 }
 function renderSelected(){
  $("groupSelectedUsers").innerHTML=[...selectedUsers.entries()].map(([id,name])=>'<button type="button" data-remove-group-user="'+esc(id)+'">× '+esc(name)+'</button>').join("");
 }
 async function searchUsers(){
  const q=$("groupUserSearch").value.trim(),u=getUser();
  if(q.length<2){$("groupUserResults").innerHTML='<p class="groupPickerHint">En az 2 harf yaz.</p>';return}
  $("groupUserResults").innerHTML='<p class="groupPickerHint">Kullanıcılar aranıyor…</p>';
  const {data,error}=await client.from("profiles").select("id,username,avatar_url").ilike("username","%"+q.replace(/[%_]/g,"\\$&")+"%").neq("id",u.id).limit(15);
  if(error){$("groupUserResults").innerHTML='<p class="groupPickerHint">Arama yapılamadı: '+esc(error.message)+'</p>';return}
  $("groupUserResults").innerHTML=(data||[]).map(p=>'<button type="button" class="groupUserResult" data-group-user="'+esc(p.id)+'" data-group-username="'+esc(p.username||"kullanıcı")+'"><span class="groupAvatar">👤</span><b>@'+esc(p.username||"kullanıcı")+'</b><span>'+(selectedUsers.has(p.id)?"Seçildi":"Ekle")+'</span></button>').join("")||'<p class="groupPickerHint">Kullanıcı bulunamadı.</p>';
 }
 async function saveGroup(){
  const u=getUser();if(!u?.id)return;
  const groupId=dialogGroupId;
  const save=$("groupSaveBtn");if(save)save.disabled=true;
  try{
   let id=groupId;
   if(!id){
    const name=$("groupNameInput").value.trim();
    if(name.length<2||name.length>60){toast("Grup adı 2–60 karakter olmalı");return}
    const created=await client.from("chat_groups").insert({name,created_by:u.id}).select("id").single();
    if(created.error)throw created.error;
    id=created.data.id;
    const ownerJoin=await client.from("group_members").insert({group_id:id,user_id:u.id,role:"member"});
    if(ownerJoin.error)throw ownerJoin.error;
   }
   let added=0,failed=[];
   for(const [memberId,name] of selectedUsers){
    const result=await client.from("group_members").insert({group_id:id,user_id:memberId,role:"member"});
    if(result.error){if(String(result.error.code)==="23505")continue;failed.push(name+": "+result.error.message)}else added++;
   }
   $("groupComposerDialog").close();
   toast(failed.length?"Grup hazır; bazı üyeler eklenemedi.":"Grup sohbeti hazır. "+added+" üye eklendi.");
   await loadGroupInbox();
   await openGroupChat(id);
   if(failed.length)console.warn("Grup üye ekleme sonuçları:",failed);
  }catch(e){toast("Grup işlemi tamamlanamadı: "+(e?.message||"Bilinmeyen hata"))}
  finally{if(save)save.disabled=false}
 }
 function bind(){
  $("newGroupBtn")?.addEventListener("click",()=>openGroupDialog());
  $("groupDialogClose")?.addEventListener("click",()=> $("groupComposerDialog").close());
  $("groupSaveBtn")?.addEventListener("click",saveGroup);
  $("groupUserSearch")?.addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(searchUsers,300)});
  $("groupUserResults")?.addEventListener("click",event=>{
   const button=event.target.closest("[data-group-user]");if(!button)return;
   const id=button.dataset.groupUser,name=button.dataset.groupUsername;
   if(selectedUsers.has(id))selectedUsers.delete(id);else if(selectedUsers.size<20)selectedUsers.set(id,name);else{toast("Bir gruba en fazla 20 kişi ekleyebilirsin");return}
   renderSelected();searchUsers();
  });
  $("groupSelectedUsers")?.addEventListener("click",event=>{
   const button=event.target.closest("[data-remove-group-user]");if(!button)return;
   selectedUsers.delete(button.dataset.removeGroupUser);renderSelected();searchUsers();
  });
 }
 bind();
 return {loadGroupInbox,openGroupChat,openCreateGroup:()=>openGroupDialog(),cleanup};
}