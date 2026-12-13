import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { action, command, passcode, unitPrices, turnkeyMarginRate, proposalTitle, proposalDetail, userIdea, history, proposalId, status } = req.body || {};
  if (process.env.ADMIN_PASSCODE && passcode !== process.env.ADMIN_PASSCODE.trim()) {
    return res.status(401).json({ error: '관리자 비밀번호가 일치하지 않습니다.' });
  }

  const supabase = (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
    ? createClient(process.env.SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY.trim())
    : null;

  // Direct bulk save of editable unit price table (no schema migration required)
  if (action === 'save_unit_prices') {
    try {
      let currentCfg = { supervision_daily_rate: 130000, turnkey_margin_rate: 0.07, lino_3t_price: 58000, extra_wood_items: [] };
      if (supabase) {
        const { data } = await supabase.from('admin_config').select('*').eq('id', 'default').single();
        if (data) currentCfg = data;
      }
      const existingWood = Array.isArray(currentCfg.extra_wood_items)
        ? currentCfg.extra_wood_items.filter(x => x && x.__type !== 'unit_prices')
        : [];
      const nextWood = [...existingWood, { __type: 'unit_prices', prices: unitPrices || {} }];
      const nextMargin = (typeof turnkeyMarginRate === 'number' && turnkeyMarginRate >= 0 && turnkeyMarginRate <= 0.5)
        ? turnkeyMarginRate
        : currentCfg.turnkey_margin_rate;
      const nextLino3T = (unitPrices && Number(unitPrices.floorLino32) > 0)
        ? Number(unitPrices.floorLino32)
        : currentCfg.lino_3t_price;

      if (supabase) {
        await supabase.from('admin_config').upsert({
          id: 'default',
          supervision_daily_rate: currentCfg.supervision_daily_rate,
          turnkey_margin_rate: nextMargin,
          lino_3t_price: nextLino3T,
          extra_wood_items: nextWood,
          updated_at: new Date().toISOString()
        });
      }
      return res.status(200).json({ ok: true, summary: '공정별 단가표가 서버 DB에 저장되어 즉시 반영되었습니다.' });
    } catch (err) {
      console.error('save_unit_prices error:', err);
      return res.status(500).json({ error: '단가표 저장 실패', detail: String(err) });
    }
  }



  // Update status (approved / dismissed) of a cron-synced Telegram proposal
  if (action === 'update_proposal_status') {
    if (!proposalId) return res.status(400).json({ error: 'proposalId is required' });
    try {
      if (supabase) {
        const { data } = await supabase.from('admin_config').select('*').eq('id', 'default').single();
        if (data) {
          const rawWood = Array.isArray(data.extra_wood_items) ? data.extra_wood_items : [];
          const nextWood = rawWood.map(entry => {
            if (entry && entry.__type === 'cron_proposals' && Array.isArray(entry.items)) {
              return {
                ...entry,
                items: entry.items.map(it => it && it.id === proposalId ? { ...it, status: status || 'approved' } : it)
              };
            }
            return entry;
          });
          await supabase.from('admin_config').upsert({
            id: 'default',
            supervision_daily_rate: data.supervision_daily_rate,
            turnkey_margin_rate: data.turnkey_margin_rate,
            lino_3t_price: data.lino_3t_price,
            extra_wood_items: nextWood,
            updated_at: new Date().toISOString()
          });
        }
      }
      return res.status(200).json({ ok: true, proposalId, status: status || 'approved' });
    } catch (err) {
      console.error('update_proposal_status error:', err);
      return res.status(500).json({ error: '제안 상태 저장 실패', detail: String(err) });
    }
  }

  // Conversational pros/cons comparison before approving/modifying a proposal (v52)
  if (action === 'compare_proposal') {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });
    try {
      const histText = Array.isArray(history) && history.length
        ? history.slice(-6).map(h => `${h.role === 'user' ? '관리자' : 'AI'}: ${h.text}`).join('\n')
        : '(첫 질문)';
      const prompt = `당신은 경기도 화성시·수도권 아파트 인테리어 리모델링 전문 회사(성현건설 / 모노플랜)의 수석 견적·운영 컨설턴트입니다.
관리자가 견적서·단가표·상담 항목의 승인 요청을 검토하면서 내용을 더하거나 빼거나 수정하려 할 때, 고객 수주율·현장 추가금 분쟁 예방·마진율·시공 실무 관점에서 장단점을 객관적이고 구체적으로 비교해 줍니다.

[검토 대상 제안]
- 제목: ${proposalTitle || '자유 주제 (견적 항목 추가·제외·단가 조정)'}
- 상세: ${proposalDetail || '관리자가 입력한 변경 아이디어를 기준으로 비교'}
- 현재 턴키 이윤율: ${typeof turnkeyMarginRate === 'number' ? Math.round(turnkeyMarginRate * 1000) / 10 : 7}%

[이전 대화]
${histText}

[관리자의 추가/제외/수정 질문]
"${userIdea || '이 항목을 추가하거나 제외했을 때의 장단점을 비교해 주세요.'}"

반드시 아래 순수 JSON 형식으로만 응답하세요 (마크다운 코드블록 금지):
{
  "reply": "관리자 질문에 대한 핵심 답변 요약 (2~3문장, 실무 수치·고객 체감 관점 포함)",
  "apply_pros": ["적용/추가/수정 시 장점 1", "적용/추가/수정 시 장점 2"],
  "apply_cons": ["적용/추가/수정 시 단점 또는 리스크 1", "적용/추가/수정 시 단점 2"],
  "skip_pros": ["제외/현행 유지 시 장점 1", "제외/현행 유지 시 장점 2"],
  "skip_cons": ["제외/현행 유지 시 단점 또는 리스크 1", "제외/현행 유지 시 단점 2"],
  "recommendation": "성현건설 실무 기준 최종 추천안 (1~2문장)",
  "ready_command": "이 추천안대로 바로 반영할 때 관리자 AI에 보낼 한 줄 명령어 (없으면 빈 문자열)"
}`;

      const gRes = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.4 }
          })
        }
      );
      const gJson = await gRes.json();
      if (!gRes.ok) {
        return res.status(502).json({ error: 'Gemini API error', detail: gJson?.error?.message || gJson });
      }
      const raw = gJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());
      return res.status(200).json({ ok: true, ...parsed });
    } catch (err) {
      console.error('compare_proposal error:', err);
      return res.status(500).json({ error: '장단점 비교 분석 실패', detail: String(err) });
    }
  }

  if (!command) return res.status(400).json({ error: 'command is required' });

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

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
