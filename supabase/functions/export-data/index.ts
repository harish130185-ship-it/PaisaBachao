// Supabase Edge Function: export-data
// Exports all personal user records as structured JSON for GDPR/user portability.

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
    const authHeader = req.headers.get('Authorization');

    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const client = createClient(supabaseUrl, publishableKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: authError,
    } = await client.auth.getUser();

    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const [profile, categories, incomes, expenses, goals, lists, items, quotes, fees, wishlist, plans, offers] =
      await Promise.all([
        client.from('profiles').select('*').eq('id', user.id).maybeSingle(),
        client.from('expense_categories').select('*').eq('user_id', user.id),
        client.from('incomes').select('*').eq('user_id', user.id),
        client.from('expenses').select('*').eq('user_id', user.id),
        client.from('savings_goals').select('*').eq('user_id', user.id),
        client.from('shopping_lists').select('*').eq('user_id', user.id),
        client.from('shopping_items').select('*').eq('user_id', user.id),
        client.from('price_quotes').select('*').eq('user_id', user.id),
        client.from('store_configs').select('*').eq('user_id', user.id),
        client.from('wishlist_items').select('*').eq('user_id', user.id),
        client.from('recharge_plans').select('*').eq('user_id', user.id),
        client.from('offers').select('*').eq('user_id', user.id),
      ]);

    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'PaisaBachao V2.0',
      userId: user.id,
      profile: profile.data,
      categories: categories.data ?? [],
      incomes: incomes.data ?? [],
      expenses: expenses.data ?? [],
      goals: goals.data ?? [],
      shoppingLists: lists.data ?? [],
      shoppingItems: items.data ?? [],
      priceQuotes: quotes.data ?? [],
      storeConfigs: fees.data ?? [],
      wishlist: wishlist.data ?? [],
      rechargePlans: plans.data ?? [],
      offers: offers.data ?? [],
    };

    return new Response(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'Content-Disposition': 'attachment; filename="paisabachao-personal-export.json"',
      },
    });
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Export failed' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  }
});
