// Route: /s/{sessionId}/result — Winner + ranked AHP scores.
// Phase 1 will add: winner box, confetti, full ranked table, realtime listener.
export default async function ResultPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  return (
    <main style={{ padding: '2rem' }}>
      <h1>🏆 Result</h1>
      <p>Session: <code>{sessionId}</code></p>
      <p>The AHP verdict will appear here. (Phase 1)</p>
    </main>
  );
}
