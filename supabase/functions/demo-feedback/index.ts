// Retired: /demo now redirects to /practice and nothing calls this any more.
// It stays deployed only to answer old links without spending AI credits.
Deno.serve((req) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
  };
  if (req.method === "OPTIONS") return new Response(null, { headers });
  return new Response(JSON.stringify({ error: "This demo has moved to https://pitchperfectai.ai/practice" }), { status: 410, headers });
});
