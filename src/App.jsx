import { HashRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { PlannerProvider, usePlanner } from './context/PlannerContext';
import Welcome from './pages/Welcome';
import Home from './pages/Home';
import CategoryPage from './pages/CategoryPage';
import EntryPage from './pages/EntryPage';
import JournalPage from './pages/JournalPage';
import HabitsGoalsPage from './pages/HabitsGoalsPage';

function AppRoutes() {
  const { authStatus, authLoading } = usePlanner();

  if (!window.plannerAPI) {
    return (
      <div className="boot-screen">
        <div className="card welcome-card-wide">
          <h1 className="title">desktop app required 🐾</h1>
          <p className="welcome-sub">
            Digital Planner stores your data in a local SQLite database via Electron, which is not available in a standard web browser tab.
          </p>
          <p className="welcome-sub">
            To run it, open the installed <strong>Digital Planner</strong> desktop app, or run{' '}
            <code>npm run dev:desktop</code> inside <code>D:\Desktop\Projects\Digital Planner - Copy</code>.
          </p>
        </div>
      </div>
    );
  }

  if (authLoading) {
    return (
      <div className="boot-screen">
        <div className="card">
          <h1 className="title">opening planner 🐾</h1>
          <p className="welcome-sub">loading your local workspace...</p>
        </div>
      </div>
    );
  }

  const unlocked = Boolean(authStatus?.unlocked);

  return (
    <Router>
      <Routes>
        <Route path="/" element={!unlocked ? <Welcome /> : <Navigate to="/home" replace />} />
        <Route path="/home" element={unlocked ? <Home /> : <Navigate to="/" replace />} />
        <Route
          path="/home/category/:categoryId"
          element={unlocked ? <CategoryPage /> : <Navigate to="/" replace />}
        />
        <Route
          path="/home/category/:categoryId/entry/:entryId"
          element={unlocked ? <EntryPage /> : <Navigate to="/" replace />}
        />
        <Route path="/journal" element={unlocked ? <JournalPage /> : <Navigate to="/" replace />} />
        <Route path="/habits-goals" element={unlocked ? <HabitsGoalsPage /> : <Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
}

function App() {
  return (
    <PlannerProvider>
      <AppRoutes />
    </PlannerProvider>
  );
}

export default App;
