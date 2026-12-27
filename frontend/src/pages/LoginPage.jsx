import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, KeyRound, Lock, Shield, User } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Alert, Button, Card } from '../components/ui/CommonUI';

export function LoginPage() {
  const { login } = useAuth();
  const [members, setMembers] = useState([]);
  const [selectedUsername, setSelectedUsername] = useState('prince');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [forgotConfirm, setForgotConfirm] = useState(false);
  const [forgotStatus, setForgotStatus] = useState('none');
  const [forgotMsg, setForgotMsg] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [newResetPin, setNewResetPin] = useState('');
  const [confirmResetPin, setConfirmResetPin] = useState('');
  const dropdownRef = useRef(null);

  const checkForgotStatus = useCallback(async (uname) => {
    if (!uname) return;
    try {
      const res = await apiRequest(
        `/auth/forgot-pin-status?username=${encodeURIComponent(uname)}`
      );
      setForgotStatus(res.status || 'none');
    } catch {
      // Ignore transient status check errors
    }
  }, []);

  useEffect(() => {
    checkForgotStatus(selectedUsername);
  }, [selectedUsername, checkForgotStatus]);

  useEffect(() => {
    if (forgotStatus !== 'pending') return;
    const interval = setInterval(() => {
      if (!document.hidden) checkForgotStatus(selectedUsername);
    }, 4000);
    return () => clearInterval(interval);
  }, [forgotStatus, selectedUsername, checkForgotStatus]);

  useEffect(() => {
    const onOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const loadMembers = () => {
    setLoadingMembers(true);
    setError('');
    return apiRequest('/auth/members')
      .then((data) => {
        const list = data.members || [];
        setMembers(list);
        if (list.length > 0) {
          setSelectedUsername(list[0].username);
        }
      })
      .catch((err) => {
        setError(err.message || 'Unable to reach server');
      })
      .finally(() => {
        setLoadingMembers(false);
      });
  };

  useEffect(() => {
    loadMembers();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!/^\d{4,6}$/.test(pin)) {
      setError('Please enter a valid 4 to 6 digit PIN.');
      return;
    }

    setSubmitting(true);
    try {
      await login({ username: selectedUsername, pin });
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmForgotPin = async () => {
    setError('');
    setForgotMsg('');
    setForgotBusy(true);
    try {
      const res = await apiRequest('/auth/forgot-pin', {
        method: 'POST',
        body: JSON.stringify({ username: selectedUsername }),
      });
      setForgotConfirm(false);
      setForgotStatus(res.status || 'pending');
      setForgotMsg(res.message);
    } catch (err) {
      setError(err.message || 'Failed to send Forgot PIN request');
      setForgotConfirm(false);
    } finally {
      setForgotBusy(false);
    }
  };

  const handleSaveResetPin = async (e) => {
    e.preventDefault();
    setError('');
    setForgotMsg('');
    if (!/^\d{4,6}$/.test(newResetPin)) {
      setError('New PIN must be 4 to 6 digits.');
      return;
    }
    if (newResetPin !== confirmResetPin) {
      setError('New PIN and confirmation do not match.');
      return;
    }
    setForgotBusy(true);
    try {
      const res = await apiRequest('/auth/forgot-pin/reset', {
        method: 'POST',
        body: JSON.stringify({ username: selectedUsername, newPin: newResetPin }),
      });
      setForgotStatus('none');
      setNewResetPin('');
      setConfirmResetPin('');
      setPin('');
      setForgotMsg(res.message);
    } catch (err) {
      setError(err.message || 'Failed to set new PIN');
    } finally {
      setForgotBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <div className="w-18 h-18 rounded-full mx-auto mb-3.5 p-1 bg-white shadow-[0_14px_28px_-8px_rgba(20,43,74,0.28),inset_0_1px_0_#ffffff] border border-[#E4EAF2]">
            <img
              src="/chai-icon.png"
              alt="Chai Khata"
              className="w-full h-full rounded-full object-cover"
            />
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#385B83] mb-1">
            PG Tea &amp; Snacks Khata
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#142B4A]">
            Chai Khata
          </h1>
          <p className="text-sm text-[#748197] mt-1">
            Login with Your Name and Security PIN
          </p>
        </div>

        <Card className="lg-3d-card !border-[#DCE8F5] !overflow-visible relative z-20">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <Alert type="error">{error}</Alert>}
            {forgotMsg && <Alert type="success">{forgotMsg}</Alert>}

            <div>
              <label
                htmlFor="member-select"
                className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-2"
              >
                Account Name
              </label>
              <div className="relative" ref={dropdownRef}>
                <User className="w-4 h-4 text-[#385B83] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                {members.length > 0 ? (
                  <>
                    <button
                      id="member-select"
                      type="button"
                      disabled={loadingMembers || submitting}
                      onClick={() => setDropdownOpen((v) => !v)}
                      className="lg-input w-full pl-10 pr-9 py-2.5 rounded-xl text-sm text-left flex items-center justify-between cursor-pointer"
                    >
                      <span
                        className={
                          selectedUsername === 'prince'
                            ? 'font-bold text-[#142B4A]'
                            : 'font-normal text-[#17263B]'
                        }
                      >
                        {members.find((m) => m.username === selectedUsername)?.name ||
                          selectedUsername}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#385B83] transition-transform ${
                          dropdownOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {dropdownOpen && (
                      <div className="absolute left-0 right-0 mt-1.5 z-40 rounded-xl bg-white border border-[#E4EAF2] shadow-[0_14px_30px_-10px_rgba(20,43,74,0.22)] py-1 max-h-80 overflow-y-auto">
                        {members.map((m) => {
                          const isPrince = m.username === 'prince';
                          const selected = m.username === selectedUsername;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                setSelectedUsername(m.username);
                                setDropdownOpen(false);
                              }}
                              className={`w-full text-left px-4 py-2 text-sm transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-[#DCE8F5]/70 text-[#142B4A]'
                                  : 'text-[#17263B] hover:bg-[#F5F8FC]'
                              } ${isPrince ? 'font-bold' : 'font-normal'}`}
                            >
                              {m.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <input
                    id="member-select"
                    type="text"
                    value={selectedUsername}
                    onChange={(e) => setSelectedUsername(e.target.value)}
                    placeholder="e.g. prince"
                    className="lg-input w-full pl-10 pr-3 py-2.5 rounded-xl text-sm"
                  />
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label
                  htmlFor="pin-input"
                  className="block text-xs font-medium uppercase tracking-wider text-[#748197]"
                >
                  Security PIN (4–6 digits)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setForgotConfirm(true);
                  }}
                  className="text-xs font-semibold text-[#385B83] hover:text-[#142B4A] cursor-pointer"
                >
                  Forgot PIN?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#385B83] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="pin-input"
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4,6}"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  required
                  className="lg-input w-full pl-10 pr-3 py-2.5 rounded-xl text-sm tracking-[0.35em]"
                />
              </div>
            </div>

            {forgotStatus === 'pending' && (
              <Alert type="warning">
                Forgot PIN request sent to Admin. Waiting for approval...
              </Alert>
            )}

            <Button
              type="submit"
              loading={submitting}
              className="w-full mt-2 tracking-wide"
              size="lg"
            >
              Login
            </Button>
          </form>

          {forgotStatus === 'approved' && (
            <form
              onSubmit={handleSaveResetPin}
              className="mt-4 pt-4 border-t border-[#E4EAF2] space-y-3"
            >
              <Alert type="success">
                Admin approved your Forgot PIN request! Set your new PIN below.
              </Alert>
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-1.5">
                  New PIN (4–6 digits)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={newResetPin}
                  onChange={(e) => setNewResetPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  required
                  className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-1.5">
                  Confirm New PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={confirmResetPin}
                  onChange={(e) => setConfirmResetPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  required
                  className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
                />
              </div>
              <Button type="submit" loading={forgotBusy} className="w-full">
                <KeyRound className="w-4 h-4" />
                Save New PIN
              </Button>
            </form>
          )}
        </Card>

        {forgotConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#142B4A]/35 backdrop-blur-xs">
            <div className="w-full max-w-xs">
              <Card
                className="lg-3d-card !border-[#DCE8F5]"
                title="Forgot PIN"
                subtitle={`Account: ${
                  members.find((m) => m.username === selectedUsername)?.name ||
                  selectedUsername
                }`}
              >
                <p className="text-sm text-[#17263B] mb-4">
                  Are you sure you want to forget?
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <Button
                    type="button"
                    loading={forgotBusy}
                    onClick={handleConfirmForgotPin}
                  >
                    Yes
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={forgotBusy}
                    onClick={() => setForgotConfirm(false)}
                  >
                    No
                  </Button>
                </div>
              </Card>
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-col items-center gap-2 text-xs text-[#748197]">
          <div className="flex items-center gap-2">
            <Shield className="w-3.5 h-3.5 text-[#385B83]" />
            <span>
              Default initial PIN: <span className="font-mono font-semibold text-[#142B4A]">1234</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
