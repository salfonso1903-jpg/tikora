import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const html=readFileSync("www/index.html","utf8");
const app=readFileSync("www/app.js","utf8");
const play=readFileSync("www/play.js","utf8");
const adminJs=readFileSync("www/play-admin.js","utf8");
const migration=readFileSync("supabase/migrations/20261220195000_tikora_play_moderation_admin.sql","utf8");
const atomicMigration=readFileSync("supabase/migrations/20261220201000_tikora_play_atomic_publish.sql","utf8");
const reportMigration=readFileSync("supabase/migrations/20261220202000_tikora_report_quarantine.sql","utf8");
const providerMigration=readFileSync("supabase/migrations/20261220213000_tikora_play_provider_scanning.sql","utf8");
const scanner=readFileSync("supabase/functions/tikora-play-scan/index.ts","utf8");
const pkg=readFileSync("package.json","utf8");
const checks=[
 ["static app screens",["home","profile","live","tikoraPlay"].every(id=>html.includes('id="'+id+'"'))],
 ["PLAY back control is wired",play.includes('$("tikoraPlayBack")?.addEventListener("click"')],
 ["PLAY tab navigation is delegated",play.includes('closest("[data-play-tab]")')],
 ["PLAY video cards open a player",play.includes('closest("[data-play-video]")')&&play.includes("function openVideo(")],
 ["PLAY live cards invoke join/start",play.includes('closest("[data-play-live]")')],
 ["PLAY upload action is connected",play.includes('closest("[data-play-upload]")')&&app.includes("onUpload:()=>openTikoraVideoUpload()")],
 ["PLAY search updates only result grid",play.includes('root.querySelector(".playVideoGrid")')&&!/if\(event\.target\.id==="playSearchInput"\)\{[\s\S]{0,250}?render\(\)/.test(play)],
 ["live back button is wired",app.includes('getElementById("liveBackBtn")?.addEventListener("click"')],
 ["live back remembers entry screen",app.includes("window.tikoraLiveReturnScreen=window.tikoraCurrentScreen||\"profile\"")],
 ["profile action buttons are wired",["savedBtn","friendRequestsBtn","settingsBtn","blockedBtn"].every(id=>app.includes('$("'+id+'")'))],
 ["home feed has cache and request deduplication",app.includes('loadState.feedPromise')&&app.includes('loadState.feedLoadedAt')],
 ["home feed has timeout/retry path",app.includes('Akış sunucudan zamanında yanıt vermedi')&&app.includes('id="retryFeed"')],
 ["story list has request deduplication",app.includes('loadState.storiesPromise')],
 ["no literal escaped newline remains in upload modal",!html.includes('>\\n<div id="postMediaEditor">')],
 ["PLAY rights declaration UI exists",["playContentKind","playRightsBasis","playRightsAgree","playLicenseUrl","playRightsEvidence"].every(id=>html.includes('id="'+id+'"'))],
 ["PLAY uploads persist rights metadata atomically",app.includes('rpc("tikora_publish_play_post"')&&app.includes("p_content_kind:kind")],
 ["PLAY audio uploads are supported",app.includes('file.type.startsWith("audio/")?"audio"')],
 ["PLAY copyright report action exists",play.includes("Telif / hak ihlali bildir")&&play.includes('type:"copyright"')],
 ["PLAY categories include movies series cartoons music",["movie","series","cartoon","music"].every(kind=>html.includes('data-play-kind="'+kind+'"'))]
,
 ["PLAY audio feed uses audio player",app.includes('p.media_type==="audio"')&&app.includes('<audio class="postMedia"')],
 ["PLAY audio catalog query includes audio posts",play.includes('.in("media_type",["video","audio"])')],
 ["PLAY active rights metadata is filtered",play.includes('rightsOf(p).status==="active"')],
 [ "PLAY admin screen and entry point exist",html.includes('id="tikoraPlayAdmin"')&&html.includes('id="tikoraPlayAdminButton"')&&app.includes("initTikoraPlayAdmin") ],
 [ "PLAY administrator access is checked on the server",app.includes("tikoraPlayAdminController?.checkAccess")&&adminJs.includes('rpc("tikora_is_admin")') ],
 [ "PLAY pending uploads are approved/rejected by admin",adminJs.includes('decision === "approve" ? "active" : "removed"')&&adminJs.includes("reviewed_by: user.id") ],
 [ "PLAY rights upload records include moderation status and flags",app.includes("status:initialRightsStatus")&&app.includes("auto_flags:autoFlags") ],
 [ "PLAY pending posts are hidden by row-level security",migration.includes("tikora_hide_unapproved_play_posts") ],
 [ "PLAY copyright and serious-safety reports quarantine content",reportMigration.includes("after insert on public.reports")&&reportMigration.includes("user_report:") ],
 [ "PLAY post and copyright record are created atomically",app.includes('rpc("tikora_publish_play_post"')&&atomicMigration.includes("returns uuid")&&atomicMigration.includes("insert into public.tikora_play_rights") ],
 [ "PLAY media uses resumable TUS uploads",app.includes("uploadTikoraPlayMediaResumable")&&pkg.includes('"tus-js-client": "4.3.1"') ],
 [ "PLAY supports Shorts, music video, podcast, trailer and education",["shorts","music_video","podcast","trailer","education"].every(kind=>html.includes('data-play-kind="'+kind+'"')) ],
 [ "PLAY expanded categories are query-filtered",play.includes("matchesKind(p,kind)")&&play.includes('"shorts","education"].includes(state.tab)') ],
 [ "PLAY hero supports touch swiping and visible slide state",play.includes("touchstart")&&play.includes("touchend")&&play.includes("heroIndex") ],
 [ "PLAY tab history is restored on Android/back navigation",app.includes("tikoraPlayTab")&&app.includes("tikoraCurrentScreen===\"tikoraPlay\"") ],
 [ "PLAY uploads are stored in private quarantine",app.includes('uploadTikoraPlayMediaResumable(file,path,"tikora-play-quarantine")')&&app.includes('storage://tikora-play-quarantine/')&&providerMigration.includes("public=false") ],
 [ "PLAY uploads always require scanning before publication",app.includes('const initialRightsStatus=isPlay?"under_review":"active"')&&app.includes('functions.invoke("tikora-play-scan"') ],
 [ "PLAY scanner integrates ACRCloud copyright matching",scanner.includes("ACRCLOUD_BEARER_TOKEN")&&scanner.includes("/api/fs-containers/")&&scanner.includes("audio_url") ],
 [ "PLAY scanner integrates Hive visual/audio/text safety checks",scanner.includes("HIVE_API_KEY")&&scanner.includes("api.hivemoderation.com/api/v2/task/async")&&scanner.includes("visual")&&scanner.includes("audio") ],
 [ "PLAY callback is HMAC-protected",scanner.includes("hmacToken")&&scanner.includes("hive-callback") ],
 [ "PLAY content is published only after all scan states clear",scanner.includes('rights.fingerprint_status === "clear"')&&scanner.includes('rights.visual_safety_status === "clear"')&&scanner.includes('rights.audio_safety_status === "clear"')&&scanner.includes('rights.text_safety_status === "clear"') ],
 [ "PLAY flagged items remain hidden and admin can approve/reject via scanner",adminJs.includes('functions.invoke("tikora-play-scan"')&&scanner.includes('action === "approve"')&&scanner.includes('action === "reject"') ],
 [ "PLAY safety reports move existing public media to private quarantine",play.includes('action:"quarantine-reported"')&&scanner.includes('action === "quarantine-reported"') ]

];
for(const [name,ok] of checks){console.log((ok?"PASS ":"FAIL ")+name);if(!ok)process.exitCode=1;}
assert.equal(checks.every(x=>x[1]),true,"TIKORA smoke checks failed");
