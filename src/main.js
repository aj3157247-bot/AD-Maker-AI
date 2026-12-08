import { createRealRenderer, buildRealShots } from "./real.js";
import { canEncodeOffline, encodeOffline, mixForExport } from "./offline.js";
import { remuxVideoWithVoice } from "./rawmux.js";
import "./style.css";
import { normalizeStory, buildLocalStory, buildTimeline, computeEnvelope, createStoryRenderer } from "./story.js";
import { buildLocalStoryboard, normalizeStoryboard, enrichStoryboard, createAnimatedRenderer } from "./animation.js";

const state = {
  assets: [],
  assetDurations: [],
  style: "youtube_short",
  platform: "youtube_short",
  language: "fa",
  duration: 15,
  script: "",
  scriptMode: "ai",
  buildMode: "story",
  wizStep: 1,
  customScript: "",
  activeView: "preview",
  busy: false,
  voiceBlob: null,
  lastVideo: null,
  brandColor: "#7c5cff",
  currentStage: 0,
  generated: false,
  voiceMode: "none",
  videoAnalysis: null,
  videoAnalysisBusy: false,
  videoAnalysisJobActive: false,
  conveyorReleased: false,
  backgroundVideoAnalysisPromise: null,
  subtitlesOn: true,
  subtitleColor: "#ffffff",
  quality: "smooth",
  durationAuto: true,
  animStyle: "neon",
  aiImages: true,
  imageAI: null,
  storyboard: null,
  sceneImages: [],
  hijab: false,
  realImages: null,
  realFallback: false,
  story: null,
  storyTl: null,
  storyEnvs: null,
  storyMood: "auto",
  storyCamera: "auto",
  story3d: true
};

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// ---- spoken-text hygiene -------------------------------------------------
// The old UI kept the placeholder "تبلیغ شما" in a hidden field and sent it to the
// AI / fallback script as the brand name, so it was read aloud again and again.
const GENERIC_BRAND = /^(تبلیغ\s*(شما|جدید)|آگهی\s*شما|your\s*ad(vertisement)?|new\s*ad|advertisement|ad)$/i;
function brandName() {
  const v = ($("#brand")?.value || "").trim();
  return GENERIC_BRAND.test(v) ? "" : v;
}
function sanitizeSpoken(text) {
  let s = String(text || "");
  s = s.replace(/```[\s\S]*?```/g, " ")
    .replace(/\[[^\]\n]{0,160}\]/g, " ")
    .replace(/[*_#>`~|]+/g, " ")
    .replace(/\p{Extended_Pictographic}/gu, " ")
    .replace(/^[ \t]*(?:[-•–]|\d+[.)])[ \t]+/gm, "");
  const label = "(?:تبلیغ\\s*شما|تبلیغ\\s*جدید|آگهی\\s*شما|your\\s+ad(?:vertisement)?|voice[- ]?over(?:\\s+script)?|script)";
  s = s.replace(new RegExp("(^|[.!?؟؛\\n])\\s*" + label + "\\s*[:：\\-–—.،,]\\s*", "giu"), "$1 ");
  s = s.replace(/([^\s.!?؟؛:،,…])[ \t]*\n+[ \t]*/g, "$1. ");
  return s.replace(/\s*\n\s*/g, " ").replace(/[ \t]{2,}/g, " ").trim();
}
function isRtlLang() { return ["fa", "ps", "ar", "ur"].includes(state.language); }

const copy = {
  fa: {
    dir: "rtl", langName: "فارسی", brandPlaceholder: "مثلاً بازارک",
    descPlaceholder: "محصول، خدمات، سایت یا اپلیکیشن را توضیح بده. چه مشکلی را حل می‌کند و مهم‌ترین مزیت آن چیست؟",
    ready: "آماده برای ساخت", analyze: "در حال تحلیل اطلاعات و رسانه‌ها...", script: "در حال نوشتن سناریوی تبلیغاتی...",
    voice: "در حال ساخت گویندگی حرفه‌ای...", render: "در حال ساخت و رندر ویدئو...", done: "ویدئوی شما آماده است 🎉",
    missing: "توضیحات محصول یا خدمات را وارد کنید.", fallback: "سناریوی داخلی آماده شد؛ برای تولید AI، کلید OpenRouter را بررسی کنید.",
    voiceFallback: "گویندگی آنلاین در دسترس نبود؛ از صدای مرورگر استفاده می‌شود.", voiceReady: "گویندگی حرفه‌ای آماده شد ✓",
    mediaReady: "رسانه‌ها آماده شدند", noMedia: "بدون رسانه؛ ویدئو با کارت‌های متنی ساخته می‌شود.",
    retry: "تلاش دوباره", noVoice: "ادامه بدون گویندگی", saved: "فایل آماده دانلود است."
  },
  ps: {
    dir: "rtl", langName: "پښتو", brandPlaceholder: "لکه: بازارک",
    descPlaceholder: "محصول، خدمت، وېبپاڼه یا اپلېکېشن تشریح کړئ. کومه ستونزه حل کوي او مهمه ګټه یې څه ده؟",
    ready: "د جوړولو لپاره چمتو", analyze: "د معلوماتو او رسنیو تحلیل روان دی...", script: "اعلاني سناریو جوړېږي...",
    voice: "مسلکي غږ جوړېږي...", render: "ویډیو جوړېږي او رینډر کېږي...", done: "ستاسو اعلان چمتو شو 🎉",
    missing: "د محصول یا خدمت تشریح ولیکئ.", fallback: "داخلي سناریو چمتو شوه؛ د هوش مصنوعی لپاره OpenRouter کلیمه وګورئ.",
    voiceFallback: "آنلاین غږ موجود نه و؛ د براوزر غږ کارول کېږي.", voiceReady: "مسلکي غږ چمتو شو ✓",
    mediaReady: "رسنۍ چمتو شوې", noMedia: "رسنۍ نشته؛ ویډیو د متني کارتونو له لارې جوړېږي.",
    retry: "بیا هڅه", noVoice: "بې له غږه دوام", saved: "فایل د ډاونلوډ لپاره چمتو دی."
  },
  en: {
    dir: "ltr", langName: "English", brandPlaceholder: "e.g. Bazarek",
    descPlaceholder: "Describe the product, service, website or app. What problem does it solve and what is its main benefit?",
    ready: "Ready to create", analyze: "Analyzing your information and media...", script: "Writing your advertising script...",
    voice: "Generating professional voice-over...", render: "Building and rendering the video...", done: "Your advertisement is ready 🎉",
    missing: "Enter a description of the product or service.", fallback: "Local script is ready; check your OpenRouter key for AI generation.",
    voiceFallback: "Online voice generation was unavailable; browser voice will be used.", voiceReady: "Professional voice-over ready ✓",
    mediaReady: "Media prepared", noMedia: "No media added; the video will use text cards.",
    retry: "Retry", noVoice: "Continue without voice", saved: "Your file is ready to download."
  }
};

function t(key) { return copy[state.language]?.[key] || copy.fa[key]; }
function setDir() {
  // The interface stays Persian / right-to-left no matter which language the ad is written in;
  // only the typing fields follow the text direction of what is typed.
  document.documentElement.lang = "fa";
  document.documentElement.dir = "rtl";
  ["#brand", "#desc", "#storyDesc", "#customScript", "#scriptEditor"].forEach(s => { const el = document.querySelector(s); if (el) el.setAttribute("dir", "auto"); });
}

function renderShell() {
  const stages = [
    ["01", "اطلاعات", "شروع"],
    ["02", "سناریو", "AI"],
    ["03", "گویندگی", "صدا"],
    ["04", "صحنه‌ها", "رسانه"],
    ["05", "رندر", "ویدئو"],
    ["06", "آماده", "خروجی"]
  ];
  $("#app").innerHTML = `
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <div class="brandmark">✦</div>
        <div><strong>AD Maker AI</strong><span>استودیوی ساخت تبلیغ</span></div>
      </div>
      <div class="top-actions">
        <div class="top-badge"><i></i><span>AI آماده است</span></div>
        <button id="helpBtn" class="icon-btn" aria-label="راهنما">?</button>
      </div>
    </header>

    <main>
      <section class="hero-card">
        <div class="hero-copy">
          <div class="eyebrow">AI AD STUDIO</div>
          <h1>تبلیغت را <span>حرفه‌ای بساز.</span></h1>
          <p>محصولت را معرفی کن، رسانه‌ها را اضافه کن و بقیه را به هوش مصنوعی بسپار.</p>
          <div class="hero-pills"><span>🎙 گویندگی AI</span><span>✦ سناریوی هوشمند</span><span>▣ خروجی 9:16</span></div>
        </div>
        <div class="hero-art" aria-hidden="true"><div class="hero-phone"><div class="hero-phone-top"></div><div class="hero-play">▶</div><div class="hero-lines"><i></i><i></i><i></i></div></div><div class="glow g1"></div><div class="glow g2"></div></div>
      </section>

      <nav class="workspace-nav" aria-label="بخش‌های AD Maker AI">
        <button type="button" class="workspace-nav-item active" data-focus="studio"><span>🎬</span><b>استودیو</b><small>ساخت تبلیغ</small></button>
        <button type="button" class="workspace-nav-item" data-focus="analysis"><span>🖼️</span><b>رسانه‌ها</b><small>عکس و ویدئو</small></button>
        <button type="button" class="workspace-nav-item" data-focus="script"><span>✦</span><b>سناریو</b><small>تنظیمات نوشتار</small></button>
        <button type="button" class="workspace-nav-item" data-focus="library"><span>▣</span><b>کتابخانه</b><small>ویدئوهای ساخته‌شده</small></button>
      </nav>

      <section class="mobile-workspace focus-studio">
        <section class="setup card">
          <div class="section-head"><div><small>مرحله ۱</small><h2>اطلاعات تبلیغ</h2></div><span class="step-state">شروع سریع</span></div>

          <input id="brand" type="hidden" value="">
          <div class="field focus-core"><label>درباره محصول یا خدمات <b>*</b></label><textarea id="desc" placeholder="چه چیزی می‌فروشی یا چه خدمتی ارائه می‌کنی؟ مزیت اصلی، مخاطب و راه ارتباطی را بنویس..."></textarea><div class="hint">اگر توضیحات کوتاه باشد، هوش مصنوعی آن را متناسب با زمان ویدئو حرفه‌ای‌تر می‌کند.</div></div>

          <div class="quick-grid focus-core">
            <div class="field"><label>زبان تبلیغ</label><select id="lang">
              <option value="en">English</option><option value="ar">العربية</option><option value="tr">Türkçe</option><option value="ur">اردو</option><option value="hi">हिन्दी</option><option value="fa">فارسی</option><option value="ps">پښتو</option><option value="ru">Русский</option><option value="es">Español</option><option value="fr">Français</option><option value="de">Deutsch</option><option value="id">Bahasa Indonesia</option><option value="uz">O‘zbekcha</option>
            </select></div>
            <div class="field"><label>مدت</label><select id="duration"><option value="auto" selected>خودکار (به‌اندازهٔ متن)</option><option value="15">15 ثانیه</option><option value="30">30 ثانیه</option><option value="45">45 ثانیه</option><option value="60">60 ثانیه</option><option value="90">90 ثانیه</option><option value="120">2 دقیقه</option><option value="180">3 دقیقه</option><option value="240">4 دقیقه</option><option value="300">5 دقیقه</option></select></div>
          </div>

          <div class="field focus-core output-type-field">
            <div class="section-tabs">
              <button type="button" class="section-tab active" data-section="story"><span>🎭 انیمیشن ۳بعدی</span></button>
              <button type="button" class="section-tab" data-section="real"><span>🎥 انیمیشن واقعی</span></button>
              <button type="button" class="section-tab" data-section="media"><span>🎬 تبلیغ با رسانه</span></button>
            </div>
          </div>

          <div id="storyPanel" class="story-panel focus-core" hidden>
            <div class="field">
              <div class="field-title"><label for="storyDesc">سناریوی انیمیشن <span class="req">*</span></label></div>
              <textarea id="storyDesc" rows="6" placeholder="مثلاً: یک دختر دنبال فیلم‌ها با دوبله فارسی است اما پیدا نمی‌کند. یک پسر به او می‌گوید اپلیکیشن و وب‌سایت VidPik را استفاده کند و راحت فیلم، سریال و انیمیشن‌ها را با دوبله فارسی دانلود کند."></textarea>
              <div class="ex-chips"><span>نمونه:</span>
                <button type="button" data-ex="یک زن و یک مرد در کافه نشسته‌اند. زن می‌گوید دنبال هدیه برای تولد مادرش است اما وقت ندارد. مرد فروشگاه آنلاین «گل‌بازار» را معرفی می‌کند که همان روز هدیه را درب خانه می‌رساند. زن خوشحال می‌شود و تشکر می‌کند.">🎁 معرفی فروشگاه</button>
                <button type="button" data-ex="یک دختر و یک پسر در پارک هستند. دختر می‌گوید یادگیری انگلیسی برایش سخت است. پسر اپلیکیشن «زبان‌آموز» را نشان می‌دهد که با بازی و داستان انگلیسی یاد می‌دهد. دختر هیجان‌زده می‌شود و می‌گوید از همین امشب شروع می‌کند.">📚 اپلیکیشن آموزشی</button>
                <button type="button" data-ex="یک مرد و یک کودک در اتاق نشیمن هستند. کودک می‌پرسد چرا آسمان آبی است. مرد کمی فکر می‌کند و با شوخی جواب می‌دهد. هر دو می‌خندند.">😄 داستان کوتاه</button>
              </div>
              <div class="hint">شخصیت‌ها (دختر، پسر، مرد، زن، کودک، پدربزرگ، مادربزرگ، نوجوان)، مکان (پارک، کافه، خیابان…) و حال‌وهوا (غروب، شب…) را بنویس. هوش مصنوعی کارگردانی می‌کند: گفتگو، احساس، حرکات، نور و دوربین ۳بعدی؛ و هر شخصیت با صدای خودش حرف می‌زند.</div>
            </div>
            <div class="story3d-opts">
              <div class="opt-title">🎬 تنظیمات سینمایی ۳بعدی <small>Three.js</small></div>
              <div class="opt-row">
                <label>نور و حال‌وهوا
                  <select id="storyMood">
                    <option value="auto">🤖 خودکار (AI انتخاب می‌کند)</option>
                    <option value="day">☀️ روز روشن</option>
                    <option value="sunset">🌇 غروب</option>
                    <option value="night">🌙 شب</option>
                    <option value="neon">💜 نئون</option>
                    <option value="warm">🕯️ گرم و صمیمی</option>
                  </select>
                </label>
                <label class="only-3d">دوربین
                  <select id="storyCamera">
                    <option value="auto">🎥 کارگردان خودکار</option>
                    <option value="orbit">🔄 چرخشی</option>
                    <option value="dolly">➡️ حرکت آرام به جلو</option>
                    <option value="handheld">🤳 روی دست</option>
                    <option value="static">📌 ثابت</option>
                  </select>
                </label>
              </div>
              <label class="anim-toggle only-3d"><input type="checkbox" id="story3dToggle" checked><span>موتور واقعی ۳بعدی (WebGL) — اگر خاموش شود، نسخهٔ ساده استفاده می‌شود</span></label>
            </div>
            <label class="anim-toggle"><input type="checkbox" id="hijabToggle"><span>روسری برای شخصیت‌های زن و دختر (اختیاری)</span></label>
            <div class="voice-legend"><span>🧔 مرد</span><span>👩 زن</span><span>👦 پسر</span><span>👧 دختر</span><span>🧒 کودک</span><span>👴 پدربزرگ</span><span>👵 مادربزرگ</span><span>🧑 نوجوان</span></div>
          </div>

          <div class="field creation-mode-field focus-script">
            <div class="creation-mode-head"><label>حالت ساخت تبلیغ</label><span id="selectedBuildMode">حرفه‌ای · تحلیل + AI</span></div>
            <div class="creation-mode-grid">
              <button type="button" class="creation-mode active" data-build-mode="pro">
                <i>🎬</i><span>ساخت حرفه‌ای</span><small>تحلیل رسانه، سناریوی AI، گویندگی و رندر</small><em>توصیه‌شده</em>
              </button>
              <button type="button" class="creation-mode" data-build-mode="fast">
                <i>⚡</i><span>ساخت سریع</span><small>بدون تحلیل عمیق ویدئو؛ سریع‌تر به سناریو و صدا می‌رسد</small><em>سریع</em>
              </button>
              <button type="button" class="creation-mode" data-build-mode="video">
                <i>🔍</i><span>تحلیل هوشمند ویدئو</span><small>صحنه‌ها، متن‌ها و کارهای دیده‌شده را بررسی می‌کند و سناریو می‌سازد</small><em>ویدئو</em>
              </button>
              <button type="button" class="creation-mode" data-build-mode="manual">
                <i>✎</i><span>سناریوی اختصاصی من</span><small>متن کامل سناریو را خودت تعیین می‌کنی؛ هوش مصنوعی فقط اجرا و رندر می‌کند</small><em>کنترل کامل</em>
              </button>
              <button type="button" class="creation-mode" data-build-mode="hybrid">
                <i>✦+</i><span>همکاری من + AI</span><small>متن تو حفظ می‌شود و هوش مصنوعی آن را حرفه‌ای و متناسب با زمان بازنویسی می‌کند</small><em>هوشمند</em>
              </button>
            </div>
            <div id="buildModeInfo" class="build-mode-info"><strong>🎬 ساخت حرفه‌ای</strong><span>برای تبلیغاتی که می‌خواهی رسانه‌ها و ویدئوی معرفی با دقت تحلیل شوند.</span></div>
            <div id="customScriptWrap" class="custom-script-wrap" hidden><textarea id="customScript" placeholder="سناریوی خودت را اینجا بنویس..."></textarea><small>متن تو حفظ می‌شود؛ در حالت همکاری، هوش مصنوعی آن را منسجم‌تر و متناسب با زمان و پلتفرم می‌کند.</small></div>
          </div>

          <div class="field focus-studio-only"><div class="platform-title"><label>پلتفرم تبلیغ</label><span id="selectedPlatform">YouTube Shorts · 9:16</span></div><div class="style-grid platform-grid">
            <button type="button" class="style-chip active" data-style="youtube_short"><i>▶</i><span>YouTube Shorts</span></button>
            <button type="button" class="style-chip" data-style="youtube"><i>▶</i><span>YouTube</span></button>
            <button type="button" class="style-chip" data-style="tiktok"><i>♪</i><span>TikTok</span></button>
            <button type="button" class="style-chip" data-style="instagram_reels"><i>◎</i><span>Instagram Reels</span></button>
            <button type="button" class="style-chip" data-style="facebook"><i>f</i><span>Facebook</span></button>
            <button type="button" class="style-chip" data-style="instagram"><i>◎</i><span>Instagram</span></button>
            <button type="button" class="style-chip" data-style="linkedin"><i>in</i><span>LinkedIn</span></button>
            <button type="button" class="style-chip" data-style="whatsapp"><i>◌</i><span>WhatsApp</span></button>
          </div></div>

          <div class="field media-field focus-analysis"><div class="field-title"><label>رسانه‌های تبلیغ</label><span>هر تعداد</span></div><label class="drop"><input id="files" type="file" accept="*/*" multiple><div class="upload-icon">＋</div><strong>عکس و ویدئو را اضافه کن</strong><span>برای بهترین نتیجه، همه تصاویر و کلیپ‌های محصولت را انتخاب کن.</span><small>JPG · PNG · WEBP · HEIC · MP4 · MOV · MKV · WebM و بیشتر</small></label><div id="assets" class="asset-list"></div><div id="videoAnalysisBox" class="video-analysis-box" hidden><div><strong>🎬 تحلیل هوشمند ویدئو</strong><small id="videoAnalysisStatus">ویدئوی معرفی سایت را تحلیل می‌کند و سناریو را دقیقاً بر اساس بخش‌های دیده‌شده می‌سازد.</small></div><button id="videoAnalysisBtn" class="secondary" type="button">تحلیل ویدئو</button></div></div>

          <div class="compact-options focus-studio-only">
            <label class="music-drop"><input id="music" type="file" accept="audio/*"><span>♫</span><div><strong>موسیقی پس‌زمینه</strong><small id="musicName">اختیاری</small></div></label>
            <div class="color-row"><input id="brandColor" type="color" value="#7c5cff" aria-label="رنگ برند"><span id="colorHex">#7C5CFF</span></div>
          </div>

          <div class="field focus-studio-only subtitle-field">
            <div class="field-title"><label>زیرنویس روی ویدئو</label><span id="subtitleState">با زیرنویس</span></div>
            <div class="subtitle-toggle">
              <button type="button" class="subtitle-opt active" data-subtitles="on">با زیرنویس</button>
              <button type="button" class="subtitle-opt" data-subtitles="off">بدون زیرنویس</button>
            </div>
            <div id="subtitlePreview" class="subtitle-preview">نمونه زیرنویس</div>
            <div id="subtitleColors" class="subtitle-colors">
              <button type="button" class="sub-color active" data-sub-color="#ffffff" style="background:#ffffff" aria-label="سفید"></button>
              <button type="button" class="sub-color" data-sub-color="#ffd60a" style="background:#ffd60a" aria-label="زرد"></button>
              <button type="button" class="sub-color" data-sub-color="#00e5ff" style="background:#00e5ff" aria-label="آبی"></button>
              <button type="button" class="sub-color" data-sub-color="#39ff88" style="background:#39ff88" aria-label="سبز"></button>
              <button type="button" class="sub-color" data-sub-color="#ff4d8d" style="background:#ff4d8d" aria-label="صورتی"></button>
              <button type="button" class="sub-color" data-sub-color="#ff8a1f" style="background:#ff8a1f" aria-label="نارنجی"></button>
            </div>
          </div>

          <div class="field focus-studio-only quality-field">
            <div class="field-title"><label>کیفیت خروجی</label><span id="qualityState">روان · 720p</span></div>
            <div class="seg-grid">
              <button type="button" class="seg-opt active" data-quality="smooth">روان · 720p<small>پیشنهادی؛ بدون لگ در گوشی</small></button>
              <button type="button" class="seg-opt" data-quality="hd">کیفیت بالا · 1080p<small>برای گوشی/کامپیوتر قوی</small></button>
            </div>
          </div>

          <div class="button-row focus-core"><button id="scriptBtn" class="primary big">✦ ساخت سناریوی هوشمند</button><button id="demoBtn" class="secondary demo-btn">نمونه</button></div>
        </section>

        <section class="production card focus-studio-only">
          <div class="section-head"><div><small>مرحله ۲</small><h2>ساخت خودکار</h2></div><span id="overallState" class="state-dot">● آماده</span></div>
          <div id="castRow" class="cast-row" hidden></div>
          <div class="progress-card">
            <div class="progress-top"><div><strong id="progressTitle">آماده شروع</strong><small id="progressText">اطلاعات را وارد کن و ساخت را شروع کن.</small></div><b id="progressPercent">0%</b></div>
            <div class="progress-track"><i id="bar"></i></div>
            <div id="stageGrid" class="stage-grid">${stages.map((s,i)=>`<div class="pipeline-stage ${i===0?"active":""}" data-stage="${i}"><div class="stage-number">${s[0]}</div><div><b>${s[1]}</b><small>${s[2]}</small></div><span class="stage-check">○</span></div>`).join("")}</div>
          </div>

          <details class="script-details"><summary><span>📝 سناریوی تبلیغ</span><em>بیشتر</em></summary><div class="script-panel"><div class="panel-title"><span id="scriptSource">منبع: —</span><div><button id="scriptMore" class="tiny-btn" type="button">بیشتر</button><button id="editScript" class="tiny-btn" disabled>ویرایش</button></div></div><textarea id="scriptEditor" disabled placeholder="سناریوی تبلیغاتی اینجا قرار می‌گیرد..."></textarea><div class="script-meta"><span id="scriptCount">0 کلمه</span><span>برای دیدن کل متن «بیشتر» را بزن</span></div></div></details>

          <details class="ops-details"><summary><span>جزئیات عملیات</span><em>نمایش</em></summary><div class="live-log"><div class="log-head"><span>وضعیت ساخت</span><button id="clearLog" class="tiny-btn">پاک کردن</button></div><div id="log" class="log"><div class="log-line muted"><span>●</span> منتظر شروع پروژه...</div></div></div></details>
        </section>

        <section class="view-switch card focus-studio-only">
          <div class="section-head"><div><small>دسته‌ها</small><h2>بخش کاری</h2></div><span id="viewState">استودیو</span></div>
          <div class="view-tabs">
            <button type="button" class="view-tab active" data-view="preview"><span>🎬</span><b>استودیو و پیش‌نمایش</b><small>ساخت، مشاهده و دانلود</small></button>
            <button type="button" class="view-tab" data-view="library"><span>▣</span><b>کتابخانه ویدئوها</b><small>ویدئوهای ساخته‌شده</small></button>
          </div>
          <div class="view-hint">از «دسته‌ها» بخش موردنظر را انتخاب کن؛ هر بار فقط همان بخش نمایش داده می‌شود.</div>
        </section>

        <section class="result card workspace-panel focus-studio-only" data-workspace="preview">
          <div class="section-head"><div><small>مرحله ۳</small><h2>پیش‌نمایش و خروجی</h2></div><span id="outputState">آماده ساخت</span></div>
          <div id="stage" class="video-stage"><div class="empty"><div>✦</div><strong>ویدئوی نهایی اینجا نمایش داده می‌شود</strong><small id="stageFormat">خروجی 9:16 با صدا و زیرنویس</small></div></div>
          <div class="output-actions"><button id="renderBtn" class="primary" disabled>▶ ساخت ویدئو</button><button id="downloadBtn" class="secondary" disabled>↓ دانلود</button></div>
          <div id="resultActions" class="result-extra" hidden><button id="rerenderBtn" class="secondary">↻ ساخت دوباره</button><button id="newBtn" class="ghost">＋ پروژه جدید</button></div>
        </section>

        <section class="library card workspace-panel" data-workspace="library" hidden>
          <div class="section-head"><div><small>کتابخانه</small><h2>ویدئوهای ساخته‌شده</h2></div><span id="libraryCount">0 ویدئو</span></div>
          <div id="videoLibrary" class="video-library"><div class="library-empty"><div>▣</div><strong>هنوز ویدئویی ذخیره نشده</strong><small>ویدئوهای ساخته‌شده را اینجا نگه می‌داریم تا بعداً دوباره ببینی، دانلود کنی یا حذف کنی.</small></div></div>
        </section>
      </section>
    </main>
  </div>`;
  setDir();
}
renderShell();
{ const ls = document.querySelector("#lang"); if (ls) ls.value = state.language; }

