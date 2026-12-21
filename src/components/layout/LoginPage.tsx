import React, { useState } from 'react';
import {
  AlertOctagon,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  RotateCcw,
} from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { GelLogo } from '../ui/Badges';
import { ComplianceHeroVector } from '../ui/ComplianceHeroVector';

export const LoginPage: React.FC = () => {
  const { users, loginAsUser, resetDemoData, notify } = useAppState();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loginError, setLoginError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = identifier.trim().toLowerCase();

    // Match by email, employee code, or name if entered; otherwise sign directly into default active dashboard user
    const matched = cleaned
      ? users.find(
          (u) =>
            u.email.toLowerCase() === cleaned ||
            u.employeeCode.toLowerCase() === cleaned ||
            u.name.toLowerCase() === cleaned,
        )
      : undefined;

    const targetUser =
      matched ??
      users.find((u) => u.id === 'usr-super' && u.status === 'active') ??
      users.find((u) => u.status === 'active') ??
      users[0];

    if (!targetUser) {
      setLoginError('No configured users found.');
      return;
    }

    const res = loginAsUser(targetUser.id);
    if (!res.ok) {
      setLoginError(res.error ?? 'Access denied.');
    } else {
      setLoginError(null);
    }
  };

  return (
    <div className="login-fullpage">
      {/* Left Full-Height Brand & System Vector Showcase */}
      <section className="login-hero-pane">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <GelLogo height={48} showTagline />
         
        </div>

        <div style={{ maxWidth: 620, margin: '28px 0' }}>
          <h1 style={{ fontSize: 34, fontWeight: 700, color: 'var(--gel-blue-dark)', lineHeight: 1.2, marginBottom: 10 }}>
            Tender Compliance Assistant
          </h1>
          <p style={{ fontSize: 16, color: 'var(--text-secondary)', marginBottom: 24, lineHeight: 1.5 }}>
            An Intelligent Procurement Compliance Platform for Gujarat Energy Limited - unifying document verification, regulatory rule checks, bidder comparison, and human approval workflows.
          </p>

          <div style={{ marginBottom: 24 }}>
            <ComplianceHeroVector />
          </div>

          
        </div>

        <div style={{ fontSize: 12, color: 'var(--text-secondary)', borderTop: '1px solid #D3E1EC', paddingTop: 14 }}>
          Gujarat Energy Limited · Tender Compliance Assistant (Stage 1 Interactive Prototype)
        </div>
      </section>

      {/* Right Full-Height Standard Corporate Login Form */}
      <section className="login-form-pane">
        <div style={{ width: '100%', maxWidth: 400 }}>
          <div style={{ marginBottom: 26 }}>
            <h2 style={{ fontSize: 25, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
              Sign In
            </h2>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
              Enter your Gujarat Energy corporate credentials to access your workspace.
            </p>
          </div>

          {loginError && (
            <div
              style={{
                background: 'var(--gel-red-light)',
                border: '1px solid #F3B3B4',
                color: 'var(--gel-red-dark)',
                borderRadius: 8,
                padding: '10px 12px',
                fontSize: 12.5,
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                marginBottom: 18,
              }}
            >
              <AlertOctagon size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div>
              <label
                htmlFor="login-identifier"
                style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}
              >
                Corporate Email or Employee ID
              </label>
              <div style={{ position: 'relative' }}>
                <Mail size={16} color="var(--text-muted)" style={{ position: 'absolute', left: 12, top: 12 }} />
                <input
                  id="login-identifier"
                  className="input"
                  type="text"
                  autoComplete="username"
                  placeholder="name@gujarat-energy.com"
                  style={{ paddingLeft: 38, height: 42 }}
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    setLoginError(null);
                  }}
                />
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <label
                  htmlFor="login-password"
                  style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}
                >
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => notify('Stage 1 Prototype: Password recovery is simulated. Enter your email & any password to sign in.', 'info')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--gel-blue)',
                    fontSize: 12.5,
                    fontWeight: 500,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Forgot password?
                </button>
              </div>
              <div style={{ position: 'relative' }}>
                <Lock size={16} color="var(--text-muted)" style={{ position: 'absolute', left: 12, top: 12 }} />
                <input
                  id="login-password"
                  className="input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  style={{ paddingLeft: 38, paddingRight: 38, height: 42 }}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setLoginError(null);
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  style={{
                    position: 'absolute',
                    right: 10,
                    top: 9,
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    padding: 4,
                  }}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  style={{ accentColor: 'var(--gel-blue)', width: 15, height: 15 }}
                />
                Keep me signed in
              </label>

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  resetDemoData();
                  setIdentifier('');
                  setPassword('');
                  setLoginError(null);
                }}
                title="Restore default prototype data"
              >
                <RotateCcw size={13} /> Reset Demo
              </button>
            </div>

            <button type="submit" className="btn btn-primary btn-lg" style={{ width: '100%', height: 44 }}>
              Sign In
              <ArrowRight size={16} />
            </button>
          </form>

         
        </div>
      </section>
    </div>
  );
};
