import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { NotificationCenter } from './components/NotificationCenter';
import { AuthProvider } from './context/AuthContext';
import { NotificationProvider } from './context/NotificationContext';
import { ReportProvider } from './context/ReportContext';
import { ThemeProvider } from './context/ThemeContext';
import { AdaptiveConversation } from './pages/AdaptiveConversation';
import { AuthCallback } from './pages/AuthCallback';
import { CoordinatorWorkspace } from './pages/CoordinatorWorkspace';
import { MyReports } from './pages/MyReports';
import { RapidEvidenceReporting } from './pages/RapidEvidenceReporting';
import { ReportPreview } from './pages/ReportPreview';
import { ReportTracking } from './pages/ReportTracking';
import { SubmissionSuccess } from './pages/SubmissionSuccess';
import { WelcomeHome } from './pages/WelcomeHome';

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <NotificationProvider>
          <ReportProvider>
            <BrowserRouter>
              <Routes>
                <Route path="/" element={<WelcomeHome />} />
                <Route path="/report" element={<Navigate to="/" replace />} />
                <Route path="/report/rapid" element={<RapidEvidenceReporting />} />
                <Route path="/report/conversation" element={<AdaptiveConversation />} />
                <Route path="/report/preview" element={<ReportPreview />} />
                <Route path="/report/success/:code?" element={<SubmissionSuccess />} />
                <Route path="/track/:code?" element={<ReportTracking />} />
                <Route path="/my-reports" element={<MyReports />} />
                <Route path="/coordinator" element={<CoordinatorWorkspace />} />
                <Route path="/auth/callback" element={<AuthCallback />} />
                <Route path="/auth/reset-password" element={<AuthCallback resetPassword />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              <NotificationCenter />
            </BrowserRouter>
          </ReportProvider>
        </NotificationProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
