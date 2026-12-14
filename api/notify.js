import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

function formatKstTime(iso) {
  try {
    return new Date(iso || Date.now()).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
  } catch {
    return new Date().toISOString();
  }
}

function getBaseUrl(req) {
  if (process.env.PUBLIC_APP_URL) return process.env.PUBLIC_APP_URL.trim().replace(/\/$/, '');
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  if (host && !host.includes('-kcsung1978-design.vercel.app') && !host.includes('localhost')) {
    const proto = req.headers['x-forwarded-proto'] || 'https';
    return `${proto}://${host}`;
  }
  return 'https://monoplan-interior.vercel.app';
}

function buildAlertMessage(type, payload = {}, reportUrl = '', adminUrl = '') {
  const kst = formatKstTime(payload.createdAt);
  if (type === 'approval_request') {
    const items = Array.isArray(payload.items) ? payload.items : [];
    const lines = items.slice(0, 5).map((it, i) => `  ${i + 1}. [${it.category || '제안'}] ${it.title || '-'}`).join('\n');
    return [
      '🧠 [모노플랜] 관리자 승인 요청이 도착했습니다!',
      `• 시각: ${kst}`,
      `• 대기 건수: ${items.length || payload.count || 1}건`,
      lines ? `• 제안 내용:\n${lines}` : (payload.summary ? `• 내용: ${payload.summary}` : ''),
      adminUrl ? `• 👉 관리자 AI 바로 열기:\n${adminUrl}` : ''
    ].filter(Boolean).join('\n');
  }
  if (type === 'survey_request') {
    return [
      '🔔 [모노플랜] 방문 실측 요청 접수!',
      `• 접수시각: ${kst}`,
      `• 성함/연락처: ${payload.name || '-'} / ${payload.phone || '-'}`,
      `• 현장주소: ${payload.address || '-'}`,
      `• 평형/희망일: ${payload.pyeong || '-'} / ${payload.date || '미지정'}`,
      `• 견적요약: ${payload.snapshot || '-'}`,
      payload.memo ? `• 요청사항: ${payload.memo}` : '',
      reportUrl ? `• 📄 상세 견적서·상담요약 문서:\n${reportUrl}` : ''
    ].filter(Boolean).join('\n');
  }
  return [
    '📊 [모노플랜] 신규 AI 견적 상담 기록',
    `• 시각: ${kst}`,
    `• 평형/구조: ${payload.pyeong || '-'}평 · 방${payload.rooms || '-'} · 욕실${payload.baths || '-'} (${payload.complexName || '직접입력'})`,
    `• 컨셉/방식: ${payload.concept || '-'} · ${payload.mode || '-'}`,
    payload.targetBudgetManwon ? `• 목표예산: ${Number(payload.targetBudgetManwon).toLocaleString()}만 원` : '',
    `• 예상견적: 턴키 ${payload.turnkeyText || '-'} / 반셀프 ${payload.halfSelfText || '-'}`,
    payload.summary ? `• 주요공종: ${payload.summary}` : '',
    reportUrl ? `• 📄 상세 견적서 문서:\n${reportUrl}` : ''
  ].filter(Boolean).join('\n');
}

async function sendTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return { channel: 'telegram', skipped: true };
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text })
  });
  return { channel: 'telegram', ok: r.ok, status: r.status };
}

async function sendSolapiSms(text) {
  const apiKey = process.env.SOLAPI_API_KEY;
  const apiSecret = process.env.SOLAPI_API_SECRET;
  const from = (process.env.SOLAPI_FROM || process.env.ADMIN_PHONE || '').replace(/[^0-9]/g, '');
  const to = (process.env.ADMIN_PHONE || '01040903204').replace(/[^0-9]/g, '');
  if (!apiKey || !apiSecret || !from || !to) return { channel: 'solapi_sms', skipped: true };

  const date = new Date().toISOString();
  const salt = crypto.randomBytes(16).toString('hex');
  const signature = crypto.createHmac('sha256', apiSecret).update(date + salt).digest('hex');
  const authHeader = `HMAC-SHA256 apiKey=${apiKey}, date=${date}, salt=${salt}, signature=${signature}`;

  const r = await fetch('https://api.solapi.com/messages/v4/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: authHeader
    },
    body: JSON.stringify({
      message: {
        to,
        from,
        text: text.slice(0, 1800)
      }
    })
  });
  return { channel: 'solapi_sms', ok: r.ok, status: r.status };
}

async function sendWebhook(text) {
  const url = process.env.NOTIFY_WEBHOOK_URL;
  if (!url) return { channel: 'webhook', skipped: true };
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, content: text })
  });
  return { channel: 'webhook', ok: r.ok, status: r.status };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const type = ['survey_request', 'approval_request'].includes(body.type) ? body.type : 'consult_complete';
    const payload = body.payload || {};

    // 1. Save to Supabase consult_logs first to obtain unique logId for reportUrl
    let dbSaved = false;
    let dbError = null;
    let logId = null;
    let reportUrl = '';
    const preliminaryText = buildAlertMessage(type, payload, '');
    const sbUrl = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const sbKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

    if (sbUrl && sbKey) {
      try {
        const supabase = createClient(sbUrl, sbKey);
        const { data: inserted, error } = await supabase
          .from('consult_logs')
          .insert({
            event_type: type,
            customer_name: payload.name || null,
            customer_phone: payload.phone || null,
            address: payload.address || payload.complexName || null,
            pyeong: Number(String(payload.pyeong || '').replace(/[^0-9]/g, '')) || null,
            summary: preliminaryText,
            raw_payload: payload
          })
          .select('id')
          .single();
        if (!error && inserted?.id) {
          dbSaved = true;
          logId = inserted.id;
          reportUrl = `${getBaseUrl(req)}/api/report?id=${encodeURIComponent(logId)}`;
        } else if (error) {
          dbError = error.message || String(error);
          console.error('[notify] Supabase insert error:', dbError);
        }
      } catch (err) {
        dbSaved = false;
        dbError = err?.message || String(err);
        console.error('[notify] Supabase exception:', dbError);
      }
    } else {
      dbError = 'SUPABASE_URL 또는 SUPABASE_SERVICE_ROLE_KEY 누락';
    }

    const adminUrl = `${getBaseUrl(req)}/?admin=1`;
    let messageText = buildAlertMessage(type, payload, reportUrl, adminUrl);
    if (!reportUrl && type !== 'approval_request' && dbError) {
      messageText += `\n• ⚠️ 견적서 링크 미생성 원인: ${dbError}`;
    }

    // 2. Dispatch real-time alerts to configured channels in parallel
    const results = await Promise.allSettled([
      sendTelegram(messageText),
      sendSolapiSms(messageText),
      sendWebhook(messageText)
    ]);

    const deliveries = results.map(r => (r.status === 'fulfilled' ? r.value : { ok: false, error: String(r.reason) }));
    return res.status(200).json({ ok: true, dbSaved, dbError, logId, reportUrl, deliveries });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Notify error' });
  }
}
