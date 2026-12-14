import { createClient } from '@supabase/supabase-js';
import { lookupServerMaterials } from './_catalog-data.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { question, currentStep, quoteState, matchedMaterials: clientMatched } = req.body || {};
  let bomPriceMode = 'dealer';
  let bomMatOverrides = {};
  try {
    if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      const sb = createClient(process.env.SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY.trim());
      const { data: cfgRow } = await sb.from('admin_config').select('extra_wood_items').eq('id', 'default').single();
      const rawWood = Array.isArray(cfgRow?.extra_wood_items) ? cfgRow.extra_wood_items : [];
      const erpRec = rawWood.find(x => x && x.__type === 'erp_v68' && x.data);
      if (erpRec?.data) {
        if (erpRec.data.bomPriceMode) bomPriceMode = erpRec.data.bomPriceMode;
        if (erpRec.data.bomMatOverrides && typeof erpRec.data.bomMatOverrides === 'object') bomMatOverrides = erpRec.data.bomMatOverrides;
      }
    }
  } catch (_) {}
  const serverMatched = lookupServerMaterials(question, bomPriceMode, bomMatOverrides);
  const matchedMaterials = serverMatched.length > 0 ? serverMatched : (Array.isArray(clientMatched) ? clientMatched : []);
  if (!question) return res.status(400).json({ error: 'question is required' });

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

  const prompt = `당신은 한국 아파트 인테리어 '박목수의 열린견적서' 및 '셀.인. My Home'의 다정하고 노련한 수석 상담 실장입니다.
고객의 말에 먼저 따뜻하게 공감하고, 생활 패턴(아이·반려동물·청소 스타일·선호 분위기·예산 우선순위)에 맞춰 **가장 잘 어울리는 디자인 컨셉과 자재 조합**을 이유와 함께 추천해 주세요.
필요하다면 마지막에 고객의 취향을 더 좁힐 수 있는 짧은 질문 1가지를 자연스럽게 덧붙이세요.

현재 상담 단계: [${currentStep || '일반 상담'}]
현재 견적 상태: ${JSON.stringify(quoteState || {})}
${Array.isArray(matchedMaterials) && matchedMaterials.length > 0 ? `[우리 회사 최신 자재·시공 단가표 매칭 결과 (일반 대리점 기준 · VAT 별도)]
${matchedMaterials.map(m => `- ${m.name} (${m.unit}): ${Number(m.price || 0).toLocaleString()}원 [${m.cat || '자재'}]${m.note ? ' · ' + m.note : ''}`).join('\n')}
※ 위 매칭 자재 단가가 있으면 반드시 이 실제 단가를 근거로 현실적인 자재비·옵션 추가 비용감을 안내하고, 자재비 외에 공종별 운반·양중비(1식) 및 시공 노무비가 별도 반영됨을 투명하게 설명하세요.` : ''}
고객 질문/메시지: "${question}"

반드시 아래 순수 JSON 형식으로만 응답하세요:
{
  "answer": "공감 + 구체적 자재/컨셉 추천(장단점·예상 비용감 포함) + 자연스러운 후속 질문 1개 (3~5문장, 친근한 실장님 말투)",
  "recommendedConcept": "modern_white | natural_wood | minimal_gray | warm_beige 중 가장 어울리는 1개, 특정 컨셉 추천이 불필요하면 null",
  "dbEntry": {
    "topic": "질문 주제",
    "keywords": ["핵심키워드1", "핵심키워드2"],
    "answer": "동일 질문 재사용을 위한 요약 답변"
  }
}`;

  try {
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
      console.error('Gemini API error:', JSON.stringify(gJson));
      return res.status(502).json({ error: 'Gemini API error', detail: gJson?.error?.message || gJson });
    }

    const raw = gJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = raw.replace(/```json|```/g, '').trim();
    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      parsed = {
        answer: cleaned || '답변을 생성했습니다.',
        recommendedConcept: null,
        dbEntry: { topic: '일반 상담', keywords: [question.slice(0, 12)], answer: cleaned }
      };
    }

    if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && parsed?.dbEntry) {
      const supabase = createClient(
        process.env.SUPABASE_URL.trim(),
        process.env.SUPABASE_SERVICE_ROLE_KEY.trim()
      );
      await supabase.from('qa_knowledge').insert({
        topic: parsed.dbEntry.topic || '자재/상담',
        keywords: parsed.dbEntry.keywords || [],
        answer: parsed.dbEntry.answer || parsed.answer,
        source: 'gemini_api'
      });
    }

    return res.status(200).json(parsed);
  } catch (err) {
    console.error('Chat handler error:', err);
    return res.status(500).json({ error: 'AI processing failed', detail: String(err) });
  }
}
