export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/") && url.pathname !== "/api/health") { const blocked = apiGuard(request, url, env); if (blocked) return blocked; }
    if (url.pathname === "/api/health") {
      return json({ ok: true, service: "AD Maker AI", version: "5.0.0", imageAIConfigured: Boolean(env.AI || env.GEMINI_API_KEY), openrouterConfigured: Boolean(env.OPENROUTER_API_KEY), groqConfigured: Boolean(env.GROQ_API_KEY), elevenlabsConfigured: Boolean(env.ELEVENLABS_API_KEY), edgeTtsEnabled: env.EDGE_TTS_DISABLED !== "1", geminiConfigured: Boolean(env.GEMINI_API_KEY), cloudflareAIConfigured: Boolean(env.AI) });
    }
    if (url.pathname === "/api/generate-script" && request.method === "POST") return generateScript(request, env);
    if (url.pathname === "/api/ai/work-pool" && request.method === "POST") return aiWorkPool(request, env, ctx);
    if (url.pathname === "/api/analyze-video/upload" && request.method === "POST") return uploadAnalysisVideo(request, env);
    if (url.pathname === "/api/analyze-video/upload-start" && request.method === "POST") return uploadAnalysisVideoStart(request, env);
    if (url.pathname === "/api/analyze-video/upload-chunk" && request.method === "POST") return uploadAnalysisVideoChunk(request, env);
    if (url.pathname === "/api/analyze-video/file-status" && request.method === "GET") return analysisFileStatus(request, env);
    if (url.pathname === "/api/analyze-video/start" && request.method === "POST") return startVideoAnalysis(request, env);
    if (url.pathname === "/api/analyze-video/start-inline" && request.method === "POST") return startVideoAnalysisInline(request, env);
    if (url.pathname === "/api/analyze-video/interaction-status" && request.method === "GET") return analysisInteractionStatus(request, env);
    if (url.pathname === "/api/analyze-video/openrouter-fallback" && request.method === "POST") return openRouterVideoFallback(request, env);
    if (url.pathname === "/api/analyze-video/groq-fallback" && request.method === "POST") return groqVideoFallback(request, env);
    if (url.pathname === "/api/tts" && request.method === "POST") return tts(request, env);
    if (url.pathname === "/api/storyboard" && request.method === "POST") return storyboard(request, env);
    if (url.pathname === "/api/story-script" && request.method === "POST") return storyScript(request, env);
    if (url.pathname === "/api/generate-image" && request.method === "POST") return generateImage(request, env);
    return env.ASSETS.fetch(request);
  }
};

// ---- API protection: these endpoints spend paid keys (ElevenLabs / Gemini / OpenRouter) ----
const RATE = new Map(); // best-effort per-isolate limiter
function apiGuard(request, url, env) {
  if (request.method === "OPTIONS") return null;
  const origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site");
  const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  const sameSite = !origin || origin === url.origin || allowed.includes(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  if (!sameSite || site === "cross-site") return json({ error: "forbidden_origin", detail: "این درخواست فقط از خود سایت پذیرفته می‌شود." }, 403);
  if (request.method === "POST") {
    const len = Number(request.headers.get("content-length") || 0), isUpload = url.pathname.startsWith("/api/analyze-video/upload");
    if (len > (isUpload ? 60_000_000 : 3_000_000)) return json({ error: "payload_too_large", detail: "حجم درخواست بیش از حد مجاز است." }, 413);
    const ip = request.headers.get("cf-connecting-ip") || "anon", now = Date.now(), rec = RATE.get(ip) || { t: now, n: 0 };
    if (now - rec.t > 60_000) { rec.t = now; rec.n = 0; }
    rec.n++; RATE.set(ip, rec);
    if (RATE.size > 5000) for (const [k, v] of RATE) if (now - v.t > 60_000) RATE.delete(k);
    if (rec.n > 240) return json({ error: "rate_limited", detail: "درخواست‌ها زیاد است؛ کمی صبر کن و دوباره تلاش کن." }, 429);
  }
  return null;
}

async function requireGemini(env) {
  if (!env.GEMINI_API_KEY) return json({ error: "gemini_missing_api_key", detail: "برای تحلیل مستقیم ویدئو باید Secret با نام GEMINI_API_KEY را در Cloudflare اضافه کنی." }, 503);
  return null;
}

async function uploadAnalysisVideoStart(request, env) {
  try {
    const missing = await requireGemini(env);
    if (missing) return missing;
    const b = await request.json();
    const size = Number(b.size || 0);
    const mime = String(b.mimeType || "video/mp4");
    const name = String(b.fileName || `ad-maker-video-${Date.now()}`);
    if (!Number.isFinite(size) || size <= 0) return json({ error: "empty_video", detail: "حجم ویدئو معتبر نیست." }, 400);
    if (size > 2 * 1024 * 1024 * 1024) return json({ error: "video_too_large", detail: "حجم این ویدئو بیشتر از حد مجاز Gemini است." }, 413);
    const start = await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
      method: "POST",
      headers: {
        "x-goog-api-key": env.GEMINI_API_KEY,
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(size),
        "X-Goog-Upload-Header-Content-Type": mime,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ file: { display_name: name } })
    });
    if (!start.ok) return json({ error: "gemini_upload_start_failed", detail: await safeGoogleError(start) }, start.status || 502);
    const uploadUrl = start.headers.get("x-goog-upload-url");
    if (!uploadUrl) return json({ error: "gemini_upload_url_missing", detail: "Gemini آدرس نشست آپلود را برنگرداند." }, 502);
    return json({ ok: true, uploadUrl, size, mimeType: mime, fileName: name, chunkSize: 8 * 1024 * 1024 });
  } catch (e) {
    return json({ error: "video_upload_start_exception", detail: String(e?.message || e) }, 500);
  }
}

async function uploadAnalysisVideoChunk(request, env) {
  try {
    const missing = await requireGemini(env);
    if (missing) return missing;
    const uploadUrl = request.headers.get("X-Yar-Gemini-Upload-URL");
    const offset = Number(request.headers.get("X-Yar-Gemini-Offset") || 0);
    const finalize = request.headers.get("X-Yar-Gemini-Finalize") === "1";
    if (!uploadUrl || !/^https:\/\/generativelanguage\.googleapis\.com\//.test(uploadUrl)) return json({ error: "upload_session_required", detail: "نشست آپلود Gemini معتبر نیست." }, 400);
    if (!Number.isFinite(offset) || offset < 0) return json({ error: "upload_offset_invalid", detail: "موقعیت آپلود معتبر نیست." }, 400);
    const body = await request.arrayBuffer();
    if (!body.byteLength) return json({ error: "chunk_required", detail: "قطعه‌ای از ویدئو دریافت نشد." }, 400);
    const headers = {
      "Content-Length": String(body.byteLength),
      "X-Goog-Upload-Offset": String(offset),
      "X-Goog-Upload-Command": finalize ? "upload, finalize" : "upload"
    };
    const upstream = await fetch(uploadUrl, { method: "POST", headers, body });
    if (!upstream.ok) return json({ error: "gemini_upload_chunk_failed", detail: await safeGoogleError(upstream), upstreamStatus: upstream.status }, upstream.status || 502);
    if (finalize) {
      const data = await upstream.json();
      const info = data?.file;
      if (!info?.name || !info?.uri) return json({ error: "gemini_file_missing", detail: "Gemini پس از تکمیل آپلود فایل را ثبت نکرد." }, 502);
      return json({ ok: true, finalized: true, fileName: info.name, fileUri: info.uri, mimeType: info.mimeType || "video/mp4", state: info.state || "PROCESSING" });
    }
    const nextOffset = Number(upstream.headers.get("x-goog-upload-offset"));
    return json({ ok: true, finalized: false, nextOffset: Number.isFinite(nextOffset) ? nextOffset : offset + body.byteLength });
  } catch (e) {
    return json({ error: "video_upload_chunk_exception", detail: String(e?.message || e) }, 500);
  }
}

async function uploadAnalysisVideo(request, env) {
  try {
    const missing = await requireGemini(env);
    if (missing) return missing;
    const form = await request.formData();
    const file = form.get("video");
    if (!(file instanceof File)) return json({ error: "video_required", detail: "فایل ویدئو دریافت نشد." }, 400);
    const size = Number(file.size || 0);
    if (!size) return json({ error: "empty_video", detail: "فایل ویدئو خالی است." }, 400);
    if (size > 100 * 1024 * 1024) return json({ error: "video_too_large", detail: "برای این مسیر، حجم ویدئو را زیر 100MB نگه دار." }, 413);
    const mime = String(file.type || "video/mp4");

    const start = await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
      method: "POST",
      headers: {
        "x-goog-api-key": env.GEMINI_API_KEY,
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(size),
        "X-Goog-Upload-Header-Content-Type": mime,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ file: { display_name: file.name || `ad-maker-video-${Date.now()}` } })
    });
    if (!start.ok) return json({ error: "gemini_upload_start_failed", detail: await safeGoogleError(start) }, start.status || 502);
    const uploadUrl = start.headers.get("x-goog-upload-url");
    if (!uploadUrl) return json({ error: "gemini_upload_url_missing", detail: "Gemini آدرس آپلود ویدئو را برنگرداند." }, 502);

    // Buffer the small/medium upload so Gemini receives an exact Content-Length
    // and the request is not dependent on streaming behavior through Pages.
    const body = await file.arrayBuffer();
    const upload = await fetch(uploadUrl, {
      method: "POST",
      headers: {
        "Content-Length": String(body.byteLength),
        "X-Goog-Upload-Offset": "0",
        "X-Goog-Upload-Command": "upload, finalize",
        "Content-Type": mime
      },
      body
    });
    if (!upload.ok) return json({ error: "gemini_upload_failed", detail: await safeGoogleError(upload) }, upload.status || 502);
    const uploaded = await upload.json();
    const info = uploaded?.file;
    if (!info?.name || !info?.uri) return json({ error: "gemini_file_missing", detail: "Gemini فایل ویدئو را ثبت نکرد." }, 502);
    return json({ ok: true, fileName: info.name, fileUri: info.uri, mimeType: info.mimeType || mime, state: info.state || "PROCESSING", videoName: file.name || "video" });
  } catch (e) {
    return json({ error: "video_upload_exception", detail: String(e?.message || e) }, 500);
  }
}

async function analysisFileStatus(request, env) {
  try {
    const missing = await requireGemini(env);
    if (missing) return missing;
    const name = new URL(request.url).searchParams.get("name");
    if (!name || !/^files\/[A-Za-z0-9._-]+$/.test(name)) return json({ error: "file_name_required", detail: "شناسه فایل Gemini معتبر نیست." }, 400);
    const check = await fetch(`https://generativelanguage.googleapis.com/v1beta/${name}`, { headers: { "x-goog-api-key": env.GEMINI_API_KEY } });
    if (!check.ok) return json({ error: "gemini_file_status_failed", detail: await safeGoogleError(check) }, check.status || 502);
    const info = await check.json();
    const state = String(info?.state || "PROCESSING").toUpperCase();
    return json({ ok: state === "ACTIVE", state, fileName: info?.name || name, fileUri: info?.uri || "", mimeType: info?.mimeType || "", detail: state === "FAILED" ? "Gemini نتوانست ویدئو را پردازش کند." : "" });
  } catch (e) {
    return json({ error: "video_file_status_exception", detail: String(e?.message || e) }, 500);
  }
}

