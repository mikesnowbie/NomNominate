import NominateClient from './NominateClient';

export function generateStaticParams() {
  return [{ sessionId: '_' }];
}

export default function Page() {
  return <NominateClient />;
}
