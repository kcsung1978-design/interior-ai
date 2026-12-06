import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { command, passcode } = req.body || {};
  if (process.env.ADMIN_PASSCODE && passcode !== process.env.ADMIN_PASSCODE.trim()) {
    return res.status(401).json({ error: '관리자 비밀번호가 일치하지 않습니다.' });
  }
  if (!command) return res.status(400).json({ error: 'command is required' });

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

  const supabase = (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
    ? createClient(process.env.SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY.trim())
    : null;

  try {
    let currentCfg = { supervision_daily_rate: 130000, turnkey_margin_rate: 0.07, lino_3t_price: 58000, extra_wood_items: [] };
    if (supabase) {
      const { data } = await supabase.from('admin_config').select('*').eq('id', 'default').single();
      if (data) currentCfg = data;
    }

    const prompt = `당신은 인테리어 견적 웹앱의 관리자 AI 에이전트입니다.
현재 설정: ${JSON.stringify(currentCfg)}
관리자 수정 지시: "${command}"

아래 순수 JSON으로만 응답하세요:
{
  "summary": "변경 내역 한국어 요약",
  "patch": {
    "supervision_daily_rate": 숫자 또는 null,
    "turnkey_margin_rate": 소수(예 0.08) 또는 null,
    "lino_3t_price": 숫자 또는 null,
    "addWoodItem": { "name": "항목명", "price": 숫자 } 또는 null
  }
}`;

    const gRes = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      }
    );
    const gJson = await gRes.json();
    if (!gRes.ok) {
      console.error('Admin Gemini API error:', JSON.stringify(gJson));
      return res.status(502).json({ error: 'Gemini API error', detail: gJson?.error?.message || gJson });
    }

    const raw = gJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const result = JSON.parse(raw.replace(/```json|```/g, '').trim());

    if (supabase && result?.patch) {
      const p = result.patch;
      const nextCfg = {
        id: 'default',
        supervision_daily_rate: p.supervision_daily_rate ?? currentCfg.supervision_daily_rate,
        turnkey_margin_rate: p.turnkey_margin_rate ?? currentCfg.turnkey_margin_rate,
        lino_3t_price: p.lino_3t_price ?? currentCfg.lino_3t_price,
        extra_wood_items: p.addWoodItem
          ? [...(currentCfg.extra_wood_items || []), p.addWoodItem]
          : (currentCfg.extra_wood_items || []),
        updated_at: new Date().toISOString()
      };
      await supabase.from('admin_config').upsert(nextCfg);
    }

    return res.status(200).json(result);
  } catch (err) {
    console.error('Admin agent error:', err);
    return res.status(500).json({ error: 'Admin agent failed', detail: String(err) });
  }
}
