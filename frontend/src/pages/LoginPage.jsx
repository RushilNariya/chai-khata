import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Lock, Shield, User } from 'lucide-react';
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
  const dropdownRef = useRef(null);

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

        <Card className="lg-3d-card !border-[#DCE8F5]">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <Alert type="error">{error}</Alert>}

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
                      <div className="absolute left-0 right-0 mt-1.5 z-30 rounded-xl bg-white border border-[#E4EAF2] shadow-[0_14px_30px_-10px_rgba(20,43,74,0.22)] py-1 max-h-60 overflow-y-auto">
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
                              className={`w-full text-left px-4 py-2.5 text-sm transition-colors cursor-pointer ${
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
              <label
                htmlFor="pin-input"
                className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-2"
              >
                Security PIN (4–6 digits)
              </label>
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

            <Button
              type="submit"
              loading={submitting}
              className="w-full mt-2 tracking-wide"
              size="lg"
            >
              Login
            </Button>
          </form>
        </Card>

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
