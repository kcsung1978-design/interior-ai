import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { action, command, passcode, unitPrices, unitSpecs, turnkeyMarginRate, proposalTitle, proposalDetail, userIdea, history, proposalId, status, proposal, leadId, leadStatus, leadMemo, customQuestions } = req.body || {};
  if (process.env.ADMIN_PASSCODE && passcode !== process.env.ADMIN_PASSCODE.trim()) {
    return res.status(401).json({ error: '관리자 비밀번호가 일치하지 않습니다.' });
  }

  const supabase = (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
    ? createClient(process.env.SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY.trim())
    : null;

  // Save custom customer-chatbot questions (q1~q10) edited by Admin (v63)
  if (action === 'save_custom_questions') {
    try {
      if (supabase) {
        let currentCfg = { supervision_daily_rate: 130000, turnkey_margin_rate: 0.07, lino_3t_price: 58000, extra_wood_items: [] };
        const { data } = await supabase.from('admin_config').select('*').eq('id', 'default').single();
        if (data) currentCfg = data;
        const rawWood = Array.isArray(currentCfg.extra_wood_items) ? currentCfg.extra_wood_items : [];
        const others = rawWood.filter(x => x && x.__type !== 'custom_questions');
        await supabase.from('admin_config').upsert({
          id: 'default',
          supervision_daily_rate: currentCfg.supervision_daily_rate,
          turnkey_margin_rate: currentCfg.turnkey_margin_rate,
          lino_3t_price: currentCfg.lino_3t_price,
          extra_wood_items: [...others, { __type: 'custom_questions', items: customQuestions || {} }],
          updated_at: new Date().toISOString()
        });
      }
      return res.status(200).json({ ok: true, summary: '고객 상담 챗봇 질문이 서버 DB에 저장되었습니다.' });
    } catch (err) {
      console.error('save_custom_questions error:', err);
      return res.status(500).json({ error: '상담 질문 저장 실패', detail: String(err) });
    }
  }

  // Save customer lead pipeline status & 1-line memo (v59)
  if (action === 'save_lead_status') {
    if (!leadId) return res.status(400).json({ error: 'leadId is required' });
    try {
      if (supabase) {
        let currentCfg = { supervision_daily_rate: 130000, turnkey_margin_rate: 0.07, lino_3t_price: 58000, extra_wood_items: [] };
        const { data } = await supabase.from('admin_config').select('*').eq('id', 'default').single();
        if (data) currentCfg = data;
        const rawWood = Array.isArray(currentCfg.extra_wood_items) ? currentCfg.extra_wood_items : [];
        const prevEntry = rawWood.find(x => x && x.__type === 'lead_statuses');
        const nextMap = { ...(prevEntry?.map || {}), [String(leadId)]: { status: leadStatus || '신규', memo: String(leadMemo || '').slice(0, 120), updatedAt: new Date().toISOString() } };
        const others = rawWood.filter(x => x && x.__type !== 'lead_statuses');
        await supabase.from('admin_config').upsert({
          id: 'default',
          supervision_daily_rate: currentCfg.supervision_daily_rate,
          turnkey_margin_rate: currentCfg.turnkey_margin_rate,
          lino_3t_price: currentCfg.lino_3t_price,
          extra_wood_items: [...others, { __type: 'lead_statuses', map: nextMap }],
          updated_at: new Date().toISOString()
        });
      }
      return res.status(200).json({ ok: true, leadId, status: leadStatus || '신규', memo: leadMemo || '' });
    } catch (err) {
      console.error('save_lead_status error:', err);
      return res.status(500).json({ error: '고객 상태 저장 실패', detail: String(err) });
    }
  }

  // Verify admin passcode for 2-factor lock screen (v55)
  if (action === 'verify_passcode') {
    return res.status(200).json({ ok: true });
  }

  // Upsert a proposal revised or created through Admin AI conversation (v55)
  if (action === 'upsert_cron_proposal') {
    if (!proposal || !proposal.id) return res.status(400).json({ error: 'proposal is required' });
    try {
      if (supabase) {
        let currentCfg = { supervision_daily_rate: 130000, turnkey_margin_rate: 0.07, lino_3t_price: 58000, extra_wood_items: [] };
        const { data } = await supabase.from('admin_config').select('*').eq('id', 'default').single();
        if (data) currentCfg = data;
        const rawWood = Array.isArray(currentCfg.extra_wood_items) ? currentCfg.extra_wood_items : [];
        const prevEntry = rawWood.find(x => x && x.__type === 'cron_proposals');
        const prevItems = Array.isArray(prevEntry?.items) ? prevEntry.items : [];
        const exists = prevItems.some(it => it && it.id === proposal.id);
        const nextItems = exists
          ? prevItems.map(it => it && it.id === proposal.id ? { ...it, ...proposal, status: 'pending', revisedByChat: true } : it)
          : [{ ...proposal, status: 'pending', revisedByChat: true }, ...prevItems].slice(0, 15);
        const otherEntries = rawWood.filter(x => x && x.__type !== 'cron_proposals');
        await supabase.from('admin_config').upsert({
          id: 'default',
          supervision_daily_rate: currentCfg.supervision_daily_rate,
          turnkey_margin_rate: currentCfg.turnkey_margin_rate,
          lino_3t_price: currentCfg.lino_3t_price,
          extra_wood_items: [...otherEntries, { __type: 'cron_proposals', items: nextItems }],
          updated_at: new Date().toISOString()
        });
      }
      return res.status(200).json({ ok: true, proposal });
    } catch (err) {
      console.error('upsert_cron_proposal error:', err);
      return res.status(500).json({ error: '제안 수정 저장 실패', detail: String(err) });
    }
  }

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
      const nextWood = [...existingWood, { __type: 'unit_prices', prices: unitPrices || {}, specs: unitSpecs || {} }];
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

[관리자 AI 에이전트의 권한 및 수행 가능 범위 — 반드시 숙지]
- 수행 가능: ① 공정별 단가·세부사양 수정 제안, ② 턴키 이윤율·감리비 조정, ③ 1200 목공사 신규 항목 추가, ④ 승인형 제안함 항목의 장단점 비교 및 제안 내용 수정.
- 수행 불가 (코드·인프라 변경 영역): ① 웹사이트 UI 레이아웃·버튼·표 칼럼·새 팝업·캘린더 등 화면 코드 수정, ② 타 공종(전기·타일·욕실 등) 선택 버튼 코드 자동 생성, ③ 텔레그램/이메일 발송 시간·Vercel 환경변수·GitHub 배포, ④ 2D/3D 도면 렌더링 엔진 수정.

만약 관리자가 위 "수행 불가" 영역(예: 화면에 버튼/표 칼럼 추가, 디자인 변경, 새 기능 개발, 발송 시간 변경 등)을 요구하면, 억지로 처리한 척하지 말고 반드시 "is_unsupported": true 로 설정하고 "unsupported_reason"에 "에이전트가 직접 수행할 수 없는 업무입니다. (사유 + Gemini 개발 채팅방에 요청하라는 안내)"를 명확히 작성하세요.

[관리자의 추가/제외/수정 질문]
"${userIdea || '이 항목을 추가하거나 제외했을 때의 장단점을 비교해 주세요.'}"

주의: 단순 질문·의견 교환·장단점 비교 대화 중에는 revised_proposal.should_update를 반드시 false로 두세요. 오직 관리자가 명시적으로 "이대로 제안 수정해줘 / 결정할게 / 확정해줘 / 제안함에 올려줘"라고 최종 결정·수정을 요청했을 때만 should_update를 true로 설정하세요.

반드시 아래 순수 JSON 형식으로만 응답하세요 (마크다운 코드블록 금지):
{
  "is_unsupported": true 또는 false,
  "unsupported_reason": "수행 불가 시 사유 및 대안 안내 (가능한 업무면 빈 문자열)",
  "reply": "관리자 질문에 대한 핵심 답변 요약 (2~3문장, 실무 수치·고객 체감 관점 포함)",
  "apply_pros": ["적용/추가/수정 시 장점 1", "적용/추가/수정 시 장점 2"],
  "apply_cons": ["적용/추가/수정 시 단점 또는 리스크 1", "적용/추가/수정 시 단점 2"],
  "skip_pros": ["제외/현행 유지 시 장점 1", "제외/현행 유지 시 장점 2"],
  "skip_cons": ["제외/현행 유지 시 단점 또는 리스크 1", "제외/현행 유지 시 단점 2"],
  "recommendation": "성현건설 실무 기준 최종 추천안 (1~2문장)",
  "ready_command": "승인 버튼 클릭 시 실행할 한 줄 반영 명령어 (없으면 빈 문자열)",
  "revised_proposal": {
    "should_update": true 또는 false,
    "category": "소속 공종 (예: 목공사, 전기공사, 바닥공사)",
    "title": "대화로 수정·확정된 제안 제목 (22자 이내)",
    "price_text": "수정된 단가 표기 (예: 개소당 20만 원)",
    "price_num": 숫자(원 단위, 예: 200000),
    "detail": "대화로 결정된 최종 반영 내용과 이유 (1~2문장)",
    "command": "승인 버튼 클릭 시 실행할 한 줄 반영 명령어"
  }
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

[수행 가능 범위] 감리비, 턴키 이윤율, 3T 장판 단가, 목공사 신규 항목 추가만 직접 실행 가능합니다.
화면 UI/버튼/표 구조 변경, 타 공종 버튼 코드 생성, 디자인 변경 등 코드 수정이 필요한 지시라면 절대 실행한 척하지 말고 "unsupported": true 로 응답하세요.

아래 순수 JSON으로만 응답하세요:
{
  "unsupported": true 또는 false,
  "summary": "변경 내역 또는 수행 불가 사유 한국어 요약",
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
