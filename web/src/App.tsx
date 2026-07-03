import AuthProvider from '@/components/AuthProvider';

// Placeholder shell — route table arrives with the page port (U2).
export default function App() {
  return (
    <AuthProvider>
      <main className="max-w-sm mx-auto px-6 py-10 text-center">
        <h1 className="text-2xl font-bold">NomNominate</h1>
      </main>
    </AuthProvider>
  );
}