function setProgress(percent, title, text) {
  // Stage 01 is a hand-off stage only. Once the conveyor has released, late
  // video-analysis callbacks are forbidden from taking the visible pipeline
  // backwards or showing 68/74/92% while script/voice/render is running.
  if (state.conveyorReleased && state.currentStage === 0 && Number(percent) > 18) return;
  $("#bar").style.width = `${Math.max(0, Math.min(100, percent))}%`;
  $("#progressPercent").textContent = `${Math.round(percent)}%`;
  $("#progressTitle").textContent = title;
  $("#progressText").textContent = text;
}

function log(message, type = "info") {
  const row = document.createElement("div");
  row.className = `log-line ${type}`;
  row.innerHTML = `<span>${type === "success" ? "✓" : type === "error" ? "!" : "●"}</span><span>${escapeHtml(message)}</span>`;
  $("#log").appendChild(row);
  $("#log").scrollTop = $("#log").scrollHeight;
}

function escapeHtml(v) { return String(v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"}[c])); }

function startConveyorWatchdog() {
  const startedAt = Date.now();
  let stopped = false;
  const timer = setInterval(() => {
    if (stopped || !state.busy) return;
    // The visual-analysis lane is background work. It is never allowed to
    // leave the main conveyor visually parked on stage 01.
    if (state.currentStage === 0 && Date.now() - startedAt >= 900) {
      state.conveyorReleased = true;
      setStage(0, "done");
      setStage(1, "active");
      setProgress(22, "سناریو", "تحلیل تصویری در پس‌زمینه ادامه دارد؛ خط اصلی هم‌اکنون سناریو، گویندگی و رندر را جلو می‌برد.");
      log("⚡ محافظ خط تولید فعال شد: مرحله اطلاعات دیگر نمی‌تواند سناریو و رندر را متوقف کند.", "success");
      stopped = true;
      clearInterval(timer);
    }
  }, 250);
  return () => { stopped = true; clearInterval(timer); };
}

function setStage(index, status = "active") {
  state.currentStage = index;
  $$(".pipeline-stage").forEach((el, i) => {
    const isCurrent = i === index;
    const isDone = i < index || (isCurrent && status === "done");
    const isError = isCurrent && status === "error";
    el.classList.toggle("active", isCurrent && status !== "done" && status !== "error");
    el.classList.toggle("done", isDone);
    el.classList.toggle("error", isError);
    el.classList.toggle("waiting", i > index);
    el.querySelector(".stage-check").textContent = isError ? "!" : isDone ? "✓" : isCurrent ? "●" : "○";
  });
}

function animateProgress(from, to, durationMs, title, text) {
  const start = performance.now();
  setProgress(from, title, text);
  const timer = setInterval(() => {
    const elapsed = performance.now() - start;
    const ratio = Math.min(1, elapsed / durationMs);
    setProgress(from + (to - from) * ratio, title, text);
    if (ratio >= 1) clearInterval(timer);
  }, 500);
  return () => clearInterval(timer);
}

function resetPipeline() {
  state.currentStage = 0;
  state.generated = false;
  setStage(0);
  setProgress(0, "آماده شروع", "اطلاعاتت را وارد کن و ساخت تبلیغ را شروع کن.");
  $("#overallState").textContent = "● آماده";
  $("#outputState").textContent = "هنوز ساخته نشده";
  $("#resultActions").hidden = true;
}

function updateScriptMeta(script, source) {
  const words = script.trim().split(/\s+/).filter(Boolean).length;
  const sourceLabel = ({ user: "سناریوی اختصاصی من", openrouter: "سناریوی هوشمند AI", "cloudflare-ai": "سناریوی هوشمند AI", داخلی: "حالت داخلی AI" })[source] || source || "—";
  $("#scriptCount").textContent = `${words} کلمه`;
  $("#scriptSource").textContent = `منبع: ${sourceLabel}`;
}

// raw 16-bit PCM -> WAV (always decodable, independent of the device's MP3 decoder)
function pcm16ToWav(bytes, rate = 24000, channels = 1) {
  const h = new DataView(new ArrayBuffer(44)), w4 = (o, s) => { for (let i = 0; i < 4; i++) h.setUint8(o + i, s.charCodeAt(i)); };
  w4(0, "RIFF"); h.setUint32(4, 36 + bytes.length, true); w4(8, "WAVE"); w4(12, "fmt "); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, channels, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * channels * 2, true); h.setUint16(32, channels * 2, true); h.setUint16(34, 16, true); w4(36, "data"); h.setUint32(40, bytes.length, true);
  return new Blob([h.buffer, bytes], { type: "audio/wav" });
}
function audioBlobFrom(b64, mime) {
  if (/L16|pcm/i.test(mime || "")) { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return pcm16ToWav(a, Number(/rate=(\d+)/.exec(mime)?.[1]) || 24000); }
  return base64ToBlob(b64, mime);
}
let _decCtx = null;
// decodeAudioData that survives leading junk bytes; throws a clear error otherwise
async function decodeAudioSafe(ab) {
  const AC = window.AudioContext || window.webkitAudioContext; _decCtx = _decCtx || new AC();
  const tryDecode = buf => _decCtx.decodeAudioData(buf.slice(0));
  try { return await tryDecode(ab); } catch (e1) {
    const u = new Uint8Array(ab); let s = -1;
    for (let i = 0; i < Math.min(u.length - 2, 4096); i++) if ((u[i] === 0xFF && (u[i + 1] & 0xE0) === 0xE0) || (u[i] === 0x49 && u[i + 1] === 0x44 && u[i + 2] === 0x33)) { s = i; break; }
    if (s > 0) { try { return await tryDecode(u.slice(s).buffer); } catch (_) { /* fall through */ } }
    throw new Error("فایل صوتی دریافتی قابل خواندن نبود.");
  }
}

// persistent cache of generated voice lines: re-rendering or retrying never spends TTS credits twice
const ttsDB = (() => { let p; return () => p || (p = new Promise((res, rej) => { const r = indexedDB.open("admaker-tts", 1); r.onupgradeneeded = () => r.result.createObjectStore("a"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); })); })();
async function ttsCacheGet(k) { try { const db = await ttsDB(); return await new Promise(res => { const q = db.transaction("a").objectStore("a").get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch (_) { return null; } }
async function ttsCachePut(k, v) { try { const db = await ttsDB(); await new Promise(res => { const t = db.transaction("a", "readwrite"); t.objectStore("a").put(v, k); t.oncomplete = t.onerror = t.onabort = () => res(); }); } catch (_) { /* private mode */ } }

function base64ToBlob(b64, mime) {
  const bin = atob(b64); const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return new Blob([a], { type: mime });
}

async function api(path, payload, timeoutMs = 90000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const endpoint = new URL(path, window.location.href).href;
  const requestBody = JSON.stringify(payload ?? {});
  try {
    if (path === "/api/tts") {
      log("در حال ارسال درخواست گویندگی به سرور...", "info");
      if (typeof window.fetch !== "function") throw new Error("مرورگر امکان ارسال درخواست شبکه را در این صفحه فراهم نکرده است.");
    }
    const r = await window.fetch(endpoint, {
      method: "POST",
      mode: "same-origin",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: requestBody,
      signal: controller.signal
    });
    if (path === "/api/tts") log(`درخواست گویندگی ارسال شد؛ پاسخ سرور: HTTP ${r.status}.`, r.ok ? "success" : "error");
    const raw = await r.text();
    if (!r.ok) {
      let message = raw || `API ${r.status}`;
      try {
        const j = JSON.parse(raw);
        message = j?.detail || j?.message || j?.error || message;
      } catch (_) {
        // Cloudflare can return an HTML error page when an upstream request times out.
        if (/^\s*<!doctype html|^\s*<html/i.test(raw)) message = `سرور ساخت گویندگی پاسخ مناسبی نداد (HTTP ${r.status}).`;
      }
      throw new Error(message);
    }
    try { return JSON.parse(raw); }
    catch (_) { throw new Error("پاسخ سرور برای گویندگی قابل خواندن نبود."); }
  } catch (e) {
    if (e?.name === "AbortError") throw new Error("زمان ساخت گویندگی بیش از حد طول کشید؛ دوباره تلاش کن.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

const LIB_DB = "ad-maker-ai-library";
const LIB_STORE = "videos";
const libraryObjectUrls = new Set();

function openLibraryDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error("IndexedDB در این مرورگر فعال نیست."));
    const req = indexedDB.open(LIB_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LIB_STORE)) {
        const store = db.createObjectStore(LIB_STORE, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("باز کردن کتابخانه ناموفق بود."));
  });
}

async function saveVideoToLibrary(blob, meta = {}) {
  const db = await openLibraryDB();
  const record = { id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`, blob, createdAt: Date.now(), ...meta };
  await new Promise((resolve, reject) => {
    const tx = db.transaction(LIB_STORE, "readwrite");
    tx.objectStore(LIB_STORE).put(record);
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error || new Error("ذخیره ویدئو ناموفق بود."));
  });
  db.close();
  log("ویدئو در «ویدئوهای ساخته‌شده» ذخیره شد.", "success");
}

async function getLibraryVideos() {
  const db = await openLibraryDB();
  const rows = await new Promise((resolve, reject) => {
    const tx = db.transaction(LIB_STORE, "readonly");
    const req = tx.objectStore(LIB_STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error || new Error("خواندن کتابخانه ناموفق بود."));
  });
  db.close();
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

async function deleteLibraryVideo(id) {
  const db = await openLibraryDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(LIB_STORE, "readwrite");
    tx.objectStore(LIB_STORE).delete(id);
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error || new Error("حذف ویدئو ناموفق بود."));
  });
  db.close();
  await renderVideoLibrary();
}

async function renderVideoLibrary() {
  const wrap = $("#videoLibrary"); if (!wrap) return;
  libraryObjectUrls.forEach(u => URL.revokeObjectURL(u)); libraryObjectUrls.clear();
  try {
    const rows = await getLibraryVideos();
    $("#libraryCount").textContent = `${rows.length} ویدئو`;
    if (!rows.length) {
      wrap.innerHTML = `<div class="library-empty"><div>▣</div><strong>هنوز ویدئویی ذخیره نشده</strong><small>ویدئوهای ساخته‌شده را اینجا نگه می‌داریم تا بعداً دوباره ببینی، دانلود کنی یا حذف کنی.</small></div>`;
      return;
    }
    wrap.innerHTML = rows.map(v => `<article class="library-item" data-id="${escapeHtml(v.id)}"><video playsinline controls muted preload="metadata"></video><div class="library-info"><strong>${escapeHtml(v.brand || "تبلیغ جدید")}</strong><small>${escapeHtml(platformLabel(v.platform))} · ${escapeHtml(languageLabel(v.language))} · ${new Date(v.createdAt).toLocaleDateString()}</small></div><div class="library-actions"><button class="secondary library-download" type="button">دانلود</button><button class="ghost library-delete" type="button">حذف</button></div></article>`).join("");
    rows.forEach(v => {
      const item = [...wrap.querySelectorAll(".library-item")].find(x => x.dataset.id === v.id); if (!item) return;
      const url = URL.createObjectURL(v.blob); libraryObjectUrls.add(url); item.querySelector("video").src = url;
      item.querySelector(".library-download").onclick = () => downloadBlob(v.blob, `ad-maker-ai-${v.id}.${/mp4/i.test(v.blob?.type || v.mimeType || "") ? "mp4" : "webm"}`);
      item.querySelector(".library-delete").onclick = async () => { if (confirm("این ویدئو از کتابخانه حذف شود؟")) await deleteLibraryVideo(v.id); };
    });
  } catch (e) {
    $("#libraryCount").textContent = "در دسترس نیست";
    wrap.innerHTML = `<div class="library-empty"><strong>کتابخانه مرورگر در دسترس نیست</strong><small>${escapeHtml(e.message || String(e))}</small></div>`;
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = filename; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function languageLabel(code) { return ({en:"English",ar:"العربية",tr:"Türkçe",ur:"اردو",hi:"हिन्दी",fa:"فارسی",ps:"پښتو",ru:"Русский",es:"Español",fr:"Français",de:"Deutsch",id:"Bahasa Indonesia",uz:"O‘zbekcha"})[code] || code || "—"; }
function platformLabel(code) { return ({youtube_short:"YouTube Shorts",youtube:"YouTube",tiktok:"TikTok",instagram_reels:"Instagram Reels",facebook:"Facebook",instagram:"Instagram",linkedin:"LinkedIn",whatsapp:"WhatsApp"})[code] || "تبلیغ"; }
function outputRatio(code) { return ({youtube:"16:9",instagram:"1:1",facebook:"4:5",linkedin:"1:1",youtube_short:"9:16",tiktok:"9:16",instagram_reels:"9:16",whatsapp:"9:16"})[code] || "9:16"; }

// Repair the WebM container duration. MediaRecorder on Android/Chrome often
// emits valid playable clusters but omits Segment/Info/Duration; some gallery
// scanners interpret that as 00:00. Keep the original codec and media packets.
function repairWebmDurationBytes(input, durationSeconds) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!bytes.length || !(durationSeconds > 0)) return null;
  const vintLength = first => {
    for (let n = 1; n <= 8; n++) if (first & (1 << (8 - n))) return n;
    return 0;
  };
  const readElement = (data, offset, limit) => {
    if (offset >= limit) return null;
    const idLen = vintLength(data[offset]);
    if (!idLen || idLen > 4 || offset + idLen >= limit) return null;
    let id = 0;
    for (let i = 0; i < idLen; i++) id = id * 256 + data[offset + i];
    const sizeLen = vintLength(data[offset + idLen]);
    if (!sizeLen || sizeLen > 8 || offset + idLen + sizeLen > limit) return null;
    let size = data[offset + idLen] & (0xff >>> sizeLen);
    for (let i = 1; i < sizeLen; i++) size = size * 256 + data[offset + idLen + i];
    const unknown = size === Math.pow(2, 7 * sizeLen) - 1;
    const dataStart = offset + idLen + sizeLen;
    const dataEnd = unknown ? limit : dataStart + size;
    if (dataEnd > limit || dataEnd < dataStart) return null;
    return { id, start: offset, idLen, dataStart, dataEnd, unknown };
  };
  const encodeSize = size => {
    for (let n = 1; n <= 8; n++) {
      if (size < Math.pow(2, 7 * n) - 1) {
        const out = new Uint8Array(n); let v = size;
        for (let i = n - 1; i >= 0; i--) { out[i] = v & 255; v = Math.floor(v / 256); }
        out[0] |= 1 << (8 - n); return out;
      }
    }
    throw new Error('WebM segment too large');
  };
  const concat = parts => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0;
    for (const part of parts) { out.set(part, at); at += part.length; }
    return out;
  };
  const raw = el => bytes.subarray(el.start, el.dataEnd);
  const element = (id, payload) => concat([id, encodeSize(payload.length), payload]);
  try {
    let segment = null;
    for (let at = 0; at < bytes.length;) {
      const el = readElement(bytes, at, bytes.length);
      if (!el) break;
      if (el.id === 0x18538067) { segment = el; break; }
      if (el.dataEnd <= at) break;
      at = el.dataEnd;
    }
    if (!segment) return null;
    let info = null; const segmentChildren = [];
    for (let at = segment.dataStart; at < segment.dataEnd;) {
      const el = readElement(bytes, at, segment.dataEnd);
      if (!el || el.dataEnd <= at) break;
      segmentChildren.push(el);
      if (el.id === 0x1549A966) info = el;
      // Cluster can be unknown-sized and consume the rest of Segment. Info is
      // required to precede Cluster in a normal WebM file.
      if (el.unknown) break;
      at = el.dataEnd;
    }
    if (!info) return null;
    let scale = 1000000; const infoChildren = [];
    for (let at = info.dataStart; at < info.dataEnd;) {
      const el = readElement(bytes, at, info.dataEnd);
      if (!el || el.dataEnd <= at) break;
      if (el.id === 0x2AD7B1) {
        let v = 0; for (let i = el.dataStart; i < el.dataEnd; i++) v = v * 256 + bytes[i];
        if (v > 0) scale = v;
      }
      if (el.id !== 0x4489) infoChildren.push(raw(el));
      at = el.dataEnd;
    }
    const duration = new Uint8Array(8);
    new DataView(duration.buffer).setFloat64(0, durationSeconds * 1e9 / scale, false);
    const durationEl = element(new Uint8Array([0x44, 0x89]), duration);
    const infoId = bytes.subarray(info.start, info.start + info.idLen);
    const newInfo = element(infoId, concat([...infoChildren, durationEl]));
    const rebuilt = segmentChildren.map(el => el === info ? newInfo : raw(el));
    const segmentId = bytes.subarray(segment.start, segment.start + segment.idLen);
    const newSegment = element(segmentId, concat(rebuilt));
    return concat([bytes.subarray(0, segment.start), newSegment, bytes.subarray(segment.dataEnd)]);
  } catch (err) {
    console.warn('WebM duration metadata repair failed:', err);
    return null;
  }
}

// MediaRecorder on Chromium may emit fragmented MP4 whose mvhd/tkhd/mdhd
// duration fields remain zero (or only describe the first fragment). Android
// Gallery and social share sheets often trust these header fields. Patch the
// movie and track headers to the measured render duration before saving.
function repairFragmentedMp4DurationBytes(input, durationSeconds) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!bytes.length || !(durationSeconds > 0)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const read32 = (p) => view.getUint32(p, false);
  const write32 = (p, v) => view.setUint32(p, Math.max(0, Math.min(0xffffffff, Math.round(v))), false);
  const write64 = (p, v) => {
    const n = BigInt(Math.max(0, Math.round(v)));
    view.setUint32(p, Number((n >> 32n) & 0xffffffffn), false);
    view.setUint32(p + 4, Number(n & 0xffffffffn), false);
  };
  const boxAt = (p, end) => {
    if (p + 8 > end) return null;
    let size = read32(p), header = 8;
    if (size === 1) {
      if (p + 16 > end) return null;
      const hi = read32(p + 8), lo = read32(p + 12);
      size = hi * 4294967296 + lo; header = 16;
    } else if (size === 0) size = end - p;
    if (size < header || p + size > end) return null;
    return { start: p, end: p + size, data: p + header, type: String.fromCharCode(bytes[p+4],bytes[p+5],bytes[p+6],bytes[p+7]) };
  };
  try {
    let moov = null;
    for (let p = 0; p + 8 <= bytes.length;) {
      const b = boxAt(p, bytes.length); if (!b) break;
      if (b.type === 'moov') { moov = b; break; }
      p = b.end;
    }
    if (!moov) return null;
    const children = (parent) => {
      const out = [];
      for (let p = parent.data; p + 8 <= parent.end;) {
        const b = boxAt(p, parent.end); if (!b) break;
        out.push(b); p = b.end;
      }
      return out;
    };
    const moovChildren = children(moov);
    const mvhd = moovChildren.find(b => b.type === 'mvhd');
    if (!mvhd) return null;
    const mvVer = bytes[mvhd.data];
    const mvScaleAt = mvhd.data + (mvVer === 1 ? 20 : 12);
    const mvDurAt = mvhd.data + (mvVer === 1 ? 24 : 16);
    const movieScale = read32(mvScaleAt);
    if (!movieScale) return null;
    if (mvVer === 1) write64(mvDurAt, durationSeconds * movieScale);
    else write32(mvDurAt, durationSeconds * movieScale);
    for (const trak of moovChildren.filter(b => b.type === 'trak')) {
      const tc = children(trak);
      const tkhd = tc.find(b => b.type === 'tkhd');
      if (tkhd) {
        const v = bytes[tkhd.data], at = tkhd.data + (v === 1 ? 28 : 20);
        if (v === 1) write64(at, durationSeconds * movieScale);
        else write32(at, durationSeconds * movieScale);
      }
      const mdia = tc.find(b => b.type === 'mdia');
      if (mdia) {
        const mdhd = children(mdia).find(b => b.type === 'mdhd');
        if (mdhd) {
          const v = bytes[mdhd.data];
          const scaleAt = mdhd.data + (v === 1 ? 20 : 12);
          const durAt = mdhd.data + (v === 1 ? 24 : 16);
          const scale = read32(scaleAt);
          if (scale) {
            if (v === 1) write64(durAt, durationSeconds * scale);
            else write32(durAt, durationSeconds * scale);
          }
        }
      }
    }
    return bytes;
  } catch (err) {
    console.warn('MP4 duration header repair failed:', err);
    return null;
  }
}

async function addOutputDurationMetadata(blob, durationSeconds) {
  if (!blob) return blob;
  if (/^video\/mp4/i.test(blob.type || '')) {
    const repaired = repairFragmentedMp4DurationBytes(await blob.arrayBuffer(), durationSeconds);
    if (!repaired) {
      log('MP4 ساخته شد، اما سرآیند مدت‌زمان آن اصلاح نشد؛ فایل اصلی حفظ شد.', 'warning');
      return blob;
    }
    log(`مدت‌زمان ${formatVideoTime(durationSeconds)} در سرآیند MP4 ثبت شد.`, 'success');
    return new Blob([repaired], { type: 'video/mp4' });
  }
  if (/^video\/webm/i.test(blob.type || '')) {
    const repaired = repairWebmDurationBytes(await blob.arrayBuffer(), durationSeconds);
    if (!repaired) {
      log('فایل WebM ساخته شد، اما مرورگر اجازه اصلاح مدت‌زمان داخل ظرف فایل را نداد.', 'info');
      return blob;
    }
    const result = new Blob([repaired], { type: 'video/webm' });
    if (!result.size || result.size < blob.size * 0.95) return blob;
    log(`مدت‌زمان ${formatVideoTime(durationSeconds)} در مشخصات فایل WebM ثبت شد.`, 'success');
    return result;
  }
  return blob;
}

function formatVideoTime(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return h > 0 ? `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function isVideoFile(file) {
  const type = String(file?.type || "").toLowerCase();
  if (type.startsWith("video/")) return true;
  return /\.(mp4|mov|m4v|avi|mkv|webm|wmv|flv|mpg|mpeg|3gp)$/i.test(String(file?.name || ""));
}

function updateVideoAnalysisUI() {
  const box = $("#videoAnalysisBox");
  const btn = $("#videoAnalysisBtn");
  const status = $("#videoAnalysisStatus");
  if (!box || !btn || !status) return;
  const hasVideo = state.assets.some(isVideoFile);
  box.hidden = !hasVideo;
  btn.disabled = state.videoAnalysisBusy || state.videoAnalysisJobActive || !hasVideo;
  btn.textContent = state.videoAnalysisBusy ? "در حال تحلیل…" : state.videoAnalysis ? "تحلیل دوباره" : "تحلیل ویدئو";
  if (state.videoAnalysis) {
    const scenes = Array.isArray(state.videoAnalysis.scenes) ? state.videoAnalysis.scenes.length : 0;
    status.textContent = `تحلیل آماده است؛ ${scenes || "بخش‌های ویدئو"} ویدئو شناسایی شد و سناریو بر اساس محتوای واقعی ساخته می‌شود.`;
  } else {
    status.textContent = "ویدئوی معرفی سایت را تحلیل می‌کند و سناریو را دقیقاً بر اساس بخش‌های دیده‌شده می‌سازد.";
  }
}

async function probeVideoSeconds(file) {
  const u = URL.createObjectURL(file), v = document.createElement("video");
  v.preload = "metadata"; v.muted = true; v.src = u;
  const d = await new Promise(res => { const t = setTimeout(() => res(0), 6000); v.onloadedmetadata = () => { clearTimeout(t); res(Number.isFinite(v.duration) ? v.duration : 0); }; v.onerror = () => { clearTimeout(t); res(0); }; });
  URL.revokeObjectURL(u); return d;
}

async function analyzeUploadedVideo(options = {}) {
  const allowDegraded = Boolean(options?.allowDegraded);
  const video = state.assets.find(isVideoFile);
  if (!video || state.videoAnalysisBusy || state.videoAnalysisJobActive) return null;
  state.videoAnalysisBusy = true;
  state.videoAnalysisJobActive = true;
  let releasedByWatchdog = false;
  let watchdogTimer = setTimeout(() => {
    if (!state.videoAnalysisJobActive) return;
    releasedByWatchdog = true;
    state.conveyorReleased = true;
    state.videoAnalysisBusy = false;
    updateVideoAnalysisUI();
    log("⚡ تحلیل تصویری طولانی شد؛ خط تولید منتظر نمی‌ماند. سناریو، گویندگی و رندر می‌توانند همزمان ادامه پیدا کنند و نتیجه تحلیل بعداً برای غنی‌سازی وارد می‌شود.", "warning");
  }, 12000);
  updateVideoAnalysisUI();
  // The video-analysis function may finish after the main conveyor has already
  // moved into script/voice/render. Once released, late AI results may enrich
  // state/logs, but they MUST NOT rewind the global stage or progress bar.
  // HARD OWNERSHIP RULE: video analysis is a background worker. It must NEVER
  // own the global production progress/stages. The main script pipeline is the
  // only writer of setProgress()/setStage() while a project is being built.
  // Keep analysis telemetry in the dedicated video-analysis UI only.
  const analysisProgress = (percent, title, text) => {
    const status = $("#videoAnalysisStatus");
    if (status) status.textContent = `${title || "تحلیل ویدئو"} · ${Math.round(Number(percent) || 0)}٪ — ${text || ""}`;
  };
  analysisProgress(8, "آماده‌سازی تحلیل", "تحلیل تصویری در پس‌زمینه شروع شد؛ خط تولید اصلی مستقل ادامه دارد.");
  log("تحلیل هوشمند ویدئوی معرفی شروع شد.", "info");

  const requestJson = async (url, options = {}, timeoutMs = 45000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...options, cache: "no-store", signal: controller.signal });
      const raw = await response.text();
      let data = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch (_) {}
      if (!response.ok) {
        const err = new Error(data.detail || data.message || data.error || `خطای سرور (HTTP ${response.status}).`);
        err.status = response.status;
        err.data = data;
        throw err;
      }
      return data;
    } catch (e) {
      if (e?.name === "AbortError") throw new Error("ارتباط با سرور بیش از حد طول کشید؛ این قطعه دوباره ارسال می‌شود.");
      throw e;
    } finally { clearTimeout(timer); }
  };

  const captureFallbackFrames = async (file, maxFrames = 18) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement("video");
    el.preload = "metadata";
    el.muted = true;
    el.playsInline = true;
    el.src = url;
    const waitEvent = (name, timeout = 15000) => new Promise((resolve, reject) => {
      let timer = setTimeout(() => { cleanup(); reject(new Error("بارگذاری فریم ویدئو بیش از حد طول کشید.")); }, timeout);
      const done = () => { cleanup(); resolve(); };
      const fail = () => { cleanup(); reject(new Error("مرورگر نتوانست ویدئو را برای تحلیل فریم‌ها باز کند.")); };
      const cleanup = () => { clearTimeout(timer); el.removeEventListener(name, done); el.removeEventListener("error", fail); };
      el.addEventListener(name, done, { once: true });
      el.addEventListener("error", fail, { once: true });
    });
    const seek = (time) => new Promise((resolve, reject) => {
      let timer = setTimeout(() => { cleanup(); reject(new Error("جابجایی به فریم ویدئو بیش از حد طول کشید.")); }, 12000);
      const done = () => { cleanup(); resolve(); };
      const fail = () => { cleanup(); reject(new Error("خواندن فریم ویدئو ناموفق بود.")); };
      const cleanup = () => { clearTimeout(timer); el.removeEventListener("seeked", done); el.removeEventListener("error", fail); };
      el.addEventListener("seeked", done, { once: true });
      el.addEventListener("error", fail, { once: true });
      try { el.currentTime = Math.max(0, Math.min(time, Math.max(0, (el.duration || 1) - 0.05))); } catch (e) { cleanup(); reject(e); }
    });
    try {
      el.load();
      await waitEvent("loadedmetadata", 20000);
      const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 60;
      const count = Math.max(3, Math.min(maxFrames, Math.ceil(duration / 20)));
      const canvas = document.createElement("canvas");
      const sourceW = el.videoWidth || 1280;
      const sourceH = el.videoHeight || 720;
      const width = Math.min(480, sourceW);
      const height = Math.max(240, Math.round(width * sourceH / sourceW));
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext("2d", { alpha: false });
      const frames = [];
      for (let i = 0; i < count; i += 1) {
        const time = count === 1 ? 0 : Math.min(Math.max(0, duration - 0.15), (duration * i) / (count - 1));
        await seek(time);
        ctx.drawImage(el, 0, 0, width, height);
        const data = canvas.toDataURL("image/jpeg", 0.42);
        frames.push({ time: formatVideoTime(time), data });
      }
      return { frames, duration };
    } finally {
      URL.revokeObjectURL(url);
      el.removeAttribute("src");
      el.load();
    }
  };

  // Fast scout capture: use independent video decoders so the 3 keyframes are
  // decoded concurrently instead of seeking one-by-one on a single element.
  // This is the critical latency fix for the 74% analysis plateau on Android.
  const captureFastScoutFrames = async (file, maxFrames = 3) => {
    const masterUrl = URL.createObjectURL(file);
    try {
      const probe = document.createElement("video");
      probe.preload = "metadata";
      probe.muted = true;
      probe.playsInline = true;
      probe.src = masterUrl;
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { cleanup(); reject(new Error("تشخیص مدت ویدئو بیش از حد طول کشید.")); }, 7000);
        const cleanup = () => { clearTimeout(timer); probe.removeEventListener("loadedmetadata", done); probe.removeEventListener("error", fail); };
        const done = () => { cleanup(); resolve(); };
        const fail = () => { cleanup(); reject(new Error("مرورگر نتوانست ویدئو را برای تحلیل سریع باز کند.")); };
        probe.addEventListener("loadedmetadata", done, { once: true });
        probe.addEventListener("error", fail, { once: true });
        probe.load();
      });
      const duration = Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : 60;
      probe.removeAttribute("src"); probe.load();
      const count = Math.max(2, Math.min(3, maxFrames));
      const times = count === 2 ? [0, Math.max(0, duration - 0.15)] : [0, duration * 0.5, Math.max(0, duration - 0.15)];
      const captureOne = async (time, index) => {
        const el = document.createElement("video");
        el.preload = "auto"; el.muted = true; el.playsInline = true; el.src = masterUrl;
        const waitEvent = (name, timeout = 7000) => new Promise((resolve, reject) => {
          const timer = setTimeout(() => { cleanup(); reject(new Error("بارگذاری فریم سریع بیش از حد طول کشید.")); }, timeout);
          const done = () => { cleanup(); resolve(); };
          const fail = () => { cleanup(); reject(new Error("خواندن فریم سریع ناموفق بود.")); };
          const cleanup = () => { clearTimeout(timer); el.removeEventListener(name, done); el.removeEventListener("error", fail); };
          el.addEventListener(name, done, { once: true }); el.addEventListener("error", fail, { once: true });
        });
        const seek = new Promise((resolve, reject) => {
          const timer = setTimeout(() => { cleanup(); reject(new Error("جابجایی فریم سریع بیش از حد طول کشید.")); }, 7000);
          const done = () => { cleanup(); resolve(); };
          const fail = () => { cleanup(); reject(new Error("seek فریم سریع ناموفق بود.")); };
          const cleanup = () => { clearTimeout(timer); el.removeEventListener("seeked", done); el.removeEventListener("error", fail); };
          el.addEventListener("seeked", done, { once: true }); el.addEventListener("error", fail, { once: true });
          try { el.currentTime = Math.max(0, Math.min(time, Math.max(0, (el.duration || duration) - 0.05))); } catch (e) { cleanup(); reject(e); }
        });
        try {
          el.load();
          await waitEvent("loadedmetadata");
          // currentTime may have been set before metadata on some Android WebViews;
          // perform the seek only after duration is known.
          await new Promise((resolve, reject) => {
            const timer = setTimeout(() => { cleanup(); reject(new Error("seek فریم سریع ناموفق بود.")); }, 7000);
            const done = () => { cleanup(); resolve(); };
            const fail = () => { cleanup(); reject(new Error("خواندن فریم سریع ناموفق بود.")); };
            const cleanup = () => { clearTimeout(timer); el.removeEventListener("seeked", done); el.removeEventListener("error", fail); };
            el.addEventListener("seeked", done, { once: true }); el.addEventListener("error", fail, { once: true });
            try { el.currentTime = Math.max(0, Math.min(time, Math.max(0, (el.duration || duration) - 0.05))); } catch (e) { cleanup(); reject(e); }
          });
          const sourceW = el.videoWidth || 1280, sourceH = el.videoHeight || 720;
          const width = Math.min(420, sourceW), height = Math.max(220, Math.round(width * sourceH / sourceW));
          const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
          const ctx = canvas.getContext("2d", { alpha: false }); ctx.drawImage(el, 0, 0, width, height);
          return { index, time: formatVideoTime(time), data: canvas.toDataURL("image/jpeg", 0.38) };
        } finally {
          el.removeAttribute("src"); el.load();
        }
      };
      const frames = (await Promise.all(times.map((t, i) => captureOne(t, i)))).sort((a, b) => a.index - b.index);
      return { frames: frames.map(({ time, data }) => ({ time, data })), duration };
    } finally { URL.revokeObjectURL(masterUrl); }
  };

  // Coordinated multi-AI pipeline: Gemini, OpenRouter and Groq work in parallel.
  // The first valid result unblocks the user, while already-finished specialists
  // are merged into a shared context before the voice-over stage.
  let parallelScoutPromise = null;
  let parallelScoutStarted = false;
  const parallelScoutResults = [];
  const parallelScoutErrors = [];

  const startParallelScouts = () => {
    if (parallelScoutPromise) return parallelScoutPromise;
    parallelScoutStarted = true;
    parallelScoutPromise = (async () => {
      const captured = await captureFastScoutFrames(video, 3);
      analysisProgress(66, "همکاری موازی AI", `Gemini، Groq و OpenRouter همزمان کار می‌کنند؛ ${captured.frames.length} فریم سریع برای تحلیل تصویری آماده شد…`);
      log("همکاری موازی فعال شد: Gemini + OpenRouter + Groq همزمان کار می‌کنند.", "info");
      const baseBody = {
        frames: captured.frames,
        brand: brandName(),
        description: $("#desc")?.value.trim() || "",
        language: state.language,
        duration: String(state.duration),
        platform: platformLabel(state.platform)
      };
      const record = (provider, promise) => promise.then(payload => {
        const result = { ...payload, provider: payload?.provider || provider, analysis: {
          summary: payload?.summary || "",
          facts: payload?.facts || [],
          scenes: payload?.scenes || [],
          script: payload?.script || ""
        }};
        parallelScoutResults.push(result);
        log(`${provider} نتیجه خود را تحویل داد؛ نتیجه در زمینه مشترک AIها ذخیره شد.`, "success");
        return result;
      }).catch(error => {
        parallelScoutErrors.push({ provider, error });
        throw error;
      });

      const openRouterJob = record("openrouter-video-fallback", requestJson(`${window.location.origin}/api/analyze-video/openrouter-fallback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(baseBody)
      }, 120000).then(payload => {
        if (payload?.status !== "completed" || !payload?.script) throw new Error(payload?.detail || "OpenRouter تحلیل قابل استفاده نداد.");
        return payload;
      }));

      const groqJob = record("groq-vision-scout", requestJson(`${window.location.origin}/api/analyze-video/groq-fallback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...baseBody, frames: captured.frames.slice(0, 3) })
      }, 90000).then(payload => {
        if (payload?.status !== "completed") throw new Error(payload?.detail || "Groq تحلیل قابل استفاده نداد.");
        return payload;
      }));

      return Promise.any([openRouterJob, groqJob]);
    })();
    return parallelScoutPromise;
  };

  const collectParallelInsights = async (waitMs = 1400) => {
    if (!parallelScoutStarted) return [];
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      if (parallelScoutResults.length >= 2) break;
      await wait(Math.min(180, Math.max(30, deadline - Date.now())));
    }
    return parallelScoutResults.slice();
  };

  const mergeAiAnalyses = (primaryPayload, extras = []) => {
    const payloads = [];
    if (primaryPayload?.analysis) payloads.push(primaryPayload);
    for (const item of extras) {
      if (item?.analysis && !payloads.some(x => x.provider === item.provider && x.model === item.model)) payloads.push(item);
    }
    const analyses = payloads.map(x => x.analysis || {}).filter(Boolean);
    if (!analyses.length) return primaryPayload?.analysis || null;
    const facts = [];
    const factKeys = new Set();
    const scenes = [];
    const sceneKeys = new Set();
    for (const analysis of analyses) {
      for (const fact of Array.isArray(analysis.facts) ? analysis.facts : []) {
        const text = String(fact || "").trim();
        const key = text.toLowerCase();
        if (text && !factKeys.has(key)) { factKeys.add(key); facts.push(text); }
      }
      for (const scene of Array.isArray(analysis.scenes) ? analysis.scenes : []) {
        const item = {
          start: String(scene?.start || ""),
          end: String(scene?.end || ""),
          title: String(scene?.title || ""),
          description: String(scene?.description || "")
        };
        const key = `${item.start}|${item.end}|${item.title}|${item.description}`.toLowerCase();
        if ((item.title || item.description) && !sceneKeys.has(key)) { sceneKeys.add(key); scenes.push(item); }
      }
    }
    return {
      summary: String(analyses.map(a => a.summary).find(Boolean) || "").trim(),
      facts: facts.slice(0, 80),
      scenes: scenes.slice(0, 50),
      script: String(analyses.map(a => a.script).find(Boolean) || "").trim(),
      coordinated: payloads.length > 1,
      providers: payloads.map(x => x.provider || x.model || "AI").filter(Boolean),
      providerModels: payloads.map(x => x.model || "").filter(Boolean)
    };
  };
  try {
    const size = Number(video.size || 0);
    if (!size) throw new Error("حجم ویدئو معتبر نیست.");
    const mimeType = String(video.type || "video/mp4");
    // IMPORTANT: for small videos use Interactions inline data directly.
    // This completely bypasses the Files API URI and avoids the blob:// URI
    // failure that can occur on some Gemini accounts/regions. Google documents
    // inline video as the preferred path for small one-off clips.
    let fileInfo = null;
    let fileName = "";
    let geminiPreparationFailed = false;
    if (size <= 20 * 1024 * 1024) {
      analysisProgress(18, "آماده‌سازی ویدئو", "ویدئوی کوتاه برای Gemini آماده می‌شود…");
      log(`ویدئو ${(size / 1024 / 1024).toFixed(1)}MB است؛ مسیر مستقیم Interactions فعال شد تا خطای blob:// ایجاد نشود.`, "info");
    } else if (size <= 95 * 1024 * 1024) {
      analysisProgress(15, "ارسال ویدئو", "ویدئو به Files API Gemini ارسال می‌شود…");
      log(`ویدئو ${(size / 1024 / 1024).toFixed(1)}MB است؛ مسیر Files API فعال شد.`);
      const form = new FormData();
      form.append("video", video, video.name || "site-demo.mp4");
      analysisProgress(22, "ارسال ویدئو", "در حال ارسال فایل به Gemini…");
      try {
        fileInfo = await requestJson(`${window.location.origin}/api/analyze-video/upload`, {
          method: "POST",
          body: form
        }, 180000);
        analysisProgress(50, "ارسال ویدئو", "آپلود ویدئو به Gemini کامل شد.");
        log("مرحله ۱: ویدئو کامل به Gemini ارسال و ثبت شد.", "success");
        fileName = fileInfo?.fileName || "";
        if (!fileName) throw new Error("Gemini فایل نهایی را ثبت نکرد.");
      } catch (prepError) {
        geminiPreparationFailed = true;
        log(`Gemini نتوانست فایل بزرگ را آماده کند؛ مسیر OpenRouter Free فعال خواهد شد. ${String(prepError?.message || prepError)}`, "warning");
      }
    } else {
      throw new Error("این ویدئو بیشتر از 95MB است. برای تحلیل در این نسخه، لطفاً ویدئو را کمی فشرده‌تر کن و دوباره انتخاب کن.");
    }

    let formStart = null;
    if (size > 20 * 1024 * 1024) {
      let fileState = String(fileInfo?.state || "PROCESSING").toUpperCase();
      let fileInfoCurrent = fileInfo;
      let polls = 0;
      while (fileState !== "ACTIVE") {
        if (fileState === "FAILED") throw new Error(fileInfoCurrent?.detail || "Gemini نتوانست فایل ویدئو را پردازش کند.");
        polls += 1;
        const percent = Math.min(58, 50 + Math.min(8, polls));
        analysisProgress(percent, "پردازش ویدئو", `Gemini در حال آماده‌سازی ویدئو است… وضعیت: ${fileState}`);
        if (polls === 1) log("آپلود کامل شد؛ Gemini در حال پردازش ویدئو است.", "success");
        await wait(3500);
        fileInfoCurrent = await requestJson(`${window.location.origin}/api/analyze-video/file-status?name=${encodeURIComponent(fileName)}`, {}, 45000);
        fileState = String(fileInfoCurrent.state || "PROCESSING").toUpperCase();
        if (polls > 90) throw new Error("پردازش فایل در Gemini بیش از حد طول کشید. ویدئوی کوتاه‌تر یا کم‌حجم‌تر امتحان کن.");
      }

      analysisProgress(60, "شروع تحلیل هوشمند", "ویدئو آماده شد؛ تحلیل پس‌زمینه Gemini شروع می‌شود…");
      log("مرحله ۲: فایل آماده شد؛ تحلیل پس‌زمینه شروع می‌شود.", "success");
      formStart = {
        fileName: fileInfoCurrent.fileName || fileName,
        fileUri: fileInfoCurrent.fileUri || fileInfo.fileUri,
        mimeType: fileInfoCurrent.mimeType || fileInfo.mimeType || mimeType,
        brand: brandName(),
        description: $("#desc")?.value.trim() || "",
        language: state.language,
        duration: String(state.duration),
        platform: platformLabel(state.platform)
      };
    } else {
      analysisProgress(60, "شروع تحلیل هوشمند", "ویدئو آماده است؛ تحلیل مستقیم Gemini شروع می‌شود…");
      log("مرحله ۲: مسیر مستقیم ویدئو آماده شد؛ بدون URI فایل Gemini تحلیل شروع می‌شود.", "success");
    }

    analysisProgress(68, "تحلیل محتوای ویدئو", "Gemini در حال بررسی سریع و واقعی صحنه‌ها، نوشته‌های صفحه و قابلیت‌های نمایش‌داده‌شده است…");
    log("مرحله ۳: تحلیل واقعی ویدئو با Gemini Interactions و اجرای پس‌زمینه شروع شد.");
    const failedModels = new Set();
    const maxFallbacks = geminiPreparationFailed ? 0 : 2;
    const startInteraction = async () => {
      if (size <= 20 * 1024 * 1024) {
        const inlineForm = new FormData();
        inlineForm.append("video", video, video.name || "site-demo.mp4");
        inlineForm.append("brand", brandName());
        inlineForm.append("description", $("#desc")?.value.trim() || "");
        inlineForm.append("language", state.language);
        inlineForm.append("duration", String(state.duration));
        inlineForm.append("platform", platformLabel(state.platform));
        inlineForm.append("excludeModels", JSON.stringify([...failedModels]));
        return requestJson(`${window.location.origin}/api/analyze-video/start-inline`, { method: "POST", body: inlineForm }, 120000);
      }
      return requestJson(`${window.location.origin}/api/analyze-video/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...formStart, excludeModels: [...failedModels] })
      }, 60000);
    };

    let resultPayload = null;
    let completed = false;
    let lastFailure = null;

    // Once any valid AI result wins, the production conveyor owns the UI.
    // Slower Gemini polling must never write 68/74% back over the next stage.
    let pipelineReleased = false;
    const analysisSetProgress = (...args) => {
      if (!pipelineReleased) analysisProgress(...args);
    };

    // TRUE PARALLEL VIDEO ANALYSIS: Gemini, Groq and OpenRouter all enter
    // the same race. The first valid analysis unlocks the next stage.
    const pollGemini = async (started, activeModel = "") => {
      if (started?.status === "completed" && started?.analysis) return started;
      const interactionId = String(started?.interactionId || started?.id || "");
      if (!interactionId) throw new Error(started?.detail || "Gemini شناسه عملیات تحلیل را برنگرداند.");
      const interactionStartedAt = Date.now();
      log(`تحلیل Gemini همزمان با Groq و OpenRouter ادامه دارد${activeModel ? ` با ${activeModel}` : ""}.`, "success");
      for (let poll = 1; poll <= 12; poll += 1) {
        await wait(poll === 1 ? 1200 : 1500);
        const status = await requestJson(`${window.location.origin}/api/analyze-video/interaction-status?id=${encodeURIComponent(interactionId)}`, {}, 30000);
        const st = String(status?.status || "in_progress").toLowerCase();
        const elapsedMs = Date.now() - interactionStartedAt;
        const capacityHint = String(status?.detail || status?.error?.message || "");
        const looksCapacityBusy = /high demand|rate limit|resource exhausted|quota|capacity|unavailable|temporar|503|429/i.test(capacityHint);
        if (status?.status === "completed" && status?.analysis) return status;
        if (["failed", "cancelled", "incomplete", "budget_exceeded"].includes(st)) {
          throw new Error(status?.detail || `تحلیل Gemini با وضعیت ${st} پایان یافت.`);
        }
        if (looksCapacityBusy || elapsedMs >= 7_000) {
          throw new Error(looksCapacityBusy
            ? "Gemini فعلاً ظرفیت کافی ندارد؛ نتیجه سریع‌تر AIهای موازی استفاده می‌شود."
            : "Gemini هنوز در حال پردازش است؛ نتیجه سریع‌تر AIهای موازی استفاده می‌شود.");
        }
        const percent = Math.min(74, 68 + Math.round((elapsedMs / 7_000) * 6));
        if (!parallelScoutResults.length) analysisSetProgress(percent, "تحلیل موازی محتوا", `Gemini + Groq + OpenRouter همزمان در حال تحلیل هستند… (${st === "queued" ? "در صف Gemini" : "پردازش Gemini"})`); else analysisSetProgress(Math.max(74, percent), "همکاری AI", `نتیجه سریع هوش مصنوعی آماده شده؛ Gemini و سایر AIها در پس‌زمینه ادامه می‌دهند…`);
        if (poll === 1 || poll % 8 === 0) log(`تحلیل موازی هنوز در حال انجام است؛ Gemini ${st === "queued" ? "در صف" : "در حال پردازش"}.`, "info");
      }
      throw new Error("Gemini در زمان کوتاه نتیجه نداد؛ نتیجه سریع‌تر AIهای موازی استفاده می‌شود.");
    };

    const runGeminiLane = async () => {
      let lastError = null;
      const attempts = maxFallbacks > 0 ? maxFallbacks : 0;
      if (!attempts) throw new Error("Gemini مسیر آماده نیست؛ تحلیل موازی ادامه پیدا می‌کند.");
      for (let attempt = 1; attempt <= attempts; attempt += 1) {
        try {
          analysisSetProgress(68, "تحلیل موازی محتوا", attempt === 1
            ? "Gemini + Groq + OpenRouter همزمان در حال تحلیل ویدئو هستند…"
            : `Gemini مدل جایگزین ${attempt - 1} را همزمان امتحان می‌کند…`);
          if (attempt > 1) log(`تلاش جایگزین Gemini ${attempt - 1} همزمان با AIهای دیگر شروع شد.`, "info");
          const started = await startInteraction();
          return await pollGemini(started, String(started?.model || ""));
        } catch (e) {
          lastError = e;
          const info = e?.data || {};
          const retryable = Boolean(info.retryable) || e?.status === 503 || /high demand|rate limit|resource exhausted|quota|capacity|unavailable|temporar/i.test(String(e?.message || ""));
          if (retryable && attempt < attempts) {
            const failedModel = String(info.failedModel || "");
            if (failedModel) failedModels.add(failedModel);
            await wait(600);
            continue;
          }
          throw e;
        }
      }
      throw lastError || new Error("Gemini نتیجه قابل استفاده نداد.");
    };

    // Start every lane immediately. No provider waits for another provider.
    // IMPORTANT: a rejected scout lane is NOT a production failure. The
    // browser must keep the conveyor moving even when Gemini, Groq or
    // OpenRouter is temporarily unavailable.
    const scoutLane = startParallelScouts().catch(error => {
      lastFailure = error;
      log(`⚠️ مسیر تصویری Groq/OpenRouter شکست خورد؛ خط تولید متوقف نمی‌شود. ${String(error?.message || error)}`, "warning");
      return null;
    });
    const geminiLane = runGeminiLane().catch(error => {
      lastFailure = error;
      log(`⚠️ مسیر Gemini در این نوبت نتیجه نداد؛ AIهای دیگر و خط تولید ادامه می‌دهند. ${String(error?.message || error)}`, "warning");
      return null;
    });
    log("🚀 هر سه مسیر تحلیل همزمان شروع شدند: Gemini + Groq + OpenRouter. خط تولید منتظر هیچ هوش مصنوعی منفردی نمی‌ماند.", "info");

    resultPayload = await Promise.any([
      geminiLane.then(x => x || Promise.reject(new Error("Gemini lane unavailable"))),
      scoutLane.then(x => x || Promise.reject(new Error("scout lane unavailable")))
    ]).catch(() => null);
    completed = Boolean(resultPayload?.analysis);
    if (completed) {
      pipelineReleased = true;
      log(`⚡ اولین تحلیل معتبر آماده شد: ${resultPayload.provider || resultPayload.model || "Gemini"}. ادامه تولید بدون انتظار برای هوش مصنوعی کندتر انجام می‌شود.`, "success");
    }

    // If every visual provider failed, this is a degraded-but-valid hand-off,
    // not a fatal build error. The text AI pool can still build the script from
    // the user's verified description while the rest of the pipeline continues.
    if (!completed || !resultPayload?.analysis) {
      pipelineReleased = true;
      const reason = String(lastFailure?.message || "هیچ موتور تصویری در این نوبت نتیجه نداد.");
      log(`⚡ تحلیل تصویری این نوبت آماده نشد؛ سناریو، صدا، برنامه صحنه و رندر بدون توقف ادامه پیدا می‌کنند. ${reason}`, "warning");
      resultPayload = {
        status: "degraded",
        provider: "ai-conveyor",
        analysis: { summary: "", facts: [], scenes: [], script: "", providers: [], providerModels: [], coordinated: false },
        degraded: true
      };
    }

    // Never wait for a slow provider. Give already-finished specialists a very
    // short window to enrich the fastest result before scripting/voice starts.
    // Keep late specialists alive, but they are no longer allowed to control the main progress bar.
    pipelineReleased = true;
    const extraInsights = await collectParallelInsights(900);
    const coordinatedResult = mergeAiAnalyses(resultPayload, extraInsights);
    // Keep the slower specialists alive after the first winner. Their late
    // results are attached to the analysis object and consumed by the script
    // stage if they finish while the next AI tasks are running.
    const lateEnrichmentPromise = collectParallelInsights(4500).then(late => {
      if (!Array.isArray(late) || !late.length) return coordinatedResult || resultPayload.analysis;
      return mergeAiAnalyses(resultPayload, late);
    }).catch(() => coordinatedResult || resultPayload.analysis);
    if (coordinatedResult?.coordinated) {
      log(`هماهنگی هوش مصنوعی کامل شد: ${coordinatedResult.providers.length} موتور در زمینه مشترک استفاده شدند (${coordinatedResult.providers.join(" + ")}).`, "success");
    }
    // HARD UI OWNERSHIP: from the moment a visual-AI result is handed off,
    // this function is background work only. It must NEVER write 92% (or any
    // other progress value) because the main conveyor owns the visible stages.
    // No global progress/stage writes here. The main conveyor owns the hand-off.
    const result = coordinatedResult || resultPayload.analysis;
    try { Object.defineProperty(result, "_lateEnrichmentPromise", { value: lateEnrichmentPromise, enumerable: false, configurable: true }); } catch (_) {}

    state.videoAnalysis = result;
    updateVideoAnalysisUI();
    if (result.script) {
      state.script = result.script.trim();
      $("#scriptEditor").value = state.script;
      $("#scriptEditor").disabled = false;
      $("#editScript").disabled = false;
      updateScriptMeta(state.script, "تحلیل ویدئو");
    }
    const scenes = Array.isArray(result.scenes) ? result.scenes : [];
    if (scenes.length) {
      log(`تحلیل ویدئو کامل شد: ${scenes.length} بخش مهم شناسایی شد.`, "success");
      scenes.slice(0, 8).forEach((scene, i) => log(`${String(i + 1).padStart(2, "0")} · ${scene.start || ""}${scene.end ? `–${scene.end}` : ""} · ${scene.title || scene.description || "بخش ویدئو"}`));
    } else log("تحلیل ویدئو کامل شد و سناریوی مبتنی بر محتوای واقعی آماده است.", "success");
    // IMPORTANT: this function can finish late, after the main conveyor has
    // already moved to script/voice/render. In that case this is only a late
    // enrichment result. Never rewind the visible stage/progress back to 22%.
    // Analysis completion is data-only. The main conveyor advances stages.
    // This prevents a fast/late analysis promise from leaving the UI on stage 01.
    log("🤝 نتیجه تحلیل ویدئو دریافت شد؛ خط تولید اصلی کنترل مرحله را در اختیار دارد.", "success");
    return result;
  } catch (e) {
    const detail = String(e?.message || e);
    state.videoAnalysis = null;
    updateVideoAnalysisUI();
    if (allowDegraded) {
      // Automatic production must never die because a single visual provider
      // failed. Return a safe hand-off so the text/voice/render lanes continue.
      state.conveyorReleased = true;
      log(`⚡ تحلیل تصویری با خطای سرویس مواجه شد، اما خط تولید متوقف نشد. ${detail}`, "warning");
      return {
        status: "degraded",
        provider: "ai-conveyor",
        degraded: true,
        analysis: { summary: "", facts: [], scenes: [], script: "", providers: [], providerModels: [], coordinated: false },
        error: detail
      };
    }
    // Manual video-analysis requests still show a real error to the user.
    if (releasedByWatchdog) {
      log(`⚡ تحلیل پس‌زمینه بعد از تحویل خط تولید با خطا تمام شد؛ نتیجه اصلی تولید بدون توقف ادامه می‌یابد. ${detail}`, "warning");
      return state.videoAnalysis;
    }
    // Manual analysis errors are reported in the dedicated analysis status/log.
    // Never mark the global production stage as failed from a background worker.
    analysisProgress(0, "تحلیل متوقف شد", detail.includes("سهمیه روزانه") || detail.includes("daily quota")
      ? "سهمیه روزانه Gemini تمام شده است؛ بعد از بازنشانی سهمیه دوباره تلاش کن."
      : detail);
    log(`تحلیل ویدئو انجام نشد: ${detail}`, "error");
    throw new Error(detail);
  } finally {
    clearTimeout(watchdogTimer);
    state.videoAnalysisBusy = false;
    state.videoAnalysisJobActive = false;
    updateVideoAnalysisUI();
  }
}

function fallbackScript(brand, desc) {
  // Used only when no AI answers in time. It must say ONLY what the description says:
  // no brand label, no generic ad filler, no invented call to action.
  if ((state.scriptMode === "manual" || state.scriptMode === "hybrid") && state.customScript) return sanitizeSpoken(state.customScript);
  let t = sanitizeSpoken(desc);
  if (!t) return "";
  if (state.language !== "en") t = t.replace(/,/g, "،");
  t = t.replace(/\s+([،.!?؟؛])/g, "$1");
  if (!/[.!?؟]$/.test(t)) t += ".";
  return t;
}

const thumbCache = new WeakMap();
// real first-frame thumbnail for a video file (cached); resolves null when the browser cannot decode it
function makeVideoThumb(file) {
  if (thumbCache.has(file)) return thumbCache.get(file);
  const p = new Promise(res => {
    const v = document.createElement("video"), u = URL.createObjectURL(file);
    v.muted = true; v.playsInline = true; v.preload = "metadata"; v.src = u;
    let finished = false; const done = val => { if (finished) return; finished = true; clearTimeout(timer); URL.revokeObjectURL(u); res(val); };
    const timer = setTimeout(() => done(null), 9000);
    v.onerror = () => done(null);
    v.onloadedmetadata = () => { try { v.currentTime = Math.min(0.5, (v.duration || 1) / 4); } catch (_) {} };
    v.onseeked = () => {
      try {
        const s = Math.min(1, 280 / Math.max(v.videoWidth || 1, v.videoHeight || 1)), c = document.createElement("canvas");
        c.width = Math.max(2, Math.round(v.videoWidth * s)); c.height = Math.max(2, Math.round(v.videoHeight * s));
        c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
        done({ url: c.toDataURL("image/jpeg", 0.72), dur: v.duration });
      } catch (_) { done(null); }
    };
  });
  thumbCache.set(file, p); return p;
}
const fmtClock = s => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

function assetPreview() {
  const wrap = $("#assets"); wrap.innerHTML = "";
  if (!state.assets.length) { wrap.innerHTML = `<span class="asset-empty">هنوز فایلی اضافه نشده</span>`; return; }
  state.assets.forEach((f, i) => {
    const item = document.createElement("div"); item.className = "asset-item";
    const isVid = isVideoFile(f);
    if (!isVid) {
      const img = document.createElement("img"); img.alt = `تصویر ${i + 1}`; img.src = URL.createObjectURL(f); img.onload = () => URL.revokeObjectURL(img.src); item.appendChild(img);
    } else {
      item.innerHTML = `<div class="video-thumb"><i>▶</i></div>`;
      const box = item.querySelector(".video-thumb");
      makeVideoThumb(f).then(r => { if (!r || !box.isConnected) return; box.style.backgroundImage = `url(${r.url})`; box.classList.add("has-frame"); if (r.dur) box.insertAdjacentHTML("beforeend", `<b>${fmtClock(r.dur)}</b>`); });
    }
    item.insertAdjacentHTML("beforeend", `<span>${i + 1}</span><button type="button" aria-label="حذف">×</button>`);
    if (!isVid) {
      const timing = document.createElement("label");
      timing.className = "asset-duration";
      timing.innerHTML = `مدت نمایش <input type="number" min="1" max="600" step="1" value="${state.assetDurations[i] || 5}" aria-label="مدت نمایش عکس به ثانیه"> ثانیه`;
      const durationInput = timing.querySelector("input");
      durationInput.addEventListener("change", () => {
        state.assetDurations[i] = Math.max(1, Math.min(600, Number(durationInput.value) || 5));
        durationInput.value = state.assetDurations[i];
      });
      item.appendChild(timing);
    }
    item.querySelector("button").onclick = () => { state.assets.splice(i, 1); state.assetDurations.splice(i, 1); state.videoAnalysis = null; assetPreview(); updateVideoAnalysisUI(); };
    wrap.appendChild(item);
  });
}

$("#files").onchange = e => {
  // adding files again APPENDS (the old behaviour silently replaced everything chosen before)
  const keyOf = f => `${f.name}|${f.size}|${f.lastModified}`, have = new Set(state.assets.map(keyOf));
  let added = 0;
  [...e.target.files].forEach(f => { if (have.has(keyOf(f))) return; have.add(keyOf(f)); state.assets.push(f); state.assetDurations.push(isVideoFile(f) ? 0 : 5); added++; });
  e.target.value = "";
  state.videoAnalysis = null;
  assetPreview();
  renderVideoLibrary();
  updateVideoAnalysisUI();
  log(`${added} فایل اضافه شد (در مجموع ${state.assets.length})؛ فرمت هر فایل هنگام ساخت به‌صورت خودکار بررسی و در صورت نیاز تبدیل می‌شود.`, "success");
};

$("#videoAnalysisBtn").onclick = async () => {
  if (state.busy) return;
  try { await analyzeUploadedVideo(); } catch (_) {}
};
$("#music").onchange = e => { const f = e.target.files[0]; $("#musicName").textContent = f ? f.name : "اختیاری"; };
$("#lang").onchange = e => { state.language = e.target.value; setDir(); $("#brand").placeholder = t("brandPlaceholder"); $("#desc").placeholder = t("descPlaceholder"); };
$("#duration").onchange = e => { if (e.target.value === "auto") { state.durationAuto = true; state.duration = 30; } else { state.durationAuto = false; state.duration = +e.target.value; } };
$("#duration").setAttribute("autocomplete", "off"); $("#duration").value = "auto"; state.duration = 30; state.durationAuto = true;
$("#brandColor").oninput = e => { state.brandColor = e.target.value; $("#colorHex").textContent = e.target.value.toUpperCase(); document.documentElement.style.setProperty("--brand", e.target.value); };

function updatePlatformUI() {
  const label = platformLabel(state.platform);
  const ratio = outputRatio(state.platform);
  $$(".style-chip[data-style]").forEach(x => x.classList.toggle("active", x.dataset.style === state.platform));
  $("#selectedPlatform").textContent = `${label} · ${ratio}`;
  $("#stageFormat").textContent = `خروجی ${ratio} با صدا و زیرنویس`;
}

function buildModeLabel(mode) {
  return ({ pro: "ساخت حرفه‌ای", fast: "ساخت سریع", video: "تحلیل هوشمند ویدئو", manual: "سناریوی اختصاصی من", hybrid: "همکاری من + AI" })[mode] || "ساخت حرفه‌ای";
}

function updateBuildModeUI() {
  const meta = {
    pro: { title: "🎬 ساخت حرفه‌ای", summary: "برای تبلیغاتی که می‌خواهی رسانه‌ها و ویدئوی معرفی با دقت تحلیل شوند.", selected: "حرفه‌ای · تحلیل + AI", button: "✦ ساخت تبلیغ حرفه‌ای" },
    fast: { title: "⚡ ساخت سریع", summary: "تحلیل عمیق ویدئو حذف می‌شود تا سریع‌تر به سناریو، گویندگی و خروجی برسی.", selected: "سریع · کمترین انتظار", button: "⚡ ساخت سریع تبلیغ" },
    video: { title: "🔍 تحلیل هوشمند ویدئو", summary: "ویدئوی معرفی با Gemini بررسی می‌شود و سناریو بر اساس صحنه‌ها و قابلیت‌های واقعی ساخته می‌شود.", selected: "ویدئو · تحلیل Gemini", button: "🔍 تحلیل و ساخت تبلیغ" },
    manual: { title: "✎ سناریوی اختصاصی من", summary: "سناریو کاملاً از متن تو می‌آید؛ هیچ بازنویسی هوش مصنوعی روی متن اصلی انجام نمی‌شود.", selected: "اختصاصی · کنترل کامل", button: "✎ ساخت از سناریوی من" },
    hybrid: { title: "✦+ همکاری من + AI", summary: "پیش‌نویس تو حفظ می‌شود و هوش مصنوعی آن را حرفه‌ای، منسجم و متناسب با زمان و پلتفرم می‌کند.", selected: "همکاری · تو + AI", button: "✦+ پرداخت سناریو با AI" }
  }[state.buildMode] || null;
  if (!meta) return;
  const selected = $("#selectedBuildMode");
  const info = $("#buildModeInfo");
  const btn = $("#scriptBtn");
  const custom = $("#customScriptWrap");
  if (selected) selected.textContent = meta.selected;
  if (info) info.innerHTML = `<strong>${escapeHtml(meta.title)}</strong><span>${escapeHtml(meta.summary)}</span>`;
  if (btn) btn.textContent = meta.button;
  if (custom) custom.hidden = !["manual", "hybrid"].includes(state.buildMode);
}

function bindSubtitleControls() {
  const apply = () => {
    $$(".subtitle-opt").forEach(x => x.classList.toggle("active", (x.dataset.subtitles === "on") === state.subtitlesOn));
    $$(".sub-color").forEach(x => x.classList.toggle("active", x.dataset.subColor === state.subtitleColor));
    const box = $("#subtitleColors"); if (box) box.hidden = !state.subtitlesOn;
    const pv = $("#subtitlePreview"); if (pv) { pv.hidden = !state.subtitlesOn; pv.style.color = state.subtitleColor; }
    const label = $("#subtitleState"); if (label) label.textContent = state.subtitlesOn ? "با زیرنویس" : "بدون زیرنویس";
  };
  $$(".subtitle-opt").forEach(b => { b.onclick = e => { e.preventDefault(); state.subtitlesOn = b.dataset.subtitles === "on"; apply(); }; });
  $$(".sub-color").forEach(b => { b.onclick = e => { e.preventDefault(); state.subtitleColor = b.dataset.subColor; apply(); }; });
  apply();
}

function bindStudioOptions() {
  const apply = () => {
    const story = state.buildMode === "story" || state.buildMode === "real";
    const secKey = state.buildMode === "story" ? "story" : state.buildMode === "real" ? "real" : "media";
    $$(".section-tab").forEach(b => { const on = b.dataset.section === secKey; b.classList.toggle("active", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
    const panel = $("#storyPanel"); if (panel) panel.hidden = !story;
    const wsRoot = $(".mobile-workspace"); if (wsRoot) wsRoot.dataset.mode = secKey;
    if (typeof refreshWizard === "function") refreshWizard();
    const descField = $("#desc")?.closest(".field"); if (descField) descField.style.display = story ? "none" : "";
    const durField = $("#duration")?.closest(".field"); if (durField) durField.style.display = story ? "none" : "";
    $$(".quality-field").forEach(x => { const q = $("#qualityState"); if (q) q.textContent = state.quality === "hd" ? "کیفیت بالا · 1080p" : "روان · 720p"; });
    $$(".seg-opt[data-quality]").forEach(b => b.classList.toggle("active", b.dataset.quality === state.quality));
    if (story && $("#scriptBtn")) $("#scriptBtn").textContent = state.buildMode === "real" ? "🎥 ساخت انیمیشن واقعی" : "🎭 ساخت انیمیشن داستانی";
  };
  $$(".section-tab").forEach(b => {
    b.onclick = e => {
      e.preventDefault();
      state.buildMode = b.dataset.section === "story" ? "story" : b.dataset.section === "real" ? "real" : "pro";
      state.scriptMode = "ai";
      $$(".creation-mode[data-build-mode]").forEach(x => x.classList.toggle("active", x.dataset.buildMode === state.buildMode));
      updateBuildModeUI(); apply();
      log(state.buildMode === "story" ? "بخش انیمیشن ۳بعدی فعال شد." : state.buildMode === "real" ? "بخش انیمیشن واقعی فعال شد." : "بخش تبلیغ با رسانه‌های خودت فعال شد.", "success");
    };
  });
  $$(".seg-opt[data-quality]").forEach(b => { b.onclick = e => { e.preventDefault(); state.quality = b.dataset.quality; apply(); }; });
  const hj = $("#hijabToggle"); if (hj) hj.onchange = () => { state.hijab = hj.checked; };
  const sm = $("#storyMood"); if (sm) sm.onchange = () => { state.storyMood = sm.value; };
  const sc3 = $("#storyCamera"); if (sc3) sc3.onchange = () => { state.storyCamera = sc3.value; };
  const s3 = $("#story3dToggle"); if (s3) s3.onchange = () => { state.story3d = s3.checked; };
  apply();
}

function bindChoiceControls() {
  bindSubtitleControls();
  bindStudioOptions();
  // Bind directly to each button. This is intentionally not delegated from document:
  // on some Android WebViews/browsers a delegated click can be swallowed when cards
  // contain nested text/inline elements. Direct handlers make every choice reliable.
  $$(".style-chip[data-style]").forEach(button => {
    button.type = "button";
    button.setAttribute("aria-pressed", button.dataset.style === state.platform ? "true" : "false");
    button.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      state.style = button.dataset.style;
      state.platform = button.dataset.style;
      updatePlatformUI();
      $$(".style-chip[data-style]").forEach(x => x.setAttribute("aria-pressed", x === button ? "true" : "false"));
      log(`پلتفرم خروجی روی «${platformLabel(state.platform)}» تنظیم شد.`, "success");
    };
  });

  $$(".creation-mode[data-build-mode]").forEach(button => {
    button.type = "button";
    const active = button.dataset.buildMode === state.buildMode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
    button.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      state.buildMode = button.dataset.buildMode;
      const mode = state.buildMode;
      state.scriptMode = mode === "manual" ? "manual" : mode === "hybrid" ? "hybrid" : "ai";
      $$(".creation-mode[data-build-mode]").forEach(x => {
        const isActive = x.dataset.buildMode === mode;
        x.classList.toggle("active", isActive);
        x.setAttribute("aria-pressed", isActive ? "true" : "false");
      });
      updateBuildModeUI();
      log(`حالت ساخت روی «${buildModeLabel(mode)}» تنظیم شد.`, "success");
    };
  });

  $$(".view-tab[data-view]").forEach(button => {
    button.type = "button";
    button.setAttribute("aria-pressed", button.dataset.view === state.activeView ? "true" : "false");
    button.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      state.activeView = button.dataset.view;
      $$(".view-tab[data-view]").forEach(x => {
        const active = x === button;
        x.classList.toggle("active", active);
        x.setAttribute("aria-pressed", active ? "true" : "false");
      });
      $$(".workspace-panel[data-workspace]").forEach(x => {
        x.hidden = x.dataset.workspace !== state.activeView;
      });
      const stateLabel = $("#viewState");
      if (stateLabel) stateLabel.textContent = state.activeView === "library" ? "کتابخانه" : "استودیو";
      if (state.activeView === "library") renderVideoLibrary();
      const target = document.querySelector(`[data-workspace="${state.activeView}"]`);
      if (target) setTimeout(() => target.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
    };
  });
}

function bindWorkspaceNavigation() {
  const root = $(".mobile-workspace");
  const items = $$(".workspace-nav-item[data-focus]");
  if (!root || !items.length) return;
  const setFocus = (focus, scroll = true) => {
    root.classList.remove("focus-studio", "focus-analysis", "focus-script", "focus-library");
    root.classList.add(`focus-${focus}`);
    items.forEach(btn => {
      const active = btn.dataset.focus === focus;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (focus === "library") {
      state.activeView = "library";
      $$(".view-tab[data-view]").forEach(x => x.classList.toggle("active", x.dataset.view === "library"));
      $$(".workspace-panel[data-workspace]").forEach(x => { x.hidden = x.dataset.workspace !== "library"; });
      renderVideoLibrary();
    } else {
      state.activeView = "preview";
      $$(".view-tab[data-view]").forEach(x => x.classList.toggle("active", x.dataset.view === "preview"));
      $$(".workspace-panel[data-workspace]").forEach(x => { x.hidden = x.dataset.workspace !== "preview"; });
    }
    const target = focus === "library" ? $(".library") : $(".setup");
    if (scroll && target) setTimeout(() => target.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  };
  items.forEach(btn => {
    btn.type = "button";
    btn.onclick = (event) => { event.preventDefault(); event.stopPropagation(); setFocus(btn.dataset.focus); };
  });
  setFocus("studio", false);
}


// ---------------------------------------------------------------------------------------------
// Step-by-step wizard: 1 story → 2 style & voices → 3 build & download. One thing on screen at a time.
// ---------------------------------------------------------------------------------------------
function initWizard() {
  const root = $(".mobile-workspace"); if (!root || $("#wizBar")) return;
  const tag = (el, steps) => { if (el) el.dataset.w = steps; };
  tag($(".setup > .section-head"), "");
  tag($("#desc")?.closest(".field"), "1"); tag($(".quick-grid"), "1"); tag($(".output-type-field"), "1");
  tag($("#storyPanel"), "1 2"); tag($("#storyDesc")?.closest(".field"), "1"); tag($(".story3d-opts"), "2");
  tag($("#hijabToggle")?.closest(".anim-toggle"), "2"); tag($(".voice-legend"), "");
  tag($(".creation-mode-field"), "2"); tag($(".media-field"), "1"); tag($(".button-row"), "");
  tag($(".production"), "3"); tag($(".result"), "3"); tag($(".library"), "lib"); tag($(".view-switch"), "");
  // rarely-needed options live in one collapsed box
  const adv = document.createElement("details"); adv.className = "adv"; adv.dataset.w = "2";
  adv.innerHTML = "<summary>⚙️ تنظیمات بیشتر <small>زیرنویس، موسیقی، کیفیت، پلتفرم</small></summary>";
  const row = $(".button-row");
  [$("#selectedPlatform")?.closest(".field"), $(".compact-options"), $(".subtitle-field"), $(".quality-field")].forEach(n => { if (n) { n.classList.remove("focus-studio-only"); adv.appendChild(n); } });
  row?.parentNode.insertBefore(adv, row);

  const bar = document.createElement("div"); bar.id = "wizBar"; bar.className = "wiz-bar";
  bar.innerHTML = [["1", "داستان"], ["2", "سبک و صدا"], ["3", "ساخت"]].map(([n, l]) => `<button type="button" data-go="${n}"><i>${n}</i><span>${l}</span></button>`).join("<em></em>") + `<em></em><button type="button" data-go="lib" class="lib-tab"><i>📚</i><span>ویدئوهای من</span></button>`;
  root.prepend(bar);
  const nav = document.createElement("div"); nav.className = "wiz-nav"; nav.id = "wizNav";
  nav.innerHTML = '<button type="button" id="wizBack" class="secondary">→ قبلی</button><button type="button" id="wizNext" class="primary">بعدی ←</button>';
  document.body.appendChild(nav);

  const story = () => state.buildMode === "story" || state.buildMode === "real";
  const valid = () => story() ? ($("#storyDesc")?.value || "").trim().length > 8 : (($("#desc")?.value || "").trim().length > 3 || state.assets.length > 0);
  const warn = () => { const el = story() ? $("#storyDesc") : $("#desc"); if (el) { el.focus(); el.classList.add("shake"); setTimeout(() => el.classList.remove("shake"), 600); } };
  window.goWizard = n => {
    if (n > 1 && n !== 3 && !valid()) return warn();
    if (n === 3 && !state.busy && !state.generated && !valid()) return warn();
    state.wizStep = n; refreshWizard();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  bar.querySelectorAll("[data-go]").forEach(b => b.onclick = () => goWizard(b.dataset.go === "lib" ? "lib" : Number(b.dataset.go)));
  $("#wizBack").onclick = () => goWizard(Math.max(1, state.wizStep - 1));
  $("#wizNext").onclick = () => {
    if (state.wizStep === 1) return goWizard(2);
    if (state.wizStep === 2) { if (!valid()) return warn(); goWizard(3); setTimeout(() => $("#scriptBtn")?.click(), 60); }
  };
  // example chips
  $$(".ex-chips [data-ex]").forEach(b => b.onclick = () => { const t = $("#storyDesc"); if (t) { t.value = b.dataset.ex; t.focus(); } });
  // library + new project
  const prevNew = $("#newBtn").onclick;
  $("#newBtn").onclick = e => { const r = prevNew ? prevNew(e) : undefined; const sd = $("#storyDesc"); if (sd) sd.value = ""; state.wizStep = 1; refreshWizard(); return r; };
  refreshWizard();
}
function refreshWizard() {
  const root = $(".mobile-workspace"); if (!root || !$("#wizBar")) return;
  const step = state.wizStep, lib = step === "lib";
  root.dataset.wiz = String(step);
  $$("#wizBar [data-go]").forEach(b => { const isLib = b.dataset.go === "lib", n = Number(b.dataset.go); b.classList.toggle("active", isLib ? lib : n === step); b.classList.toggle("done", !isLib && !lib && n < step); });
  $("#wizBar").hidden = false;
  $$(".workspace-panel[data-workspace]").forEach(x => { x.hidden = lib ? x.dataset.workspace !== "library" : x.dataset.workspace !== "preview"; });
  if (lib) renderVideoLibrary();
  const nav = $("#wizNav"), next = $("#wizNext"), back = $("#wizBack");
  nav.hidden = lib || step === 3 && !true;
  back.style.visibility = step === 1 || lib ? "hidden" : "visible";
  next.style.display = step === 3 || lib ? "none" : "";
  back.textContent = step === 3 ? "✏️ تغییر داستان" : "→ قبلی";
  if (step === 3) { back.style.visibility = "visible"; back.onclick = () => goWizard(1); } else back.onclick = () => goWizard(Math.max(1, step - 1));
  next.textContent = step === 1 ? "بعدی ←" : (state.buildMode === "story" || state.buildMode === "real" ? "✨ ساخت انیمیشن" : "✦ ساخت تبلیغ");
  document.body.dataset.wiz = String(step);
}

bindWorkspaceNavigation();
bindChoiceControls();
initWizard();
updateBuildModeUI();
updatePlatformUI();
updateVideoAnalysisUI();

$("#demoBtn").onclick = () => {
  $("#brand").value = "";
  $("#desc").value = "بازارک یک بازار آنلاین برای خرید و فروش کالا، خدمات و آگهی‌ها در افغانستان است. کاربران می‌توانند آگهی ثبت کنند، محصولات مورد نیازشان را پیدا کنند و با فروشنده ارتباط بگیرند.";
  state.language = "fa"; $("#lang").value = "fa"; setDir();
  log("نمونه واقعی بازارک برای شروع سریع وارد شد.", "success");
  setProgress(5, "نمونه آماده است", "حالا روی «ساخت تبلیغ با AI» بزن.");
};

$("#scriptBtn").onclick = async () => {
  if (state.busy) return;
  if (state.buildMode === "story" || state.buildMode === "real") return runStoryPipeline();
  const brand = brandName(), desc = $("#desc").value.trim();
  const customScript = $("#customScript").value.trim();
  state.customScript = customScript;
  if ((state.scriptMode !== "manual" && !desc) || ((state.scriptMode === "manual" || state.scriptMode === "hybrid") && !customScript)) {
    const msg = state.scriptMode === "manual" ? "متن سناریوی اختصاصی را وارد کن." : state.scriptMode === "hybrid" ? "توضیحات محصول و متن سناریوی خودت را وارد کن." : t("missing");
    setProgress(0, "اطلاعات ناقص", msg); log(msg, "error"); return;
  }
  state.busy = true; state.generated = false; $("#scriptBtn").disabled = true; $("#renderBtn").disabled = true; $("#downloadBtn").disabled = true;
  $("#resultActions").hidden = true; $("#scriptEditor").disabled = true; $("#editScript").disabled = true;
  $("#log").innerHTML = ""; $("#stage").innerHTML = `<div class="processing"><div class="spinner"></div><strong>در حال آماده‌سازی پروژه...</strong><small>این صفحه در طول کار وضعیت واقعی هر مرحله را نشان می‌دهد.</small></div>`;
  $("#overallState").textContent = "● در حال تولید";

  let stopConveyorWatchdog = () => {};
  try {
    stopConveyorWatchdog = startConveyorWatchdog();
    setStage(0); setProgress(8, "اطلاعات", t("analyze")); log(brand ? `شروع پروژه «${brand}» با ${state.assets.length} رسانه.` : `شروع پروژه با ${state.assets.length} رسانه.`); await wait(250);
    if (state.assets.length) log(t("mediaReady"), "success"); else log(t("noMedia"));

    let videoAnalysis = state.videoAnalysis;
    // Raw-video mode: ONE uploaded video in the media section => the video stays untouched, only narration is added.
    if (state._restoreDur) { state.duration = state._restoreDur.d; state.durationAuto = state._restoreDur.a; state._restoreDur = null; }
    const rawVideoFile = state.assets.length === 1 && isVideoFile(state.assets[0]) && !["animation", "story", "real"].includes(state.buildMode) ? state.assets[0] : null;
    state.rawVideo = !!rawVideoFile; state.rawVideoSeconds = 0;
    if (rawVideoFile) {
      state.rawVideoSeconds = await probeVideoSeconds(rawVideoFile);
      if (state.rawVideoSeconds > 0) { state._restoreDur = { d: state.duration, a: state.durationAuto }; state.duration = Math.max(5, Math.round(state.rawVideoSeconds)); state.durationAuto = false; }
      log("🎞️ ویدئوی تو دست‌نخورده می‌ماند؛ فقط گویندگیِ هوشمند بر اساس محتوای واقعی ویدئو روی آن قرار می‌گیرد.", "success");
    }
    const shouldAnalyzeVideo = state.buildMode === "pro" || state.buildMode === "video" || !!rawVideoFile;
    // FAST TEAM START: while Gemini/Groq/OpenRouter analyze the video, the text
    // specialists immediately start building a provisional script from the
    // verified user input. This removes idle time between analysis and scripting.
    let earlyScriptPoolPromise = null;
    if (state.scriptMode !== "manual") {
      const earlyTargetWords = targetWordsForDuration(state.duration);
      earlyScriptPoolPromise = api("/api/ai/work-pool", {
        brand, description: desc, customScript: state.scriptMode === "hybrid" ? customScript : "",
        scriptMode: state.scriptMode, language: state.language, duration: state.duration, auto: state.durationAuto,
        targetWords: earlyTargetWords, phase: "script", rawVideo: !!state.rawVideo, videoSeconds: Math.round(state.rawVideoSeconds || 0),
        analysis: { summary: "", facts: [], scenes: [], script: "" }
      }, 45000).then(pool => {
        if (pool?.script) {
          log(`⚡ مسیر سناریوی سریع آماده شد؛ ${Array.isArray(pool.providers) ? pool.providers.length : 1} AI همزمان روی متن اولیه کار کردند.`, "success");
          return pool;
        }
        return null;
      }).catch(err => {
        log(`مسیر سناریوی موازی هنوز آماده نیست؛ تحلیل ویدئو بدون توقف ادامه دارد. ${String(err?.message || err)}`, "info");
        return null;
      });
    }

    if (shouldAnalyzeVideo && state.assets.some(isVideoFile) && state.scriptMode !== "manual" && !videoAnalysis) {
      // TRUE CONVEYOR: video understanding is allowed only a short hand-off
      // window. If visual AI is slower, scripting/TTS/rendering continue while
      // Gemini/Groq/OpenRouter finish in the background.
      const analysisPromise = analyzeUploadedVideo({ allowDegraded: true }).catch(err => {
        log(`⚡ مسیر تحلیل ویدئو به خط تولید تحویل نشد؛ سایر AIها مستقل ادامه می‌دهند. ${String(err?.message || err)}`, "warning");
        return { status: "degraded", degraded: true, analysis: { summary: "", facts: [], scenes: [], script: "", providers: [] } };
      });
      state.backgroundVideoAnalysisPromise = analysisPromise;
      videoAnalysis = await Promise.race([
        analysisPromise,
        wait(1000).then(() => null)
      ]);
      if (videoAnalysis && !videoAnalysis.degraded) {
        state.conveyorReleased = true;
      } else {
        state.conveyorReleased = true;
        videoAnalysis = state.videoAnalysis || { summary: "", facts: [], scenes: [], script: "", providers: [] };
        log("⚡ خط تولید بدون انتظار برای تحلیل تصویری ادامه یافت؛ Gemini، Groq و OpenRouter هنوز در پس‌زمینه مشغول‌اند و نتیجه‌شان بعداً وارد برنامه تولید می‌شود.", "success");
        analysisPromise.then(late => {
          if (late?.summary || late?.script || late?.scenes?.length || late?.facts?.length) {
            state.videoAnalysis = late;
            updateVideoAnalysisUI();
            log("🤝 تحلیل تصویری دیررس رسید و برای غنی‌سازی صحنه‌ها و کنترل کیفیت ذخیره شد.", "success");
          }
          return late;
        }).catch(err => log(`تحلیل تصویری پس‌زمینه پایان یافت: ${String(err?.message || err)}`, "info"));
      }
    }
    if (state.buildMode === "video" && !state.assets.some(isVideoFile)) {
      log("حالت تحلیل ویدئو انتخاب شده اما ویدئویی اضافه نشده است؛ سناریو با اطلاعات متنی ادامه پیدا می‌کند.", "info");
    }
    if (state.buildMode === "fast") {
      log("حالت ساخت سریع فعال است؛ تحلیل عمیق ویدئو برای کاهش زمان انتظار رد شد.", "info");
    }
    // Stage 01 is now genuinely complete before stage 02 becomes active.
    state.conveyorReleased = true;
    setStage(0, "done");
    setStage(1); setProgress(22, "سناریو", state.scriptMode === "manual" ? "سناریوی اختصاصی تو آماده می‌شود." : state.scriptMode === "hybrid" ? "AI سناریوی تو را حرفه‌ای‌تر و منسجم‌تر می‌کند؛ هوش مصنوعی منتظر می‌ماند تا متن واقعی آماده شود." : "AI توضیحاتت را اصلاح می‌کند و فقط همان مطلب را به متن گویندگی تبدیل می‌کند.");
    let j;
    let productionPlanPromise = null;
    if (state.scriptMode === "manual") {
      j = { script: customScript, fallback: false, provider: "user" };
      log("سناریوی اختصاصی کاربر انتخاب شد.", "success");
    } else {
      const targetWords = targetWordsForDuration(state.duration);
      const currentAnalysis = videoAnalysis || {};
      // HARD NON-BLOCKING SCRIPT HANDOFF.
      // From this point onward the production conveyor may wait for at most
      // 800ms for a ready AI script. No fetch, Promise, Gemini poll, or work-pool
      // request is allowed to hold stage 02. All AI requests are fire-and-forget
      // background workers after this handoff.
      if (currentAnalysis?._lateEnrichmentPromise) {
        currentAnalysis._lateEnrichmentPromise.then(enriched => {
          if (enriched?.summary || enriched?.facts?.length || enriched?.scenes?.length) {
            state.videoAnalysis = enriched;
            updateVideoAnalysisUI();
            log(`🤝 نتیجه دیررس AIها بدون توقف خط تولید ادغام شد؛ ${Array.isArray(enriched.providers) ? enriched.providers.length : 1} موتور در زمینه مشترک هستند.`, "success");
          }
          return enriched;
        }).catch(() => {});
      }

      let contextualPoolPromise = null;
      try {
        log("🚀 چند هوش مصنوعی همزمان روی سناریو کار می‌کنند؛ اولین پاسخ معتبر استفاده می‌شود.", "info");
        contextualPoolPromise = api("/api/ai/work-pool", {
          brand, description: desc, customScript: state.scriptMode === "hybrid" ? customScript : "",
          scriptMode: state.scriptMode, language: state.language, duration: state.duration, auto: state.durationAuto,
          targetWords, phase: "script", rawVideo: !!state.rawVideo, videoSeconds: Math.round(state.rawVideoSeconds || 0),
          analysis: {
            summary: currentAnalysis.summary || "",
            facts: Array.isArray(currentAnalysis.facts) ? currentAnalysis.facts : [],
            scenes: Array.isArray(currentAnalysis.scenes) ? currentAnalysis.scenes : [],
            script: currentAnalysis.script || ""
          }
        }, 45000).catch(() => null);

        const analyzedScript = String(currentAnalysis.script || "").trim();
        if (analyzedScript) {
          j = { script: analyzedScript, fallback: false, provider: currentAnalysis.providers?.[0] || "video-analysis" };
          log("⚡ سناریوی استخراج‌شده از ویدئو فوراً وارد گویندگی شد؛ AIهای دیگر همزمان در پس‌زمینه ادامه می‌دهند.", "success");
        } else {
          // Wait for the FIRST AI that really returns a script (not just the first promise
          // to settle). The old 800 ms gate almost always timed out, so the generic filler
          // text (with the placeholder brand) was voiced instead of the real script.
          setProgress(30, "سناریو", "AI توضیحاتت را اصلاح و حرفه‌ای‌تر می‌کند...");
          const handoff = await firstUsablePool([contextualPoolPromise, earlyScriptPoolPromise].filter(Boolean), 45000);
          if (handoff?.script) {
            j = { script: String(handoff.script).trim(), fallback: false, provider: handoff.provider || "ai-work-pool" };
            log(`✓ سناریو از روی توضیحات تو و بدون افزودن محتوای اضافه آماده شد (${handoff.provider || "AI"}).`, "success");
          } else {
            j = { script: fallbackScript(brand, desc), fallback: true, provider: "description" };
            log("هیچ هوش مصنوعی به‌موقع پاسخ نداد؛ همان توضیحات خودت (پاک‌سازی‌شده و بدون افزودهٔ اضافه) گویندگی می‌شود.", "info");
          }
        }
      } catch (poolError) {
        j = { script: fallbackScript(brand, desc), fallback: true, provider: "description" };
        log(`AI Script Pool پاسخ نداد؛ خط تولید فوراً با پیش‌نویس تأییدشده ادامه یافت. ${String(poolError?.message || poolError)}`, "info");
      }

      // Never make a second attempt through /api/generate-script here. It was
      // previously an accidental hidden gate after the fast pool timed out.
      // Any late AI script is used for the next background planning pass.
    }
    state.script = sanitizeSpoken(j.script || fallbackScript(brand, desc));
    $("#scriptEditor").value = state.script; $("#scriptEditor").disabled = false; $("#editScript").disabled = false;
    updateScriptMeta(state.script, j.provider || (j.fallback ? "داخلی" : "AI"));
    const expectedWords = targetWordsForDuration(state.duration);
    const actualWords = state.script.trim().split(/\s+/).filter(Boolean).length;
    if (state.durationAuto) log(`${actualWords} کلمه؛ طول ویدئو به‌اندازهٔ همین متن تنظیم می‌شود.`, "success"); else log(`${actualWords} کلمه برای ویدئوی ${Math.round(state.duration / 60) >= 1 ? `${Math.round(state.duration / 60)} دقیقه` : `${state.duration} ثانیه`} آماده شد؛ هدف تقریبی ${expectedWords} کلمه است.`, actualWords >= Math.round(expectedWords * 0.72) ? "success" : "info");
    log(state.scriptMode === "manual" ? "سناریوی اختصاصی آماده شد." : state.scriptMode === "hybrid" ? "سناریو با همکاری کاربر و هوش مصنوعی آماده شد." : (j.fallback ? t("fallback") : "سناریوی هوشمند با موفقیت دریافت شد."), j.fallback ? "info" : "success");

    // While ElevenLabs is speaking, the visual/QA specialists keep working.
    productionPlanPromise = api("/api/ai/work-pool", {
      brand, description: desc, language: state.language, duration: state.duration,
      targetWords: targetWordsForDuration(state.duration), phase: "plan", script: state.script,
      analysis: {
        summary: videoAnalysis?.summary || "", facts: videoAnalysis?.facts || [],
        scenes: videoAnalysis?.scenes || [], script: state.script
      }
    }, 120000).then(plan => {
      state.aiProductionPlan = plan?.plan || null;
      if (Array.isArray(plan?.providers)) log(`🎯 AIهای همکار در زمان گویندگی هم بیکار نبودند: ${plan.providers.join(" + ")}. برنامه صحنه و کنترل کیفیت آماده شد.`, "success");
      return plan;
    }).catch(err => {
      log(`برنامه‌ریزی موازی صحنه تکمیل نشد؛ رندر با اطلاعات موجود ادامه پیدا می‌کند. ${String(err?.message || err)}`, "info");
      return null;
    });

    setStage(1, "done");
    setProgress(40, "سناریو آماده", "سناریو تأیید شد؛ بدون انتظار برای هوش مصنوعی دیگر وارد گویندگی می‌شویم.");
    log("مرحله سناریو با موفقیت کامل شد و تیک خورد.", "success");

    const animPromise = state.buildMode === "animation" ? prepareAnimation() : null;
    setStage(2);
    const stopVoiceProgress = animateProgress(42, 50, 120000, "گویندگی", t("voice"));
    log("مرحله گویندگی شروع شد؛ در حال دریافت صدای هوش مصنوعی از ElevenLabs...");
    const voice = await getVoice();
    stopVoiceProgress();
    if (!voice) {
      setStage(2, "error");
      setProgress(50, "گویندگی ناموفق بود", "برای ساخت ویدئوی دارای صدا، اتصال ElevenLabs را بررسی کن و دوباره ساخت تبلیغ را بزن.");
      $("#renderBtn").disabled = true;
      state.generated = false;
      $("#overallState").textContent = "● نیاز به بازسازی گویندگی";
      log("ویدئو بدون گویندگی ساخته نمی‌شود تا خروجی بی‌صدا تحویل نشود.", "error");
      return;
    }
    setStage(2, "done"); setProgress(52, "گویندگی آماده", state.voiceMode === "elevenlabs" ? t("voiceReady") : "گویندگی با مسیر پشتیبان هوش مصنوعی آماده شد؛ تولید ویدئو ادامه دارد."); log(state.voiceMode === "elevenlabs" ? t("voiceReady") : "گویندگی با مسیر پشتیبان هوش مصنوعی آماده شد و خط تولید ادامه پیدا می‌کند.", "success");

    setStage(3); setProgress(55, "صحنه‌ها", "رسانه‌ها، متن و رنگ برند برای ویدئو چیده می‌شوند..."); log("مرحله صحنه‌ها شروع شد؛ نتیجه AIهای همکار در صورت آماده‌بودن ادغام می‌شود.");
    if (animPromise) { setProgress(57, "صحنه‌ها", "AI صحنه‌ها و تصاویر انیمیشن را آماده می‌کند..."); await animPromise; }
    if (productionPlanPromise) await Promise.race([productionPlanPromise, wait(800)]);
    if (state.aiProductionPlan?.scenes?.length) log(`برنامه مشترک هوش مصنوعی برای ${state.aiProductionPlan.scenes.length} صحنه آماده شد و در رندر استفاده می‌شود.`, "success");
    await wait(350); setStage(3, "done");
    setProgress(62, "صحنه‌ها آماده", "سناریو، گویندگی و صحنه‌بندی کامل شد؛ آماده رندر نهایی.");
    // FINAL HANDOFF: rendering is now part of the same one-click conveyor.
    // Previous versions only enabled the render button here, so the pipeline could
    // finish scripting/TTS yet never produce a video unless the user noticed and
    // pressed a second button. That was a real end-to-end failure.
    if (state.script && state.voiceBlob?.size) {
      $("#renderBtn").disabled = false;
      state.generated = true;
      $("#overallState").textContent = "● رندر خودکار شروع شد";
      log("✓ سناریو و گویندگی آماده‌اند؛ رندر نهایی بدون کلیک دوم شروع می‌شود.", "success");
      await performRender(true);
    } else {
      throw new Error("سناریو یا فایل گویندگی برای رندر نهایی آماده نیست.");
    }
  } finally { stopConveyorWatchdog(); state.busy = false; $("#scriptBtn").disabled = false; }
};

async function getVoice() {
  if ($("#voiceState")) $("#voiceState").textContent = "در حال ساخت";
  if ($("#voiceDetail")) $("#voiceDetail").textContent = "در حال اتصال به سرویس گویندگی…";
  state.voiceBlob = null;
  state.voiceMode = "none";

  try {
    const text = sanitizeSpoken(state.script);
    if (!text) throw new Error("متن سناریو خالی است.");

    // TTS gets its own request path. Do not pass it through the generic API helper:
    // this guarantees that the browser reaches /api/tts immediately after stage 2.
    await new Promise(resolve => setTimeout(resolve, 0));
    const endpoint = `${window.location.origin}/api/tts`;
    const payload = JSON.stringify({ text, language: state.language });
    log(`ارسال مستقیم درخواست گویندگی به ${endpoint}`, "info");

    if (typeof window.fetch !== "function") {
      throw new Error("fetch در مرورگر در دسترس نیست.");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90000);
    let response;
    try {
      response = await window.fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: payload,
        cache: "no-store",
        credentials: "same-origin",
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }

    log(`درخواست /api/tts به سرور رسید؛ HTTP ${response.status}.`, response.ok ? "success" : "error");
    const raw = await response.text();
    let j = null;
    try { j = raw ? JSON.parse(raw) : {}; } catch (_) {
      throw new Error(`پاسخ /api/tts قابل خواندن نیست (HTTP ${response.status}).`);
    }
    if (!response.ok) {
      const providerHint = Array.isArray(j?.providers) && j.providers.length
        ? ` مسیرهای بررسی‌شده: ${j.providers.map(x => x.provider).join(" → ")}`
        : "";
      throw new Error(`${j?.detail || j?.message || j?.error || `خطای گویندگی: HTTP ${response.status}`}${providerHint}`);
    }

    let blob = null;
    if (j.audio) {
      blob = base64ToBlob(j.audio, j.mime || "audio/mpeg");
    } else if (Array.isArray(j.audioParts) && j.audioParts.length) {
      log(`گویندگی به ${j.audioParts.length} بخش ساخته شد؛ در حال اتصال بخش‌های صدا...`, "info");
      blob = await mergeAudioParts(j.audioParts, j.mime || "audio/mpeg");
    }

    if (blob?.size) {
      state.voiceBlob = blob;
      state.voiceMode = j.provider || "tts-fallback";
      if ($("#voiceState")) $("#voiceState").textContent = (j.provider === "elevenlabs" || j.provider === "edge-tts") ? "گویندگی AI" : "گویندگی پشتیبان AI";
      const providerName = j.provider === "elevenlabs"
        ? (j.model === "eleven_v3" ? "Eleven v3" : j.model === "eleven_flash_v2_5" ? "Eleven Flash v2.5" : "ElevenLabs")
        : j.provider === "edge-tts" ? "Edge TTS (رایگان)"
        : j.provider === "google-tts" ? "Google TTS (رایگان)"
        : j.provider === "gemini-tts" ? "Gemini 3.8 Flash-Lite TTS"
        : j.provider === "openrouter-tts" ? "OpenRouter · Gemini TTS"
        : j.provider === "cloudflare-tts" ? "Cloudflare AI · MeloTTS"
        : "AI TTS";
      if ($("#voiceDetail")) $("#voiceDetail").textContent = `${providerName} · ${languageLabel(state.language)} ✓`;
      log(`گویندگی با موفقیت آماده شد${j.chunks > 1 ? ` (${j.chunks} بخش)` : ""}${j.fallback ? ` · مسیر پشتیبان: ${j.provider || "AI"}` : ""}.`, "success");
      return blob;
    }
    throw new Error(j?.detail || j?.error || "سرور گویندگی فایل صوتی برنگرداند.");
  } catch (e) {
    const detail = e?.name === "AbortError"
      ? "درخواست گویندگی بعد از ۹۰ ثانیه پاسخ نداد."
      : String(e?.message || e || "خطای نامشخص");
    log(`گویندگی ساخته نشد: ${detail}`, "error");
  }

  if ($("#voiceState")) $("#voiceState").textContent = "گویندگی آماده نیست";
  if ($("#voiceDetail")) $("#voiceDetail").textContent = "خروجی بی‌صدا مجاز نیست";
  return null;
}
async function mergeAudioParts(parts, mime = "audio/mpeg") {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) throw new Error("مرورگر صوت را پشتیبانی نمی‌کند.");
  const ctx = new AC();
  try {
    const decoded = [];
    for (const part of parts) {
      const blob = audioBlobFrom(part, mime);
      const buffer = await blob.arrayBuffer();
      decoded.push(await ctx.decodeAudioData(buffer.slice(0)));
    }
    const channels = Math.max(1, ...decoded.map(x => x.numberOfChannels));
    const sampleRate = decoded[0]?.sampleRate || 44100;
    const totalLength = decoded.reduce((sum, x) => sum + Math.ceil(x.length * sampleRate / x.sampleRate), 0);
    const merged = ctx.createBuffer(channels, totalLength, sampleRate);
    let offset = 0;
    for (const src of decoded) {
      const ratio = sampleRate / src.sampleRate;
      const len = Math.ceil(src.length * ratio);
      for (let ch = 0; ch < channels; ch++) {
        const out = merged.getChannelData(ch);
        if (src.numberOfChannels === 1) {
          const mono = src.getChannelData(0);
          for (let i = 0; i < len; i++) out[offset + i] = mono[Math.min(mono.length - 1, Math.floor(i / ratio))] || 0;
        } else {
          const input = src.getChannelData(Math.min(ch, src.numberOfChannels - 1));
          for (let i = 0; i < len; i++) out[offset + i] = input[Math.min(input.length - 1, Math.floor(i / ratio))] || 0;
        }
      }
      offset += len;
    }
    return audioBufferToWav(merged);
  } finally {
    try { await ctx.close(); } catch (_) {}
  }
}

function audioBufferToWav(buffer) {
  const channels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const frames = buffer.length;
  const bytesPerSample = 2;
  const dataSize = frames * channels * bytesPerSample;
  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);
  const write = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  write(0, "RIFF"); view.setUint32(4, 36 + dataSize, true); write(8, "WAVE");
  write(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, channels, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true); view.setUint16(34, 16, true);
  write(36, "data"); view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let ch = 0; ch < channels; ch++) {
      const sample = Math.max(-1, Math.min(1, buffer.getChannelData(ch)[i] || 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([out], { type: "audio/wav" });
}

async function performRender(fromConveyor = false) {
  if (!state.script || (!fromConveyor && state.busy)) return;
  const previousBusy = state.busy;
  state.busy = true; $("#renderBtn").disabled = true; $("#downloadBtn").disabled = true; $("#resultActions").hidden = true;
  try {
    setStage(4); setProgress(66, "رندر ویدئو", t("render")); log("رندر فریم‌ها شروع شد.");
    state.lastVideo = await renderVideo(state.voiceBlob);
    await saveVideoToLibrary(state.lastVideo, { brand: brandText(), platform: state.platform, language: state.language, duration: Math.round(state.renderedDurationSeconds || state.duration), durationSeconds: state.renderedDurationSeconds || state.duration, mimeType: state.lastVideo.type || "" }).catch(e => log(`ذخیره در کتابخانه انجام نشد: ${e.message || e}`, "info"));
    await renderVideoLibrary();
    const previewUrl = URL.createObjectURL(state.lastVideo);
    $("#stage").innerHTML = `<video class="final-preview" controls playsinline preload="metadata"></video>`;
    const preview = $("#stage video");
    preview.src = previewUrl;
    preview.load();
    preview.addEventListener("error", () => log("مرورگر نتوانست فایل ویدئوی نهایی را پخش کند. فایل را دانلود و با VLC یا پخش‌کننده دیگری باز کن.", "error"), { once: true });
    // Do not force autoplay on mobile; the user can press play safely.
    setStage(4, "done"); setStage(5, "done"); setProgress(100, t("done"), "ویدئوی نهایی آماده است؛ می‌توانی همین‌جا ببینی یا دانلود کنی."); $("#outputState").textContent = "✓ آماده دانلود"; $("#downloadBtn").disabled = false; $("#resultActions").hidden = false; log("ویدئوی نهایی با موفقیت ساخته شد و پیش‌نمایش آماده است.", "success");
  } catch (e) {
    const message = friendlyRenderError(e);
    $("#overallState").textContent = "● خطا";
    setProgress(0, "ساخت ناموفق بود", message);
    log(`رندر ناموفق بود: ${message}`, "error");
  }
  finally { state.busy = previousBusy; $("#renderBtn").disabled = false; }
}

$("#renderBtn").onclick = async () => {
  await performRender(false);
};

$("#downloadBtn").onclick = () => {
  if (!state.lastVideo || !state.lastVideo.size) {
    log("فایل خروجی هنوز آماده دانلود نیست.", "error");
    return;
  }
  const url = URL.createObjectURL(state.lastVideo);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ad-maker-ai-${Date.now()}.${/mp4/i.test(state.lastVideo.type) ? "mp4" : "webm"}`;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  log("دانلود ویدئوی نهایی شروع شد.", "success");
};

$("#rerenderBtn").onclick = () => $("#renderBtn").click();
$("#newBtn").onclick = () => { ["#brand", "#desc"].forEach(s => $(s).value = ""); state.assets = []; state.assetDurations = []; state.script = ""; state.customScript = ""; state.scriptMode = "ai"; state.buildMode = "pro"; state.activeView = "preview"; state.voiceBlob = null; state.videoAnalysis = null; state.videoAnalysisBusy = false; state.videoAnalysisJobActive = false; $("#assets").innerHTML = `<span class="asset-empty">هنوز فایلی اضافه نشده</span>`; $("#scriptEditor").value = ""; $("#customScript").value = ""; $("#customScriptWrap").hidden = true; $("#scriptEditor").disabled = true; $(".creation-mode").forEach(x => x.classList.toggle("active", x.dataset.buildMode === "pro")); updateBuildModeUI(); $(".view-tab").forEach(x => x.classList.toggle("active", x.dataset.view === "preview")); $(".workspace-panel").forEach(x => { x.hidden = x.dataset.workspace !== "preview"; }); $("#viewState").textContent = "استودیو"; $("#stage").innerHTML = `<div class="empty"><div>🎞️</div><strong>پیش‌نمایش اینجا نمایش داده می‌شود</strong><small>پس از ساخت، ویدئوی عمودی 9:16 را می‌بینی.</small></div>`; resetPipeline(); };
{ const prevNew = $("#newBtn").onclick; $("#newBtn").onclick = e => { state.storyboard = null; state.sceneImages = []; return prevNew(e); }; }
$("#clearLog").onclick = () => { $("#log").innerHTML = `<div class="log-line muted"><span>●</span> منتظر عملیات بعدی...</div>`; };
$("#editScript").onclick = () => { $("#scriptEditor").disabled = false; $("#scriptEditor").focus(); $("#scriptEditor").classList.add("editing"); log("سناریو قابل ویرایش است؛ بعد از ویرایش می‌توانی دوباره رندر کنی."); };
$("#scriptMore").onclick = () => { const box = $("#scriptEditor"); const details = $(".script-details"); details.open = true; box.classList.toggle("expanded"); $("#scriptMore").textContent = box.classList.contains("expanded") ? "کمتر" : "بیشتر"; if (box.classList.contains("expanded")) { box.style.height = "auto"; box.style.height = `${Math.max(180, box.scrollHeight)}px`; } else box.style.height = "82px"; };
$("#scriptEditor").oninput = e => { if (e.target.classList.contains("expanded")) { e.target.style.height = "auto"; e.target.style.height = `${e.target.scrollHeight}px`; } state.script = e.target.value; state.voiceBlob = null; state.generated = false; state.storyboard = null; state.sceneImages = []; $("#renderBtn").disabled = true; updateScriptMeta(state.script, "ویرایش کاربر"); log("متن سناریو تغییر کرد؛ برای جلوگیری از صدای قدیمی، گویندگی باید دوباره ساخته شود.", "info"); };
$("#helpBtn").onclick = () => alert("۱) اطلاعات محصول را وارد کن\n۲) عکس/ویدئو اضافه کن\n۳) ساخت تبلیغ با هوش مصنوعی را بزن\n۴) پس از آماده‌شدن سناریو و صدا، ساخت ویدئو را بزن\n۵) در پایان دانلود کن.");

function targetWordsForDuration(seconds) {
  const sec = Math.max(15, Number(seconds) || 15);
  // Natural ad narration averages roughly 2.1–2.4 words/second depending on language.
  // Use a moderate target so the generated script fills the selected duration without
  // becoming unnaturally dense.
  return Math.round(sec * 2.2);
}

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

// Keep source videos inside the DOM (tiny + invisible) so the browser decodes every frame smoothly while recording.
function attachHiddenVideo(v) {
  try {
    v.muted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("muted", "");
    Object.assign(v.style, { position: "fixed", left: "0", bottom: "0", width: "96px", height: "54px", opacity: "0.02", pointerEvents: "none", zIndex: "-1" });
    document.body.appendChild(v);
  } catch (_) {}
}

// ===================== Part 2: animated character story =====================
const ROLE_LABEL = { man: "مرد", woman: "زن", boy: "پسر", girl: "دختر", child: "کودک" };

// Different voices come from the server (one per role). If the provider could not give
// distinct voices, a small pitch change keeps the characters apart; a child is always a bit higher.
function roleRate(role, provider) {
  if (/eleven/i.test(provider || "")) return ({ man: 0.96, woman: 1.0, boy: 1.06, girl: 1.05, child: 1.2, grandpa: 0.92, grandma: 0.96, teenboy: 1.0, teengirl: 1.01 })[role] || 1;
  return ({ man: 0.9, woman: 1.0, girl: 1.1, boy: 1.07, child: 1.26, grandpa: 0.86, grandma: 0.94, teenboy: 1.0, teengirl: 1.03 })[role] || 1;
}
// per-role tone shaping: [low-cut Hz, warmth dB @180Hz, presence dB @3.2kHz, air dB @8kHz, reverb send]
const ROLE_EQ = { man: [70, 4, 1.5, -1, 0.09], woman: [100, 1.5, 3, 2.5, 0.11], boy: [110, 0, 3.5, 1.5, 0.1], girl: [120, -0.5, 3, 3.5, 0.12], child: [150, -2, 3.5, 4.5, 0.13], grandpa: [65, 5, 0.5, -3, 0.1], grandma: [90, 2, 1.5, -1.5, 0.11], teenboy: [95, 1.5, 3, 1, 0.1], teengirl: [110, 0, 3, 2.5, 0.11] };
// emotion shapes how fast / loud a line is spoken (the server also changes the voice style per emotion)
const EMO_RATE = { happy: 1.03, excited: 1.06, sad: 0.93, worried: 0.98, surprised: 1.04, thinking: 0.96, neutral: 1 };
const EMO_GAIN = { happy: 1.04, excited: 1.12, sad: 0.82, worried: 0.9, surprised: 1.08, thinking: 0.88, neutral: 1 };
// room acoustics + background ambience per setting: [reverb seconds, reverb level, ambience lowpass Hz, ambience level]
const ROOM_FX = { room: [0.9, 0.1, 420, 0.006], street: [0.45, 0.05, 1000, 0.022], park: [0.3, 0.035, 3800, 0.012], cafe: [1.2, 0.13, 1800, 0.02], office: [0.8, 0.09, 650, 0.012], mall: [2.0, 0.17, 1500, 0.022] };

// stable number per character: the same character keeps the same timbre in every line
function strHash(str) { let h = 2166136261; for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) % 4294967295; }
// personality changes the pace a little ("calm, shy" = slower, "energetic" = faster, "elderly" = slower)
function traitRate(trait) {
  const t = String(trait || "").toLowerCase(); let r = 1;
  if (/calm|gentle|soft|shy|quiet|wise|thought/.test(t)) r *= 0.97;
  if (/energetic|playful|cheerful|excited|lively|bubbly|funny|bright/.test(t)) r *= 1.04;
  if (/elder|old|grand/.test(t)) r *= 0.94;
  return r;
}
const ROLE_ICON = { man: "🧔", woman: "👩", boy: "👦", girl: "👧", child: "🧒" };
function showCast(story, results) {
  const box = $("#castRow"); if (!box) return;
  box.innerHTML = story.characters.map(c => { const r = results.find(x => x.charId === c.id); return `<div class="cast-chip"><i>${ROLE_ICON[c.type] || "🎭"}</i><div><b>${escapeHtml(c.name)}</b><small>${escapeHtml(ROLE_LABEL[c.type] || "")} · 🎙 ${escapeHtml(r?.voice ? "صدای اختصاصی" : "صدای AI")}</small></div></div>`; }).join("");
  box.hidden = false;
}
async function fetchLineAudio(text, role, extra = {}) {
  const ck = JSON.stringify([state.language, role, extra.emotion || "neutral", extra.slot || 0, extra.seed || 0, text]);
  const hit = await ttsCacheGet(ck);
  if (hit?.blob?.size) { try { await decodeAudioSafe(await hit.blob.arrayBuffer()); return { blob: hit.blob, provider: hit.provider, voice: hit.voice, cached: true }; } catch (_) { /* stale entry: fetch again */ } }
  const j = await api("/api/tts", { text, language: state.language, role, emotion: extra.emotion || "neutral", slot: extra.slot || 0, name: extra.name || "", trait: extra.trait || "", seed: extra.seed || 0, fmt: extra.fmt || "mp3" }, 90000);
  let blob = null;
  if (j.audio) blob = audioBlobFrom(j.audio, j.mime || "audio/mpeg");
  else if (j.audioParts?.length) blob = await mergeAudioParts(j.audioParts, j.mime || "audio/mpeg");
  if (!blob?.size) throw new Error(j?.detail || "صدای این دیالوگ ساخته نشد.");
  await decodeAudioSafe(await blob.arrayBuffer()); // a line that cannot be decoded must fail HERE so it is retried, not later in the mix
  if (/eleven|openai|edge|google/i.test(j.provider || "")) ttsCachePut(ck, { blob, provider: j.provider || "", voice: j.voice || "", t: Date.now() });
  return { blob, provider: j.provider || "", voice: j.voice || "" };
}

async function synthesizeStoryVoices(story) {
  const lines = story.scenes.flatMap(sc => sc.lines);
  const charOf = id => story.characters.find(c => c.id === id) || story.characters[0];
  // two characters of the same type (e.g. two women) get different voices: slot = their index among that type
  const slotOf = c => story.characters.filter(x => x.type === c.type).indexOf(c);
  // elders / teenagers keep the base voice of their type but get their own pace and tone
  const voiceRole = c => c.age === "old" ? (c.type === "man" ? "grandpa" : "grandma") : c.age === "teen" ? (c.type === "boy" ? "teenboy" : "teengirl") : c.type;
  const out = new Array(lines.length);
  let next = 0, done = 0, fatal = null;
  const worker = async () => {
    while (next < lines.length && !fatal) {
      const i = next++, l = lines[i], c = charOf(l.who);
      let res = null, err = null;
      for (let a = 0; a < 3 && !res; a++) {
        try { res = await fetchLineAudio(l.text, voiceRole(c), { emotion: l.emotion, slot: slotOf(c), name: c.name, trait: c.trait, seed: strHash(c.id + c.name), fmt: a >= 1 ? "pcm" : "mp3" }); } catch (e) { err = e; if (a === 0) log(`صدای یک دیالوگ قابل خواندن نبود؛ با فرمت دیگر دوباره ساخته می‌شود.`, "info"); await wait(700); }
      }
      if (!res) { fatal = err || new Error("ساخت صدا ناموفق بود."); return; }
      out[i] = { ...res, role: voiceRole(c), charId: c.id, emotion: l.emotion, slot: slotOf(c), trait: c.trait || "" };
      done++;
      setProgress(40 + (done / lines.length) * 22, "گویندگی شخصیت‌ها", `${done} از ${lines.length} دیالوگ با صدای شخصیت خودش ساخته شد`);
    }
  };
  await Promise.all([worker(), worker()]);
  if (fatal) throw fatal;
  const used = new Set(out.map(r => r.voice).filter(Boolean));
  if (out.some(r => !/eleven|edge|google/i.test(r.provider))) log("ElevenLabs در دسترس نبود (احتمالاً اعتبار تمام شده)؛ از صدای جایگزین استفاده شد. جنسیت و کیفیت صدا ممکن است کامل نباشد؛ برای بهترین نتیجه اعتبار ElevenLabs را شارژ کن.", "info");
  const byChar = {};
  out.forEach(r => { byChar[r.charId] = r.voice || r.provider; });
  log("صدای هر شخصیت: " + Object.entries(byChar).map(([id, v]) => `${charOf(id)?.name || id} (${ROLE_LABEL[charOf(id)?.type] || ""}) ← ${v}`).join(" · "));
  const FEMALE = ["girl", "woman", "child"], MALE = ["man", "boy"];
  const roleVoice = {}; out.forEach(r => { roleVoice[r.role] = r.voice || r.provider; });
  const fv = new Set(FEMALE.map(r => roleVoice[r]).filter(Boolean)), mv = new Set(MALE.map(r => roleVoice[r]).filter(Boolean));
  if ([...fv].some(v => mv.has(v))) log("⚠️ برای یکی از نقش‌ها صدای هم‌جنس پیدا نشد و صدای نقش دیگر استفاده شد. Voice IDهای ELEVENLABS_VOICE_* را بررسی کن.", "error");
  showCast(story, out);
  log(`صدای ${out.length} دیالوگ ساخته شد (${used.size || 1} صدای مختلف · ${out[0]?.provider || "TTS"}).`, "success");
  return out;
}

// Studio mix: per-character EQ + de-esser + stereo position, per-emotion pace/level,
// a room reverb and a quiet ambience bed for every setting, then compressor + limiter.
async function mixStoryAudio(story, results) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  try {
    const bufs = [];
    for (const r of results) bufs.push(await decodeAudioSafe(await r.blob.arrayBuffer()));
    // small pitch/pace offset so two characters of one type never sound identical
    const OFFS = [0, 0.045, -0.04, 0.08];
    const rates = results.map(r => roleRate(r.role, r.provider) * (EMO_RATE[r.emotion] || 1) * traitRate(r.trait) * (1 + (OFFS[r.slot % OFFS.length] || 0)));
    const tl = buildTimeline(story, bufs.map((b, i) => b.duration / rates[i] * 1000));
    const sr = 44100, totalSec = tl.total / 1000 + 0.3;
    const off = new OfflineAudioContext(2, Math.ceil(totalSec * sr), sr);
    const comp = off.createDynamicsCompressor(); comp.threshold.value = -19; comp.knee.value = 16; comp.ratio.value = 3.6; comp.attack.value = 0.004; comp.release.value = 0.2;
    const limiter = off.createDynamicsCompressor(); limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.08;
    const master = off.createGain(); master.gain.value = 1.08; comp.connect(limiter).connect(master).connect(off.destination);
    // one reverb + ambience bed per scene
    const sceneFx = tl.scenes.map(sc => {
      const fx = ROOM_FX[sc.setting] || ROOM_FX.room, len = Math.max(0.2, fx[0]);
      const ir = off.createBuffer(2, Math.floor(sr * len), sr);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let k = 0; k < d.length; k++) { lp = lp * 0.55 + (Math.random() * 2 - 1) * 0.45; d[k] = lp * Math.pow(1 - k / d.length, 3.0 + 1 / len); } }
      const conv = off.createConvolver(); conv.buffer = ir; const wet = off.createGain(); wet.gain.value = fx[1]; conv.connect(wet).connect(comp);
      // ambience: filtered noise, softly faded in and out with the scene
      const nb = off.createBuffer(2, sr * 2, sr); for (let c = 0; c < 2; c++) { const d = nb.getChannelData(c); let b0 = 0, b1 = 0, b2 = 0; for (let k = 0; k < d.length; k++) { const w = Math.random() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[k] = (b0 + b1 + b2 + w * 0.1848) * 0.12; } }
      const ns = off.createBufferSource(); ns.buffer = nb; ns.loop = true; const lpf = off.createBiquadFilter(); lpf.type = "lowpass"; lpf.frequency.value = fx[2]; const ag = off.createGain();
      const t0 = sc.start / 1000, t1 = Math.min(totalSec, sc.end / 1000 + 0.4); ag.gain.setValueAtTime(0, t0); ag.gain.linearRampToValueAtTime(fx[3], t0 + 0.5); ag.gain.setValueAtTime(fx[3], Math.max(t0 + 0.5, t1 - 0.5)); ag.gain.linearRampToValueAtTime(0, t1);
      ns.connect(lpf).connect(ag).connect(comp); ns.start(t0); ns.stop(t1 + 0.05);
      return { conv, fx };
    });
    bufs.forEach((b, i) => {
      const line = tl.lines[i], t0 = line.start / 1000, dur = b.duration / rates[i], r = results[i];
      const fxs = sceneFx[line.scene] || sceneFx[0], sc = tl.scenes[line.scene], ci = Math.max(0, sc.chars.indexOf(line.who)), n = Math.max(1, sc.chars.length);
      const src = off.createBufferSource(); src.buffer = b; src.playbackRate.value = rates[i];
      const eq = ROLE_EQ[r.role] || ROLE_EQ.man;
      const hp = off.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = eq[0];
      const warm = off.createBiquadFilter(); warm.type = "lowshelf"; warm.frequency.value = 180; warm.gain.value = eq[1];
      const pres = off.createBiquadFilter(); pres.type = "peaking"; pres.frequency.value = 3200; pres.Q.value = 0.9; pres.gain.value = eq[2];
      const deess = off.createBiquadFilter(); deess.type = "peaking"; deess.frequency.value = 6800; deess.Q.value = 3; deess.gain.value = -3;
      const air = off.createBiquadFilter(); air.type = "highshelf"; air.frequency.value = 8000; air.gain.value = eq[3];
      const pan = off.createStereoPanner(); pan.pan.value = n === 1 ? 0 : Math.max(-0.5, Math.min(0.5, (ci - (n - 1) / 2) / n * 1.1));
      const peak = 0.95 * (EMO_GAIN[r.emotion] || 1), g = off.createGain();
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(peak, t0 + 0.025); g.gain.setValueAtTime(peak, Math.max(t0 + 0.03, t0 + dur - 0.06)); g.gain.linearRampToValueAtTime(0, t0 + dur);
      const send = off.createGain(); send.gain.value = eq[4] / 0.11;
      src.connect(hp).connect(warm).connect(pres).connect(deess).connect(air).connect(g).connect(pan); pan.connect(comp); pan.connect(send).connect(fxs.conv); src.start(t0);
    });
    const mixed = await off.startRendering();
    return { voiceBlob: audioBufferToWav(mixed), tl, envs: bufs.map((b, i) => computeEnvelope(b, rates[i])) };
  } finally { try { await ctx.close(); } catch (_) {} }
}

