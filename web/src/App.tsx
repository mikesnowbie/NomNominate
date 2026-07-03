import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import AuthProvider from '@/components/AuthProvider';
import Dashboard from '@/routes/Dashboard';
import StandardOptions from '@/routes/StandardOptions';
import SessionNew from '@/routes/SessionNew';
import SessionLobby from '@/routes/SessionLobby';
import Join from '@/routes/Join';
import Nominate from '@/routes/Nominate';
import Vote from '@/routes/Vote';
import Result from '@/routes/Result';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Navigate to="/app" replace />} />
          <Route path="/app" element={<Dashboard />} />
          <Route path="/app/standard-options" element={<StandardOptions />} />
          <Route path="/app/session/new" element={<SessionNew />} />
          <Route path="/app/session/:id" element={<SessionLobby />} />
          <Route path="/s/:sessionId" element={<Join />} />
          <Route path="/s/:sessionId/nominate" element={<Nominate />} />
          <Route path="/s/:sessionId/vote" element={<Vote />} />
          <Route path="/s/:sessionId/result" element={<Result />} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