async function startVideoAnalysis(request, env) {
  try {
    const missing = await requireGemini(env);
    if (missing) return missing;
    const b = await request.json();
    const fileName = String(b.fileName || "");
    const rawFileUri = String(b.fileUri || "");
    if (!/^files\/[A-Za-z0-9._-]+$/.test(fileName) || !rawFileUri) {
      return json({ error: "gemini_file_required", detail: "فایل آماده Gemini برای شروع تحلیل مشخص نشده است." }, 400);
    }

    const brand = String(b.brand || "").trim();
    const description = String(b.description || "").trim();
    const language = String(b.language || "fa").toLowerCase();
    const duration = Math.max(15, Math.min(300, Number(b.duration) || 60));
    const platform = String(b.platform || "YouTube Shorts");
    const mime = String(b.mimeType || "video/mp4");
    const excludedModels = new Set(Array.isArray(b.excludeModels) ? b.excludeModels.map(x => String(x || "").trim()).filter(Boolean) : []);
    const langName = {
      en:"English", ar:"Arabic", tr:"Turkish", ur:"Urdu", hi:"Hindi", fa:"Persian",
      ps:"Pashto", ru:"Russian", es:"Spanish", fr:"French", de:"German", id:"Indonesian", uz:"Uzbek"
    }[language] || "Persian";
    const targetWords = Math.max(35, Math.min(900, Math.round(duration * 2.2)));

    const prompt = `Analyze this product/site demonstration video for AD Maker AI. The video may show a website or app such as a marketplace. Carefully inspect the actual video frames and visible UI text, and describe what is visibly demonstrated in order with approximate timestamps. Do not invent features that are not shown or stated.

Brand: ${brand || "Unknown"}
User description: ${description || "None provided"}
Platform: ${platform}
Output language: ${langName}
Target advertisement duration: ${duration} seconds
Target voice-over length: about ${targetWords} words.

Return ONLY a JSON object with this exact shape:
{
  "summary": "short factual summary",
  "facts": ["only verified facts from the video or user description"],
  "scenes": [{"start":"00:00","end":"00:08","title":"short title","description":"what is visibly happening"}],
  "script": "complete professional voice-over in the requested language"
}

For the script: narrate the actual sequence of the video so the voice matches what viewers see. Use a strong opening, explain the demonstrated features in order, add transitions, and finish with a call to action. Never invent prices, discounts, statistics, ratings, guarantees, users, locations, or features. If a feature is uncertain, omit it. Return only the JSON object.`;

    // The previous implementation sent Agentic/Static video instructions to the
    // legacy generateContent endpoint. Current Gemini video docs require the
    // Interactions API for the processing field and recommend background
    // execution for long/complex video analysis. Use only current Gemini 3.x
    // models here; never use Gemini 2.5 fallbacks.
    // Prefer models that may still have daily quota available. Do not burn the
    // remaining quota by retrying a daily-quota 429 on the same model.
    const agenticModels = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.6-flash", "gemini-3.7-flash", "gemini-3.5-flash", "gemini-3.8-flash"];
    const staticModels = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.6-flash", "gemini-3.7-flash", "gemini-3.5-flash", "gemini-3.8-flash"];
    // Use the exact URI returned by Gemini Files API. Never manufacture or
    // rewrite a URI here: blob:// URIs are browser-internal and are rejected by
    // Interactions API. Small videos bypass this endpoint entirely via the inline
    // path below.
    if (/^blob:/i.test(rawFileUri)) {
      return json({ error: "gemini_blob_uri", detail: "Gemini یک URI داخلی blob:// برگرداند؛ برای ویدئوهای کوچک باید مسیر مستقیم فعال شود." }, 422);
    }
    const fileUri = rawFileUri;

    const createInteraction = async (model, processing) => {
      const body = {
        model,
        background: true,
        input: [
          { type: "video", uri: fileUri, mime_type: mime, processing },
          { type: "text", text: prompt }
        ],
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              summary: { type: "string" },
              facts: { type: "array", items: { type: "string" } },
              scenes: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    start: { type: "string" },
                    end: { type: "string" },
                    title: { type: "string" },
                    description: { type: "string" }
                  },
                  required: ["start", "end", "title", "description"]
                }
              },
              script: { type: "string" }
            },
            required: ["summary", "facts", "scenes", "script"]
          }
        },
        generation_config: {
          max_output_tokens: 5000,
          thinking_level: "low"
        }
      };
      return fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
        method: "POST",
        headers: {
          "x-goog-api-key": env.GEMINI_API_KEY,
          "Content-Type": "application/json",
          "Api-Revision": "2026-05-20"
        },
        body: JSON.stringify(body)
      });
    };

    const retryable = new Set([408, 429, 500, 502, 503, 504]);
    const attemptedModels = [];
    let lastError = "";
    let lastStatus = 503;

    async function tryCreate(models, processing) {
      for (const model of models) {
        if (excludedModels.has(model)) continue;
        for (let attempt = 1; attempt <= 1; attempt += 1) {
          attemptedModels.push(`${model}/${processing}#${attempt}`);
          let response = null;
          try {
            response = await createInteraction(model, processing);
          } catch (e) {
            lastError = String(e?.message || e);
            lastStatus = 502;
          }
          if (response?.ok) {
            const interaction = await response.json();
            if (interaction?.id) {
              return { interaction, model, processing };
            }
            lastError = "Gemini عملیات را ایجاد کرد اما شناسه عملیات برنگشت.";
            lastStatus = 502;
          } else if (response) {
            lastStatus = response.status || 502;
            lastError = await safeGoogleError(response);
            // Daily quota is a project/model limit. Retrying the same request
            // only wastes time and can consume more quota, so immediately move
            // to another current Gemini model when Google reports quota exhaustion.
            const dailyQuota = lastStatus === 429 && /per day|daily|requests per day|GenerateRequestsPerDay|quota.*day|quotaValue/i.test(lastError);
            if (dailyQuota) break;
            // Capability/model errors should move immediately to the next model.
            if (/not found|not available|unsupported|does not support|not enabled/i.test(lastError)) break;
            if (!retryable.has(lastStatus)) break;
          }
          if (attempt < 1) await sleep(1800 * attempt);
        }
      }
      return null;
    }

    // For this product the selected duration is capped at 5 minutes.
    // Google recommends static processing for latency-sensitive videos under
    // 5 minutes; agentic navigation is more useful for longer/complex videos.
    // Start static first to reduce time-to-result and High Demand exposure.
    let created = null;
    if (duration <= 300) {
      created = await tryCreate(staticModels, "static");
      if (!created) created = await tryCreate(agenticModels, "agentic");
    } else {
      created = await tryCreate(agenticModels, "agentic");
      if (!created) created = await tryCreate(staticModels, "static");
    }

    if (!created) {
      const dailyQuota = lastStatus === 429 && /per day|daily|requests per day|GenerateRequestsPerDay|quota.*day|quotaValue/i.test(lastError);
      const busy = [429, 503].includes(lastStatus) || /high demand|rate limit|resource exhausted|unavailable/i.test(lastError);
      return json({
        error: dailyQuota ? "gemini_daily_quota_exhausted" : (busy ? "gemini_capacity_busy" : "gemini_analysis_failed"),
        detail: dailyQuota ? "سهمیه روزانه Gemini برای این پروژه تمام شده است. این محدودیت از طرف Google است و با کد سایت قابل حذف نیست. چند مدل فعلی امتحان شدند؛ بعد از reset سهمیه یا ارتقای پروژه دوباره می‌توانی تحلیل کنی." : (busy ? "سرویس Gemini در حال حاضر ظرفیت کافی ندارد. چند مدل جدید Gemini 3.x امتحان شد؛ لطفاً چند دقیقه بعد دوباره تلاش کن." : lastError),
        attemptedModels
      }, busy ? 503 : (lastStatus || 502));
    }

    const status = String(created.interaction.status || "in_progress").toLowerCase();
    // Background interactions normally return immediately in_progress. If a
    // very short video completes immediately, the existing status endpoint can
    // consume it on the next poll without another Gemini request.
    return json({
      ok: true,
      status,
      interactionId: created.interaction.id,
      id: created.interaction.id,
      model: created.model,
      processingMode: created.processing,
      fileName,
      fileUri
    });
  } catch (e) {
    return json({ error: "video_analysis_start_exception", detail: String(e?.message || e) }, 500);
  }
}


function bytesToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + step, bytes.length)));
  }
  return btoa(binary);
}

async function startVideoAnalysisInline(request, env) {
  try {
    const missing = await requireGemini(env);
    if (missing) return missing;
    const form = await request.formData();
    const file = form.get("video");
    if (!(file instanceof File)) return json({ error: "video_required", detail: "فایل ویدئو دریافت نشد." }, 400);
    const size = Number(file.size || 0);
    if (!size) return json({ error: "empty_video", detail: "فایل ویدئو خالی است." }, 400);
    // Inline video is deliberately limited so base64 expansion stays well below
    // Cloudflare/Gemini request limits. It is the fallback for the blob-URI issue.
    if (size > 20 * 1024 * 1024) return json({ error: "inline_video_too_large", detail: "برای مسیر مستقیم، ویدئو باید حداکثر 20MB باشد." }, 413);

    const mime = String(file.type || "video/mp4");
    const brand = String(form.get("brand") || "").trim();
    const description = String(form.get("description") || "").trim();
    const language = String(form.get("language") || "fa").toLowerCase();
    const duration = Math.max(15, Math.min(300, Number(form.get("duration")) || 60));
    const platform = String(form.get("platform") || "YouTube Shorts");
    let excludedModels = new Set();
    try { excludedModels = new Set(JSON.parse(String(form.get("excludeModels") || "[]")).map(x => String(x || "").trim()).filter(Boolean)); } catch (_) {}
    const langName = { en:"English", ar:"Arabic", tr:"Turkish", ur:"Urdu", hi:"Hindi", fa:"Persian", ps:"Pashto", ru:"Russian", es:"Spanish", fr:"French", de:"German", id:"Indonesian", uz:"Uzbek" }[language] || "Persian";
    const targetWords = Math.max(35, Math.min(900, Math.round(duration * 2.2)));
    const prompt = `Analyze this product/site demonstration video for AD Maker AI. Inspect the actual frames and visible UI text. Do not invent anything not shown or stated. Brand: ${brand || "Unknown"}. User description: ${description || "None provided"}. Platform: ${platform}. Output language: ${langName}. Target advertisement duration: ${duration} seconds. Target voice-over length: about ${targetWords} words. Return ONLY JSON with summary, facts, scenes[{start,end,title,description}], and script. The script must narrate the actual sequence in order and end with a call to action. Never invent prices, discounts, statistics, ratings, guarantees, locations, users, or features.`;
    const data = bytesToBase64(await file.arrayBuffer());
    // Inline analysis also uses model failover. This matters on the Free tier:
    // one model can have exhausted its daily quota while another current model
    // still has capacity. Never retry a daily-quota 429 on the same model.
    const inlineModels = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.6-flash", "gemini-3.7-flash", "gemini-3.5-flash", "gemini-3.8-flash"];
    const attemptedModels = [];
    let lastStatus = 503;
    let lastError = "";
    for (const model of inlineModels) {
      if (excludedModels.has(model)) continue;
      attemptedModels.push(model);
      const body = {
        model,
        background: true,
        input: [
          { type: "video", data, mime_type: mime, processing: "static" },
          { type: "text", text: prompt }
        ],
        generation_config: { max_output_tokens: 5000, thinking_level: "low" }
      };
      let response;
      try {
        response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
          method: "POST",
          headers: { "x-goog-api-key": env.GEMINI_API_KEY, "Content-Type": "application/json", "Api-Revision": "2026-05-20" },
          body: JSON.stringify(body)
        });
      } catch (e) {
        lastStatus = 502;
        lastError = String(e?.message || e);
        continue;
      }
      if (response.ok) {
        const interaction = await response.json();
        if (!interaction?.id) return json({ error: "gemini_interaction_id_missing", detail: "Gemini عملیات مستقیم را ایجاد کرد اما شناسه برنگشت." }, 502);
        return json({ ok: true, status: String(interaction.status || "in_progress").toLowerCase(), interactionId: interaction.id, id: interaction.id, model: interaction.model || model, processingMode: "static-inline" });
      }
      lastStatus = response.status || 502;
      lastError = await safeGoogleError(response);
      const dailyQuota = lastStatus === 429 && /per day|daily|requests per day|GenerateRequestsPerDay|quota.*day|quotaValue/i.test(lastError);
      if (dailyQuota || /not found|not available|unsupported|does not support|not enabled/i.test(lastError)) continue;
      if (![408, 429, 500, 502, 503, 504].includes(lastStatus)) break;
      if (lastStatus === 429 || lastStatus === 503) await sleep(1200);
    }
    const quota = lastStatus === 429 && /per day|daily|requests per day|GenerateRequestsPerDay|quota.*day|quotaValue/i.test(lastError);
    return json({
      error: quota ? "gemini_daily_quota_exhausted" : "gemini_inline_analysis_failed",
      detail: quota ? "سهمیه روزانه Gemini برای مدل‌های در دسترس این پروژه تمام شده است. سهمیه در زمان تعیین‌شده توسط Google دوباره فعال می‌شود یا می‌توانی پروژه را به Billing متصل کنی." : lastError,
      attemptedModels
    }, lastStatus || 502);
  } catch (e) {
    return json({ error: "video_analysis_inline_exception", detail: String(e?.message || e) }, 500);
  }
}

function extractGenerateContentText(payload) {
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts.map(p => typeof p?.text === "string" ? p.text : "").filter(Boolean).join("\n").trim();
}

function parseJsonObject(text) {
  let cleaned = String(text || "").trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try { return JSON.parse(cleaned); } catch {}
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first >= 0 && last > first) return JSON.parse(cleaned.slice(first, last + 1));
  throw new Error("JSON object not found");
}

