import { useState } from 'react';
import { KeyRound, Save, UserCircle } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Alert, Badge, Button, Card } from '../components/ui/CommonUI';

export function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinSaving, setPinSaving] = useState(false);
  const [pinMsg, setPinMsg] = useState('');
  const [pinErr, setPinErr] = useState('');

  const handleProfileSave = async (e) => {
    e.preventDefault();
    setProfileMsg('');
    setProfileErr('');
    setProfileSaving(true);
    try {
      const res = await apiRequest('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ name }),
      });
      await refreshUser();
      setProfileMsg(res.message || 'Profile updated');
    } catch (err) {
      setProfileErr(err.message || 'Failed to update profile');
    } finally {
      setProfileSaving(false);
    }
  };

  const handlePinChange = async (e) => {
    e.preventDefault();
    setPinMsg('');
    setPinErr('');

    if (!/^\d{4,6}$/.test(newPin)) {
      setPinErr('New PIN must be 4 to 6 digits.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinErr('New PIN and confirmation do not match.');
      return;
    }

    setPinSaving(true);
    try {
      const res = await apiRequest('/auth/change-pin', {
        method: 'PUT',
        body: JSON.stringify({ currentPin, newPin }),
      });
      setPinMsg(res.message || 'PIN changed successfully');
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
    } catch (err) {
      setPinErr(err.message || 'Failed to change PIN');
    } finally {
      setPinSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8FAFD4]">
          Account Settings
        </p>
        <h2 className="text-2xl font-bold tracking-tight text-[#F4F6FA] mt-0.5">
          Profile &amp; Security
        </h2>
        <p className="text-xs text-[#A8B3C4] mt-1">
          Manage your display identity and security PIN.
        </p>
      </div>

      <Card title="Profile Information" subtitle="Your Chai Khata identity">
        <div className="mb-5 flex flex-wrap items-center gap-3.5 pb-4 border-b border-[#FFFFFF14]">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#F4F6FA] via-[#DCE3EC] to-[#8FAFD4] text-[#080F1E] flex items-center justify-center">
            <UserCircle className="w-6 h-6" strokeWidth={2} />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#F4F6FA]">{user?.name}</p>
            <p className="text-xs text-[#8FAFD4] font-mono">@{user?.username}</p>
          </div>
          <div className="ml-auto">
            <Badge tone={user?.role === 'admin' ? 'platinum' : 'success'}>
              {user?.role}
            </Badge>
          </div>
        </div>

        <form onSubmit={handleProfileSave} className="space-y-4">
          {profileErr && <Alert type="error">{profileErr}</Alert>}
          {profileMsg && <Alert type="success">{profileMsg}</Alert>}

          <div>
            <label
              htmlFor="display-name"
              className="block text-xs font-medium uppercase tracking-wider text-[#AAB7C8] mb-2"
            >
              Display Name
            </label>
            <input
              id="display-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              required
              className="mp-input w-full px-3.5 py-2.5 rounded-xl text-sm"
            />
          </div>

          <Button type="submit" loading={profileSaving}>
            <Save className="w-4 h-4" />
            Update Profile
          </Button>
        </form>
      </Card>

      <Card title="Change Security PIN" subtitle="Keep your 4–6 digit PIN private">
        <form onSubmit={handlePinChange} className="space-y-4">
          {pinErr && <Alert type="error">{pinErr}</Alert>}
          {pinMsg && <Alert type="success">{pinMsg}</Alert>}

          <div>
            <label className="block text-xs font-medium uppercase tracking-wider text-[#AAB7C8] mb-2">
              Current PIN
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              required
              className="mp-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-[#AAB7C8] mb-2">
                New PIN (4–6 digits)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                required
                className="mp-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-[#AAB7C8] mb-2">
                Confirm New PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                required
                className="mp-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
              />
            </div>
          </div>

          <Button type="submit" loading={pinSaving}>
            <KeyRound className="w-4 h-4" />
            Change PIN
          </Button>
        </form>
      </Card>
    </div>
  );
}
