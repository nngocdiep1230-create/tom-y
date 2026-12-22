// Máy chủ trung gian: giữ khóa Gemini ở phía máy chủ, trình duyệt không bao giờ thấy khóa.
export const config = { maxDuration: 30 };

const BASE = "https://generativelanguage.googleapis.com/v1beta";
const RETRY = [429, 500, 503, 504];
let cachedModels = null;

// Hỏi Google xem khóa này dùng được những mô hình nào, rồi chọn các bản "flash".
async function discoverModels() {
  if (cachedModels) return cachedModels;
  try {
    const r = await fetch(`${BASE}/models?pageSize=200`, {
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY },
      signal: AbortSignal.timeout(5000)
    });
    const d = await r.json();
    cachedModels = (d.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m) => m.name.replace("models/", ""))
      .filter((n) => /flash/.test(n) && !/image|tts|live|audio|embed|robotics|computer|native|omni|preview|exp|thinking/.test(n))
      .sort()
      .reverse();
  } catch (e) {
    console.error("Không lấy được danh sách mô hình:", e.message);
    cachedModels = [];
  }
  return cachedModels;
}

async function callGemini(model, prompt) {
  const r = await fetch(`${BASE}/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    signal: AbortSignal.timeout(8000)
  });
  return { ok: r.ok, status: r.status, data: await r.json() };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { prompt } = req.body || {};
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 30000) {
    return res.status(400).json({ error: "Nội dung không hợp lệ hoặc quá dài" });
  }

  // Thứ tự thử: mô hình bạn đặt trong GEMINI_MODEL (nếu có), rồi các mô hình flash tự dò được.
  const discovered = await discoverModels();
  const models = [...new Set([process.env.GEMINI_MODEL, ...discovered.slice(0, 4)].filter(Boolean))].slice(0, 3);
  let last = null;

  for (const model of models) {
    try {
      const out = await callGemini(model, prompt);
      if (out.ok) {
        const parts = out.data?.candidates?.[0]?.content?.parts || [];
        return res.status(200).json({ text: parts.map((p) => p.text || "").join("") });
      }
      last = out;
      console.error(`Gemini ${model} lỗi ${out.status}:`, JSON.stringify(out.data));
    } catch (e) {
      console.error(`Gemini ${model} không phản hồi:`, e.message);
    }
  }

  const busy = !last || RETRY.includes(last.status);
  res.status(busy ? 503 : 502).json({
    error: busy ? "AI đang quá tải, hãy thử lại sau ít phút" : "Dịch vụ AI đang lỗi, hãy thử lại sau"
  });
}
