import { createClient } from '@supabase/supabase-js';

function extractResponseText(gJson) {
  const parts = gJson?.candidates?.[0]?.content?.parts || [];
  return parts
    .filter(p => p && !p.thought && typeof p.text === 'string')
    .map(p => p.text)
    .join('\n')
    .trim();
}

function parseJsonSafe(raw) {
  const cleaned = (raw || '').replace(/```json|```/g, '').trim();
  const m = cleaned.match(/\{[\s\S]*\}/);
  return m ? JSON.parse(m[0]) : JSON.parse(cleaned);
}

async function fetchWithTimeout(url, options, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const cronSecret = (process.env.CRON_SECRET || '').trim();
  if (cronSecret && req.headers?.authorization && req.headers.authorization !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const tgToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const tgChatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!geminiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

  const prodBase = (process.env.PUBLIC_APP_URL || 'https://monoplan-interior.vercel.app').trim().replace(/\/$/, '');
  const adminUrl = `${prodBase}/?admin=1`;
  const isSilent = req.query?.silent === '1';

  const now = new Date();
  const kstDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
  const dateTag = `${kstDate.getFullYear()}-${String(kstDate.getMonth() + 1).padStart(2, '0')}-${String(kstDate.getDate()).padStart(2, '0')}`;

  const supabase = (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
    ? createClient(process.env.SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY.trim())
    : null;

  let recentQAs = [];
  let currentCfg = {
    supervision_daily_rate: 130000,
    turnkey_margin_rate: 0.07,
    lino_3t_price: 76000,
    extra_wood_items: []
  };

  if (supabase) {
    try {
      const [{ data: qaRows }, { data: cfgRow }] = await Promise.all([
        supabase.from('qa_knowledge').select('topic, keywords, answer, source').order('created_at', { ascending: false }).limit(60),
        supabase.from('admin_config').select('*').eq('id', 'default').single()
      ]);
      if (Array.isArray(qaRows)) recentQAs = qaRows;
      if (cfgRow) currentCfg = cfgRow;
    } catch (e) {
      console.error('cron-learn load error:', e);
    }
  }

  const prompt = `당신은 경기도 화성시·수도권 아파트 리모델링 전문 회사 '성현건설(모노플랜)'의 자동 지식 수집 에이전트입니다.
Google 검색으로 최근 공개 노출된 한국 아파트 인테리어 리모델링 Q&A·추가금 분쟁·자재/공정 고민(블로그, 공개 커뮤니티, 가이드 등)을 찾아서, 원문을 복사하지 말고 성현건설 기준으로 정제하세요.

반드시 아래 두 가지로 분리해 응답하세요:
1. "qaItems" (최대 3개, 승인 없이 챗봇 지식 DB에 자동 축적할 일반 시공 판별 노하우)
   - 기존 등록 주제와 중복되지 않는 실전 질문 패턴과 현장 판별 기준·하자 예방 조언을 담으세요.
   - 가격은 확정 단가처럼 단정하지 말고 범위/판별 기준 위주로 작성하세요.
2. "approvalItems" (최대 2개, 대표님 승인이 필요한 신규 단가·옵션·가견적 꼬리 질문 제안)
   - 현재 모노플랜에 이미 있는 항목(시스템에어컨 선배관, 인덕션 전용선, 보일러 분배기, 바닥 샌딩 DM-06, 가스배관 폐전 DM-07, 식세기장 리폼 GG-09, 터닝도어, 로봇청소기 직배수장, 실링팬, 무몰딩, 히든도어, 라인조명, 현관 디딤석, 줄눈·탄성코트)은 제외하세요.
   - 정말 빠졌거나 추가금 분쟁이 잦은 경우에만 제안하고, 없으면 빈 배열 []로 두세요.

기존 최근 지식 주제: ${recentQAs.slice(0, 20).map(x => x.topic).filter(Boolean).join(', ') || '없음'}

반드시 아래 순수 JSON 형식으로만 응답하세요:
{
  "qaItems": [
    {
      "topic": "짧은 주제명",
      "keywords": ["키워드1", "키워드2", "키워드3"],
      "answer": "현장 판별 기준 + 하자/추가금 예방 조언 + 확인 포인트 (3~4문장)"
    }
  ],
  "approvalItems": [
    {
      "trade": "소속 공종명",
      "title": "제안 항목명",
      "suggestedUnitPrice": "예상 단가 및 단위 (예: 식당 18만 원)",
      "reason": "추가해야 하는 이유 1문장"
    }
  ]
}`;

  const models = ['gemini-helium', 'gemini-2.5-flash', 'gemini-3.5-flash-lite'];
  let result = null;
  let usedModel = null;
  let lastError = null;

  for (const model of models) {
    try {
      const genConfig = model === 'gemini-helium'
        ? { responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'LOW' } }
        : { responseMimeType: 'application/json', temperature: 0.25 };

      const gRes = await fetchWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            tools: [{ googleSearch: {} }],
            generationConfig: genConfig
          })
        },
        25000
      );
      const gJson = await gRes.json();
      if (!gRes.ok) {
        lastError = gJson?.error?.message || JSON.stringify(gJson);
        continue;
      }
      const raw = extractResponseText(gJson);
      if (!raw) {
        lastError = `empty response from ${model}`;
        continue;
      }
      result = parseJsonSafe(raw);
      usedModel = model;
      break;
    } catch (e) {
      lastError = String(e);
    }
  }

  if (!result) {
    return res.status(502).json({ error: '웹 공개 질문 자동 학습 실패', detail: lastError || 'unknown error' });
  }

  const qaItems = Array.isArray(result.qaItems) ? result.qaItems.slice(0, 3) : [];
  const approvalItems = Array.isArray(result.approvalItems) ? result.approvalItems.slice(0, 2) : [];

  // 1) 일반 Q&A는 승인 없이 qa_knowledge에 중복 방지 후 자동 축적
  let insertedQaCount = 0;
  if (supabase && qaItems.length > 0) {
    for (const item of qaItems) {
      const topic = String(item?.topic || '').trim();
      const answer = String(item?.answer || '').trim();
      if (!topic || answer.length < 20) continue;

      const normTopic = topic.toLowerCase();
      const normHead = answer.replace(/\s+/g, '').slice(0, 40).toLowerCase();
      const isDup = recentQAs.some(r =>
        String(r.topic || '').trim().toLowerCase() === normTopic ||
        String(r.answer || '').replace(/\s+/g, '').slice(0, 40).toLowerCase() === normHead
      );
      if (isDup) continue;

      try {
        await supabase.from('qa_knowledge').insert({
          topic,
          keywords: Array.isArray(item.keywords) ? item.keywords.slice(0, 8) : [],
          answer,
          source: 'web_auto'
        });
        recentQAs.unshift({ topic, answer, source: 'web_auto' });
        insertedQaCount += 1;
      } catch (e) {
        console.error('cron-learn qa insert error:', e);
      }
    }
  }

  // 2) 승인 필요한 단가/꼬리 질문 제안만 admin_config에 저장 + 텔레그램 발송
  let tgSent = false;
  if (approvalItems.length > 0 && supabase) {
    try {
      const rawWood = Array.isArray(currentCfg?.extra_wood_items) ? currentCfg.extra_wood_items : [];
      const prevEntry = rawWood.find(x => x && x.__type === 'cron_proposals');
      const otherEntries = rawWood.filter(x => !(x && x.__type === 'cron_proposals'));
      const stamp = Date.now().toString().slice(-5);
      const newProposals = approvalItems.map((it, idx) => ({
        id: `learn_${dateTag}_${stamp}_${idx + 1}`,
        createdAt: dateTag,
        status: 'pending',
        source: 'web_auto_learn',
        trade: it.trade || '기타',
        title: it.title || '신규 제안 항목',
        suggestedUnitPrice: it.suggestedUnitPrice || '실측 후 산정',
        reason: it.reason || ''
      }));
      const merged = [...newProposals, ...(Array.isArray(prevEntry?.items) ? prevEntry.items : [])].slice(0, 30);
      await supabase.from('admin_config').upsert({
        id: 'default',
        supervision_daily_rate: currentCfg.supervision_daily_rate ?? 130000,
        turnkey_margin_rate: currentCfg.turnkey_margin_rate ?? 0.07,
        lino_3t_price: currentCfg.lino_3t_price ?? 76000,
        extra_wood_items: [...otherEntries, { __type: 'cron_proposals', items: merged }]
      });
    } catch (e) {
      console.error('cron-learn proposal save error:', e);
    }
  }

  if (!isSilent && approvalItems.length > 0 && tgToken && tgChatId) {
    const lines = [
      `[모노플랜 자동학습 승인 요청 · ${dateTag}]`,
      `일반 시공 Q&A ${insertedQaCount}건은 챗봇 지식 DB에 자동 축적했습니다.`,
      ``,
      `대표님 승인이 필요한 단가·꼬리 질문 후보 ${approvalItems.length}건:`
    ];
    approvalItems.forEach((it, idx) => {
      lines.push(`${idx + 1}. [${it.trade}] ${it.title} (${it.suggestedUnitPrice})`);
      if (it.reason) lines.push(`   - ${it.reason}`);
    });
    lines.push(``);
    lines.push(`관리자 확인·반영: ${adminUrl}`);

    try {
      const tgRes = await fetchWithTimeout(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: tgChatId, text: lines.join('\n') })
      }, 10000);
      tgSent = tgRes.ok;
    } catch (e) {
      console.error('cron-learn tg error:', e);
    }
  }

  return res.status(200).json({
    ok: true,
    date: dateTag,
    model: usedModel,
    insertedQaCount,
    approvalCount: approvalItems.length,
    telegramSent: tgSent,
    approvalItems
  });
}
