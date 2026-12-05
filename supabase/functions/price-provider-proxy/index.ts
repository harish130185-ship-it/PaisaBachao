// Supabase Edge Function: price-provider-proxy
// Server-side gateway for authorized price APIs (e.g. Amazon Creators API).
// Never scrapes blocked storefronts or fabricates mock live prices.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    const pinCode = typeof body.pinCode === 'string' ? body.pinCode.trim() : '';

    const amazonCredId = Deno.env.get('AMAZON_CREATORS_CREDENTIAL_ID');
    const amazonSecret = Deno.env.get('AMAZON_CREATORS_CREDENTIAL_SECRET');

    return new Response(
      JSON.stringify({
        query,
        pinCode: pinCode || null,
        checkedAt: new Date().toISOString(),
        providers: [
          {
            store: 'Amazon',
            configured: Boolean(amazonCredId && amazonSecret),
            mode: amazonCredId && amazonSecret ? 'authorized_api' : 'manual_only',
            message:
              amazonCredId && amazonSecret
                ? 'Amazon Creators API credentials configured.'
                : 'Amazon Creators API credentials not configured (requires Associates >=10 qualifying sales / 30d). Use manual price entry.',
          },
          {
            store: 'Flipkart',
            configured: false,
            mode: 'manual_only',
            message: 'Flipkart direct public API registrations are suspended; manual entry enabled.',
          },
          {
            store: 'Blinkit',
            configured: false,
            mode: 'manual_only',
            message: 'No open public consumer pricing API; manual entry enabled.',
          },
          {
            store: 'Zepto',
            configured: false,
            mode: 'manual_only',
            message: 'No open public consumer pricing API; manual entry enabled.',
          },
          {
            store: 'BigBasket',
            configured: false,
            mode: 'manual_only',
            message: 'No open public consumer pricing API; manual entry enabled.',
          },
          {
            store: 'JioMart',
            configured: false,
            mode: 'manual_only',
            message: 'No open public consumer pricing API; manual entry enabled.',
          },
          {
            store: 'Local shop',
            configured: true,
            mode: 'manual_only',
            message: 'User-entered local kirana/mandi price tracking enabled.',
          },
        ],
        results: [],
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Provider query failed' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  }
});
