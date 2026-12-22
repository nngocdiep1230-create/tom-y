// Máy chủ trung gian: giữ khóa Gemini ở phía máy chủ, trình duyệt không bao giờ thấy khóa.
export const config = { maxDuration: 30 };

const RETRY = [429, 500, 503, 504];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callGemini(model, prompt) {
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY
      },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      signal: AbortSignal.timeout(10000)
    }
  );
  const d = await r.json();
  return { ok: r.ok, status: r.status, data: d };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { prompt } = req.body || {};
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 30000) {
    return res.status(400).json({ error: "Nội dung không hợp lệ hoặc quá dài" });
  }

  // Thử mô hình chính, nếu quá tải thì thử lại một lần rồi chuyển sang mô hình dự phòng.
  const models = [
    process.env.GEMINI_MODEL || "gemini-3.8-flash",
    process.env.GEMINI_FALLBACK_MODEL || "gemini-2.5-flash"
  ];
  let last = null;

  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const out = await callGemini(model, prompt);
        if (out.ok) {
          const parts = out.data?.candidates?.[0]?.content?.parts || [];
          return res.status(200).json({ text: parts.map((p) => p.text || "").join("") });
        }
        last = out;
        console.error(`Gemini ${model} lỗi ${out.status}:`, JSON.stringify(out.data));
        if (!RETRY.includes(out.status)) break;
      } catch (e) {
        console.error(`Gemini ${model} không phản hồi:`, e.message);
      }
      await sleep(800);
    }
  }

  const busy = last && RETRY.includes(last.status);
  res.status(busy ? 503 : 502).json({
    error: busy ? "AI đang quá tải, hãy thử lại sau ít phút" : "Dịch vụ AI đang lỗi, hãy thử lại sau"
  });
}