function normalizeVideoAnalysis(value) {
  const a = value && typeof value === "object" ? value : {};
  const scenes = Array.isArray(a.scenes) ? a.scenes.map(s => ({
    start: String(s?.start || ""),
    end: String(s?.end || ""),
    title: String(s?.title || ""),
    description: String(s?.description || "")
  })).filter(s => s.title || s.description || s.start || s.end) : [];
  return {
    summary: String(a.summary || ""),
    facts: Array.isArray(a.facts) ? a.facts.map(x => String(x || "")).filter(Boolean) : [],
    scenes,
    script: String(a.script || "").trim()
  };
}

function extractInteractionText(result) {
  if (String(result?.output_text || "").trim()) return String(result.output_text).trim();
  const parts = [];
  for (const step of Array.isArray(result?.steps) ? result.steps : []) {
    if (step?.type !== "model_output") continue;
    for (const c of Array.isArray(step?.content) ? step.content : []) if (c?.type === "text" && c.text) parts.push(c.text);
  }
  return parts.join("\n").trim();
}


async function openRouterVideoFallback(request, env) {
  try {
    if (!env.OPENROUTER_API_KEY) return json({ error: "openrouter_missing_api_key", detail: "OpenRouter API Key در Cloudflare تنظیم نشده است." }, 503);
    const b = await request.json();
    const frames = Array.isArray(b.frames) ? b.frames.filter(x => x && typeof x.data === "string").slice(0, 12) : [];
    if (!frames.length) return json({ error: "video_frames_required", detail: "فریم‌های ویدئو برای موتور جایگزین دریافت نشد." }, 400);
    const brand = String(b.brand || "").trim();
    const description = String(b.description || "").trim();
    const language = String(b.language || "fa").toLowerCase();
    const duration = Math.max(15, Math.min(300, Number(b.duration) || 60));
    const platform = String(b.platform || "YouTube Shorts");
    const langName = { en:"English", ar:"Arabic", tr:"Turkish", ur:"Urdu", hi:"Hindi", fa:"Persian", ps:"Pashto", ru:"Russian", es:"Spanish", fr:"French", de:"German", id:"Indonesian", uz:"Uzbek" }[language] || "Persian";
    const targetWords = Math.max(35, Math.min(900, Math.round(duration * 2.2)));
    const prompt = `You are the fallback video-analysis engine for AD Maker AI. Gemini failed because of temporary capacity/quota. Analyze the supplied sequential video frames from an uploaded product/site demonstration. Each frame includes an approximate timestamp. Reconstruct the visible sequence carefully. Use ONLY information visible in the frames or supplied by the user. Never invent prices, discounts, statistics, ratings, guarantees, locations, users, or features. If a detail is unclear, omit it.

Brand: ${brand || "Unknown"}
User description: ${description || "None provided"}
Platform: ${platform}
Output language: ${langName}
Target advertisement duration: ${duration} seconds
Target voice-over length: about ${targetWords} words.

Return ONLY valid JSON with exactly this shape:
{"summary":"short factual summary","facts":["verified facts"],"scenes":[{"start":"00:00","end":"00:08","title":"short title","description":"what is visibly happening"}],"script":"complete professional voice-over in the requested language"}

The script must follow the observed sequence, explain what viewers actually see, use natural transitions, and finish with a call to action. It should be long enough for the requested duration. Do not mention that you are a fallback model or that Gemini failed.`;
    const content = [{ type: "text", text: prompt }];
    for (const frame of frames) {
      content.push({ type: "text", text: `Frame timestamp: ${String(frame.time || "00:00")}` });
      content.push({ type: "image_url", image_url: { url: frame.data } });
    }
    // OpenRouter accepts at most 3 models in a single `models` fallback list.
    // Use small batches so the complete free-model pool can still be tried.
    const models = [
      "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
      "google/gemma-4-26b-a4b-it:free",
      "google/gemma-4-31b-it:free",
      "allenai/molmo-2-8b:free",
      "openrouter/free"
    ];
    const modelBatches = [];
    for (let i = 0; i < models.length; i += 3) modelBatches.push(models.slice(i, i + 3));

    let last = { status: 503, detail: "OpenRouter هیچ مدل رایگان چندرسانه‌ای پاسخ قابل استفاده نداد." };

    for (const batch of modelBatches) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${env.OPENROUTER_API_KEY}`,
              "Content-Type": "application/json",
              "HTTP-Referer": new URL(request.url).origin,
              "X-Title": "AD Maker AI"
            },
            body: JSON.stringify({
              model: batch[0],
              models: batch,
              messages: [{ role: "user", content }],
              temperature: 0.2,
              max_tokens: Math.min(4200, Math.max(900, targetWords * 2)),
              provider: { allow_fallbacks: true, require_parameters: true }
            })
          });

          const payload = await r.json().catch(() => ({}));

          if (r.ok) {
            let text = payload?.choices?.[0]?.message?.content;
            if (Array.isArray(text)) text = text.map(x => x?.text || "").join("\n");
            text = String(text || "").trim();

            if (text) {
              let parsed;
              try {
                parsed = parseJsonObject(text);
              } catch (_) {
                last = { status: 502, detail: `OpenRouter پاسخ JSON معتبر نداد${payload?.model ? ` (${payload.model})` : ""}.` };
                if (attempt === 0) { await sleep(1200); continue; }
                break;
              }

              const scenes = Array.isArray(parsed.scenes) ? parsed.scenes.slice(0, 40) : [];
              const facts = Array.isArray(parsed.facts) ? parsed.facts.slice(0, 60) : [];
              const script = String(parsed.script || "").trim();

              if (script) {
                return json({
                  ok: true,
                  status: "completed",
                  provider: "openrouter-video-fallback",
                  model: payload?.model || batch[0],
                  summary: String(parsed.summary || ""),
                  facts,
                  scenes,
                  script,
                  framesAnalyzed: frames.length
                });
              }

              last = { status: 502, detail: `OpenRouter سناریوی صوتی قابل استفاده برنگرداند${payload?.model ? ` (${payload.model})` : ""}.` };
            } else {
              last = { status: 502, detail: `OpenRouter پاسخ متنی قابل استفاده برنگرداند${payload?.model ? ` (${payload.model})` : ""}.` };
            }
          } else {
            const err = payload?.error || {};
            last = { status: r.status || 502, detail: String(err.message || `OpenRouter پاسخ HTTP ${r.status || 502} برگرداند.`) };
            if ([401, 403, 402].includes(r.status)) {
              return json({ error: "openrouter_video_fallback_failed", detail: last.detail, retryable: false, modelsTried: models }, last.status || 503);
            }
          }

          if (attempt === 0 && [429, 500, 502, 503, 504].includes(last.status)) {
            await sleep(last.status === 429 ? 2200 : 1400);
            continue;
          }
          break;
        } catch (e) {
          last = { status: 503, detail: String(e?.message || e) };
          if (attempt === 0) { await sleep(1400); continue; }
        }
      }
    }

    return json({ error: "openrouter_video_fallback_failed", detail: last.detail, retryable: [429, 500, 502, 503, 504].includes(last.status), modelsTried: models }, last.status || 503);
  } catch (e) {
    return json({ error: "openrouter_video_fallback_exception", detail: String(e?.message || e) }, 500);
  }
}


async function groqVideoFallback(request, env) {
  try {
    if (!env.GROQ_API_KEY) return json({ error: "groq_missing_api_key", detail: "GROQ_API_KEY در Cloudflare تنظیم نشده است." }, 503);
    const b = await request.json();
    const frames = Array.isArray(b.frames) ? b.frames.filter(x => x && typeof x.data === "string").slice(0, 3) : [];
    if (!frames.length) return json({ error: "frames_required", detail: "حداقل یک فریم برای Groq لازم است." }, 400);
    const brand = String(b.brand || "").trim();
    const description = String(b.description || "").trim();
    const language = String(b.language || "fa").toLowerCase();
    const duration = Math.max(15, Math.min(300, Number(b.duration) || 60));
    const platform = String(b.platform || "YouTube Shorts");
    const langName = { en:"English", ar:"Arabic", tr:"Turkish", ur:"Urdu", hi:"Hindi", fa:"Persian", ps:"Pashto", ru:"Russian", es:"Spanish", fr:"French", de:"German", id:"Indonesian", uz:"Uzbek" }[language] || "Persian";
    const targetWords = Math.max(35, Math.min(900, Math.round(duration * 2.2)));
    const prompt = `You are AD Maker AI's FAST visual scout. Analyze ONLY the supplied keyframes from a product/site demonstration video. Do not invent anything. Identify visible UI, product elements, text, actions, navigation, and sequence. These are representative frames, not the full video, so mark uncertain details conservatively.
Brand: ${brand || "Unknown"}
User description: ${description || "None provided"}
Platform: ${platform}
Output language: ${langName}
Target ad duration: ${duration} seconds
Return ONLY JSON: {"summary":"factual summary","facts":["verified visible facts"],"scenes":[{"start":"00:00","end":"00:05","title":"short title","description":"visible content"}],"script":"concise voice-over draft"}. Never invent prices, ratings, users, statistics, guarantees, locations or unsupported features.`;
    const content = [{ type: "text", text: prompt }];
    for (const frame of frames) {
      content.push({ type: "text", text: `Frame timestamp: ${String(frame.time || "00:00")}` });
      content.push({ type: "image_url", image_url: { url: frame.data } });
    }
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${env.GROQ_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "qwen/qwen3.8-27b",
        messages: [{ role: "user", content }],
        temperature: 0.15,
        max_completion_tokens: Math.min(2400, Math.max(900, targetWords * 2)),
        response_format: { type: "json_object" }
      })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg = payload?.error?.message || `Groq HTTP ${response.status}`;
      return json({ error: "groq_video_fallback_failed", detail: String(msg), retryable: [408, 429, 500, 502, 503, 504].includes(response.status) }, response.status || 502);
    }
    let text = payload?.choices?.[0]?.message?.content;
    if (Array.isArray(text)) text = text.map(x => x?.text || "").join("\n");
    let parsed;
    try { parsed = parseJsonObject(String(text || "")); } catch (_) {
      return json({ error: "groq_invalid_json", detail: "Groq پاسخ JSON معتبر نداد." }, 502);
    }
    const scenes = Array.isArray(parsed.scenes) ? parsed.scenes.slice(0, 20) : [];
    const facts = Array.isArray(parsed.facts) ? parsed.facts.slice(0, 40) : [];
    const script = String(parsed.script || "").trim();
    if (!script && !facts.length && !scenes.length) return json({ error: "groq_empty_analysis", detail: "Groq تحلیل قابل استفاده برنگرداند." }, 502);
    return json({ ok: true, status: "completed", provider: "groq-vision-scout", model: payload?.model || "qwen/qwen3.8-27b", summary: String(parsed.summary || ""), facts, scenes, script, framesAnalyzed: frames.length });
  } catch (e) {
    return json({ error: "groq_video_fallback_exception", detail: String(e?.message || e), retryable: true }, 503);
  }
}

async function analysisInteractionStatus(request, env) {
  try {
    const missing = await requireGemini(env);
    if (missing) return missing;
    const id = new URL(request.url).searchParams.get("id");
    if (!id || !/^v1_[A-Za-z0-9_-]+$/.test(id)) return json({ error: "interaction_id_required", detail: "شناسه عملیات Gemini معتبر نیست." }, 400);
    const check = await fetch(`https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(id)}`, { headers: { "x-goog-api-key": env.GEMINI_API_KEY, "Api-Revision": "2026-05-20" } });
    if (!check.ok) return json({ error: "gemini_interaction_status_failed", detail: await safeGoogleError(check) }, check.status || 502);
    const result = await check.json();
    const status = String(result?.status || "in_progress").toLowerCase();
    if (status === "completed") {
      const text = extractInteractionText(result);
      if (!text) return json({ error: "gemini_empty_analysis", detail: "Gemini عملیات را کامل کرد اما پاسخ متنی قابل استفاده نداشت." }, 502);
      let parsed;
      try { parsed = JSON.parse(text); } catch (_) {
        const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
        try { parsed = JSON.parse(cleaned); } catch (_) { return json({ error: "gemini_invalid_json", detail: "پاسخ تحلیل ویدئو JSON معتبر نداشت." }, 502); }
      }
      const scenes = Array.isArray(parsed.scenes) ? parsed.scenes.slice(0, 40) : [];
      const facts = Array.isArray(parsed.facts) ? parsed.facts.slice(0, 60) : [];
      const script = String(parsed.script || "").trim();
      if (!script) return json({ error: "gemini_no_script", detail: "Gemini تحلیل را انجام داد اما سناریوی صوتی برنگرداند." }, 502);
      return json({ ok: true, status: "completed", provider: "gemini-video", model: result.model || env.GEMINI_MODEL || "gemini-3.8-flash", summary: String(parsed.summary || ""), facts, scenes, script });
    }
    if (["failed", "cancelled"].includes(status)) {
      const detail = result?.error?.message || `Gemini عملیات با وضعیت ${status} پایان یافت.`;
      const retryable = /high demand|rate limit|resource exhausted|quota|capacity|unavailable|temporar|429|503/i.test(detail);
      return json({
        error: "gemini_analysis_failed",
        detail,
        status,
        retryable,
        failedModel: String(result?.model || "")
      }, retryable ? 503 : 502);
    }
    return json({ ok: true, status, progress: 60 });
  } catch (e) {
    return json({ error: "video_analysis_status_exception", detail: String(e?.message || e) }, 500);
  }
}

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function safeGoogleError(response) {
  try {
    const j = await response.clone().json();
    return j?.error?.message || j?.message || `Google API HTTP ${response.status}`;
  } catch (_) {
    try { return (await response.clone().text()).slice(0, 600) || `Google API HTTP ${response.status}`; } catch (_) { return `Google API HTTP ${response.status}`; }
  }
}


async function aiWorkPool(request, env, ctx) {
  try {
    const b = await request.json();
    const phase = String(b.phase || "script").toLowerCase();
    const brand = String(b.brand || "").trim();
    const description = String(b.description || "").trim();
    const language = String(b.language || "fa").toLowerCase();
    const duration = Math.max(15, Math.min(300, Number(b.duration) || 60));
    const analysis = b.analysis && typeof b.analysis === "object" ? b.analysis : {};
    const script = String(b.script || analysis.script || "").trim();
    const targetWords = Math.max(35, Math.min(900, Number(b.targetWords) || Math.round(duration * 2.2)));
    const langName = { en:"English", fa:"Persian", ps:"Pashto", ar:"Arabic", tr:"Turkish", ur:"Urdu", hi:"Hindi", ru:"Russian", es:"Spanish", fr:"French", de:"German", id:"Indonesian", uz:"Uzbek" }[language] || "Persian";
    const shared = `Brand: ${brand}\nUser description: ${description}\nLanguage: ${langName}\nDuration: ${duration}s\nVerified video summary: ${String(analysis.summary || "")}\nVerified facts: ${(Array.isArray(analysis.facts) ? analysis.facts : []).join(" | ")}\nScenes: ${(Array.isArray(analysis.scenes) ? analysis.scenes : []).map(x => `${x.start || ""}-${x.end || ""} ${x.title || ""}: ${x.description || ""}`).join(" | ")}\nExisting script: ${script}`;

    let prompt;
    if (phase === "plan") {
      prompt = `You are a production specialist inside AD Maker AI. Continue the work from the shared context below. Do NOT rewrite the entire ad unless needed. Produce a compact production plan that helps a browser renderer finish the video: scene order, which uploaded visual should be used where, subtitle/caption cues, transitions, pacing, and a short QA checklist. Use only verified facts. Return JSON only with keys: scenes, captions, transitions, qa.\n\n${shared}`;
    } else {
      prompt = buildScriptPrompt({
        lang: langName, brand: cleanBrand(brand), description: description || script, duration, targetWords,
        auto: b.auto === true, extra: poolExtra(b, analysis)
      });
    }

    const jobs = [];
    const validJob = (provider, promise) => promise.then(result => {
      const text = String(result || "").trim();
      if (!text) throw new Error(`${provider} returned an empty result`);
      return { provider, result: text };
    });
    if (env.GEMINI_API_KEY) jobs.push(validJob("gemini", geminiTextWork(env.GEMINI_API_KEY, prompt, phase === "plan" ? 1800 : 2600)));
    if (env.GROQ_API_KEY) jobs.push(validJob("groq", groqTextWork(env.GROQ_API_KEY, prompt, phase === "plan" ? 1800 : 2600)));
    if (env.OPENROUTER_API_KEY) jobs.push(validJob("openrouter", openRouterScript(env.OPENROUTER_API_KEY, prompt, request, phase === "plan" ? 1800 : 2600)));
    if (env.AI) jobs.push(validJob("cloudflare-ai", cloudflareTextWork(env.AI, prompt, phase === "plan" ? 1400 : 2200)));

    if (!jobs.length) return json({ ok: false, phase, error: "no_ai_provider_configured", providers: [], outputs: [] }, 503);

    // Script phase is latency-critical: return the first valid specialist result
    // immediately, while the other specialists continue in the background.
    // Cloudflare waitUntil keeps those helper jobs alive after the response for
    // the supported background window. The production pipeline never waits on
    // a slow specialist.
    if (phase === "script") {
      const winner = await Promise.any(jobs);
      if (ctx?.waitUntil) ctx.waitUntil(Promise.allSettled(jobs));
      const chosenScript = normalizeScript(winner?.result || "", targetWords);
      if (!chosenScript) return json({ ok: false, phase, error: "empty_script_result", provider: winner?.provider || "AI" }, 502);
      return json({ ok: true, phase, provider: winner.provider, providersStarted: jobs.length, script: chosenScript, background: true });
    }

    // Plan phase is deliberately non-blocking on the browser side, so here we
    // can let every specialist finish and merge their production suggestions.
    const settled = await Promise.allSettled(jobs);
    const outputs = settled.map(x => x.status === "fulfilled" && x.value?.result ? { provider: x.value.provider, result: x.value.result } : null).filter(Boolean);
    const first = outputs[0] || null;
    if (!first) return json({ ok: false, phase, error: "no_ai_result", providers: [], outputs: [] }, 503);
    const parsed = outputs.map(x => ({ provider: x.provider, plan: tryParseJson(x.result) })).filter(x => x.plan);
    const merged = mergeProductionPlans(parsed.map(x => x.plan));
    return json({ ok: true, phase, provider: first.provider, providers: outputs.map(x => x.provider), plan: merged, outputs: outputs.map(x => ({ provider: x.provider, result: x.result.slice(0, 8000) })) });
  } catch (e) {
    return json({ ok: false, error: "ai_work_pool_failed", detail: String(e?.message || e) }, 500);
  }
}

async function groqTextWork(apiKey, prompt, maxTokens = 2200) {
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "qwen/qwen3.8-27b", messages: [{ role: "user", content: prompt }], temperature: 0.35, max_completion_tokens: maxTokens })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || `Groq HTTP ${r.status}`);
  return String(j?.choices?.[0]?.message?.content || "").trim();
}

async function geminiTextWork(apiKey, prompt, maxTokens = 2400) {
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent", {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.35, maxOutputTokens: maxTokens } })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || `Gemini HTTP ${r.status}`);
  return extractGenerateContentText(j);
}

async function cloudflareTextWork(binding, prompt, maxTokens = 1800) {
  const out = await binding.run("@cf/meta/llama-3.1-8b-instruct", { prompt, max_tokens: maxTokens });
  return String(out?.response || "").trim();
}

function tryParseJson(text) {
  try { return parseJsonObject(text); } catch (_) { return null; }
}

function mergeProductionPlans(plans) {
  const scenes = [], captions = [], transitions = [], qa = [];
  const addUnique = (arr, value, key) => { if (!value) return; const k = String(key || value).toLowerCase(); if (!arr.some(x => String(x?.key || x).toLowerCase() === k)) arr.push(value); };
  for (const p of plans) {
    for (const x of Array.isArray(p?.scenes) ? p.scenes : []) addUnique(scenes, x, `${x.start || ""}|${x.end || ""}|${x.title || ""}`);
    for (const x of Array.isArray(p?.captions) ? p.captions : []) addUnique(captions, x, typeof x === "string" ? x : `${x.time || ""}|${x.text || ""}`);
    for (const x of Array.isArray(p?.transitions) ? p.transitions : []) addUnique(transitions, x, typeof x === "string" ? x : JSON.stringify(x));
    for (const x of Array.isArray(p?.qa) ? p.qa : []) addUnique(qa, x, typeof x === "string" ? x : JSON.stringify(x));
  }
  return { scenes: scenes.slice(0, 60), captions: captions.slice(0, 120), transitions: transitions.slice(0, 60), qa: qa.slice(0, 40) };
}

async function generateScript(request, env) {
  let b = {};
  try {
    b = await request.json();
    const custom = String(b.customScript || "").trim();
    if (!String(b.description || "").trim() && !custom) return json({ error: "description_required" }, 400);

    const auto = b.auto === true || b.duration === "auto";
    const duration = Math.max(15, Math.min(300, Number(b.duration) || 30));
    const targetWords = Math.max(35, Math.min(900, Number(b.targetWords) || Math.round(duration * 2.2)));
    const languageNames = { en:"English", ar:"Arabic", tr:"Turkish", ur:"Urdu", hi:"Hindi", fa:"Persian", ps:"Pashto", ru:"Russian", es:"Spanish", fr:"French", de:"German", id:"Indonesian", uz:"Uzbek" };
    const lang = languageNames[b.language] || "Persian";
    const analysis = b.videoAnalysis && typeof b.videoAnalysis === "object" ? b.videoAnalysis : {};
    const prompt = buildScriptPrompt({
      lang, brand: cleanBrand(b.brand), description: String(b.description || "").trim() || custom,
      duration, targetWords, auto, extra: poolExtra({ customScript: b.scriptMode === "hybrid" ? custom : "", rawVideo: b.rawVideo, videoSeconds: b.videoSeconds }, analysis)
    });

    const finish = (script, provider) => {
      const clean = normalizeScript(script, targetWords);
      return json({ script: clean, fallback: false, provider, targetWords, duration, wordCount: wordCount(clean) });
    };

    if (env.OPENROUTER_API_KEY) {
      let script = await openRouterScript(env.OPENROUTER_API_KEY, prompt, request);
      if (script && looksLikeMetaScript(script)) {
        const repaired = await openRouterScript(env.OPENROUTER_API_KEY, prompt + "\n\nIMPORTANT: output ONLY the spoken voice-over text. Do not explain the task.", request, 2600);
        if (repaired && !looksLikeMetaScript(repaired)) script = repaired;
      }
      if (script) return finish(script, "openrouter");
    }
    if (env.AI) {
      const out = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", { prompt, max_tokens: Math.min(2400, Math.max(700, targetWords * 2)) });
      const s = (out?.response || "").trim();
      if (s) return finish(s, "cloudflare-ai");
    }

    return json({
      script: fallback(b), fallback: true, provider: "local", error: "no_ai_provider_configured",
      detail: "هیچ سرویس هوش مصنوعی متن پاسخ نداد؛ متن توضیحات پاک‌سازی و بدون افزودن محتوای اضافه استفاده شد.",
      openrouterConfigured: Boolean(env.OPENROUTER_API_KEY), cloudflareAIConfigured: Boolean(env.AI), targetWords, duration
    });
  } catch (e) {
    return json({
      script: fallback(b || {}), fallback: true, provider: "local", error: e?.code || "generation_failed",
      detail: e?.message || "اتصال به سرویس تولید سناریو ناموفق بود.", status: e?.status || 500,
      openrouterConfigured: Boolean(env.OPENROUTER_API_KEY), cloudflareAIConfigured: Boolean(env.AI)
    });
  }
}

// ---------- faithful voice-over rules ----------
function cleanBrand(brand) {
  const v = String(brand || "").trim();
  if (!v) return "";
  if (/^(تبلیغ\s*(شما|جدید)|آگهی\s*شما|your\s*ad(vertisement)?|new\s*ad|advertisement|ad)$/i.test(v)) return "";
  return v;
}

// Removes everything that must never be read aloud: placeholder labels, markdown,
// stage directions in [brackets], emojis and list bullets.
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

function buildScriptPrompt({ lang, brand, description, duration, targetWords, auto, extra = "" }) {
  const lengthRule = auto
    ? "Let the length follow the amount of information in the description. Do NOT pad, repeat or stretch it to make it longer."
    : `Use at most about ${targetWords} words (a ceiling, not a target; the video is about ${duration} seconds). If the description contains less material, write less. Never pad with new or invented content.`;
  const brandLine = brand ? `Brand/product name (mention it only if the description itself uses it): ${brand}\n` : "";
  return `You are a senior advertising copy editor and voice-over writer.
Your job: turn the user's description into a polished spoken voice-over that is faithful to it.

STRICT RULES
1. The description (and any verified video facts below) is the ONLY source of content. Say only what they contain. Do NOT add benefits, claims, use cases, slogans, calls to action, contact details, prices, discounts, numbers, guarantees, locations, reviews or any other new facts. If the description already contains a call to action, contact info or slogan, keep it.
2. If the description has spelling, grammar, punctuation or clarity problems, fix them. Rewrite it in a more professional, fluent, natural spoken style in ${lang}, keeping the full meaning. If it is written in another language, translate it faithfully into ${lang}.
3. Never read out labels or headings: no "Your ad", "تبلیغ شما", "Brand:", scene names, titles, notes, emojis, markdown, brackets or stage directions.
4. Start directly with the real message. Do not open or close with generic filler (for example "discover a simpler way" or "try it today") unless the description says so.
5. ${lengthRule}
6. Use short sentences that are easy to narrate. Use standard Persian for Persian and natural Pashto for Pashto.
7. Return ONLY the plain spoken text.

${brandLine}Description:
${description}${extra}`;
}

function poolExtra(b, analysis) {
  const parts = [];
  const draft = String(b?.customScript || "").trim();
  if (draft) parts.push(`User's own draft script (keep its meaning and every fact; only polish wording and fix mistakes, add nothing):\n${draft}`);
  const a = analysis && typeof analysis === "object" ? analysis : {};
  const facts = Array.isArray(a.facts) ? a.facts.filter(Boolean) : [];
  const scenes = Array.isArray(a.scenes) ? a.scenes : [];
  if (a.summary || facts.length || scenes.length) {
    parts.push(`A demonstration video was analyzed. The voice-over must match what is actually shown; follow the scene order and use only these verified facts.\nVideo summary: ${String(a.summary || "")}\nVerified facts: ${facts.join(" | ")}\nScenes: ${scenes.map(x => `${x.start || ""}-${x.end || ""} ${x.title || ""}: ${x.description || ""}`).join(" | ")}`);
  }
  if (b?.rawVideo) {
    const secs = Math.max(0, Number(b.videoSeconds) || 0), cap = secs ? Math.max(12, Math.floor(secs * 2.1)) : 0;
    parts.push(`NARRATION MODE: the viewer watches the ORIGINAL video untouched while you speak over it. Narrate what the video shows, step by step in chronological order, like a friendly presenter guiding the viewer through the screen. Describe only what the verified scenes/facts contain; invent nothing.${secs ? ` The video lasts ${secs} seconds, so the narration must finish within that time: at most about ${cap} words, short natural sentences.` : ""} No greeting filler, no sales slogans, no call to action unless it is in the video.`);
  }
  const existing = String(b?.script || a.script || "").trim();
  if (existing) parts.push(`Existing draft to improve (do not add new facts):\n${existing}`);
  return parts.length ? "\n\n" + parts.join("\n\n") : "";
}

