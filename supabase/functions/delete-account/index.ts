// Supabase Edge Function: delete-account
// Deletes the authenticated user's bill storage files and Auth account cleanly.
// Deploy via: supabase functions deploy delete-account

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const publishableKey =
      Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY')!;
    const secretKey =
      Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const authHeader = req.headers.get('Authorization');

    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const userClient = createClient(supabaseUrl, publishableKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();

    if (userError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, secretKey);

    // Clean up all private bill uploads recursively with pagination (100-object pages)
    const bucket = adminClient.storage.from('bill-uploads');
    const prefixes: string[] = [user.id];
    const visited = new Set<string>();
    let removedStorageFiles = 0;

    while (prefixes.length > 0 && visited.size < 200) {
      const prefix = prefixes.shift()!;
      if (visited.has(prefix)) continue;
      visited.add(prefix);

      let offset = 0;
      for (let page = 0; page < 500; page += 1) {
        const { data: entries, error: listError } = await bucket.list(prefix, {
          limit: 100,
          offset,
        });
        if (listError) throw listError;
        if (!entries || entries.length === 0) break;

        const filePaths: string[] = [];
        for (const entry of entries) {
          const cleanName = (entry.name || '').trim();
          if (!cleanName || cleanName === '.' || cleanName === '..') continue;
          const fullPath = `${prefix}/${cleanName}`;
          if (entry.id === null) {
            if (!visited.has(fullPath) && !prefixes.includes(fullPath)) {
              prefixes.push(fullPath);
            }
          } else {
            filePaths.push(fullPath);
          }
        }

        if (filePaths.length === 0) {
          if (entries.length < 100) break;
          offset += entries.length;
          continue;
        }

        const { error: removeError } = await bucket.remove(filePaths);
        if (removeError) throw removeError;
        removedStorageFiles += filePaths.length;

        if (entries.length < 100) break;
      }
    }

    // Delete any contact messages explicitly tied to this authenticated user_id
    const { error: contactError } = await adminClient
      .from('contact_messages')
      .delete()
      .eq('user_id', user.id);
    if (contactError) throw contactError;

    // Deleting auth.users cascades cleanly to public.profiles and all user-owned tables
    const { error: deleteError } = await adminClient.auth.admin.deleteUser(user.id);
    if (deleteError) {
      throw deleteError;
    }

    return new Response(
      JSON.stringify({ deleted: true, userId: user.id, removedStorageFiles }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Account deletion failed' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  }
});
