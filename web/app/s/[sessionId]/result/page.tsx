import ResultClient from './ResultClient';

export function generateStaticParams() {
  return [{ sessionId: '_' }];
}

export default function Page() {
  return <ResultClient />;
}
