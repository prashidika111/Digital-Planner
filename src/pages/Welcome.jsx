import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePlanner } from '../context/PlannerContext';

export default function Welcome() {
  const { authStatus, handleAuthSuccess } = usePlanner();
  const navigate = useNavigate();

  const hasProfile = Boolean(authStatus?.hasProfile);
  const [mode, setMode] = useState(hasProfile ? 'login' : 'welcome'); // 'welcome' | 'setup' | 'login' | 'recover' | 'recoveryKey'
  const [username, setUsername] = useState(authStatus?.profile?.username || '');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoveryKeyInput, setRecoveryKeyInput] = useState('');
  const [createdRecoveryKey, setCreatedRecoveryKey] = useState('');
  const [pendingStatus, setPendingStatus] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const effectiveMode = !hasProfile && mode === 'login' ? 'welcome' : hasProfile && mode === 'welcome' ? 'login' : mode;

  const handleSetup = async (e) => {
    e.preventDefault();
    setError('');
    if (username.trim().length < 3) {
      setError('Username must be at least 3 characters.');
      return;
    }
    if (password.length < 5) {
      setError('Password must be at least 5 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await window.plannerAPI.auth.createProfile({
        username: username.trim(),
        displayName: displayName.trim() || username.trim(),
        password,
      });
      setCreatedRecoveryKey(res.recoveryKey);
      setPendingStatus(res.status);
      setMode('recoveryKey');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const status = await window.plannerAPI.auth.login({
        username: authStatus?.profile?.username || username.trim(),
        password,
        remember: true,
      });
      await handleAuthSuccess(status);
      navigate('/home');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRecover = async (e) => {
    e.preventDefault();
    setError('');
    if (password.length < 5) {
      setError('New password must be at least 5 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await window.plannerAPI.auth.recoverPassword({
        recoveryKey: recoveryKeyInput.trim(),
        newPassword: password,
      });
      setCreatedRecoveryKey(res.newRecoveryKey);
      setPendingStatus(res.status);
      setMode('recoveryKey');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const finishRecoveryDisplay = async () => {
    if (pendingStatus) {
      await handleAuthSuccess(pendingStatus);
      navigate('/home');
    }
  };

  const copyKey = async () => {
    try {
      await navigator.clipboard.writeText(createdRecoveryKey);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div id="welcome">
      <div className="card welcome-card-wide">
        <h1 className="title">
          {effectiveMode === 'recoveryKey'
            ? 'save your recovery key 🔑'
            : hasProfile
              ? `welcome back, ${authStatus?.profile?.displayName || authStatus?.profile?.username} ${authStatus?.profile?.avatarEmoji || '🐾'}`
              : 'get started 🐾'}
        </h1>

        {error && <div className="auth-error">{error}</div>}

        {effectiveMode === 'welcome' && (
          <div id="welcomeBtns" className="welcome-buttons">
            <p className="welcome-sub">your private, offline second-brain planner on Windows.</p>
            <button type="button" onClick={() => setMode('setup')}>
              Create My Profile
            </button>
          </div>
        )}

        {effectiveMode === 'setup' && (
          <form id="authForm" onSubmit={handleSetup}>
            <input
              type="text"
              placeholder="Username (min 3 chars)"
              required
              minLength={3}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoFocus
            />
            <input
              type="text"
              placeholder="Display name (optional)"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
            <input
              type="password"
              placeholder="Password (min 5 chars)"
              required
              minLength={5}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <input
              type="password"
              placeholder="Confirm password"
              required
              minLength={5}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
            <button type="submit" disabled={busy}>
              {busy ? 'Creating...' : 'Create Local Planner'}
            </button>
            <button
              type="button"
              onClick={() => {
                setUsername('');
                setDisplayName('');
                setPassword('');
                setConfirmPassword('');
                setError('');
              }}
            >
              Reset
            </button>
          </form>
        )}

        {effectiveMode === 'login' && (
          <form id="authForm" onSubmit={handleLogin}>
            <div className="profile-badge">@{authStatus?.profile?.username}</div>
            <input
              type="password"
              id="password"
              placeholder="Enter password to unlock"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
            />
            <button type="submit" disabled={busy}>
              {busy ? 'Unlocking...' : 'Unlock Planner'}
            </button>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setError('');
                setPassword('');
                setConfirmPassword('');
                setMode('recover');
              }}
            >
              forgot password? use recovery key
            </button>
          </form>
        )}

        {effectiveMode === 'recover' && (
          <form id="authForm" onSubmit={handleRecover}>
            <p className="welcome-sub">enter your offline recovery key to set a new password.</p>
            <input
              type="text"
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              required
              value={recoveryKeyInput}
              onChange={(e) => setRecoveryKeyInput(e.target.value)}
              autoFocus
            />
            <input
              type="password"
              placeholder="New password (min 5 chars)"
              required
              minLength={5}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <input
              type="password"
              placeholder="Confirm new password"
              required
              minLength={5}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
            <button type="submit" disabled={busy}>
              {busy ? 'Resetting...' : 'Reset Password'}
            </button>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setError('');
                setMode('login');
              }}
            >
              back to unlock
            </button>
          </form>
        )}

        {effectiveMode === 'recoveryKey' && (
          <div className="recovery-onboarding">
            <p className="welcome-sub">
              Write down or save this offline recovery key. It is the only way to reset your password if you forget it.
            </p>
            <div className="recovery-key-box">
              <code>{createdRecoveryKey}</code>
            </div>
            <div className="flex flex-col gap-2 mt-3">
              <button type="button" onClick={copyKey}>
                {copied ? 'Copied!' : 'Copy Recovery Key'}
              </button>
              <button type="button" onClick={finishRecoveryDisplay}>
                I saved it — Open My Planner
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
