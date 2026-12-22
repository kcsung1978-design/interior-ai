import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  const siteId = String(req.query?.site || '').trim();
  if (!siteId) {
    return res.status(400).json({ error: '현장 코드(site)가 필요합니다.' });
  }

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(200).json({ found: false, siteId });
  }

  try {
    const supabase = createClient(process.env.SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY.trim());
    const { data: adminConfig } = await supabase
      .from('admin_config')
      .select('extra_wood_items')
      .eq('id', 'default')
      .single();

    const rawWood = Array.isArray(adminConfig?.extra_wood_items) ? adminConfig.extra_wood_items : [];
    const erpEntry = rawWood.find(x => x && x.__type === 'erp_v68');
    const surveys = Array.isArray(erpEntry?.data?.surveys) ? erpEntry.data.surveys : [];
    const sv = surveys.find(s => s && s.id === siteId);

    if (!sv) {
      return res.status(200).json({ found: false, siteId });
    }

    const ct = sv.contract || {};
    const taxMode = ct.taxInvoiceMode === 'unissued' ? 'unissued' : 'issued';
    const defaultBank = taxMode === 'issued'
      ? '기업은행 40913407604016 (예금주: 성현건설)'
      : '토스뱅크 100085260434 (예금주: 김승유)';

    const schedDays = (sv.note && typeof sv.note.scheduleDays === 'object' && sv.note.scheduleDays) ? sv.note.scheduleDays : {};
    const rawTrades = Array.isArray(sv.customTrades) && sv.customTrades.length > 0
      ? sv.customTrades.map(t => ({
          name: String(t.name || '').trim(),
          days: Number(schedDays[String(t.name || '').trim()]) || Number(t.days) || 2,
          memo: ''
        }))
      : [
          { name: '철거·보양', days: Number(schedDays['철거·보양']) || 2 },
          { name: '설비·창호', days: Number(schedDays['설비·창호']) || 2 },
          { name: '목공·가벽', days: Number(schedDays['목공·가벽']) || 4 },
          { name: '전기·조명', days: Number(schedDays['전기·조명']) || 2 },
          { name: '타일·욕실', days: Number(schedDays['타일·욕실']) || 4 },
          { name: '필름·도배·바닥', days: Number(schedDays['필름·도배·바닥']) || 4 },
          { name: '가구·준공청소', days: Number(schedDays['가구·준공청소']) || 2 }
        ];
    const trades = rawTrades.map(t => ({ ...t, days: Math.max(1, Math.min(30, Number(t.days) || 2)) }));

    const checks = Array.isArray(sv.note?.checks)
      ? sv.note.checks.map(c => ({
          text: String(c.text || ''),
          done: !!c.done,
          stage: ['focus', 'pre', 'mid', 'post'].includes(c.stage) ? c.stage : ''
        }))
      : [];

    // 고객 공개 전용 계약 요약 (내부 실행원가·마진·거래처·거래명세표 절대 제외)
    const snap = ct.publicSnapshot && typeof ct.publicSnapshot === 'object' ? ct.publicSnapshot : null;
    const baseAmount = Number(ct.contractAmount) || (Array.isArray(sv.customTrades) ? sv.customTrades.reduce((s, t) => s + (Number(t.contractAmt) || 0), 0) : 0);
    const stripQty = (s) => String(s || '')
      .replace(/\s*\([^)]*(?:\d+(?:[.,]\d+)?\s*(?:㎡|m2|mm|cm|m|평|품|장|본|조|대|개|식|호실|회|박스|포|통)|H\s*[\d,]+)[^)]*\)/gi, '')
      .replace(/\d+(?:,\d{3})*(?:\.\d+)?\s*(?:품|대|장|본|조|개소|개|㎡|m2|평|식|회|박스|포|통(?!바)|호실)/gi, '')
      .replace(/\s*\+\s*\+\s*/g, ' + ')
      .replace(/\s*·\s*·\s*/g, ' · ')
      .replace(/^\s*[+·,/\-]+\s*|\s*[+·,/\-]+\s*$/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const items = snap && Array.isArray(snap.items) && snap.items.length
      ? snap.items.map(it => ({ name: stripQty(it.name) || String(it.name || ''), spec: stripQty(it.spec) || '일식 시공', amount: Number(it.amount) || 0 }))
      : (Array.isArray(sv.customTrades) ? sv.customTrades.map(t => ({ name: stripQty(t.name) || String(t.name || ''), spec: stripQty(t.memo) || '일식 시공', amount: Number(t.contractAmt) || 0 })) : []);

    const supplyTotal = items.length ? items.reduce((s, it) => s + it.amount, 0) : baseAmount;
    const vatAmount = taxMode === 'issued' ? Math.round(supplyTotal * 0.1) : 0;
    const totalAmount = supplyTotal + vatAmount;

    return res.status(200).json({
      found: true,
      site: {
        id: sv.id,
        siteName: String(sv.siteName || '현장'),
        pyeong: Number(sv.pyeong) || 0,
        startDate: String(sv.note?.startDate || ''),
        endDate: String(ct.endDate || ''),
        publicNotice: String(sv.note?.publicNotice || ''),
        isSigned: !!ct.isSigned,
        signatureStatus: ct.signatureStatus || (ct.isSigned ? 'signed' : 'none'),
        signedAt: ct.signedAt || '',
        signedByName: ct.signedByName || '',
        taxInvoiceMode: taxMode,
        bankInfo: String(ct.bankInfo || defaultBank),
        contract: {
          enabled: !!(snap || items.length > 0),
          supplyTotal,
          vatAmount,
          totalAmount,
          items,
          payments: (Array.isArray(ct.payments) ? ct.payments : (Array.isArray(snap?.payments) ? snap.payments : []))
            .map(p => ({ label: String(p.label || ''), dueDate: String(p.dueDate || ''), amount: Number(p.amount) || 0, paid: !!p.paid }))
            .filter(p => p.label),
          specialTerms: String(ct.specialTerms || ''),
          paymentChangeRequest: (ct.paymentChangeRequest && typeof ct.paymentChangeRequest === 'object') ? {
            status: String(ct.paymentChangeRequest.status || ''),
            requestedAt: String(ct.paymentChangeRequest.requestedAt || ''),
            resolvedAt: String(ct.paymentChangeRequest.resolvedAt || ''),
            requesterName: String(ct.paymentChangeRequest.requesterName || ''),
            memo: String(ct.paymentChangeRequest.memo || ''),
            proposedPayments: Array.isArray(ct.paymentChangeRequest.proposedPayments)
              ? ct.paymentChangeRequest.proposedPayments
                  .map(p => ({ label: String(p.label || ''), dueDate: String(p.dueDate || ''), amount: Number(p.amount) || 0 }))
                  .filter(p => p.label)
              : []
          } : null
        },
        trades,
        checks
      }
    });
  } catch (err) {
    console.error('note-public error:', err);
    return res.status(500).json({ error: '현장 일정 조회에 실패했습니다.' });
  }
}
