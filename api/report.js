import { createClient } from '@supabase/supabase-js';

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtWon(n) {
  const num = Number(n) || 0;
  return `${num.toLocaleString('ko-KR')}원`;
}

export default async function handler(req, res) {
  const id = req.query?.id;
  if (!id) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(400).send('<h3>잘못된 견적서 링크입니다. (id 누락)</h3>');
  }

  const sbUrl = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const sbKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!sbUrl || !sbKey) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(500).send('<h3>Supabase 환경변수가 설정되지 않았습니다.</h3>');
  }

  try {
    const supabase = createClient(sbUrl, sbKey);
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
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(404).send('<h3>해당 견적서·방문요청 문서를 찾을 수 없습니다.</h3>');
    }

    const p = row.raw_payload || {};
    const kst = new Date(row.created_at || Date.now()).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
    const rows = Array.isArray(p.quoteRows) ? p.quoteRows : [];
    const chatSummary = Array.isArray(p.chatSummary) ? p.chatSummary : [];
    const phoneClean = String(p.phone || row.customer_phone || '').replace(/[^0-9]/g, '');

    const tableRowsHtml = rows.length
      ? rows.map(r => `
          <tr style="border-bottom:1px solid #e7e5e4;${r.excluded ? 'opacity:0.45;text-decoration:line-through;' : ''}">
            <td style="padding:8px 6px;font-weight:700;color:#292524;">${esc(r.name)}</td>
            <td style="padding:8px 6px;color:#57534e;">${esc(r.spec)}</td>
            <td style="padding:8px 6px;text-align:right;color:#0f766e;font-weight:600;">${fmtWon(r.halfSelf)}</td>
            <td style="padding:8px 6px;text-align:right;color:#1c1917;font-weight:700;">${fmtWon(r.turnkeyBase)}</td>
          </tr>
        `).join('')
      : `<tr><td colspan="4" style="padding:12px;text-align:center;color:#78716c;">상세 공종 내역이 없습니다.</td></tr>`;

    const chatHtml = chatSummary.length
      ? chatSummary.map(line => `<li style="margin-bottom:4px;">${esc(line)}</li>`).join('')
      : `<li style="color:#78716c;">${esc(p.snapshot || row.summary || '요약 정보 없음')}</li>`;

    const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>모노플랜 방문상담·표준견적서 #${esc(row.id)}</title>
  <style>
    body { margin:0; padding:16px; background:#f6f4ef; font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif; color:#231914; }
    .doc { max-width:780px; margin:0 auto; background:#fff; border:1px solid #e7e1d6; border-radius:20px; overflow:hidden; box-shadow:0 6px 24px rgba(35,25,20,0.06); }
    .hdr { background:#231914; color:#fff; padding:20px 24px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; }
    .sec { padding:18px 24px; border-bottom:1px solid #f0ebe2; }
    .sec h2 { margin:0 0 10px; font-size:15px; color:#8c4a19; }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:8px 16px; font-size:13px; }
    .kv { background:#faf8f5; padding:10px 12px; border-radius:10px; }
    .kv b { display:block; font-size:11px; color:#78716c; margin-bottom:2px; }
    table { width:100%; border-collapse:collapse; font-size:12.5px; }
    th { text-align:left; background:#faf8f5; padding:8px 6px; font-size:11.5px; color:#57534e; border-bottom:2px solid #e7e1d6; }
    .totals { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:12px; }
    .tbox { padding:12px 14px; border-radius:12px; }
    .actions { padding:16px 24px; display:flex; gap:10px; justify-content:flex-end; background:#faf8f5; }
    .btn { border:none; border-radius:10px; padding:10px 16px; font-size:13px; font-weight:700; cursor:pointer; text-decoration:none; }
    @media print { .no-print { display:none !important; } body { background:#fff; padding:0; } .doc { box-shadow:none; border:none; } }
  </style>
</head>
<body>
  <div class="doc">
    <div class="hdr">
      <div>
        <div style="font-size:18px;font-weight:800;">모노플랜 MONOPLAN · 방문상담 &amp; 표준견적서</div>
        <div style="font-size:12px;color:#d6d3d1;margin-top:2px;">모노플랜 직통상담 (010-4090-3204) · 문서번호 #${esc(row.id)}</div>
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
      ${p.memo ? `<div class="kv" style="margin-top:8px;"><b>추가 요청사항</b>${esc(p.memo)}</div>` : ''}
    </div>

    <div class="sec">
      <h2>2. AI 상담 내용 요약</h2>
      <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.65;color:#292524;">
        ${chatHtml}
      </ul>
    </div>

    <div class="sec">
      <h2>3. 15개 공종 표준견적서 상세</h2>
      <table>
        <thead>
          <tr>
            <th>공종</th>
            <th>선택 사양</th>
            <th style="text-align:right;">반셀프(직영)</th>
            <th style="text-align:right;">모노플랜 턴키</th>
          </tr>
        </thead>
        <tbody>${tableRowsHtml}</tbody>
      </table>
      <div class="totals">
        <div class="tbox" style="background:#ecfdf5;border:1px solid #a7f3d0;">
          <div style="font-size:11px;color:#047857;font-weight:700;">반셀프(직영) 예상 합계</div>
          <div style="font-size:18px;font-weight:800;color:#065f46;margin-top:2px;">${esc(p.halfSelfText || fmtWon(p.finalHalfSelf))}</div>
        </div>
        <div class="tbox" style="background:#fef3c7;border:1px solid #fcd34d;">
          <div style="font-size:11px;color:#92400e;font-weight:700;">모노플랜 책임 턴키 예상 합계</div>
          <div style="font-size:18px;font-weight:800;color:#78350f;margin-top:2px;">${esc(p.turnkeyText || fmtWon(p.finalTurnkey))}</div>
        </div>
      </div>
    </div>

    <div class="actions no-print">
      ${phoneClean ? `<a class="btn" style="background:#10b981;color:#fff;" href="tel:${esc(phoneClean)}">📞 고객에게 전화하기</a>` : ''}
      <button class="btn" style="background:#231914;color:#fff;" onclick="window.print()">🖨️ 인쇄 / PDF 저장</button>
    </div>
  </div>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(html);
  } catch (err) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(500).send(`<h3>문서 로드 오류: ${esc(err?.message)}</h3>`);
  }
}