// Realistic mode: AI paints cinematic photo-real shots (wide shot per scene + a close-up per speaker).
async function generateRealImages(story, tl) {
  state.realImages = new Map(); state.realFallback = false;
  const shots = buildRealShots(story, tl, state.storyMood, state.hijab);
  setStage(3); setProgress(65, "تصویرسازی واقعی", `ساخت ${shots.length} نمای سینمایی...`);
  log(`🖼️ AI در حال ساخت ${shots.length} تصویر سینمایی واقعی است (چند دقیقه صبر کن)...`);
  const ratio = outputRatio(state.platform), queue = [...shots];
  let done = 0, stop = false;
  const worker = async () => {
    while (queue.length && !stop) {
      const shot = queue.shift();
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const r = await api("/api/generate-image", { prompt: shot.prompt, aspect: ratio }, 80000);
          if (r?.image) { state.realImages.set(shot.key, await loadImageFromBase64(r.image, r.mime)); done++; setProgress(65 + (done / shots.length) * 5, "تصویرسازی واقعی", `${done} از ${shots.length} تصویر ساخته شد`); break; }
        } catch (e) {
          if (/no_image_provider/i.test(String(e?.message || e))) { stop = true; break; }
          await wait(1500);
        }
      }
    }
  };
  await Promise.race([Promise.all([worker(), worker()]), wait(170000)]);
  stop = true;
  if (!state.realImages.size) { state.realFallback = true; log("سرویس تصویرسازی فعال نیست یا جواب نداد؛ به‌جای آن انیمیشن ۲بعدی ساخته می‌شود.", "info"); }
  else log(`${state.realImages.size} تصویر واقعی آماده شد.`, "success");
}

