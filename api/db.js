import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(200).json({ qaKnowledge: [], adminConfig: null });
  }
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const [{ data: qaKnowledge }, { data: adminConfig }] = await Promise.all([
    supabase.from('qa_knowledge').select('*').order('created_at', { ascending: false }).limit(100),
    supabase.from('admin_config').select('*').eq('id', 'default').single()
  ]);
  return res.status(200).json({ qaKnowledge: qaKnowledge || [], adminConfig: adminConfig || null });
}
