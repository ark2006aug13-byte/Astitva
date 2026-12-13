import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY)?.trim();

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before running this cleanup.');
}
if (process.env.CONFIRM_PURGE_LEGACY_RESUMES !== 'DELETE') {
  throw new Error('Set CONFIRM_PURGE_LEGACY_RESUMES=DELETE to confirm deletion of all legacy objects in the resumes bucket.');
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
const bucket = supabase.storage.from('resumes');
let removedCount = 0;

async function purgeFolder(path = '') {
  for (;;) {
    const { data, error } = await bucket.list(path, {
      limit: 100,
      offset: 0,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) throw new Error(`Could not list legacy resume objects: ${error.message}`);
    if (!data?.length) return;

    const files = data.filter((entry) => typeof entry.id === 'string' && entry.id.length > 0);
    const folders = data.filter((entry) => !entry.id);

    if (files.length) {
      const names = files.map((entry) => (path ? `${path}/${entry.name}` : entry.name));
      const { error: removeError } = await bucket.remove(names);
      if (removeError) throw new Error(`Could not delete legacy resume objects: ${removeError.message}`);
      removedCount += names.length;
    }

    for (const folder of folders) {
      const nestedPath = path ? `${path}/${folder.name}` : folder.name;
      await purgeFolder(nestedPath);
    }

    if (!files.length && !folders.length) return;
  }
}

await purgeFolder();
console.log(`Legacy resumes bucket cleanup complete. Objects removed: ${removedCount}.`);
