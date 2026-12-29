import { createClient } from '@supabase/supabase-js';

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtWon(n) {
  const num = Math.round(Number(n) || 0);
  return `${num.toLocaleString('ko-KR')}원`;
}

// 16-trade Construction Workflow Order (v111)
// 100 철거 → 200 설비 → 300 확장 → 400 창호 → 500 목공 → 600 전기 → 700 조명
// → 800 타일 → 900 도기 → 1000 수전 → 1100 도장 → 1200 시트·필름 → 1300 도배 → 1400 바닥 → 1500 가구 → 1600 기타
function getWorkflowCodeByName(catName = '', fallbackCode = '1600') {
  const n = String(catName || '');
  if (n.includes('철거')) return '100';
  if (n.includes('설비') || n.includes('배관')) return '200';
  if (n.includes('확장')) return '300';
  if (n.includes('창호') || n.includes('샷시')) return '400';
  if (n.includes('목공') || n.includes('목문') || n.includes('중문')) return '500';
  if (n.includes('전기')) return '600';
  if (n.includes('조명')) return '700';
  if (n.includes('타일')) return '800';
  if (n.includes('도기')) return '900';
  if (n.includes('수전')) return '1000';
  if (n.includes('도장') || n.includes('탄성') || n.includes('페인트')) return '1100';
  if (n.includes('시트') || n.includes('필름')) return '1200';
  if (n.includes('도배')) return '1300';
  if (n.includes('바닥') || n.includes('마루') || n.includes('장판')) return '1400';
  if (n.includes('가구') || n.includes('싱크')) return '1500';
  if (n.includes('기타') || n.includes('청소') || n.includes('보양')) return '1600';
  return String(fallbackCode || '1600');
}

