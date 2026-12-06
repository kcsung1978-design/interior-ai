import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { question, currentStep, quoteState } = req.body || {};
  if (!question) return res.status(400).json({ error: 'question is required' });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

  const prompt = `당신은 한국 아파트 인테리어 '박목수의 열린견적서' 및 '셀.인. My Home' 기준 AI 상담사입니다.
현재 단계: [${currentStep || '일반 상담'}]
현재 견적 상태: ${JSON.stringify(quoteState || {})}
사용자 질문: "${question}"

반드시 아래 순수 JSON 형식으로만 응답하세요:
{
  "answer": "사용자에게 줄 친절하고 구체적인 한국어 답변 (브랜드·단가 차이 포함, 3~4문장)",
  "dbEntry": {
    "topic": "질문 주제",
    "keywords": ["핵심키워드1", "핵심키워드2"],
    "answer": "동일 질문 재사용을 위한 요약 답변"
  }
}`;

  try {
    const gRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      }
    );
    const gJson = await gRes.json();
    const raw = gJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());

    if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && parsed?.dbEntry) {
      const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
      await supabase.from('qa_knowledge').insert({
        topic: parsed.dbEntry.topic || '자재/상담',
        keywords: parsed.dbEntry.keywords || [],
        answer: parsed.dbEntry.answer || parsed.answer,
        source: 'gemini_api'
      });
    }

    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({ error: 'AI processing failed', detail: String(err) });
  }
}
