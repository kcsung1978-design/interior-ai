import { createClient } from '@supabase/supabase-js';

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtWon(n) {
  const num = Math.round(Number(n) || 0);
  return `${num.toLocaleString('ko-KR')}원`;
}

const SUBITEM_TEMPLATES = {
  '100': {
    ratios: [0.42, 0.45, 0.13],
    subs: [
      { suffix: 1, name: '확장 단열재·난방배관 자재', kind: 'mat' },
      { suffix: 2, name: '확장 목공·미장 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '양중·장비·폐기물 경비', kind: 'exp' }
    ]
  },
  '200': {
    ratios: [0.68, 0.22, 0.10],
    subs: [
      { suffix: 1, name: '외부·내부 샷시 창호 자재', kind: 'mat' },
      { suffix: 2, name: '창호 철거·설치·코킹 인건비', kind: 'lab' },
      { suffix: 3, name: '사다리차·양중·운반 경비', kind: 'exp' }
    ]
  },
  '300': {
    ratios: [0.68, 0.25, 0.07],
    subs: [
      { suffix: 1, name: '양변기·세면기·욕실장·거울 자재', kind: 'mat' },
      { suffix: 2, name: '위생도기 설치·배관 마감 인건비', kind: 'lab' },
      { suffix: 3, name: '운반·실리콘·부자재 경비', kind: 'exp' }
    ]
  },
  '400': {
    ratios: [0.70, 0.24, 0.06],
    subs: [
      { suffix: 1, name: '수전·샤워기·욕실 액세서리 자재', kind: 'mat' },
      { suffix: 2, name: '수전·부속 설치 인건비', kind: 'lab' },
      { suffix: 3, name: '배관 부속·소모 경비', kind: 'exp' }
    ]
  },
  '500': {
    ratios: [0.46, 0.44, 0.10],
    subs: [
      { suffix: 1, name: '벽·바닥 타일·본드·줄눈 자재', kind: 'mat' },
      { suffix: 2, name: '타일공·조공 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '타일 양중·폐기물·공구 경비', kind: 'exp' }
    ]
  },
  '600': {
    ratios: [0.72, 0.21, 0.07],
    subs: [
      { suffix: 1, name: '주방·붙박이장·신발장 제작 자재', kind: 'mat' },
      { suffix: 2, name: '가구 현장 설치·마감 인건비', kind: 'lab' },
      { suffix: 3, name: '운반·양중·실측 경비', kind: 'exp' }
    ]
  },
  '700': {
    ratios: [0.38, 0.54, 0.08],
    subs: [
      { suffix: 1, name: '전선·배선기구·스위치·콘센트 자재', kind: 'mat' },
      { suffix: 2, name: '전기 배선·증설 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '전기 부자재·잡경비', kind: 'exp' }
    ]
  },
  '800': {
    ratios: [0.62, 0.31, 0.07],
    subs: [
      { suffix: 1, name: '매입등·라인조명·간접등 기구 자재', kind: 'mat' },
      { suffix: 2, name: '조명 타공·결선 설치 인건비', kind: 'lab' },
      { suffix: 3, name: '운반·부속 경비', kind: 'exp' }
    ]
  },
  '900': {
    ratios: [0.36, 0.54, 0.10],
    subs: [
      { suffix: 1, name: '탄성코트·친환경 페인트 자재', kind: 'mat' },
      { suffix: 2, name: '도장 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '보양·장비 경비', kind: 'exp' }
    ]
  },
  '1000': {
    ratios: [0.60, 0.32, 0.08],
    subs: [
      { suffix: 1, name: '바닥재(마루·장판·타일) 자재', kind: 'mat' },
      { suffix: 2, name: '바닥 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '접착제·걸레받이·양중 경비', kind: 'exp' }
    ]
  },
  '1100': {
    ratios: [0.44, 0.49, 0.07],
    subs: [
      { suffix: 1, name: '벽지·부직포·풀 자재', kind: 'mat' },
      { suffix: 2, name: '도배사 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '부자재·폐지 정리 경비', kind: 'exp' }
    ]
  },
  '1200': {
    ratios: [0.48, 0.44, 0.08],
    subs: [
      { suffix: 1, name: '목문·문틀·석고보드·각재 자재', kind: 'mat' },
      { suffix: 2, name: '목수 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '타카·본드·양중 경비', kind: 'exp' }
    ]
  },
  '1300': {
    ratios: [0.12, 0.62, 0.26],
    subs: [
      { suffix: 1, name: '철거 소모품·보양·설비 자재', kind: 'mat' },
      { suffix: 2, name: '철거·설비 인력·장비 시공 노무비', kind: 'lab' },
      { suffix: 3, name: '폐기물 반출·처리 경비', kind: 'exp' }
    ]
  },
  '1400': {
    ratios: [0.38, 0.55, 0.07],
    subs: [
      { suffix: 1, name: '인테리어 필름·프라이머 자재', kind: 'mat' },
      { suffix: 2, name: '필름 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '퍼티·샌딩·잡경비', kind: 'exp' }
    ]
  },
  '1500': {
    ratios: [0.30, 0.45, 0.25],
    subs: [
      { suffix: 1, name: '현장 보양재·입주청소·소모 자재', kind: 'mat' },
      { suffix: 2, name: '보양·입주청소·마감 정리 노무비', kind: 'lab' },
      { suffix: 3, name: '현장 관리·잡경비', kind: 'exp' }
    ]
  }
};

function buildDefaultDetailedItems(quoteRows = []) {
  const items = [];
  quoteRows.forEach((r, idx) => {
    const code = String(r.code || ((idx + 1) * 100));
    const total = Math.round(Number(r.turnkeyBase) || 0);
    if (r.excluded || total <= 0) return;
    const tpl = SUBITEM_TEMPLATES[code] || {
      ratios: [0.50, 0.40, 0.10],
      subs: [
        { suffix: 1, name: `${r.name} 자재비`, kind: 'mat' },
        { suffix: 2, name: `${r.name} 시공 노무비`, kind: 'lab' },
        { suffix: 3, name: `${r.name} 부대 경비`, kind: 'exp' }
      ]
    };
    const [mr, lr] = tpl.ratios;
    const mat = Math.round((total * mr) / 1000) * 1000;
    const lab = Math.round((total * lr) / 1000) * 1000;
    const exp = Math.max(0, total - mat - lab);
    const baseNum = parseInt(code, 10) || ((idx + 1) * 100);
    tpl.subs.forEach(s => {
      items.push({
        catCode: code,
        catName: r.name || `공종 ${code}`,
        itemCode: String(baseNum + s.suffix),
        name: s.name,
        spec: r.spec || '-',
        material: s.kind === 'mat' ? mat : 0,
        labor: s.kind === 'lab' ? lab : 0,
        expense: s.kind === 'exp' ? exp : 0
      });
    });
  });
  return items;
}

function calcTotals(detailedItems = [], marginRate = 0.07, includeVat = true) {
  let totalMaterial = 0;
  let totalLabor = 0;
  let totalExpense = 0;
  detailedItems.forEach(it => {
    totalMaterial += Math.max(0, Math.round(Number(it.material) || 0));
    totalLabor += Math.max(0, Math.round(Number(it.labor) || 0));
    totalExpense += Math.max(0, Math.round(Number(it.expense) || 0));
  });
  const rawTurnkey = totalMaterial + totalLabor + totalExpense;
  const mRate = Number.isFinite(Number(marginRate)) ? Number(marginRate) : 0.07;
  const marginAmt = Math.round(rawTurnkey * mRate);
  const vatTurnkey = includeVat ? Math.round((rawTurnkey + marginAmt) * 0.1) : 0;
  const finalTurnkey = Math.floor((rawTurnkey + marginAmt + vatTurnkey) / 1000) * 1000;
  return { totalMaterial, totalLabor, totalExpense, rawTurnkey, marginRate: mRate, marginAmt, includeVat: !!includeVat, vatTurnkey, finalTurnkey };
}

function getBaseUrl(req) {
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'monoplan-interior.vercel.app';
  return `${proto}://${host}`;
}

export default async function handler(req, res) {
  const sbUrl = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const sbKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!sbUrl || !sbKey) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(500).send('<h3>Supabase 환경변수가 설정되지 않았습니다.</h3>');
  }
  const supabase = createClient(sbUrl, sbKey);

  // POST: Save admin-edited 재·노·경 detailed items directly to Supabase consult_logs
  if (req.method === 'POST') {
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const serverPass = (process.env.ADMIN_PASSCODE || '').trim();
      if (serverPass && String(body.passcode || '').trim() !== serverPass) {
        return res.status(401).json({ error: '관리자 비밀번호가 일치하지 않습니다.' });
      }
      const id = body.id;
      if (!id) return res.status(400).json({ error: '견적서 id가 필요합니다.' });

      const { data: row, error: fetchErr } = await supabase
        .from('consult_logs')
        .select('*')
        .eq('id', id)
        .single();
      if (fetchErr || !row) {
        return res.status(404).json({ error: '해당 견적서 문서를 찾을 수 없습니다.' });
      }

      const rawItems = Array.isArray(body.detailedItems) ? body.detailedItems : [];
      const cleanItems = rawItems.map((it, idx) => ({
        catCode: String(it.catCode || '1500').trim(),
        catName: String(it.catName || '기타공사').trim(),
        itemCode: String(it.itemCode || String(idx + 1)).trim(),
        name: String(it.name || '세부 항목').trim(),
        spec: String(it.spec || '-').trim(),
        material: Math.max(0, Math.round(Number(it.material) || 0)),
        labor: Math.max(0, Math.round(Number(it.labor) || 0)),
        expense: Math.max(0, Math.round(Number(it.expense) || 0))
      }));

      const marginRate = body.marginRate !== undefined ? Number(body.marginRate) : 0.07;
      const includeVat = body.includeVat !== undefined ? !!body.includeVat : true;
      const totals = calcTotals(cleanItems, marginRate, includeVat);

      const prevPayload = row.raw_payload || {};
      const cleanPyeongStr = body.pyeong !== undefined && String(body.pyeong).trim()
        ? (String(body.pyeong).trim().endsWith('평') ? String(body.pyeong).trim() : `${String(body.pyeong).trim()}평`)
        : (prevPayload.pyeong || '');
      const updatedPayload = {
        ...prevPayload,
        ...(cleanPyeongStr ? { pyeong: cleanPyeongStr } : {}),
        detailedItems: cleanItems,
        marginRate: totals.marginRate,
        includeVat: totals.includeVat,
        adminMemo: body.adminMemo !== undefined ? String(body.adminMemo) : (prevPayload.adminMemo || ''),
        extraConsultNotes: Array.isArray(body.extraConsultNotes)
          ? body.extraConsultNotes
              .filter(n => n && String(n.text || '').trim())
              .slice(0, 50)
              .map((n, i) => ({
                id: String(n.id || `note_${Date.now()}_${i}`),
                text: String(n.text).trim().slice(0, 1500),
                isPublic: n.isPublic !== false,
                createdAt: String(n.createdAt || new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }))
              }))
          : (Array.isArray(prevPayload.extraConsultNotes) ? prevPayload.extraConsultNotes : []),
        finalTurnkey: totals.finalTurnkey,
        turnkeyText: fmtWon(totals.finalTurnkey),
        adminUpdatedAt: new Date().toISOString()
      };

      const { error: updErr } = await supabase
        .from('consult_logs')
        .update({ raw_payload: updatedPayload })
        .eq('id', id);
      if (updErr) {
        return res.status(500).json({ error: '견적서 저장 실패', detail: updErr.message });
      }

      const reportUrl = `${getBaseUrl(req)}/api/report?id=${encodeURIComponent(id)}`;
      return res.status(200).json({ ok: true, id, reportUrl, totals, updatedAt: updatedPayload.adminUpdatedAt });
    } catch (err) {
      return res.status(500).json({ error: '서버 오류', detail: String(err) });
    }
  }

  // GET: Health check, JSON data for Admin Editor, or printable HTML report
  const id = req.query?.id;
  if (!id) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(400).send('<h3>잘못된 견적서 링크입니다. (id 누락)</h3>');
  }

  try {
    if (id === 'health') {
      const { data: chk, error: chkErr } = await supabase.from('consult_logs').select('id').limit(1);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      if (chkErr) {
        return res.status(500).send(`Supabase 연결 오류: ${chkErr.message}`);
      }
      return res.status(200).send(`Supabase 연결 정상! (consult_logs 접근 성공, 현재 샘플 수: ${(chk || []).length})`);
    }

    const { data: row, error } = await supabase
      .from('consult_logs')
      .select('*')
      .eq('id', id)
      .single();

    if (error || !row) {
      if (req.query?.format === 'json') {
        return res.status(404).json({ error: '해당 견적서 문서를 찾을 수 없습니다.' });
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(404).send('<h3>해당 견적서·방문요청 문서를 찾을 수 없습니다.</h3>');
    }

    const p = row.raw_payload || {};
    const rows = Array.isArray(p.quoteRows) ? p.quoteRows : [];
    const detailedItems = Array.isArray(p.detailedItems) && p.detailedItems.length > 0
      ? p.detailedItems
      : buildDefaultDetailedItems(rows);
    const marginRate = p.marginRate !== undefined ? Number(p.marginRate) : 0.07;
    const includeVat = p.includeVat !== undefined ? !!p.includeVat : true;
    const totals = calcTotals(detailedItems, marginRate, includeVat);

    if (req.query?.format === 'json') {
      return res.status(200).json({
        ok: true,
        id: row.id,
        createdAt: row.created_at,
        adminUpdatedAt: p.adminUpdatedAt || null,
        customer: {
          name: p.name || row.customer_name || '',
          phone: p.phone || row.customer_phone || '',
          address: p.address || row.address || '',
          pyeong: p.pyeong || (row.pyeong ? `${row.pyeong}평` : ''),
          rooms: p.rooms || 0,
          baths: p.baths || 0,
          date: p.date || '',
          concept: p.concept || '',
          memo: p.memo || ''
        },
        quoteRows: rows,
        chatSummary: Array.isArray(p.chatSummary) ? p.chatSummary : [],
        fullChatLog: Array.isArray(p.fullChatLog) ? p.fullChatLog : [],
        detailedItems,
        marginRate: totals.marginRate,
        includeVat: totals.includeVat,
        adminMemo: p.adminMemo || '',
        extraConsultNotes: Array.isArray(p.extraConsultNotes) ? p.extraConsultNotes : [],
        totals
      });
    }

    const kst = new Date(row.created_at || Date.now()).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
    const updatedKst = p.adminUpdatedAt
      ? new Date(p.adminUpdatedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
      : '';
    const chatSummary = Array.isArray(p.chatSummary) ? p.chatSummary : [];
    const phoneClean = String(p.phone || row.customer_phone || '').replace(/[^0-9]/g, '');

    // Group detailedItems by category for hierarchical 100 -> 101, 102, 103 display
    const grouped = [];
    const groupMap = new Map();
    detailedItems.forEach(it => {
      const key = `${it.catCode}::${it.catName}`;
      if (!groupMap.has(key)) {
        const g = { catCode: it.catCode, catName: it.catName, items: [], mat: 0, lab: 0, exp: 0 };
        groupMap.set(key, g);
        grouped.push(g);
      }
      const g = groupMap.get(key);
      const m = Math.max(0, Math.round(Number(it.material) || 0));
      const l = Math.max(0, Math.round(Number(it.labor) || 0));
      const e = Math.max(0, Math.round(Number(it.expense) || 0));
      g.items.push({ ...it, material: m, labor: l, expense: e, sum: m + l + e });
      g.mat += m;
      g.lab += l;
      g.exp += e;
    });

    const detailRowsHtml = grouped.length
      ? grouped.map(g => {
          const gSum = g.mat + g.lab + g.exp;
          const headerRow = `
            <tr style="background:#f6f4ef;border-top:2px solid #d6cfc2;border-bottom:1px solid #e7e1d6;">
              <td style="padding:8px 6px;font-family:monospace;font-weight:800;color:#8c4a19;">${esc(g.catCode)}</td>
              <td style="padding:8px 6px;font-weight:800;color:#231914;">${esc(g.catName)}</td>
              <td style="padding:8px 6px;text-align:right;font-weight:700;color:#44403c;">${fmtWon(g.mat)}</td>
              <td style="padding:8px 6px;text-align:right;font-weight:700;color:#44403c;">${fmtWon(g.lab)}</td>
              <td style="padding:8px 6px;text-align:right;font-weight:700;color:#44403c;">${fmtWon(g.exp)}</td>
              <td style="padding:8px 6px;text-align:right;font-weight:800;color:#231914;">${fmtWon(gSum)}</td>
            </tr>`;
          const subRows = g.items.map(s => `
            <tr style="border-bottom:1px solid #f0ebe2;">
              <td style="padding:6px 6px 6px 14px;font-family:monospace;font-size:11.5px;color:#78716c;">${esc(s.itemCode)}</td>
              <td style="padding:6px 6px;color:#292524;">
                <div>${esc(s.name)}</div>
                ${s.spec && s.spec !== '-' ? `<div style="font-size:11px;color:#78716c;">${esc(s.spec)}</div>` : ''}
              </td>
              <td style="padding:6px 6px;text-align:right;color:#57534e;">${s.material ? fmtWon(s.material) : '-'}</td>
              <td style="padding:6px 6px;text-align:right;color:#57534e;">${s.labor ? fmtWon(s.labor) : '-'}</td>
              <td style="padding:6px 6px;text-align:right;color:#57534e;">${s.expense ? fmtWon(s.expense) : '-'}</td>
              <td style="padding:6px 6px;text-align:right;font-weight:600;color:#1c1917;">${fmtWon(s.sum)}</td>
            </tr>`).join('');
          return headerRow + subRows;
        }).join('')
      : `<tr><td colspan="6" style="padding:14px;text-align:center;color:#78716c;">상세 공종 내역이 없습니다.</td></tr>`;

    const fullChatLog = Array.isArray(p.fullChatLog) ? p.fullChatLog : [];
    const confirmedScopeHtml = grouped.length
      ? grouped.map(g => {
          const specs = Array.from(new Set(g.items.map(s => s.spec).filter(sp => sp && sp !== '-'))).join(' · ');
          const gSum = g.mat + g.lab + g.exp;
          return `<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 10px;background:#faf8f5;border:1px solid #ece6dc;border-radius:8px;font-size:12.5px;">
            <div><strong style="color:#8c4a19;">${esc(g.catName)}</strong> <span style="color:#292524;">${esc(specs || '표준 시공')}</span></div>
            <div style="font-weight:800;color:#231914;white-space:nowrap;">${fmtWon(gSum)}</div>
          </div>`;
        }).join('')
      : `<div style="color:#78716c;font-size:12.5px;">확정 공종 정보가 없습니다.</div>`;

    const chatHtml = chatSummary.length
      ? chatSummary.map(line => `<li style="margin-bottom:4px;">${esc(line)}</li>`).join('')
      : `<li style="color:#78716c;">${esc(p.snapshot || row.summary || '요약 정보 없음')}</li>`;

    const fullLogHtml = fullChatLog.length
      ? fullChatLog.map(m => {
          const isUser = m.role === 'user';
          const badge = isUser
            ? `<span style="display:inline-block;background:#fef3c7;color:#92400e;font-weight:800;font-size:10.5px;padding:1px 6px;border-radius:6px;margin-right:6px;">고객${m.source === 'quick' ? '·비교창' : ''}</span>`
            : `<span style="display:inline-block;background:#e0e7ff;color:#3730a3;font-weight:800;font-size:10.5px;padding:1px 6px;border-radius:6px;margin-right:6px;">AI</span>`;
          return `<div style="padding:5px 8px;border-bottom:1px solid #f0ebe2;font-size:12px;line-height:1.55;">${badge}${esc(m.text || '')}</div>`;
        }).join('')
      : '';

    const extraConsultNotes = Array.isArray(p.extraConsultNotes) ? p.extraConsultNotes : [];
    const publicExtraNotes = extraConsultNotes.filter(n => n && n.isPublic !== false && String(n.text || '').trim());
    const publicExtraNotesHtml = publicExtraNotes.length
      ? `<div style="background:#ecfdf5;border:1.5px solid #10b981;border-radius:10px;padding:10px 12px;margin-bottom:10px;font-size:12.5px;">
          <div style="font-weight:800;color:#065f46;margin-bottom:6px;">📞 오픈챗·통화 추가 협의사항 (${publicExtraNotes.length}건)</div>
          <ul style="margin:0;padding-left:18px;line-height:1.65;color:#1c1917;">
            ${publicExtraNotes.map(n => `<li><span>${esc(n.text)}</span> <span style="font-size:11px;color:#047857;">(${esc(n.createdAt || '')})</span></li>`).join('')}
          </ul>
        </div>`
      : '';

    const initEditorJson = JSON.stringify({
      id: row.id,
      pyeong: String(p.pyeong || (row.pyeong ? `${row.pyeong}평` : '')),
      detailedItems,
      marginRate: totals.marginRate,
      includeVat: totals.includeVat,
      adminMemo: p.adminMemo || '',
      extraConsultNotes
    }).replace(/</g, '\u003c');

    const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>모노플랜 재·노·경 상세견적서 #${esc(row.id)}</title>
  <style>
    body { margin:0; padding:16px; background:#f6f4ef; font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif; color:#231914; }
    .doc { max-width:860px; margin:0 auto; background:#fff; border:1px solid #e7e1d6; border-radius:20px; overflow:hidden; box-shadow:0 6px 24px rgba(35,25,20,0.06); }
    .hdr { background:#231914; color:#fff; padding:20px 24px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; }
    .sec { padding:18px 24px; border-bottom:1px solid #f0ebe2; }
    .sec h2 { margin:0 0 10px; font-size:15px; color:#8c4a19; }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:8px 16px; font-size:13px; }
    .kv { background:#faf8f5; padding:10px 12px; border-radius:10px; }
    .kv b { display:block; font-size:11px; color:#78716c; margin-bottom:2px; }
    table { width:100%; border-collapse:collapse; font-size:12px; }
    th { text-align:left; background:#faf8f5; padding:8px 6px; font-size:11.5px; color:#57534e; border-bottom:2px solid #d6cfc2; }
    .sum-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(145px,1fr)); gap:8px; margin-top:12px; }
    .tbox { padding:10px 12px; border-radius:12px; }
    .actions { padding:16px 24px; display:flex; gap:10px; justify-content:flex-end; flex-wrap:wrap; background:#faf8f5; }
    .btn { border:none; border-radius:10px; padding:10px 16px; font-size:13px; font-weight:700; cursor:pointer; text-decoration:none; display:inline-flex; align-items:center; gap:6px; }
    @media print { .no-print { display:none !important; } body { background:#fff; padding:0; } .doc { box-shadow:none; border:none; } }
  </style>
</head>
<body>
  <div class="doc">
    <div class="hdr">
      <div>
        <div style="font-size:18px;font-weight:800;">모노플랜 MONOPLAN · 재·노·경 상세 내역 견적서</div>
        <div style="font-size:12px;color:#d6d3d1;margin-top:2px;">모노플랜 직통상담 (010-4090-3204) · 문서번호 #${esc(row.id)}${updatedKst ? ` · 관리자 수정: ${esc(updatedKst)}` : ''}</div>
      </div>
      <div style="font-size:12px;color:#fde68a;font-weight:700;">접수: ${esc(kst)}</div>
    </div>

    <div class="sec">
      <h2>1. 고객 방문·실측 요청 정보</h2>
      <div class="grid">
        <div class="kv"><b>고객 성함</b>${esc(p.name || row.customer_name || '-')}</div>
        <div class="kv"><b>연락처</b>${phoneClean ? `<a href="tel:${esc(phoneClean)}" style="color:#8c4a19;font-weight:700;">${esc(p.phone || row.customer_phone)}</a>` : esc(p.phone || row.customer_phone || '-')}</div>
        <div class="kv"><b>현장 주소 / 단지명</b>${esc(p.address || row.address || '-')}</div>
        <div class="kv"><b>공급 평형 / 구조</b>${esc(p.pyeong || (row.pyeong ? row.pyeong + '평' : '-'))} ${p.rooms ? `(방${esc(p.rooms)} · 욕실${esc(p.baths || '-')})` : ''}</div>
        <div class="kv"><b>희망 실측일</b>${esc(p.date || '미지정')}</div>
        <div class="kv"><b>선택 컨셉 / 목표 예산</b>${esc(p.concept || '-')} ${p.targetBudgetManwon ? `/ 목표 ${Number(p.targetBudgetManwon).toLocaleString()}만 원` : ''}</div>
      </div>
      ${p.memo ? `<div class="kv" style="margin-top:8px;"><b>고객 추가 요청사항</b>${esc(p.memo)}</div>` : ''}
      ${p.adminMemo ? `<div class="kv" style="margin-top:8px;background:#fef3c7;border:1px solid #fcd34d;"><b style="color:#92400e;">관리자 검토 메모</b>${esc(p.adminMemo)}</div>` : ''}
    </div>

    <div class="sec">
      <h2>2. 최종 확정 사양 · 고객 요구사항 &amp; 전체 상담 내역</h2>
      <div style="font-size:11.5px;color:#78716c;margin-bottom:8px;">아래 최종 확정 사양은 3번 재·노·경 견적 금액과 100% 일치합니다.</div>
      <div style="display:grid;gap:6px;margin-bottom:12px;">
        ${confirmedScopeHtml}
      </div>
      ${p.memo ? `<div style="background:#fffbeb;border:1.5px solid #f59e0b;border-radius:10px;padding:10px 12px;margin-bottom:10px;font-size:12.5px;"><strong style="color:#92400e;">⭐ 고객 중점 요청사항:</strong> <span style="color:#292524;">${esc(p.memo)}</span></div>` : ''}
      ${publicExtraNotesHtml}
      <details open style="background:#faf8f5;border:1px solid #e7e1d6;border-radius:10px;padding:10px 12px;margin-bottom:8px;">
        <summary style="cursor:pointer;font-weight:800;font-size:12.5px;color:#57534e;">📋 상담 단계별 선택 이력 (${chatSummary.length}건)</summary>
        <ul style="margin:8px 0 0;padding-left:18px;font-size:12.5px;line-height:1.6;color:#292524;">
          ${chatHtml}
        </ul>
      </details>
      ${fullLogHtml ? `<details style="background:#fff;border:1px solid #dbeafe;border-radius:10px;padding:10px 12px;">
        <summary style="cursor:pointer;font-weight:800;font-size:12.5px;color:#1d4ed8;">💬 전체 상담 대화 원문 보기 (고객·AI 대화 ${fullChatLog.length}건 — 누락 확인용)</summary>
        <div style="margin-top:8px;max-height:360px;overflow-y:auto;border:1px solid #eff6ff;border-radius:8px;background:#f8fafc;">
          ${fullLogHtml}
        </div>
      </details>` : ''}
    </div>

    <div class="sec">
      <h2>3. 공종별 재·노·경 하부 세부 내역서</h2>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr>
              <th style="width:62px;">번호</th>
              <th>공종 / 세부 내역</th>
              <th style="text-align:right;width:105px;">재료비</th>
              <th style="text-align:right;width:105px;">노무비</th>
              <th style="text-align:right;width:95px;">경비</th>
              <th style="text-align:right;width:110px;">합계</th>
            </tr>
          </thead>
          <tbody>${detailRowsHtml}</tbody>
          <tfoot>
            <tr style="background:#faf8f5;border-top:2px solid #231914;font-weight:700;">
              <td colspan="2" style="padding:9px 6px;text-align:right;">순공사비 소계 (재·노·경 합계)</td>
              <td style="padding:9px 6px;text-align:right;">${fmtWon(totals.totalMaterial)}</td>
              <td style="padding:9px 6px;text-align:right;">${fmtWon(totals.totalLabor)}</td>
              <td style="padding:9px 6px;text-align:right;">${fmtWon(totals.totalExpense)}</td>
              <td style="padding:9px 6px;text-align:right;color:#231914;">${fmtWon(totals.rawTurnkey)}</td>
            </tr>
            <tr style="background:#fff;border-top:1px solid #e7e1d6;">
              <td colspan="5" style="padding:7px 6px;text-align:right;color:#57534e;">기업 이윤 (${Math.round(totals.marginRate * 100)}%)</td>
              <td style="padding:7px 6px;text-align:right;font-weight:600;">${fmtWon(totals.marginAmt)}</td>
            </tr>
            <tr style="background:#fff;border-top:1px solid #e7e1d6;">
              <td colspan="5" style="padding:7px 6px;text-align:right;color:#57534e;">부가세 (VAT ${totals.includeVat ? '10% 포함' : '별도'})</td>
              <td style="padding:7px 6px;text-align:right;font-weight:600;">${fmtWon(totals.vatTurnkey)}</td>
            </tr>
            <tr style="background:#fef3c7;border-top:2px solid #d97706;">
              <td colspan="5" style="padding:10px 6px;text-align:right;font-weight:800;font-size:13.5px;color:#78350f;">최종 견적 합계</td>
              <td style="padding:10px 6px;text-align:right;font-weight:800;font-size:14.5px;color:#78350f;">${fmtWon(totals.finalTurnkey)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div class="sum-grid">
        <div class="tbox" style="background:#f8fafc;border:1px solid #cbd5e1;">
          <div style="font-size:11px;color:#475569;font-weight:700;">총 재료비</div>
          <div style="font-size:15px;font-weight:800;color:#1e293b;margin-top:2px;">${fmtWon(totals.totalMaterial)}</div>
        </div>
        <div class="tbox" style="background:#f0fdf4;border:1px solid #bbf7d0;">
          <div style="font-size:11px;color:#166534;font-weight:700;">총 노무비</div>
          <div style="font-size:15px;font-weight:800;color:#14532d;margin-top:2px;">${fmtWon(totals.totalLabor)}</div>
        </div>
        <div class="tbox" style="background:#eff6ff;border:1px solid #bfdbfe;">
          <div style="font-size:11px;color:#1d4ed8;font-weight:700;">총 경비</div>
          <div style="font-size:15px;font-weight:800;color:#1e3a8a;margin-top:2px;">${fmtWon(totals.totalExpense)}</div>
        </div>
        <div class="tbox" style="background:#fef3c7;border:1px solid #fcd34d;">
          <div style="font-size:11px;color:#92400e;font-weight:700;">최종 견적 합계</div>
          <div style="font-size:15px;font-weight:800;color:#78350f;margin-top:2px;">${fmtWon(totals.finalTurnkey)}</div>
        </div>
      </div>
    </div>

    <div id="direct-editor-wrap" class="sec no-print" style="display:none;background:#eef2ff;border-top:2px solid #4f46e5;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
        <div>
          <h2 style="margin:0;color:#312e81;">✏️ 관리자 직접 수정 모드 (문서 #${esc(row.id)})</h2>
          <div style="font-size:11.5px;color:#4338ca;margin-top:2px;">위 고객 요구사항·상담 원문을 보면서 평수·세부 내역·금액을 바로 수정하고 저장할 수 있습니다.</div>
        </div>
        <button type="button" id="btn-close-direct-edit" class="btn" style="background:#fff;color:#334155;border:1px solid #cbd5e1;padding:6px 12px;font-size:12px;">닫기</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;background:#fff;border:1px solid #c7d2fe;border-radius:10px;padding:10px 12px;margin-bottom:10px;font-size:12px;">
        <label style="font-weight:800;color:#312e81;">평수 조정:</label>
        <input id="ed-pyeong" type="number" min="10" max="120" step="1" style="width:74px;padding:5px 8px;border:1px solid #a5b4fc;border-radius:8px;font-weight:800;text-align:right;" />
        <span style="font-weight:700;color:#475569;">평</span>
        <button type="button" id="btn-rescale-pyeong" class="btn" style="background:#4f46e5;color:#fff;padding:6px 12px;font-size:11.5px;">📐 평수 비율 재계산</button>
        <span style="font-size:11px;color:#64748b;">(철거·바닥·도배·전기·조명·몰딩·필름·청소 면적비례 자동 조정)</span>
      </div>
      <div style="overflow-x:auto;background:#fff;border:1px solid #c7d2fe;border-radius:10px;">
        <table id="ed-table" style="width:100%;font-size:11.5px;">
          <thead>
            <tr>
              <th style="width:52px;">번호</th>
              <th style="width:92px;">공종</th>
              <th>세부 내역명 / 고객 요구사양</th>
              <th style="width:92px;text-align:right;">재료비</th>
              <th style="width:92px;text-align:right;">노무비</th>
              <th style="width:82px;text-align:right;">경비</th>
              <th style="width:92px;text-align:right;">합계</th>
              <th style="width:32px;text-align:center;">삭제</th>
            </tr>
          </thead>
          <tbody id="ed-tbody"></tbody>
        </table>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;font-size:12px;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
          <button type="button" id="btn-ed-add" class="btn" style="background:#fff;color:#312e81;border:1px solid #818cf8;padding:6px 12px;font-size:12px;">+ 항목 추가</button>
          <label style="font-weight:700;">이윤(%): <input id="ed-margin" type="number" step="0.5" min="0" max="50" style="width:58px;padding:4px 6px;border:1px solid #cbd5e1;border-radius:6px;text-align:right;" /></label>
          <label style="font-weight:700;display:inline-flex;align-items:center;gap:4px;"><input id="ed-vat" type="checkbox" /> VAT 10% 포함</label>
        </div>
        <div id="ed-live-total" style="font-weight:900;font-size:14px;color:#312e81;"></div>
      </div>
      <div style="margin-top:8px;">
        <textarea id="ed-admin-memo" rows="2" placeholder="대표님 검토 메모 (고객 견적서 상단에 노란 박스로 표시됨)" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #c7d2fe;border-radius:8px;font-size:12px;"></textarea>
      </div>
      <div style="margin-top:10px;background:#fff;border:1px solid #a7f3d0;border-radius:10px;padding:10px 12px;">
        <div style="font-weight:800;font-size:12.5px;color:#065f46;margin-bottom:6px;">📞 오픈챗·통화 추가 접수 메모 (AI 에이전트·관리자노트 자동 연동)</div>
        <div id="ed-extra-notes-list" style="display:grid;gap:6px;margin-bottom:8px;"></div>
        <textarea id="ed-extra-note-input" rows="2" placeholder="챗봇 상담에 누락된 오픈챗·통화 추가 요청사항을 입력하세요 (예: 주방 냉장고장 1통 추가, 현관 바닥 600각 포세린 변경 등)..." style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #6ee7b7;border-radius:8px;font-size:12px;"></textarea>
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:6px;">
          <label style="font-size:11.5px;font-weight:700;color:#047857;display:inline-flex;align-items:center;gap:4px;">
            <input id="ed-extra-note-public" type="checkbox" checked /> 고객 견적서에도 표시 (체크 해제 시 내부·AI 에이전트 전용)
          </label>
          <button type="button" id="btn-ed-add-note" class="btn" style="background:#059669;color:#fff;padding:5px 12px;font-size:11.5px;">+ 추가 접수 등록</button>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;">
        <div id="ed-status" style="font-size:12px;font-weight:700;color:#4338ca;"></div>
        <div style="display:flex;gap:8px;align-items:center;">
          <input id="ed-passcode" type="password" placeholder="관리자 비밀번호" style="width:130px;padding:7px 10px;border:1px solid #a5b4fc;border-radius:8px;font-size:12px;" />
          <button type="button" id="btn-ed-save" class="btn" style="background:#16a34a;color:#fff;padding:8px 16px;font-size:12.5px;">💾 저장 및 견적서 갱신</button>
        </div>
      </div>
    </div>

    <div class="actions no-print">
      <button type="button" id="btn-open-direct-edit" class="btn" style="background:#4f46e5;color:#fff;">✏️ 이 창에서 바로 수정</button>
      <a class="btn" style="background:#8c4a19;color:#fff;" href="/?admin=1&amp;editReportId=${esc(row.id)}">🛠️ 관리자 ERP로 이동</a>
      ${phoneClean ? `<a class="btn" style="background:#10b981;color:#fff;" href="tel:${esc(phoneClean)}">📞 고객에게 전화하기</a>` : ''}
      <button class="btn" style="background:#231914;color:#fff;" onclick="window.print()">🖨️ 인쇄 / PDF 저장</button>
    </div>
  </div>
  <script>
  (function() {
    const INIT = ${initEditorJson};
    const state = {
      id: INIT.id,
      origPyeong: parseInt(String(INIT.pyeong || '').replace(/[^0-9]/g, ''), 10) || 24,
      pyeong: parseInt(String(INIT.pyeong || '').replace(/[^0-9]/g, ''), 10) || 24,
      items: (INIT.detailedItems || []).map(x => ({ ...x })),
      marginRate: Number(INIT.marginRate ?? 0.07),
      includeVat: !!INIT.includeVat,
      adminMemo: INIT.adminMemo || '',
      extraConsultNotes: Array.isArray(INIT.extraConsultNotes) ? INIT.extraConsultNotes.map(x => ({ ...x })) : []
    };
    const AREA_CATS = new Set(['700', '800', '900', '1000', '1100', '1200', '1300', '1400', '1500']);
    const escA = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

    function calcSummary() {
      let raw = 0;
      state.items.forEach(it => { raw += (Number(it.material)||0) + (Number(it.labor)||0) + (Number(it.expense)||0); });
      const mRate = (Number(document.getElementById('ed-margin')?.value) || 0) / 100;
      const vatOn = !!document.getElementById('ed-vat')?.checked;
      const marginAmt = Math.round(raw * mRate);
      const vatAmt = vatOn ? Math.round((raw + marginAmt) * 0.1) : 0;
      const fin = Math.floor((raw + marginAmt + vatAmt) / 1000) * 1000;
      const el = document.getElementById('ed-live-total');
      if (el) el.textContent = '예상 합계: ' + fin.toLocaleString('ko-KR') + '원 (직접비 ' + raw.toLocaleString('ko-KR') + '원)';
    }

    function renderRows() {
      const tb = document.getElementById('ed-tbody');
      if (!tb) return;
      tb.innerHTML = state.items.map((it, idx) => {
        const sum = (Number(it.material)||0) + (Number(it.labor)||0) + (Number(it.expense)||0);
        return '<tr style="border-bottom:1px solid #e2e8f0;">' +
          '<td style="padding:4px;"><input data-i="'+idx+'" data-f="itemCode" value="'+escA(it.itemCode)+'" style="width:100%;box-sizing:border-box;padding:4px;border:1px solid #cbd5e1;border-radius:4px;font-family:monospace;font-size:11px;"></td>' +
          '<td style="padding:4px;"><input data-i="'+idx+'" data-f="catName" value="'+escA(it.catName)+'" style="width:100%;box-sizing:border-box;padding:4px;border:1px solid #cbd5e1;border-radius:4px;font-size:11px;font-weight:700;"></td>' +
          '<td style="padding:4px;"><input data-i="'+idx+'" data-f="name" value="'+escA(it.name)+'" style="width:100%;box-sizing:border-box;padding:4px;border:1px solid #cbd5e1;border-radius:4px;font-size:11px;margin-bottom:2px;"><input data-i="'+idx+'" data-f="spec" value="'+escA(it.spec || '')+'" placeholder="고객 요구/사양" style="width:100%;box-sizing:border-box;padding:3px 4px;border:1px dashed #cbd5e1;border-radius:4px;font-size:10.5px;color:#475569;"></td>' +
          '<td style="padding:4px;"><input data-i="'+idx+'" data-f="material" type="number" step="10000" min="0" value="'+Math.round(Number(it.material)||0)+'" style="width:100%;box-sizing:border-box;padding:4px;border:1px solid #cbd5e1;border-radius:4px;text-align:right;font-size:11px;"></td>' +
          '<td style="padding:4px;"><input data-i="'+idx+'" data-f="labor" type="number" step="10000" min="0" value="'+Math.round(Number(it.labor)||0)+'" style="width:100%;box-sizing:border-box;padding:4px;border:1px solid #cbd5e1;border-radius:4px;text-align:right;font-size:11px;"></td>' +
          '<td style="padding:4px;"><input data-i="'+idx+'" data-f="expense" type="number" step="10000" min="0" value="'+Math.round(Number(it.expense)||0)+'" style="width:100%;box-sizing:border-box;padding:4px;border:1px solid #cbd5e1;border-radius:4px;text-align:right;font-size:11px;"></td>' +
          '<td id="ed-rsum-'+idx+'" style="padding:4px;text-align:right;font-weight:700;white-space:nowrap;">'+sum.toLocaleString('ko-KR')+'원</td>' +
          '<td style="padding:4px;text-align:center;"><button type="button" data-del="'+idx+'" style="border:none;background:none;color:#e11d48;font-weight:800;cursor:pointer;">✕</button></td>' +
        '</tr>';
      }).join('');
      tb.querySelectorAll('input').forEach(inp => {
        inp.addEventListener('input', () => {
          const i = Number(inp.dataset.i);
          const f = inp.dataset.f;
          if (!state.items[i]) return;
          state.items[i][f] = ['material','labor','expense'].includes(f) ? Math.max(0, Number(inp.value)||0) : inp.value;
          const it = state.items[i];
          const rEl = document.getElementById('ed-rsum-' + i);
          if (rEl) rEl.textContent = ((Number(it.material)||0)+(Number(it.labor)||0)+(Number(it.expense)||0)).toLocaleString('ko-KR') + '원';
          calcSummary();
        });
      });
      tb.querySelectorAll('[data-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.items.splice(Number(btn.dataset.del), 1);
          renderRows();
        });
      });
      calcSummary();
    }

    function openDirectEdit() {
      const wrap = document.getElementById('direct-editor-wrap');
      if (!wrap) return;
      wrap.style.display = 'block';
      document.getElementById('ed-pyeong').value = String(state.pyeong);
      document.getElementById('ed-margin').value = String(Math.round(state.marginRate * 1000) / 10);
      document.getElementById('ed-vat').checked = !!state.includeVat;
      document.getElementById('ed-admin-memo').value = state.adminMemo;
      try {
        const savedPass = localStorage.getItem('monoplan_admin_pass_v1') || sessionStorage.getItem('monoplan_admin_pass_v1') || '';
        if (savedPass && !document.getElementById('ed-passcode').value) document.getElementById('ed-passcode').value = savedPass;
      } catch (_) {}
      renderRows();
      renderExtraNotes();
      wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function renderExtraNotes() {
      const box = document.getElementById('ed-extra-notes-list');
      if (!box) return;
      if (!state.extraConsultNotes.length) {
        box.innerHTML = '<div style="font-size:11.5px;color:#64748b;">등록된 추가 접수 메모가 없습니다. 아래 입력창에 내용을 적고 등록 후 저장하세요.</div>';
        return;
      }
      box.innerHTML = state.extraConsultNotes.map((n, idx) => (
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:7px 10px;font-size:12px;">' +
          '<div>' +
            '<span style="display:inline-block;font-size:10.5px;font-weight:800;padding:1px 6px;border-radius:99px;margin-right:6px;' +
              (n.isPublic !== false ? 'background:#d1fae5;color:#065f46;' : 'background:#fef3c7;color:#92400e;') + '">' +
              (n.isPublic !== false ? '고객 표시' : '내부·AI 전용') +
            '</span>' +
            '<span style="color:#1e293b;">' + escA(n.text) + '</span>' +
            (n.createdAt ? ' <span style="font-size:10.5px;color:#64748b;">(' + escA(n.createdAt) + ')</span>' : '') +
          '</div>' +
          '<button type="button" data-note-del="' + idx + '" style="border:0;background:transparent;color:#e11d48;cursor:pointer;font-weight:900;flex-shrink:0;">✕</button>' +
        '</div>'
      )).join('');
      box.querySelectorAll('button[data-note-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.extraConsultNotes.splice(Number(btn.dataset.noteDel), 1);
          renderExtraNotes();
        });
      });
    }

    function appendPendingExtraNote() {
      const inp = document.getElementById('ed-extra-note-input');
      const pub = document.getElementById('ed-extra-note-public');
      if (!inp) return false;
      const txt = inp.value.trim();
      if (!txt) return false;
      state.extraConsultNotes.push({
        id: 'note_' + Date.now(),
        text: txt,
        isPublic: pub ? !!pub.checked : true,
        createdAt: new Date().toLocaleString('ko-KR')
      });
      inp.value = '';
      renderExtraNotes();
      return true;
    }

    document.getElementById('btn-ed-add-note')?.addEventListener('click', () => {
      if (appendPendingExtraNote()) {
        document.getElementById('ed-status').textContent = '추가 접수 메모가 목록에 반영되었습니다. [💾 저장 및 견적서 갱신]을 눌러 서버에 저장하세요.';
      }
    });

    document.getElementById('btn-open-direct-edit')?.addEventListener('click', openDirectEdit);
    document.getElementById('btn-close-direct-edit')?.addEventListener('click', () => {
      const wrap = document.getElementById('direct-editor-wrap');
      if (wrap) wrap.style.display = 'none';
    });
    document.getElementById('ed-margin')?.addEventListener('input', calcSummary);
    document.getElementById('ed-vat')?.addEventListener('change', calcSummary);
    document.getElementById('btn-ed-add')?.addEventListener('click', () => {
      const nextNum = state.items.length ? (parseInt(state.items[state.items.length - 1].itemCode, 10) || 1500) + 1 : 1501;
      state.items.push({ catCode: '1500', catName: '추가/특화공사', itemCode: String(nextNum), name: '신규 세부 항목', spec: '현장 추가 요청', material: 0, labor: 0, expense: 0 });
      renderRows();
    });
    document.getElementById('btn-rescale-pyeong')?.addEventListener('click', () => {
      const newPy = parseInt(document.getElementById('ed-pyeong').value, 10);
      if (!newPy || newPy < 10 || newPy > 120) return alert('10~120 사이의 평수를 입력해 주세요.');
      const ratio = newPy / (state.pyeong || 24);
      state.items.forEach(it => {
        if (AREA_CATS.has(String(it.catCode))) {
          it.material = Math.round((Number(it.material)||0) * ratio / 10000) * 10000;
          it.labor = Math.round((Number(it.labor)||0) * ratio / 10000) * 10000;
          it.expense = Math.round((Number(it.expense)||0) * ratio / 10000) * 10000;
        }
      });
      const oldPy = state.pyeong;
      state.pyeong = newPy;
      renderRows();
      document.getElementById('ed-status').textContent = oldPy + '평 → ' + newPy + '평 비율(' + Math.round(ratio*100) + '%)로 재계산했습니다. [저장]을 눌러 반영하세요.';
    });
    document.getElementById('btn-ed-save')?.addEventListener('click', async () => {
      const pass = (document.getElementById('ed-passcode').value || '').trim();
      const btn = document.getElementById('btn-ed-save');
      const st = document.getElementById('ed-status');
      btn.disabled = true; btn.textContent = '저장 중...';
      try {
        appendPendingExtraNote();
        const newPy = parseInt(document.getElementById('ed-pyeong').value, 10) || state.pyeong;
        const res = await fetch('/api/report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: state.id,
            passcode: pass,
            pyeong: newPy + '평',
            detailedItems: state.items,
            marginRate: (Number(document.getElementById('ed-margin').value) || 0) / 100,
            includeVat: !!document.getElementById('ed-vat').checked,
            adminMemo: document.getElementById('ed-admin-memo').value || '',
            extraConsultNotes: state.extraConsultNotes
          })
        });
        const j = await res.json();
        if (!res.ok || !j.ok) {
          st.style.color = '#e11d48';
          st.textContent = j.error || '저장 실패 (관리자 비밀번호를 확인하세요)';
        } else {
          try { if (pass) sessionStorage.setItem('monoplan_admin_pass_v1', pass); } catch (_) {}
          st.style.color = '#15803d';
          st.textContent = '✅ 저장 완료! 페이지를 새로고침합니다...';
          setTimeout(() => location.reload(), 600);
        }
      } catch (e) {
        st.style.color = '#e11d48';
        st.textContent = '저장 오류: ' + String(e);
      } finally {
        btn.disabled = false; btn.textContent = '💾 저장 및 견적서 갱신';
      }
    });

    if (new URLSearchParams(location.search).get('admin') === '1') {
      openDirectEdit();
    }
  })();
  </script>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(html);
  } catch (err) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(500).send(`<h3>문서 불러오기 오류: ${esc(err.message || err)}</h3>`);
  }
}
