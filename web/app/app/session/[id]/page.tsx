import LobbyClient from './LobbyClient';

export function generateStaticParams() {
  return [{ id: '_' }];
}

export default function Page() {
  return <LobbyClient />;
}
