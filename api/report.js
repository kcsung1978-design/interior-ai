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
          <p class="b-desc">다른 업체 견적서가 있다면 편하게 공유해 주세요. 빠진 공정이나 과다 책정된· 단가만 객관적으로 짚어드립니다.</p>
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
        💡 공종을 클릭하면 하부 세부 내역이 항목별로 펼쳐져 <strong>금액 수정·삭제</strong>를 바로 할 수 있습니다.
      </div>
      <div id="ed-accordion" style="display:grid;gap:6px;"></div>
      <div id="ed-item-picker-modal" style="display:none;position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,0.55);align-items:center;justify-content:center;padding:14px;">
        <div style="width:100%;max-width:680px;max-height:86vh;display:flex;flex-direction:column;background:#fff;border-radius:14px;border:1px solid #c7d2fe;box-shadow:0 20px 50px rgba(15,23,42,0.28);overflow:hidden;">
          <div style="background:#1e1b4b;color:#fff;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div>
              <div style="font-weight:900;font-size:14px;">📦 공종별 보유 항목 선택 추가</div>
              <div style="font-size:11px;color:#c7d2fe;margin-top:2px;">공종을 고르고 모노플랜 표준 항목을 선택하세요. 추가 후 금액은 자유롭게 수정할 수 있습니다.</div>
            </div>
            <button type="button" id="btn-ed-picker-close" style="border:0;background:rgba(255,255,255,0.14);color:#fff;border-radius:8px;padding:5px 10px;font-size:11.5px;font-weight:800;cursor:pointer;">닫기 ✕</button>
          </div>
          <div id="ed-picker-tabs" style="display:flex;flex-wrap:wrap;gap:5px;padding:10px 14px;background:#f8fafc;border-bottom:1px solid #e2e8f0;"></div>
          <div id="ed-picker-list" style="flex:1;overflow-y:auto;padding:10px 14px;display:grid;gap:6px;"></div>
          <div style="padding:10px 14px;background:#f8fafc;border-top:1px solid #e2e8f0;display:grid;gap:8px;">
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
              <span style="font-size:11px;font-weight:800;color:#475569;">직접 입력:</span>
              <input id="ed-picker-custom-name" type="text" placeholder="단가표에 없는 항목명 직접 입력 (선택)" style="flex:1;min-width:160px;padding:5px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:11.5px;" />
              <input id="ed-picker-custom-amt" type="number" step="10000" placeholder="금액(원)" style="width:110px;padding:5px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:11.5px;text-align:right;font-weight:700;" />
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <div id="ed-picker-sel-info" style="font-size:11.5px;font-weight:800;color:#4338ca;">선택된 항목 없음</div>
              <div style="display:flex;gap:6px;">
                <button type="button" id="btn-ed-picker-cancel" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:8px;padding:6px 12px;font-size:12px;font-weight:700;cursor:pointer;">취소</button>
                <button type="button" id="btn-ed-picker-apply" style="border:0;background:#4f46e5;color:#fff;border-radius:8px;padding:6px 16px;font-size:12px;font-weight:800;cursor:pointer;">선택 항목 추가</button>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;font-size:12px;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
          <button type="button" id="btn-ed-add" class="btn" style="background:#fff;color:#312e81;border:1px solid #818cf8;padding:6px 12px;font-size:12px;">+ 항목 추가</button>
          <label style="font-weight:700;">관리비(%): <input id="ed-margin" type="number" step="0.5" min="0" max="50" style="width:58px;padding:4px 6px;border:1px solid #cbd5e1;border-radius:6px;text-align:right;" /></label>
          <label style="font-weight:700;display:inline-flex;align-items:center;gap:4px;"><input id="ed-vat" type="checkbox" /> VAT 10% 포함</label>
        </div>
        <div id="ed-live-total" style="font-weight:900;font-size:14px;color:#312e81;"></div>
      </div>
      <div style="margin-top:8px;">
        <div style="margin-top:10px;border:1px solid #fcd34d;background:#fffbeb;border-radius:10px;padding:10px 12px;">
        <label for="ed-admin-memo" style="display:block;font-size:12px;font-weight:800;color:#92400e;margin-bottom:6px;">📝 대표님 검토 메모 <span style="font-weight:600;color:#b45309;">(고객 견적서 상단 노란 박스에 표시 · 항목 변경 자동 기록 + 직접 멘트 입력)</span></label>
        <textarea id="ed-admin-memo" rows="5" placeholder="대표님 검토 멘트를 입력하세요. (항목 추가·제외·평수 재계산 내역도 자동으로 함께 기록됩니다)" style="width:100%;min-height:110px;line-height:1.6;border:1px solid #f59e0b;border-radius:8px;padding:8px 10px;font-size:12.5px;background:#fff;color:#1e293b;resize:vertical;"></textarea>
      </div>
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

  ${isAdminView ? `
      <div id="ed-mle-modal" style="display:none;position:fixed;inset:0;z-index:10000;background:rgba(15,23,42,.55);align-items:center;justify-content:center;padding:16px;">
        <div style="width:100%;max-width:440px;background:#fff;border-radius:14px;box-shadow:0 20px 50px rgba(0,0,0,.28);overflow:hidden;">
          <div style="display:flex;align-items:center;justify-content:space-between;background:#1e1b4b;color:#fff;padding:12px 16px;">
            <div>
              <div style="font-size:13.5px;font-weight:900;">💰 항목 재·노·경 상세 수정</div>
              <div id="ed-mle-trade-label" style="font-size:11px;color:#c7d2fe;margin-top:2px;"></div>
            </div>
            <button type="button" id="btn-ed-mle-close" style="border:0;background:rgba(255,255,255,.15);color:#fff;border-radius:7px;padding:4px 9px;font-size:12px;font-weight:800;cursor:pointer;">닫기 ✕</button>
          </div>
          <div style="padding:14px 16px;display:flex;flex-direction:column;gap:10px;">
            <div>
              <label style="display:block;font-size:11px;font-weight:800;color:#475569;margin-bottom:4px;">세부 항목명</label>
              <input type="text" id="ed-mle-label" style="width:100%;padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12.5px;font-weight:700;color:#1e293b;" />
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">
              <div>
                <label style="display:block;font-size:11px;font-weight:800;color:#1d4ed8;margin-bottom:4px;">재료비 (원)</label>
                <input type="number" id="ed-mle-mat" step="10000" min="0" style="width:100%;padding:7px 8px;border:1px solid #93c5fd;background:#eff6ff;border-radius:8px;text-align:right;font-size:12.5px;font-weight:800;color:#1e3a8a;" />
              </div>
              <div>
                <label style="display:block;font-size:11px;font-weight:800;color:#047857;margin-bottom:4px;">노무비 (원)</label>
                <input type="number" id="ed-mle-lab" step="10000" min="0" style="width:100%;padding:7px 8px;border:1px solid #6ee7b7;background:#ecfdf5;border-radius:8px;text-align:right;font-size:12.5px;font-weight:800;color:#065f46;" />
              </div>
              <div>
                <label style="display:block;font-size:11px;font-weight:800;color:#b45309;margin-bottom:4px;">경비 (원)</label>
                <input type="number" id="ed-mle-exp" step="10000" min="0" style="width:100%;padding:7px 8px;border:1px solid #fcd34d;background:#fffbeb;border-radius:8px;text-align:right;font-size:12.5px;font-weight:800;color:#92400e;" />
              </div>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;background:#f8fafc;border:1px solid #e2e8f0;border-radius:9px;padding:9px 12px;">
              <span style="font-size:11.5px;font-weight:800;color:#475569;">항목 합계 (재료+노무+경비)</span>
              <span id="ed-mle-total" style="font-size:15px;font-weight:900;color:#1e1b4b;">0원</span>
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;padding:10px 16px 14px;border-top:1px solid #e2e8f0;background:#f8fafc;">
            <button type="button" id="btn-ed-mle-cancel" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:8px;padding:6px 14px;font-size:12px;font-weight:700;cursor:pointer;">취소</button>
            <button type="button" id="btn-ed-mle-apply" style="border:0;background:#4f46e5;color:#fff;border-radius:8px;padding:6px 16px;font-size:12px;font-weight:800;cursor:pointer;">적용</button>
          </div>
        </div>
      </div>

  <script>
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
    // Standard unit-price hints to split bundled spec strings into realistic individual sub-item amounts
    const SUB_PRICE_HINTS = [
      { kw: '식기세척기', amt: 180000 },
      { kw: '신발장', amt: 885000 },
      { kw: '싱크대', amt: 3800000 },
      { kw: '붙박이장', amt: 1900000 },
      { kw: '냉장고장', amt: 810000 },
      { kw: '현관 중문', amt: 1260000 },
      { kw: '중문', amt: 1260000 },
      { kw: '목문', amt: 1560000 },
      { kw: '몰딩', amt: 850000 },
      { kw: '인덕션', amt: 270000 },
      { kw: '간접등', amt: 165000 },
      { kw: '분전반', amt: 290000 },
      { kw: '도시가스', amt: 80000 },
      { kw: '질소 브로잉', amt: 200000 },
      { kw: '케라폭시', amt: 840000 },
      { kw: '폴리우레아', amt: 385000 },
      { kw: '욕실 1·2차 방수', amt: 480000 },
      { kw: '방수', amt: 480000 },
      { kw: '샌딩', amt: 650000 },
      { kw: '욕실 기존 타일', amt: 900000 },
      { kw: '폐기물', amt: 860000 },
      { kw: '보양', amt: 365000 },
      { kw: '준공청소', amt: 360000 }
    ];

    const DEFAULT_RATIOS = {
      '100': [0.15, 0.64, 0.21], '200': [0.35, 0.50, 0.15], '300': [0.75, 0.18, 0.07],
      '400': [0.55, 0.40, 0.05], '500': [0.53, 0.39, 0.08], '600': [0.38, 0.54, 0.08],
      '700': [0.62, 0.31, 0.07], '800': [0.46, 0.44, 0.10], '900': [0.68, 0.25, 0.07],
      '1000': [0.70, 0.24, 0.06], '1100': [0.45, 0.46, 0.09], '1200': [0.35, 0.55, 0.10],
      '1300': [0.44, 0.49, 0.07], '1400': [0.60, 0.32, 0.08], '1500': [0.72, 0.21, 0.07],
      '1600': [0.30, 0.45, 0.25]
    };

    // Build per-trade editable sub-item groups from state.items
    let tradeModels = [];

    function estimateHintAmount(label) {
      const s = String(label || '');
      for (const h of SUB_PRICE_HINTS) {
        if (s.includes(h.kw)) return h.amt;
      }
      return 0;
    }

    function buildTradeModelsFromState() {
      const map = new Map();
      const order = [];
      state.items.forEach(it => {
        const cCode = String(it.catCode || '1600').trim();
        const cName = String(it.catName || '기타공사').trim();
        const key = cCode + '::' + cName;
        if (!map.has(key)) {
          const obj = { key, catCode: cCode, catName: cName, rawRows: [], mat: 0, lab: 0, exp: 0 };
          map.set(key, obj);
          order.push(obj);
        }
        const g = map.get(key);
        g.rawRows.push(it);
        g.mat += Math.max(0, Number(it.material) || 0);
        g.lab += Math.max(0, Number(it.labor) || 0);
        g.exp += Math.max(0, Number(it.expense) || 0);
      });
      order.sort((a, b) => (parseInt(a.catCode, 10) || 9999) - (parseInt(b.catCode, 10) || 9999));

      tradeModels = order.map(g => {
        const total = g.mat + g.lab + g.exp;
        const ratios = total > 0
          ? [g.mat / total, g.lab / total, g.exp / total]
          : (DEFAULT_RATIOS[g.catCode] || [0.5, 0.4, 0.1]);

        // Group rawRows by distinct spec string so separate items (e.g. 104 방수공사, 501 현관 중문) keep their exact own totals!
        const specBuckets = new Map();
        g.rawRows.forEach(r => {
          const sp = String(r.spec || r.name || g.catName).trim();
          const rm = Math.max(0, Math.round(Number(r.material) || 0));
          const rl = Math.max(0, Math.round(Number(r.labor) || 0));
          const re = Math.max(0, Math.round(Number(r.expense) || 0));
          if (!specBuckets.has(sp)) specBuckets.set(sp, { spec: sp, sum: 0, mat: 0, lab: 0, exp: 0, sampleName: r.name || '' });
          const bk = specBuckets.get(sp);
          bk.mat += rm; bk.lab += rl; bk.exp += re;
          bk.sum = bk.mat + bk.lab + bk.exp;
        });

        const subItems = [];
        specBuckets.forEach(b => {
          let parts = b.spec.split(/\\s*\\+\\s*/).map(x => x.trim()).filter(Boolean);
          if (parts.length === 1 && /폐기물.*보양|보양.*청소/.test(parts[0])) {
            parts = parts[0].split(/\\s*·\\s*/).map(x => x.trim()).filter(Boolean);
          }
          if (parts.length <= 1) {
            const lbl = (b.spec && b.spec !== g.catName) ? b.spec : (b.sampleName || g.catName);
            subItems.push({ label: lbl, mat: b.mat, lab: b.lab, exp: b.exp, amount: b.sum });
          } else {
            const weights = parts.map(p => estimateHintAmount(p));
            const knownSum = weights.reduce((a, c) => a + c, 0);
            const unknownCnt = weights.filter(w => w === 0).length;
            let allocs = [];
            if (unknownCnt === 0 && knownSum > 0) {
              allocs = weights.map(w => Math.round(b.sum * (w / knownSum) / 1000) * 1000);
            } else if (knownSum > 0 && knownSum < b.sum && unknownCnt > 0) {
              const rem = b.sum - knownSum;
              const eachUnk = Math.round((rem / unknownCnt) / 1000) * 1000;
              allocs = weights.map(w => w > 0 ? w : eachUnk);
            } else {
              const each = Math.round((b.sum / parts.length) / 1000) * 1000;
              allocs = parts.map(() => each);
            }
            const diff = Math.round(b.sum) - allocs.reduce((a, c) => a + c, 0);
            if (allocs.length > 0) allocs[0] = Math.max(0, allocs[0] + diff);
            let remM = b.mat, remL = b.lab, remE = b.exp;
            parts.forEach((p, i) => {
              if (i === parts.length - 1) {
                const sm = Math.max(0, remM), sl = Math.max(0, remL), se = Math.max(0, remE);
                subItems.push({ label: p, mat: sm, lab: sl, exp: se, amount: sm + sl + se });
              } else {
                const frac = b.sum > 0 ? (allocs[i] / b.sum) : (1 / parts.length);
                const sm = Math.min(remM, Math.round(b.mat * frac));
                const sl = Math.min(remL, Math.round(b.lab * frac));
                const se = Math.min(remE, Math.round(b.exp * frac));
                remM -= sm; remL -= sl; remE -= se;
                subItems.push({ label: p, mat: sm, lab: sl, exp: se, amount: sm + sl + se });
              }
            });
          }
        });

        return {
          key: g.key,
          catCode: g.catCode,
          catName: g.catName,
          ratios,
          subItems
        };
      });
    }

    function splitAmtToMLE(amount, ratios) {
      const tot = Math.max(0, Math.round(Number(amount) || 0));
      const [rM, rL] = ratios || [0.5, 0.4, 0.1];
      const mat = Math.round(tot * rM);
      const lab = Math.round(tot * rL);
      const exp = Math.max(0, tot - mat - lab);
      return { mat, lab, exp };
    }

    function subTot(s) {
      return Math.max(0, Math.round(Number(s?.mat) || 0))
        + Math.max(0, Math.round(Number(s?.lab) || 0))
        + Math.max(0, Math.round(Number(s?.exp) || 0));
    }

    function syncStateItemsFromModels() {
      const rebuilt = [];
      tradeModels.forEach(m => {
        const activeSubs = m.subItems.filter(s => s && (String(s.label || '').trim() || subTot(s) > 0));
        if (activeSubs.length === 0) return;
        const mat = activeSubs.reduce((a, s) => a + Math.max(0, Math.round(Number(s.mat) || 0)), 0);
        const lab = activeSubs.reduce((a, s) => a + Math.max(0, Math.round(Number(s.lab) || 0)), 0);
        const exp = activeSubs.reduce((a, s) => a + Math.max(0, Math.round(Number(s.exp) || 0)), 0);
        const specText = activeSubs.map(s => String(s.label || '').trim()).filter(Boolean).join(' + ');
        const base = parseInt(m.catCode, 10) || 1600;
        const matName = m.catName === '기타공사' ? '현장 보양재·입주청소·소모 자재' : (m.catName + ' 자재');
        const labName = m.catName === '기타공사' ? '보양·입주청소·마감 정리 노무비' : (m.catName + ' 시공 인건비');
        const expName = m.catName === '기타공사' ? '폐기물 반출·운반·양중 경비' : (m.catName + ' 운반·양중 경비');
        if (mat > 0) rebuilt.push({ catCode: m.catCode, catName: m.catName, itemCode: String(base + 1), name: matName, spec: specText, material: mat, labor: 0, expense: 0 });
        if (lab > 0) rebuilt.push({ catCode: m.catCode, catName: m.catName, itemCode: String(base + 2), name: labName, spec: specText, material: 0, labor: lab, expense: 0 });
        if (exp > 0) rebuilt.push({ catCode: m.catCode, catName: m.catName, itemCode: String(base + 3), name: expName, spec: specText, material: 0, labor: 0, expense: exp });
      });
      state.items = rebuilt;
    }

    function appendReviewMemo(line) {
      const el = document.getElementById('ed-admin-memo');
      if (!el || !line) return;
      const cur = (el.value || '').trim();
      el.value = cur ? (cur + '\\n' + line) : line;
      state.adminMemo = el.value;
    }

    let mleTarget = null; // { mi, si }
    function updateMleModalTotal() {
      const m = Math.max(0, Math.round(Number(document.getElementById('ed-mle-mat')?.value) || 0));
      const l = Math.max(0, Math.round(Number(document.getElementById('ed-mle-lab')?.value) || 0));
      const e = Math.max(0, Math.round(Number(document.getElementById('ed-mle-exp')?.value) || 0));
      const tEl = document.getElementById('ed-mle-total');
      if (tEl) tEl.textContent = (m + l + e).toLocaleString('ko-KR') + '원';
    }
    function openMleModal(mi, si) {
      const tr = tradeModels[mi];
      const sub = tr?.subItems?.[si];
      if (!tr || !sub) return;
      mleTarget = { mi, si };
      document.getElementById('ed-mle-trade-label').textContent = tr.catCode + ' ' + tr.catName;
      document.getElementById('ed-mle-label').value = sub.label || '';
      document.getElementById('ed-mle-mat').value = Math.max(0, Math.round(Number(sub.mat) || 0));
      document.getElementById('ed-mle-lab').value = Math.max(0, Math.round(Number(sub.lab) || 0));
      document.getElementById('ed-mle-exp').value = Math.max(0, Math.round(Number(sub.exp) || 0));
      updateMleModalTotal();
      const modal = document.getElementById('ed-mle-modal');
      if (modal) modal.style.display = 'flex';
    }
    function closeMleModal() {
      const modal = document.getElementById('ed-mle-modal');
      if (modal) modal.style.display = 'none';
      mleTarget = null;
    }
    document.getElementById('btn-ed-mle-close')?.addEventListener('click', closeMleModal);
    document.getElementById('btn-ed-mle-cancel')?.addEventListener('click', closeMleModal);
    ['ed-mle-mat', 'ed-mle-lab', 'ed-mle-exp'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', updateMleModalTotal);
    });
    document.getElementById('btn-ed-mle-apply')?.addEventListener('click', () => {
      if (!mleTarget) return closeMleModal();
      const sub = tradeModels[mleTarget.mi]?.subItems?.[mleTarget.si];
      if (sub) {
        sub.label = (document.getElementById('ed-mle-label')?.value || '').trim() || sub.label;
        sub.mat = Math.max(0, Math.round(Number(document.getElementById('ed-mle-mat')?.value) || 0));
        sub.lab = Math.max(0, Math.round(Number(document.getElementById('ed-mle-lab')?.value) || 0));
        sub.exp = Math.max(0, Math.round(Number(document.getElementById('ed-mle-exp')?.value) || 0));
        sub.amount = sub.mat + sub.lab + sub.exp;
      }
      closeMleModal();
      renderRows();
    });

    function renderRows() {
      const acc = document.getElementById('ed-accordion');
      if (!acc) return;
      syncStateItemsFromModels();

      acc.innerHTML = tradeModels.map((m, mi) => {
        const mSum = m.subItems.reduce((a, s) => a + Math.max(0, Math.round(Number(s.mat) || 0)), 0);
        const lSum = m.subItems.reduce((a, s) => a + Math.max(0, Math.round(Number(s.lab) || 0)), 0);
        const eSum = m.subItems.reduce((a, s) => a + Math.max(0, Math.round(Number(s.exp) || 0)), 0);
        const tot = mSum + lSum + eSum;
        const isOpen = openTrades.has(m.key);
        const summaryTxt = m.subItems.map(s => s.label).filter(Boolean).join(' + ') || '항목 없음';

        let bodyHtml = '';
        if (isOpen) {
          const rowsHtml = m.subItems.map((s, si) => {
            const sMat = Math.max(0, Math.round(Number(s.mat) || 0));
            const sLab = Math.max(0, Math.round(Number(s.lab) || 0));
            const sExp = Math.max(0, Math.round(Number(s.exp) || 0));
            const sTot = sMat + sLab + sExp;
            return (
              '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:6px 8px;border-top:1px solid #f1f5f9;">' +
                '<button type="button" data-mle-mi="' + mi + '" data-mle-si="' + si + '" title="클릭하여 재료비·노무비·경비 상세 수정" style="flex:1;min-width:220px;text-align:left;padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;cursor:pointer;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">' +
                  '<div style="display:flex;flex-direction:column;gap:2px;min-width:0;">' +
                    '<span style="font-size:12.5px;font-weight:800;color:#1e293b;">' + escA(s.label) + '</span>' +
                    '<span style="font-size:10.5px;font-weight:600;color:#64748b;">재료 ' + sMat.toLocaleString('ko-KR') + ' · 노무 ' + sLab.toLocaleString('ko-KR') + ' · 경비 ' + sExp.toLocaleString('ko-KR') + '</span>' +
                  '</div>' +
                  '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
                    '<span style="font-size:10.5px;font-weight:800;color:#4f46e5;background:#eef2ff;padding:2px 7px;border-radius:99px;">재·노·경 수정</span>' +
                    '<span style="font-size:13px;font-weight:900;color:#1e1b4b;min-width:86px;text-align:right;font-variant-numeric:tabular-nums;">' + sTot.toLocaleString('ko-KR') + '원</span>' +
                  '</div>' +
                '</button>' +
                '<button type="button" data-del-mi="' + mi + '" data-del-si="' + si + '" title="이 항목 삭제" style="border:0;background:transparent;color:#e11d48;cursor:pointer;font-size:14px;font-weight:900;padding:4px 6px;">✕</button>' +
              '</div>'
            );
          }).join('');
          bodyHtml =
            '<div style="border-top:1px solid #e0e7ff;background:#fff;padding:4px 8px 8px;">' +
              rowsHtml +
            '</div>';
        }

        return (
          '<div style="border:1px solid ' + (isOpen ? '#6366f1' : '#c7d2fe') + ';border-radius:10px;overflow:hidden;background:#fff;">' +
            '<div class="ed-trade-hdr" data-tkey="' + escA(m.key) + '" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;cursor:pointer;background:' + (isOpen ? '#eef2ff' : '#fff') + ';">' +
              '<div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">' +
                '<span style="font-size:11px;font-weight:900;color:#4f46e5;width:14px;">' + (isOpen ? '▼' : '▶') + '</span>' +
                '<span style="font-size:11px;font-weight:800;color:#64748b;background:#f1f5f9;padding:1px 6px;border-radius:5px;">' + escA(m.catCode) + '</span>' +
                '<span style="font-size:12.5px;font-weight:900;color:#1e1b4b;flex-shrink:0;">' + escA(m.catName) + '</span>' +
                '<span style="font-size:11.5px;color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escA(summaryTxt) + '</span>' +
              '</div>' +
              '<div class="ed-hdr-nums" style="display:flex;align-items:center;gap:8px;flex-shrink:0;">' +
                '<span style="font-size:10.5px;color:#64748b;font-weight:700;">재료 ' + mSum.toLocaleString('ko-KR') + ' · 노무 ' + lSum.toLocaleString('ko-KR') + ' · 경비 ' + eSum.toLocaleString('ko-KR') + '</span>' +
                '<span style="font-size:13px;font-weight:900;color:#1e1b4b;">' + tot.toLocaleString('ko-KR') + '원</span>' +
              '</div>' +
            '</div>' +
            bodyHtml +
          '</div>'
        );
      }).join('');

      acc.querySelectorAll('.ed-trade-hdr').forEach(hdr => {
        hdr.addEventListener('click', () => {
          const k = hdr.dataset.tkey;
          if (openTrades.has(k)) openTrades.delete(k);
          else openTrades.add(k);
          renderRows();
        });
      });

      acc.querySelectorAll('button[data-mle-si]').forEach(btn => {
        btn.addEventListener('click', () => {
          openMleModal(Number(btn.dataset.mleMi), Number(btn.dataset.mleSi));
        });
      });

      acc.querySelectorAll('input[data-sk="amount"]').forEach(inp => {
        inp.addEventListener('input', () => {
          const mi = Number(inp.dataset.mi);
          const si = Number(inp.dataset.si);
          const m = tradeModels[mi];
          const sub = m?.subItems?.[si];
          if (!m || !sub) return;
          const newAmt = Math.max(0, Math.round(Number(inp.value) || 0));
          const oldTot = subTot(sub);
          const subRatios = oldTot > 0 ? [sub.mat / oldTot, sub.lab / oldTot, sub.exp / oldTot] : m.ratios;
          const mle = splitAmtToMLE(newAmt, subRatios);
          sub.mat = mle.mat; sub.lab = mle.lab; sub.exp = mle.exp; sub.amount = newAmt;
          syncStateItemsFromModels();
          const mSum = m.subItems.reduce((a, s) => a + Math.max(0, Math.round(Number(s.mat) || 0)), 0);
          const lSum = m.subItems.reduce((a, s) => a + Math.max(0, Math.round(Number(s.lab) || 0)), 0);
          const eSum = m.subItems.reduce((a, s) => a + Math.max(0, Math.round(Number(s.exp) || 0)), 0);
          const hdr = acc.querySelector('.ed-trade-hdr[data-tkey="' + m.key + '"] .ed-hdr-nums');
          if (hdr) {
            hdr.innerHTML =
              '<span style="font-size:10.5px;color:#64748b;font-weight:700;">재료 ' + mSum.toLocaleString('ko-KR') + ' · 노무 ' + lSum.toLocaleString('ko-KR') + ' · 경비 ' + eSum.toLocaleString('ko-KR') + '</span>' +
              '<span style="font-size:13px;font-weight:900;color:#1e1b4b;">' + (mSum + lSum + eSum).toLocaleString('ko-KR') + '원</span>';
          }
          calcSummary();
        });
      });

      acc.querySelectorAll('button[data-del-si]').forEach(btn => {
        btn.addEventListener('click', () => {
          const mi = Number(btn.dataset.delMi);
          const si = Number(btn.dataset.delSi);
          const removed = tradeModels[mi]?.subItems?.[si];
          if (removed) {
            appendReviewMemo('• [제외] ' + tradeModels[mi].catName + ' - ' + removed.label + ' (-' + subTot(removed).toLocaleString('ko-KR') + '원)');
            tradeModels[mi].subItems.splice(si, 1);
            if (tradeModels[mi].subItems.length === 0) tradeModels.splice(mi, 1);
          }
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
      buildTradeModelsFromState();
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
    const MONOPLAN_ITEM_CATALOG = [
      { code: '100', name: '철거공사', items: [
        { name: '기본 아파트 전체 철거', spec: '마루·싱크·가구·문틀·몰딩·욕실', unit: '평', defQty: 24, unitPrice: 92000 },
        { name: '마루 철거 바닥 샌딩·평탄화(DM-06)', spec: '강마루·온돌마루 본드 제거 기계 샌딩·단차 보정', unit: '평', defQty: 24, unitPrice: 30000 },
        { name: '욕실 1·2차 방수공사', spec: '액체방수 + 도막방수 (개소당)', unit: '개소', defQty: 1, unitPrice: 240000 },
        { name: '상가 칸막이·천정 철거', spec: '기존 칸막이·경량천정 철거', unit: '식', defQty: 1, unitPrice: 2500000 }
      ]},
      { code: '200', name: '설비공사', items: [
        { name: '욕실 수도·배수 배관 교체', spec: 'PB관 매립 신설·방수 연동', unit: '개소', defQty: 1, unitPrice: 495000 },
        { name: '구축 전체 난방배관 교체', spec: 'XL 배관 + 방통 미장', unit: '평', defQty: 24, unitPrice: 174000 },
        { name: '보일러 분배기 교체', spec: '황동/스텐 분배기 + 에어빼기', unit: '식', defQty: 1, unitPrice: 360000 },
        { name: '노후 콘덴싱 가스보일러 교체', spec: '본체 교체·배관 연결·시운전', unit: '대', defQty: 1, unitPrice: 1150000 },
        { name: '에어컨 매립배관 질소 브로잉·기밀 점검', spec: '2개소 기준 세척·누설 점검', unit: '식', defQty: 1, unitPrice: 200000 },
        { name: '시스템에어컨 선배관·드레인 배관', spec: '코어타공·응축수 드레인 유도', unit: '식', defQty: 1, unitPrice: 455000 },
        { name: '도시가스 배관 철거·폐전', spec: '인덕션 전환 시 가스배관 정리', unit: '식', defQty: 1, unitPrice: 80000 }
      ]},
      { code: '300', name: '창호공사', items: [
        { name: '거실 샷시', spec: 'KCC 뉴프라임/LX 베스트 24T 로이', unit: '식', defQty: 1, unitPrice: 3570000 },
        { name: '안방 샷시', spec: '이중창 24T 로이·자동핸들', unit: '식', defQty: 1, unitPrice: 2440000 },
        { name: '작은방 샷시', spec: '이중창 22T 로이복층유리', unit: '식', defQty: 1, unitPrice: 1975000 },
        { name: '주방·다용도실 샷시', spec: '외창 + 터닝도어(선택)', unit: '식', defQty: 1, unitPrice: 1785000 },
        { name: '외부 창호 코킹 보수', spec: '외부 방수 실리콘 재시공', unit: 'M', defQty: 20, unitPrice: 11500 }
      ]},
      { code: '400', name: '확장공사', items: [
        { name: '거실 확장', spec: '난방배관·아이소핑크 100T 단열·미장', unit: '식', defQty: 1, unitPrice: 3370000 },
        { name: '안방 확장', spec: '난방배관·벽/천장 단열·미장', unit: '식', defQty: 1, unitPrice: 2155000 },
        { name: '작은방 확장', spec: '난방배관·단열 보강·바닥 미장', unit: '식', defQty: 1, unitPrice: 1710000 },
        { name: '결로방지 벽체 단열보강', spec: '이보드 23T·단열몰탈', unit: '㎡', defQty: 10, unitPrice: 63000 }
      ]},
      { code: '500', name: '목공사', items: [
        { name: '목문 ABS 도어·문틀', spec: '영림·예림 9mm 문선', unit: '조', defQty: 1, unitPrice: 390000 },
        { name: '현관 중문', spec: '초슬림 3연동/원슬라이딩·강화유리', unit: '식', defQty: 1, unitPrice: 1260000 },
        { name: '천정 몰딩 (평몰딩)', spec: '미니 평몰딩 MDF/PS', unit: 'M', defQty: 40, unitPrice: 9000 },
        { name: '걸레받이', spec: '4~6cm 슬림 MDF/PS', unit: 'M', defQty: 40, unitPrice: 9000 },
        { name: '에어컨 단내림 목공', spec: '석고 2P + 소송각재 박스', unit: '개소', defQty: 1, unitPrice: 204000 },
        { name: '커튼박스 간접등 목공', spec: '거실·안방 간접등 목공', unit: 'M', defQty: 10, unitPrice: 40000 },
        { name: '아트월 알판 목공', spec: 'MDF 9~12T 분할·메지 시공', unit: '식', defQty: 1, unitPrice: 610000 },
        { name: 'TV 반매립 벽체 목공', spec: '합판 12T 보강·셋톱 매립', unit: '식', defQty: 1, unitPrice: 510000 },
        { name: '무몰딩·마이너스 몰딩 (특화)', spec: '석고 2P 평탄화 + 마이너스 마감', unit: '식', defQty: 1, unitPrice: 855000 },
        { name: '히든도어·무문선 (특화)', spec: '숨김 경첩 + 무문선 프레임', unit: '식', defQty: 1, unitPrice: 1430000 },
        { name: '우물천장·등박스 목공', spec: '거실 천장 보강·간접등 박스', unit: '식', defQty: 1, unitPrice: 415000 }
      ]},
      { code: '600', name: '전기공사', items: [
        { name: '인덕션 전용선 (4sq·30A)', spec: '분전함 직결 + 누전차단기', unit: '식', defQty: 1, unitPrice: 270000 },
        { name: '노후 분전반(두꺼비집) 교체', spec: 'LS/현대 메인+분기 차단기 일괄', unit: '식', defQty: 1, unitPrice: 290000 },
        { name: '간접등 전기 배선·스위치 연동', spec: '신발장·욕실장·커튼박스 간접배선', unit: '개소', defQty: 1, unitPrice: 84000 },
        { name: '우물천장 T5 간접등 배선', spec: '루프 배선 + 전용 스위치 분리', unit: '식', defQty: 1, unitPrice: 189000 },
        { name: '전체 스위치·콘센트 기구 교체', spec: '르그랑·나노 무광 스위치', unit: '평', defQty: 24, unitPrice: 15000 },
        { name: '콘크리트 벽면 콘센트 까대기', spec: '콘크리트 컷팅·매립박스 증설', unit: '개소', defQty: 1, unitPrice: 120000 }
      ]},
      { code: '700', name: '조명공사', items: [
        { name: '기본 전체 LED 조명·다운라이트', spec: '거실·방·주방등 + 3인치 COB 매입', unit: '평', defQty: 24, unitPrice: 39000 },
        { name: '간접등 기구 T5/LED바·안정기', spec: '고연색 T5/LED바 + SMPS', unit: '개소', defQty: 1, unitPrice: 81000 },
        { name: '라인조명 (특화)', spec: '매립 알루미늄 프로파일 + LED', unit: '식', defQty: 1, unitPrice: 935000 },
        { name: '실링팬 설치 (특화)', spec: 'BLDC 저소음 + 천장 보강·스위치', unit: '식', defQty: 1, unitPrice: 440000 }
      ]},
      { code: '800', name: '타일공사', items: [
        { name: '욕실 올수리 타일', spec: '600각 포세린·방수 2회', unit: '개소', defQty: 1, unitPrice: 1890000 },
        { name: '욕실 졸리컷(면치기) 마감', spec: '45도 정밀 면치기 + 에폭시 보강', unit: '개소', defQty: 1, unitPrice: 302000 },
        { name: '포세린 아트월 (특화)', spec: '600×1200 대형 포세린 TV면', unit: '식', defQty: 1, unitPrice: 1260000 },
        { name: '주방 벽 타일 (미드웨이)', spec: '300×600 도기질/모자이크 타일', unit: '㎡', defQty: 5, unitPrice: 92000 },
        { name: '현관 바닥 타일', spec: '600각 무광 포세린 압착시공', unit: '㎡', defQty: 3, unitPrice: 121000 },
        { name: '발코니 바닥 타일', spec: '300각 논슬립 자기질', unit: '㎡', defQty: 10, unitPrice: 70000 },
        { name: '욕실·현관 폴리우레아 줄눈', spec: '욕실 2 + 현관 + 실리콘 오염방지', unit: '식', defQty: 1, unitPrice: 385000 },
        { name: '욕실·현관 케라폭시 줄눈', spec: '욕실 2 + 현관 에폭시 프리미엄', unit: '식', defQty: 1, unitPrice: 840000 },
        { name: '현관 디딤석 대리석', spec: '인조/천연 대리석 가공·시공', unit: '식', defQty: 1, unitPrice: 245000 }
      ]},
      { code: '900', name: '도기공사', items: [
        { name: '도기 세트 (양변기·세면기)', spec: '대림·아메리칸 치마형 양변기+세면기', unit: '조', defQty: 1, unitPrice: 790000 },
        { name: '욕실 SMC 돔천정', spec: 'SMC 돔천정 + 450×450 점검구', unit: '개소', defQty: 1, unitPrice: 390000 },
        { name: '욕실 젠다이 상판 대리석', spec: '하이막스·천연대리석 가공·시공', unit: '개소', defQty: 1, unitPrice: 184000 }
      ]},
      { code: '1000', name: '수전공사', items: [
        { name: '욕실 올수리 수전·악세사리', spec: '무광 니켈 수전·장·힘펠 환풍기', unit: '개소', defQty: 1, unitPrice: 1340000 },
        { name: '강화유리 샤워파티션', spec: '10T 투명/브론즈 강화유리', unit: '개소', defQty: 1, unitPrice: 440000 },
        { name: '욕실 복합환풍기 (힘펠 휴젠뜨)', spec: '타공·전동댐퍼·상시전원 배선 포함', unit: '개소', defQty: 1, unitPrice: 579000 }
      ]},
      { code: '1100', name: '도장공사', items: [
        { name: '베란다 바이오세라믹 탄성코트', spec: '밑작업·실리콘 보수·3개소 기준', unit: '식', defQty: 1, unitPrice: 575000 },
        { name: '발코니 일반 수성페인트 도장', spec: '친환경 수성 2회 도장', unit: '식', defQty: 1, unitPrice: 345000 }
      ]},
      { code: '1200', name: '필름공사', items: [
        { name: '일반 인테리어 필름', spec: 'LX 베니프·현대 보닥·영림 일반', unit: 'M', defQty: 40, unitPrice: 27500 },
        { name: '방염 인테리어 필름', spec: '방염 인증 필름 (특수·상가)', unit: 'M', defQty: 20, unitPrice: 36000 }
      ]},
      { code: '1300', name: '도배공사', items: [
        { name: '전체 실크 도배', spec: 'LX 베스띠·테라피·부직포 초배', unit: '평', defQty: 24, unitPrice: 109000 },
        { name: '공용 실크 + 방 합지', spec: '거실·주방 실크 + 침실 합지', unit: '평', defQty: 24, unitPrice: 79000 },
        { name: '전체 광폭합지', spec: 'LX 휘앙세/신한 아이리스', unit: '평', defQty: 24, unitPrice: 56000 },
        { name: '프리미엄 실크 (디아망)', spec: 'LX 디아망·고급 초배', unit: '평', defQty: 24, unitPrice: 137000 }
      ]},
      { code: '1400', name: '바닥공사', items: [
        { name: '친환경 강마루', spec: '동화 나투스진·구정 광폭 125~143mm', unit: '평', defQty: 22, unitPrice: 118000 },
        { name: '강화마루', spec: '클릭형 무접착·PE 방습매트', unit: '평', defQty: 22, unitPrice: 82000 },
        { name: '장판 2.2T', spec: 'LX 자연애/KCC 숲·용접마감', unit: '평', defQty: 22, unitPrice: 44000 },
        { name: '장판 3.2T', spec: 'LX 지아소리잠/KCC 휴가온', unit: '평', defQty: 22, unitPrice: 76000 },
        { name: '포세린 타일 바닥', spec: '600각 무광 포세린·압착시공', unit: '평', defQty: 22, unitPrice: 220000 },
        { name: '원목마루', spec: '천연 무늬목 2~3mm 단판', unit: '평', defQty: 22, unitPrice: 279000 }
      ]},
      { code: '1500', name: '가구공사', items: [
        { name: '기본 싱크대 (상·하부장)', spec: 'E0 PET + 하이막스 인조대리석', unit: 'M', defQty: 3.2, unitPrice: 950000 },
        { name: '붙박이장', spec: '한솔·동화 E0 PET 무광·댐핑 경첩', unit: '자', defQty: 10, unitPrice: 190000 },
        { name: '냉장고장·키큰장', spec: 'E0 PET 맞춤 수납장', unit: '자', defQty: 4, unitPrice: 202000 },
        { name: '현관 신발장', spec: '띄움시공·하부 간접등·거울도어', unit: '자', defQty: 5, unitPrice: 177000 },
        { name: '대면형 아일랜드 주방 (특화)', spec: '인조대리석/스톤·매립콘센트', unit: '식', defQty: 1, unitPrice: 1810000 },
        { name: '로봇청소기 직배수장 (급·배수 포함)', spec: '하부장 제작·급배수 분기·콘센트', unit: '식', defQty: 1, unitPrice: 360000 },
        { name: '빌트인 후드 설치', spec: '침니/히든 후드', unit: '대', defQty: 1, unitPrice: 269000 },
        { name: '인덕션·가스쿡탑 설치', spec: '빌트인 타공·연결', unit: '대', defQty: 1, unitPrice: 259000 },
        { name: '식기세척기 하부장 리폼(GG-09)', spec: '600mm 빌트인 절단 리폼·급배수 분기', unit: '식', defQty: 1, unitPrice: 180000 }
      ]},
      { code: '1600', name: '기타공사', items: [
        { name: '승강기·공용부·바닥 보양', spec: '플라베니아·합판·바닥 보호', unit: '식', defQty: 1, unitPrice: 365000 },
        { name: '폐기물 반출·처리비', spec: '2.5톤 반출·상차·처리 일괄', unit: '식', defQty: 1, unitPrice: 860000 },
        { name: '준공 입주청소', spec: '창틀·배수구·피톤치드 기본', unit: '평', defQty: 24, unitPrice: 15000 }
      ]}
    ];

    let pickerTradeCode = '1500';
    let pickerSelected = new Map(); // key: code::idx -> { catCode, catName, item, qty }

    function updatePickerSelInfo() {
      const info = document.getElementById('ed-picker-sel-info');
      const customName = (document.getElementById('ed-picker-custom-name')?.value || '').trim();
      const cnt = pickerSelected.size + (customName ? 1 : 0);
      let sum = 0;
      pickerSelected.forEach(v => { sum += Math.round((v.item.unitPrice || 0) * (v.qty || 1)); });
      if (customName) sum += Math.max(0, Math.round(Number(document.getElementById('ed-picker-custom-amt')?.value) || 0));
      if (info) {
        info.textContent = cnt > 0
          ? ('선택 ' + cnt + '건 · 합계 ' + sum.toLocaleString('ko-KR') + '원 (추가 후 금액 수정 가능)')
          : '추가할 항목을 선택해 주세요';
      }
    }

    function renderPickerModal() {
      const tabsEl = document.getElementById('ed-picker-tabs');
      const listEl = document.getElementById('ed-picker-list');
      if (!tabsEl || !listEl) return;

      tabsEl.innerHTML = MONOPLAN_ITEM_CATALOG.map(t => {
        const active = t.code === pickerTradeCode;
        return '<button type="button" data-ptab="' + t.code + '" style="border:1px solid ' + (active ? '#4f46e5' : '#cbd5e1') + ';background:' + (active ? '#4f46e5' : '#fff') + ';color:' + (active ? '#fff' : '#334155') + ';border-radius:99px;padding:4px 10px;font-size:11px;font-weight:800;cursor:pointer;">' + t.code + ' ' + escA(t.name) + '</button>';
      }).join('');

      tabsEl.querySelectorAll('[data-ptab]').forEach(b => {
        b.addEventListener('click', () => {
          pickerTradeCode = b.dataset.ptab;
          renderPickerModal();
        });
      });

      const curTrade = MONOPLAN_ITEM_CATALOG.find(t => t.code === pickerTradeCode) || MONOPLAN_ITEM_CATALOG[0];
      listEl.innerHTML = curTrade.items.map((it, idx) => {
        const k = curTrade.code + '::' + idx;
        const picked = pickerSelected.get(k);
        const livePy = Math.max(5, Number(String(document.getElementById('ed-pyeong')?.value || state.pyeong || '24').replace(/[^0-9.]/g, '')) || 24);
        const defaultQtyForItem = it.unit === '평' ? livePy : (it.defQty || 1);
        const qty = picked ? picked.qty : defaultQtyForItem;
        const estSum = Math.round(it.unitPrice * qty);
        return (
          '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border:1px solid ' + (picked ? '#6366f1' : '#e2e8f0') + ';background:' + (picked ? '#eef2ff' : '#fff') + ';border-radius:9px;">' +
            '<label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;flex:1;min-width:200px;">' +
              '<input type="checkbox" class="ed-pk-chk" data-pk="' + k + '" data-idx="' + idx + '" ' + (picked ? 'checked' : '') + ' style="margin-top:3px;" />' +
              '<div>' +
                '<div style="font-size:12px;font-weight:800;color:#1e293b;">' + escA(it.name) + '</div>' +
                '<div style="font-size:10.5px;color:#64748b;">' + escA(it.spec) + ' ·· 단가 ' + it.unitPrice.toLocaleString('ko-KR') + '원/' + escA(it.unit) + '</div>' +
              '</div>' +
            '</label>' +
            '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
              '<input type="number" step="0.5" min="0.5" class="ed-pk-qty" data-pk="' + k + '" data-idx="' + idx + '" value="' + qty + '" style="width:54px;padding:3px 5px;border:1px solid #cbd5e1;border-radius:6px;text-align:right;font-size:11.5px;font-weight:700;" />' +
              '<span style="font-size:11px;color:#64748b;">' + escA(it.unit) + '</span>' +
              '<span style="font-size:12px;font-weight:900;color:#312e81;min-width:78px;text-align:right;">' + estSum.toLocaleString('ko-KR') + '원</span>' +
            '</div>' +
          '</div>'
        );
      }).join('');

      listEl.querySelectorAll('.ed-pk-chk').forEach(chk => {
        chk.addEventListener('change', () => {
          const k = chk.dataset.pk;
          const idx = Number(chk.dataset.idx);
          const it = curTrade.items[idx];
          const qInp = listEl.querySelector('.ed-pk-qty[data-pk="' + k + '"]');
          const qty = Math.max(0.5, Number(qInp?.value) || it.defQty || 1);
          if (chk.checked) pickerSelected.set(k, { catCode: curTrade.code, catName: curTrade.name, item: it, qty });
          else pickerSelected.delete(k);
          renderPickerModal();
        });
      });
      listEl.querySelectorAll('.ed-pk-qty').forEach(qInp => {
        qInp.addEventListener('input', () => {
          const k = qInp.dataset.pk;
          const idx = Number(qInp.dataset.idx);
          const it = curTrade.items[idx];
          const qty = Math.max(0.5, Number(qInp.value) || 1);
          pickerSelected.set(k, { catCode: curTrade.code, catName: curTrade.name, item: it, qty });
          const row = qInp.closest('div');
          if (row && row.lastElementChild) row.lastElementChild.textContent = Math.round(it.unitPrice * qty).toLocaleString('ko-KR') + '원';
          const chk = listEl.querySelector('.ed-pk-chk[data-pk="' + k + '"]');
          if (chk) chk.checked = true;
          updatePickerSelInfo();
        });
      });
      updatePickerSelInfo();
    }

    function closePickerModal() {
      const m = document.getElementById('ed-item-picker-modal');
      if (m) m.style.display = 'none';
    }

    document.getElementById('btn-ed-add')?.addEventListener('click', () => {
      pickerSelected.clear();
      const cn = document.getElementById('ed-picker-custom-name');
      const ca = document.getElementById('ed-picker-custom-amt');
      if (cn) cn.value = '';
      if (ca) ca.value = '';
      const m = document.getElementById('ed-item-picker-modal');
      if (m) { m.style.display = 'flex'; renderPickerModal(); }
    });
    document.getElementById('btn-ed-picker-close')?.addEventListener('click', closePickerModal);
    document.getElementById('btn-ed-picker-cancel')?.addEventListener('click', closePickerModal);
    document.getElementById('ed-picker-custom-name')?.addEventListener('input', updatePickerSelInfo);
    document.getElementById('ed-picker-custom-amt')?.addEventListener('input', updatePickerSelInfo);
    document.getElementById('btn-ed-picker-apply')?.addEventListener('click', () => {
      const toAdd = [];
      pickerSelected.forEach(v => {
        const lbl = (v.qty !== 1 && v.item.unit !== '식') ? (v.item.name + ' (' + v.qty + v.item.unit + ')') : v.item.name;
        toAdd.push({ catCode: v.catCode, catName: v.catName, label: lbl, amount: Math.round(v.item.unitPrice * v.qty) });
      });
      const cNameVal = (document.getElementById('ed-picker-custom-name')?.value || '').trim();
      const cAmtVal = Math.max(0, Math.round(Number(document.getElementById('ed-picker-custom-amt')?.value) || 0));
      if (cNameVal) {
        const curT = MONOPLAN_ITEM_CATALOG.find(t => t.code === pickerTradeCode) || { code: '1600', name: '기타공사' };
        toAdd.push({ catCode: curT.code, catName: curT.name, label: cNameVal, amount: cAmtVal });
      }
      if (!toAdd.length) return alert('추가할 항목을 1개 이상 선택하거나 직접 입력해 주세요.');
      toAdd.forEach(a => {
        const key = a.catCode + '::' + a.catName;
        let tm = tradeModels.find(x => x.key === key);
        if (!tm) {
          tm = { key, catCode: a.catCode, catName: a.catName, ratios: DEFAULT_RATIOS[a.catCode] || [0.5, 0.4, 0.1], subItems: [] };
          tradeModels.push(tm);
          tradeModels.sort((x, y) => (parseInt(x.catCode, 10) || 9999) - (parseInt(y.catCode, 10) || 9999));
        }
        const mle = splitAmtToMLE(a.amount, tm.ratios); tm.subItems.push({ label: a.label, mat: mle.mat, lab: mle.lab, exp: mle.exp, amount: a.amount });
        openTrades.add(key);
        appendReviewMemo('• [추가] ' + a.catName + ' - ' + a.label + (a.amount > 0 ? ' (+' + a.amount.toLocaleString('ko-KR') + '원)' : ''));
      });
      closePickerModal();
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
      const oldPy = state.pyeong || 24;
      if (newPy === oldPy) {
        document.getElementById('ed-status').textContent = '현재 평수(' + oldPy + '평)와 같습니다. 다른 평수를 입력 후 눌러주세요.';
        return;
      }
      const ratio = newPy / oldPy;
      let updatedCnt = 0;
      tradeModels.forEach(m => {
        const isAreaTrade = AREA_NAMES.some(k => String(m.catName || '').includes(k)) || m.catCode === '100';
        if (isAreaTrade) {
          m.subItems.forEach(s => {
            // Keep fixed bath-only items unchanged; rescale area-linked items (including 철거·샌딩·목공·전기·조명·도장·필름·도배·바닥·기타)
            if (/욕실.*방수|욕실.*올철거/.test(s.label)) return;
            s.mat = Math.round((Number(s.mat) || 0) * ratio / 1000) * 1000; s.lab = Math.round((Number(s.lab) || 0) * ratio / 1000) * 1000; s.exp = Math.round((Number(s.exp) || 0) * ratio / 1000) * 1000; s.amount = s.mat + s.lab + s.exp;
            updatedCnt++;
          });
        }
      });
      state.pyeong = newPy;
      appendReviewMemo('• [평수 재계산] ' + oldPy + '평 → ' + newPy + '평 비율(' + Math.round(ratio * 100) + '%) 적용');
      renderRows();
      document.getElementById('ed-status').textContent = oldPy + '평 → ' + newPy + '평 비율(' + Math.round(ratio * 100) + '%, 철거 포함 ' + updatedCnt + '개 항목)로 재계산했습니다. [저장]을 눌러 반영하세요.';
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
