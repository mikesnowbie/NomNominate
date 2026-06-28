import JoinClient from './JoinClient';

// One placeholder entry so Next.js static export generates the shell HTML.
// Real session IDs are handled client-side via Firebase Hosting rewrites.
export function generateStaticParams() {
  return [{ sessionId: '_' }];
}

export default function Page() {
  return <JoinClient />;
}
