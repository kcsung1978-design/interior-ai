import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const tgToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const tgChatId = (process.env.TELEGRAM_CHAT_ID || '').trim();

  if (!tgToken || !tgChatId) {
    return res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID missing' });
  }

  const now = new Date();
  const kstStr = now.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
  const kstDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
  const dateTag = `${kstDate.getFullYear()}-${String(kstDate.getMonth() + 1).padStart(2, '0')}-${String(kstDate.getDate()).padStart(2, '0')}`;
  const isMonday = kstDate.getDay() === 1;
  const forcedMode = req.query?.mode || '';
  const isWeekly = forcedMode === 'weekly' || (!forcedMode && isMonday);

  // Always point to permanent production URL (never ephemeral Vercel deployment URL)
  const prodBase = (process.env.PUBLIC_APP_URL || 'https://interior-ai-peach.vercel.app').trim().replace(/\/$/, '');
  const adminUrl = `${prodBase}/?admin=1`;

  // Load already-proposed items AND recent customer consultation logs from Supabase (v59)
  let excludedTitles = ['인덕션 전용선', '보일러 분배기 교체', '에어컨 단내림'];
  let recentCustomerContext = '';
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const sbPre = createClient(process.env.SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY.trim());
      const [{ data: preCfg }, { data: recentLogs }] = await Promise.all([
        sbPre.from('admin_config').select('extra_wood_items').eq('id', 'default').single(),
        sbPre.from('consult_logs').select('event_type, pyeong, summary').order('created_at', { ascending: false }).limit(15)
      ]);
      const rawPre = Array.isArray(preCfg?.extra_wood_items) ? preCfg.extra_wood_items : [];
      const cronPre = rawPre.find(x => x && x.__type === 'cron_proposals');
      if (Array.isArray(cronPre?.items)) {
        cronPre.items.forEach(it => { if (it && it.title) excludedTitles.push(it.title); });
      }
      rawPre.filter(x => x && !x.__type && x.name).forEach(it => excludedTitles.push(it.name));
      excludedTitles = [...new Set(excludedTitles)].slice(0, 25);

      if (Array.isArray(recentLogs) && recentLogs.length > 0) {
        const snippets = recentLogs.slice(0, 10).map(l => `- [${l.event_type === 'survey_request' ? '실측요청' : '상담'}] ${l.pyeong || '?'}평: ${(l.summary || '').replace(/\s+/g, ' ').slice(0, 90)}`);
        recentCustomerContext = `\n[최근 실제 고객 상담·실측 요청 패턴 (${recentLogs.length}건 분석) — 이 고객들이 자주 찾거나 고민하는 부분을 제안에 적극 반영]:\n${snippets.join('\n')}`;
      }
    } catch (_) {}
  }
  const excludeNote = `[이미 반영·제안·제외된 항목 — 아래 항목과 중복되는 제안은 절대 제외하고 새로운 실무 항목만 제안]: ${excludedTitles.join(', ')}${recentCustomerContext}`;

  const prompt = isWeekly
    ? `당신은 대한민국 수도권(경기도 화성시 기준) 아파트 인테리어 표준견적 전담 AI 에이전트입니다.
오늘 날짜(${kstStr}) 기준으로 최신 수도권 자재·인건비 시세와 모노플랜 15개 공종 표준견적서 누락 항목을 점검해 주세요.
현재 모노플랜 기준 단가: 전체 실크(평당 11.1만), 공용 실크+방 합지(7.8만), 전체 광폭합지(4.8만), 강마루(10.5만), 장판 2.2T(4.2만), 장판 3.2T(5.8만), 붙박이장(자당 22만), 목문(조당 38만), 에어컨 단내림(개소당 20만), 인덕션 전용선(30만), 보일러 분배기(35만), 턴키 이윤 7%.

반드시 아래 순수 JSON 형식으로만 응답하세요 (마크다운 코드블록 금지):
{
  "market_note": "이번 주 수도권 자재·인건비 핵심 동향 요약 (2~3문장)",
  "proposals": [
    {
      "type": "주간 시세" 또는 "누락 항목",
      "category": "소속 공종 (예: 목공사, 전기공사, 바닥공사)",
      "title": "제안 제목 (20자 이내)",
      "price_text": "추천 현실 단가 (예: 35만 원 / 평당 11.5만 원)",
      "price_num": 숫자(원 단위, 예: 350000),
      "detail": "추가 또는 단가 조정이 필요한 실무 이유 (1~2문장)",
      "command": "관리자 AI에 바로 적용할 자연어 명령어 (예: 목공사에 현관 디딤석 보강 35만원 추가해줘)"
    }
  ]
}
${excludeNote}
proposals는 위 제외 목록과 중복 없이 실무 가치가 높은 3건으로 작성하세요.`
    : `당신은 대한민국 수도권(경기도 화성시 기준) 아파트 인테리어 표준견적 전담 AI 에이전트입니다.
오늘 날짜(${kstStr}) 기준으로 모노플랜 15개 공종 표준견적서(철거·설비, 샤시·확장·중문, 욕실, 가구, 전기, 조명, 도장, 바닥, 도배, 목공, 시트필름, 기타공사 + 특화시공)에서 실무상 누락되기 쉽거나 추가금 분쟁이 잦은 세부 항목 3가지를 발굴해 주세요.
(참고: 이미 반영된 항목인 인덕션 전용선 30만, 보일러 분배기 교체 35만, 에어컨 단내림 개소당 20만은 가급적 제외하고 새로운 실무 항목 위주로 제안하세요.)

반드시 아래 순수 JSON 형식으로만 응답하세요 (마크다운 코드블록 금지):
{
  "market_note": "오늘의 수도권 아파트 리모델링 실무 점검 한 줄 요약",
  "proposals": [
    {
      "type": "누락 항목",
      "category": "소속 공종 (예: 목공사, 타일공사, 시트필름)",
      "title": "제안 항목명 (20자 이내)",
      "price_text": "추천 현실 단가 (예: 25만~35만 원)",
      "price_num": 숫자(원 단위 대표값, 예: 300000),
      "detail": "현장 실무에서 추가해야 하는 이유 (1~2문장)",
      "command": "관리자 AI에 바로 적용할 자연어 명령어 (예: 목공사에 실링팬 천장 보강 25만원 추가해줘)"
    }
  ]
}
${excludeNote}
proposals는 위 제외 목록과 중복 없이 정확히 3건으로 작성하세요.`;

  let parsed = null;
  let modelUsed = 'fallback';

  if (geminiKey) {
    const models = ['gemini-3.5-flash-lite', 'gemini-2.5-flash'];
    for (const model of models) {
      try {
        const gRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': geminiKey
            },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              tools: [{ google_search: {} }],
              generationConfig: { temperature: 0.3 }
            })
          }
        );
        const gJson = await gRes.json();
        if (gRes.ok) {
          const parts = gJson?.candidates?.[0]?.content?.parts || [];
          const txt = parts.map(p => p.text || '').join('\n').trim();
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
    parsed = {
      market_note: isWeekly
        ? '최근 수도권 성수기 기준 목공·도배 인건비와 마감 부자재 단가가 소폭 상승하는 추세입니다.'
        : '경기도 화성시·수도권 아파트 리모델링 현장에서 추가 견적 분쟁이 잦은 마감·설비 항목을 점검했습니다.',
      proposals: [
        {
          type: isWeekly ? '주간 시세' : '누락 항목',
          category: '목공사',
          title: '실링팬 천장 목공 보강',
          price_text: '25만 원',
          price_num: 250000,
          detail: '거실 실링팬 설치 시 석고보드 천장 하중 보강이 누락되면 도배 후 재작업 분쟁이 발생합니다.',
          command: '목공사에 실링팬 천장 보강 25만원 추가해줘'
        },
        {
          type: '누락 항목',
          category: '타일공사',
          title: '현관 디딤석(대리석) 교체',
          price_text: '35만 원',
          price_num: 350000,
          detail: '현관 타일 교체 시 기존 디딤석 단차나 오염이 눈에 띄어 시공 중 추가 요청이 매우 잦습니다.',
          command: '목공사에 현관 디딤석 교체 35만원 추가해줘'
        },
        {
          type: '누락 항목',
          category: '기타공사',
          title: '욕실·현관 줄눈 시공',
          price_text: '45만 원',
          price_num: 450000,
          detail: '입주 전 별도 업체 섭외 대신 턴키 견적에 포함해 달라는 고객 문의가 꾸준히 증가하고 있습니다.',
          command: '목공사에 욕실·현관 줄눈 시공 45만원 추가해줘'
        }
      ]
    };
  }

  const stamp = Date.now();
  const newProposals = parsed.proposals.slice(0, 4).map((p, idx) => ({
    id: `cron_${dateTag}_${stamp}_${idx + 1}`,
    date: dateTag,
    createdAt: kstStr,
    mode: isWeekly ? 'weekly' : 'daily',
    type: p.type || (isWeekly ? '주간 시세' : '누락 항목'),
    category: p.category || '표준공종',
    title: p.title || `제안 항목 ${idx + 1}`,
    priceText: p.price_text || (p.price_num ? `${Number(p.price_num).toLocaleString()}원` : '현장 협의'),
    priceNum: Number(p.price_num) || 300000,
    detail: p.detail || '',
    command: p.command || `목공사에 ${p.title || '신규 항목'} ${Number(p.price_num) || 300000}원 추가해줘`,
    status: 'pending'
  }));

  res.setHeader('Cache-Control', 'no-store');
  const isSilent = req.query?.silent === '1';

  // Save proposals to Supabase admin_config so Admin AI Approval Queue displays them immediately
  let dbSaved = false;
  let dbError = null;
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const supabase = createClient(
        process.env.SUPABASE_URL.trim(),
        process.env.SUPABASE_SERVICE_ROLE_KEY.trim()
      );
      let currentCfg = {
        supervision_daily_rate: 130000,
        turnkey_margin_rate: 0.07,
        lino_3t_price: 58000,
        extra_wood_items: []
      };
      const { data } = await supabase.from('admin_config').select('*').eq('id', 'default').single();
      if (data) currentCfg = data;

      const rawWood = Array.isArray(currentCfg.extra_wood_items) ? currentCfg.extra_wood_items : [];
      const prevEntry = rawWood.find(x => x && x.__type === 'cron_proposals');
      const prevItems = Array.isArray(prevEntry?.items) ? prevEntry.items : [];
      const mergedItems = [...newProposals, ...prevItems].slice(0, 15);

      const otherEntries = rawWood.filter(x => x && x.__type !== 'cron_proposals');
      const nextWood = [...otherEntries, { __type: 'cron_proposals', items: mergedItems }];

      const { error: upsertErr } = await supabase.from('admin_config').upsert({
        id: 'default',
        supervision_daily_rate: currentCfg.supervision_daily_rate,
        turnkey_margin_rate: currentCfg.turnkey_margin_rate,
        lino_3t_price: currentCfg.lino_3t_price,
        extra_wood_items: nextWood,
        updated_at: new Date().toISOString()
      });
      if (upsertErr) {
        dbError = upsertErr.message || String(upsertErr);
        console.error('cron-brief supabase upsert error:', upsertErr);
      } else {
        dbSaved = true;
      }
    } catch (e) {
      dbError = String(e);
      console.error('cron-brief supabase save error:', e);
    }
  } else {
    dbError = 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing';
  }

  const headerTitle = isWeekly
    ? '📊 [모노플랜] 주간 자재·인건비 시세 & 승인 요청 리포트'
    : '🌅 [모노플랜] 매일 오전 7시 견적서 누락 항목 승인 제안';

  const itemsText = newProposals.map((p, i) => [
    `${i + 1}. ${p.title} (${p.category})`,
    `• 추천 단가: ${p.priceText}`,
    `• 이유: ${p.detail}`
  ].join('\n')).join('\n\n');

  const telegramMsg = [
    headerTitle,
    `• 기준시각: ${kstStr}`,
    parsed.market_note ? `• 요약: ${parsed.market_note}` : '',
    '',
    itemsText,
    '',
    dbSaved
      ? '✅ 위 제안이 관리자 AI [승인형 제안함]에 자동 등록되었습니다.'
      : '⚠️ 관리자 AI에서 직접 확인·반영해 주세요.',
    '👉 장단점 비교 및 원클릭 승인·반영:',
    adminUrl
  ].filter(Boolean).join('\n');

  let tgOk = true;
  let tgErr = null;
  if (!isSilent) {
    const tgRes = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: tgChatId, text: telegramMsg })
    });
    const tgJson = await tgRes.json().catch(() => ({}));
    tgOk = tgRes.ok;
    tgErr = tgRes.ok ? null : (tgJson.description || 'telegram send failed');
  }

  // Send anonymized consultation + unit-price + proposal report to Gmail for Gemini automatic review (v60)
  let emailSent = false;
  let emailError = null;
  const emailWebhook = (process.env.EMAIL_WEBHOOK_URL || '').trim();
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const reportToEmail = (process.env.REPORT_TO_EMAIL || 'kcsung1978@gmail.com').trim();

  if (!isSilent && (emailWebhook || resendKey)) {
    const emailSubject = `[모노플랜 리포트] ${dateTag} ${isWeekly ? '주간' : '일간'} 고객 상담 패턴·시세·개선 요약`;
    const maskPii = (s) => String(s || '')
      .replace(/01[016789]-?\d{3,4}-?\d{4}/g, '[연락처 비공개]')
      .replace(/[가-힣]{2,4}\s*\(\[연락처 비공개\]\)/g, '고객([연락처 비공개])');

    const emailBody = [
      `모노플랜(성현건설) ${isWeekly ? '주간' : '일간'} 자동 운영 리포트`,
      `• 기준시각: ${kstStr}`,
      `• 관리자 전용 주소: ${adminUrl}`,
      '',
      `[1. 시장·실무 요약]`,
      parsed.market_note || '-',
      '',
      `[2. 이번 회차 에이전트 승인 제안 (${newProposals.length}건)]`,
      ...newProposals.map((p, i) => `${i + 1}. [${p.category}] ${p.title} (${p.priceText})
   - 이유: ${p.detail}`),
      '',
      `[3. 최근 실제 고객 상담·실측 패턴 요약 (개인정보 비공개)]`,
      recentCustomerContext ? maskPii(recentCustomerContext.trim()) : '- 최근 누적 상담 기록 없음',
      '',
      `[4. 이미 반영·검토된 항목 목록]`,
      excludedTitles.join(', ')
    ].join('\n');

    try {
      if (emailWebhook) {
        const eRes = await fetch(emailWebhook, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: reportToEmail, subject: emailSubject, body: emailBody })
        });
        emailSent = eRes.ok;
        if (!eRes.ok) emailError = `webhook HTTP ${eRes.status}`;
      } else if (resendKey) {
        const eRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${resendKey}`
          },
          body: JSON.stringify({
            from: process.env.RESEND_FROM || 'Monoplan Report <onboarding@resend.dev>',
            to: [reportToEmail],
            subject: emailSubject,
            text: emailBody
          })
        });
        emailSent = eRes.ok;
        if (!eRes.ok) emailError = await eRes.text().catch(() => `resend HTTP ${eRes.status}`);
      }
    } catch (e) {
      emailError = String(e);
    }
  }

  return res.status(tgOk ? 200 : 502).json({
    ok: tgOk,
    mode: isWeekly ? 'weekly' : 'daily',
    modelUsed,
    dbSaved,
    dbError,
    emailSent,
    emailError,
    proposalCount: newProposals.length,
    proposals: newProposals,
    adminUrl,
    telegramOk: tgOk,
    telegramError: tgErr
  });
}
