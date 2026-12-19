import { createClient } from '@supabase/supabase-js';
import { lookupServerMaterials } from './_catalog-data.js';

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

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { question, currentStep, quoteState, matchedMaterials: clientMatched } = req.body || {};
  if (!question) return res.status(400).json({ error: 'question is required' });

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

  let bomPriceMode = 'dealer';
  let bomMatOverrides = {};
  let recentQAs = [];
  let pastQAs = [];
  const hasSupabase = !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  const supabase = hasSupabase
    ? createClient(process.env.SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY.trim())
    : null;

  if (supabase) {
    try {
      const { data: cfgRow } = await supabase.from('admin_config').select('extra_wood_items').eq('id', 'default').single();
      const rawWood = Array.isArray(cfgRow?.extra_wood_items) ? cfgRow.extra_wood_items : [];
      const erpRec = rawWood.find(x => x && x.__type === 'erp_v68' && x.data);
      if (erpRec?.data) {
        if (erpRec.data.bomPriceMode) bomPriceMode = erpRec.data.bomPriceMode;
        if (erpRec.data.bomMatOverrides && typeof erpRec.data.bomMatOverrides === 'object') bomMatOverrides = erpRec.data.bomMatOverrides;
      }
    } catch (_) {}

    // v82: 대소문자 무시 매칭 + 키워드 1개 이상 일치 시에만 admin/manual 가산점 부여
    try {
      const { data: qaRows } = await supabase
        .from('qa_knowledge')
        .select('topic, keywords, answer, source')
        .order('created_at', { ascending: false })
        .limit(60);
      if (Array.isArray(qaRows) && qaRows.length > 0) {
        recentQAs = qaRows;
        const qTokens = String(question)
          .toLowerCase()
          .replace(/[^가-힣a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter(w => w.length >= 2);
        const scored = qaRows.map(row => {
          const hay = `${row.topic || ''} ${(Array.isArray(row.keywords) ? row.keywords.join(' ') : '')} ${row.answer || ''}`.toLowerCase();
          let tokenScore = 0;
          qTokens.forEach(tok => { if (hay.includes(tok)) tokenScore += 2; });
          const bonus = tokenScore > 0 && (row.source === 'admin' || row.source === 'manual') ? 3 : 0;
          return { row, score: tokenScore + bonus };
        }).filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
        pastQAs = scored.map(x => x.row);
      }
    } catch (_) {}
  }

  const serverMatched = lookupServerMaterials(question, bomPriceMode, bomMatOverrides);
  const safeClientMatched = Array.isArray(clientMatched)
    ? clientMatched.filter(m => m && typeof m.name === 'string' && Number.isFinite(Number(m.price)) && Number(m.price) >= 0).slice(0, 12)
    : [];
  const matchedMaterials = serverMatched.length > 0 ? serverMatched : safeClientMatched;

  const prompt = `당신은 수도권 아파트·상가 리모델링을 직접 시공하는 '성현건설(모노플랜)'의 노련하고 따뜻한 수석 상담 실장입니다.
고객의 말에 먼저 공감한 뒤, 아래 3단계 실무 상담 원칙을 반드시 지켜 구체적이고 신뢰감 있게 답하세요.

[3단계 현장 실무 답변 원칙]
1. 현장 판별 기준 먼저 제시: 무조건 "된다/안 된다" 대신 실제 현장에서 확인해야 할 핵심 기준 1~2가지를 짚어주세요.
   - 거실 확장·샷시: 기존 발코니 외창이 단창이면 결로·외풍 때문에 24~26T 로이 이중창 교체가 필수이며, 최근 교체된 24T 이상 로이 이중창이면 실측 후 유지 가능. 일자형 발코니에서 거실만 확장할 경우 좌·우 비확장 발코니 연결부 단열 가벽·터닝도어(개소당 85만 원 선) 필수.
   - 구축 바닥·마루: 20년+ 구축 접착식 마루 철거 시 본드 제거 바닥 샌딩(평당 3만 원) 또는 수평몰탈(평당 6.5만 원)이 필요할 수 있음.
   - 인덕션·주방: 2005년 이전 구축·7kW급은 4sq·30A 전용선(27만 원)과 도시가스 배관 절단·폐전(8~15만 원), 600mm 식기세척기 하부장 리폼(18만 원) 연계 확인.
   - 시스템에어컨(구축): 천장 속 공간이 좁으면 단내림 목공(개소당 20.4만 원)과 선배관·드레인(45.5만 원) 필요.
   - 욕실: 타일 들뜸·배수 구배·20년 이상 구축 누수 우려 시 덧방 대신 올철거+방수 2회 권장.
2. 모노플랜 표준 단가 근거 비용감 안내: 아래 매칭 자재·시공 단가가 있으면 현실적인 예상 비용 범위를 투명하게 안내하세요(VAT 별도 기준).
3. 추가금·하자 예방 한 줄 조언 + 고객 상황을 좁히는 짧은 후속 질문 1개로 마무리하세요.

현재 상담 단계: [${currentStep || '일반 상담'}]
현재 견적 상태: ${JSON.stringify(quoteState || {})}
${matchedMaterials.length > 0 ? `[성현건설 모노플랜 최신 자재·시공 단가 매칭 결과 (VAT 별도)]
${matchedMaterials.map(m => `- ${m.name} (${m.unit || '식'}): ${Number(m.price || 0).toLocaleString()}원 [${m.cat || '자재'}]${m.note ? ' · ' + m.note : ''}`).join('\n')}` : ''}
${pastQAs.length > 0 ? `[과거 누적 상담 지식 참고 (일관성 유지·상황에 맞게 보완)]
${pastQAs.map((q, idx) => `${idx + 1}. [${q.topic}] ${q.answer}`).join('\n')}` : ''}
고객 질문/메시지: "${question}"

반드시 아래 순수 JSON 형식으로만 응답하세요:
{
  "answer": "공감 + 현장 판별 기준·예상 비용감·연계 공정 조언 + 자연스러운 후속 질문 1개 (4~6문장, 친근한 실장님 말투)",
  "recommendedConcept": "modern_white | natural_wood | minimal_gray | warm_beige 중 가장 어울리는 1개, 특정 컨셉 추천이 불필요하면 null",
  "dbEntry": {
    "topic": "질문 주제",
    "keywords": ["핵심키워드1", "핵심키워드2", "핵심키워드3"],
    "answer": "동일 질문 재사용을 위한 핵심 실무 요약 답변"
  }
}`;

  const models = ['gemini-helium', 'gemini-2.5-flash', 'gemini-3.5-flash-lite'];
  let lastError = null;

  for (const model of models) {
    try {
      const genConfig = model === 'gemini-helium'
        ? { responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'LOW' } }
        : { responseMimeType: 'application/json', temperature: 0.2 };
      const gRes = await fetchWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: genConfig
          })
        },
        20000
      );
      const gJson = await gRes.json();
      if (!gRes.ok) {
        lastError = gJson?.error?.message || JSON.stringify(gJson);
        console.warn(`chat.js fallback from ${model}:`, lastError);
        continue;
      }

      const raw = extractResponseText(gJson);
      if (!raw) {
        lastError = `empty response from ${model}`;
        continue;
      }

      let parsed;
      try {
        parsed = parseJsonSafe(raw);
      } catch {
        parsed = {
          answer: raw.slice(0, 1200),
          recommendedConcept: null,
          dbEntry: null
        };
      }
      parsed._model = model;

      // v82: 중복 저장 방지 (동일 주제·유사 본문이 최근 60건 안에 이미 있으면 INSERT 생략)
      if (supabase && parsed?.dbEntry?.answer && String(parsed.dbEntry.answer).trim().length >= 20) {
        try {
          const normTopic = String(parsed.dbEntry.topic || '').trim().toLowerCase();
          const normAnsHead = String(parsed.dbEntry.answer).replace(/\s+/g, '').slice(0, 40).toLowerCase();
          const isDup = recentQAs.some(r =>
            String(r.topic || '').trim().toLowerCase() === normTopic &&
            String(r.answer || '').replace(/\s+/g, '').slice(0, 40).toLowerCase() === normAnsHead
          );
          if (!isDup) {
            await supabase.from('qa_knowledge').insert({
              topic: parsed.dbEntry.topic || '자재/상담',
              keywords: Array.isArray(parsed.dbEntry.keywords) ? parsed.dbEntry.keywords.slice(0, 8) : [],
              answer: String(parsed.dbEntry.answer).trim(),
              source: model === 'gemini-helium' ? 'gemini_helium' : 'gemini_api'
            });
          }
        } catch (_) {}
      }

      return res.status(200).json(parsed);
    } catch (err) {
      lastError = String(err);
      console.warn(`chat.js error on ${model}:`, lastError);
    }
  }

  return res.status(502).json({ error: 'AI 상담 응답 생성 실패', detail: lastError || 'unknown error' });
}
