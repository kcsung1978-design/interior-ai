import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const tgToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const tgChatId = (process.env.TELEGRAM_CHAT_ID || '').trim();

  const now = new Date();
  const kstStr = now.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
  const kstDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
  const dateTag = `${kstDate.getFullYear()}-${String(kstDate.getMonth() + 1).padStart(2, '0')}-${String(kstDate.getDate()).padStart(2, '0')}`;
  const isSilent = req.query?.silent === '1';
  const isForce = req.query?.force === '1';

  const prodBase = (process.env.PUBLIC_APP_URL || 'https://monoplan-interior.vercel.app').trim().replace(/\/$/, '');
  const adminUrl = `${prodBase}/?admin=1`;

  let realLogs = [];
  let prevProposals = [];
  let currentCfg = {
    supervision_daily_rate: 130000,
    turnkey_margin_rate: 0.07,
    lino_3t_price: 72000,
    extra_wood_items: []
  };

  const supabase = (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
    ? createClient(process.env.SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY.trim())
    : null;

  if (supabase) {
    try {
      const [{ data: preCfg }, { data: recentLogs }] = await Promise.all([
        supabase.from('admin_config').select('*').eq('id', 'default').single(),
        supabase.from('consult_logs').select('id, event_type, customer_name, address, pyeong, summary, created_at').order('created_at', { ascending: false }).limit(40)
      ]);
      if (preCfg) currentCfg = preCfg;
      const rawPre = Array.isArray(currentCfg.extra_wood_items) ? currentCfg.extra_wood_items : [];
      const cronPre = rawPre.find(x => x && x.__type === 'cron_proposals');
      if (Array.isArray(cronPre?.items)) prevProposals = cronPre.items;
      const leadEntry = rawPre.find(x => x && x.__type === 'lead_statuses');
      const leadMap = leadEntry?.map || {};

      const isTestOrHold = (l) => {
        const hay = `${l.customer_name || ''} ${l.address || ''} ${l.summary || ''}`.toLowerCase();
        if (/(테스트|태스트|\btest\b)/.test(hay)) return true;
        if (leadMap[String(l.id)]?.status === '보류') return true;
        return false;
      };
      realLogs = Array.isArray(recentLogs) ? recentLogs.filter(l => !isTestOrHold(l)) : [];
    } catch (e) {
      console.error('cron-brief load error:', e);
    }
  }

  res.setHeader('Cache-Control', 'no-store');

  // v68 Safety Guard: Require at least 5 real customer consultations before proposing question refinements
  if (realLogs.length < 5 && !isForce) {
    return res.status(200).json({
      ok: true,
      mode: 'question_refinement',
      status: 'collecting',
      realConsultCount: realLogs.length,
      minRequired: 5,
      message: `실제 고객 상담 ${realLogs.length}건 누적 중입니다. 5건 이상 축적되면 상담 패턴을 분석해 질문·선택지 개선안을 자동 제안합니다. (외부 시세 리포트는 Gemini 채팅으로 일원화됨)`
    });
  }

  const formatLogLine = (l) => {
    const raw = String(l.summary || '').replace(/\s+/g, ' ');
    return `- [${l.event_type === 'survey_request' ? '실측요청' : '상담'} · ${l.pyeong || '?'}평] ${raw.slice(0, 260)}`;
  };
  const logContext = realLogs.length > 0
    ? realLogs.slice(0, 20).map(formatLogLine).join('\n')
    : '(강제 테스트 실행 — 실제 상담 데이터 대기 중)';

  const prevTitles = prevProposals.map(p => p?.title).filter(Boolean).slice(0, 15).join(', ');

  const prompt = `당신은 대한민국 수도권 아파트 인테리어 견적 웹앱(모노플랜)의 "상담 질문 고도화 전담 AI 에이전트"입니다.
오늘 날짜(${kstStr}) 기준으로 누적된 실제 고객 상담·실측 요청 기록(${realLogs.length}건)을 분석하여, 고객 상담 챗봇(기본 10단계)의 질문 문구와 선택지 칩을 더 정확하고 전환율 높게 다듬는 개선안 2~3건을 제안하세요.

[원칙]
1. 외부 자재 시세 조사는 제안하지 마세요 (별도 전담 리포트로 일원화됨).
2. 고객 이탈을 막기 위해 기본 10단계 질문 수는 유지하고, ① 기존 질문 문구 다듬기, ② 해당 단계 선택지 칩 보강, ③ 꼭 필요할 때만 조건부 추가 질문(최대 2개 슬롯) 위주로 제안하세요.
3. 기존 제안 목록(${prevTitles || '없음'})과 중복되지 않는 실무 개선안만 작성하세요.
4. improvements에는 모노플랜 4대 방향(현장 누락·연동 / 모바일 UX / 견적→공정표 흐름 / 자동화·품질) 기준으로 함께 챙길 개선점 1~2건을 반드시 포함하세요.

[최근 실제 고객 상담·실측 기록 (${realLogs.length}건)]
${logContext}

반드시 아래 순수 JSON 형식으로만 응답하세요 (마크다운 코드블록 금지):
{
  "market_note": "최근 고객 상담 패턴 핵심 요약 (2문장)",
  "proposals": [
    {
      "type": "상담 질문 개선",
      "category": "q1~q10 중 해당 단계 또는 조건부 질문",
      "title": "개선 제안 제목 (22자 이내)",
      "price_text": "질문·선택지 개선",
      "price_num": 0,
      "detail": "상담 데이터에서 발견된 패턴과 개선 이유 (1~2문장)",
      "command": "관리자 승인 시 적용할 구체적 질문·선택지 수정 지시문"
    }
  ],
  "improvements": [
    {
      "pillar": "현장 누락·연동 | 모바일 UX | 견적→공정표 흐름 | 자동화·품질 중 택1",
      "title": "개선점 제목 (24자 이내)",
      "detail": "왜 필요한지와 바로 적용할 수 있는 방향 (1문장)"
    }
  ]
}`;

  let parsed = null;
  let modelUsed = 'fallback';

  if (geminiKey) {
    const models = ['gemini-helium', 'gemini-2.5-flash', 'gemini-3.5-flash-lite'];
    for (const model of models) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 22000);
        const gRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: 'POST',
            signal: controller.signal,
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: model === 'gemini-helium' ? { responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'LOW' } } : { responseMimeType: 'application/json', temperature: 0.3 }
            })
          }
        );
        clearTimeout(timer);
        const gJson = await gRes.json();
        if (gRes.ok) {
          const txt = (gJson?.candidates?.[0]?.content?.parts || []).filter(p => p && !p.thought && typeof p.text === 'string').map(p => p.text).join('\n').trim();
          const cleaned = txt.replace(/```json|```/g, '').trim();
          const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const obj = JSON.parse(jsonMatch[0]);
            if (Array.isArray(obj.proposals) && obj.proposals.length > 0) {
              parsed = obj;
              modelUsed = model;
              break;
            }
          }
        }
      } catch (e) {
        console.error(`cron-brief model ${model} error:`, e);
      }
    }
  }

  if (!parsed) {
    return res.status(200).json({
      ok: false,
      mode: 'question_refinement',
      realConsultCount: realLogs.length,
      message: 'AI 분석 응답을 받지 못해 이번 회차 제안을 생략했습니다. (임의 기본값 미발송)'
    });
  }

  const stamp = Date.now();
  const newProposals = parsed.proposals.slice(0, 3).map((p, idx) => ({
    id: `cron_q_${dateTag}_${stamp}_${idx + 1}`,
    date: dateTag,
    createdAt: kstStr,
    mode: 'question_refinement',
    type: p.type || '상담 질문 개선',
    category: p.category || '상담 질문',
    title: p.title || `상담 개선안 ${idx + 1}`,
    priceText: p.price_text || '질문·선택지 개선',
    priceNum: Number(p.price_num) || 0,
    detail: p.detail || '',
    command: p.command || `${p.category || '상담 질문'} 문구를 "${p.title}" 기준으로 다듬어줘`,
    status: 'pending'
  }));

  let dbSaved = false;
  if (supabase) {
    try {
      const rawWood = Array.isArray(currentCfg.extra_wood_items) ? currentCfg.extra_wood_items : [];
      const prevEntry = rawWood.find(x => x && x.__type === 'cron_proposals');
      const prevItems = Array.isArray(prevEntry?.items) ? prevEntry.items : [];
      const merged = [...newProposals, ...prevItems].slice(0, 20);
      const otherEntries = rawWood.filter(x => !(x && x.__type === 'cron_proposals'));
      await supabase.from('admin_config').upsert({
        id: 'default',
        supervision_daily_rate: currentCfg.supervision_daily_rate ?? 130000,
        turnkey_margin_rate: currentCfg.turnkey_margin_rate ?? 0.07,
        lino_3t_price: currentCfg.lino_3t_price ?? 72000,
        extra_wood_items: [...otherEntries, { __type: 'cron_proposals', items: merged }],
        updated_at: new Date().toISOString()
      });
      dbSaved = true;
    } catch (e) {
      console.error('cron-brief db save error:', e);
    }
  }

  let tgSent = false;
  if (!isSilent && tgToken && tgChatId) {
    const lines = [
      `🧠 [모노플랜 상담 질문 고도화 리포트 · ${dateTag}]`,
      `• 분석 대상: 실제 고객 상담 ${realLogs.length}건`,
      `• 패턴 요약: ${parsed.market_note || ''}`,
      '',
      ...newProposals.map((p, i) => `${i + 1}. [${p.category}] ${p.title}\n   - ${p.detail}`),
      ...(Array.isArray(parsed.improvements) && parsed.improvements.length > 0
        ? [
            '',
            `💡 [함께 챙길 모노플랜 개선점]`,
            ...parsed.improvements.slice(0, 2).map((im, i) => `${i + 1}. [${im.pillar || '운영 개선'}] ${im.title || ''}${im.detail ? ` — ${im.detail}` : ''}`)
          ]
        : []),
      '',
      `👉 관리자 승인 대기열: ${adminUrl}`
    ];
    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: tgChatId, text: lines.join('\n') })
      });
      tgSent = tgRes.ok;
    } catch (e) {
      console.error('cron-brief tg error:', e);
    }
  }

  return res.status(200).json({
    ok: true,
    mode: 'question_refinement',
    modelUsed,
    realConsultCount: realLogs.length,
    dbSaved,
    tgSent,
    market_note: parsed.market_note,
    proposals: newProposals,
    improvements: Array.isArray(parsed.improvements) ? parsed.improvements.slice(0, 2) : []
  });
}