const SUBITEM_TEMPLATES = {
  '100': {
    ratios: [0.10, 0.64, 0.26],
    subs: [
      { suffix: 1, name: '철거 소모품·보양 자재', kind: 'mat' },
      { suffix: 2, name: '철거 인력·장비 시공 노무비', kind: 'lab' },
      { suffix: 3, name: '폐기물 반출·처리 경비', kind: 'exp' }
    ]
  },
  '200': {
    ratios: [0.34, 0.48, 0.18],
    subs: [
      { suffix: 1, name: '설비 배관·부속·점검 자재', kind: 'mat' },
      { suffix: 2, name: '설비·배관 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '장비·점검·마감 경비', kind: 'exp' }
    ]
  },
  '300': {
    ratios: [0.42, 0.45, 0.13],
    subs: [
      { suffix: 1, name: '확장 단열재·난방배관 자재', kind: 'mat' },
      { suffix: 2, name: '확장 목공·미장 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '양중·장비·폐기물 경비', kind: 'exp' }
    ]
  },
  '400': {
    ratios: [0.68, 0.22, 0.10],
    subs: [
      { suffix: 1, name: '외부·내부 샷시·터닝도어 창호 자재', kind: 'mat' },
      { suffix: 2, name: '창호 철거·설치·코킹 인건비', kind: 'lab' },
      { suffix: 3, name: '사다리차·양중·운반 경비', kind: 'exp' }
    ]
  },
  '500': {
    ratios: [0.48, 0.44, 0.08],
    subs: [
      { suffix: 1, name: '목문·문틀·석고보드·각재 자재', kind: 'mat' },
      { suffix: 2, name: '목수 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '타카·본드·양중 경비', kind: 'exp' }
    ]
  },
  '600': {
    ratios: [0.38, 0.54, 0.08],
    subs: [
      { suffix: 1, name: '전선·배선기구·스위치·콘센트 자재', kind: 'mat' },
      { suffix: 2, name: '전기 배선·증설 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '전기 부자재·잡경비', kind: 'exp' }
    ]
  },
  '700': {
    ratios: [0.62, 0.31, 0.07],
    subs: [
      { suffix: 1, name: '매입등·라인조명·간접등 기구 자재', kind: 'mat' },
      { suffix: 2, name: '조명 타공·결선 설치 인건비', kind: 'lab' },
      { suffix: 3, name: '운반·부속 경비', kind: 'exp' }
    ]
  },
  '800': {
    ratios: [0.46, 0.44, 0.10],
    subs: [
      { suffix: 1, name: '벽·바닥 타일·본드·줄눈 자재', kind: 'mat' },
      { suffix: 2, name: '타일공·조공 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '타일 양중·폐기물·공구 경비', kind: 'exp' }
    ]
  },
  '900': {
    ratios: [0.68, 0.25, 0.07],
    subs: [
      { suffix: 1, name: '양변기·세면기·욕실장·거울 자재', kind: 'mat' },
      { suffix: 2, name: '위생도기 설치·배관 마감 인건비', kind: 'lab' },
      { suffix: 3, name: '운반·실리콘·부자재 경비', kind: 'exp' }
    ]
  },
  '1000': {
    ratios: [0.70, 0.24, 0.06],
    subs: [
      { suffix: 1, name: '수전·샤워기·욕실 액세서리 자재', kind: 'mat' },
      { suffix: 2, name: '수전·부속 설치 인건비', kind: 'lab' },
      { suffix: 3, name: '배관 부속·소모 경비', kind: 'exp' }
    ]
  },
  '1100': {
    ratios: [0.36, 0.54, 0.10],
    subs: [
      { suffix: 1, name: '탄성코트·친환경 페인트 자재', kind: 'mat' },
      { suffix: 2, name: '도장 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '보양·장비 경비', kind: 'exp' }
    ]
  },
  '1200': {
    ratios: [0.38, 0.55, 0.07],
    subs: [
      { suffix: 1, name: '인테리어 필름·프라이머 자재', kind: 'mat' },
      { suffix: 2, name: '필름 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '퍼티·샌딩·잡경비', kind: 'exp' }
    ]
  },
  '1300': {
    ratios: [0.44, 0.49, 0.07],
    subs: [
      { suffix: 1, name: '벽지·부직포·풀 자재', kind: 'mat' },
      { suffix: 2, name: '도배사 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '부자재·폐지 정리 경비', kind: 'exp' }
    ]
  },
  '1400': {
    ratios: [0.60, 0.32, 0.08],
    subs: [
      { suffix: 1, name: '바닥재(마루·장판·타일) 자재', kind: 'mat' },
      { suffix: 2, name: '바닥 시공 인건비', kind: 'lab' },
      { suffix: 3, name: '접착제·걸레받이·양중 경비', kind: 'exp' }
    ]
  },
  '1500': {
    ratios: [0.72, 0.21, 0.07],
    subs: [
      { suffix: 1, name: '주방·붙박이장·신발장 제작 자재', kind: 'mat' },
      { suffix: 2, name: '가구 현장 설치·마감 인건비', kind: 'lab' },
      { suffix: 3, name: '운반·양중·실측 경비', kind: 'exp' }
    ]
  },
  '1600': {
    ratios: [0.30, 0.45, 0.25],
    subs: [
      { suffix: 1, name: '현장 보양재·입주청소·소모 자재', kind: 'mat' },
      { suffix: 2, name: '보양·입주청소·마감 정리 노무비', kind: 'lab' },
      { suffix: 3, name: '폐기물 반출·운반·양중 경비', kind: 'exp' }
    ]
  }
};

function buildDefaultDetailedItems(quoteRows = []) {
  const items = [];
  quoteRows.forEach((r, idx) => {
    const total = Math.round(Number(r.turnkeyBase) || 0);
    if (r.excluded || total <= 0) return;
    const code = getWorkflowCodeByName(r.name, String(r.code || ((idx + 1) * 100)));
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

  // POST: Save admin-edited detailed items, address, pyeong, extraConsultNotes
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
        catCode: String(it.catCode || '1600').trim(),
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
      const cleanPyeongNum = Number(String(cleanPyeongStr).replace(/[^0-9]/g, '')) || row.pyeong || null;
      const cleanAddress = body.address !== undefined && String(body.address).trim()
        ? String(body.address).trim().slice(0, 120)
        : (prevPayload.address || row.address || '');

      const updatedPayload = {
        ...prevPayload,
        ...(cleanPyeongStr ? { pyeong: cleanPyeongStr } : {}),
        ...(cleanAddress ? { address: cleanAddress } : {}),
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

      const updateFields = { raw_payload: updatedPayload };
      if (cleanAddress) updateFields.address = cleanAddress;
      if (cleanPyeongNum) updateFields.pyeong = cleanPyeongNum;

      const { error: updErr } = await supabase
        .from('consult_logs')
        .update(updateFields)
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

  // GET: JSON data for Admin/Survey sync or Customer/Admin HTML report
  const id = req.query?.id;
  if (!id) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(400).send('<h3>잘못된 견적서 링크입니다. (id 누락)</h3>');
  }

  try {
    const { data: row, error } = await supabase
      .from('consult_logs')
      .select('*')
      .eq('id', id)
      .single();

    if (error || !row) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(404).send('<h3>해당 상담·견적서 기록을 찾을 수 없습니다.</h3>');
    }

    const p = row.raw_payload || {};
    const quoteRows = Array.isArray(p.quoteRows) ? p.quoteRows : [];
    const rawDetailedItems = Array.isArray(p.detailedItems) && p.detailedItems.length > 0
      ? p.detailedItems
      : buildDefaultDetailedItems(quoteRows);

    // v112: Normalize legacy items so existing reports (#17 etc.) also reflect:
    // (1) 철거·설비 split into 100 철거공사 + 200 설비공사
    // (2) 기타공사 방수 -> 100 철거공사 (욕실 올철거 + 1·2차 방수공사)
    // (3) 창호공사 현관 중문 -> 500 목공사
    // (4) Exact 16-trade workflow sort for both view table & edit mode table
    const normalizeDetailedItems = (items, payloadObj) => {
      const list = (items || []).map(it => ({ ...it }));
      const summaryAll = [
        ...(Array.isArray(payloadObj?.chatSummary) ? payloadObj.chatSummary : []),
        String(payloadObj?.summary || '')
      ].join(' ');
      const fullBathMatches = summaryAll.match(/올수리/g);
      const hasBathFull = /욕실[^\n·,]*올수리|욕실[^\n·,]*올철거|거실\s*욕실\s*[:\s]*올수리|안방\s*욕실\s*[:\s]*올수리|공용\s*욕실\s*[:\s]*올수리/.test(summaryAll);
      const bathFullMatches = summaryAll.match(/(?:거실|안방|공용|부부|손님|욕실\s*\d)?\s*욕실\s*[:\s]*(?:올수리|올철거|전체\s*수리)/g) || [];
      const fullBathCnt = hasBathFull ? Math.max(1, Math.min(4, bathFullMatches.length || 1)) : 0;

      // (a) Remap pure 현관 중문 in 창호공사 -> 500 목공사
      list.forEach(it => {
        if (String(it.name || '').trim() === '현장 관리·잡경비') {
          it.name = '폐기물 반출·운반·양중 경비';
        }
        const cn = String(it.catName || '');
        const sp = String(it.spec || '');
        if ((cn.includes('창호') || cn.includes('샷시')) && sp.includes('중문') && !sp.includes('샷시') && !sp.includes('터닝')) {
          it.catCode = '500';
          it.catName = '목공사';
          it.name = String(it.name || '')
            .replace(/외부·내부 샷시·(?:터닝도어|중문) 창호 자재/, '현관 중문 제작 자재')
            .replace(/창호 철거·설치·코킹 인건비/, '현관 중문 설치 인건비')
            .replace(/사다리차·양중·운반 경비/, '현관 중문 운반·양중 경비');
        }
      });

      // (b) Split legacy combined 철거·설비 into 100 철거공사 + 200 설비공사
      const combinedDemo = list.filter(it => String(it.catName || '').includes('철거') && String(it.catName || '').includes('설비'));
      const nonCombined = list.filter(it => !(String(it.catName || '').includes('철거') && String(it.catName || '').includes('설비')));
      if (combinedDemo.length > 0) {
        const combTotal = combinedDemo.reduce((s, it) => s + (Number(it.material) || 0) + (Number(it.labor) || 0) + (Number(it.expense) || 0), 0);
        const origSpec = String(combinedDemo[0].spec || '');
        const parts = origSpec.split('+').map(s => s.trim()).filter(Boolean);
        const equipParts = parts.filter(pt => /DM-0[789]|배관|보일러|분배기|질소|가스/.test(pt));
        const demoParts = parts.filter(pt => !/DM-0[789]|배관|보일러|분배기|질소|가스/.test(pt));
        if (hasBathFull && !demoParts.some(pt => pt.includes('욕실') && pt.includes('철거'))) {
          demoParts.push(`욕실 기존 타일·도기·천장 올철거(${fullBathCnt}개소)`);
        }
        let equipEst = 0;
        equipParts.forEach(pt => {
          if (pt.includes('DM-07') || pt.includes('도시가스')) equipEst += 80000;
          else if (pt.includes('DM-09') || pt.includes('에어컨')) equipEst += 180000;
          else if (pt.includes('DM-08') || pt.includes('보일러 교체')) equipEst += 950000;
          else if (pt.includes('분배기')) equipEst += 350000;
          else if (pt.includes('난방배관')) equipEst += Math.round(combTotal * 0.45);
          else if (pt.includes('욕실')) equipEst += 450000;
          else equipEst += 150000;
        });
        if (equipParts.length > 0 && equipEst > 0 && equipEst < combTotal) {
          const demoAmt = combTotal - equipEst;
          const dMat = Math.round(demoAmt * 0.10 / 1000) * 1000;
          const dLab = Math.round(demoAmt * 0.64 / 1000) * 1000;
          const dExp = demoAmt - dMat - dLab;
          const dSpec = demoParts.length ? demoParts.join(' + ') : '기본 철거·보양';
          nonCombined.push(
            { catCode: '100', catName: '철거공사', itemCode: '101', name: '철거 소모품·보양 자재', spec: dSpec, material: dMat, labor: 0, expense: 0 },
            { catCode: '100', catName: '철거공사', itemCode: '102', name: '철거 인력·장비 시공 노무비', spec: dSpec, material: 0, labor: dLab, expense: 0 },
            { catCode: '100', catName: '철거공사', itemCode: '103', name: '폐기물 반출·처리 경비', spec: dSpec, material: 0, labor: 0, expense: dExp }
          );
          const eMat = Math.round(equipEst * 0.35 / 1000) * 1000;
          const eLab = Math.round(equipEst * 0.50 / 1000) * 1000;
          const eExp = equipEst - eMat - eLab;
          const eSpec = equipParts.join(' + ');
          nonCombined.push(
            { catCode: '200', catName: '설비공사', itemCode: '201', name: '설비 배관·부속·점검 자재', spec: eSpec, material: eMat, labor: 0, expense: 0 },
            { catCode: '200', catName: '설비공사', itemCode: '202', name: '설비·배관 시공 인건비', spec: eSpec, material: 0, labor: eLab, expense: 0 },
            { catCode: '200', catName: '설비공사', itemCode: '203', name: '배관 장비·압력 점검 경비', spec: eSpec, material: 0, labor: 0, expense: eExp }
          );
        } else {
          combinedDemo.forEach(it => {
            it.catCode = '100';
            it.catName = '철거공사';
            if (hasBathFull && !String(it.spec || '').includes('욕실')) {
              it.spec = (it.spec ? it.spec + ' + ' : '') + `욕실 기존 타일·도기·천장 올철거(${fullBathCnt}개소)`;
            }
            nonCombined.push(it);
          });
        }
      }

      // (c) Move 방수공사 from 1600 기타공사 -> 100 철거공사 if legacy 기타공사 includes '방수'
      const etcRows = nonCombined.filter(it => getWorkflowCodeByName(it.catName, it.catCode) === '1600');
      const etcHasWp = etcRows.some(it => String(it.spec || '').includes('방수'));
      const demoAlreadyHasWp = nonCombined.some(it => getWorkflowCodeByName(it.catName, it.catCode) === '100' && (String(it.name || '').includes('방수') || String(it.spec || '').includes('방수')));
      if (etcHasWp && !demoAlreadyHasWp && fullBathCnt > 0) {
        const etcTotal = etcRows.reduce((s, it) => s + (Number(it.material) || 0) + (Number(it.labor) || 0) + (Number(it.expense) || 0), 0);
        const wpAmt = fullBathCnt * 320000;
        if (etcTotal > wpAmt) {
          const ratio = (etcTotal - wpAmt) / etcTotal;
          let remaining = etcTotal - wpAmt;
          etcRows.forEach((it, idx) => {
            it.spec = '폐기물 반출·현장 보양·준공청소';
            const oldSum = (Number(it.material) || 0) + (Number(it.labor) || 0) + (Number(it.expense) || 0);
            const newSum = idx === etcRows.length - 1 ? remaining : Math.round((oldSum * ratio) / 1000) * 1000;
            remaining -= newSum;
            if ((Number(it.material) || 0) > 0) { it.material = newSum; it.labor = 0; it.expense = 0; }
            else if ((Number(it.labor) || 0) > 0) { it.material = 0; it.labor = newSum; it.expense = 0; }
            else { it.material = 0; it.labor = 0; it.expense = newSum; }
          });
          const wpMat = Math.round(wpAmt * 0.35 / 1000) * 1000;
          const wpLab = wpAmt - wpMat;
          nonCombined.push({
            catCode: '100',
            catName: '철거공사',
            itemCode: '104',
            name: `욕실 1·2차 방수공사 (액체·도막방수, ${fullBathCnt}개소)`,
            spec: `욕실 올철거 후 1차 액체방수 + 2차 도막방수 (${fullBathCnt}개소)`,
            material: wpMat,
            labor: wpLab,
            expense: 0
          });
        }
      }

      // (d) Assign canonical workflow catCode + sort in 16-trade construction workflow order + clean itemCode
      const stripDamSu = (s) => String(s || '').replace(/\s*[·,+]?\s*담수\s*테스트/g, '').trim();
      const norm = nonCombined.map(it => {
        const wfCode = getWorkflowCodeByName(it.catName, it.catCode);
        return { ...it, catCode: wfCode, name: stripDamSu(it.name), spec: stripDamSu(it.spec) };
      });
      norm.sort((a, b) => Number(a.catCode || 9999) - Number(b.catCode || 9999));
      const seqCounter = {};
      return norm.map(it => {
        const base = Number(it.catCode) || 1600;
        seqCounter[base] = (seqCounter[base] || 0) + 1;
        return { ...it, itemCode: String(base + seqCounter[base]) };
      });
    };

    const detailedItems = normalizeDetailedItems(rawDetailedItems, p);

    const marginRate = p.marginRate !== undefined ? Number(p.marginRate) : 0.07;
    const includeVat = p.includeVat !== undefined ? !!p.includeVat : true;
    const totals = calcTotals(detailedItems, marginRate, includeVat);

    // JSON mode for ERP / Admin sync
    if (String(req.query?.format || '') === 'json') {
      return res.status(200).json({
        ok: true,
        id: row.id,
        createdAt: row.created_at,
        adminUpdatedAt: p.adminUpdatedAt || null,
        customer: {
          name: p.name || row.customer_name || '-',
          phone: p.phone || row.customer_phone || '-',
          address: p.address || row.address || '-',
          pyeong: p.pyeong || (row.pyeong ? `${row.pyeong}평` : '-'),
          rooms: p.rooms || '',
          baths: p.baths || '',
          date: p.date || '협의',
          concept: p.concept || '-',
          memo: p.memo || ''
        },
        quoteRows,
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

    const isAdminView = String(req.query?.admin || '') === '1';
    const kst = new Date(row.created_at || Date.now()).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
    const updatedKst = p.adminUpdatedAt
      ? new Date(p.adminUpdatedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
      : '';
    const chatSummary = Array.isArray(p.chatSummary) ? p.chatSummary : [];
    const fullChatLog = Array.isArray(p.fullChatLog) ? p.fullChatLog : [];
    const userDirectMessages = fullChatLog
      .filter(m => m && m.role === 'user' && String(m.text || '').trim())
      .map(m => String(m.text).trim());

    // Group detailedItems by canonical 16-trade construction workflow order (100 -> 1600)
    const groupMap = new Map();
    detailedItems.forEach(it => {
      const wfCode = getWorkflowCodeByName(it.catName, it.catCode);
      const key = `${wfCode}::${it.catName || ''}`;
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          catCode: wfCode,
          catName: it.catName || '기타공사',
          items: [],
          mat: 0,
          lab: 0,
          exp: 0
        });
      }
      const g = groupMap.get(key);
      g.items.push(it);
      g.mat += Number(it.material) || 0;
      g.lab += Number(it.labor) || 0;
      g.exp += Number(it.expense) || 0;
    });

    const grouped = Array.from(groupMap.values()).sort((a, b) => (parseInt(a.catCode, 10) || 9999) - (parseInt(b.catCode, 10) || 9999));

    const detailRowsHtml = grouped.length
      ? grouped.map(g => {
          const catSum = g.mat + g.lab + g.exp;
          const baseNum = parseInt(g.catCode, 10) || 1600;
          const catRow = `
            <tr class="cat-row">
              <td class="code">${esc(g.catCode)}</td>
              <td>${esc(g.catName)}</td>
              <td class="r">${g.mat ? fmtWon(g.mat) : '-'}</td>
              <td class="r">${g.lab ? fmtWon(g.lab) : '-'}</td>
              <td class="r">${g.exp ? fmtWon(g.exp) : '-'}</td>
              <td class="r">${fmtWon(catSum)}</td>
            </tr>`;
          const subRows = g.items.map((it, sIdx) => {
            const subSum = (Number(it.material) || 0) + (Number(it.labor) || 0) + (Number(it.expense) || 0);
            const displayCode = String(baseNum + sIdx + 1);
            return `
              <tr class="sub-row">
                <td class="code">${esc(displayCode)}</td>
                <td>
                  <div>${esc(it.name)}</div>
                  ${it.spec && it.spec !== '-' ? `<div class="spec-line">${esc(it.spec)}</div>` : ''}
                </td>
                <td class="r">${Number(it.material) ? fmtWon(it.material) : '-'}</td>
                <td class="r">${Number(it.labor) ? fmtWon(it.labor) : '-'}</td>
                <td class="r">${Number(it.expense) ? fmtWon(it.expense) : '-'}</td>
                <td class="r" style="font-weight:700;">${fmtWon(subSum)}</td>
              </tr>`;
          }).join('');
          return catRow + subRows;
        }).join('')
      : `<tr><td colspan="6" style="padding:18px;text-align:center;color:#78716c;">상세 공종 내역이 없습니다.</td></tr>`;

    const freeServiceRowHtml = grouped.length ? `
      <tr class="free-row">
        <td class="code" style="padding-left:14px;font-weight:800;color:#059669;">무상</td>
        <td>
          <strong>🎁 현관 방화문 철물 교체 서비스</strong><span class="free-badge">무상 서비스</span>
          <div class="spec-line" style="color:#047857;">도어클로저 · 말발굽 · 안전고리 신품 교체 (시중 10만 원 상당 기본 포함)</div>
        </td>
        <td class="r">-</td>
        <td class="r">-</td>
        <td class="r">-</td>
        <td class="r" style="font-weight:900;color:#059669;">0원</td>
      </tr>` : '';

    const extraConsultNotes = Array.isArray(p.extraConsultNotes) ? p.extraConsultNotes : [];
    const publicExtraNotes = extraConsultNotes.filter(n => n && n.isPublic !== false && String(n.text || '').trim());
    const publicExtraNotesHtml = publicExtraNotes.length
      ? `<div style="background:#ecfdf5;border:1.5px solid #10b981;border-radius:10px;padding:10px 12px;margin-bottom:10px;font-size:12.5px;">
          <div style="font-weight:800;color:#065f46;margin-bottom:6px;">📞 추가 협의사항 (${publicExtraNotes.length}건)</div>
          <ul style="margin:0;padding-left:18px;line-height:1.65;color:#1c1917;">
            ${publicExtraNotes.map(n => `<li><span>${esc(n.text)}</span> <span style="font-size:11px;color:#047857;">(${esc(n.createdAt || '')})</span></li>`).join('')}
          </ul>
        </div>`
      : '';

    const chatHtml = chatSummary.length
      ? chatSummary.map(line => `<li>${esc(line)}</li>`).join('')
      : `<li>${esc(row.summary || '상담 요약 내역이 없습니다.')}</li>`;

    const fullLogHtml = fullChatLog.length
      ? fullChatLog.map(m => {
          const isUser = m && m.role === 'user';
          return `<div style="padding:6px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;line-height:1.55;">
            <span style="display:inline-block;min-width:44px;font-weight:800;color:${isUser ? '#1d4ed8' : '#78350f'};">${isUser ? '고객' : 'AI실장'}</span>
            <span style="color:#1c1917;white-space:pre-wrap;">${esc(m.text || '')}</span>
          </div>`;
        }).join('')
      : '';

    const adminBriefingHtml = isAdminView ? `
    <div class="sec no-print" style="background:#f8fafc;border-top:2px solid #cbd5e1;">
      <h2 style="color:#1e293b;">🔒 대표님 전용 상담 브리핑 (고객 화면 비공개)</h2>
      ${p.memo ? `<div style="background:#fffbeb;border:1.5px solid #f59e0b;border-radius:10px;padding:10px 12px;margin-bottom:10px;font-size:12.5px;"><strong style="color:#92400e;">⭐ 고객 중점 요청사항:</strong> <span style="color:#292524;">${esc(p.memo)}</span></div>` : ''}
      ${userDirectMessages.length ? `<div style="background:#eff6ff;border:1px solid #93c5fd;border-radius:10px;padding:10px 12px;margin-bottom:10px;font-size:12.5px;">
        <div style="font-weight:800;color:#1e40af;margin-bottom:5px;">🗣️ 고객이 채팅에서 직접 입력한 내용 (${userDirectMessages.length}건)</div>
        <ul style="margin:0;padding-left:18px;line-height:1.6;color:#1e293b;">${userDirectMessages.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
      </div>` : ''}
      ${extraConsultNotes.length ? `<div style="background:#ecfdf5;border:1px solid #6ee7b7;border-radius:10px;padding:10px 12px;margin-bottom:10px;font-size:12.5px;">
        <div style="font-weight:800;color:#065f46;margin-bottom:5px;">📞 오픈챗·통화 추가 접수 내역 (${extraConsultNotes.length}건)</div>
        <ul style="margin:0;padding-left:18px;line-height:1.6;color:#1e293b;">${extraConsultNotes.map(n => `<li><strong style="color:${n.isPublic === false ? '#92400e' : '#065f46'};">[${n.isPublic === false ? '내부·AI전용' : '고객표시'}]</strong> ${esc(n.text)} <span style="font-size:11px;color:#64748b;">(${esc(n.createdAt || '')})</span></li>`).join('')}</ul>
      </div>` : ''}
      <details open style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:9px 12px;margin-bottom:8px;">
        <summary style="cursor:pointer;font-weight:800;font-size:12.5px;color:#475569;">📋 상담 단계별 선택 이력 펼치기 (${chatSummary.length}건)</summary>
        <ul style="margin:8px 0 0;padding-left:18px;font-size:12.5px;line-height:1.6;color:#292524;">${chatHtml}</ul>
      </details>
      ${fullLogHtml ? `<details style="background:#fff;border:1px solid #dbeafe;border-radius:10px;padding:9px 12px;">
        <summary style="cursor:pointer;font-weight:800;font-size:12.5px;color:#1d4ed8;">💬 전체 상담 대화 원문 보기 (고객·AI 대화 ${fullChatLog.length}건)</summary>
        <div style="margin-top:8px;max-height:360px;overflow-y:auto;border:1px solid #eff6ff;border-radius:8px;background:#f8fafc;">${fullLogHtml}</div>
      </details>` : ''}
    </div>` : '';

    const initEditorJson = JSON.stringify({
      id: row.id,
      address: String(p.address || row.address || ''),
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
  <title>모노플랜 고객 맞춤 상세 가견적서 #${esc(row.id)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin:0; padding:16px; background:#f6f4ef; font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif; color:#231914; }
    .doc { max-width:860px; margin:0 auto; background:#fff; border:1px solid #e7e1d6; border-radius:20px; overflow:hidden; box-shadow:0 6px 24px rgba(35,25,20,0.06); }
    .head { background:#231914; color:#fff; padding:22px 26px; display:flex; justify-content:space-between; align-items:flex-end; flex-wrap:wrap; gap:12px; }
    .head h1 { margin:0; font-size:19.5px; letter-spacing:-0.3px; }
    .head .sub { font-size:12px; color:#d6cfc7; margin-top:4px; }
    .head .pill { display:inline-block; background:rgba(245,158,11,0.22); border:1px solid rgba(251,191,36,0.5); color:#fde68a; font-size:11px; font-weight:700; padding:3px 9px; border-radius:999px; margin-bottom:6px; }
    .head .meta { text-align:right; font-size:12px; color:#e7e1d6; }
    .sec { padding:20px 26px; border-top:1px solid #f0ebe1; }
    .sec h2 { margin:0 0 12px; font-size:14.5px; color:#8c4a19; }
    .grid { display:grid; grid-template-columns:repeat(3, 1fr); gap:10px; }
    .card { background:#faf8f5; border:1px solid #ece6dc; border-radius:12px; padding:10px 12px; }
    .card .k { font-size:11px; color:#78716c; margin-bottom:3px; }
    .card .v { font-size:13px; font-weight:700; color:#231914; }
    table { width:100%; border-collapse:collapse; font-size:12.5px; }
    thead th { background:#f5f1ea; color:#57534e; font-weight:700; padding:9px 7px; border-top:1.5px solid #231914; border-bottom:1px solid #d6cfc7; text-align:left; font-size:11.5px; }
    thead th.r, td.r { text-align:right; font-variant-numeric:tabular-nums; }
    tr.cat-row { background:#fdfaf5; border-top:1.5px solid #e7e1d6; }
    tr.cat-row td { padding:9px 7px; font-weight:800; color:#231914; }
    tr.cat-row td.code { color:#8c4a19; font-size:12.5px; }
    tr.sub-row td { padding:7px 7px; border-top:1px dashed #f0ebe1; vertical-align:top; color:#44403c; }
    tr.sub-row td.code { padding-left:14px; color:#a8a29e; font-size:11.5px; }
    .spec-line { font-size:11px; color:#78716c; margin-top:2px; line-height:1.45; }
    tr.free-row { background:#ecfdf5; border-top:1px dashed #6ee7b7; }
    tr.free-row td { padding:9px 7px; color:#065f46; }
    .free-badge { display:inline-block; background:#059669; color:#fff; font-size:10.5px; font-weight:800; padding:2px 7px; border-radius:999px; margin-left:6px; vertical-align:middle; }
    .kpi-grid { display:grid; grid-template-columns:repeat(4, 1fr); gap:10px; margin-top:14px; }
    .kpi { border-radius:12px; padding:11px 13px; border:1px solid #e7e1d6; background:#faf8f5; }
    .kpi.mat { background:#f8fafc; border-color:#cbd5e1; }
    .kpi.lab { background:#f0fdf4; border-color:#bbf7d0; }
    .kpi.exp { background:#eff6ff; border-color:#bfdbfe; }
    .kpi.tot { background:#fef3c7; border-color:#f59e0b; }
    .kpi .k { font-size:11px; color:#57534e; font-weight:700; }
    .kpi .v { font-size:15.5px; font-weight:900; margin-top:4px; font-variant-numeric:tabular-nums; color:#1c1917; }
    .kpi.tot .v { color:#78350f; }
    .benefits { display:grid; grid-template-columns:repeat(2, 1fr); gap:10px; }
    .b-card { background:#faf8f5; border:1px solid #e7e1d6; border-radius:12px; padding:12px 14px; }
    .b-card.wide { grid-column:1 / -1; background:#fffbeb; border-color:#fcd34d; }
    .b-title { font-size:12.5px; font-weight:800; color:#231914; margin-bottom:4px; }
    .b-desc { font-size:11.8px; color:#57534e; line-height:1.55; margin:0; }
    .cta-box { margin-top:16px; background:linear-gradient(135deg, #231914 0%, #3d2817 100%); color:#fff; border-radius:16px; padding:18px 20px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:14px; }
    .cta-box .t { font-size:15px; font-weight:800; color:#fde68a; }
    .cta-box .d { font-size:12px; color:#e7e1d6; margin-top:4px; line-height:1.5; }
    .cta-btn { text-decoration:none; border:0; border-radius:12px; padding:12px 22px; font-size:13.5px; font-weight:900; cursor:pointer; background:#f59e0b; color:#1c1917; white-space:nowrap; display:inline-block; }
    .actions { padding:16px 26px 22px; border-top:1px solid #f0ebe1; display:flex; justify-content:center; gap:10px; flex-wrap:wrap; background:#faf8f5; }
    .btn { border:0; border-radius:12px; padding:10px 18px; font-size:13px; font-weight:800; cursor:pointer; text-decoration:none; display:inline-flex; align-items:center; gap:6px; }
    @media (max-width:680px) {
      .grid { grid-template-columns:repeat(2, 1fr); }
      .kpi-grid { grid-template-columns:repeat(2, 1fr); }
      .benefits { grid-template-columns:1fr; }
      .head, .sec { padding:16px; }
    }
    @media print {
      body { background:#fff; padding:0; }
      .no-print { display:none !important; }
      .doc { border:0; box-shadow:none; border-radius:0; }
    }
  </style>
</head>
<body>
  <div class="doc">
    <div class="head">
      <div>
        <div class="pill">영업 강요 없음 · 투명 원가 공개 · 성현건설 직영 시공</div>
        <h1>모노플랜 MONOPLAN · 고객 맞춤 상세 가견적서</h1>
        <div class="sub">성현건설 직영 시공 · 문서번호 #${esc(row.id)}</div>
      </div>
      <div class="meta">
        <div>접수: ${esc(kst)}</div>
        ${updatedKst ? `<div style="margin-top:3px;color:#fde68a;font-weight:700;">최종 검토: ${esc(updatedKst)}</div>` : `<div style="margin-top:3px;color:#fde68a;font-weight:700;">무료 AI 가견적서 (실측 후 최종 확정)</div>`}
      </div>
    </div>

    ${p.adminMemo ? `<div class="sec" style="background:#fffbeb;border-bottom:1px solid #fde68a;padding:13px 26px;">
      <div style="font-size:12.5px;font-weight:800;color:#92400e;">📝 대표님 검토 메모</div>
      <div style="font-size:13px;color:#292524;margin-top:4px;white-space:pre-wrap;line-height:1.6;">${esc(p.adminMemo)}</div>
    </div>` : ''}

    <div class="sec">
      <h2>1. 고객 상담 기본 정보</h2>
      <div class="grid">
        <div class="card"><div class="k">고객 성함</div><div class="v">${esc(p.name || row.customer_name || '-')}</div></div>
        <div class="card"><div class="k">연락처</div><div class="v">${esc(p.phone || row.customer_phone || '-')}</div></div>
        <div class="card"><div class="k">현장 주소 / 단지명</div><div class="v">${esc(p.address || row.address || '-')}</div></div>
        <div class="card"><div class="k">공급 평형 / 구조</div><div class="v">${esc(p.pyeong || (row.pyeong ? `${row.pyeong}평` : '-'))}${p.rooms ? ` (방${esc(p.rooms)} · 욕실${esc(p.baths || '-')})` : ''}</div></div>
        <div class="card"><div class="k">희망 착공일</div><div class="v">${esc(p.date || '협의')}</div></div>
        <div class="card"><div class="k">선택 컨셉</div><div class="v">${esc(p.concept || '-')}</div></div>
      </div>
      ${!isAdminView && publicExtraNotesHtml ? `<div style="margin-top:12px;">${publicExtraNotesHtml}</div>` : ''}
    </div>


    ${adminBriefingHtml}
    <div class="sec">
      <h2>2. 공종별 상세 내역서 <span style="font-size:11.5px;font-weight:600;color:#78716c;">(실제 현장 시공 순서 정렬)</span></h2>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr>
              <th style="width:58px;">번호</th>
              <th>공종 / 세부 내역</th>
              <th class="r" style="width:98px;">재료비</th>
              <th class="r" style="width:98px;">노무비</th>
              <th class="r" style="width:88px;">경비</th>
              <th class="r" style="width:108px;">합계</th>
            </tr>
          </thead>
          <tbody>
            ${detailRowsHtml}
            ${freeServiceRowHtml}
          </tbody>
          <tfoot>
            <tr style="background:#faf8f5;border-top:2px solid #231914;font-weight:700;">
              <td colspan="2" style="padding:9px 7px;text-align:right;">순공사비 소계 (재료·노무·경비 합계)</td>
              <td class="r" style="padding:9px 7px;">${fmtWon(totals.totalMaterial)}</td>
              <td class="r" style="padding:9px 7px;">${fmtWon(totals.totalLabor)}</td>
              <td class="r" style="padding:9px 7px;">${fmtWon(totals.totalExpense)}</td>
              <td class="r" style="padding:9px 7px;color:#231914;">${fmtWon(totals.rawTurnkey)}</td>
            </tr>
            <tr style="background:#fff;border-top:1px solid #e7e1d6;">
              <td colspan="5" style="padding:7px;text-align:right;color:#57534e;">현장 관리비 (시공·일정·A/S 책임 관리)</td>
              <td class="r" style="padding:7px;font-weight:600;">${fmtWon(totals.marginAmt)}</td>
            </tr>
            ${totals.includeVat ? `<tr style="background:#fff;border-top:1px solid #e7e1d6;">
              <td colspan="5" style="padding:7px;text-align:right;color:#57534e;">부가세 (VAT 10% 포함)</td>
              <td class="r" style="padding:7px;font-weight:600;">${fmtWon(totals.vatTurnkey)}</td>
            </tr>` : ''}
            <tr style="background:#fef3c7;border-top:2px solid #d97706;">
              <td colspan="5" style="padding:10px 7px;text-align:right;font-weight:800;font-size:13.5px;color:#78350f;">최종 견적 합계 (${totals.includeVat ? 'VAT 포함' : 'VAT 별도'})</td>
              <td class="r" style="padding:10px 7px;font-weight:900;font-size:14.5px;color:#78350f;">${fmtWon(totals.finalTurnkey)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div class="kpi-grid">
        <div class="kpi mat"><div class="k">총 재료비</div><div class="v">${fmtWon(totals.totalMaterial)}</div></div>
        <div class="kpi lab"><div class="k">총 노무비</div><div class="v">${fmtWon(totals.totalLabor)}</div></div>
        <div class="kpi exp"><div class="k">총 경비</div><div class="v">${fmtWon(totals.totalExpense)}</div></div>
        <div class="kpi tot"><div class="k">최종 견적 합계 (${totals.includeVat ? 'VAT 포함' : 'VAT 별도'})</div><div class="v">${fmtWon(totals.finalTurnkey)}</div></div>
      </div>
    </div>

    <div class="sec">
      <h2>3. 모노플랜(성현건설) 기본 제공 혜택 &amp; 책임 하자보수 기준</h2>
      <div class="benefits">
        <div class="b-card">
          <div class="b-title">📱 실시간 '내 현장 공정 노트' 무료 제공</div>
          <p class="b-desc">공사 중 매일 현장 사진·공정 진행률·정산 내역을 전용 링크 하나로 투명하게 확인하실 수 있습니다.</p>
        </div>
        <div class="b-card">
          <div class="b-title">🔍 타사 견적서 무료 비교 · 누락 항목 점검</div>
          <p class="b-desc">다른 업체 견적서가 있다면 편하게 공유해 주세요. 빠진 공정이나 과다 책정된 단가만 객관적으로 짚어드립니다.</p>
        </div>
        <div class="b-card">
          <div class="b-title">🏠 우리 집 도면 · 컨셉 AI 시뮬레이션 무료</div>
          <p class="b-desc">도면만 올려주시면 원하시는 인테리어 컨셉으로 시공 후 분위기를 무료로 미리 확인하실 수 있습니다.</p>
        </div>
        <div class="b-card">
          <div class="b-title">🎁 현관 방화문 철물 교체 무상 서비스</div>
          <p class="b-desc">전체 올수리 진행 시 도어클로저·말발굽·안전고리 신품 교체(시중 10만 원 상당)를 무상으로 챙겨드립니다.</p>
        </div>
        <div class="b-card wide">
          <div class="b-title">🛡️ 성현건설 책임 하자보수 기준 &amp; 투명 정산</div>
          <p class="b-desc">이사 전 최종 합동 점검으로 마감 상태를 꼼꼼히 보수하며, <strong>입주 후 발생되는 시공 하자는 계약 기준에 따라 책임 보증</strong>합니다. <em>(생활·이사 중 파손 및 보증기간 경과 건은 실비 청구로 진행하며, 공사 중 추가 비용은 반드시 사전 승인 후 진행합니다.)</em></p>
        </div>
      </div>

      ${!isAdminView ? `<div class="cta-box no-print">
        <div>
          <div class="t">📐 이 견적으로 무료 방문 실측 · 1:1 상담을 원하시나요?</div>
          <div class="d">견적서와 타사 비교를 충분히 검토하신 뒤, 원하실 때만 편하게 신청해 주세요.<br />신청하시면 대표님이 현장 실측 후 정확한 확정 견적서를 정리해 드립니다.</div>
        </div>
        <a class="cta-btn" href="/?openSurvey=1&amp;fromReport=${esc(row.id)}">📐 무료 방문 실측 신청하기</a>
      </div>` : ''}
    </div>

    ${isAdminView ? `<div id="direct-editor-wrap" class="sec no-print" style="display:none;background:#eef2ff;border-top:2px solid #4f46e5;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
        <div>
          <h2 style="margin:0;color:#312e81;">✏️ 관리자 직접 수정 모드 (문서 #${esc(row.id)})</h2>
          <div style="font-size:11.5px;color:#4338ca;margin-top:2px;">현장명·평수·세부 내역·오픈챗 추가 접수를 한 번에 수정하고 저장할 수 있습니다.</div>
        </div>
        <button type="button" id="btn-close-direct-edit" class="btn" style="background:#fff;color:#334155;border:1px solid #cbd5e1;padding:6px 12px;font-size:12px;">닫기</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;background:#fff;border:1px solid #c7d2fe;border-radius:10px;padding:10px 12px;margin-bottom:10px;font-size:12px;">
        <label style="font-weight:800;color:#312e81;">현장명:</label>
        <input id="ed-address" type="text" placeholder="예: 신도림 디큐브시티 B동" style="flex:1;min-width:160px;padding:5px 8px;border:1px solid #a5b4fc;border-radius:8px;font-weight:700;" />
        <label style="font-weight:800;color:#312e81;">평수:</label>
        <input id="ed-pyeong" type="number" min="10" max="120" step="1" style="width:68px;padding:5px 8px;border:1px solid #a5b4fc;border-radius:8px;font-weight:800;text-align:right;" />
        <span style="font-weight:700;color:#475569;">평</span>
        <button type="button" id="btn-rescale-pyeong" class="btn" style="background:#4f46e5;color:#fff;padding:6px 12px;font-size:11.5px;">📐 평수 비율 재계산</button>
      </div>
      <details open style="background:#fff;border:1px solid #c7d2fe;border-radius:10px;padding:8px 12px;margin-bottom:10px;">
        <summary style="cursor:pointer;font-weight:800;font-size:12px;color:#3730a3;">📋 상담내용 정리 보면서 수정하기 (${chatSummary.length}건)</summary>
        <ul style="margin:6px 0 0;padding-left:18px;font-size:11.5px;line-height:1.55;color:#334155;">${chatHtml}</ul>
      </details>
      <div style="font-size:11.5px;color:#4338ca;font-weight:700;margin-bottom:6px;">
        💡 공종을 클릭하면 <strong>세부 항목 선택창(체크·수량 추가/제외)</strong>과 금액 직접 수정 칸이 펼쳐집니다.
      </div>
      <div id="ed-accordion" style="display:grid;gap:6px;"></div>
      <div id="ed-add-trade-chips" style="display:flex;flex-wrap:wrap;gap:5px;margin-top:8px;"></div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;font-size:12px;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
          <button type="button" id="btn-ed-add" class="btn" style="background:#fff;color:#312e81;border:1px solid #818cf8;padding:6px 12px;font-size:12px;">+ 항목 추가</button>
          <label style="font-weight:700;">관리비(%): <input id="ed-margin" type="number" step="0.5" min="0" max="50" style="width:58px;padding:4px 6px;border:1px solid #cbd5e1;border-radius:6px;text-align:right;" /></label>
          <label style="font-weight:700;display:inline-flex;align-items:center;gap:4px;"><input id="ed-vat" type="checkbox" /> VAT 10% 포함</label>
        </div>
        <div id="ed-live-total" style="font-weight:900;font-size:14px;color:#312e81;"></div>
      </div>
      <div style="margin-top:8px;">
        <textarea id="ed-admin-memo" rows="2" placeholder="대표님 검토 메모 (고객 견적서 상단에 노란 박스로 표시됨)" style="width:100%;padding:8px 10px;border:1px solid #c7d2fe;border-radius:8px;font-size:12px;"></textarea>
      </div>
      <div style="margin-top:10px;background:#fff;border:1px solid #a7f3d0;border-radius:10px;padding:10px 12px;">
        <div style="font-weight:800;font-size:12.5px;color:#065f46;margin-bottom:6px;">📞 오픈챗·통화 추가 접수 메모 (AI 에이전트·관리자노트 자동 연동)</div>
        <div id="ed-extra-notes-list" style="display:grid;gap:6px;margin-bottom:8px;"></div>
        <textarea id="ed-extra-note-input" rows="2" placeholder="챗봇 상담에 누락된 오픈챗·통화 추가 요청사항을 입력하세요 (예: 주방 냉장고장 1통 추가, 현관 바닥 600각 포세린 변경 등)..." style="width:100%;padding:8px 10px;border:1px solid #6ee7b7;border-radius:8px;font-size:12px;"></textarea>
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
    </div>` : ''}

    <div class="actions no-print">
      ${isAdminView ? `
        <button type="button" id="btn-open-direct-edit" class="btn" style="background:#4f46e5;color:#fff;">✏️ 이 창에서 수정하기</button>
        <button type="button" id="btn-copy-customer-link" class="btn" style="background:#059669;color:#fff;">📤 고객용 견적서 링크 복사</button>
        <a class="btn" style="background:#8c4a19;color:#fff;" href="/?admin=1">🛠️ 관리자 ERP로 이동</a>
      ` : ''}
      <button class="btn" style="background:#231914;color:#fff;" onclick="window.print()">🖨️ 인쇄 / PDF 저장</button>
    </div>
  </div>

  ${isAdminView ? `<script>
  (function() {
    const INIT = ${initEditorJson};
    const state = {
      id: INIT.id,
      address: INIT.address || '',
      origPyeong: parseInt(String(INIT.pyeong || '').replace(/[^0-9]/g, ''), 10) || 24,
      pyeong: parseInt(String(INIT.pyeong || '').replace(/[^0-9]/g, ''), 10) || 24,
      items: (INIT.detailedItems || []).map(x => ({ ...x })),
      marginRate: Number(INIT.marginRate ?? 0.07),
      includeVat: !!INIT.includeVat,
      adminMemo: INIT.adminMemo || '',
      extraConsultNotes: Array.isArray(INIT.extraConsultNotes) ? INIT.extraConsultNotes.map(x => ({ ...x })) : []
    };
    const AREA_NAMES = ['철거', '전기', '조명', '도장', '시트', '필름', '도배', '바닥', '목공', '기타'];
    const escA = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

    function calcSummary() {
      let raw = 0;
      state.items.forEach(it => { raw += (Number(it.material)||0) + (Number(it.labor)||0) + (Number(it.expense)||0); });
      const mRate = (Number(document.getElementById('ed-margin')?.value) || 0) / 100;
      const vatOn = !!document.getElementById('ed-vat')?.checked;
      const margin = Math.round(raw * mRate);
      const vat = vatOn ? Math.round((raw + margin) * 0.1) : 0;
      const fin = Math.floor((raw + margin + vat) / 1000) * 1000;
      const el = document.getElementById('ed-live-total');
      if (el) el.textContent = '예상 합계: ' + fin.toLocaleString('ko-KR') + '원';
    }

    const openTrades = new Set();
    const TRADE_CATALOG = [
      { code: '100', name: '철거공사', items: [
        { key: 'dm_base', label: '기본 전체 철거', unit: '평', defQty: 24, mat: 16000, lab: 76000, exp: 0, kw: '기본 철거' },
        { key: 'dm_sand', label: '마루 철거·바닥 샌딩', unit: '평', defQty: 20, mat: 5000, lab: 25000, exp: 5000, kw: '샌딩' },
        { key: 'dm_bath', label: '욕실 올철거·방수 2회', unit: '개소', defQty: 2, mat: 150000, lab: 450000, exp: 100000, kw: '욕실' }
      ]},
      { code: '200', name: '설비공사', items: [
        { key: 'pl_bath', label: '욕실 수도·배수 배관 신설', unit: '개소', defQty: 1, mat: 190000, lab: 305000, exp: 0, kw: '배관' },
        { key: 'pl_ac', label: '에어컨 매립배관 질소 브로잉', unit: '식', defQty: 1, mat: 50000, lab: 150000, exp: 0, kw: '브로잉' },
        { key: 'pl_gas', label: '도시가스 배관 철거·폐전', unit: '식', defQty: 1, mat: 20000, lab: 60000, exp: 0, kw: '도시가스' },
        { key: 'pl_dist', label: '보일러 분배기 교체', unit: '식', defQty: 1, mat: 180000, lab: 180000, exp: 0, kw: '분배기' },
        { key: 'pl_boil', label: '콘덴싱 가스보일러 교체', unit: '대', defQty: 1, mat: 850000, lab: 300000, exp: 0, kw: '보일러' }
      ]},
      { code: '300', name: '창호공사', items: [
        { key: 'sh_liv', label: '거실 샷시', unit: '식', defQty: 1, mat: 2940000, lab: 630000, exp: 0, kw: '거실 샷시' },
        { key: 'sh_mas', label: '안방 샷시', unit: '식', defQty: 1, mat: 2000000, lab: 440000, exp: 0, kw: '안방 샷시' },
        { key: 'sh_rm', label: '작은방 샷시', unit: '식', defQty: 1, mat: 1630000, lab: 345000, exp: 0, kw: '작은방 샷시' },
        { key: 'sh_kit', label: '주방·다용도실 샷시', unit: '식', defQty: 1, mat: 1470000, lab: 315000, exp: 0, kw: '주방' },
        { key: 'sh_caulk', label: '외부 창호 코킹 보수', unit: 'M', defQty: 20, mat: 4000, lab: 7500, exp: 0, kw: '코킹' }
      ]},
      { code: '400', name: '확장공사', items: [
        { key: 'ex_liv', label: '거실 확장', unit: '식', defQty: 1, mat: 1900000, lab: 1470000, exp: 0, kw: '거실 확장' },
        { key: 'ex_mas', label: '안방 확장', unit: '식', defQty: 1, mat: 1210000, lab: 945000, exp: 0, kw: '안방 확장' },
        { key: 'ex_rm', label: '작은방 확장', unit: '식', defQty: 1, mat: 945000, lab: 765000, exp: 0, kw: '작은방 확장' },
        { key: 'ex_ins', label: '결로방지 벽체 단열보강', unit: '㎡', defQty: 10, mat: 37000, lab: 26000, exp: 0, kw: '단열' }
      ]},
      { code: '500', name: '목공사', items: [
        { key: 'wd_door', label: '목문(ABS 도어·문틀)', unit: '조', defQty: 4, mat: 260000, lab: 130000, exp: 0, kw: '목문' },
        { key: 'wd_mold', label: '천정 몰딩·걸레받이', unit: 'M', defQty: 45, mat: 6000, lab: 12000, exp: 0, kw: '몰딩' },
        { key: 'wd_md', label: '현관 중문 (초슬림 3연동)', unit: '식', defQty: 1, mat: 857000, lab: 277000, exp: 126000, kw: '중문' },
        { key: 'wd_curt', label: '커튼박스 간접등 목공', unit: 'M', defQty: 10, mat: 16000, lab: 24000, exp: 0, kw: '커튼박스' },
        { key: 'wd_ac', label: '에어컨 단내림 목공', unit: '개소', defQty: 2, mat: 84000, lab: 120000, exp: 0, kw: '단내림' },
        { key: 'wd_art', label: '아트월 알판 목공', unit: '식', defQty: 1, mat: 260000, lab: 350000, exp: 0, kw: '아트월' },
        { key: 'wd_tv', label: 'TV 반매립 벽체 목공', unit: '식', defQty: 1, mat: 190000, lab: 320000, exp: 0, kw: '반매립' },
        { key: 'wd_nm', label: '무몰딩·마이너스 몰딩', unit: '식', defQty: 1, mat: 370000, lab: 485000, exp: 0, kw: '무몰딩' }
      ]},
      { code: '600', name: '전기공사', items: [
        { key: 'el_sw', label: '전체 스위치·콘센트 교체', unit: '평', defQty: 24, mat: 10000, lab: 5000, exp: 0, kw: '기구' },
        { key: 'el_ind', label: '인덕션 전용선 (4sq·30A)', unit: '식', defQty: 1, mat: 125000, lab: 145000, exp: 0, kw: '인덕션' },
        { key: 'el_pan', label: '노후 분전반 교체', unit: '식', defQty: 1, mat: 160000, lab: 130000, exp: 0, kw: '분전반' },
        { key: 'el_id', label: '간접등 전기 배선', unit: '개소', defQty: 1, mat: 32000, lab: 52000, exp: 0, kw: '간접등' },
        { key: 'el_cut', label: '벽면 콘센트 까대기', unit: '개소', defQty: 2, mat: 30000, lab: 90000, exp: 0, kw: '까대기' }
      ]},
      { code: '700', name: '조명공사', items: [
        { key: 'lt_led', label: '기본 전체 LED·다운라이트', unit: '평', defQty: 24, mat: 26000, lab: 13000, exp: 0, kw: 'LED' },
        { key: 'lt_id', label: '간접등 기구 (T5/LED바)', unit: '개소', defQty: 1, mat: 52000, lab: 29000, exp: 0, kw: '간접등' },
        { key: 'lt_ln', label: '라인조명 (특화)', unit: '식', defQty: 1, mat: 580000, lab: 355000, exp: 0, kw: '라인조명' },
        { key: 'lt_fan', label: '실링팬 설치 (특화)', unit: '식', defQty: 1, mat: 260000, lab: 180000, exp: 0, kw: '실링팬' }
      ]},
      { code: '800', name: '타일공사', items: [
        { key: 'tl_bath', label: '욕실 올수리 타일 (600각)', unit: '개소', defQty: 2, mat: 890000, lab: 1000000, exp: 0, kw: '욕실' },
        { key: 'tl_kit', label: '주방 벽 타일 (미드웨이)', unit: '㎡', defQty: 5, mat: 37000, lab: 55000, exp: 0, kw: '주방' },
        { key: 'tl_ent', label: '현관 바닥 타일 (600각)', unit: '㎡', defQty: 3, mat: 47000, lab: 74000, exp: 0, kw: '현관' },
        { key: 'tl_bal', label: '발코니 바닥 타일', unit: '㎡', defQty: 10, mat: 26000, lab: 44000, exp: 0, kw: '발코니' },
        { key: 'tl_joly', label: '욕실 졸리컷 마감', unit: '개소', defQty: 1, mat: 52000, lab: 250000, exp: 0, kw: '졸리컷' },
        { key: 'tl_poly', label: '폴리우레아 줄눈', unit: '식', defQty: 1, mat: 125000, lab: 260000, exp: 0, kw: '폴리우레아' },
        { key: 'tl_kera', label: '케라폭시 줄눈', unit: '식', defQty: 1, mat: 315000, lab: 525000, exp: 0, kw: '케라폭시' }
      ]},
      { code: '900', name: '욕실공사', items: [
        { key: 'bt_set', label: '도기 세트 (양변기·세면기)', unit: '조', defQty: 2, mat: 590000, lab: 200000, exp: 0, kw: '도기' },
        { key: 'bt_fau', label: '욕실 수전·악세사리', unit: '개소', defQty: 2, mat: 1120000, lab: 220000, exp: 0, kw: '수전' },
        { key: 'bt_smc', label: '욕실 SMC 돔천정', unit: '개소', defQty: 2, mat: 230000, lab: 160000, exp: 0, kw: 'SMC' },
        { key: 'bt_part', label: '강화유리 샤워파티션', unit: '개소', defQty: 1, mat: 295000, lab: 145000, exp: 0, kw: '파티션' },
        { key: 'bt_hug', label: '힘펠 휴젠뜨 복합환풍기', unit: '개소', defQty: 1, mat: 495000, lab: 84000, exp: 0, kw: '휴젠뜨' }
      ]},
      { code: '1100', name: '도장공사', items: [
        { key: 'pt_bio', label: '베란다 바이오세라믹 탄성코트', unit: '식', defQty: 1, mat: 260000, lab: 315000, exp: 0, kw: '탄성코트' },
        { key: 'pt_wat', label: '발코니 수성페인트 도장', unit: '식', defQty: 1, mat: 125000, lab: 220000, exp: 0, kw: '수성' }
      ]},
      { code: '1200', name: '필름공사', items: [
        { key: 'fm_std', label: '일반 인테리어 필름', unit: 'M', defQty: 45, mat: 9500, lab: 18000, exp: 0, kw: '필름' },
        { key: 'fm_fr', label: '방염 인테리어 필름', unit: 'M', defQty: 20, mat: 18000, lab: 18000, exp: 0, kw: '방염' }
      ]},
      { code: '1300', name: '도배공사', items: [
        { key: 'wp_silk', label: '전체 실크 도배', unit: '평', defQty: 24, mat: 54000, lab: 55000, exp: 0, kw: '전체 실크' },
        { key: 'wp_mix', label: '공용 실크 + 방 합지', unit: '평', defQty: 24, mat: 35000, lab: 44000, exp: 0, kw: '합지' },
        { key: 'wp_dia', label: '프리미엄 디아망 실크', unit: '평', defQty: 24, mat: 74000, lab: 63000, exp: 0, kw: '디아망' }
      ]},
      { code: '1400', name: '바닥공사', items: [
        { key: 'fl_gm', label: '친환경 강마루', unit: '평', defQty: 22, mat: 86000, lab: 32000, exp: 0, kw: '강마루' },
        { key: 'fl_l22', label: '장판 2.2T', unit: '평', defQty: 22, mat: 28000, lab: 16000, exp: 0, kw: '2.2T' },
        { key: 'fl_l32', label: '장판 3.2T', unit: '평', defQty: 22, mat: 55000, lab: 21000, exp: 0, kw: '3.2T' },
        { key: 'fl_por', label: '포세린 타일 바닥', unit: '평', defQty: 22, mat: 120000, lab: 100000, exp: 0, kw: '포세린' },
        { key: 'fl_hw', label: '원목마루', unit: '평', defQty: 22, mat: 220000, lab: 59000, exp: 0, kw: '원목' }
      ]},
      { code: '1500', name: '가구공사', items: [
        { key: 'gg_sink', label: '기본 싱크대 (상·하부장)', unit: 'M', defQty: 3.2, mat: 730000, lab: 220000, exp: 0, kw: '싱크대' },
        { key: 'gg_shoe', label: '현관 신발장', unit: '자', defQty: 5, mat: 135000, lab: 42000, exp: 0, kw: '신발장' },
        { key: 'gg_ward', label: '붙박이장', unit: '자', defQty: 10, mat: 143000, lab: 47000, exp: 0, kw: '붙박이장' },
        { key: 'gg_frig', label: '냉장고장·키큰장', unit: '자', defQty: 4, mat: 160000, lab: 42000, exp: 0, kw: '냉장고장' },
        { key: 'gg_dw', label: '식기세척기 하부장 리폼(GG-09)', unit: '식', defQty: 1, mat: 130000, lab: 38000, exp: 12000, kw: '식기세척기' },
        { key: 'gg_isl', label: '대면형 아일랜드 주방', unit: '식', defQty: 1, mat: 1360000, lab: 450000, exp: 0, kw: '아일랜드' },
        { key: 'gg_robo', label: '로봇청소기 직배수장', unit: '식', defQty: 1, mat: 240000, lab: 120000, exp: 0, kw: '로봇청소기' }
      ]},
      { code: '1600', name: '기타공사', items: [
        { key: 'et_prot', label: '승강기·공용부 보양', unit: '식', defQty: 1, mat: 160000, lab: 205000, exp: 0, kw: '보양' },
        { key: 'et_wst', label: '폐기물 반출·처리비', unit: '식', defQty: 1, mat: 210000, lab: 650000, exp: 0, kw: '폐기물' },
        { key: 'et_cln', label: '준공 입주청소', unit: '평', defQty: 24, mat: 2000, lab: 13000, exp: 0, kw: '청소' }
      ]}
    ];

    function findCatalogByTrade(catCode, catName) {
      const c = String(catCode || '').trim();
      const n = String(catName || '').trim();
      return TRADE_CATALOG.find(t => t.code === c) || TRADE_CATALOG.find(t => n && (n.includes(t.name.replace('공사','')) || t.name.includes(n))) || null;
    }

    function applyTradePresetDelta(catCode, catName, preset, qty, isAdd) {
      const q = Math.max(0.1, Number(qty) || preset.defQty || 1);
      const dMat = Math.round((Number(preset.mat) || 0) * q);
      const dLab = Math.round((Number(preset.lab) || 0) * q);
      const dExp = Math.round((Number(preset.exp) || 0) * q);
      const sign = isAdd ? 1 : -1;
      const tagText = (q !== 1 && preset.unit !== '식') ? (preset.label + ' ' + q + preset.unit) : preset.label;

      const tradeIdxs = [];
      state.items.forEach((it, i) => {
        if (String(it.catCode) === String(catCode) && String(it.catName) === String(catName)) tradeIdxs.push(i);
      });

      if (isAdd && tradeIdxs.length === 0) {
        const base = parseInt(catCode, 10) || 1600;
        if (dMat > 0) state.items.push({ catCode, catName, itemCode: String(base + 1), name: catName + ' 자재', spec: tagText, material: dMat, labor: 0, expense: 0 });
        if (dLab > 0) state.items.push({ catCode, catName, itemCode: String(base + 2), name: catName + ' 시공 인건비', spec: tagText, material: 0, labor: dLab, expense: 0 });
        if (dExp > 0) state.items.push({ catCode, catName, itemCode: String(base + 3), name: catName + ' 운반·경비', spec: tagText, material: 0, labor: 0, expense: dExp });
        if (dMat === 0 && dLab === 0 && dExp === 0) {
          state.items.push({ catCode, catName, itemCode: String(base + 1), name: preset.label, spec: tagText, material: 0, labor: 0, expense: 0 });
        }
        state.items.sort((a, b) => (parseInt(a.catCode, 10) || 9999) - (parseInt(b.catCode, 10) || 9999));
        return;
      }

      // Adjust mat / lab / exp rows inside this trade (or add new row if absent)
      const findKindIdx = (kind) => tradeIdxs.find(i => {
        const it = state.items[i];
        if (kind === 'mat') return (Number(it.material) || 0) > 0 && (Number(it.labor) || 0) === 0 && (Number(it.expense) || 0) === 0;
        if (kind === 'lab') return (Number(it.labor) || 0) > 0 && (Number(it.material) || 0) === 0 && (Number(it.expense) || 0) === 0;
        return (Number(it.expense) || 0) > 0 && (Number(it.material) || 0) === 0 && (Number(it.labor) || 0) === 0;
      });

      const matIdx = findKindIdx('mat') ?? tradeIdxs[0];
      const labIdx = findKindIdx('lab') ?? tradeIdxs[0];
      const expIdx = findKindIdx('exp') ?? tradeIdxs[0];
      if (dMat > 0 && matIdx !== undefined) state.items[matIdx].material = Math.max(0, (Number(state.items[matIdx].material) || 0) + sign * dMat);
      if (dLab > 0 && labIdx !== undefined) state.items[labIdx].labor = Math.max(0, (Number(state.items[labIdx].labor) || 0) + sign * dLab);
      if (dExp > 0 && expIdx !== undefined) state.items[expIdx].expense = Math.max(0, (Number(state.items[expIdx].expense) || 0) + sign * dExp);

      // Update spec text cleanly across trade rows
      tradeIdxs.forEach(i => {
        const curSpec = String(state.items[i].spec || '').trim();
        if (isAdd) {
          if (!curSpec) state.items[i].spec = tagText;
          else if (!curSpec.includes(preset.kw)) state.items[i].spec = curSpec + ' + ' + tagText;
        } else {
          const parts = curSpec.split(/\s*[+·]\s*/).filter(p => p && !p.includes(preset.kw));
          state.items[i].spec = parts.join(' + ');
        }
      });
    }

    function renderRows() {
      const acc = document.getElementById('ed-accordion');
      const chips = document.getElementById('ed-add-trade-chips');
      if (!acc) return;

      // Group items by catCode::catName in canonical order
      const groups = [];
      const gMap = new Map();
      state.items.forEach((it, idx) => {
        const cCode = String(it.catCode || '1600').trim();
        const cName = String(it.catName || '기타공사').trim();
        const key = cCode + '::' + cName;
        if (!gMap.has(key)) {
          const g = { key, catCode: cCode, catName: cName, indices: [], mat: 0, lab: 0, exp: 0, specs: [] };
          gMap.set(key, g);
          groups.push(g);
        }
        const g = gMap.get(key);
        g.indices.push(idx);
        g.mat += (Number(it.material) || 0);
        g.lab += (Number(it.labor) || 0);
        g.exp += (Number(it.expense) || 0);
        if (it.spec && !g.specs.includes(it.spec)) g.specs.push(it.spec);
      });
      groups.sort((a, b) => (parseInt(a.catCode, 10) || 9999) - (parseInt(b.catCode, 10) || 9999));

      acc.innerHTML = groups.map(g => {
        const tot = g.mat + g.lab + g.exp;
        const isOpen = openTrades.has(g.key);
        const specSummary = g.specs.join(' · ') || '세부 항목 확인';
        const catDef = findCatalogByTrade(g.catCode, g.catName);

        let bodyHtml = '';
        if (isOpen) {
          let pickerHtml = '';
          if (catDef && catDef.items.length) {
            const joinedSpec = g.specs.join(' ');
            pickerHtml =
              '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;margin-bottom:8px;">' +
                '<div style="font-size:11px;font-weight:800;color:#312e81;margin-bottom:6px;">☑️ ' + escA(g.catName) + ' 세부 항목 빠른 추가 · 제외 (체크 시 자동 가감)</div>' +
                '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(235px,1fr));gap:5px;">' +
                catDef.items.map(pr => {
                  const unitSum = (pr.mat || 0) + (pr.lab || 0) + (pr.exp || 0);
                  const isIncluded = joinedSpec.includes(pr.kw);
                  return (
                    '<div style="display:flex;align-items:center;justify-content:space-between;gap:4px;background:' + (isIncluded ? '#eef2ff' : '#fff') + ';border:1px solid ' + (isIncluded ? '#818cf8' : '#cbd5e1') + ';border-radius:7px;padding:4px 7px;font-size:11px;">' +
                      '<label style="display:flex;align-items:center;gap:5px;cursor:pointer;font-weight:' + (isIncluded ? '800' : '600') + ';color:#1e293b;min-width:0;">' +
                        '<input type="checkbox" class="ed-preset-chk" data-tkey="' + escA(g.key) + '" data-ccode="' + escA(g.catCode) + '" data-cname="' + escA(g.catName) + '" data-pkey="' + escA(pr.key) + '" ' + (isIncluded ? 'checked' : '') + ' />' +
                        '<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="' + escA(pr.label) + '">' + escA(pr.label) + '</span>' +
                      '</label>' +
                      '<div style="display:flex;align-items:center;gap:3px;flex-shrink:0;">' +
                        '<input type="number" step="0.5" min="0.5" value="' + pr.defQty + '" data-pqty="' + escA(g.key + '::' + pr.key) + '" style="width:42px;padding:2px 3px;border:1px solid #cbd5e1;border-radius:4px;text-align:right;font-size:10.5px;" />' +
                        '<span style="font-size:10px;color:#64748b;">' + escA(pr.unit) + '</span>' +
                        '<span style="font-size:10px;color:#4f46e5;font-weight:700;">' + Math.round(unitSum / 10000) + '만</span>' +
                      '</div>' +
                    '</div>'
                  );
                }).join('') +
                '</div>' +
              '</div>';
          }

          const rowsHtml = g.indices.map(idx => {
            const it = state.items[idx];
            return (
              '<tr style="border-top:1px solid #e2e8f0;">' +
                '<td style="padding:4px;"><input data-i="' + idx + '" data-k="itemCode" value="' + escA(it.itemCode) + '" style="width:46px;padding:3px;border:1px solid #cbd5e1;border-radius:5px;font-size:11px;" /></td>' +
                '<td style="padding:4px;"><input data-i="' + idx + '" data-k="name" value="' + escA(it.name) + '" style="width:100%;padding:3px 6px;border:1px solid #cbd5e1;border-radius:5px;font-size:11.5px;font-weight:700;" />' +
                '<input data-i="' + idx + '" data-k="spec" value="' + escA(it.spec || '') + '" placeholder="고객 요구사양..." style="width:100%;margin-top:3px;padding:3px 6px;border:1px dashed #cbd5e1;border-radius:5px;font-size:10.5px;color:#475569;" /></td>' +
                '<td style="padding:4px;"><input type="number" data-i="' + idx + '" data-k="material" value="' + (Number(it.material)||0) + '" style="width:82px;padding:3px 5px;border:1px solid #cbd5e1;border-radius:5px;text-align:right;font-size:11px;" /></td>' +
                '<td style="padding:4px;"><input type="number" data-i="' + idx + '" data-k="labor" value="' + (Number(it.labor)||0) + '" style="width:82px;padding:3px 5px;border:1px solid #cbd5e1;border-radius:5px;text-align:right;font-size:11px;" /></td>' +
                '<td style="padding:4px;"><input type="number" data-i="' + idx + '" data-k="expense" value="' + (Number(it.expense)||0) + '" style="width:74px;padding:3px 5px;border:1px solid #cbd5e1;border-radius:5px;text-align:right;font-size:11px;" /></td>' +
                '<td style="padding:4px;text-align:center;"><button type="button" data-del="' + idx + '" style="border:0;background:transparent;color:#e11d48;cursor:pointer;font-weight:900;">✕</button></td>' +
              '</tr>'
            );
          }).join('');

          bodyHtml =
            '<div style="padding:10px;border-top:1px solid #e0e7ff;background:#fff;">' +
              pickerHtml +
              '<div style="overflow-x:auto;">' +
                '<table style="width:100%;font-size:11px;border-collapse:collapse;">' +
                  '<thead><tr style="color:#64748b;text-align:left;"><th style="width:50px;">번호</th><th>세부 내역명 / 요구사양</th><th style="width:88px;text-align:right;">재료비</th><th style="width:88px;text-align:right;">노무비</th><th style="width:80px;text-align:right;">경비</th><th style="width:28px;text-align:center;">삭제</th></tr></thead>' +
                  '<tbody>' + rowsHtml + '</tbody>' +
                '</table>' +
              '</div>' +
              '<div style="margin-top:6px;display:flex;justify-content:space-between;align-items:center;">' +
                '<button type="button" class="ed-add-row-in-trade" data-ccode="' + escA(g.catCode) + '" data-cname="' + escA(g.catName) + '" style="border:1px solid #c7d2fe;background:#eef2ff;color:#3730a3;border-radius:6px;padding:3px 9px;font-size:11px;font-weight:700;cursor:pointer;">+ 이 공종에 직접 항목 추가</button>' +
                '<button type="button" class="ed-del-trade" data-tkey="' + escA(g.key) + '" style="border:1px solid #fecdd3;background:#fff1f2;color:#be123c;border-radius:6px;padding:3px 9px;font-size:11px;font-weight:700;cursor:pointer;">🗑️ 이 공종 전체 삭제</button>' +
              '</div>' +
            '</div>';
        }

        return (
          '<div style="border:1px solid ' + (isOpen ? '#6366f1' : '#c7d2fe') + ';border-radius:10px;overflow:hidden;background:#fff;">' +
            '<div class="ed-trade-hdr" data-tkey="' + escA(g.key) + '" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;cursor:pointer;background:' + (isOpen ? '#eef2ff' : '#fff') + ';">' +
              '<div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">' +
                '<span style="font-size:11px;font-weight:900;color:#4f46e5;width:14px;">' + (isOpen ? '▼' : '▶') + '</span>' +
                '<span style="font-size:11px;font-weight:800;color:#64748b;background:#f1f5f9;padding:1px 6px;border-radius:5px;">' + escA(g.catCode) + '</span>' +
                '<span style="font-size:12.5px;font-weight:900;color:#1e1b4b;">' + escA(g.catName) + '</span>' +
                '<span style="font-size:11px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:300px;">' + escA(specSummary) + '</span>' +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:10px;flex-shrink:0;">' +
                '<span style="font-size:10.5px;color:#64748b;">재료 ' + g.mat.toLocaleString('ko-KR') + ' · 노무 ' + g.lab.toLocaleString('ko-KR') + ' · 경비 ' + g.exp.toLocaleString('ko-KR') + '</span>' +
                '<span style="font-size:12.5px;font-weight:900;color:#1e1b4b;">' + tot.toLocaleString('ko-KR') + '원</span>' +
              '</div>' +
            '</div>' +
            bodyHtml +
          '</div>'
        );
      }).join('');

      // Render quick-add chips for trades not currently in the quote
      if (chips) {
        const existingCodes = new Set(groups.map(g => g.catCode));
        const missing = TRADE_CATALOG.filter(t => !existingCodes.has(t.code));
        chips.innerHTML = missing.length
          ? '<span style="font-size:11px;font-weight:700;color:#64748b;align-self:center;margin-right:4px;">미포함 공종 추가:</span>' +
            missing.map(t => '<button type="button" class="ed-add-missing-trade" data-ccode="' + escA(t.code) + '" data-cname="' + escA(t.name) + '" style="border:1px dashed #94a3b8;background:#fff;color:#334155;border-radius:99px;padding:3px 10px;font-size:11px;font-weight:700;cursor:pointer;">+ ' + escA(t.code) + ' ' + escA(t.name) + '</button>').join('')
          : '';
        chips.querySelectorAll('.ed-add-missing-trade').forEach(btn => {
          btn.addEventListener('click', () => {
            const cCode = btn.dataset.ccode;
            const cName = btn.dataset.cname;
            const base = parseInt(cCode, 10) || 1600;
            state.items.push({ catCode: cCode, catName: cName, itemCode: String(base + 1), name: cName + ' 자재', spec: '', material: 0, labor: 0, expense: 0 });
            state.items.push({ catCode: cCode, catName: cName, itemCode: String(base + 2), name: cName + ' 시공 인건비', spec: '', material: 0, labor: 0, expense: 0 });
            state.items.sort((a, b) => (parseInt(a.catCode, 10) || 9999) - (parseInt(b.catCode, 10) || 9999));
            openTrades.add(cCode + '::' + cName);
            renderRows();
          });
        });
      }

      // Bind accordion toggle
      acc.querySelectorAll('.ed-trade-hdr').forEach(hdr => {
        hdr.addEventListener('click', () => {
          const k = hdr.dataset.tkey;
          if (openTrades.has(k)) openTrades.delete(k);
          else openTrades.add(k);
          renderRows();
        });
      });

      // Bind preset checkboxes
      acc.querySelectorAll('.ed-preset-chk').forEach(chk => {
        chk.addEventListener('change', () => {
          const cCode = chk.dataset.ccode;
          const cName = chk.dataset.cname;
          const pKey = chk.dataset.pkey;
          const tKey = chk.dataset.tkey;
          const catDef = findCatalogByTrade(cCode, cName);
          const pr = catDef && catDef.items.find(x => x.key === pKey);
          if (!pr) return;
          const qtyInp = acc.querySelector('[data-pqty="' + tKey + '::' + pKey + '"]');
          const qtyVal = qtyInp ? Number(qtyInp.value) : pr.defQty;
          applyTradePresetDelta(cCode, cName, pr, qtyVal, chk.checked);
          renderRows();
        });
      });

      // Bind inline edits
      acc.querySelectorAll('input[data-k]').forEach(inp => {
        inp.addEventListener('input', () => {
          const idx = Number(inp.dataset.i);
          const k = inp.dataset.k;
          state.items[idx][k] = (k === 'material' || k === 'labor' || k === 'expense') ? (Number(inp.value) || 0) : inp.value;
          calcSummary();
        });
      });
      acc.querySelectorAll('button[data-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.items.splice(Number(btn.dataset.del), 1);
          renderRows();
        });
      });
      acc.querySelectorAll('.ed-add-row-in-trade').forEach(btn => {
        btn.addEventListener('click', () => {
          const cCode = btn.dataset.ccode;
          const cName = btn.dataset.cname;
          const base = parseInt(cCode, 10) || 1600;
          state.items.push({ catCode: cCode, catName: cName, itemCode: String(base + 9), name: cName + ' 추가 항목', spec: '현장 추가 요청', material: 0, labor: 0, expense: 0 });
          renderRows();
        });
      });
      acc.querySelectorAll('.ed-del-trade').forEach(btn => {
        btn.addEventListener('click', () => {
          const tKey = btn.dataset.tkey;
          state.items = state.items.filter(it => (String(it.catCode || '1600').trim() + '::' + String(it.catName || '기타공사').trim()) !== tKey);
          openTrades.delete(tKey);
          renderRows();
        });
      });
      calcSummary();
    }

    function renderExtraNotes() {
      const box = document.getElementById('ed-extra-notes-list');
      if (!box) return;
      if (!state.extraConsultNotes.length) {
        box.innerHTML = '<div style="font-size:11.5px;color:#64748b;">등록된 추가 접수 메모가 없습니다.</div>';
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

    function openDirectEdit() {
      const wrap = document.getElementById('direct-editor-wrap');
      if (!wrap) return;
      wrap.style.display = 'block';
      document.getElementById('ed-address').value = state.address;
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

    document.getElementById('btn-open-direct-edit')?.addEventListener('click', openDirectEdit);
    document.getElementById('btn-close-direct-edit')?.addEventListener('click', () => {
      const wrap = document.getElementById('direct-editor-wrap');
      if (wrap) wrap.style.display = 'none';
    });
    document.getElementById('btn-copy-customer-link')?.addEventListener('click', async () => {
      const custUrl = location.origin + '/api/report?id=' + encodeURIComponent(state.id);
      try {
        await navigator.clipboard.writeText(custUrl);
        alert('고객용 견적서 링크가 복사되었습니다!\\n' + custUrl);
      } catch (_) {
        prompt('아래 고객용 견적서 링크를 복사해 주세요:', custUrl);
      }
    });
    document.getElementById('ed-margin')?.addEventListener('input', calcSummary);
    document.getElementById('ed-vat')?.addEventListener('change', calcSummary);
    document.getElementById('btn-ed-add')?.addEventListener('click', () => {
      const nextNum = state.items.length ? (parseInt(state.items[state.items.length - 1].itemCode, 10) || 1600) + 1 : 1601;
      state.items.push({ catCode: '1600', catName: '기타공사', itemCode: String(nextNum), name: '신규 세부 항목', spec: '현장 추가 요청', material: 0, labor: 0, expense: 0 });
      renderRows();
    });
    document.getElementById('btn-ed-add-note')?.addEventListener('click', () => {
      if (appendPendingExtraNote()) {
        document.getElementById('ed-status').textContent = '추가 접수 메모가 목록에 반영되었습니다. [💾 저장 및 견적서 갱신]을 눌러 서버에 저장하세요.';
      }
    });
    document.getElementById('btn-rescale-pyeong')?.addEventListener('click', () => {
      const newPy = parseInt(document.getElementById('ed-pyeong').value, 10);
      if (!newPy || newPy < 10 || newPy > 120) return alert('10~120 사이의 평수를 입력해 주세요.');
      const ratio = newPy / (state.pyeong || 24);
      state.items.forEach(it => {
        if (AREA_NAMES.some(k => String(it.catName || '').includes(k))) {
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
        const newAddr = (document.getElementById('ed-address').value || '').trim();
        const res = await fetch('/api/report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: state.id,
            passcode: pass,
            address: newAddr,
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
  })();
  </script>` : ''}
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(html);
  } catch (err) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(500).send(`<h3>견적서 조회 오류: ${esc(err.message || err)}</h3>`);
  }
}