async function openRouterScript(apiKey, prompt, request, maxTokens = 2400) {
  // Keep the list to currently published OpenRouter IDs. The free router is
  // also retained as a fallback because OpenRouter updates its free pool.
  const models = [
    "google/gemma-4-31b-it:free",
    "openrouter/free"
  ];
  let last = { status: 0, code: "openrouter_no_model_response", message: "OpenRouter returned no usable script." };
  for (const model of models) {
    try {
      const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": new URL(request.url).origin,
          "X-Title": "AD Maker AI"
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: prompt }],
          temperature: 0.7,
          max_tokens: Math.min(3000, Math.max(900, Number(maxTokens) || 1800))
        })
      });
      if (r.ok) {
        const j = await r.json();
        const content = j?.choices?.[0]?.message?.content;
        const script = typeof content === "string" ? content.trim() : "";
        if (script) return script;
        last = {
          status: 502,
          code: "openrouter_empty_response",
          message: `مدل ${model} پاسخ متنی قابل استفاده برنگرداند.`
        };
        continue;
      }
      let detail = null;
      try { detail = await r.json(); } catch (_) {}
      const err = detail?.error || {};
      last = {
        status: r.status,
        code: err?.code || err?.type || `http_${r.status}`,
        message: err?.message || `OpenRouter برای مدل ${model} خطای HTTP ${r.status} برگرداند.`,
        model
      };
      // Authentication, permission and account-limit errors cannot be fixed by switching models.
      if ([401, 403, 402].includes(r.status)) break;
    } catch (e) {
      last = { status: 503, code: "openrouter_network_error", message: String(e?.message || e) };
    }
  }
  throw Object.assign(new Error(last.message), {
    status: last.status,
    code: last.code,
    model: last.model || null
  });
}

