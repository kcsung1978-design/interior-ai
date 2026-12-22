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

async function fetchWithTimeout(url, options, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiJson(geminiKey, prompt, { useSearch = false, timeoutMs = 22000 } = {}) {
  const models = ['gemini-helium', 'gemini-2.5-flash', 'gemini-3.5-flash-lite'];
  let lastError = null;
  for (const model of models) {
    try {
      const genConfig = model === 'gemini-helium'
        ? { responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'LOW' } }
        : { responseMimeType: 'application/json', temperature: 0.25 };

      const payload = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: genConfig
      };
      if (useSearch) payload.tools = [{ googleSearch: {} }];

      const gRes = await fetchWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
          body: JSON.stringify(payload)
        },
        timeoutMs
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
      return { data: parseJsonSafe(raw), model };
    } catch (e) {
      lastError = String(e);
    }
  }
  return { data: null, model: null, error: lastError || 'unknown error' };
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

  // 1단계: Google 검색으로 최근 한국 인테리어 카페·커뮤니티 실전 질문 3건 + 일반 시공 Q&A 수집
  const discoverPrompt = `당신은 경기도 화성시·수도권 인테리어 전문 회사 '성현건설(모노플랜)'의 자동 학습·QA 시뮬레이션 에이전트입니다.
Google 검색으로 최근 공개 노출된 한국 인테리어 카페·블로그·커뮤니티의 실제 리모델링 질문(구축 올수리 예산, 부분 시공, 샷시·확장·단열, 추가금 분쟁, 상가 철거·칸막이 등)을 찾으세요.

반드시 아래 세 가지를 순수 JSON으로 응답하세요:
1. "virtualCustomerQuestions" (정확히 3개): 실제 카페 고객 말투로 우리 챗봇에 바로 물어볼 까다로운 실전 질문 (예: 평수·상황·고민 포함 1~2문장)
2. "qaItems" (최대 2개): 기존 주제와 중복되지 않는 일반 시공 판별 노하우
3. "approvalItems" (최대 1개): 현재 모노플랜에 정말 빠진 단가/옵션/꼬리 질문이 있을 때만 제안 (없으면 [])

기존 최근 지식 주제: ${recentQAs.slice(0, 20).map(x => x.topic).filter(Boolean).join(', ') || '없음'}

JSON 형식:
{
  "virtualCustomerQuestions": ["질문1", "질문2", "질문3"],
  "qaItems": [
    { "topic": "짧은 주제명", "keywords": ["키워드1", "키워드2"], "answer": "현장 판별 기준 + 추가금/하자 예방 조언 (3~4문장)" }
  ],
  "approvalItems": [
    { "trade": "소속 공종명", "title": "제안 항목명", "suggestedUnitPrice": "예상 단가 및 단위", "reason": "추가 이유 1문장" }
  ]
}`;

  const step1 = await callGeminiJson(geminiKey, discoverPrompt, { useSearch: true, timeoutMs: 22000 });
  if (!step1.data) {
    return res.status(502).json({ error: '웹 공개 질문 자동 학습 실패', detail: step1.error });
  }

  const usedModel = step1.model;
  const virtualQuestions = Array.isArray(step1.data.virtualCustomerQuestions)
    ? step1.data.virtualCustomerQuestions.map(q => String(q || '').trim()).filter(Boolean).slice(0, 3)
    : [];

  let qaItems = Array.isArray(step1.data.qaItems) ? step1.data.qaItems.slice(0, 2) : [];
  let approvalItems = Array.isArray(step1.data.approvalItems) ? step1.data.approvalItems.slice(0, 1) : [];

  // 2단계: 가상 고객 질문을 실제 모노플랜 챗봇(/api/chat)에 병렬로 던져서 실제 답변 수집
  const simTranscripts = [];
  if (virtualQuestions.length > 0) {
    const simResults = await Promise.all(virtualQuestions.map(async (q) => {
      try {
        const cRes = await fetchWithTimeout(`${prodBase}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: q,
            currentStep: 1,
            quoteState: { pyeong: 32, grade: 'std' }
          })
        }, 12000);
        const cJson = await cRes.json().catch(() => ({}));
        const botAnswer = String(cJson.answer || cJson.reply || cJson.text || cJson.error || '(응답 없음)').slice(0, 700);
        return { question: q, status: cRes.status, answer: botAnswer };
      } catch (e) {
        return { question: q, status: 0, answer: `(호출 실패: ${String(e).slice(0, 80)})` };
      }
    }));
    simTranscripts.push(...simResults);
  }

  // 3단계: gemini-helium이 실제 챗봇 답변을 감사해 부족한 답변을 자동 보강 QA + 승인 제안으로 전환
  let simSummary = '';
  if (simTranscripts.length > 0) {
    const auditPrompt = `당신은 성현건설(모노플랜) 챗봇 품질 감사 AI입니다.
아래는 실제 카페형 가상 고객 질문 3건을 모노플랜 챗봇(/api/chat)에 직접 물어본 결과입니다.

${simTranscripts.map((t, i) => `[테스트 ${i + 1}]
- 가상 고객 질문: ${t.question}
- 챗봇 응답 (HTTP ${t.status}): ${t.answer}`).join('\n\n')}

답변이 어색하거나, 현장 판별 기준·추가금 안내가 부족하거나, 오류/빈 응답이 난 항목을 찾아내어 아래 JSON으로 반환하세요:
1. "summary": 오늘 가상 고객 3건 테스트 핵심 결과 1~2문장 요약
2. "fixedQaItems" (최대 2개): 챗봇이 더 정확하고 친절하게 답하도록 qa_knowledge DB에 자동 보강할 모범 답변
3. "approvalFixes" (최대 1개): 단가·옵션·상담 질문 자체를 수정해야 하는 경우에만 제안 (없으면 [])

JSON 형식:
{
  "summary": "요약 1~2문장",
  "fixedQaItems": [
    { "topic": "보강 주제명", "keywords": ["키워드1", "키워드2", "키워드3"], "answer": "보강된 모범 답변 (3~4문장)" }
  ],
  "approvalFixes": [
    { "trade": "상담질문 또는 공종명", "title": "수정 제안 제목", "suggestedUnitPrice": "단가 또는 질문 문구", "reason": "가상 고객 테스트에서 발견된 불편·오류 이유 1문장" }
  ]
}`;

    const step3 = await callGeminiJson(geminiKey, auditPrompt, { useSearch: false, timeoutMs: 18000 });
    if (step3.data) {
      simSummary = String(step3.data.summary || '').trim();
      if (Array.isArray(step3.data.fixedQaItems)) {
        qaItems = [...qaItems, ...step3.data.fixedQaItems.slice(0, 2)];
      }
      if (Array.isArray(step3.data.approvalFixes)) {
        approvalItems = [...approvalItems, ...step3.data.approvalFixes.slice(0, 1)];
      }
    }
  }

  // 4단계: 일반/보강 Q&A는 승인 없이 qa_knowledge에 중복 방지 후 자동 축적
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
          source: 'virtual_sim_auto'
        });
        recentQAs.unshift({ topic, answer, source: 'virtual_sim_auto' });
        insertedQaCount += 1;
      } catch (e) {
        console.error('cron-learn qa insert error:', e);
      }
    }
  }

  // 5단계: 승인 필요한 단가/상담질문 개선안만 admin_config [승인형 제안함]에 저장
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
        source: 'virtual_sim_learn',
        trade: it.trade || '상담질문',
        title: it.title || '신규 개선 제안',
        suggestedUnitPrice: it.suggestedUnitPrice || '질문·옵션 다듬기',
        reason: it.reason || ''
      }));
      const merged = [...newProposals, ...(Array.isArray(prevEntry?.items) ? prevEntry.items : [])].slice(0, 30);
      await supabase.from('admin_config').upsert({
        ...currentCfg,
        id: 'default',
        extra_wood_items: [...otherEntries, { __type: 'cron_proposals', items: merged }]
      });
    } catch (e) {
      console.error('cron-learn proposal save error:', e);
    }
  }

  // 6단계: 텔레그램 자동 리포트 발송 (가상 고객 테스트 요약 + 승인 후보)
  if (!isSilent && (insertedQaCount > 0 || approvalItems.length > 0) && tgToken && tgChatId) {
    const lines = [
      `🤖 [모노플랜 가상고객 자동학습 리포트 · ${dateTag}]`,
      `• 카페형 가상 고객 ${simTranscripts.length}건 챗봇 자동 테스트 완료`,
      ...(simSummary ? [`• 점검 요약: ${simSummary}`] : []),
      `• 챗봇 지식 DB 자동 보강: ${insertedQaCount}건 완료`
    ];
    if (approvalItems.length > 0) {
      lines.push('');
      lines.push(`대표님 승인이 필요한 개선 제안 ${approvalItems.length}건:`);
      approvalItems.forEach((it, idx) => {
        lines.push(`${idx + 1}. [${it.trade}] ${it.title} (${it.suggestedUnitPrice})`);
        if (it.reason) lines.push(`   - ${it.reason}`);
      });
    }
    lines.push('');
    lines.push(`관리자 확인·승인: ${adminUrl}`);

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
    simulatedCount: simTranscripts.length,
    simSummary,
    insertedQaCount,
    approvalCount: approvalItems.length,
    telegramSent: tgSent,
    approvalItems
  });
}
