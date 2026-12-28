export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const { imageBase64, mimeType = 'image/jpeg' } = body;
  if (!imageBase64) return res.status(400).json({ error: 'imageBase64 is required' });

  const prompt = `당신은 한국 아파트 평면도 전문 분석 AI입니다. 첨부된 아파트 평면도 이미지를 꼼꼼히 읽고 아래 순수 JSON 형식으로만 응답하세요.

핵심 판독 규칙 (오차 금지):
0. 모바일 캡처(상단 상태바/하단 버튼)나 네이버 워터마크는 무시하고 중앙 평면도 내부만 정확히 판독하세요.
1. 방(rooms) 개수: 도면 안에서 실제로 '침실', '안방', '작은방', '알파룸', '서재'로 표시된 독립된 방만 하나씩 세세요.
   - 절대 포함 금지: 거실, 주방/식당, 발코니, 드레스룸, 파우더룸, 팬트리, 다용도실, 현관, 실외기실, 대피공간, 복도.
   - 예: 안방(침실1) + 침실2 + 침실3 = rooms: 3.
2. 욕실(baths) 개수: 도면 안의 '욕실', '화장실', '부부욕실', '공용욕실' 개수를 정확히 세세요. (보통 1 또는 2)
3. 베이(bayType) 판별:
   - 전면 발코니(남향/거실 창 방향)를 따라 가로로 배치된 공간(침실+거실) 개수를 세세요.
   - 전면 3칸(예: 침실-거실-침실) = "3bay"
   - 전면 4칸(예: 침실-거실-침실-침실) = "4bay"
   - L자/양면창 타워형 구조 = "tower"
4. 평형(estimatedPyeong): 도면에 전용면적(예: 84㎡→34평, 59㎡→24평, 114㎡→42평)이나 평형이 적혀 있으면 그대로 변환하고, 없으면 방/욕실/구조 기준으로 가장 근접한 한국 표준 평형(24, 32, 34, 42, 48 등) 정수로 추정하세요. 주상복합처럼 전용률이 낮은 도면은 반드시 summary 끝에 "(추정 평형 · 직접 수정 가능)" 문구를 덧붙이세요.

반드시 아래 JSON 형식만 출력하세요:
{
  "bayType": "3bay" 또는 "4bay" 또는 "tower",
  "estimatedPyeong": 공급평형 정수,
  "rooms": 침실(방) 개수 정수,
  "baths": 욕실 개수 정수,
  "sashCount": 외부·내부 샷시 창호 개소 추정 정수 (보통 5~9),
  "balconyZones": ["거실", "안방", "작은방1", "작은방2", "주방·다용도실" 중 도면상 발코니가 있는 구역만 배열로],
  "hasDressRoom": true 또는 false,
  "summary": "도면 구조 한 줄 한국어 요약 (예: 3Bay 판상형 · 34평 · 방3·욕실2)"
}`;

  const models = ['gemini-helium', 'gemini-2.5-flash', 'gemini-3.5-flash-lite'];
  let lastError = null;

  for (const model of models) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 22000);
      const gRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          signal: controller.signal,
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
            generationConfig: model === 'gemini-helium'
              ? { responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'LOW' } }
              : { temperature: 0.1, responseMimeType: 'application/json' }
          })
        }
      );
      clearTimeout(timer);
      const gJson = await gRes.json();
      if (!gRes.ok) {
        lastError = gJson?.error?.message || JSON.stringify(gJson);
        console.error(`Floorplan analyze (${model}) error:`, lastError);
        continue;
      }

      const parts = gJson?.candidates?.[0]?.content?.parts || [];
      const raw = parts.filter(p => p && !p.thought && typeof p.text === 'string').map(p => p.text).join('\n').trim();
      const cleaned = raw.replace(/```json|```/g, '').trim();
      const m = cleaned.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(m ? m[0] : cleaned);
      return res.status(200).json(parsed);
    } catch (err) {
      if (typeof timer !== 'undefined') clearTimeout(timer);
      lastError = err?.message || String(err);
      console.error(`Floorplan analyze (${model}) exception:`, lastError);
    }
  }

  return res.status(502).json({ error: '도면 분석 API 오류', detail: lastError || 'unknown error' });
}