async function tts(request, env) {
  try {
    const b = await request.json();
    const text = normalizeTtsText(sanitizeSpoken(b.text));
    if (!text) return json({ audio: null, fallback: true, error: 'text_required' }, 400);

    const language = String(b.language || 'en').toLowerCase();
    const errors = [];

    // 0) Edge TTS: free, no credits, no daily cap. Tried FIRST by default so long
    // scripts never burn paid quota. Set TTS_PRIORITY=paid to try it LAST instead,
    // or EDGE_TTS_DISABLED=1 to switch it off.
    const edgeEnabled = env.EDGE_TTS_DISABLED !== '1';
    const edgeFirst = edgeEnabled && String(env.TTS_PRIORITY || '').toLowerCase() !== 'paid';
    const runEdge = async () => {
      const r = await edgeTtsSynthesize(text, language, String(b.role || '').toLowerCase(), Number(b.slot || 0), env);
      if (r.ok) return json(r.data);
      errors.push({ provider: 'edge-tts', status: r.status || 502, code: r.code || 'edge_tts_failed', detail: r.detail || '' });
      const g = await googleTranslateTts(text, language);
      if (g.ok) return json(g.data);
      errors.push({ provider: 'google-tts', status: g.status || 502, code: g.code || 'google_tts_failed', detail: g.detail || '' });
      return null;
    };
    if (edgeFirst) { const hit = await runEdge(); if (hit) return hit; }

    // 1) ElevenLabs
    if (env.ELEVENLABS_API_KEY) {
      const v3Only = language === 'fa' || language === 'ps';
      const models = v3Only
        ? [{ id: 'eleven_v3', maxChars: 4200 }]
        : [{ id: 'eleven_flash_v2_5', maxChars: 12000 }, { id: 'eleven_v3', maxChars: 4200 }];
      const configuredVoice = env.ELEVENLABS_VOICE_ID || '';
      const role0 = String(b.role || '').toLowerCase();
      const role = ({ grandpa: 'man', grandma: 'woman', teenboy: 'boy', teengirl: 'girl' })[role0] || role0;
      const roleVoice = ROLE_VOICES[role] ? (env[ROLE_VOICE_ENV[role]] || ROLE_VOICES[role]) : '';
      let voices = [...new Set([roleVoice, configuredVoice, 'JBFqnCBsd6RMkjVDRZzb'].filter(Boolean))];
      // A character must never fall back to a voice of the other gender.
      if (roleVoice) voices = await roleVoiceCandidates(env, role, roleVoice);

      let lastError = null;
      for (const voice of voices) {
        for (const model of models) {
          const chunks = splitTtsText(text, model.maxChars);
          const parts = [];
          let failed = false;
          for (let i = 0; i < chunks.length; i++) {
            const result = await elevenLabsTTSWithRetry(env.ELEVENLABS_API_KEY, voice, model.id, chunks[i], language, typeof role === 'string' ? role : '', b.fmt === 'pcm' ? 'pcm' : 'mp3');
            if (!result.ok) {
              lastError = result;
              failed = true;
              break;
            }
            parts.push(result.audio);
          }
          if (!failed && parts.length) {
            return json({
              audio: parts.length === 1 ? parts[0] : null,
              audioParts: parts.length > 1 ? parts : undefined,
              mime: b.fmt === 'pcm' ? 'audio/L16;rate=24000' : 'audio/mpeg',
              fallback: false,
              provider: 'elevenlabs',
              model: model.id,
              voice,
              chunks: parts.length,
              characters: text.length
            });
          }
          if ([401, 402, 403].includes(lastError?.status)) break;
        }
        if (isFatalElevenError(lastError)) break;
      }
      if (lastError) errors.push({ provider: 'elevenlabs', status: lastError.status || 502, code: lastError.code || 'tts_failed', detail: lastError.message || '' });
    } else {
      errors.push({ provider: 'elevenlabs', status: 503, code: 'missing_api_key', detail: 'ELEVENLABS_API_KEY is not configured.' });
    }

    // 1b) OpenAI TTS (cheap, multilingual incl. Persian). Active when OPENAI_API_KEY is set; used right after ElevenLabs.
    if (env.OPENAI_API_KEY) {
      const roleBase = ({ grandpa: 'man', grandma: 'woman', teenboy: 'boy', teengirl: 'girl' })[String(b.role || '').toLowerCase()] || String(b.role || '').toLowerCase();
      const result = await openAiTtsFallback(env, text, language, roleBase, String(b.role || ''), String(b.emotion || 'neutral'));
      if (result.ok) return json(result.data);
      errors.push({ provider: 'openai-tts', status: result.status || 502, code: result.code || 'openai_tts_failed', detail: result.detail || '' });
    }

    // 2) Gemini 3.8 Flash-Lite TTS: multilingual fallback using the existing
    // GEMINI_API_KEY. It explicitly supports Persian (Afghanistan) and Southern
    // Pashto, and returns standard WAV audio.
    if (env.GEMINI_API_KEY) {
      const result = await geminiTtsFallback(env.GEMINI_API_KEY, text, language, ({ grandpa: 'man', grandma: 'woman', teenboy: 'boy', teengirl: 'girl' })[String(b.role || '').toLowerCase()] || String(b.role || '').toLowerCase());
      if (result.ok) return json(result.data);
      errors.push({ provider: 'gemini-tts', status: result.status || 502, code: result.code || 'gemini_tts_failed', detail: result.detail || '' });
    }

    // 3) OpenRouter TTS fallback. The existing OPENROUTER_API_KEY can route to
    // Google's current Gemini 3.8 Flash-Lite TTS without another secret.
    if (env.OPENROUTER_API_KEY) {
      const result = await openRouterTtsFallback(env.OPENROUTER_API_KEY, text, language, ({ grandpa: 'man', grandma: 'woman', teenboy: 'boy', teengirl: 'girl' })[String(b.role || '').toLowerCase()] || String(b.role || '').toLowerCase());
      if (result.ok) return json(result.data);
      errors.push({ provider: 'openrouter-tts', status: result.status || 502, code: result.code || 'openrouter_tts_failed', detail: result.detail || '' });
    }

    // 4) Cloudflare Workers AI last resort. This uses the existing AI binding;
    // no additional secret is required. If the selected language is unsupported,
    // the provider simply fails and the detailed provider list is returned.
    if (env.AI && !CF_TTS_DEAD) {
      const result = await cloudflareTtsFallback(env.AI, text, language);
      if (result.ok) return json(result.data);
      if (result.status === 410 || /deprecated/i.test(String(result.detail || ''))) CF_TTS_DEAD = true; // retired model: do not call it again in this isolate
      errors.push({ provider: 'cloudflare-tts', status: result.status || 502, code: result.code || 'cloudflare_tts_failed', detail: result.detail || '' });
    }

    if (edgeEnabled && !edgeFirst) { const hit = await runEdge(); if (hit) return hit; }

    const quota = errors.find(e => e.provider === 'elevenlabs' && [402, 429].includes(e.status));
    return json({
      audio: null,
      fallback: true,
      error: quota ? 'elevenlabs_quota_exhausted_all_fallbacks_failed' : 'all_tts_providers_failed',
      detail: (quota
        ? 'اعتبار ElevenLabs کافی نیست؛ مسیرهای جایگزین گویندگی نیز موفق نشدند.'
        : 'هیچ سرویس گویندگی فعال نتوانست صدا تولید کند.') + ' [' + errors.map(e => `${e.provider}: ${e.status || ''} ${String(e.detail || e.code || '').replace(/\s+/g, ' ').slice(0, 110)}`).join(' | ') + ']',
      providers: errors,
      characters: text.length
    }, 502);
  } catch (e) {
    return json({ audio: null, fallback: true, error: 'tts_server_error', detail: String(e?.message || e) }, 500);
  }
}


