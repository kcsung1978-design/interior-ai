export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

  const { imageBase64, mimeType = 'image/jpeg' } = req.body || {};
  if (!imageBase64) return res.status(400).json({ error: 'imageBase64 is required' });

  const prompt = `당신은 한국 아파트 평면도 전문 분석 AI입니다. 첨부된 아파트 평면도 이미지를 꼼꼼히 분석해서 아래 순수 JSON 형식으로만 응답하세요.

{
  "bayType": "3bay" 또는 "4bay" 또는 "tower",
  "estimatedPyeong": 공급평형 추정 정수 (예: 24, 32, 34, 42 중 가장 가까운 숫자 또는 실제 평형),
  "rooms": 침실(방) 개수 정수 (거실 제외, 알파룸 포함 여부 반영),
  "baths": 욕실 개수 정수,
  "sashCount": 외부·내부 샷시 창호 개소 추정 정수 (보통 5~9),
  "balconyZones": ["거실", "안방", "작은방1", "작은방2", "주방·다용도실" 중 도면상 발코니가 있는 구역만 배열로],
  "hasDressRoom": true 또는 false,
  "summary": "도면 구조 한 줄 한국어 요약 (예: 4Bay 판상형 · 방3·욕실2·드레스룸·발코니3개소)"
}`;

  try {
    const gRes = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inlineData: { mimeType, data: imageBase64 } }
              ]
            }
          ],
          generationConfig: { responseMimeType: 'application/json' }
        })
      }
    );
    const gJson = await gRes.json();
    if (!gRes.ok) {
      console.error('Floorplan analyze Gemini error:', JSON.stringify(gJson));
      return res.status(502).json({ error: '도면 분석 API 오류', detail: gJson?.error?.message || gJson });
    }

    const raw = gJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());
    return res.status(200).json(parsed);
  } catch (err) {
    console.error('Floorplan analyze error:', err);
    return res.status(500).json({ error: '도면 분석에 실패했습니다.', detail: String(err) });
  }
}
