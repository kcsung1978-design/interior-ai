import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const action = String(body.action || 'sign').trim();
  const { siteId } = body;

  if (!siteId) {
    return res.status(400).json({ error: '현장 코드(siteId)가 필요합니다.' });
  }

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(500).json({ error: '서버 DB 설정이 필요합니다.' });
  }

  // 고객 지급조건 변경 요청 처리 (Vercel 12개 함수 제한 준수: 기존 엔드포인트 통합)
  if (action === 'payment_change_request') {
    const rawList = Array.isArray(body.proposedPayments) ? body.proposedPayments : [];
    const proposedPayments = rawList
      .slice(0, 10)
      .map((p, idx) => ({
        id: 'pr_' + (idx + 1),
        label: String(p?.label || '').trim().slice(0, 60),
        dueDate: String(p?.dueDate || '').trim().slice(0, 60),
        amount: Math.max(0, Math.round(Number(p?.amount) || 0)),
        paid: false
      }))
      .filter(p => p.label);

    if (!proposedPayments.length) {
      return res.status(400).json({ error: '최소 1개 이상의 지급조건 항목을 입력해 주세요.' });
    }

    const requesterName = String(body.requesterName || '').trim().slice(0, 40);
    const memo = String(body.memo || '').trim().slice(0, 500);

    try {
      const supabase = createClient(process.env.SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY.trim());
      const { data: cfg, error: loadErr } = await supabase
        .from('admin_config')
        .select('*')
        .eq('id', 'default')
        .single();
      if (loadErr || !cfg) throw loadErr || new Error('admin_config not found');

      const rawWood = Array.isArray(cfg.extra_wood_items) ? cfg.extra_wood_items : [];
      const erpEntry = rawWood.find(x => x && x.__type === 'erp_v68');
      if (!erpEntry || !erpEntry.data || !Array.isArray(erpEntry.data.surveys)) {
        return res.status(404).json({ error: '현장 데이터를 찾을 수 없습니다.' });
      }

      const erpData = erpEntry.data;
      const sv = erpData.surveys.find(s => s && s.id === siteId);
      if (!sv) {
        return res.status(404).json({ error: '해당 현장을 찾을 수 없습니다.' });
      }

      const requestedAt = new Date().toISOString();
      if (!sv.contract) sv.contract = {};
      const reqObj = {
        id: 'pcr_' + Date.now(),
        status: 'pending',
        requesterName,
        memo,
        proposedPayments,
        requestedAt
      };
      sv.contract.paymentChangeRequest = reqObj;

      if (!Array.isArray(erpData.notifications)) erpData.notifications = [];
      const proposedTotal = proposedPayments.reduce((s, p) => s + p.amount, 0);
      erpData.notifications.unshift({
        id: 'ntf_' + Date.now(),
        type: 'payment_change_request',
        siteId: sv.id,
        siteName: sv.siteName || '현장',
        requesterName: requesterName || sv.clientName || '고객',
        memo,
        proposedPayments,
        totalAmount: proposedTotal,
        createdAt: requestedAt,
        read: false
      });
      if (erpData.notifications.length > 50) erpData.notifications = erpData.notifications.slice(0, 50);

      const others = rawWood.filter(x => !(x && x.__type === 'erp_v68'));
      const nextWood = [...others, { __type: 'erp_v68', data: erpData, updatedAt: requestedAt }];

      const { error: saveErr } = await supabase
        .from('admin_config')
        .upsert({
          ...cfg,
          id: 'default',
          extra_wood_items: nextWood
        });
      if (saveErr) throw saveErr;

      // 텔레그램 즉시 알림 발송
      const tgToken = process.env.TELEGRAM_BOT_TOKEN;
      const tgChat = process.env.TELEGRAM_CHAT_ID;
      if (tgToken && tgChat) {
        const kstTime = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 16);
        const payLines = proposedPayments.map(p =>
          `  - ${p.label}: ${p.amount.toLocaleString('ko-KR')}원${p.dueDate ? ` (${p.dueDate})` : ''}`
        );
        const msg = [
          '💬 [모노플랜 지급조건 변경 요청]',
          `• 현장: ${sv.siteName || sv.id}`,
          `• 요청자: ${requesterName || sv.clientName || '고객'}`,
          '• 요청 지급조건:',
          ...payLines,
          `• 요청 합계: ${proposedTotal.toLocaleString('ko-KR')}원`,
          ...(memo ? [`• 요청 메모: ${memo}`] : []),
          `• 요청 시각: ${kstTime}`,
          `• 관리자 노트(확인/승인): https://monoplan-interior.vercel.app/admin-note?site=${encodeURIComponent(sv.id)}`,
          `• 고객 노트: https://monoplan-interior.vercel.app/note?site=${encodeURIComponent(sv.id)}`
        ].join('\n');
        try {
          await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: tgChat, text: msg })
          });
        } catch (tgErr) {
          console.error('Telegram notify failed:', tgErr);
        }
      }

      return res.status(200).json({ ok: true, paymentChangeRequest: reqObj });
    } catch (err) {
      console.error('payment_change_request error:', err);
      return res.status(500).json({ error: '지급조건 변경 요청 저장 중 오류가 발생했습니다.' });
    }
  }

  // 기본 동작: 고객 전자서명 저장
  const { signerName, signerPhone, signatureDataUrl } = body;

  if (!signerName || !signatureDataUrl) {
    return res.status(400).json({ error: '현장 코드, 서명자 성명, 서명이 모두 필요합니다.' });
  }
  if (!String(signatureDataUrl).startsWith('data:image/')) {
    return res.status(400).json({ error: '유효하지 않은 서명 이미지 형식입니다.' });
  }

  try {
    const supabase = createClient(process.env.SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY.trim());
    const { data: cfg, error: loadErr } = await supabase
      .from('admin_config')
      .select('*')
      .eq('id', 'default')
      .single();
    if (loadErr || !cfg) throw loadErr || new Error('admin_config not found');

    const rawWood = Array.isArray(cfg.extra_wood_items) ? cfg.extra_wood_items : [];
    const erpEntry = rawWood.find(x => x && x.__type === 'erp_v68');
    if (!erpEntry || !erpEntry.data || !Array.isArray(erpEntry.data.surveys)) {
      return res.status(404).json({ error: '현장 데이터를 찾을 수 없습니다.' });
    }

    const erpData = erpEntry.data;
    const sv = erpData.surveys.find(s => s && s.id === siteId);
    if (!sv) {
      return res.status(404).json({ error: '해당 현장을 찾을 수 없습니다.' });
    }

    const signedAt = new Date().toISOString();
    if (!sv.contract) sv.contract = {};
    sv.contract.isSigned = true;
    sv.contract.signatureStatus = 'signed';
    sv.contract.signedAt = signedAt;
    sv.contract.signedDate = signedAt.slice(0, 10);
    sv.contract.signedByName = String(signerName).trim();
    sv.contract.signedByPhone = String(signerPhone || '').trim();
    sv.contract.signatureDataUrl = String(signatureDataUrl).slice(0, 200000);

    // 관리자노트 알림 목록에 미확인 계약 완료 알림 누적
    if (!Array.isArray(erpData.notifications)) erpData.notifications = [];
    const taxMode = sv.contract.taxInvoiceMode === 'unissued' ? 'unissued' : 'issued';
    const baseAmt = Number(sv.contract.contractAmount) || 0;
    const totalAmt = taxMode === 'issued' ? Math.round(baseAmt * 1.1) : baseAmt;

    erpData.notifications.unshift({
      id: 'ntf_' + Date.now(),
      type: 'contract_signed',
      siteId: sv.id,
      siteName: sv.siteName || '현장',
      signerName: String(signerName).trim(),
      signerPhone: String(signerPhone || '').trim(),
      taxInvoiceMode: taxMode,
      totalAmount: totalAmt,
      signedAt,
      read: false
    });
    if (erpData.notifications.length > 50) erpData.notifications = erpData.notifications.slice(0, 50);

    const others = rawWood.filter(x => !(x && x.__type === 'erp_v68'));
    const nextWood = [...others, { __type: 'erp_v68', data: erpData, updatedAt: signedAt }];

    const { error: saveErr } = await supabase
      .from('admin_config')
      .upsert({
        ...cfg,
        id: 'default',
        extra_wood_items: nextWood
      });
    if (saveErr) throw saveErr;

    // 텔레그램 즉시 알림 발송 (토큰 설정된 경우)
    const tgToken = process.env.TELEGRAM_BOT_TOKEN;
    const tgChat = process.env.TELEGRAM_CHAT_ID;
    if (tgToken && tgChat) {
      const kstTime = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 16);
      const vatLabel = taxMode === 'issued' ? '세금계산서 발행 (VAT 포함)' : '세금계산서 미발행';
      const msg = [
        '✅ [모노플랜 전자계약 체결 완료]',
        `• 현장: ${sv.siteName || sv.id}`,
        `• 서명자: ${String(signerName).trim()}${signerPhone ? ` (${String(signerPhone).trim()})` : ''}`,
        `• 계약금액: ${totalAmt.toLocaleString('ko-KR')}원`,
        `• 부가세 구분: ${vatLabel}`,
        `• 서명 시각: ${kstTime}`,
        `• 관리자 노트: https://monoplan-interior.vercel.app/admin-note?site=${encodeURIComponent(sv.id)}`,
        `• 고객 노트: https://monoplan-interior.vercel.app/note?site=${encodeURIComponent(sv.id)}`
      ].join('\n');
      try {
        await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: tgChat, text: msg })
        });
      } catch (tgErr) {
        console.error('Telegram notify failed:', tgErr);
      }
    }

    return res.status(200).json({ ok: true, signedAt, totalAmount: totalAmt, taxInvoiceMode: taxMode });
  } catch (err) {
    console.error('note-sign error:', err);
    return res.status(500).json({ error: '계약 서명 저장 중 오류가 발생했습니다.' });
  }
}