// ================= Edge TTS (free Microsoft neural voices over WebSocket) =================
const EDGE_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_CHROMIUM = '143.0.3650.75';
const EDGE_WSS = 'https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1';
// [female, male, xml:lang]
const EDGE_VOICES = {
  fa: ['fa-IR-DilaraNeural', 'fa-IR-FaridNeural', 'fa-IR'],
  ps: ['ps-AF-LatifaNeural', 'ps-AF-GulNawazNeural', 'ps-AF'],
  en: ['en-US-JennyNeural', 'en-US-GuyNeural', 'en-US'],
  ar: ['ar-SA-ZariyahNeural', 'ar-SA-HamedNeural', 'ar-SA'],
  tr: ['tr-TR-EmelNeural', 'tr-TR-AhmetNeural', 'tr-TR'],
  ur: ['ur-PK-UzmaNeural', 'ur-PK-AsadNeural', 'ur-PK'],
  hi: ['hi-IN-SwaraNeural', 'hi-IN-MadhurNeural', 'hi-IN'],
  ru: ['ru-RU-SvetlanaNeural', 'ru-RU-DmitryNeural', 'ru-RU'],
  es: ['es-ES-ElviraNeural', 'es-ES-AlvaroNeural', 'es-ES'],
  fr: ['fr-FR-DeniseNeural', 'fr-FR-HenriNeural', 'fr-FR'],
  de: ['de-DE-KatjaNeural', 'de-DE-ConradNeural', 'de-DE'],
  id: ['id-ID-GadisNeural', 'id-ID-ArdiNeural', 'id-ID'],
  uz: ['uz-UZ-MadinaNeural', 'uz-UZ-SardorNeural', 'uz-UZ']
};
const EDGE_MALE_ROLES = new Set(['man', 'boy', 'grandpa', 'teenboy']);
// role -> [pitch Hz, rate %]
const EDGE_ROLE_TUNE = { man: [0, 0], woman: [0, 0], boy: [14, 4], girl: [12, 4], child: [22, 8], grandpa: [-8, -10], grandma: [-5, -8], teenboy: [6, 2], teengirl: [6, 2] };
let EDGE_CLOCK_SKEW = 0; // seconds; corrected from the server Date header on 403

async function edgeSecMsGec() {
  let ticks = Math.floor(Date.now() / 1000 + EDGE_CLOCK_SKEW) + 11644473600;
  ticks -= ticks % 300;
  const data = new TextEncoder().encode(`${BigInt(ticks) * 10000000n}${EDGE_TOKEN}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function edgeEscapeXml(t) {
  return String(t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

async function edgeSynthChunk(chunk, voice, lang, pitchHz, ratePct, variant = 0) {
  const ver = variant % 2 === 0 ? EDGE_CHROMIUM : '130.0.2849.68', major = ver.split('.')[0];
  const sec = await edgeSecMsGec();
  const conn = crypto.randomUUID().replace(/-/g, '');
  const url = `${EDGE_WSS}?TrustedClientToken=${EDGE_TOKEN}&Sec-MS-GEC=${sec}&Sec-MS-GEC-Version=1-${ver}&ConnectionId=${conn}`;
  const resp = await fetch(url, {
    headers: {
      ...(variant % 2 === 0 ? { Cookie: `muid=${[...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase()};` } : {}),
      Upgrade: 'websocket',
      Pragma: 'no-cache',
      'Cache-Control': 'no-cache',
      Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36 Edg/${major}.0.0.0`,
      'Accept-Language': 'en-US,en;q=0.9'
    }
  });
  const ws = resp.webSocket;
  if (!ws) {
    const d = resp.headers.get('date');
    if (resp.status === 403 && d) { const t = Date.parse(d); if (t) EDGE_CLOCK_SKEW = (t - Date.now()) / 1000; }
    let body = ''; try { body = (await resp.text()).replace(/\s+/g, ' ').slice(0, 60); } catch (_) {}
    const e = new Error(`edge_ws_rejected_${resp.status} v${variant}${body ? ' ' + body : ''}${resp.headers.get('server') ? ' srv=' + resp.headers.get('server') : ''}`); e.status = resp.status; throw e;
  }
  ws.accept();
  return await new Promise((resolve, reject) => {
    const parts = [];
    let done = false;
    const finish = (err) => {
      if (done) return; done = true; clearTimeout(timer);
      try { ws.close(1000, 'done'); } catch (_) {}
      if (err) reject(err);
      else if (!parts.length) reject(new Error('edge_no_audio'));
      else resolve(parts);
    };
    const timer = setTimeout(() => finish(new Error('edge_timeout')), 30000);
    ws.addEventListener('error', () => finish(new Error('edge_ws_error')));
    ws.addEventListener('close', () => finish(null));
    ws.addEventListener('message', async (ev) => {
      try {
        let data = ev.data;
        if (typeof data === 'string') {
          if (/Path:turn\.end/.test(data)) finish(null);
          return;
        }
        if (data && typeof data.arrayBuffer === 'function') data = await data.arrayBuffer();
        const buf = new Uint8Array(data);
        if (buf.length < 2) return;
        const headLen = (buf[0] << 8) | buf[1];
        const head = new TextDecoder().decode(buf.subarray(2, 2 + headLen));
        if (/Path:audio/.test(head)) {
          const body = buf.subarray(2 + headLen);
          if (body.length) parts.push(body.slice());
        }
      } catch (e) { finish(e); }
    });
    const _d = new Date();
    const stamp = `${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][_d.getUTCDay()]} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][_d.getUTCMonth()]} ${String(_d.getUTCDate()).padStart(2,'0')} ${_d.getUTCFullYear()} ${_d.toISOString().slice(11,19)} GMT+0000 (Coordinated Universal Time)`;
    const reqId = crypto.randomUUID().replace(/-/g, '');
    ws.send(`X-Timestamp:${stamp}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
      `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n`);
    const sign = n => (n >= 0 ? '+' : '') + Math.round(n);
    ws.send(`X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${stamp}Z\r\nPath:ssml\r\n\r\n` +
      `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${lang}'><voice name='${voice}'>` +
      `<prosody pitch='${sign(pitchHz)}Hz' rate='${sign(ratePct)}%' volume='+0%'>${edgeEscapeXml(chunk)}</prosody></voice></speak>`);
  });
}

async function edgeTtsSynthesize(text, language, role, slot = 0, env = {}) {
  try {
    const v = EDGE_VOICES[language] || EDGE_VOICES.en;
    const base = ({ grandpa: 'grandpa', grandma: 'grandma', teenboy: 'teenboy', teengirl: 'teengirl' })[role] || role;
    const voice = EDGE_MALE_ROLES.has(base) ? v[1] : v[0];
    const [p0, r0] = EDGE_ROLE_TUNE[base] || [0, 0];
    // a second character of the same type shares the voice but gets a different pitch
    const pitch = p0 + (slot > 0 ? (slot % 2 ? 7 : -7) : 0);
    const chunks = splitTtsText(text, 1500);
    const audioParts = [];
    for (const chunk of chunks) {
      let lastErr = null, got = null;
      if (env.EDGE_TTS_PROXY_URL) {
        // Direct Worker -> Microsoft connections can be rejected (403), so a small
        // proxy running elsewhere (see edge-tts-proxy/) can do the Edge TTS call.
        for (let attempt = 0; attempt < 2 && !got; attempt++) {
          try {
            const pr = await fetch(String(env.EDGE_TTS_PROXY_URL).replace(/\/+$/, '') + '/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...(env.EDGE_TTS_PROXY_KEY ? { Authorization: `Bearer ${env.EDGE_TTS_PROXY_KEY}` } : {}) },
              body: JSON.stringify({ text: chunk, voice, pitch: Math.round(pitch), rate: Math.round(r0) }),
              signal: AbortSignal.timeout(70000)
            });
            if (!pr.ok) throw Object.assign(new Error(`edge_proxy_http_${pr.status}`), { status: pr.status });
            const buf = new Uint8Array(await pr.arrayBuffer());
            if (buf.length < 200) throw new Error('edge_proxy_empty_audio');
            got = [buf];
          } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 500)); }
        }
      } else {
        for (let attempt = 0; attempt < 3 && !got; attempt++) {
          try { got = await edgeSynthChunk(chunk, voice, v[2], pitch, r0, attempt); }
          catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 400 * (attempt + 1))); }
        }
      }
      if (!got) return { ok: false, status: lastErr?.status || 502, code: 'edge_tts_failed', detail: String(lastErr?.message || lastErr) };
      let total = 0; got.forEach(x => total += x.length);
      const merged = new Uint8Array(total); let o = 0; got.forEach(x => { merged.set(x, o); o += x.length; });
      audioParts.push(arrayBufferToBase64(merged.buffer));
    }
    return {
      ok: true,
      data: {
        audio: audioParts.length === 1 ? audioParts[0] : null,
        audioParts: audioParts.length > 1 ? audioParts : undefined,
        mime: 'audio/mpeg', fallback: false, provider: 'edge-tts', model: 'edge-neural', voice,
        chunks: audioParts.length, characters: text.length
      }
    };
  } catch (e) {
    return { ok: false, status: 503, code: 'edge_tts_exception', detail: String(e?.message || e) };
  }
}


// ================= Google Translate TTS (free, unofficial, single voice) =================
async function googleTranslateTts(text, language) {
  try {
    const lang = ({ fa: 'fa', ps: 'ps', en: 'en', ar: 'ar', tr: 'tr', ur: 'ur', hi: 'hi', ru: 'ru', es: 'es', fr: 'fr', de: 'de', id: 'id', uz: 'uz' })[language] || 'en';
    const chunks = splitTtsText(text, 180);
    if (chunks.length > 40) return { ok: false, status: 413, code: 'google_tts_too_long', detail: 'متن برای این مسیر بیش از حد بلند است.' };
    const parts = new Array(chunks.length);
    let failed = null, next = 0;
    const run = async () => {
      while (next < chunks.length && !failed) {
        const i = next++;
        let ok = false;
        for (let a = 0; a < 2 && !ok; a++) {
          const client = a === 0 ? 'tw-ob' : 'gtx';
          const r = await fetch(`https://translate.google.com/translate_tts?ie=UTF-8&client=${client}&tl=${lang}&total=1&idx=0&textlen=${chunks[i].length}&q=${encodeURIComponent(chunks[i])}`, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36', Referer: 'https://translate.google.com/' }
          });
          if (r.ok) { const buf = await r.arrayBuffer(); if (buf.byteLength > 200) { parts[i] = arrayBufferToBase64(buf); ok = true; } }
          else if (a === 1) failed = { status: r.status };
        }
        if (!ok && !failed) failed = { status: 502 };
      }
    };
    await Promise.all([run(), run(), run()]);
    if (failed || parts.some(x => !x)) return { ok: false, status: failed?.status || 502, code: 'google_tts_failed', detail: `HTTP ${failed?.status || 502}` };
    return { ok: true, data: { audio: parts.length === 1 ? parts[0] : null, audioParts: parts.length > 1 ? parts : undefined, mime: 'audio/mpeg', fallback: true, provider: 'google-tts', model: 'translate-tts', chunks: parts.length, characters: text.length } };
  } catch (e) { return { ok: false, status: 503, code: 'google_tts_exception', detail: String(e?.message || e) }; }
}