async function runStoryPipeline() {
  if (state.busy) return;
  const desc = ($("#storyDesc")?.value || "").trim();
  if (!desc) { const msg = "سناریوی انیمیشن را بنویس."; setProgress(0, "اطلاعات ناقص", msg); log(msg, "error"); return; }
  state.busy = true; state.generated = false; $("#scriptBtn").disabled = true; $("#renderBtn").disabled = true; $("#downloadBtn").disabled = true;
  $("#resultActions").hidden = true; $("#scriptEditor").disabled = true; $("#editScript").disabled = true;
  $("#log").innerHTML = ""; $("#stage").innerHTML = `<div class="processing"><div class="spinner"></div><strong>در حال ساخت انیمیشن داستانی...</strong><small>سناریو، گفتگو، صدای شخصیت‌ها و رندر</small></div>`;
  $("#overallState").textContent = "● در حال تولید";
  try {
    setStage(0); setProgress(6, "تحلیل سناریو", "AI شخصیت‌ها و ماجرا را از روی توضیحاتت تحلیل می‌کند...");
    log("🎭 AI در حال تحلیل سناریو و نوشتن گفتگوی شخصیت‌هاست...");
    setStage(1);
    let story = null;
    try {
      const res = await api("/api/story-script", { scenario: desc, language: state.language, mood: state.storyMood, camera: state.storyCamera, hijab: state.hijab }, 70000);
      story = normalizeStory(res?.story);
      if (story) log(`گفتگو آماده شد (${res?.provider || "AI"}): ${story.characters.length} شخصیت، ${story.scenes.reduce((n, s2) => n + s2.lines.length, 0)} دیالوگ.`, "success");
      else log("خروجی هوش مصنوعی برای ساخت گفتگو کامل نبود.", "info");
    } catch (e) { log(`AI گفتگو را نساخت (${String(e?.message || e).slice(0, 90)}).`, "info"); }
    if (!story) {
      story = buildLocalStory(desc);
      if (!story) throw new Error("از سناریو شخصیت و گفتگو ساخته نشد. شخصیت‌ها (مثلاً دختر و پسر) و ماجرا را کامل‌تر بنویس.");
      log("گفتگوی ساده از روی متن خودت ساخته شد؛ برای گفتگوی طبیعی‌تر، سرویس هوش مصنوعی متن را فعال کن.", "info");
    }
    setProgress(36, "گفتگو", `${story.characters.map(c => ROLE_LABEL[c.type]).join("، ")} در ${story.scenes.length} صحنه`);
    state.story = story;
    state.script = story.scenes.flatMap(sc => sc.lines).map(l => `${ROLE_LABEL[story.characters.find(c => c.id === l.who)?.type] || ""}: ${l.text}`).join("\n");
    $("#scriptEditor").value = state.script; updateScriptMeta(state.script, "AI");

    setStage(2); setProgress(40, "گویندگی شخصیت‌ها", "هر شخصیت با صدای خودش...");
    const results = await synthesizeStoryVoices(story);

    setStage(3); setProgress(64, "صحنه‌ها", "ترکیب صدا و زمان‌بندی انیمیشن...");
    const mixed = await mixStoryAudio(story, results);
    state.voiceBlob = mixed.voiceBlob; state.storyTl = mixed.tl; state.storyEnvs = mixed.envs;
    state.durationAuto = true; state.duration = Math.ceil(mixed.tl.total / 1000);
    state.generated = true;
    await performRender(true);
  } catch (e) {
    const message = friendlyRenderError(e);
    $("#overallState").textContent = "● خطا";
    setProgress(0, "ساخت ناموفق بود", message);
    log(`ساخت انیمیشن ناموفق بود: ${message}`, "error");
    $("#stage").innerHTML = `<div class="processing"><strong>ساخت انیمیشن ناموفق بود</strong><small>${message}</small></div>`;
  } finally {
    state.busy = false; $("#scriptBtn").disabled = false; $("#scriptEditor").disabled = false; $("#editScript").disabled = false;
  }
}

