import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { useEffect } from 'react';
import Landing from './pages/Landing';
import PrivacyPolicy from './pages/PrivacyPolicy';
import TermsOfUse from './pages/TermsOfUse';
import DeleteAccount from './pages/DeleteAccount';
import CookieNotice from './components/CookieNotice';

function MobileAppRedirect({ path }: { path: string }) {
  useEffect(() => {
    const appBase = import.meta.env.DEV
      ? `${window.location.protocol}//${window.location.hostname}:8082`
      : '/app';
    window.location.replace(`${appBase}${path}`);
  }, [path]);

  return null;
}

function LegacyMobilePath({ path }: { path: string }) {
  const params = useParams();
  const mobilePath = path.replace(/:([A-Za-z]+)/g, (_match, key: string) =>
    encodeURIComponent(params[key] ?? ''),
  );
  return <MobileAppRedirect path={mobilePath} />;
}

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route path="/terms-of-use" element={<TermsOfUse />} />
        <Route path="/delete-account" element={<DeleteAccount />} />
        <Route path="/auth" element={<LegacyMobilePath path="/login" />} />
        <Route path="/dashboard" element={<LegacyMobilePath path="/dashboard" />} />
        <Route path="/groups/:id" element={<LegacyMobilePath path="/groups/:id" />} />
        <Route path="/ajo/:poolId" element={<LegacyMobilePath path="/ajo/:poolId" />} />
        <Route path="/food/:poolId" element={<LegacyMobilePath path="/food/:poolId" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <CookieNotice />
    </>
  );
}