let CF_TTS_DEAD = false;
const OPENAI_VOICES = { man: 'onyx', grandpa: 'onyx', woman: 'nova', grandma: 'shimmer', boy: 'echo', teenboy: 'echo', girl: 'shimmer', teengirl: 'nova', child: 'shimmer' };
const OPENAI_SPEED = { man: 0.98, grandpa: 0.9, woman: 1, grandma: 0.94, boy: 1.05, teenboy: 1, girl: 1.06, teengirl: 1.02, child: 1.12 };
async function openAiTtsFallback(env, text, language, role, rawRole, emotion) {
  try {
    const langName = { fa: 'Persian (Farsi)', en: 'English', ar: 'Arabic', tr: 'Turkish', ur: 'Urdu', hi: 'Hindi', ps: 'Pashto', ru: 'Russian', es: 'Spanish', fr: 'French', de: 'German', id: 'Indonesian', uz: 'Uzbek' }[language] || 'the language of the text';
    const roleDesc = ({ man: 'a man', woman: 'a woman', boy: 'a boy', girl: 'a girl', child: 'a small child', grandpa: 'an elderly grandfather', grandma: 'an elderly grandmother', teenboy: 'a teenage boy', teengirl: 'a teenage girl' })[rawRole] || ({ man: 'a man', woman: 'a woman', boy: 'a boy', girl: 'a girl', child: 'a small child' })[role] || 'a narrator';
    const voice = OPENAI_VOICES[rawRole] || OPENAI_VOICES[role] || 'alloy', speed = OPENAI_SPEED[rawRole] || OPENAI_SPEED[role] || 1;
    const models = [env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts', 'tts-1'].filter((m, i, a) => a.indexOf(m) === i);
    let lastErr = null;
    for (const model of models) {
      const parts = [];
      let failed = false;
      for (const chunk of splitTtsText(text, 3500)) {
        const body = { model, voice, input: chunk, response_format: 'mp3', speed };
        if (model.startsWith('gpt-4o')) body.instructions = `Speak in ${langName}, naturally and expressively, as ${roleDesc} in a ${emotion || 'neutral'} mood. Clear pronunciation, conversational pace.`;
        const r = await fetch('https://api.openai.com/v1/audio/speech', { method: 'POST', headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (!r.ok) {
          const raw = await r.text().catch(() => ''); let code = '', msg = raw.slice(0, 140);
          try { const j = JSON.parse(raw); code = j?.error?.code || j?.error?.type || ''; msg = String(j?.error?.message || msg).slice(0, 120); } catch (_) {}
          lastErr = { status: r.status, detail: `[${code || 'error'}] ${msg}` }; failed = true; break;
        }
        parts.push(arrayBufferToBase64(await r.arrayBuffer()));
      }
      if (!failed && parts.length) return { ok: true, data: { audio: parts.length === 1 ? parts[0] : null, audioParts: parts.length > 1 ? parts : undefined, mime: 'audio/mpeg', fallback: true, provider: 'openai-tts', model, voice, chunks: parts.length, characters: text.length } };
      if (lastErr && [401, 402, 429].includes(lastErr.status)) break; // key/quota problem: another model will not help
    }
    return { ok: false, status: lastErr?.status || 502, code: 'openai_tts_http_error', detail: lastErr?.detail || 'OpenAI TTS failed' };
  } catch (e) { return { ok: false, status: 503, code: 'openai_tts_exception', detail: String(e?.message || e) }; }
}

async function geminiTtsFallback(apiKey, text, language, role = '') {
  try {
    const chunks = splitTtsText(text, 3500);
    const parts = [];
    for (const chunk of chunks) {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gemini-3.8-flash-lite-tts',
          input: [{
            type: 'user_input',
            content: [{
              type: 'text',
              text: chunk,
              annotations: [{ type: 'speech_metadata', style: role ? 'natural, expressive conversational dialogue spoken by a ' + role : 'warm, natural, clear, professional advertising narration' }]
            }]
          }],
          response_format: { type: 'audio', mime_type: 'audio/wav' },
          generation_config: { speech_config: [{ voice: GEMINI_ROLE_VOICES[role] || 'Kore' }] }
        })
      });
      if (!response.ok) return { ok: false, status: response.status, code: 'gemini_tts_http_error', detail: await safeGoogleError(response) };
      const data = await response.json();
      const audio = extractInteractionAudio(data);
      if (!audio) return { ok: false, status: 502, code: 'gemini_tts_audio_missing', detail: 'Gemini TTS پاسخ صوتی برنگرداند.' };
      parts.push(audio);
    }
    return {
      ok: true,
      data: {
        audio: parts.length === 1 ? parts[0] : null,
        audioParts: parts.length > 1 ? parts : undefined,
        mime: 'audio/wav', fallback: true, provider: 'gemini-tts', model: 'gemini-3.8-flash-lite-tts', chunks: parts.length, characters: text.length
      }
    };
  } catch (e) {
    return { ok: false, status: 503, code: 'gemini_tts_exception', detail: String(e?.message || e) };
  }
}

function extractInteractionAudio(data) {
  const direct = data?.output_audio?.data;
  if (direct) return direct;
  const steps = Array.isArray(data?.steps) ? data.steps : [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const content = Array.isArray(steps[i]?.content) ? steps[i].content : [];
    for (let j = content.length - 1; j >= 0; j--) {
      if (content[j]?.type === 'audio' && content[j]?.data) return content[j].data;
    }
  }
  return null;
}

async function openRouterTtsFallback(apiKey, text, language, role = '') {
  try {
    const chunks = splitTtsText(text, 3500);
    const parts = [];
    for (const chunk of chunks) {
      const response = await fetch('https://openrouter.ai/api/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg'
        },
        body: JSON.stringify({
          model: 'google/gemini-3.8-flash-lite-tts',
          input: chunk,
          voice: GEMINI_ROLE_VOICES[role] || 'Kore',
          response_format: 'mp3'
        })
      });
      if (!response.ok) {
        let detail = '';
        try { detail = JSON.stringify(await response.json()); } catch (_) { detail = await response.text().catch(() => ''); }
        return { ok: false, status: response.status, code: 'openrouter_tts_http_error', detail };
      }
      parts.push(arrayBufferToBase64(await response.arrayBuffer()));
    }
    return {
      ok: true,
      data: {
        audio: parts.length === 1 ? parts[0] : null,
        audioParts: parts.length > 1 ? parts : undefined,
        mime: 'audio/mpeg', fallback: true, provider: 'openrouter-tts', model: 'google/gemini-3.8-flash-lite-tts', chunks: parts.length, characters: text.length
      }
    };
  } catch (e) {
    return { ok: false, status: 503, code: 'openrouter_tts_exception', detail: String(e?.message || e) };
  }
}

async function cloudflareTtsFallback(ai, text, language) {
  try {
    const result = await ai.run('@cf/myshell-ai/melotts', { prompt: text, lang: language }, { returnRawResponse: true });
    if (result instanceof Response) {
      if (!result.ok) return { ok: false, status: result.status, code: 'cloudflare_tts_http_error', detail: await result.text().catch(() => '') };
      const mime = result.headers.get('content-type') || 'audio/mpeg';
      return { ok: true, data: { audio: arrayBufferToBase64(await result.arrayBuffer()), mime, fallback: true, provider: 'cloudflare-tts', model: '@cf/myshell-ai/melotts', chunks: 1, characters: text.length } };
    }
    const data = result?.audio || result?.result?.audio;
    if (data) return { ok: true, data: { audio: typeof data === 'string' ? data : arrayBufferToBase64(data), mime: 'audio/mpeg', fallback: true, provider: 'cloudflare-tts', model: '@cf/myshell-ai/melotts', chunks: 1, characters: text.length } };
    return { ok: false, status: 502, code: 'cloudflare_tts_audio_missing', detail: 'Cloudflare Workers AI پاسخ صوتی برنگرداند.' };
  } catch (e) {
    return { ok: false, status: 503, code: 'cloudflare_tts_exception', detail: String(e?.message || e) };
  }
}

async function elevenLabsTTSWithRetry(apiKey, voice, model, text, language, role = '', fmt = 'mp3') {
  let last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await elevenLabsTTS(apiKey, voice, model, text, language, role, fmt);
    if (result.ok) return result;
    last = result;
    if (![408, 429, 500, 502, 503, 504].includes(result.status) || attempt === 1) break;
    await new Promise(resolve => setTimeout(resolve, 700 * (attempt + 1)));
  }
  return last;
}