// Resolve with the first pool result that really contains a script (null after the timeout).
function firstUsablePool(promises, timeoutMs) {
  return new Promise(resolve => {
    let pending = promises.length, done = false;
    const finish = v => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => finish(null), timeoutMs);
    if (!pending) return finish(null);
    promises.forEach(p => Promise.resolve(p).then(
      v => { if (v?.script) finish(v); else if (--pending <= 0) finish(null); },
      () => { if (--pending <= 0) finish(null); }
    ));
  });
}

async function ensureFonts() {
  try { await Promise.race([document.fonts?.load?.('800 48px Vazirmatn', "بازار Ab") ?? Promise.resolve(), wait(2500)]); } catch (_) {}
}

function loadImageFromBase64(b64, mime = "image/jpeg") {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image decode failed"));
    img.src = `data:${mime};base64,${b64}`;
  });
}

const IMAGE_STYLE = {
  neon: "cinematic neon lighting, dark moody background, glowing accents, high detail",
  aurora: "soft flowing aurora gradient lighting, premium glossy 3D render, dreamy",
  clean: "clean bright minimal studio illustration, soft shadows, pastel colors",
  pop: "bold colorful flat cartoon illustration, thick outlines, playful, vibrant"
};

// Storyboard (AI first, local designer as fallback) + optional AI scene images.
// Never throws: the video can always be built with the built-in animated scenes.
async function prepareAnimation() {
  const script = state.script;
  let sb = null;
  try {
    log("🎞️ AI در حال طراحی استوری‌بورد و صحنه‌های انیمیشن است...");
    const res = await api("/api/storyboard", { script, language: state.language, style: state.animStyle, description: $("#desc")?.value.trim() || "" }, 50000);
    sb = normalizeStoryboard(res?.storyboard, script);
    if (sb) log(`استوری‌بورد AI (${res?.provider || "AI"}) آماده شد: ${sb.scenes.length} صحنه.`, "success");
    else log("استوری‌بورد هوش مصنوعی با متن هماهنگ نبود؛ طراح صحنهٔ داخلی استفاده شد.", "info");
  } catch (e) {
    log("استوری‌بورد هوش مصنوعی در دسترس نبود؛ طراح صحنهٔ داخلی استفاده شد.", "info");
  }
  if (!sb) sb = buildLocalStoryboard(script);
  enrichStoryboard(sb, $("#desc")?.value || "");
  state.storyboard = sb;
  state.sceneImages = [];
  if (state.aiImages && state.imageAI !== false) {
    try { await generateSceneImages(sb); } catch (e) { log("ساخت تصاویر هوش مصنوعی کامل نشد؛ با طراحی متحرک ادامه می‌دهیم.", "info"); }
  }
  return sb;
}

