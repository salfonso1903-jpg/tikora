import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const html=readFileSync("www/index.html","utf8");
const css=readFileSync("www/style.css","utf8");
const app=readFileSync("www/app.js","utf8");
const play=readFileSync("www/play.js","utf8");
const adminJs=readFileSync("www/play-admin.js","utf8");
const migration=readFileSync("supabase/migrations/20261220195000_tikora_play_moderation_admin.sql","utf8");
const atomicMigration=readFileSync("supabase/migrations/20261220201000_tikora_play_atomic_publish.sql","utf8");
const reportMigration=readFileSync("supabase/migrations/20261220202000_tikora_report_quarantine.sql","utf8");
const pkg=readFileSync("package.json","utf8");
const playMediaMigration=readFileSync("supabase/migrations/20261220211000_tikora_play_media_bucket.sql","utf8");
const playFormatsMigration=readFileSync("supabase/migrations/20261220212000_tikora_play_supported_formats.sql","utf8");
const providerMigration=readFileSync("supabase/migrations/20261220210000_tikora_play_provider_results.sql","utf8");
const scanFunction=readFileSync("supabase/functions/tikora-play-scan/index.ts","utf8");
const checks=[
 ["main navigation keeps the previous route for Android back",!app.slice(0,app.indexOf("// Bind login immediately")).includes("window.tikoraCurrentScreen=name;")],
 ["light theme text is readable on light screens and excludes dark PLAY",(()=>{const selector="body:not(.tikora-dark-mode) .screen:not(#profile):not(.billingScreen):not(.tikoraPlayScreen):not(#tikoraPlayAdmin)";const start=css.indexOf(selector);const end=css.indexOf("}",start);return start>=0&&end>start&&css.slice(start,end).includes("color:#262626!important;")})()],
 ["TIKORA PLAY retains its dark surface text",css.includes(".tikoraPlayScreen{")&&css.includes("background:#080a14!important;color:#f7f5ff!important;")],
 ["static app screens",["home","profile","live","tikoraPlay"].every(id=>html.includes('id="'+id+'"'))],
 ["PLAY has its own bottom navigation",html.includes('id="playBottomNav"')&&["home","videos","shorts","live","channels"].every(tab=>html.includes('data-play-tab="'+tab+'"'))],
 ["global TIKORA navigation is hidden while PLAY is open",app.includes("const playMode=name===\"tikoraPlay\"")&&app.includes("hideGlobalNav=liveMode||playMode")&&readFileSync("www/style.css","utf8").includes("body.screen-play #nav{display:none!important}")],
 ["PLAY bottom navigation tracks the active tab",play.includes('root.querySelectorAll("#playBottomNav [data-play-tab]")')&&play.includes('button.setAttribute("aria-current","page")')],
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
 [ "PLAY publish/reject decisions are server-side only",adminJs.includes('body: { action: decision, post_id: row.post_id, review_note: note.trim() }')&&adminJs.includes('body: { action: decision, post_id: row.post_id, review_note: note.trim() }')&&scanFunction.includes('action === "approve" || action === "remove"') ],
 [ "PLAY rights upload records include moderation status and flags",app.includes("status:initialRightsStatus")&&app.includes("auto_flags:autoFlags") ],
 [ "PLAY pending posts are hidden by row-level security",migration.includes("tikora_hide_unapproved_play_posts") ],
 [ "PLAY copyright and serious-safety reports quarantine content",reportMigration.includes("after insert on public.reports")&&reportMigration.includes("user_report:") ],
 [ "PLAY post and copyright record are created atomically",app.includes('rpc("tikora_publish_play_post"')&&atomicMigration.includes("returns uuid")&&atomicMigration.includes("insert into public.tikora_play_rights") ],
 [ "PLAY media uses resumable TUS uploads",app.includes("uploadTikoraPlayMediaResumable")&&pkg.includes('"tus-js-client": "4.3.1"') ],
 [ "PLAY supports Shorts, music video, podcast, trailer and education",["shorts","music_video","podcast","trailer","education"].every(kind=>html.includes('data-play-kind="'+kind+'"')) ],
 [ "PLAY expanded categories are query-filtered",play.includes("matchesKind(p,kind)")&&play.includes('"shorts","education"].includes(state.tab)') ],
 ["PLAY categories have independent browser history",play.includes('history.pushState({tikoraScreen:"tikoraPlay",tikoraPlayTab:tab}')&&app.includes('setTab(event.state?.tikoraPlayTab||"home",{fromPop:true})')],
 ["PLAY hero is a touch-swipable carousel",play.includes("playHeroTrack")&&play.includes("touchstart")&&play.includes("data-hero-dot")],
 ["PLAY media uses private 5 GiB resumable quarantine",app.includes('bucketName:"tikora-play-quarantine"')&&readFileSync("supabase/migrations/20261220220000_tikora_play_quarantine_private_5gb.sql","utf8").includes("public = false")&&readFileSync("supabase/migrations/20261220220000_tikora_play_quarantine_private_5gb.sql","utf8").includes("5368709120")&&app.includes("5*1024*1024*1024")],
 ["PLAY every upload remains private until moderation review",app.includes('const initialRightsStatus="under_review"')&&app.includes('functions.invoke("tikora-play-scan"')&&app.includes('"quarantine://"+path')],
 ["PLAY public files are only promoted by server-side moderation",readFileSync("supabase/migrations/20261220221000_tikora_play_only_server_promotes_public_media.sql","utf8").includes("drop policy if exists tikora_play_media_owner_insert")&&scanFunction.includes('destinationBucket: "tikora-play-media"')],
 ["PLAY copyright complaints use server-side quarantine",app.includes('action:"quarantine-report"')&&scanFunction.includes('action === "quarantine-report"')],
 ["PLAY provider scan function is available in source",scanFunction.includes("HIVE_VISUAL_API_KEY")&&scanFunction.includes("ACRCLOUD_API_TOKEN")&&scanFunction.includes("collectVisualFindings")],
 ["PLAY provider statuses persist in database",providerMigration.includes("moderation_providers jsonb")&&providerMigration.includes("moderation_findings jsonb")],
 ["PLAY admin can refresh provider scan results",adminJs.includes('id="playAdminScanRefresh"')&&adminJs.includes('action: "refresh"')],
 ["PLAY storage accepts common file formats",playFormatsMigration.includes("video/x-matroska")&&playFormatsMigration.includes("video/x-ms-wmv")&&playFormatsMigration.includes("audio/flac")]
];
for(const [name,ok] of checks){console.log((ok?"PASS ":"FAIL ")+name);if(!ok)process.exitCode=1;}
assert.equal(checks.every(x=>x[1]),true,"TIKORA smoke checks failed");
