import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(200).json({ qaKnowledge: [], adminConfig: null, consultLogs: [] });
  }
  const supabase = createClient(process.env.SUPABASE_URL.trim(), process.env.SUPABASE_SERVICE_ROLE_KEY.trim());
  const [{ data: qaKnowledge }, { data: adminConfig }] = await Promise.all([
    supabase.from('qa_knowledge').select('*').order('created_at', { ascending: false }).limit(100),
    supabase.from('admin_config').select('*').eq('id', 'default').single()
  ]);

  let consultLogs = [];
  const wantLogs = req.query?.includeLogs === '1';
  const passcode = req.query?.passcode || '';
  const serverPass = (process.env.ADMIN_PASSCODE || '').trim();
  if (wantLogs && (!serverPass || passcode === serverPass)) {
    try {
      const { data: logs } = await supabase
        .from('consult_logs')
        .select('id, event_type, customer_name, customer_phone, address, pyeong, summary, raw_payload, created_at')
        .order('created_at', { ascending: false })
        .limit(50);
      consultLogs = (logs || []).map(l => {
        const rp = l.raw_payload && typeof l.raw_payload === 'object' ? l.raw_payload : {};
        return {
          id: l.id,
          event_type: l.event_type,
          customer_name: l.customer_name || rp.name || '',
          customer_phone: l.customer_phone || rp.phone || '',
          address: l.address || rp.address || '',
          pyeong: l.pyeong || rp.pyeong || '',
          date: rp.date || '',
          turnkeyText: rp.turnkeyText || '',
          finalTurnkey: Number(rp.finalTurnkey || 0) || 0,
          adminUpdatedAt: rp.adminUpdatedAt || '',
          summary: l.summary || '',
          created_at: l.created_at
        };
      });
    } catch (_) {
      consultLogs = [];
    }
  }

  return res.status(200).json({
    qaKnowledge: qaKnowledge || [],
    adminConfig: adminConfig || null,
    consultLogs
  });
}