async function generateSceneImages(sb) {
  const withPrompt = [];
  sb.scenes.forEach((s, i) => { if (s.imagePrompt) withPrompt.push(i); });
  const MAX = 6;
  const chosen = withPrompt.length <= MAX ? withPrompt : Array.from({ length: MAX }, (_, n) => withPrompt[Math.floor(n * withPrompt.length / MAX)]);
  if (!chosen.length) return;
  log(`🖼️ AI در حال ساخت ${chosen.length} تصویر برای صحنه‌ها...`);
  const ratio = outputRatio(state.platform);
  const queue = [...chosen];
  let done = 0, stop = false;
  const worker = async () => {
    while (queue.length && !stop) {
      const i = queue.shift();
      try {
        const r = await api("/api/generate-image", { prompt: `${sb.scenes[i].imagePrompt}. ${IMAGE_STYLE[state.animStyle] || ""}`, aspect: ratio }, 70000);
        if (r?.image) {
          state.sceneImages[i] = await loadImageFromBase64(r.image, r.mime);
          done++;
          log(`تصویر صحنه ${i + 1} ساخته شد (${r.provider || "AI"}).`, "success");
        }
      } catch (e) {
        if (/no_image_provider/i.test(String(e?.message || e))) {
          state.imageAI = false; stop = true;
          log("سرویس تصویرسازی فعال نیست؛ از طراحی متحرک داخلی استفاده می‌شود.", "info");
        } else {
          log(`تصویر صحنه ${i + 1} ساخته نشد؛ طراحی متحرک جایگزین شد.`, "info");
        }
      }
    }
  };
  await Promise.race([Promise.all([worker(), worker()]), wait(80000)]);
  stop = true;
  if (done) log(`${done} تصویر هوش مصنوعی آماده شد.`, "success");
}

