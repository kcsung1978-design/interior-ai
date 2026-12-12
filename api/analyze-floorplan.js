export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

  const { imageBase64, mimeType = 'image/jpeg' } = req.body || {};
  if (!imageBase64) return res.status(400).json({ error: 'imageBase64 is required' });

  const prompt = `당신은 한국 아파트 평면도 전문 분석 AI입니다. 첨부된 아파트 평면도 이미지를 꼼꼼히 읽고 아래 순수 JSON 형식으로만 응답하세요.

주의사항:
0. 모바일 캡처(상단 상태바/하단 브라우저 버튼 등)가 포함되어 있어도 주변 UI는 무시하고 중앙 평면도 내부만 판독하세요.
1. 도면 위에 적힌 '침실', '안방', '작은방', '알파룸', '서재' 글자를 위·아래·좌·우 하나씩 빠짐없이 세어 rooms에 정확한 개수를 넣으세요. (거실, 주방/식당, 드레스룸, 다용도실, 현관, 발코니, 실외기실, 대피공간은 방 개수에서 제외)
2. 도면 위에 적힌 '욕실', '화장실' 개수를 세어 baths에 넣으세요.
3. 전면(거실 방향)에 방+거실이 나란히 몇 칸 배치되어 있는지로 bayType("3bay", "4bay", "tower")을 판별하세요.

{
  "bayType": "3bay" 또는 "4bay" 또는 "tower",
  "estimatedPyeong": 공급평형 추정 정수 (예: 24, 32, 34, 42 중 가장 가까운 숫자 또는 실제 평형),
  "rooms": 침실(방) 개수 정수,
  "baths": 욕실 개수 정수,
  "sashCount": 외부·내부 샷시 창호 개소 추정 정수 (보통 5~9),
  "balconyZones": ["거실", "안방", "작은방1", "작은방2", "주방·다용도실" 중 도면상 발코니가 있는 구역만 배열로],
  "hasDressRoom": true 또는 false,
  "summary": "도면 구조 한 줄 한국어 요약 (예: 4Bay 판상형 · 방4·욕실2·드레스룸·다용도실)"
}`;

  try {
    const gRes = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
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