function normalizeTtsText(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitTtsText(text, maxChars = 8500) {
  const clean = normalizeTtsText(text);
  if (clean.length <= maxChars) return [clean];
  const sentences = clean.match(/[^.!?؟؛。！？]+[.!?؟؛。！？]+|[^.!?؟؛。！？]+$/gu) || [clean];
  const chunks = [];
  let current = '';
  for (const sentence of sentences) {
    const part = sentence.trim();
    if (!part) continue;
    if ((current + ' ' + part).trim().length <= maxChars) {
      current = (current + ' ' + part).trim();
      continue;
    }
    if (current) chunks.push(current);
    if (part.length <= maxChars) {
      current = part;
    } else {
      const words = part.split(/\s+/);
      current = '';
      for (const word of words) {
        if ((current + ' ' + word).trim().length <= maxChars) current = (current + ' ' + word).trim();
        else { if (current) chunks.push(current); current = word; }
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.filter(Boolean);
}

const ROLE_VOICE_SETTINGS = {
  man: { stability: 0.46, similarity_boost: 0.85, style: 0.34 },
  woman: { stability: 0.4, similarity_boost: 0.84, style: 0.42 },
  boy: { stability: 0.32, similarity_boost: 0.8, style: 0.5 },
  girl: { stability: 0.3, similarity_boost: 0.8, style: 0.52 },
  child: { stability: 0.26, similarity_boost: 0.78, style: 0.58 }
};
async function elevenLabsTTS(apiKey, voice, model, text, language, role = '', fmt = 'mp3') {
  try {
    const languageCode = { en:"en", ar:"ar", tr:"tr", ur:"ur", hi:"hi", fa:"fa", ps:"ps", ru:"ru", es:"es", fr:"fr", de:"de", id:"id", uz:"uz" }[language] || null;
    const body = {
      text,
      model_id: model,
      voice_settings: { ...(ROLE_VOICE_SETTINGS[role] || { stability: 0.36, similarity_boost: 0.82, style: 0.42 }), use_speaker_boost: true }
    };
    // language_code is supported by v3; multilingual_v2 ignores it.
    if (languageCode && model !== 'eleven_multilingual_v2') body.language_code = languageCode;
    if (model === 'eleven_flash_v2_5') body.apply_text_normalization = 'auto';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 22000);
    let r;
    try {
      r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=${fmt === 'pcm' ? 'pcm_24000' : 'mp3_44100_128'}`, {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          'Accept': fmt === 'pcm' ? 'application/octet-stream' : 'audio/mpeg'
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }

    if (r.ok) return { ok: true, audio: arrayBufferToBase64(await r.arrayBuffer()) };

    let detail = null;
    try { detail = await r.json(); } catch (_) {}
    const d = detail?.detail || {};
    return {
      ok: false,
      status: r.status,
      code: d?.code || d?.status || `http_${r.status}`,
      message: d?.message || (typeof d === 'string' ? d : `ElevenLabs returned HTTP ${r.status}.`),
      requestId: r.headers.get('request-id') || null
    };
  } catch (e) {
    const timedOut = e?.name === 'AbortError';
    return {
      ok: false,
      status: 504,
      code: timedOut ? 'elevenlabs_timeout' : 'elevenlabs_network_error',
      message: timedOut ? 'ElevenLabs پاسخ را در زمان مجاز برنگرداند.' : String(e?.message || e)
    };
  }
}

function looksLikeMetaScript(text) {
  const s = String(text || '').toLowerCase();
  const markers = [
    'we need to produce', 'must be about', 'target video duration', 'target spoken length',
    'only spoken script', 'return only', 'voice-over script in natural', 'word count',
    'do not include titles', 'as an ai', 'as an assistant'
  ];
  const hits = markers.filter(x => s.includes(x)).length;
  return hits >= 2 || /\b\d+\s*words?\b/i.test(s) && /must|target|script/i.test(s);
}

function normalizeScript(text, targetWords) {
  let clean = sanitizeSpoken(String(text || '')
    .replace(/^\s*(title|script|voice[- ]?over|سناریو|متن|گویندگی)\s*[:：-]\s*/i, ''))
    .replace(/\s+/g, ' ')
    .trim();
  const maxWords = Math.min(900, Math.max(45, Math.ceil(Number(targetWords || 35) * 1.35)));
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return clean;
  const shortened = words.slice(0, maxWords).join(' ');
  const lastStop = Math.max(shortened.lastIndexOf('.'), shortened.lastIndexOf('؟'), shortened.lastIndexOf('!'), shortened.lastIndexOf('؛'), shortened.lastIndexOf('،'));
  if (lastStop > shortened.length * 0.72) return shortened.slice(0, lastStop + 1).trim();
  return shortened.trim() + '...';
}

function wordCount(text) {
  return String(text || "").trim().split(/\s+/).filter(Boolean).length;
}

function arrayBufferToBase64(buf) {
  let s = "", a = new Uint8Array(buf), chunk = 0x8000;
  for (let i = 0; i < a.length; i += chunk) s += String.fromCharCode(...a.subarray(i, i + chunk));
  return btoa(s);
}

function fallback(b) {
  // Last-resort text: ONLY the user's own words, cleaned. No generic ad filler, no brand label.
  const custom = String(b.customScript || "").trim();
  if ((b.scriptMode === "manual" || b.scriptMode === "hybrid") && custom) return sanitizeSpoken(custom);
  let t = sanitizeSpoken(b.description || "");
  if (!t) return "";
  if (b.language !== "en") t = t.replace(/,/g, "،");
  if (!/[.!?؟]$/.test(t)) t += ".";
  return t;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json;charset=UTF-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*"
    }
  });
}


// ---------------------------------------------------------------------------
// Storyboard + image generation for the "text to animated video" mode
// ---------------------------------------------------------------------------
function textJobs(env, request, prompt, maxTokens) {
  const jobs = [];
  if (env.GEMINI_API_KEY) jobs.push(geminiTextWork(env.GEMINI_API_KEY, prompt, maxTokens).then(result => ({ provider: "gemini", result })));
  if (env.GROQ_API_KEY) jobs.push(groqTextWork(env.GROQ_API_KEY, prompt, maxTokens).then(result => ({ provider: "groq", result })));
  if (env.OPENROUTER_API_KEY) jobs.push(openRouterScript(env.OPENROUTER_API_KEY, prompt, request, maxTokens).then(result => ({ provider: "openrouter", result })));
  if (env.AI) jobs.push(cloudflareTextWork(env.AI, prompt, Math.min(maxTokens, 2000)).then(result => ({ provider: "cloudflare-ai", result })));
  return jobs;
}

async function storyboard(request, env) {
  try {
    const b = await request.json();
    const script = sanitizeSpoken(b.script);
    if (!script) return json({ ok: false, error: "script_required" }, 400);
    const languageNames = { en:"English", ar:"Arabic", tr:"Turkish", ur:"Urdu", hi:"Hindi", fa:"Persian", ps:"Pashto", ru:"Russian", es:"Spanish", fr:"French", de:"German", id:"Indonesian", uz:"Uzbek" };
    const lang = languageNames[b.language] || "Persian";
    const styles = {
      neon: "dark cinematic neon, glowing accents",
      aurora: "soft flowing aurora gradients, premium glassy 3D",
      clean: "bright minimal clean illustration, soft pastel",
      pop: "bold colorful flat cartoon, playful"
    };
    const styleDesc = styles[b.style] || styles.neon;
    const words = script.split(/\s+/).filter(Boolean).length;
    const sceneCount = Math.max(2, Math.min(14, Math.round(words / 14)));
    const prompt = `You are an art director and motion-graphics storyboard artist. Build a storyboard for an animated video whose narration is the script below.

RULES
- Split the narration into about ${sceneCount} consecutive scenes. Each scene's "text" is an exact slice of the narration (split only at sentence or clause boundaries). Together the scenes must cover the whole narration in order, with nothing added or removed.
- Do not invent facts. "headline" is a 2-5 word on-screen caption taken from that scene's own words, in ${lang}.
- "icon" is ONE emoji that matches the scene's meaning.
- "layout" is one of: hero, split, stat, list, quote, orbit. Use "stat" only if the scene text has a number. Use "list" only if the text has 2-3 separate points, and then fill "points" with short phrases (max 6 words, from the text).
- "motion" is one of: zoom, pan, float, orbit. "transition" is one of: fade, slide, zoom, wipe.
- "imagePrompt" is an English description of a visual that illustrates the scene (concrete objects/people/place). Visual style: ${styleDesc}. Never ask for text, letters, logos or watermarks inside the image.
- "palette" is 3 hex colors that fit the mood.
Return ONLY valid JSON, no markdown:
{"palette":["#rrggbb","#rrggbb","#rrggbb"],"scenes":[{"text":"","headline":"","icon":"","layout":"hero","points":[],"motion":"zoom","transition":"fade","imagePrompt":""}]}

Narration (${lang}):
${script}`;

    const jobs = textJobs(env, request, prompt, 3000).map(j => j.then(r => {
      const parsed = tryParseJson(r.result);
      if (!parsed || !Array.isArray(parsed.scenes) || !parsed.scenes.length) throw new Error(`${r.provider} returned no usable storyboard`);
      return { provider: r.provider, storyboard: parsed };
    }));
    if (!jobs.length) return json({ ok: false, error: "no_ai_provider_configured" }, 503);
    const winner = await Promise.any(jobs);
    return json({ ok: true, provider: winner.provider, storyboard: winner.storyboard });
  } catch (e) {
    return json({ ok: false, error: "storyboard_failed", detail: String(e?.errors?.[0]?.message || e?.message || e) }, 502);
  }
}

async function generateImage(request, env) {
  const errors = [];
  try {
    const b = await request.json();
    const prompt = String(b.prompt || "").replace(/\s+/g, " ").trim().slice(0, 900);
    if (!prompt) return json({ ok: false, error: "prompt_required" }, 400);
    const full = `${prompt}. High quality, detailed, no text, no letters, no logos, no watermark.`;

    if (env.AI) {
      try {
        const out = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", { prompt: full, steps: 4 });
        if (out?.image) return json({ ok: true, provider: "cloudflare-flux", image: out.image, mime: "image/jpeg" });
        errors.push({ provider: "cloudflare-flux", detail: "empty image" });
      } catch (e) { errors.push({ provider: "cloudflare-flux", detail: String(e?.message || e) }); }
    }
    if (env.GEMINI_API_KEY) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);
      try {
        const model = env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "x-goog-api-key": env.GEMINI_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: full + (b.aspect ? ` Aspect ratio ${b.aspect}.` : "") }] }], generationConfig: { responseModalities: ["TEXT", "IMAGE"] } }),
          signal: controller.signal
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error?.message || `Gemini image HTTP ${r.status}`);
        const part = (j?.candidates?.[0]?.content?.parts || []).find(p => p?.inlineData?.data);
        if (part) return json({ ok: true, provider: "gemini-image", image: part.inlineData.data, mime: part.inlineData.mimeType || "image/png" });
        errors.push({ provider: "gemini-image", detail: "no image part in response" });
      } catch (e) {
        errors.push({ provider: "gemini-image", detail: e?.name === "AbortError" ? "timeout" : String(e?.message || e) });
      } finally { clearTimeout(timer); }
    }
    return json({ ok: false, error: errors.length ? "image_generation_failed" : "no_image_provider", providers: errors }, errors.length ? 502 : 503);
  } catch (e) {
    return json({ ok: false, error: "image_server_error", detail: String(e?.message || e), providers: errors }, 500);
  }
}


// ---------------------------------------------------------------------------
// Animated story: characters, dialogue and one voice per character
// ---------------------------------------------------------------------------
// Default ElevenLabs PREMADE voices per role (free plans cannot use library voices through the API). Override any of them with the secrets
// ELEVENLABS_VOICE_MAN / _WOMAN / _BOY / _GIRL / _CHILD (e.g. to use a real child voice).
const ROLE_VOICES = {
  man: "nPczCjzI2devNBz1zQrb",    // Brian (premade)
  woman: "EXAVITQu4vr4xnSDxMzW",  // Sarah (premade)
  boy: "TX3LPaxmHKxFdv7VOQHJ",    // Liam (premade)
  girl: "cgSgspJ2msm6clMCkdW9",   // Jessica (premade)
  child: "pFZP5JQG7iQjIQuC4Bku"   // Lily (premade; the browser raises the pitch a little)
};
const ROLE_VOICE_ENV = { man: "ELEVENLABS_VOICE_MAN", woman: "ELEVENLABS_VOICE_WOMAN", boy: "ELEVENLABS_VOICE_BOY", girl: "ELEVENLABS_VOICE_GIRL", child: "ELEVENLABS_VOICE_CHILD" };
const GEMINI_ROLE_VOICES = { man: "Charon", woman: "Kore", boy: "Puck", girl: "Leda", child: "Zephyr" };

async function storyScript(request, env) {
  try {
    const b = await request.json();
    const scenario = sanitizeSpoken(b.scenario);
    if (!scenario) return json({ ok: false, error: "scenario_required" }, 400);
    const languageNames = { en:"English", ar:"Arabic", tr:"Turkish", ur:"Urdu", hi:"Hindi", fa:"Persian", ps:"Pashto", ru:"Russian", es:"Spanish", fr:"French", de:"German", id:"Indonesian", uz:"Uzbek" };
    const lang = languageNames[b.language] || "Persian";
    const minLines = Math.max(4, Math.min(30, Number(b.minLines) || 6));
    const maxLines = Math.max(minLines, Math.min(40, Number(b.maxLines) || 12));
    const prompt = `You are a screenwriter for short animated social-media videos. Turn the user's scenario into a short animated dialogue between characters.

RULES
1. The scenario is the ONLY source of content. Keep every point it makes. Do NOT add new facts, features, prices, claims, products or links. You may write natural conversational wording and short reactions (for example "really?" or "thank you!"), but never new information.
2. Characters: use the characters the scenario mentions. Allowed types: girl, boy, man, woman, child. For an elderly character (grandfather/grandmother) use type man or woman with \"age\":\"old\"; for a teenager use type boy or girl with \"age\":\"teen\". For an elderly character (grandfather/grandmother) use type man or woman with \"age\":\"old\"; for a teenager use type boy or girl with \"age\":\"teen\". If it mentions only one, you may add one natural helper. Maximum 4 characters. Each gets a short "id" (like girl1), a "type", and optional hex colors "outfit" and "hair".
3. Every line is ONE character speaking: 3 to 16 words, natural spoken ${lang} (colloquial but polite), no emojis, no stage directions, no speaker-name prefix, no brackets.
4. If the scenario names an app, website or brand, write it exactly as intended (fix capitalisation, e.g. VidPik) and put it in "appName"; otherwise "appName" is "". Mark the lines that introduce or explain it with "show":"app"; all other lines "show":"none".
5. "emotion" per line is one of: neutral, happy, sad, surprised, thinking, worried, excited.
6. Use 1 to 3 scenes. "setting" is one of: room, street, park, cafe, office, mall (default room). Within a scene, list the lines in speaking order.
7. Total number of lines: between ${minLines} and ${maxLines}.
8. "cta" is a very short call-to-action phrase ONLY if the scenario implies one (for example to use or download the app); otherwise "".
Return ONLY valid JSON, no markdown, in exactly this shape:
{"title":"","appName":"","cta":"","characters":[{"id":"girl1","type":"girl","outfit":"#e85d9a","hair":"#2b1b14"}],"scenes":[{"setting":"room","lines":[{"who":"girl1","text":"","emotion":"neutral","show":"none"}]}]}

Scenario (${lang}):
${scenario}`;
    const jobs = textJobs(env, request, prompt, 3500).map(j => j.then(r => {
      const parsed = tryParseJson(r.result);
      if (!parsed || !Array.isArray(parsed.characters) || !Array.isArray(parsed.scenes) || !parsed.scenes.length) throw new Error(`${r.provider} returned no usable story`);
      return { provider: r.provider, story: parsed };
    }));
    if (!jobs.length) return json({ ok: false, error: "no_ai_provider_configured" }, 503);
    const winner = await Promise.any(jobs);
    return json({ ok: true, provider: winner.provider, story: winner.story });
  } catch (e) {
    return json({ ok: false, error: "story_failed", detail: String(e?.errors?.[0]?.message || e?.message || e) }, 502);
  }
}


// Voice candidates for a character role, always of the matching gender.
// Order: the configured/default voice, voices of this account with the right gender label, then known premade voices.
const FEMALE_VOICES = ["EXAVITQu4vr4xnSDxMzW", "cgSgspJ2msm6clMCkdW9", "FGY2WhTYpPnrIDTdsKH5", "Xb7hH8MSUJpSbSDYk0k2", "XrExE9yKIg1WjnnlVkGX", "pFZP5JQG7iQjIQuC4Bku", "XB0fDUnXU5powFXDhCwa", "9BWtsMINqrJLrRacOk9x"];
const MALE_VOICES = ["nPczCjzI2devNBz1zQrb", "JBFqnCBsd6RMkjVDRZzb", "onwK4e9ZLuTAKqWW03F9", "CwhRBWXzGAHq8TQ4Fs17", "IKne3meq5aSn9XLyUdCD", "cjVigY5qzO86Huf0OWal", "TX3LPaxmHKxFdv7VOQHJ", "bIHbv24MWmeRgasZH58o"];
let accountVoiceCache = { at: 0, voices: [] };

async function roleVoiceCandidates(env, role, first) {
  const female = role === "girl" || role === "woman" || role === "child";
  const young = role === "girl" || role === "boy" || role === "child";
  let found = [];
  try {
    if (Date.now() - accountVoiceCache.at > 600000) {
      const r = await fetch("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": env.ELEVENLABS_API_KEY } });
      if (r.ok) accountVoiceCache = { at: Date.now(), voices: (await r.json())?.voices || [] };
      else accountVoiceCache = { at: Date.now() - 540000, voices: [] };
    }
    found = accountVoiceCache.voices
      .filter(v => String(v?.labels?.gender || "").toLowerCase() === (female ? "female" : "male"))
      .sort((a, b) => (b.category === "premade") - (a.category === "premade") || (young ? (String(b?.labels?.age) === "young") - (String(a?.labels?.age) === "young") : 0))
      .slice(0, 4).map(v => v.voice_id);
  } catch (_) {}
  return [...new Set([first, ...found, ...(female ? FEMALE_VOICES : MALE_VOICES)].filter(Boolean))];
}

// 401/403 (bad key, missing permission) stop everything. A 402 about a library voice only skips that voice.
function isFatalElevenError(e) {
  if (!e) return false;
  if (e.status === 401 || e.status === 403) return true;
  if (e.status === 402) return !/library|voice/i.test(String(e.message || e.detail || ''));
  return false;
}
