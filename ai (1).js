// Máy chủ trung gian: giữ khóa Gemini ở phía máy chủ, trình duyệt không bao giờ thấy khóa.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { prompt } = req.body || {};
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 30000) {
    return res.status(400).json({ error: "Nội dung không hợp lệ hoặc quá dài" });
  }

  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY
        },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      }
    );
    const d = await r.json();
    if (!r.ok) {
      console.error("Gemini error:", JSON.stringify(d));
      return res.status(502).json({ error: "Dịch vụ AI đang lỗi, hãy thử lại sau" });
    }
    const parts = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
    res.status(200).json({ text: parts.map(p => p.text || "").join("") });
  } catch (e) {
    res.status(500).json({ error: "Không gọi được dịch vụ AI" });
  }
}
