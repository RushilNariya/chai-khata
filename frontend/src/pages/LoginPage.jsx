import { useEffect, useState } from 'react';
import { Coffee, KeyRound, Lock, Server, Shield, User } from 'lucide-react';
import { apiRequest, getApiBaseUrl, setCustomApiBaseUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Alert, Button, Card } from '../components/ui/CommonUI';

export function LoginPage() {
  const { login } = useAuth();
  const [members, setMembers] = useState([]);
  const [selectedUsername, setSelectedUsername] = useState('prince');
  const [pin, setPin] = useState('');
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [showServerCfg, setShowServerCfg] = useState(false);
  const [apiUrl, setApiUrl] = useState(() => getApiBaseUrl());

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
    <div className="min-h-screen flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-7">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#F4F6FA] via-[#DCE3EC] to-[#8FAFD4] text-[#080F1E] flex items-center justify-center mx-auto shadow-lg mb-4">
            <Coffee className="w-7 h-7" strokeWidth={2.1} />
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#8FAFD4] mb-1">
            Midnight Platinum
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#F4F6FA]">
            Chai Khata
          </h1>
          <p className="text-sm text-[#A8B3C4] mt-1">
            Sign in with your member account and security PIN
          </p>
        </div>

        <Card>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <Alert type="error">{error}</Alert>}

            <div>
              <label
                htmlFor="member-select"
                className="block text-xs font-medium uppercase tracking-wider text-[#AAB7C8] mb-2"
              >
                Member Account
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-[#8FAFD4] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                {members.length > 0 ? (
                  <select
                    id="member-select"
                    value={selectedUsername}
                    onChange={(e) => setSelectedUsername(e.target.value)}
                    disabled={loadingMembers || submitting}
                    className="mp-input w-full pl-10 pr-3 py-2.5 rounded-xl text-sm"
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.username} className="bg-[#101C30] text-[#F4F6FA]">
                        {m.name} ({m.role === 'admin' ? 'Admin' : 'Member'})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="member-select"
                    type="text"
                    value={selectedUsername}
                    onChange={(e) => setSelectedUsername(e.target.value)}
                    placeholder="e.g. prince"
                    className="mp-input w-full pl-10 pr-3 py-2.5 rounded-xl text-sm"
                  />
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="pin-input"
                className="block text-xs font-medium uppercase tracking-wider text-[#AAB7C8] mb-2"
              >
                Security PIN (4–6 digits)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#8FAFD4] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                  className="mp-input w-full pl-10 pr-3 py-2.5 rounded-xl text-sm tracking-[0.35em]"
                />
              </div>
            </div>

            <Button
              type="submit"
              loading={submitting}
              className="w-full mt-2"
              size="lg"
            >
              <KeyRound className="w-4 h-4" />
              Access Account
            </Button>
          </form>
        </Card>

        <div className="mt-5 flex flex-col items-center gap-2 text-xs text-[#A8B3C4]">
          <div className="flex items-center gap-2">
            <Shield className="w-3.5 h-3.5 text-[#8FAFD4]" />
            <span>
              Default initial PIN: <span className="font-mono text-[#DCE3EC]">1234</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowServerCfg((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[11px] text-[#8FAFD4] hover:text-[#DCE3EC] cursor-pointer"
          >
            <Server className="w-3 h-3" />
            {showServerCfg ? 'Hide Server Endpoint' : 'Server Endpoint'}
          </button>
          {showServerCfg && (
            <div className="w-full mt-2 p-3 rounded-xl bg-[#101C30]/80 border border-[#FFFFFF18] flex gap-2">
              <input
                type="url"
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="https://your-api.onrender.com/api"
                className="mp-input flex-1 px-2.5 py-1.5 rounded-lg text-xs"
              />
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setCustomApiBaseUrl(apiUrl);
                  loadMembers();
                }}
              >
                Save
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