// Records the uploaded video exactly as it is (native decoder -> MediaRecorder) with the narration mixed in.
async function recordRawNative(el, voiceSource, dest, totalMs, videoBps) {
  const cap = el.captureStream || el.mozCaptureStream; if (!cap || !window.MediaRecorder) throw new Error("captureStream unsupported");
  el.muted = true; el.loop = false; el.playsInline = true;
  try { el.currentTime = 0; } catch (_) {}
  const vs = cap.call(el), vt = vs.getVideoTracks(); if (!vt.length) throw new Error("no video track");
  const stream = new MediaStream([...vt, ...dest.stream.getAudioTracks()]);
  const mime = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find(x => MediaRecorder.isTypeSupported(x));
  if (!mime) throw new Error("no recorder format");
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: videoBps, audioBitsPerSecond: 128000 });
  const chunks = []; rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
  const done = new Promise((res, rej) => { rec.onerror = e => rej(e.error || new Error("recorder error")); rec.onstop = () => res(new Blob(chunks, { type: mime })); });
  await Promise.race([el.play(), new Promise((_, rej) => setTimeout(() => rej(new Error("play timeout")), 5000))]);
  await new Promise(res => { if (el.readyState >= 3 && !el.paused) return res(); const t = setTimeout(res, 1500); el.addEventListener("playing", () => { clearTimeout(t); res(); }, { once: true }); });
  voiceSource.start(0); rec.start(500);
  await new Promise(res => { const t = setTimeout(res, totalMs + 150); el.addEventListener("ended", () => setTimeout(() => { clearTimeout(t); res(); }, 250), { once: true }); });
  try { if (rec.state !== "inactive") rec.stop(); } catch (_) {}
  return done;
}

async function renderVideo(voiceBlob) {
  if (!voiceBlob || !voiceBlob.size) throw new Error("گویندگی صوتی آماده نیست؛ ابتدا گویندگی هوش مصنوعی را با موفقیت بساز.");
  const animMode = state.buildMode === "animation";
  const storyMode = (state.buildMode === "story" || state.buildMode === "real") && !!state.story && !!state.storyTl;
  const ratio = outputRatio(state.platform);
  // Logical size (all drawing code uses these units). The real canvas is scaled down in
  // "smooth" mode: 720p is encoded in real time on phones without dropped frames, 1080p is not.
  const W = ratio === "16:9" ? 1920 : 1080;
  const H = ratio === "16:9" ? 1080 : ratio === "1:1" ? 1080 : ratio === "4:5" ? 1350 : 1920;
  const k = state.quality === "hd" ? 1 : 2 / 3;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * k / 2) * 2; canvas.height = Math.round(H * k / 2) * 2;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("مرورگر نتوانست Canvas را آماده کند.");
  if (!window.MediaRecorder) throw new Error("مرورگر فعلی ساخت ویدئو را پشتیبانی نمی‌کند. Chrome را به‌روز کن.");
  if (!canvas.captureStream) throw new Error("مرورگر فعلی ضبط Canvas را پشتیبانی نمی‌کند. Chrome را به‌روز کن.");
  const sx = canvas.width / W, sy = canvas.height / H;
  ctx.setTransform(sx, 0, 0, sy, 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "medium";
  await ensureFonts();

  const media = [];
  const urls = [];
  for (const f of storyMode ? [] : state.assets) {
    if (animMode && isVideoFile(f)) { log(`در حالت انیمیشن فقط عکس‌ها به‌عنوان پس‌زمینه استفاده می‌شوند؛ «${f.name}» رد شد.`, "info"); continue; }
    const objectUrl = URL.createObjectURL(f);
    urls.push(objectUrl);
    const prepared = await prepareMediaFile(f, objectUrl);
    if (prepared.kind === "image") {
      media.push({ type: "image", el: prepared.element, name: f.name, duration: Math.max(1, Number(state.assetDurations[state.assets.indexOf(f)]) || 5) });
      log(`تصویر «${f.name}» آماده شد.`, "success");
    } else if (prepared.kind === "video") {
      const v = prepared.element;
      attachHiddenVideo(v);
      media.push({ type: "video", el: v, name: f.name, duration: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 1 });
      log(`ویدئوی «${f.name}» آماده شد${prepared.converted ? " (تبدیل خودکار)" : ""}.`, "success");
    } else {
      throw new Error(`فرمت «${f.name}» در این مرورگر قابل پردازش نیست.`);
    }
  }
  const rawVideo = !animMode && !storyMode && media.length === 1 && media[0].type === "video";
  const animBgImages = animMode ? media.filter(m => m.type === "image").map(m => m.el) : [];
  if (animMode) media.length = 0;

  let audioCtx = null, dest = null, voiceSource = null, musicSource = null, storyRef = null;
  let wakeLock = null, onVis = null;
  try {
    const music = $("#music").files[0];
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error("مرورگر صوت را پشتیبانی نمی‌کند. Chrome را به‌روز کن.");
    audioCtx = new AC();
    if (audioCtx.state === "suspended") await audioCtx.resume();
    dest = audioCtx.createMediaStreamDestination();

    let voiceBuf;
    try { voiceBuf = await audioCtx.decodeAudioData(await voiceBlob.arrayBuffer()); }
    catch (_) { throw new Error("صدای گویندگی قابل خواندن نیست. دوباره گویندگی را بساز."); }
    if (!voiceBuf?.duration) throw new Error("مدت صدای گویندگی مشخص نشد.");

    voiceSource = audioCtx.createBufferSource();
    voiceSource.buffer = voiceBuf;
    voiceSource.connect(dest);

    let musicBuf = null;
    if (music) {
      let buf;
      try {
        const normalizedMusic = await prepareAudioFile(music);
        buf = await audioCtx.decodeAudioData(await normalizedMusic.arrayBuffer());
      } catch (_) {
        throw new Error("فایل موسیقی قابل خواندن یا تبدیل نیست. MP3/WAV/M4A را امتحان کن.");
      }
      musicBuf = buf;
      musicSource = audioCtx.createBufferSource();
      musicSource.buffer = buf;
      musicSource.loop = true;
      const gain = audioCtx.createGain();
      gain.gain.value = 0.10;
      musicSource.connect(gain).connect(dest);
    }

    // Never cut narration. In "auto" mode the video is exactly as long as the narration
    // (plus a short tail); with a fixed duration the selected length is the minimum.
    const requestedTotal = state.durationAuto ? 0 : Math.max(15, Number(state.duration) || 15);
    const voiceDuration = voiceBuf.duration;
    const mediaDuration = media.reduce((sum, item) => sum + Math.max(0.1, Number(item.duration) || 0.1), 0);
    const total = (rawVideo ? Math.max(voiceDuration + 0.6, mediaDuration) : Math.max(requestedTotal, voiceDuration + 0.6, mediaDuration)) * 1000;
    if (voiceDuration > requestedTotal + 0.5 && requestedTotal) {
      log(`گویندگی ${Math.ceil(voiceDuration)} ثانیه است؛ ویدئو برای پخش کامل متن تا ${Math.ceil(total / 1000)} ثانیه ادامه پیدا می‌کند.`, "info");
    }

    // ---- RAW VIDEO: record the user's own video natively (no canvas redraw, no seeking => no lag, original quality)
    if (rawVideo) {
      // 1) lossless remux: the video track is copied untouched, narration becomes the audio (instant, no lag)
      try {
        const lossless = await remuxVideoWithVoice(state.assets[0], voiceBuf, total / 1000, p => setProgress(86 + p * 12, "ترکیب ویدئو و گویندگی", "ویدئوی تو بدون هیچ افت کیفیت و لگ"), musicBuf);
        if (lossless && lossless.size > 10000) {
          state.renderedDurationSeconds = total / 1000;
          log(`⚡ ویدئوی اصلی دست‌نخورده + گویندگی (بدون رندر مجدد): ${formatVideoTime(state.renderedDurationSeconds)}`, "success");
          return lossless;
        }
      } catch (e) { console.warn("lossless remux failed", e); log(`ترکیب مستقیم ممکن نشد (${String(e?.message || e).slice(0, 120)}) ؛ ضبط ساده‌ی ویدئو امتحان می‌شود.`, "error"); }
      // 2) fallback: record the video natively with the narration
      const nb = await recordRawNative(media[0].el, voiceSource, dest, total, state.quality === "hd" ? 8000000 : 5000000).catch(e => { console.warn("native raw record failed", e); return null; });
      if (nb && nb.size > 10000) {
        state.renderedDurationSeconds = total / 1000;
        const out = await addOutputDurationMetadata(nb, state.renderedDurationSeconds);
        log(`خروجی نهایی (ویدئوی اصلی + گویندگی): ${formatVideoTime(state.renderedDurationSeconds)}`, "success");
        return out;
      }
      log("ضبط مستقیم ویدئو ممکن نشد؛ روش معمولی استفاده می‌شود.", "info");
      try { media[0].el.pause(); media[0].el.currentTime = 0; } catch (_) {}
      voiceSource = audioCtx.createBufferSource(); voiceSource.buffer = voiceBuf; voiceSource.connect(dest);
    }

    // Keep the screen awake and warn if the tab is hidden: browsers throttle hidden tabs,
    // which shows up as a choppy video.
    try { wakeLock = await navigator.wakeLock?.request?.("screen"); } catch (_) {}
    onVis = () => { if (document.hidden) log("⚠️ صفحه در پس‌زمینه رفت؛ مرورگر رندر را کند می‌کند و ویدئو لگ می‌شود. تا پایان رندر این صفحه را باز نگه دار.", "error"); };
    document.addEventListener("visibilitychange", onVis);

    const videoStream = canvas.captureStream(30);
    const tracks = [...videoStream.getVideoTracks(), ...dest.stream.getAudioTracks()];
    const stream = new MediaStream(tracks);
    // MP4 (H.264 + AAC) first: it opens/shares everywhere and is hardware-encoded on phones.
    const candidates = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm"];
    const mime = candidates.find(x => MediaRecorder.isTypeSupported(x));
    if (!mime) throw new Error("این مرورگر قالب خروجی WebM را پشتیبانی نمی‌کند. آخرین Chrome را امتحان کن.");

    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: state.quality === "hd" ? 6000000 : 3500000, audioBitsPerSecond: 128000 });
    const chunks = [];
    const done = new Promise((resolve, reject) => {
      rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
      rec.onerror = e => reject(e.error || new Error("MediaRecorder error"));
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: mime });
        if (!blob.size) reject(new Error("فایل ویدئو خالی ساخته شد.")); else resolve(blob);
      };
    });

    // ---- scenes
    const sceneTimeline = [];
    let sceneCursor = 0;
    media.forEach((item, index) => {
      const durationMs = Math.max(100, Number(item.duration) * 1000 || 5000);
      sceneTimeline.push({ start: sceneCursor, end: sceneCursor + durationMs, item, index });
      sceneCursor += durationMs;
    });
    let anim = null;
    if (animMode) {
      if (!state.storyboard?.scenes?.length) state.storyboard = buildLocalStoryboard(state.script);
      const imgs = state.storyboard.scenes.map((_, i) => state.sceneImages?.[i] || (animBgImages.length ? animBgImages[i % animBgImages.length] : null));
      anim = createAnimatedRenderer({
        storyboard: state.storyboard, W, H, totalMs: total, voiceMs: voiceDuration * 1000,
        brandColor: state.brandColor, style: state.animStyle, rtl: isRtlLang(), images: imgs, scrimBottom: state.subtitlesOn
      });
      log(`${anim.scenes.length} صحنهٔ انیمیشن برای ${Math.round(total / 1000)} ثانیه چیده شد (${canvas.width}×${canvas.height}).`, "success");
    } else {
      log(`${media.length || 1} صحنه برای ${Math.round(total / 1000)} ثانیه تنظیم شد (${canvas.width}×${canvas.height}).`, "success");
    }
    let storyR = null, captions;
    if (storyMode) {
      const vms = voiceDuration * 1000;
      const useReal = false; // "real animation" is now a professional cinematic 2D engine
      storyR = storyRef = useReal ? createRealRenderer({ story: state.story, tl: state.storyTl, envs: state.storyEnvs, images: state.realImages, W, H }) : createStoryRenderer({ story: state.story, tl: state.storyTl, envs: state.storyEnvs, W, H, brandColor: state.brandColor, hijab: state.hijab, rtl: isRtlLang(), use3d: state.buildMode === "real" ? false : state.story3d, cine2d: state.buildMode === "real", mood: state.storyMood, camera: state.storyCamera, quality: state.quality });
      if (storyR.isReal) log("🎥 انیمیشن واقعی: دوربین سینمایی ۲بعدی.", "success"); else log(storyR.is3d ? "🎬 موتور ۳بعدی Three.js فعال شد (نور، سایه و دوربین سینمایی)." : "موتور ۳بعدی در دسترس نبود؛ نسخهٔ ساده استفاده شد.", storyR.is3d ? "success" : "info");
      captions = []; let prev = 0;
      state.storyTl.lines.forEach(l => { const a = Math.min(1, l.start / vms), b = Math.min(1, l.end / vms); if (a > prev) captions.push({ text: "", start: prev, end: a }); captions.push({ text: l.text, start: a, end: b }); prev = b; });
      captions.push({ text: "", start: prev, end: 1.01 });
      log(`${state.storyTl.scenes.length} صحنه با ${state.story.characters.length} شخصیت آماده رندر شد (${canvas.width}×${canvas.height}).`, "success");
    } else captions = buildCaptionTimeline(state.script, voiceDuration);
    const rtl = isRtlLang();

    const sceneAt = elapsed => {
      if (!media.length) return { item: null, index: 0, progress: 0 };
      const safe = Math.min(Math.max(0, elapsed), Math.max(0, total - 1));
      const current = sceneTimeline.find(x => safe < x.end) || sceneTimeline[sceneTimeline.length - 1];
      return { item: current.item, index: current.index, progress: Math.min(1, Math.max(0, (safe - current.start) / (current.end - current.start))) };
    };

    let activeVideoScene = -1;
    let lastProg = -1000;
    let frameNo = 0;
    const bgc = document.createElement("canvas"); bgc.width = 36; bgc.height = Math.max(36, Math.round(36 * H / W));
    const bgx = bgc.getContext("2d");
    const overlay = document.createElement("canvas"); overlay.width = canvas.width; overlay.height = canvas.height;
    {
      const ox = overlay.getContext("2d");
      ox.setTransform(sx, 0, 0, sy, 0, 0);
      const top = ox.createLinearGradient(0, 0, 0, H);
      top.addColorStop(0, hexAlpha(state.brandColor, .52));
      top.addColorStop(.34, "rgba(4,4,9,.03)");
      top.addColorStop(.66, "rgba(3,3,8,.16)");
      top.addColorStop(1, "rgba(2,2,7,.88)");
      ox.fillStyle = top; ox.fillRect(0, 0, W, H);
      const vignette = ox.createRadialGradient(W / 2, H / 2, 260, W / 2, H / 2, 760);
      vignette.addColorStop(0, "rgba(0,0,0,0)"); vignette.addColorStop(1, "rgba(0,0,0,.42)");
      ox.fillStyle = vignette; ox.fillRect(0, 0, W, H);
    }

    // Subtitles are rendered once per caption into a small bitmap and then just blitted.
    // Stroking + shadow-blurring Persian text on every frame was one of the main causes of lag.
    const subFont = W > H ? 40 : 46, subLineH = subFont * 1.4, subMaxW = W - 120;
    const subTop = Math.round(H - 150 - subLineH * 3 - subFont * 1.2), subH = Math.round(subLineH * 3 + subFont * 1.2 + 44);
    const subCanvas = document.createElement("canvas");
    subCanvas.width = canvas.width; subCanvas.height = Math.max(1, Math.round(subH * sy));
    const subCtx = subCanvas.getContext("2d");
    let subKey = "";
    const prepareSubtitle = text => {
      const key = `${text}|${state.subtitleColor}`;
      if (key === subKey) return;
      subKey = key;
      subCtx.setTransform(1, 0, 0, 1, 0, 0);
      subCtx.clearRect(0, 0, subCanvas.width, subCanvas.height);
      subCtx.setTransform(sx, 0, 0, sy, 0, 0);
      subCtx.font = `800 ${subFont}px Vazirmatn,Arial`;
      subCtx.direction = rtl ? "rtl" : "ltr"; subCtx.textAlign = "center"; subCtx.textBaseline = "alphabetic";
      const words = text.split(/\s+/), lines = [];
      let line = "";
      for (const w of words) {
        const test = line ? `${line} ${w}` : w;
        if (subCtx.measureText(test).width > subMaxW && line) { lines.push(line); line = w; } else line = test;
      }
      if (line) lines.push(line);
      const shown = lines.slice(0, 4);
      const lastBase = (H - 150) - subTop;
      const baseY = lastBase - (shown.length - 1) * subLineH;
      subCtx.lineJoin = "round"; subCtx.lineWidth = 9; subCtx.strokeStyle = "rgba(0,0,0,.92)";
      subCtx.shadowColor = "rgba(0,0,0,.6)"; subCtx.shadowBlur = 10;
      shown.forEach((l, i) => subCtx.strokeText(l, W / 2, baseY + i * subLineH));
      subCtx.shadowBlur = 0;
      subCtx.fillStyle = state.subtitleColor;
      shown.forEach((l, i) => subCtx.fillText(l, W / 2, baseY + i * subLineH));
    };

    // Warm up the next video clip shortly before its scene starts so the hand-over
    // does not stall on a seek/decode.
    const prerollNext = (index, elapsed) => {
      const nxt = sceneTimeline[index + 1];
      if (!nxt || nxt.item.type !== "video" || nxt.item.prepped || nxt.start - elapsed > 1000) return;
      nxt.item.prepped = true;
      try { const el = nxt.item.el; el.muted = true; el.pause(); if ((el.currentTime || 0) > 0.05) el.currentTime = 0; } catch (_) {}
    };

    let offline = false;
    const drawFrame = elapsed => {
      const p = Math.min(1, elapsed / total);
      const caption = captionAt(captions, Math.min(elapsed, voiceDuration * 1000), voiceDuration * 1000);
      frameNo++;

      if (storyR) {
        storyR.draw(ctx, elapsed);
      } else if (anim) {
        anim.draw(ctx, elapsed);
      } else {
        const scene = sceneAt(elapsed);
        const item = scene.item;
        const sceneP = scene.progress;
        ctx.fillStyle = "#05050a"; ctx.fillRect(0, 0, W, H);

        if (item?.el) {
          const el = item.el;
          if (item.type === "video") {
            const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : item.duration;
            if (!offline && activeVideoScene !== scene.index) {
              media.forEach(m => { if (m.type === "video" && m.el !== el) { try { m.el.pause(); } catch (_) {} } });
              activeVideoScene = scene.index;
              item.enterAt = elapsed; item.mode = "play"; item.lastCT = -1; item.lastCTAt = elapsed; item.bgReady = false;
              try { el.muted = true; el.loop = true; el.playbackRate = 1; if ((el.currentTime || 0) > 0.1) el.currentTime = 0; } catch (_) {}
              el.play().catch(() => {});
            }
            if (!offline) prerollNext(scene.index, elapsed);
            // Is the browser really playing the clip? (some mobile / in-app browsers silently block play())
            if (!offline && item.mode === "play") {
              if (el.currentTime !== item.lastCT) { item.lastCT = el.currentTime; item.lastCTAt = elapsed; }
              const sinceEnter = elapsed - item.enterAt;
              if (el.paused && sinceEnter > 300) el.play().catch(() => {});
              if (sinceEnter > 2500 && elapsed - item.lastCTAt > 1500) {
                item.mode = "seek";
                try { el.pause(); } catch (_) {}
                if (!item.warned) { item.warned = true; log("مرورگر پخش خودکار ویدئو را مسدود کرد؛ ویدئو با روش جایگزین (هم‌زمان‌سازی زمانی) ساخته می‌شود. برای بهترین کیفیت سایت را در Chrome باز کن.", "info"); }
              }
            }
            if (!offline && item.mode === "seek") {
              const want = dur > 0.1 ? ((elapsed - item.enterAt) / 1000) % dur : 0;
              if (!el.seeking && Math.abs((el.currentTime || 0) - want) > 0.04) { try { el.currentTime = Math.min(want, Math.max(0, dur - 0.05)); } catch (_) {} }
            }
          }
          const ew = el.videoWidth || el.naturalWidth || W;
          const eh = el.videoHeight || el.naturalHeight || H;
          ctx.globalAlpha = 1;
          if (item.type === "video" && el.videoWidth) {
            // Videos: show the WHOLE frame (no zoom / no crop) over a soft blurred copy of itself.
            if (!item.bgReady || frameNo % 3 === 0) {
              const c0 = Math.max(bgc.width / ew, bgc.height / eh);
              try { bgx.drawImage(el, (bgc.width - ew * c0) / 2, (bgc.height - eh * c0) / 2, ew * c0, eh * c0); item.bgReady = true; } catch (_) {}
            }
            ctx.drawImage(bgc, 0, 0, W, H);
            ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.fillRect(0, 0, W, H);
            const fit = Math.min(W / ew, H / eh);
            const vw = ew * fit, vh = eh * fit;
            ctx.drawImage(el, (W - vw) / 2, (H - vh) / 2, vw, vh);
          } else {
            const cover = Math.max(W / ew, H / eh);
            const zoom = 1.04 + 0.055 * sceneP;
            const iw = ew * cover * zoom, ih = eh * cover * zoom;
            const drift = Math.sin(sceneP * Math.PI) * 12;
            ctx.drawImage(el, (W - iw) / 2 + drift, (H - ih) / 2, iw, ih);
          }
        } else {
          const g = ctx.createLinearGradient(0, 0, W, H);
          g.addColorStop(0, state.brandColor); g.addColorStop(1, "#090912");
          ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        }
        // Cinematic grading (pre-rendered once per video to keep the phone fast).
        ctx.drawImage(overlay, 0, 0, W, H);
      }

      if (state.subtitlesOn && caption) {
        prepareSubtitle(caption.text);
        ctx.drawImage(subCanvas, 0, subTop, W, subH);
      }

      // Fine progress rail.
      roundRect(ctx, 42, H - 88, W - 84, 6, 3, "rgba(255,255,255,.18)", null);
      roundRect(ctx, 42, H - 88, Math.max(1, (W - 84) * p), 6, 3, state.brandColor, null);
      if (elapsed - lastProg > 300) { lastProg = elapsed; setProgress(66 + p * 32, "رندر ویدئو", `${Math.round(p * 100)}٪ از ویدئو ساخته شد`); }
    };

    // 1) Exact frame-by-frame export (smooth on every phone). 2) Fallback: real-time recording.
    let blob = null;
    if (canEncodeOffline() && state.preciseExport !== false) {
      try {
        log("🎞️ رندر دقیق فریم‌به‌فریم شروع شد (روان و بدون لگ؛ روی گوشی کمی بیشتر طول می‌کشد). صفحه را باز نگه دار.", "info");
        offline = true;
        const mixed = await mixForExport(voiceBuf, musicBuf, total / 1000 + 0.2);
        const seekVideo = async (el, want) => {
          if (Math.abs((el.currentTime || 0) - want) < 0.012 && el.readyState >= 2) return;
          await new Promise(res => {
            let fin = false; const end = () => { if (!fin) { fin = true; el.removeEventListener("seeked", end); res(); } };
            el.addEventListener("seeked", end); setTimeout(end, 2500);
            try { el.currentTime = want; } catch (_) { end(); }
          });
          if (el.requestVideoFrameCallback) await new Promise(res => { const t = setTimeout(res, 120); el.requestVideoFrameCallback(() => { clearTimeout(t); res(); }); });
        };
        let lastScene = -1;
        blob = await encodeOffline({
          canvas, totalMs: total, fps: 30, bitrate: state.quality === "hd" ? 7000000 : 4000000, audio: mixed,
          onProgress: p => setProgress(66 + p * 32, "رندر دقیق ویدئو", `${Math.round(p * 100)}٪ از ویدئو ساخته شد`),
          drawAt: async t => {
            if (!storyR && !anim && media.length) {
              const sc = sceneAt(t);
              if (sc.item?.type === "video") {
                const el = sc.item.el;
                if (lastScene !== sc.index) { lastScene = sc.index; try { el.pause(); el.muted = true; el.loop = false; } catch (_) {} }
                const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : sc.item.duration;
                const startAt = sceneTimeline[sc.index].start;
                await seekVideo(el, dur > 0.1 ? Math.min(dur - 0.04, ((t - startAt) / 1000) % dur) : 0);
              }
            }
            drawFrame(t);
          }
        });
        blob.__precise = true; log("✅ رندر دقیق کامل شد.", "success");
      } catch (e) {
        blob = null; console.warn("offline export failed", e);
        log("رندر دقیق در این مرورگر ممکن نشد؛ روش معمولی (ضبط زنده) استفاده می‌شود.", "info");
      } finally { offline = false; activeVideoScene = -1; }
    }
    if (!blob) {
    drawFrame(0);
      const start = performance.now();
      voiceSource.start(0); if (musicSource) musicSource.start(0);
      rec.start(500);
  
      // Steady 30 fps pacing: draw on a fixed schedule instead of "whenever the last draw was
      // 28 ms ago", which produced uneven frame spacing (visible as stutter) on 60 Hz screens.
      const frameMs = 1000 / 30;
      await new Promise((resolve, reject) => {
        let raf = 0, nextDraw = 0;
        const tick = now => {
          try {
            const elapsed = now - start;
            if (elapsed >= total) {
              cancelAnimationFrame(raf);
              drawFrame(total - 1);
              setTimeout(() => { if (rec.state !== "inactive") rec.stop(); resolve(); }, 180);
              return;
            }
            if (elapsed >= nextDraw - 4) {
              drawFrame(Math.max(0, elapsed));
              nextDraw += frameMs;
              if (elapsed > nextDraw + frameMs) nextDraw = elapsed + frameMs;
            }
            raf = requestAnimationFrame(tick);
          } catch (e) {
            cancelAnimationFrame(raf); try { if (rec.state !== "inactive") rec.stop(); } catch (_) {} reject(e);
          }
        };
        raf = requestAnimationFrame(tick);
      });
      blob = await done;
    }
    if (blob.size < 10000) throw new Error("فایل ویدئو بسیار کوچک یا خالی ساخته شد. دوباره تلاش کن.");
    state.renderedDurationSeconds = total / 1000;
    if (!blob.__precise) blob = await addOutputDurationMetadata(blob, state.renderedDurationSeconds);
    log(`خروجی نهایی: ${formatVideoTime(state.renderedDurationSeconds)} · ${blob.type || "video"}`, "success");
    return blob;
  } finally {
    try { storyRef?.dispose?.(); } catch (_) {}
    try { voiceSource?.stop(); } catch (_) {}
    try { musicSource?.stop(); } catch (_) {}
    try { await audioCtx?.close(); } catch (_) {}
    try { if (onVis) document.removeEventListener("visibilitychange", onVis); } catch (_) {}
    try { await wakeLock?.release?.(); } catch (_) {}
    media.filter(x => x.type === "video").forEach(x => { try { x.el.pause(); x.el.remove(); } catch (_) {} });
    urls.forEach(u => URL.revokeObjectURL(u));
    for (const u of urlsForPreparedAssets) { try { URL.revokeObjectURL(u); } catch (_) {} }
    urlsForPreparedAssets.clear();
  }
}

