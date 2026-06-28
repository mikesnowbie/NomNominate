// Route: /s/{sessionId}/nominate — Nomination phase.
// Phase 1 will add: seed chips, free-text boxes, live progress, nudges.
export default async function NominatePage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  return (
    <main style={{ padding: '2rem' }}>
      <h1>Nominate</h1>
      <p>Session: <code>{sessionId}</code></p>
      <p>Suggest restaurants for the group. (Phase 1)</p>
    </main>
  );
}
