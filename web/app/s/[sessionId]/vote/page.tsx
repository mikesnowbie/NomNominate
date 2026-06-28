// Route: /s/{sessionId}/vote — AHP voting phase.
// Phase 1 will add: pairwise slider UI, live CR feedback, progress, nudges.
export default async function VotePage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  return (
    <main style={{ padding: '2rem' }}>
      <h1>Vote</h1>
      <p>Session: <code>{sessionId}</code></p>
      <p>Compare restaurants head-to-head using AHP sliders. (Phase 1)</p>
    </main>
  );
}
