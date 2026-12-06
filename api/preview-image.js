export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

  const {
    room = 'living',
    style = 'modern_white',
    pyeong = 34,
    bayType = '4bay',
    floorName = '친환경 강마루',
    wallName = '친환경 실크',
    woodSpecs = '',
    lighting = 'LED 매입등·간접조명',
    designTags = [],
    customDesign = '',
    floorplanBase64 = '',
    floorplanMimeType = 'image/jpeg'
  } = req.body || {};

  const roomMap = {
    living: 'spacious Korean apartment living room with large balcony window',
    kitchen: 'modern Korean apartment kitchen with island counter and built-in cabinets',
    bedroom: 'cozy Korean apartment master bedroom with built-in wardrobe',
    bath: 'clean modern Korean apartment bathroom with porcelain tiles and glass shower partition'
  };
  const styleMap = {
    modern_white: 'bright modern white minimalism, clean lines, indirect cove ceiling lighting',
    natural_wood: 'natural oak wood and warm white Korean Japandi interior, warm sunlight',
    minimal_gray: 'sleek minimal light-gray and matte charcoal architectural interior',
    warm_beige: 'warm beige hotel-style luxury apartment interior, soft recessed lighting'
  };

  const designDetails = [
    ...(Array.isArray(designTags) ? designTags : []),
    customDesign
  ].filter(Boolean).join(', ');

  const prompt = `Photorealistic interior architecture photograph of a newly remodeled ${pyeong}-pyeong (${bayType}) South Korean apartment ${roomMap[room] || roomMap.living}. Style: ${styleMap[style] || styleMap.modern_white}. Flooring: ${floorName}. Walls: ${wallName}. Lighting: ${lighting}. ${woodSpecs ? `Woodwork: ${woodSpecs}.` : ''} ${designDetails ? `Requested design features: ${designDetails}.` : ''} ${floorplanBase64 ? 'Match the spatial proportions, window orientation, and room flow shown in the attached floorplan reference.' : ''} Shot on 24mm wide-angle architectural lens, natural daylight, crisp 8k interior magazine photography, no text or watermarks.`;

  const parts = [{ text: prompt }];
  if (floorplanBase64) {
    parts.push({ inlineData: { mimeType: floorplanMimeType, data: floorplanBase64 } });
  }

  const models = ['gemini-3.1-flash-image-preview', 'gemini-2.5-flash-image'];
  let lastErr = null;

  for (const model of models) {
    try {
      const gRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { responseModalities: ['IMAGE', 'TEXT'] }
          })
        }
      );
      const gJson = await gRes.json();
      if (!gRes.ok) {
        lastErr = gJson?.error?.message || JSON.stringify(gJson);
        console.error(`Image model ${model} error:`, lastErr);
        continue;
      }

      const resParts = gJson?.candidates?.[0]?.content?.parts || [];
      const imgPart = resParts.find(p => p.inlineData && p.inlineData.data);
      if (imgPart) {
        const mime = imgPart.inlineData.mimeType || 'image/png';
        return res.status(200).json({
          imageDataUrl: `data:${mime};base64,${imgPart.inlineData.data}`,
          modelUsed: model
        });
      }
      lastErr = 'No image data returned from model';
    } catch (err) {
      lastErr = String(err);
      console.error(`Image handler error (${model}):`, err);
    }
  }

  return res.status(502).json({ error: '실사 이미지 생성에 실패했습니다.', detail: lastErr });
}