function buildCaptionTimeline(text, durationSeconds) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?؟،؛])\s+/).filter(Boolean);
  const chunks = [];
  for (const sentence of sentences) {
    const words = sentence.trim().split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i += 9) chunks.push(words.slice(i, i + 9).join(" "));
  }
  const list = chunks.length ? chunks : [clean];
  const totalWords = list.reduce((n, x) => n + x.split(/\s+/).length, 0);
  let cursor = 0;
  return list.map(text => {
    const words = text.split(/\s+/).length;
    const start = cursor / totalWords;
    cursor += words;
    return { text, start, end: cursor / totalWords };
  });
}

function captionAt(timeline, elapsedMs, durationMs) {
  if (!timeline.length) return null;
  const duration = Math.max(1, Number(durationMs) || 1);
  const p = Math.min(0.9999, Math.max(0, elapsedMs / duration));
  return timeline.find(x => p >= x.start && p < x.end) || timeline[timeline.length - 1];
}

function roundRect(ctx, x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
}

function brandText() { return brandName(); }
function styleLabel() {
  return platformLabel(state.platform).toUpperCase();
}

function safeExt(name, fallback = "bin") {
  const m = String(name || "").toLowerCase().match(/\.([a-z0-9]{2,8})(?:$|\?)/);
  return m ? m[1] : fallback;
}

async function ffmpegConvert(file, outputExt, args) {
  const ffmpeg = await loadFfmpeg();
  const input = `input-${Date.now()}-${Math.random().toString(16).slice(2)}.${safeExt(file.name, "bin")}`;
  const output = `output-${Date.now()}-${Math.random().toString(16).slice(2)}.${outputExt}`;
  try {
    await ffmpeg.writeFile(input, new Uint8Array(await file.arrayBuffer()));
    await ffmpeg.exec(["-y", "-i", input, ...args, output]);
    const data = await ffmpeg.readFile(output);
    if (!data || !data.length) throw new Error("FFmpeg produced an empty file.");
    return new Blob([data], { type: outputExt === "mp4" ? "video/mp4" : "audio/wav" });
  } finally {
    try { await ffmpeg.deleteFile(input); } catch (_) {}
    try { await ffmpeg.deleteFile(output); } catch (_) {}
  }
}

async function prepareMediaFile(file, objectUrl) {
  const sniffed = await sniffMediaType(file);
  const declared = String(file?.type || "").toLowerCase();
  const ext = safeExt(file.name, "");

  if (sniffed === "image" || declared.startsWith("image/")) {
    const image = await loadImageFile(file, objectUrl);
    if (image) return { kind: "image", element: image, converted: false };
    if (/^(heic|heif|heics|heifs)$/i.test(ext) || await looksLikeHeic(file)) {
      const converted = await convertHeic(file);
      return { kind: "image", element: converted.element, converted: true };
    }
  }

  if (/^(heic|heif|heics|heifs)$/i.test(ext) || await looksLikeHeic(file)) {
    const converted = await convertHeic(file);
    return { kind: "image", element: converted.element, converted: true };
  }

  if (sniffed === "video" || declared.startsWith("video/")) {
    try {
      const v = document.createElement("video");
      v.src = objectUrl; v.muted = true; v.playsInline = true; v.preload = "auto";
      await waitForVideo(v, file.name);
      return { kind: "video", element: v, converted: false };
    } catch (_) {}
  }

  // Try native browser decoders before invoking the heavyweight WASM converter.
  try {
    const v = document.createElement("video");
    v.src = objectUrl; v.muted = true; v.playsInline = true; v.preload = "metadata";
    await waitForVideo(v, file.name, true);
    return { kind: "video", element: v, converted: false };
  } catch (_) {}

  // Unsupported video container/codec: normalize to H.264/AAC MP4 in-browser.
  const convertedBlob = await ffmpegConvert(file, "mp4", [
    "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23",
    "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"
  ]);
  const url = URL.createObjectURL(convertedBlob);
  urlsForPreparedAssets.add(url);
  const v = document.createElement("video");
  v.src = url; v.muted = true; v.playsInline = true; v.preload = "auto";
  await waitForVideo(v, file.name);
  return { kind: "video", element: v, converted: true };
}

const urlsForPreparedAssets = new Set();

async function prepareAudioFile(file) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return file;
  const ctx = new AC();
  try {
    try {
      await ctx.decodeAudioData(await file.arrayBuffer());
      return file;
    } catch (_) {}
  } finally {
    try { await ctx.close(); } catch (_) {}
  }
  const wav = await ffmpegConvert(file, "wav", ["-vn", "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le"]);
  return wav;
}

async function looksLikeHeic(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    if (head.length < 12) return false;
    if (head[4] !== 0x66 || head[5] !== 0x74 || head[6] !== 0x79 || head[7] !== 0x70) return false;
    const brand = String.fromCharCode(...head.slice(8, 12)).toLowerCase();
    return /^(heic|heix|hevc|hevx|heif|mif1|msf1)$/.test(brand);
  } catch (_) { return false; }
}

async function detectMediaKind(file, objectUrl) {
  // Android gallery providers can give files names such as "jpg.1000052843"
  // and an empty/incorrect MIME. Inspect the actual bytes first.
  const sniffed = await sniffMediaType(file);
  if (sniffed === "image") return "image";
  if (sniffed === "video") return "video";

  const declared = String(file?.type || "").toLowerCase();
  if (declared.startsWith("image/")) return "image";
  if (declared.startsWith("video/")) return "video";

  // Last resort: ask the browser decoders directly.
  try {
    const image = new Image();
    image.src = objectUrl;
    await waitForImage(image, file?.name || "فایل");
    return "image";
  } catch (_) {}

  try {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.src = objectUrl;
    await waitForVideo(video, file?.name || "فایل", true);
    return "video";
  } catch (_) {}
  return "unknown";
}

async function sniffMediaType(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image"; // JPEG
    if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return "image"; // PNG
    if (head.length >= 6 && head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46) return "image"; // GIF
    if (head.length >= 12 && head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 && head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50) return "image"; // WEBP
    if (head.length >= 12 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) {
      const brand = String.fromCharCode(...head.slice(8, 12));
      if (/^(avif|avis|heic|heif|heix|hevc|hevx|mif1|msf1)$/i.test(brand)) return "image";
      if (/^(isom|iso2|mp41|mp42|3gp|3g2|M4V)$/i.test(brand)) return "video";
    }
    if (head.length >= 12 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return "video"; // WebM/Matroska
  } catch (_) {}
  return null;
}

async function loadImageFile(file, objectUrl) {
  const name = file?.name || "فایل";
  let bytes = null;
  try { bytes = await file.arrayBuffer(); } catch (_) {}

  // Newer Android Chrome: decode from bytes with WebCodecs when available.
  try {
    if (bytes && "ImageDecoder" in window) {
      const mime = await sniffImageMime(file);
      if (mime) {
        const decoder = new ImageDecoder({ data: bytes, type: mime });
        const result = await decoder.decode({ frameIndex: 0 });
        const frame = result.image;
        const c = document.createElement("canvas");
        c.width = frame.displayWidth || frame.codedWidth;
        c.height = frame.displayHeight || frame.codedHeight;
        c.getContext("2d").drawImage(frame, 0, 0);
        frame.close?.(); decoder.close?.();
        const img = new Image(); img.src = c.toDataURL("image/png");
        await waitForImage(img, name); return img;
      }
    }
  } catch (_) {}

  try {
    if (window.createImageBitmap) {
      const bitmap = await createImageBitmap(file);
      const c = document.createElement("canvas"); c.width = bitmap.width; c.height = bitmap.height;
      c.getContext("2d").drawImage(bitmap, 0, 0); bitmap.close?.();
      const img = new Image(); img.src = c.toDataURL("image/png");
      await waitForImage(img, name); return img;
    }
  } catch (_) {}

  try {
    const mime = await sniffImageMime(file);
    if (mime && bytes) {
      const blob = new Blob([bytes], { type: mime });
      const url = URL.createObjectURL(blob); const img = new Image();
      img.decoding = "async"; img.src = url; await waitForImage(img, name);
      URL.revokeObjectURL(url); return img;
    }
  } catch (_) {}

  try {
    const img = new Image(); img.decoding = "async"; img.src = objectUrl;
    await waitForImage(img, name); return img;
  } catch (_) {}

  try {
    const dataUrl = await fileToDataUrl(file); const img = new Image();
    img.decoding = "async"; img.src = dataUrl; await waitForImage(img, name); return img;
  } catch (_) {}

  return null;
}
async function sniffImageMime(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
    if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return "image/png";
    if (head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46) return "image/gif";
    if (head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 && head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50) return "image/webp";
  } catch (_) {}
  return null;
}

function waitForImage(img, name = "فایل") {
  return new Promise((resolve, reject) => {
    if (img.complete && img.naturalWidth > 0) return resolve(img);
    const onLoad = () => { cleanup(); resolve(img); };
    const onError = () => { cleanup(); reject(new Error(`خواندن تصویر «${name}» ناموفق بود.`)); };
    const timer = setTimeout(() => { cleanup(); reject(new Error(`زمان خواندن تصویر «${name}» تمام شد.`)); }, 12000);
    const cleanup = () => {
      clearTimeout(timer);
      img.removeEventListener("load", onLoad);
      img.removeEventListener("error", onError);
    };
    img.addEventListener("load", onLoad, { once: true });
    img.addEventListener("error", onError, { once: true });
  });
}

function waitForVideo(video, name = "فایل", metadataOnly = false) {
  return new Promise((resolve, reject) => {
    const event = metadataOnly ? "loadedmetadata" : "canplay";
    if ((metadataOnly && video.readyState >= 1) || (!metadataOnly && video.readyState >= 3)) return resolve(video);
    const onReady = () => { cleanup(); resolve(video); };
    const onError = () => { cleanup(); reject(new Error(`خواندن ویدئو «${name}» ناموفق بود.`)); };
    const timer = setTimeout(() => { cleanup(); reject(new Error(`زمان خواندن ویدئو «${name}» تمام شد.`)); }, 15000);
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(event, onReady);
      video.removeEventListener("error", onError);
    };
    video.addEventListener(event, onReady, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.load();
  });
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error || new Error("FileReader failed"));
    r.readAsDataURL(file);
  });
}

// turns the long provider dump into a short Persian explanation with the way out
function ttsFailureSummary(raw) {
  if (!/(elevenlabs|gemini-tts|openrouter-tts|cloudflare-tts|openai-tts|edge-tts)\s*:/i.test(raw) && !/سرویس گویندگی/.test(raw)) return null;
  const out = [], seg = n => (new RegExp(n + "\\s*:([^|]*)", "i").exec(raw) || [, ""])[1];
  const ed = seg("edge-tts"); if (ed) out.push(`• Edge TTS (رایگان): پاسخ نداد [${ed.replace(/\s+/g, " ").trim().slice(0, 80)}]`);
  const gg = seg("google-tts"); if (gg) out.push(`• Google TTS (رایگان): پاسخ نداد [${gg.replace(/\s+/g, " ").trim().slice(0, 60)}]`);
  const el = seg("elevenlabs"); if (/quota|credits|401|402|429/i.test(el)) { const mm = /You have (\d+) credits remaining, while (\d+) credits are required/i.exec(el); out.push(`• ElevenLabs: اعتبار تمام شده${mm ? ` (${mm[1]} اعتبار مانده، ${mm[2]} لازم است)` : ""}.`); } else if (el) out.push("• ElevenLabs: پاسخ نداد.");
  const ge = seg("gemini-tts"); if (ge) out.push(/429|rate/i.test(ge) ? "• Gemini: سقف رایگان امروز پر شده است." : "• Gemini: پاسخ نداد.");
  const orr = seg("openrouter-tts"); if (orr) out.push(/402|credit/i.test(orr) ? "• OpenRouter: اعتبار کافی ندارد." : "• OpenRouter: پاسخ نداد.");
  const cf = seg("cloudflare-tts"); if (cf) out.push(/410|deprecat/i.test(cf) ? "• Cloudflare: مدل صدای آن بازنشسته شده است." : "• Cloudflare: پاسخ نداد.");
  const oa = seg("openai-tts");
  if (oa) {
    if (/insufficient_quota|exceeded your current quota|billing/i.test(oa)) out.push("• OpenAI: کلید درست است ولی اعتبار API صفر است. اشتراک ChatGPT جدا حساب می‌شود؛ باید در platform.openai.com بخش Billing اعتبار اضافه شود.");
    else if (/invalid_api_key|incorrect api key|\b401\b/i.test(oa)) out.push("• OpenAI: کلید اشتباه است (احتمالاً ناقص یا با فاصله‌ی اضافه کپی شده).");
    else if (/unsupported_country|region|territory|\b403\b/i.test(oa)) out.push("• OpenAI: درخواست از این منطقه یا حساب پذیرفته نشد (۴۰۳).");
    else if (/rate_limit|\b429\b/i.test(oa)) out.push("• OpenAI: محدودیت تعداد درخواست؛ چند دقیقه بعد دوباره امتحان کن.");
    else out.push(`• OpenAI: ${oa.trim().slice(0, 90)}`);
  }
  out.push("برای ساخت صدا حداقل یکی از این سرویس‌ها باید اعتبار فعال داشته باشد. صداهای ساخته‌شده ذخیره می‌شوند و دوباره هزینه نمی‌شوند.");
  return out.join("\n");
}

function friendlyRenderError(error) {
  const raw = error?.message ? String(error.message) : String(error || "");
  const tts = ttsFailureSummary(raw); if (tts) return tts;
  if (!raw || raw === "[object Event]") return "یکی از فایل‌ها قابل رمزگشایی یا تبدیل نبود. برنامه JPG/PNG/WEBP/HEIC و ویدئوهای رایج را پشتیبانی می‌کند؛ برای فرمت ناشناخته دوباره تلاش کن.";
  if (/decodeAudioData|EncodingError|DataCloneError/i.test(raw)) return "فایل صوتی قابل خواندن نیست. موسیقی را به MP3 یا WAV تبدیل کن و دوباره امتحان کن.";
  if (/MediaRecorder|captureStream/i.test(raw)) return "مرورگر نتوانست ویدئو را ضبط کند. آخرین نسخه Chrome را امتحان کن.";
  return raw;
}

function hexAlpha(hex,a){const h=hex.replace("#",""); const r=parseInt(h.slice(0,2),16),g=parseInt(h.slice(2,4),16),b=parseInt(h.slice(4,6),16); return `rgba(${r},${g},${b},${a})`;}
function wrap(ctx,text,x,y,maxWidth,lineH,maxLines){const words=text.split(/\s+/),lines=[];let line="";for(const w of words){const test=line?`${line} ${w}`:w;if(ctx.measureText(test).width>maxWidth&&line){lines.push(line);line=w}else line=test}if(line)lines.push(line);lines.slice(0,maxLines).forEach((l,i)=>ctx.fillText(l,x,y+i*lineH));}

assetPreview();
renderVideoLibrary();
