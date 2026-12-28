import { createClient } from '@supabase/supabase-js';
import { ERP_TRADES, ERP_MASTER_ITEMS, DEFAULT_BOM_MATERIALS } from './_catalog-data.js';


async function callGeminiHeliumJson(apiKey, prompt, thinkingLevel = 'MEDIUM', fallbackTemp = 0.2) {
  const models = ['gemini-helium', 'gemini-2.5-flash', 'gemini-3.5-flash-lite'];
  let lastDetail = 'unknown error';
  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 22000);
    try {
      const genConfig = model === 'gemini-helium'
        ? { responseMimeType: 'application/json', thinkingConfig: { thinkingLevel } }
        : { responseMimeType: 'application/json', temperature: fallbackTemp };
      const gRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: genConfig
          })
        }
      );
      const gJson = await gRes.json();
      if (!gRes.ok) {
        lastDetail = gJson?.error?.message || JSON.stringify(gJson);
        continue;
      }
      const parts = gJson?.candidates?.[0]?.content?.parts || [];
      const raw = parts.filter(p => p && !p.thought && typeof p.text === 'string').map(p => p.text).join('\n').trim();
      const cleaned = raw.replace(/```json|```/g, '').trim();
      const match = cleaned.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(match ? match[0] : cleaned);
      return { ok: true, parsed, model };
    } catch (e) {
      lastDetail = String(e);
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, detail: lastDetail };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const {
    action, command, passcode, unitPrices, unitSpecs, turnkeyMarginRate,
    proposalTitle, proposalDetail, userIdea, history, proposalId, status,
    proposal, leadId, leadStatus, leadMemo, customQuestions, logEntry,
    erpState, surveyMemo
  } = req.body || {};

  if (process.env.ADMIN_PASSCODE && passcode !== process.env.ADMIN_PASSCODE.trim()) {
    return res.status(401).json({ error: '관리자 비밀번호가 일치하지 않습니다.' });
  }

  const supabase = (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
    ? createClient(process.env.SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY.trim())
    : null;

  async function loadCfg() {
    let cfg = { supervision_daily_rate: 130000, turnkey_margin_rate: 0.07, lino_3t_price: 72000, extra_wood_items: [] };
    if (supabase) {
      const { data } = await supabase.from('admin_config').select('*').eq('id', 'default').single();
      if (data) cfg = data;
    }
    return cfg;
  }

  async function saveCfg(cfg, nextWood) {
    if (!supabase) throw new Error('SUPABASE_URL 또는 SUPABASE_SERVICE_ROLE_KEY 환경변수가 설정되지 않았습니다.');
    // 1) 기존 default 행 업데이트 우선 (불필요한 컬럼 충돌 방지)
    const updPayload = {
      extra_wood_items: nextWood,
      turnkey_margin_rate: cfg.turnkey_margin_rate ?? 0.07
    };
    const { data: updData, error: updErr } = await supabase
      .from('admin_config')
      .update(updPayload)
      .eq('id', 'default')
      .select('id');
    if (updErr) {
      throw new Error('Supabase update 오류: ' + (updErr.message || JSON.stringify(updErr)));
    }
    if (Array.isArray(updData) && updData.length > 0) return;

    // 2) default 행이 없으면 신규 생성 (updated_at 생략해 스키마 차이에도 안전)
    const { error: insErr } = await supabase.from('admin_config').upsert({
      id: 'default',
      supervision_daily_rate: cfg.supervision_daily_rate ?? 130000,
      turnkey_margin_rate: cfg.turnkey_margin_rate ?? 0.07,
      lino_3t_price: cfg.lino_3t_price ?? 72000,
      extra_wood_items: nextWood
    });
    if (insErr) throw new Error('Supabase upsert 오류: ' + (insErr.message || JSON.stringify(insErr)));
  }


  // v69 Secure: Return protected 73-item catalog + 320-item material DB ONLY to authenticated admin
  if (action === 'get_protected_catalog') {
    return res.status(200).json({
      ok: true,
      trades: ERP_TRADES,
      masterItems: ERP_MASTER_ITEMS,
      bomMaterials: DEFAULT_BOM_MATERIALS
    });
  }


  // v111: Safe test-only reset (NEVER deletes real customer records)
  if (action === 'reset_test_consults') {
    try {
      let deletedCount = 0;
      let keptCount = 0;
      if (supabase) {
        const { data: allRows } = await supabase
          .from('consult_logs')
          .select('id, event_type, customer_name, customer_phone, address, summary');
        const testRe = /(테스트|test|홍길동|김철수|dummy|sample|010[- ]?0000|0000[- ]?0000|1111[- ]?1111)/i;
        const testIds = [];
        (allRows || []).forEach(r => {
          const hay = `${r.customer_name || ''} ${r.customer_phone || ''} ${r.address || ''}`;
          const isAnonymousConsult = r.event_type !== 'survey_request' && !String(r.customer_name || '').trim() && !String(r.customer_phone || '').trim();
          if (testRe.test(hay) || isAnonymousConsult) {
            testIds.push(r.id);
          } else {
            keptCount++;
          }
        });
        if (testIds.length > 0) {
          await supabase.from('consult_logs').delete().in('id', testIds);
          deletedCount = testIds.length;
        }
        const cfg = await loadCfg();
        const rawWood = Array.isArray(cfg.extra_wood_items) ? cfg.extra_wood_items : [];
        const cleaned = rawWood.filter(x => !(x && x.__type === 'cron_proposals'));
        await saveCfg(cfg, cleaned);
      }
      return res.status(200).json({
        ok: true,
        deletedCount,
        keptCount,
        summary: `테스트 기록 ${deletedCount}건만 정리했습니다. (실고객 ${keptCount}건 안전 보호 · 단가표/설정 유지)`
      });
    } catch (err) {
      console.error('reset_test_consults error:', err);
      return res.status(500).json({ error: '테스트 기록 정리 실패', detail: String(err) });
    }
  }

  // v112: Update lead address (현장명) directly from Admin Tab 1 & sync with report
  if (action === 'update_lead_address') {
    try {
      const targetId = Number(req.body?.leadId);
      const newAddress = String(req.body?.address || '').trim().slice(0, 120);
      if (!targetId || !newAddress) return res.status(400).json({ error: 'leadId and address are required' });
      if (supabase) {
        const { data: row } = await supabase.from('consult_logs').select('id, raw_payload, summary').eq('id', targetId).single();
        const prevPayload = (row && row.raw_payload && typeof row.raw_payload === 'object') ? row.raw_payload : {};
        const nextPayload = { ...prevPayload, address: newAddress, adminUpdatedAt: new Date().toISOString() };
        const nextSummary = row && row.summary
          ? String(row.summary).replace(/(현장주소\s*:\s*)([^\n]+)/, `$1${newAddress}`)
          : undefined;
        const upd = { address: newAddress, raw_payload: nextPayload };
        if (nextSummary !== undefined) upd.summary = nextSummary;
        const { error: uErr } = await supabase.from('consult_logs').update(upd).eq('id', targetId);
        if (uErr) return res.status(500).json({ error: '현장명 저장 실패', detail: uErr.message });
      }
      return res.status(200).json({ ok: true, leadId: targetId, address: newAddress });
    } catch (err) {
      console.error('update_lead_address error:', err);
      return res.status(500).json({ error: '현장명 수정 실패', detail: String(err) });
    }
  }

  // v111: Delete a single consult log by ID
  if (action === 'delete_consult_log') {
    try {
      const targetId = Number(req.body?.leadId);
      if (!targetId) return res.status(400).json({ error: 'leadId is required' });
      if (supabase) {
        await supabase.from('consult_logs').delete().eq('id', targetId);
      }
      return res.status(200).json({ ok: true, deletedId: targetId, summary: `#${targetId} 상담 기록이 삭제되었습니다.` });
    } catch (err) {
      console.error('delete_consult_log error:', err);
      return res.status(500).json({ error: '개별 상담 기록 삭제 실패', detail: String(err) });
    }
  }

  // v87: Load unified ERP state for /admin-note sync
  if (action === 'get_erp_state') {
    try {
      let erpData = null;
      let updatedAt = '';
      if (supabase) {
        const cfg = await loadCfg();
        const rawWood = Array.isArray(cfg.extra_wood_items) ? cfg.extra_wood_items : [];
        const entry = rawWood.find(x => x && x.__type === 'erp_v68');
        erpData = entry ? entry.data : null;
        updatedAt = entry?.updatedAt || cfg.updated_at || '';
      }
      return res.status(200).json({ ok: true, erpState: erpData, updatedAt });
    } catch (err) {
      console.error('get_erp_state error:', err);
      return res.status(500).json({ error: 'ERP 데이터 조회 실패', detail: String(err) });
    }
  }

  // v68: Save unified ERP state (73-item catalog overrides, dynamic items/trades, surveys, conditional questions)
  if (action === 'save_erp_state') {
    try {
      if (!erpState || typeof erpState !== 'object') {
        return res.status(400).json({ ok: false, error: '저장할 erpState 데이터가 비어 있습니다.' });
      }
      const cfg = await loadCfg();
      const rawWood = Array.isArray(cfg.extra_wood_items) ? cfg.extra_wood_items : [];
      const others = rawWood.filter(x => !(x && x.__type === 'erp_v68'));
      const savedAt = new Date().toISOString();
      const nextWood = [...others, { __type: 'erp_v68', data: erpState, updatedAt: savedAt }];
      if (typeof turnkeyMarginRate === 'number' && turnkeyMarginRate >= 0 && turnkeyMarginRate <= 0.5) {
        cfg.turnkey_margin_rate = turnkeyMarginRate;
      }
      await saveCfg(cfg, nextWood);
      return res.status(200).json({ ok: true, updatedAt: savedAt, summary: '단가표·등급·실측·발주 데이터가 서버 DB에 저장되었습니다.' });
    } catch (err) {
      console.error('save_erp_state error:', err);
      return res.status(500).json({ error: 'ERP 데이터 저장 실패', detail: String(err) });
    }
  }

  // v68: AI parser for on-site measurement text memo
  if (action === 'parse_survey_memo') {
    const memo = String(surveyMemo || '').trim();
    if (!memo) return res.status(400).json({ error: '실측 메모를 입력해 주세요.' });
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });
    try {
      const prompt = `당신은 대한민국 아파트 인테리어 현장 실측 적산 보조 AI입니다.
현장 소장이 적어둔 실측 메모를 분석해 공간별 치수(미터 단위)와 개소·길이 정보를 JSON으로 추출하세요.
메모에 없는 항목은 null로 두세요.

[현장 실측 메모]
"${memo}"

반드시 아래 순수 JSON으로만 응답하세요:
{
  "siteName": "현장명 또는 null",
  "pyeong": 숫자(공급평수) 또는 null,
  "ceilingH": 숫자(기본 천장고 m, 예 2.3) 또는 null,
  "rooms": [
    { "name": "공간명 (공용화장실/거실화장실->욕실1(거실), 안방화장실/부부욕실->욕실2(안방), 발코니/앞베란다->앞발코니, 뒷베란다/다용도실->뒷발코니, 그 외 거실/안방/작은방1/작은방2/주방/현관 등)", "w": 숫자(가로 m), "d": 숫자(세로 m), "h": 숫자(천장고 m 또는 null) }
  ],
  "counts": {
    "doors": 숫자(방문·욕실문 조) 또는 null,
    "acDrop": 숫자(에어컨 단내림 개소) 또는 null,
    "sinkM": 숫자(싱크대 길이 m, mm면 1000으로 나눔) 또는 null,
    "wardrobeJa": 숫자(붙박이장 자수, mm면 300으로 나눔) 또는 null,
    "shoeJa": 숫자(신발장 자수) 또는 null,
    "fridgeJa": 숫자(냉장고장·키큰장 자수) 또는 null,
    "curtainM": 숫자(커튼박스 길이 m) 또는 null,
    "indirectCount": 숫자(신발장·욕실장·커튼박스 간접등 개소) 또는 null,
    "filmM": 숫자(필름 시공 길이 m) 또는 null
  }
}`;
      const gOut = await callGeminiHeliumJson(apiKey, prompt, 'MEDIUM', 0.1);
      if (!gOut.ok) return res.status(502).json({ error: 'AI 메모 분석 실패', detail: gOut.detail });
      const parsed = gOut.parsed;
      return res.status(200).json({ ok: true, parsed });
    } catch (err) {
      return res.status(500).json({ error: '실측 메모 분석 오류', detail: String(err) });
    }
  }

  // Save or clear shared admin action logs (v67: PC & Mobile sync via Supabase)
  if (action === 'save_admin_log' || action === 'clear_admin_logs') {
    try {
      if (supabase) {
        const cfg = await loadCfg();
        const rawWood = Array.isArray(cfg.extra_wood_items) ? cfg.extra_wood_items : [];
        const existingLogEntry = rawWood.find(x => x && x.__type === 'admin_logs' && Array.isArray(x.items));
        const others = rawWood.filter(x => !(x && x.__type === 'admin_logs'));
        let nextLogs = [];
        if (action === 'save_admin_log' && logEntry && logEntry.msg) {
          const prevLogs = existingLogEntry ? existingLogEntry.items : [];
          nextLogs = [{ msg: String(logEntry.msg).slice(0, 400), at: String(logEntry.at || '') }, ...prevLogs].slice(0, 60);
        }
        await saveCfg(cfg, [...others, { __type: 'admin_logs', items: nextLogs }]);
        return res.status(200).json({ ok: true, logs: nextLogs });
      }
      return res.status(200).json({ ok: true, logs: [] });
    } catch (err) {
      return res.status(500).json({ error: 'Failed to sync admin logs', detail: String(err) });
    }
  }

  if (action === 'save_custom_questions') {
    try {
      if (supabase) {
        const cfg = await loadCfg();
        const rawWood = Array.isArray(cfg.extra_wood_items) ? cfg.extra_wood_items : [];
        const others = rawWood.filter(x => x && x.__type !== 'custom_questions');
        await saveCfg(cfg, [...others, { __type: 'custom_questions', items: customQuestions || {} }]);
      }
      return res.status(200).json({ ok: true, summary: '고객 상담 챗봇 질문이 서버 DB에 저장되었습니다.' });
    } catch (err) {
      return res.status(500).json({ error: '상담 질문 저장 실패', detail: String(err) });
    }
  }

  if (action === 'save_lead_status') {
    if (!leadId) return res.status(400).json({ error: 'leadId is required' });
    try {
      if (supabase) {
        const cfg = await loadCfg();
        const rawWood = Array.isArray(cfg.extra_wood_items) ? cfg.extra_wood_items : [];
        const prevEntry = rawWood.find(x => x && x.__type === 'lead_statuses');
        const prevItem = (prevEntry?.map || {})[String(leadId)] || {};
        const nextItem = {
          ...prevItem,
          status: leadStatus !== undefined ? (leadStatus || '신규') : (prevItem.status || '신규'),
          memo: leadMemo !== undefined ? String(leadMemo || '').slice(0, 160) : (prevItem.memo || ''),
          updatedAt: new Date().toISOString()
        };
        if (req.body?.viewedAt) nextItem.viewedAt = String(req.body.viewedAt);
        if (req.body?.sentAt) nextItem.sentAt = String(req.body.sentAt);
        const nextMap = { ...(prevEntry?.map || {}), [String(leadId)]: nextItem };
        const others = rawWood.filter(x => x && x.__type !== 'lead_statuses');
        await saveCfg(cfg, [...others, { __type: 'lead_statuses', map: nextMap }]);
      }
      return res.status(200).json({ ok: true, leadId, status: leadStatus || '신규', memo: leadMemo || '' });
    } catch (err) {
      return res.status(500).json({ error: '고객 상태 저장 실패', detail: String(err) });
    }
  }

  if (action === 'verify_passcode') {
    return res.status(200).json({ ok: true });
  }

  if (action === 'upsert_cron_proposal') {
    if (!proposal || !proposal.id) return res.status(400).json({ error: 'proposal is required' });
    try {
      if (supabase) {
        const cfg = await loadCfg();
        const rawWood = Array.isArray(cfg.extra_wood_items) ? cfg.extra_wood_items : [];
        const prevEntry = rawWood.find(x => x && x.__type === 'cron_proposals');
        const prevItems = Array.isArray(prevEntry?.items) ? prevEntry.items : [];
        const exists = prevItems.some(it => it && it.id === proposal.id);
        const nextItems = exists
          ? prevItems.map(it => it && it.id === proposal.id ? { ...it, ...proposal, status: 'pending', revisedByChat: true } : it)
          : [{ ...proposal, status: 'pending', revisedByChat: true }, ...prevItems].slice(0, 20);
        const otherEntries = rawWood.filter(x => x && x.__type !== 'cron_proposals');
        await saveCfg(cfg, [...otherEntries, { __type: 'cron_proposals', items: nextItems }]);
      }
      return res.status(200).json({ ok: true, proposal });
    } catch (err) {
      return res.status(500).json({ error: '제안 수정 저장 실패', detail: String(err) });
    }
  }

  if (action === 'save_unit_prices') {
    try {
      const cfg = await loadCfg();
      const existingWood = Array.isArray(cfg.extra_wood_items)
        ? cfg.extra_wood_items.filter(x => x && x.__type !== 'unit_prices')
        : [];
      const nextWood = [...existingWood, { __type: 'unit_prices', prices: unitPrices || {}, specs: unitSpecs || {} }];
      if (typeof turnkeyMarginRate === 'number' && turnkeyMarginRate >= 0 && turnkeyMarginRate <= 0.5) {
        cfg.turnkey_margin_rate = turnkeyMarginRate;
      }
      if (unitPrices && Number(unitPrices.floorLino32) > 0) {
        cfg.lino_3t_price = Number(unitPrices.floorLino32);
      }
      await saveCfg(cfg, nextWood);
      return res.status(200).json({ ok: true, summary: '공정별 단가표가 서버 DB에 저장되어 즉시 반영되었습니다.' });
    } catch (err) {
      return res.status(500).json({ error: '단가표 저장 실패', detail: String(err) });
    }
  }

  if (action === 'update_proposal_status') {
    if (!proposalId) return res.status(400).json({ error: 'proposalId is required' });
    try {
      if (supabase) {
        const cfg = await loadCfg();
        const rawWood = Array.isArray(cfg.extra_wood_items) ? cfg.extra_wood_items : [];
        const nextWood = rawWood.map(entry => {
          if (entry && entry.__type === 'cron_proposals' && Array.isArray(entry.items)) {
            return {
              ...entry,
              items: entry.items.map(it => it && it.id === proposalId ? { ...it, status: status || 'approved' } : it)
            };
          }
          return entry;
        });
        await saveCfg(cfg, nextWood);
      }
      return res.status(200).json({ ok: true, proposalId, status: status || 'approved' });
    } catch (err) {
      return res.status(500).json({ error: '제안 상태 저장 실패', detail: String(err) });
    }
  }

  if (action === 'compare_proposal') {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });
    try {
      const histText = Array.isArray(history) && history.length
        ? history.slice(-6).map(h => `${h.role === 'user' ? '관리자' : 'AI'}: ${h.text}`).join('\n')
        : '(첫 질문)';
      const prompt = `당신은 경기도 화성시·수도권 아파트 인테리어 리모델링 전문 회사(모노플랜)의 수석 견적·운영 컨설턴트입니다.
[검토 대상 제안]
- 제목: ${proposalTitle || '자유 주제 (견적 항목 추가·제외·단가 조정·상담 질문 개선)'}
- 상세: ${proposalDetail || '관리자가 입력한 변경 아이디어를 기준으로 비교'}
- 현재 턴키 이윤율: ${typeof turnkeyMarginRate === 'number' ? Math.round(turnkeyMarginRate * 1000) / 10 : 7}%

[이전 대화]
${histText}

[관리자 AI 수행 가능 범위 (v68 확장)]
- 수행 가능: ① 14개 공종 73개 품목 자재비·노무비·등급별 단가 수정, ② 전 공종 신규 품목 추가 및 신규 공종(1500번대~) 추가, ③ 턴키 이윤율·감리비 조정, ④ 상담 질문 문구·선택지 개선 제안.
- 수행 불가: 웹사이트 레이아웃/CSS 변경, 배포, 2D/3D 렌더링 엔진 수정 등 소스코드 변경.

[관리자 질문]
"${userIdea || '이 항목을 추가하거나 제외했을 때의 장단점을 비교해 주세요.'}"

반드시 순수 JSON 형식으로만 응답하세요:
{
  "is_unsupported": true 또는 false,
  "unsupported_reason": "수행 불가 시 사유 및 안내 (가능하면 빈 문자열)",
  "reply": "핵심 답변 요약 (2~3문장)",
  "apply_pros": ["장점 1", "장점 2"],
  "apply_cons": ["단점/리스크 1", "단점/리스크 2"],
  "skip_pros": ["현행 유지 장점 1", "장점 2"],
  "skip_cons": ["제외 리스크 1", "리스크 2"],
  "recommendation": "최종 실무 추천안 (1~2문장)",
  "ready_command": "승인 시 실행할 한 줄 명령어 (없으면 빈 문자열)",
  "revised_proposal": {
    "should_update": true 또는 false,
    "category": "소속 공종",
    "title": "제안 제목",
    "price_text": "단가 표기",
    "price_num": 0,
    "detail": "최종 반영 내용과 이유",
    "command": "실행 명령어"
  }
}`;
      const gOut = await callGeminiHeliumJson(apiKey, prompt, 'LOW', 0.4);
      if (!gOut.ok) return res.status(502).json({ error: 'Gemini API error', detail: gOut.detail });
      const parsed = gOut.parsed;
      return res.status(200).json({ ok: true, ...parsed });
    } catch (err) {
      return res.status(500).json({ error: '장단점 비교 분석 실패', detail: String(err) });
    }
  }

  if (!command) return res.status(400).json({ error: 'command is required' });
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

  try {
    const currentCfg = await loadCfg();
    let recentConsultContext = '';
    if (supabase) {
      try {
        const { data: recentLogs } = await supabase
          .from('consult_logs')
          .select('id, customer_name, pyeong, raw_payload, created_at')
          .order('created_at', { ascending: false })
          .limit(5);
        if (Array.isArray(recentLogs) && recentLogs.length) {
          const lines = recentLogs.map(r => {
            const p = r.raw_payload && typeof r.raw_payload === 'object' ? r.raw_payload : {};
            const extraNotes = Array.isArray(p.extraConsultNotes) ? p.extraConsultNotes : [];
            const notesText = extraNotes.map(n => `[${n.isPublic === false ? '내부·AI' : '고객공개'}] ${n.text}`).join(' / ');
            const memoText = p.memo ? `중점요청: ${p.memo}` : '';
            const adminMemoText = p.adminMemo ? `대표메모: ${p.adminMemo}` : '';
            const extra = [memoText, adminMemoText, notesText ? `오픈챗·통화 추가접수: ${notesText}` : ''].filter(Boolean).join(' | ');
            return `- #${r.id} ${r.customer_name || p.name || '고객'} (${p.pyeong || (r.pyeong ? r.pyeong + '평' : '')}): ${extra || '추가 메모 없음'}`;
          });
          recentConsultContext = `\n[최근 고객 상담 및 오픈챗·통화 추가 접수 내역]\n${lines.join('\n')}\n`;
        }
      } catch (_) {}
    }
    const prompt = `당신은 인테리어 견적·실행예산 웹앱(모노플랜 v110)의 관리자 AI 에이전트입니다.
관리자 수정 지시: "${command}"${recentConsultContext}

[직접 실행 가능 범위]
1. 감리비(supervision_daily_rate), 턴키 이윤율(turnkey_margin_rate)
2. 14개 공종 단가표 항목 단가·자재비·노무비 수정 (erpItemUpdate: { code: "예: FL-01", tier: "eco"|"std"|"pre", mat: 숫자 또는 null, lab: 숫자 또는 null, total: 숫자 또는 null, spec: "문자열 또는 null" })
3. 전 공종 신규 품목 추가 또는 신규 공종(1500번대~) 추가 (addCatalogItem: { tradeCode: "예: 1100 또는 1500", tradeName: "예: 1100 내장목공사", code: "예: WD-13", name: "품목명", spec: "규격", unit: "식/개소/M/㎡/평/자", mat: 숫자, lab: 숫자 })
4. 기존 호환 단가 키 수정 (unitPriceUpdates: { "key": 숫자 })

[수행 불가 범위]
화면 레이아웃/CSS 변경, DB SQL 스키마 변경, 배포 등 소스코드 수정만 "unsupported": true 로 응답하세요.

순수 JSON으로만 응답하세요:
{
  "unsupported": true 또는 false,
  "summary": "변경 내역 또는 수행 불가 사유 한국어 요약",
  "patch": {
    "supervision_daily_rate": 숫자 또는 null,
    "turnkey_margin_rate": 소수 또는 null,
    "lino_3t_price": 숫자 또는 null,
    "unitPriceUpdates": { "key": 숫자 } 또는 null,
    "erpItemUpdate": { "code": "FL-01", "tier": "std", "mat": 숫자, "lab": 숫자, "total": 숫자, "spec": null } 또는 null,
    "addCatalogItem": { "tradeCode": "1100", "tradeName": "1100 내장목공사", "code": "WD-13", "name": "항목명", "spec": "규격", "unit": "식", "mat": 숫자, "lab": 숫자 } 또는 null,
    "addWoodItem": { "name": "항목명", "price": 숫자 } 또는 null
  }
}`;

    const gOut = await callGeminiHeliumJson(apiKey, prompt, 'MEDIUM', 0.2);
    if (!gOut.ok) return res.status(502).json({ error: 'Gemini API error', detail: gOut.detail });
    const result = gOut.parsed;

    if (supabase && !result?.unsupported && result?.patch) {
      const p = result.patch;
      let nextWood = Array.isArray(currentCfg.extra_wood_items) ? [...currentCfg.extra_wood_items] : [];
      if (p.addWoodItem && p.addWoodItem.name) {
        nextWood.push({ name: String(p.addWoodItem.name), price: Number(p.addWoodItem.price) || 350000 });
      }
      if (p.unitPriceUpdates && typeof p.unitPriceUpdates === 'object' && Object.keys(p.unitPriceUpdates).length > 0) {
        const prevUp = nextWood.find(x => x && x.__type === 'unit_prices') || { __type: 'unit_prices', prices: {}, specs: {} };
        const cleanUpdates = {};
        for (const [k, v] of Object.entries(p.unitPriceUpdates)) {
          if (typeof v === 'number' && !isNaN(v) && v >= 0) cleanUpdates[k] = v;
        }
        nextWood = nextWood.filter(x => !(x && x.__type === 'unit_prices'));
        nextWood.push({ __type: 'unit_prices', prices: { ...(prevUp.prices || {}), ...cleanUpdates }, specs: prevUp.specs || {} });
      }
      if (p.erpItemUpdate || p.addCatalogItem) {
        const prevErp = nextWood.find(x => x && x.__type === 'erp_v68')?.data || {};
        const overrides = { ...(prevErp.catalogOverrides || {}) };
        const customItems = Array.isArray(prevErp.customCatalogItems) ? [...prevErp.customCatalogItems] : [];
        if (p.erpItemUpdate && p.erpItemUpdate.code) {
          const code = String(p.erpItemUpdate.code).toUpperCase();
          const tier = p.erpItemUpdate.tier || 'std';
          const prevOv = overrides[code] || {};
          const curTier = prevOv[tier] || {};
          const nextMat = typeof p.erpItemUpdate.mat === 'number' ? p.erpItemUpdate.mat : curTier.mat;
          const nextLab = typeof p.erpItemUpdate.lab === 'number' ? p.erpItemUpdate.lab : curTier.lab;
          overrides[code] = {
            ...prevOv,
            ...(p.erpItemUpdate.spec ? { spec: p.erpItemUpdate.spec } : {}),
            [tier]: {
              ...(typeof nextMat === 'number' ? { mat: nextMat } : {}),
              ...(typeof nextLab === 'number' ? { lab: nextLab } : {}),
              ...(typeof p.erpItemUpdate.total === 'number' && typeof nextMat !== 'number' && typeof nextLab !== 'number'
                ? { mat: Math.round(p.erpItemUpdate.total * 0.55), lab: Math.round(p.erpItemUpdate.total * 0.45) }
                : {})
            }
          };
        }
        if (p.addCatalogItem && p.addCatalogItem.name) {
          const ci = p.addCatalogItem;
          customItems.push({
            tradeCode: String(ci.tradeCode || '1500'),
            tradeName: String(ci.tradeName || `${ci.tradeCode || '1500'} 신규공사`),
            code: String(ci.code || `EX-${Date.now().toString().slice(-3)}`),
            name: String(ci.name),
            spec: String(ci.spec || '현장 표준 규격'),
            unit: String(ci.unit || '식'),
            std: [Number(ci.mat) || 150000, Number(ci.lab) || 150000]
          });
        }
        nextWood = nextWood.filter(x => !(x && x.__type === 'erp_v68'));
        nextWood.push({ __type: 'erp_v68', data: { ...prevErp, catalogOverrides: overrides, customCatalogItems: customItems }, updatedAt: new Date().toISOString() });
      }
      if (p.supervision_daily_rate != null) currentCfg.supervision_daily_rate = p.supervision_daily_rate;
      if (p.turnkey_margin_rate != null) currentCfg.turnkey_margin_rate = p.turnkey_margin_rate;
      if (p.lino_3t_price != null) currentCfg.lino_3t_price = p.lino_3t_price;
      await saveCfg(currentCfg, nextWood);
    }

    return res.status(200).json(result);
  } catch (err) {
    console.error('Admin agent error:', err);
    return res.status(500).json({ error: 'Admin agent failed', detail: String(err) });
  }
}
