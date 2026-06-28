import VoteClient from './VoteClient';

export function generateStaticParams() {
  return [{ sessionId: '_' }];
}

export default function Page() {
  return <VoteClient />;
}
