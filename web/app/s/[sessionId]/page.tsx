// Route: /s/{sessionId} — Join page: Anonymous Auth + nickname entry.
// Phase 1 will add: Anonymous signInAnonymously(), nickname form, localStorage rejoin.
export default async function JoinPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  return (
    <main style={{ padding: '2rem' }}>
      <h1>Join Session</h1>
      <p>Session: <code>{sessionId}</code></p>
      <p>Pick a nickname to join. (Phase 1)</p>
    </main>
  );
}
