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
  const isMonday = kstDate.getDay() === 1;
  const forcedMode = req.query?.mode || '';
  const isWeekly = forcedMode === 'weekly' || (!forcedMode && isMonday);

  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'interior-ai-peach.vercel.app';
  const adminUrl = `${proto}://${host}/?admin=1`;

  const prompt = isWeekly
    ? `당신은 대한민국 수도권(경기도 화성시 기준) 아파트 인테리어 표준견적 전담 AI 에이전트입니다.
오늘 날짜(${kstStr}) 기준으로 다음 두 가지를 조사해 텔레그램 알림용으로 깔끔하고 간결하게 정리해 주세요. (마크다운 기호 ** 나 # 대신 이모지와 줄바꿈 사용, 전체 1200자 이내)

[1. 주간 자재·인건비 시세 점검]
- 현재 모노플랜 기준 단가: 전체 실크(평당 11.1만), 공용 실크+방 합지(7.8만), 전체 광폭합지(4.8만), 강마루(10.5만), 장판 2.2T(4.2만), 붙박이장(자당 22만), 목문(조당 38만), 턴키 이윤 7%.
- 최근 수도권 자재(도배·바닥·샷시·욕실) 및 공정별 인건비(목공·도배·타일·전기) 변동 동향과 조정 검토가 필요한 항목 2~3개.

[2. 견적서 누락 항목 업데이트 제안]
- 모노플랜 15개 공종에서 실무상 빠지기 쉬운 세부 항목 2가지와 추천 단가.
- 각 항목마다 대표님이 관리자 AI에 그대로 입력해 승인·반영할 수 있는 한 줄 명령어 예시를 번호(1번, 2번...)로 제시.`
    : `당신은 대한민국 수도권(경기도 화성시 기준) 아파트 인테리어 표준견적 전담 AI 에이전트입니다.
오늘 날짜(${kstStr}) 기준으로 모노플랜 15개 공종 표준견적서(철거·설비, 샤시·확장·중문, 욕실, 가구, 전기, 조명, 도장, 바닥, 도배, 목공, 시트필름, 기타공사 + 특화시공)에서 실무상 누락되기 쉽거나 최근 고객 문의가 많은 세부 항목 2~3가지를 발굴해 텔레그램 알림용으로 간결하게 정리해 주세요. (마크다운 기호 ** 나 # 대신 이모지와 줄바꿈 사용, 전체 1000자 이내)

포함 내용:
1) 번호별 제안 항목명, 소속 공종, 추천 현실 단가(수도권 기준), 추가 이유
2) 대표님이 승인 시 관리자 AI에 바로 입력할 한 줄 반영 명령어`;

  let briefText = '';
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
          if (txt) {
            briefText = txt;
            modelUsed = model;
            break;
          }
        }
      } catch (e) {
        console.error(`cron-brief model ${model} error:`, e);
      }
    }
  }

  if (!briefText) {
    briefText = isWeekly
      ? `1. 목공·도배 인건비 점검: 최근 수도권 성수기 기준 목공/도배 일당 소폭 상승 추세 → 3.2T 장판 및 목공 단가 점검 권장\n2. 누락 검토 항목: 시스템에어컨 드레인·배관 보강(개소당 15만), 인덕션 전용선 증설(18만)`
      : `1. 인덕션 전용선 증설 (전기공사 · 추천 18만 원): 구축 아파트 주방 리모델링 시 필수 추가 항목\n2. 현관 디딤석·방화문 필름 보강 (타일/시트 · 추천 25만 원): 입구 마감 퀄리티 문의 다수`;
  }

  const headerTitle = isWeekly
    ? '📊 [모노플랜] 주간 자재·인건비 시세 & 승인 요청 리포트'
    : '🌅 [모노플랜] 매일 오전 7시 견적서 누락 항목 승인 제안';

  const telegramMsg = [
    headerTitle,
    `• 기준시각: ${kstStr}`,
    '',
    briefText.slice(0, 3200),
    '',
    `👉 승인·반영하러 가기 (관리자 AI):`,
    adminUrl
  ].join('\n');

  const tgRes = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: tgChatId, text: telegramMsg })
  });
  const tgJson = await tgRes.json().catch(() => ({}));

  return res.status(tgRes.ok ? 200 : 502).json({
    ok: tgRes.ok,
    mode: isWeekly ? 'weekly' : 'daily',
    modelUsed,
    telegramOk: tgRes.ok,
    telegramError: tgRes.ok ? null : (tgJson.description || 'telegram send failed')
  });
}
