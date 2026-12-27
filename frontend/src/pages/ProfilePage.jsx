import { useEffect, useState } from 'react';
import { KeyRound, Save, Smartphone, Trash2, UserCircle } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Alert, Badge, Button, Card } from '../components/ui/CommonUI';

export function ProfilePage() {
  const { user, isAdmin, refreshUser } = useAuth();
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

  const [upiId, setUpiId] = useState('');
  const [upiPin, setUpiPin] = useState('');
  const [upiSaving, setUpiSaving] = useState(false);
  const [upiMsg, setUpiMsg] = useState('');
  const [upiErr, setUpiErr] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [clearMsg, setClearMsg] = useState('');
  const [clearErr, setClearErr] = useState('');

  useEffect(() => {
    if (!isAdmin) return;
    apiRequest('/member/dashboard')
      .then((res) => {
        if (res?.adminUpiId !== undefined) {
          setUpiId(res.adminUpiId || '');
        }
      })
      .catch(() => {});
  }, [isAdmin]);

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

  const handleUpiSave = async (e) => {
    e.preventDefault();
    setUpiMsg('');
    setUpiErr('');

    if (!/^\d{4,6}$/.test(upiPin)) {
      setUpiErr('Enter your 4 to 6 digit security PIN to update UPI ID.');
      return;
    }

    setUpiSaving(true);
    try {
      const res = await apiRequest('/khata/admin/upi', {
        method: 'PUT',
        body: JSON.stringify({ upi_id: upiId.trim(), currentPin: upiPin }),
      });
      setUpiId(res.adminUpiId || '');
      setUpiPin('');
      setUpiMsg(res.message || 'UPI ID updated');
    } catch (err) {
      setUpiErr(err.message || 'Failed to update UPI ID');
    } finally {
      setUpiSaving(false);
    }
  };

  const handleClearAllData = async () => {
    setClearMsg('');
    setClearErr('');
    setClearingAll(true);
    try {
      const res = await apiRequest('/admin/database/clear-all', {
        method: 'POST',
        body: JSON.stringify({ confirm: 'CLEAR_ALL' }),
      });
      setConfirmClearAll(false);
      setClearMsg(res.message);
    } catch (err) {
      setClearErr(err.message || 'Failed to clear data');
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#385B83]">
          Account Settings
        </p>
        <h2 className="text-2xl font-bold tracking-tight text-[#142B4A] mt-0.5">
          Profile &amp; Security
        </h2>
        <p className="text-xs text-[#748197] mt-1">
          Manage your display identity and security PIN.
        </p>
      </div>

      <Card elevated title="Profile Information" subtitle="Your Chai Khata identity">
        <div className="mb-5 flex flex-wrap items-center gap-3.5 pb-4 border-b border-[#E4EAF2]">
          <div className="w-12 h-12 rounded-2xl bg-[#142B4A] text-white flex items-center justify-center shadow-sm">
            <UserCircle className="w-6 h-6" strokeWidth={2} />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#142B4A]">{user?.name}</p>
            <p className="text-xs text-[#385B83] font-mono">@{user?.username}</p>
          </div>
          <div className="ml-auto">
            <Badge tone={user?.role === 'admin' ? 'navy' : 'success'}>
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
              className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-2"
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
              className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm"
            />
          </div>

          <Button type="submit" loading={profileSaving}>
            <Save className="w-4 h-4" />
            Update Profile
          </Button>
        </form>
      </Card>

      <Card elevated title="Change Security PIN" subtitle="Keep your 4–6 digit PIN private">
        <form onSubmit={handlePinChange} className="space-y-4">
          {pinErr && <Alert type="error">{pinErr}</Alert>}
          {pinMsg && <Alert type="success">{pinMsg}</Alert>}

          <div>
            <label className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-2">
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
              className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-2">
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
                className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-2">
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
                className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
              />
            </div>
          </div>

          <Button type="submit" loading={pinSaving}>
            <KeyRound className="w-4 h-4" />
            Change PIN
          </Button>
        </form>
      </Card>

      {isAdmin && (
        <Card
          elevated
          title="Admin Google Pay / UPI ID"
          subtitle="Security PIN is required to change the UPI ID used by members' Pay button"
        >
          <form onSubmit={handleUpiSave} className="space-y-4">
            {upiErr && <Alert type="error">{upiErr}</Alert>}
            {upiMsg && <Alert type="success">{upiMsg}</Alert>}

            <div>
              <label
                htmlFor="admin-upi-input"
                className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-2"
              >
                Google Pay / UPI ID
              </label>
              <input
                id="admin-upi-input"
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="e.g. princepatel7213@oksbi"
                className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="admin-upi-pin"
                className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-2"
              >
                Security PIN (Required to save)
              </label>
              <input
                id="admin-upi-pin"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={upiPin}
                onChange={(e) => setUpiPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                required
                className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
              />
            </div>

            <Button type="submit" loading={upiSaving}>
              <Smartphone className="w-4 h-4" />
              Save UPI ID
            </Button>
          </form>
        </Card>
      )}

      {isAdmin && (
        <Card
          elevated
          title="Reset All Data"
          subtitle="Clear all orders, expenses, shopkeeper payments, and balances to ₹0 while keeping all 6 login accounts"
        >
          <div className="space-y-3">
            {clearErr && <Alert type="error">{clearErr}</Alert>}
            {clearMsg && <Alert type="success">{clearMsg}</Alert>}

            {!confirmClearAll ? (
              <Button
                type="button"
                variant="danger"
                onClick={() => {
                  setClearMsg('');
                  setClearErr('');
                  setConfirmClearAll(true);
                }}
              >
                <Trash2 className="w-4 h-4" />
                Clear All Orders &amp; Balances
              </Button>
            ) : (
              <div className="p-3.5 rounded-xl bg-[#D65D69]/8 border border-[#D65D69]/30 space-y-3">
                <p className="text-sm text-[#17263B] font-medium">
                  Are you sure you want to delete all orders, shopkeeper history, and reset every balance to ₹0?
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="danger"
                    loading={clearingAll}
                    onClick={handleClearAllData}
                  >
                    Yes, Clear Everything
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={clearingAll}
                    onClick={() => setConfirmClearAll(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
